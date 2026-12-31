//! Native user-mode platform request route. The compiled Core provider and
//! separately selected pure plugin provider use the same bounded registry.
//! A provider is activated only for actual native on-demand child serving;
//! no direct guest RPC, silent fallback, strict issuer or permission delegation.
use super::*;
use super::user_mode_core as compiled;
use crate::extensions::broker::worker_activation::{user_mode::{UserModeInvocationContext,UserModeProviderDecision},
    user_mode_host::{ProviderHostSession,manifest::{UserModeHostManifest,UserModeHostPermission}}};
use crate::extensions::registry::executable_quarantine::Exact;
use tauri::WebviewWindow;

struct ProviderInstance<'a>{broker:&'a Broker,id:InstanceId}
impl Drop for ProviderInstance<'_>{fn drop(&mut self){let _=self.broker.deactivate(self.id);}}
struct ProviderRegistration<'a>{exact:Exact,profile:UserModeHostManifest,services:Vec<Service>,instance:ProviderInstance<'a>}
struct ProviderEndpoint<'a>{exact:Exact,profile:UserModeHostManifest,services:Vec<Service>,id:ParticipantId,port:ProviderPort,_instance:ProviderInstance<'a>}
struct CoreEndpoint{id:ParticipantId,service:Service,port:ProviderPort}
struct StatusSubscription{ticket:CrossSubscriptionTicket,provider:ProviderSubscription,baseline:Value}
pub(in crate::extensions::broker) struct UserModeCorePlatform<'a>{
    broker:&'a Broker,context:ContextId,binding:VerifiedContext,consumer:ParticipantId,
    cores:Vec<CoreEndpoint>,providers:Vec<ProviderEndpoint<'a>>,run:Uuid,subscriptions:HashMap<Uuid,StatusSubscription>,
}
fn package(profile:&UserModeHostManifest)->Checked<PackageIdentity>{
    PackageIdentity::verified(profile.id().into(),profile.publisher().into(),profile.version().into(),
        profile.package_digest().iter().map(|b|format!("{b:02x}")).collect()).map_err(|_|CrossDenied::Denied)
}
fn exact_matches_profile(exact:&Exact,profile:&UserModeHostManifest)->bool{
    exact.identity.id==profile.id()&&exact.identity.publisher==profile.publisher()&&exact.identity.version==profile.version()&&
        exact.identity.package_sha256==profile.package_digest().iter().map(|b|format!("{b:02x}")).collect::<String>()
}
fn approved_service(consumer:&UserModeHostManifest,decision:&UserModeProviderDecision<'_>,binding:&VerifiedContext)->Checked<Service>{
    decision.confirm_current().map_err(|_|CrossDenied::Inactive)?;
    let profile=decision.profile();let(c,v,o,d)=decision.contract();
    if decision.target().context()!=binding||!exact_matches_profile(decision.identity(),profile)||
        profile.id()==consumer.id()||!profile.consumes().is_empty()||
        profile.permissions()!=&std::collections::BTreeSet::from([UserModeHostPermission::PlatformCapability])||
        decision.deadline()<=Instant::now()||decision.nonce().is_nil()||compiled::known(c){
        return Err(CrossDenied::Denied)
    }
    let service=profile.provides().iter().find(|p|p.capability_id==c&&p.version==v&&p.schema_digest==d).ok_or(CrossDenied::Denied)?;
    if service.operations.iter().any(|op|op.kind!=Kind::Request)||
        !service.operations.iter().any(|op|op.name==o)||
        !consumer.consumes().iter().any(|r|r.capability_id==c&&capability_version_matches(v,&r.version_range)&&r.operations.iter().any(|r|r.name==o&&r.kind==Kind::Request)){
        return Err(CrossDenied::Denied)
    }
    Ok(service.clone())
}
pub(in crate::extensions::broker) fn compiled_core_known(capability:&str)->bool{compiled::known(capability)}
pub(in crate::extensions::broker) fn compiled_core_operation(capability:&str,range:&str,operation:&str,kind:Kind)->bool{
    compiled::supported(capability,range,operation,kind)
}
pub(in crate::extensions::broker) fn compiled_core_declaration_summary(profile:&UserModeHostManifest)->String{
    profile.consumes().iter().filter(|r|compiled::known(&r.capability_id)&&
        r.operations.iter().all(|o|compiled::supported(&r.capability_id,&r.version_range,&o.name,o.kind)))
        .flat_map(compiled::summary).collect::<Vec<_>>().join("\n")
}
#[cfg(test)]
fn core_eligibility(consumes:&[Requirement])->Checked<bool>{
    Ok(compiled::eligible(consumes)?.iter().any(|s|s.capability_id==CORE_REPO_CONTEXT))
}
impl<'a> UserModeCorePlatform<'a>{
    pub(in crate::extensions::broker) fn open(broker:&'a Broker,invocation:&UserModeInvocationContext<'_>,
        instance:InstanceId,context:ContextId,binding:&VerifiedContext)->Checked<Self>{
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)?;
        let profile=invocation.profile().ok_or(CrossDenied::Denied)?;
        if !invocation.approved_host_permissions().contains(&UserModeHostPermission::PlatformCapability)||profile.consumes().is_empty()||
            profile.consumes().iter().any(|c|!c.optional&&c.operations.iter().any(|o|o.kind==Kind::Event&&
                !compiled::supported(&c.capability_id,&c.version_range,&o.name,o.kind)))||
            invocation.provider_decisions().len()>16{return Err(CrossDenied::Denied)}
        let exact=invocation.identity();let epoch=Uuid::parse_str(&exact.incarnation).map_err(|_|CrossDenied::Denied)?;
        let run=invocation.nonce();let identity=package(profile)?;
        let mut pending:Vec<ProviderRegistration<'a>>=Vec::new();
        let mut selections=HashMap::<String,(Exact,String,String)>::new();
        let mut decisions=HashSet::new();
        for decision in invocation.provider_decisions(){
            let service=approved_service(profile,decision,binding)?;
            if !decisions.insert((service.capability_id.clone(),decision.contract().2.to_owned())){return Err(CrossDenied::Conflict)}
            let chosen=(decision.identity().clone(),service.version.clone(),service.schema_digest.clone());
            if selections.get(&service.capability_id).is_some_and(|old|old!=&chosen){return Err(CrossDenied::Conflict)}
            selections.insert(service.capability_id.clone(),chosen);
            if let Some(reg)=pending.iter_mut().find(|p|p.exact==*decision.identity()){
                if !reg.services.iter().any(|s|same_contract(s,&service)){reg.services.push(service)}
            }else{
                let p=package(decision.profile())?;
                let id=broker.activate(p,HashSet::new()).map_err(|_|CrossDenied::Inactive)?;
                pending.push(ProviderRegistration{exact:decision.identity().clone(),profile:decision.profile().clone(),services:vec![service],
                    instance:ProviderInstance{broker,id}});
            }
        }
        let core_services=compiled::eligible(profile.consumes())?;
        let(cores,provider_ports,consumer)=broker.with_cross(|cross,instances,contexts,_|{
            if contexts.get(&context)!=Some(binding)||instances.get(&instance).is_none_or(|i|i.package!=identity){return Err(CrossDenied::Inactive)}
            let mut cores=Vec::new();
            for service in core_services{
                let risks=service.operations.iter().map(|op|(op.name.clone(),compiled::risk(&service.capability_id,&op.name))).collect();
                cross.register_contract_exact(service.clone(),risks,Origin::Core)?;
                let endorsement=(ContractKey::of(&service),service.schema_digest.clone());
                let(id,port)=cross.register_exact(Principal::Core{issuer:Uuid::new_v4(),epoch:Uuid::new_v4()},context,binding.clone(),
                    RegistrationMaterial::Core{provides:vec![service.clone()],consumes:Vec::new()},vec![endorsement])?;
                cores.push(CoreEndpoint{id,service,port:port.ok_or(CrossDenied::State)?});
            }
            let mut providers=Vec::new();
            for p in &pending{
                let package=package(&p.profile)?;
                if instances.get(&p.instance.id).is_none_or(|i|i.package!=package){return Err(CrossDenied::Inactive)}
                let installation_epoch=Uuid::parse_str(&p.exact.incarnation).map_err(|_|CrossDenied::Denied)?;
                let mut endorsements=Vec::new();
                for service in &p.services{
                    let risks=service.operations.iter().map(|o|(o.name.clone(),OperationRisk::Read)).collect();
                    // Pure provider servicing has context-only Host and no
                    // recursive consumes. These request operations are read
                    // data contracts, not a provider-supplied risk assertion.
                    cross.register_contract_exact(service.clone(),risks,Origin::Publisher(p.profile.publisher().into()))?;
                    endorsements.push((ContractKey::of(service),service.schema_digest.clone()));
                }
                let(id,port)=cross.register_exact(Principal::Plugin{instance:p.instance.id,package,installation_epoch,activation_epoch:run,manifest_sha:p.profile.manifest_digest()},
                    context,binding.clone(),RegistrationMaterial::UserModeProvider{manifest:Box::new(p.profile.clone()),services:p.services.clone()},endorsements)?;
                let provider=cross.current(id)?.identity.clone();
                for service in &p.services{
                    cross.select_exact(context,binding.clone(),service.capability_id.clone(),provider.clone(),ContractKey::of(service),service.schema_digest.clone())?;
                }
                providers.push((id,port.ok_or(CrossDenied::State)?));
            }
            let(consumer,port)=cross.register_exact(Principal::Plugin{instance,package:identity,installation_epoch:epoch,activation_epoch:run,manifest_sha:profile.manifest_digest()},
                context,binding.clone(),RegistrationMaterial::UserMode{manifest:Box::new(profile.clone())},Vec::new())?;
            if port.is_some(){return Err(CrossDenied::State)}
            Ok((cores,providers,consumer))
        })?;
        let providers=pending.into_iter().zip(provider_ports).map(|(p,(id,port))|ProviderEndpoint{exact:p.exact,profile:p.profile,services:p.services,id,port,_instance:p.instance}).collect();
        Ok(Self{broker,context,binding:binding.clone(),consumer,cores,providers,run,subscriptions:HashMap::new()})
    }
    pub(in crate::extensions::broker) async fn invoke(&mut self,invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,capability:&str,
        version:&str,operation:&str,payload:Value)->Checked<Value>{
        if invocation.nonce()!=self.run||!invocation.approved_host_permissions().contains(&UserModeHostPermission::PlatformCapability){
            return Err(CrossDenied::Denied)
        }
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)?;
        let profile=invocation.profile().ok_or(CrossDenied::Denied)?;
        let requirement=profile.consumes().iter().find(|r|r.capability_id==capability&&capability_version_matches(version,&r.version_range)&&
            r.operations.iter().any(|o|o.name==operation&&o.kind==Kind::Request)).ok_or(CrossDenied::Denied)?;
        let decision=if compiled::known(capability){
            if version!="1.0.0"||!compiled::supported(capability,version,operation,Kind::Request){return Err(CrossDenied::Denied)}
            None
        }else{
            Some(invocation.provider_decisions().iter().find(|d|{
                let(c,v,o,_)=d.contract();c==capability&&v==version&&o==operation
            }).ok_or(CrossDenied::Denied)?)
        };
        let broker=self.broker;let context=self.context;let binding=self.binding.clone();let consumer=self.consumer;
        let(provider_id,port,approved_deadline,expected_schema)=if let Some(d)=decision{
            let service=approved_service(profile,d,&self.binding)?;
            let provider=self.providers.iter_mut().find(|p|p.exact==*d.identity()&&p.profile==*d.profile()&&p.services.iter().any(|s|same_contract(s,&service)))
                .ok_or(CrossDenied::Inactive)?;
            (provider.id,&mut provider.port,invocation.deadline().min(d.deadline()),service.schema_digest)
        }else{
            let endpoint=self.cores.iter_mut().find(|p|p.service.capability_id==capability).ok_or(CrossDenied::Inactive)?;
            (endpoint.id,&mut endpoint.port,invocation.deadline(),endpoint.service.schema_digest.clone())
        };
        let expected_risk=if decision.is_some(){OperationRisk::Read}else{compiled::risk(capability,operation)};
        let(discovered,grant,op)=broker.with_cross(|cross,_,contexts,now|{
            if contexts.get(&context)!=Some(&binding){return Err(CrossDenied::Inactive)}
            let discovered=cross.discover(consumer,capability,&requirement.version_range)?;
            let(resolved,op,risk)=cross.operation(discovered.handle,consumer,operation,Kind::Request)?;
            if resolved.provider.id!=provider_id||resolved.consumer.id!=consumer||resolved.provider.binding!=binding||
                resolved.consumer.binding!=binding||risk!=expected_risk||resolved.contract.version!=version||
                resolved.schema_digest!=expected_schema{return Err(CrossDenied::Denied)}
            let bytes=checked_payload(&op,&payload,false)?;
            let expires=approved_deadline.min(now.checked_add(Duration::from_millis(u64::from(op.timeout_ms))).ok_or(CrossDenied::Expired)?);
            let grant=cross.approve_record(Approval{handle:discovered.handle,resolved,operation:operation.into(),kind:Kind::Request,
                risk:expected_risk,payload_digest:hex_digest(&bytes),expires},now)?;
            Ok((discovered,grant,op))
        })?;
        let ticket=broker.cross_invoke(consumer,discovered.handle,grant,operation,payload)?;
        let Some(ProviderDelivery::Request(request))=port.try_next(Instant::now())?else{return Err(CrossDenied::State)};
        if request.operation()!=operation||request.cancelled(Instant::now())||invocation.confirm_current().is_err(){
            broker.cross_complete(request.fail())?;return Err(CrossDenied::Inactive)
        }
        let result=if let Some(decision)=decision{
            // This native callback starts a separate owned provider child
            // with only its one approved service context, no recursive Host.
            let mut host=ProviderHostSession::new(decision.nonce(),request.signal.deadline,capability,version,operation,request.payload().clone())
                .map_err(|_|CrossDenied::Denied)?;
            match invocation.run_provider(window,decision,&mut host).await{
                Ok(raw)=>host.finish(&raw).map_err(|_|CrossDenied::InvalidPayload),
                Err(_)=>Err(CrossDenied::ProviderFailed),
            }
        }else{compiled::invoke(capability,operation,request.payload(),&binding,invocation,window,request.signal.deadline).await};
        let value=match result{
            Ok(v)=>v,Err(e)=>{broker.cross_complete(request.fail())?;return Err(e)}
        };
        if request.cancelled(Instant::now())||invocation.confirm_current().is_err()||
            decision.is_some_and(|d|d.confirm_current().is_err())||checked_payload(&op,&value,true).is_err(){
            broker.cross_complete(request.fail())?;return Err(CrossDenied::Inactive)
        }
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)?;
        let finish=||->Checked<Value>{
            broker.cross_complete(request.respond(value.clone()))?;
            let result=broker.cross_take(consumer,&ticket)?;
            if result.value!=value{return Err(CrossDenied::State)}Ok(result.value)
        };
        // A custom provider result is completed and consumed under the same
        // exact sticky binding generation and native target lock. Do not
        // reacquire that binding lock from invocation checks inside finish.
        let result=if let Some(decision)=decision{
            decision.with_current_binding(finish).map_err(|_|CrossDenied::Inactive)??
        }else{finish()?};
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)?;
        Ok(result)
    }
    fn event_current(&self,invocation:&UserModeInvocationContext<'_>)->Checked<()>{
        if invocation.nonce()!=self.run||!invocation.approved_host_permissions().contains(&UserModeHostPermission::PlatformCapability){
            return Err(CrossDenied::Denied);
        }
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)
    }
    /// One native-scoped worktree count subscription. Initial sample is
    /// actual Git, not a fabricated event; only changed projected counts
    /// are published through the existing bounded Registry queue.
    pub(in crate::extensions::broker) async fn subscribe_status(&mut self,invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,
        capability:&str,version:&str,operation:&str,filter:Value)->Checked<Value>{
        self.event_current(invocation)?;
        if !self.subscriptions.is_empty()||capability!=compiled::STATUS||version!="1.0.0"||
            operation!=compiled::STATUS_CHANGED||!filter.is_null(){return Err(CrossDenied::Denied);}
        let profile=invocation.profile().ok_or(CrossDenied::Denied)?;
        let requirement=profile.consumes().iter().find(|r|r.capability_id==capability&&capability_version_matches(version,&r.version_range)&&
            r.operations.iter().any(|o|o.name==operation&&o.kind==Kind::Event)).ok_or(CrossDenied::Denied)?;
        let endpoint=self.cores.iter_mut().find(|p|p.service.capability_id==capability).ok_or(CrossDenied::Inactive)?;
        let provider_id=endpoint.id;let schema=endpoint.service.schema_digest.clone();
        let broker=self.broker;let context=self.context;let binding=self.binding.clone();let consumer=self.consumer;
        let(discovered,grant)=broker.with_cross(|cross,_,contexts,now|{
            if contexts.get(&context)!=Some(&binding){return Err(CrossDenied::Inactive)}
            let discovered=cross.discover(consumer,capability,&requirement.version_range)?;
            let(resolved,op,risk)=cross.operation(discovered.handle,consumer,operation,Kind::Event)?;
            if resolved.provider.id!=provider_id||resolved.consumer.id!=consumer||resolved.provider.binding!=binding||
                resolved.consumer.binding!=binding||risk!=OperationRisk::Read||resolved.contract.version!=version||resolved.schema_digest!=schema{
                return Err(CrossDenied::Denied);
            }
            let raw=checked_payload(&op,&filter,false)?;
            let expires=invocation.deadline().min(now+Duration::from_millis(u64::from(op.timeout_ms)));
            let grant=cross.approve_record(Approval{handle:discovered.handle,resolved,operation:operation.into(),kind:Kind::Event,
                risk,payload_digest:hex_digest(&raw),expires},now)?;
            Ok((discovered,grant))
        })?;
        let ticket=broker.cross_subscribe(consumer,discovered.handle,grant,operation,filter)?;
        let Some(ProviderDelivery::Subscribe(provider))=endpoint.port.try_next(Instant::now())?else{return Err(CrossDenied::State)};
        if provider.operation()!=operation||!provider.filter().is_null()||provider.cancelled(Instant::now()){return Err(CrossDenied::Inactive);}
        let baseline=compiled::status(invocation,window,provider.signal.deadline).await?;
        self.event_current(invocation)?;
        if provider.cancelled(Instant::now()){return Err(CrossDenied::Inactive);}
        let handle=Uuid::new_v4();self.subscriptions.insert(handle,StatusSubscription{ticket,provider,baseline});
        Ok(serde_json::json!({"subscription":handle.to_string()}))
    }
    /// Explicit guest pull while the fixed outer invocation is live. A
    /// native actual read determines whether a new projection exists; no
    /// model/guest callback, synthetic timer event or arbitrary publisher.
    pub(in crate::extensions::broker) async fn next_status(&mut self,invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,handle:Uuid)->Checked<Value>{
        self.event_current(invocation)?;
        let row=self.subscriptions.get_mut(&handle).ok_or(CrossDenied::Denied)?;
        if row.provider.cancelled(Instant::now()){return Err(CrossDenied::Inactive);}
        let value=compiled::status(invocation,window,row.provider.signal.deadline).await?;
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)?;
        if row.provider.cancelled(Instant::now()){return Err(CrossDenied::Inactive);}
        let response=deliver_status_sample(self.broker,self.consumer,row,value)?;
        invocation.confirm_current().map_err(|_|CrossDenied::Inactive)?;
        Ok(response)
    }
    pub(in crate::extensions::broker) fn unsubscribe_status(&mut self,invocation:&UserModeInvocationContext<'_>,handle:Uuid)->Checked<Value>{
        self.event_current(invocation)?;
        let row=self.subscriptions.remove(&handle).ok_or(CrossDenied::Denied)?;
        self.broker.cross_unsubscribe(self.consumer,&row.ticket)?;
        Ok(serde_json::json!({"unsubscribed":true}))
    }
}
fn deliver_status_sample(broker:&Broker,consumer:ParticipantId,row:&mut StatusSubscription,value:Value)->Checked<Value>{
    if row.provider.cancelled(Instant::now()){return Err(CrossDenied::Inactive);}
    if value==row.baseline{
        // Registry independently detects revoke/expiry even on an empty poll.
        if broker.cross_poll_event(consumer,&row.ticket)?.is_some(){return Err(CrossDenied::State);}
        return Ok(serde_json::json!({"event":null}));
    }
    let event=row.provider.publish(value.clone(),Instant::now())?;
    broker.cross_publish_event(event)?;
    let next=broker.cross_poll_event(consumer,&row.ticket)?.ok_or(CrossDenied::State)?;
    if next.value!=value{return Err(CrossDenied::State);}
    row.baseline=value;
    Ok(serde_json::json!({"event":{"sequence":next.sequence,"value":next.value}}))
}
impl Drop for UserModeCorePlatform<'_>{
    fn drop(&mut self){
        for (_,subscription) in self.subscriptions.drain(){let _=self.broker.cross_unsubscribe(self.consumer,&subscription.ticket);}
        let _=self.broker.cross_retire(self.consumer);
        for core in &self.cores{let _=self.broker.cross_retire(core.id);}
        for provider in &self.providers{let _=self.broker.cross_retire(provider.id);}
    }
}
fn exact_manifest(manifest:&UserModeHostManifest,package:&PackageIdentity,manifest_sha:&[u8;32])->Checked<()>{
    if manifest.manifest_digest()!=*manifest_sha||manifest.id()!=package.id()||manifest.publisher()!=package.publisher()||
        manifest.version()!=package.version()||manifest.package_digest().iter().map(|b|format!("{b:02x}")).collect::<String>()!=package.digest(){
        return Err(CrossDenied::Denied)
    }Ok(())
}
// Consumer activation registers no inert provider. Provider-only native
// decisions register only the selected verified service catalog subset.
pub(super) fn verified_consumer(manifest:&UserModeHostManifest,package:&PackageIdentity,manifest_sha:&[u8;32])->Checked<(Vec<Service>,Vec<Requirement>)>{
    exact_manifest(manifest,package,manifest_sha)?;Ok((Vec::new(),manifest.consumes().to_vec()))
}
pub(super) fn verified_provider(manifest:&UserModeHostManifest,package:&PackageIdentity,manifest_sha:&[u8;32],services:Vec<Service>)
    ->Checked<(Vec<Service>,Vec<Requirement>)>{
    exact_manifest(manifest,package,manifest_sha)?;
    if !manifest.consumes().is_empty()||manifest.permissions()!=&std::collections::BTreeSet::from([UserModeHostPermission::PlatformCapability])||
        services.is_empty()||services.iter().any(|s|s.operations.iter().any(|o|o.kind!=Kind::Request)||!manifest.provides().iter().any(|p|same_contract(p,s))){
        return Err(CrossDenied::Denied)
    }
    Ok((services,Vec::new()))
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::worker_activation::user_mode_host::{HostFrame,HostFrameKind};
    fn profile(id:&str,provides:Vec<Service>,consumes:Vec<Requirement>)->UserModeHostManifest{
        let component=b"\0asm\x0d\0\x01\0";
        let sha:String=ring::digest::digest(&ring::digest::SHA256,component).as_ref().iter().map(|b|format!("{b:02x}")).collect();
        let raw=serde_json::json!({"schemaVersion":5,"id":id,"publisher":id.split_once('.').unwrap().0,"displayName":"Synthetic on demand",
            "version":"1.0.0","pluginApiVersion":"1.0.0","runtime":{"kind":"user-mode-wasm","abi":"user-mode-host-v1",
                "world":"giteverything:extension/user-mode-host@1.0.0","entry":"component.wasm","componentBytes":8,"componentSha256":sha,
                "imports":["giteverything:extension/host-operations@1.0.0"],"exports":["abi-version","run"]},
            "permissions":[{"capability":"platform.capability","scope":"approved-platform-contracts"}],"activationEvents":[],"provides":provides,"consumes":consumes});
        UserModeHostManifest::parse(raw.to_string().as_bytes(),component).unwrap()
    }
    fn service()->Service{
        let mut s:Service=serde_json::from_value(serde_json::json!({"capabilityId":"example.summary","version":"1.0.0","schemaDigest":"0".repeat(64),
            "operations":[{"name":"read-summary","kind":"request","request":{"type":"null"},"response":{"type":"boolean"},
                "maxRequestBytes":32,"maxResponseBytes":32,"timeoutMs":2000}]})).unwrap();
        s.schema_digest=capability_contract_digest(&s).unwrap();s
    }
    fn requirement()->Requirement{serde_json::from_value(serde_json::json!({"capabilityId":"example.summary","versionRange":"1.0.0","optional":false,
        "operations":[{"name":"read-summary","kind":"request"}]})).unwrap()}
    fn principal(instance:InstanceId,profile:&UserModeHostManifest)->Principal{
        Principal::Plugin{instance,package:package(profile).unwrap(),installation_epoch:Uuid::new_v4(),activation_epoch:Uuid::new_v4(),manifest_sha:profile.manifest_digest()}
    }
    #[test]fn user_mode_core_required_version_and_optional_unavailability_are_exact(){
        let requirement=|range:&str,optional:bool|->Requirement{serde_json::from_value(serde_json::json!({
            "capabilityId":CORE_REPO_CONTEXT,"versionRange":range,"optional":optional,
            "operations":[{"name":"read-context","kind":"request"}]})).unwrap()};
        assert!(core_eligibility(&[requirement("1.0.0",false)]).unwrap());
        assert!(!core_eligibility(&[requirement("2.0.0",true)]).unwrap());
        assert!(core_eligibility(&[requirement("2.0.0",false)]).is_err());
        assert!(!core_eligibility(&[]).unwrap());
    }
    #[test]fn actual_registry_status_samples_only_changed_sequence_then_revoke(){
        let t=tempfile::tempdir().unwrap();let broker=Broker::new(t.path().join("data"));
        let binding=VerifiedContext::verified("repo".into(),Some("wt".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap();
        let context=broker.open_context(binding.clone()).unwrap();
        let service=compiled::service(compiled::STATUS).unwrap();
        let requirement:Requirement=serde_json::from_value(serde_json::json!({"capabilityId":compiled::STATUS,"versionRange":"1.0.0","optional":false,
            "operations":[{"name":compiled::STATUS_CHANGED,"kind":"event"}]})).unwrap();
        let consumer_profile=profile("example.status-consumer",vec![],vec![requirement]);
        let instance=broker.activate(package(&consumer_profile).unwrap(),HashSet::new()).unwrap();
        let (mut port,consumer,found,grant)=broker.with_cross(|cross,_,_,now|{
            let risks=service.operations.iter().map(|o|(o.name.clone(),OperationRisk::Read)).collect();
            cross.register_contract_exact(service.clone(),risks,Origin::Core)?;
            let endorsement=(ContractKey::of(&service),service.schema_digest.clone());
            let(_,port)=cross.register_exact(Principal::Core{issuer:Uuid::new_v4(),epoch:Uuid::new_v4()},context,binding.clone(),
                RegistrationMaterial::Core{provides:vec![service.clone()],consumes:Vec::new()},vec![endorsement])?;
            let(consumer,_)=cross.register_exact(principal(instance,&consumer_profile),context,binding.clone(),
                RegistrationMaterial::UserMode{manifest:Box::new(consumer_profile.clone())},Vec::new())?;
            let found=cross.discover(consumer,compiled::STATUS,"1.0.0")?;
            let(resolved,op,risk)=cross.operation(found.handle,consumer,compiled::STATUS_CHANGED,Kind::Event)?;
            let raw=checked_payload(&op,&Value::Null,false)?;
            let grant=cross.approve_record(Approval{handle:found.handle,resolved,operation:compiled::STATUS_CHANGED.into(),kind:Kind::Event,risk,
                payload_digest:hex_digest(&raw),expires:now+Duration::from_secs(2)},now)?;
            Ok((port.unwrap(),consumer,found,grant))
        }).unwrap();
        let ticket=broker.cross_subscribe(consumer,found.handle,grant,compiled::STATUS_CHANGED,Value::Null).unwrap();
        let Some(ProviderDelivery::Subscribe(provider))=port.try_next(Instant::now()).unwrap()else{panic!("missing subscription")};
        let sample=|n:u32|serde_json::json!({"revision":binding.head(),"staged":n,"unstaged":0,"untracked":0,"conflicted":0});
        let mut row=StatusSubscription{ticket,provider,baseline:sample(0)};
        assert_eq!(deliver_status_sample(&broker,consumer,&mut row,sample(0)).unwrap()["event"],Value::Null);
        assert_eq!(deliver_status_sample(&broker,consumer,&mut row,sample(1)).unwrap()["event"]["sequence"],1);
        assert_eq!(deliver_status_sample(&broker,consumer,&mut row,sample(1)).unwrap()["event"],Value::Null);
        assert_eq!(deliver_status_sample(&broker,consumer,&mut row,sample(2)).unwrap()["event"]["sequence"],2);
        broker.cross_unsubscribe(consumer,&row.ticket).unwrap();
        assert!(deliver_status_sample(&broker,consumer,&mut row,sample(3)).is_err());
    }
    #[test]fn actual_user_mode_registry_selected_service_only_one_context_and_typed_response(){
        let t=tempfile::tempdir().unwrap();let b=Broker::new(t.path().join("data"));
        let binding=VerifiedContext::verified("repo".into(),Some("wt".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap();
        let context=b.open_context(binding.clone()).unwrap();let svc=service();
        let provider=profile("example.provider",vec![svc.clone()],vec![]);let consumer=profile("other.consumer",vec![],vec![requirement()]);
        assert!(verified_provider(&provider,&package(&consumer).unwrap(),&provider.manifest_digest(),vec![svc.clone()]).is_err());
        let pi=b.activate(package(&provider).unwrap(),HashSet::new()).unwrap();let ci=b.activate(package(&consumer).unwrap(),HashSet::new()).unwrap();
        let (provider_id,mut port,consumer_id)=b.with_cross(|cross,_,_,_|{
            cross.register_contract_exact(svc.clone(),BTreeMap::from([("read-summary".into(),OperationRisk::Read)]),Origin::Publisher("example".into()))?;
            let endorsement=(ContractKey::of(&svc),svc.schema_digest.clone());
            let(id,port)=cross.register_exact(principal(pi,&provider),context,binding.clone(),
                RegistrationMaterial::UserModeProvider{manifest:Box::new(provider.clone()),services:vec![svc.clone()]},vec![endorsement])?;
            let selected=cross.current(id)?.identity.clone();
            cross.select_exact(context,binding.clone(),svc.capability_id.clone(),selected,ContractKey::of(&svc),svc.schema_digest.clone())?;
            let(c,no_port)=cross.register_exact(principal(ci,&consumer),context,binding.clone(),
                RegistrationMaterial::UserMode{manifest:Box::new(consumer.clone())},Vec::new())?;
            assert!(no_port.is_none());Ok((id,port.unwrap(),c))
        }).unwrap();
        let issue=||b.with_cross(|cross,_,_,now|{
            let discovered=cross.discover(consumer_id,"example.summary","1.0.0")?;
            let(resolved,op,risk)=cross.operation(discovered.handle,consumer_id,"read-summary",Kind::Request)?;
            assert_eq!(resolved.provider.id,provider_id);
            let raw=checked_payload(&op,&Value::Null,false)?;
            let grant=cross.approve_record(Approval{handle:discovered.handle,resolved,operation:"read-summary".into(),kind:Kind::Request,risk,
                payload_digest:hex_digest(&raw),expires:now+Duration::from_secs(1)},now)?;
            Ok((discovered,grant))
        }).unwrap();
        let(discovered,grant)=issue();let ticket=b.cross_invoke(consumer_id,discovered.handle,grant,"read-summary",Value::Null).unwrap();
        let Some(ProviderDelivery::Request(req))=port.try_next(Instant::now()).unwrap()else{panic!("actual native provider request missing")};
        let run=Uuid::new_v4();let mut host=ProviderHostSession::new(run,req.signal.deadline,"example.summary","1.0.0","read-summary",req.payload().clone()).unwrap();
        let frame=HostFrame{kind:HostFrameKind::Call,run:*run.as_bytes(),sequence:1,payload:br#"{"op":"context"}"#.to_vec()};
        let response=host.dispatch(frame).unwrap();assert_eq!(response.payload[0],0);
        let result=host.finish(b"true").unwrap();b.cross_complete(req.respond(result)).unwrap();
        assert_eq!(b.cross_take(consumer_id,&ticket).unwrap().value,Value::Bool(true));assert!(b.cross_take(consumer_id,&ticket).is_err());
        let(discovered,grant)=issue();let stale=b.cross_invoke(consumer_id,discovered.handle,grant,"read-summary",Value::Null).unwrap();
        let Some(ProviderDelivery::Request(req))=port.try_next(Instant::now()).unwrap()else{panic!("actual native stale request missing")};
        b.deactivate(pi).unwrap();assert!(req.cancelled(Instant::now()));assert!(b.cross_complete(req.respond(Value::Bool(false))).is_err());
        assert!(b.cross_take(consumer_id,&stale).is_err());assert!(b.cross_discover(consumer_id,"example.summary","1.0.0").is_err());
    }
}
