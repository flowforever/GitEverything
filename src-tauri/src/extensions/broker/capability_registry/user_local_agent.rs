//! Separate native local-user Agent principal. Admission is the actual
//! user-selected CLI/checkout and independent named native consent, never a
//! signed Agent receipt, provider account claim or renderer-supplied owner.
use super::*;
use crate::extensions::broker::harness_selection::host_context::user_local::{LocalAdmission,LocalProvider};
use tauri::WebviewWindow;
#[derive(Clone)]
pub(in crate::extensions::broker) struct LocalAgentRunScope{inner:Arc<RunOwner>}
struct RunOwner{
    admission:Uuid,session:Uuid,run:Uuid,window:Uuid,provider:LocalProvider,provider_session:String,
    executable_sha:String,entrypoint_sha:Option<String>,binding:VerifiedContext,
    owner_window:tokio::sync::watch::Receiver<Option<Uuid>>,admission_retired:Arc<AtomicBool>,
    live:AtomicBool,expires:Instant,
}
/// Actor-owned nonclone lifetime. Dropping this exact positive run token
/// revokes every pending registry call, including held provider work.
pub(in crate::extensions::broker) struct LocalAgentRunPermit{scope:LocalAgentRunScope}
impl Drop for LocalAgentRunPermit{fn drop(&mut self){self.scope.inner.live.store(false,Ordering::Release);}}
fn exact_sha(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))&&s.bytes().any(|b|b!=b'0')}
fn provider_session(s:&str)->bool{!s.is_empty()&&s.len()<=128&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b"_.:-".contains(&b))}
impl LocalAgentRunPermit{
    /// Only the private native actor calls after its exact provider prompt
    /// acknowledgement and agent_start have both been accepted. Values are
    /// from that actor and its affine LocalAdmission, not renderer inputs.
    pub(in crate::extensions::broker) fn from_positive_run(
        admission:&LocalAdmission,window:&WebviewWindow,session:Uuid,run:Uuid,provider_id:&str)->Checked<Self>{
        if !admission.repo_context()||admission.coding_tools()||
            !admission.current(window)||[admission.id(),session,run,admission.window_generation()].iter().any(Uuid::is_nil)||
            !provider_session(provider_id){return Err(CrossDenied::Denied);}
        let(executable_sha,entrypoint_sha)=admission.fingerprints().map_err(|_|CrossDenied::Denied)?;
        let provider=admission.provider();
        if !exact_sha(&executable_sha)||match provider{LocalProvider::Pi=>entrypoint_sha.as_ref().is_none_or(|s|!exact_sha(s)),
            LocalProvider::OpenCode=>entrypoint_sha.is_some()}{return Err(CrossDenied::Denied);}
        let binding=admission.verified_context();
        if binding.worktree().is_none()||binding.mr().is_some()||binding.base()!=binding.head(){return Err(CrossDenied::Denied);}
        let scope=LocalAgentRunScope{inner:Arc::new(RunOwner{admission:admission.id(),session,run,window:admission.window_generation(),
            provider,provider_session:provider_id.into(),executable_sha,entrypoint_sha,binding,owner_window:admission.watch_window(),
            admission_retired:admission.revocation(),live:AtomicBool::new(true),expires:admission.expires()})};
        if !scope.live(Instant::now()){return Err(CrossDenied::Inactive);}Ok(Self{scope})
    }
    pub(in crate::extensions::broker) fn scope(&self)->&LocalAgentRunScope{&self.scope}
}
impl LocalAgentRunScope{
    pub(super) fn live(&self,now:Instant)->bool{
        let o=&self.inner;
        if !o.live.load(Ordering::Acquire)||o.admission_retired.load(Ordering::Acquire)||now>=o.expires||
            o.owner_window.has_changed().is_err()||*o.owner_window.borrow()!=Some(o.window){
            o.live.store(false,Ordering::Release);return false;
        }true
    }
    pub(in crate::extensions::broker) fn matches_callback(&self,session:&str,run:Uuid)->bool{
        self.inner.provider_session==session&&self.inner.run==run&&self.live(Instant::now())
    }
    pub(in crate::extensions::broker) fn confirm_current(&self,admission:&LocalAdmission,window:&WebviewWindow,deadline:Instant)->bool{
        let o=&self.inner;
        self.live(Instant::now())&&Instant::now()<deadline&&admission.repo_context()&&!admission.coding_tools()&&
            admission.provider()==o.provider&&admission.id()==o.admission&&admission.window_generation()==o.window&&
            admission.verified_context()==o.binding&&admission.current(window)&&
            admission.fingerprints().is_ok_and(|(exe,entry)|exe==o.executable_sha&&entry==o.entrypoint_sha)
    }
    pub(in crate::extensions::broker) async fn recheck(&self,admission:&LocalAdmission,window:&WebviewWindow,deadline:Instant)->Checked<()>{
        let until=deadline.min(self.inner.expires);
        if !self.confirm_current(admission,window,until){return Err(CrossDenied::Inactive);}
        tokio::time::timeout_at(tokio::time::Instant::from_std(until),admission.verify_for_delivery(window)).await
            .map_err(|_|CrossDenied::Expired)?.map_err(|_|CrossDenied::Inactive)?;
        self.with_current(admission,window,until,||())
    }
    // Final native nonblocking acceptance: the caller has already completed
    // real selected CLI/checkout/Git verification. Do not reacquire physical
    // directory or fingerprint I/O after that final observation.
    pub(in crate::extensions::broker) fn with_current<T>(&self,admission:&LocalAdmission,window:&WebviewWindow,deadline:Instant,action:impl FnOnce()->T)->Checked<T>{
        let o=&self.inner;
        if !self.live(Instant::now())||Instant::now()>=deadline||!admission.repo_context()||admission.coding_tools()||
            admission.provider()!=o.provider||admission.id()!=o.admission||admission.window_generation()!=o.window||
            admission.verified_context()!=o.binding{return Err(CrossDenied::Inactive);}
        admission.with_current(window,||{
            if !self.live(Instant::now())||Instant::now()>=deadline{return Err(CrossDenied::Inactive);}
            Ok(action())
        }).map_err(|_|CrossDenied::Inactive)?
    }
    pub(in crate::extensions::broker) fn logical_current(&self,admission:&LocalAdmission,window:&WebviewWindow,deadline:Instant)->bool{
        self.with_current(admission,window,deadline,||()).is_ok()
    }
    pub(super) fn matches_principal(&self,principal:&Principal,binding:&VerifiedContext)->bool{
        self.live(Instant::now())&&self.principal()==*principal&&self.inner.binding==*binding
    }
    fn principal(&self)->Principal{
        let o=&self.inner;
        Principal::LocalAgent{session:o.session,run:o.run,window:o.window,admission:o.admission,
            provider:provider_label(o.provider),executable_sha:o.executable_sha.clone(),entrypoint_sha:o.entrypoint_sha.clone()}
    }
}
fn provider_label(provider:LocalProvider)->&'static str{match provider{LocalProvider::Pi=>"pi",LocalProvider::OpenCode=>"opencode"}}
pub(super) fn valid_principal(session:Uuid,run:Uuid,window:Uuid,admission:Uuid,provider:&str,executable:&str,entrypoint:&Option<String>)->bool{
    ![session,run,window,admission].iter().any(Uuid::is_nil)&&exact_sha(executable)&&match provider{
        "pi"=>entrypoint.as_ref().is_some_and(|s|exact_sha(s)),"opencode"=>entrypoint.is_none(),_=>false}
}
impl Broker{
    /// Actual native Core contract through the same Registry, but distinct
    /// local-user Agent principal. The exact callback acceptance invokes
    /// this only after the native actor matches its one-use receipt.
    /// No filesystem/credential/ordinary Host grants are issued.
    pub(in crate::extensions::broker) async fn read_local_agent_repo_context(&self,scope:&LocalAgentRunScope,
        admission:&LocalAdmission,window:&WebviewWindow,deadline:Instant)->Checked<Value>{
        let deadline=deadline.min(scope.inner.expires).min(Instant::now()+Duration::from_secs(5));
        scope.recheck(admission,window,deadline).await?;
        let binding=scope.inner.binding.clone();
        let context=self.open_context(binding.clone()).map_err(|_|CrossDenied::State)?;
        let _context=CoreContextGuard{broker:self,id:context};
        let (mut port,consumer,found,grant)=self.with_cross(|cross,_,contexts,now|{
            if contexts.get(&context)!=Some(&binding)||!scope.live(now){return Err(CrossDenied::Inactive);}
            let service=core_context_service()?;
            cross.register_contract_exact(service.clone(),BTreeMap::from([("read-context".into(),OperationRisk::Read)]),Origin::Core)?;
            let endorsement=(ContractKey::of(&service),service.schema_digest.clone());
            let(provider,port)=cross.register_exact(Principal::Core{issuer:Uuid::new_v4(),epoch:Uuid::new_v4()},context,binding.clone(),
                RegistrationMaterial::Core{provides:vec![service],consumes:Vec::new()},vec![endorsement])?;
            let(consumer,no_port)=cross.register_exact(scope.principal(),context,binding.clone(),
                RegistrationMaterial::LocalAgent{consumes:vec![core_context_requirement()?],owner:scope.clone()},Vec::new())?;
            if no_port.is_some(){return Err(CrossDenied::State);}
            let found=cross.discover(consumer,CORE_REPO_CONTEXT,"1.0.0")?;
            let(resolved,op,risk)=cross.operation(found.handle,consumer,"read-context",Kind::Request)?;
            if resolved.provider.id!=provider||resolved.consumer.id!=consumer||resolved.provider.binding!=binding||
                resolved.consumer.binding!=binding||resolved.consumer.principal!=scope.principal()||
                resolved.schema_digest!=CORE_REPO_CONTEXT_DIGEST||risk!=OperationRisk::Read{return Err(CrossDenied::Denied);}
            let raw=checked_payload(&op,&Value::Null,false)?;
            let grant=cross.approve_record(Approval{handle:found.handle,resolved,operation:"read-context".into(),kind:Kind::Request,
                risk:OperationRisk::Read,payload_digest:hex_digest(&raw),expires:deadline},now)?;
            Ok((port.ok_or(CrossDenied::State)?,consumer,found,grant))
        })?;
        let ticket=self.cross_invoke(consumer,found.handle,grant,"read-context",Value::Null)?;
        let Some(ProviderDelivery::Request(request))=port.try_next(Instant::now())?else{return Err(CrossDenied::State)};
        if request.operation()!="read-context"||!request.payload().is_null()||request.cancelled(Instant::now())||
            !scope.confirm_current(admission,window,deadline){self.cross_complete(request.fail())?;return Err(CrossDenied::Inactive);}
        let value=core_context_value(&binding)?;
        if !scope.confirm_current(admission,window,deadline)||request.cancelled(Instant::now()){self.cross_complete(request.fail())?;return Err(CrossDenied::Inactive);}
        self.cross_complete(request.respond(value.clone()))?;
        scope.recheck(admission,window,deadline).await?;
        let result=scope.with_current(admission,window,deadline,||self.cross_take(consumer,&ticket))??;
        if result.value!=value||!scope.logical_current(admission,window,deadline){return Err(CrossDenied::Inactive);}Ok(result.value)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn local_agent_native_run_latch_retires_without_signed_account(){
        let window=Uuid::new_v4();let (tx,watch)=tokio::sync::watch::channel(Some(window));
        let scope=LocalAgentRunScope{inner:Arc::new(RunOwner{admission:Uuid::new_v4(),session:Uuid::new_v4(),run:Uuid::new_v4(),window,
            provider:LocalProvider::Pi,provider_session:"pi-session".into(),executable_sha:"a".repeat(64),entrypoint_sha:Some("b".repeat(64)),
            binding:VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap(),
            owner_window:watch,admission_retired:Arc::new(AtomicBool::new(false)),live:AtomicBool::new(true),expires:Instant::now()+Duration::from_secs(2)})};
        let permit=LocalAgentRunPermit{scope:scope.clone()};
        assert!(scope.principal().valid());assert!(scope.matches_callback("pi-session",scope.inner.run));
        assert!(!scope.matches_callback("foreign",scope.inner.run));assert!(!scope.matches_callback("pi-session",Uuid::new_v4()));
        drop(permit);assert!(!scope.live(Instant::now()));
        tx.send_replace(Some(Uuid::new_v4()));assert!(!scope.live(Instant::now()));
    }
    #[test]
    fn local_agent_registry_owned_run_retirement_cancels_exact_provider_request(){
        let temp=tempfile::tempdir().unwrap();let broker=Broker::new(temp.path().join("storage"));
        let window=Uuid::new_v4();let (_tx,watch)=tokio::sync::watch::channel(Some(window));
        let binding=VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap();
        let scope=LocalAgentRunScope{inner:Arc::new(RunOwner{admission:Uuid::new_v4(),session:Uuid::new_v4(),run:Uuid::new_v4(),window,
            provider:LocalProvider::Pi,provider_session:"pi-session".into(),executable_sha:"a".repeat(64),entrypoint_sha:Some("b".repeat(64)),
            binding:binding.clone(),owner_window:watch,admission_retired:Arc::new(AtomicBool::new(false)),live:AtomicBool::new(true),expires:Instant::now()+Duration::from_secs(5)})};
        let permit=LocalAgentRunPermit{scope:scope.clone()};let context=broker.open_context(binding.clone()).unwrap();
        let(mut port,consumer,found,grant)=broker.with_cross(|cross,_,_,now|{
            let service=core_context_service()?;
            cross.register_contract_exact(service.clone(),BTreeMap::from([("read-context".into(),OperationRisk::Read)]),Origin::Core)?;
            let endorsement=(ContractKey::of(&service),service.schema_digest.clone());
            let(_,port)=cross.register_exact(Principal::Core{issuer:Uuid::new_v4(),epoch:Uuid::new_v4()},context,binding.clone(),
                RegistrationMaterial::Core{provides:vec![service],consumes:Vec::new()},vec![endorsement])?;
            let(consumer,_)=cross.register_exact(scope.principal(),context,binding.clone(),
                RegistrationMaterial::LocalAgent{consumes:vec![core_context_requirement()?],owner:scope.clone()},Vec::new())?;
            let found=cross.discover(consumer,CORE_REPO_CONTEXT,"1.0.0")?;
            let(resolved,op,risk)=cross.operation(found.handle,consumer,"read-context",Kind::Request)?;
            let raw=checked_payload(&op,&Value::Null,false)?;
            let grant=cross.approve_record(Approval{handle:found.handle,resolved,operation:"read-context".into(),kind:Kind::Request,
                risk,payload_digest:hex_digest(&raw),expires:now+Duration::from_secs(1)},now)?;
            Ok((port.unwrap(),consumer,found,grant))
        }).unwrap();
        let ticket=broker.cross_invoke(consumer,found.handle,grant,"read-context",Value::Null).unwrap();
        let Some(ProviderDelivery::Request(request))=port.try_next(Instant::now()).unwrap()else{panic!("missing request")};
        drop(permit);assert!(request.cancelled(Instant::now()));
        assert!(broker.cross_complete(request.respond(core_context_value(&binding).unwrap())).is_err());
        assert!(broker.cross_take(consumer,&ticket).is_err());
    }
}
