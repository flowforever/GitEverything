//! Independently provisioned native verification pipeline. No environment,
//! renderer, policy document, updater key or candidate resource can select an
//! anchor. The protected backend must authenticate an actual platform
//! installation, owner and atomic durable high-water service. No such native
//! service is provisioned in this Preview; the explicit factory denies.
use super::*;
mod protected_wire;
mod protected_service;
use crate::extensions::broker::worker_provenance::installed_resources::{DetachedStatus,UntrustedInstalledResources};
#[cfg(test)]
use crate::extensions::broker::worker_provenance::installed_resources;
use ring::rand::SecureRandom;
const SIGNED_MAX:usize=32*1024;
const FRESH_SECONDS:u64=120;
const MAX_CLOCK_SKEW:u64=5;
const INSTALL_DOMAIN:&[u8]=b"GitEverything independent installed platform attestation v1\0";
const OWNER_DOMAIN:&[u8]=b"GitEverything independent native owner attestation v1\0";
const STATE_DOMAIN:&[u8]=b"GitEverything protected trust state receipt v1\0";

#[derive(Clone)]
struct PinnedAnchors{release:[u8;32],installer:[u8;32],owner:[u8;32],state:[u8;32]}
impl PinnedAnchors{
    fn valid(&self)->bool{
        let keys=[self.release,self.installer,self.owner,self.state];
        keys.iter().all(|k|*k!=[0;32])&&keys.iter().enumerate().all(|(i,k)|!keys[..i].contains(k))
    }
    fn digest(&self)->[u8;32]{
        let mut c=digest::Context::new(&digest::SHA256);c.update(b"GitEverything provisioned trust roles v1\0");
        for k in [self.release,self.installer,self.owner,self.state]{c.update(&k);}
        c.finish().as_ref().try_into().expect("SHA256")
    }
    fn includes(&self,key:[u8;32])->bool{[self.release,self.installer,self.owner,self.state].contains(&key)}
}
struct SignedBytes{raw:Vec<u8>,signature:Vec<u8>}
fn framed(domain:&[u8],raw:&[u8])->TrustResult<Vec<u8>>{
    if raw.is_empty()||raw.len()>SIGNED_MAX{return Err(TrustError::Invalid);}
    let mut bytes=Vec::with_capacity(domain.len()+4+raw.len());bytes.extend(domain);bytes.extend((raw.len()as u32).to_be_bytes());bytes.extend(raw);Ok(bytes)
}
fn verify<T:serde::de::DeserializeOwned>(key:[u8;32],domain:&[u8],signed:SignedBytes)->TrustResult<T>{
    if key==[0;32]||signed.signature.len()!=64{return Err(TrustError::Signature);}
    ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519,key)
        .verify(&framed(domain,&signed.raw)?,&signed.signature).map_err(|_|TrustError::Signature)?;
    serde_json::from_slice(&signed.raw).map_err(|_|TrustError::Invalid)
}
fn challenge()->TrustResult<[u8;32]>{
    let mut value=[0;32];ring::rand::SystemRandom::new().fill(&mut value).map_err(|_|TrustError::Unavailable)?;
    if value==[0;32]{return Err(TrustError::Unavailable);}Ok(value)
}
fn native_principal()->TrustResult<[u8;32]>{
    let mut c=digest::Context::new(&digest::SHA256);c.update(b"GitEverything native principal v1\0");
    c.update(std::env::consts::OS.as_bytes());c.update(&[0]);
    #[cfg(unix)]{
        let(uid,gid,euid,egid)=unsafe{(libc::getuid(),libc::getgid(),libc::geteuid(),libc::getegid())};
        if uid==0||uid!=euid||gid!=egid{return Err(TrustError::Unavailable);}
        c.update(&uid.to_be_bytes());c.update(&gid.to_be_bytes());
    }
    #[cfg(windows)]{
        let(user,logon,session)=crate::extensions::broker::windows_companion_identity::current_host_principal().map_err(|_|TrustError::Unavailable)?;
        for value in [user,logon]{c.update(&(value.len()as u64).to_be_bytes());c.update(value.as_bytes());}
        c.update(&session.to_be_bytes());
    }
    Ok(c.finish().as_ref().try_into().expect("SHA256"))
}
fn fresh(not_before:u64,expires:u64,now:u64)->bool{
    not_before!=0&&not_before<=now&&now<expires&&expires.saturating_sub(not_before)<=FRESH_SECONDS
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct InstallationRecord{
    schema_version:u32,challenge:String,installed:InstalledIdentity,
    device_sha256:String,principal_sha256:String,platform_verification_sha256:String,
    not_before:u64,expires:u64,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct OwnerRecord{
    schema_version:u32,challenge:String,installation_scope_sha256:String,installed_identity_sha256:String,device_sha256:String,principal_sha256:String,
    owner_public_key:String,owner_generation:String,not_before:u64,expires:u64,
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Floor{
    sequence:u64,policy_sha256:Option<String>,highest_time:u64,clock_retired:bool,history_retired:bool,
    #[serde(deserialize_with="strict_set")] revoked:BTreeSet<String>,
    #[serde(deserialize_with="strict_set")] roles:BTreeSet<String>,
}
fn strict_set<'de,D:serde::Deserializer<'de>>(deserializer:D)->std::result::Result<BTreeSet<String>,D::Error>{
    let rows=Vec::<String>::deserialize(deserializer)?;
    if rows.len()>MAX_ROLE_HISTORY||!rows.windows(2).all(|w|w[0]<w[1]){
        return Err(serde::de::Error::custom("noncanonical protected role history"));
    }
    Ok(rows.into_iter().collect())
}
impl Floor{
    fn valid(&self)->bool{
        if self.revoked.len()>MAX_REVOKED||self.roles.len()>MAX_ROLE_HISTORY||!self.revoked.is_subset(&self.roles)||
            !self.revoked.iter().chain(self.roles.iter()).all(|d|exact_sha(d)){return false;}
        if self.sequence==0{return self.policy_sha256.is_none()&&self.revoked.is_empty()&&self.roles.is_empty();}
        self.highest_time>0&&self.policy_sha256.as_deref().is_some_and(exact_sha)&&self.roles.len()>=2
    }
    fn digest(&self)->TrustResult<[u8;32]>{
        serde_json::to_vec(self).map(|v|sha(&v)).map_err(|_|TrustError::Invalid)
    }
    fn check_policy(&self,p:&VerifiedPolicy)->TrustResult<()>{
        if self.clock_retired{return Err(TrustError::Rollback);}
        if self.history_retired{return Err(TrustError::Revoked);}
        if p.record.sequence<self.sequence||p.record.sequence==self.sequence&&self.policy_sha256.as_deref()!=Some(hex(&p.digest).as_str())||
            !self.revoked.is_subset(&p.revoked){return Err(TrustError::Rollback);}
        Ok(())
    }
    fn restored_loader(&self,anchors:&PinnedAnchors,installed:InstalledIdentity)->TrustLoader{
        TrustLoader{root:anchors.release,installed,current:None,highest_time:self.highest_time,clock_retired:self.clock_retired,
            expires_monotonic:None,role_history:self.roles.clone(),history_retired:self.history_retired}
    }
    fn updated(&self,loader:&TrustLoader)->Self{
        let mut next=self.clone();next.highest_time=next.highest_time.max(loader.highest_time);
        next.clock_retired|=loader.clock_retired;next.history_retired|=loader.history_retired;
        next.roles.extend(loader.role_history.iter().cloned());
        if let Some(p)=&loader.current{
            next.sequence=p.record.sequence;next.policy_sha256=Some(hex(&p.digest));next.revoked=p.revoked.clone();
        }
        next
    }
    fn extends(&self,old:&Self)->bool{
        self.valid()&&self.sequence>=old.sequence&&self.highest_time>=old.highest_time&&
            (!old.clock_retired||self.clock_retired)&&(!old.history_retired||self.history_retired)&&
            old.revoked.is_subset(&self.revoked)&&old.roles.is_subset(&self.roles)&&
            (self.sequence!=old.sequence||self.policy_sha256==old.policy_sha256)
    }
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct StateReceipt{schema_version:u32,scope_sha256:String,challenge:String,counter:u64,observed_time:u64,state:Floor}
/// Private native provider contract. A real protected service must perform
/// authenticated durable CAS against the exact counter + prior state digest
/// and sign the *committed* result, not a proposed floor. It must independently
/// attest the actual platform installation/device and the currently enrolled
/// native owner. No untrusted plugin implements this interface.
trait NativeProtectedBackend:Send{
    fn installation(&mut self,challenge:[u8;32])->TrustResult<SignedBytes>;
    fn owner(&mut self,scope:[u8;32],challenge:[u8;32])->TrustResult<SignedBytes>;
    fn read_state(&mut self,scope:[u8;32],challenge:[u8;32])->TrustResult<SignedBytes>;
    fn compare_exchange(&mut self,scope:[u8;32],counter:u64,prior_digest:[u8;32],next:&Floor,challenge:[u8;32])->TrustResult<SignedBytes>;
}
/// Values never originate from renderer, environment or policy self-claims.
/// Production release provisioning must supply a separately reviewed platform
/// backend and four app-pinned public anchors. No keyring/file fallback: neither
/// generic credential stores nor ordinary JSON prove protected anti-rollback.
struct NativeProvisioningInputs{anchors:PinnedAnchors,backend:Box<dyn NativeProtectedBackend>}
impl NativeProvisioningInputs{
    fn from_platform(_app:&tauri::AppHandle)->TrustResult<Self>{Err(TrustError::Unavailable)}
}
fn installation_scope(anchors:&PinnedAnchors,record:&InstallationRecord)->TrustResult<[u8;32]>{
    let mut c=digest::Context::new(&digest::SHA256);c.update(b"GitEverything installed trust scope v1\0");
    c.update(&anchors.digest());
    // A stable scope survives ordinary app upgrades. The policy sequence
    // and former release-role keys cannot reset just because installer/tree/
    // bundle versions change. Root rotation requires separately provisioned
    // continuity; distinct compiled anchor sets are not interchangeable.
    c.update(&(record.installed.app_identifier.len()as u64).to_be_bytes());c.update(record.installed.app_identifier.as_bytes());
    c.update(&[match record.installed.platform{Platform::Linux=>1,Platform::Macos=>2,Platform::Windows=>3},
        match record.installed.arch{Arch::X86_64=>1,Arch::Aarch64=>2}]);
    // Device-wide release rollback/history is independent of owner login or
    // Windows logon/session rotation. Owner proof still separately binds the
    // exact live OS principal. A new owner cannot reset the release floor.
    c.update(&decode(&record.device_sha256)?);
    Ok(c.finish().as_ref().try_into().expect("SHA256"))
}
fn compare_resources(r:&mut UntrustedInstalledResources,expected:&InstalledIdentity)->TrustResult<()>{
    let o=r.observation().map_err(|_|TrustError::InstalledMismatch)?;
    if !expected.valid()||o.app_identifier!=expected.app_identifier||o.source_version!=expected.source_version||o.bundle_version!=expected.bundle_version||
        o.source_commit!=expected.source_commit||o.source_tree!=expected.source_tree||o.app_identity_sha256!=expected.app_identity_sha256||
        o.worker_manifest_sha256!=expected.worker_manifest_sha256||o.worker_lock_sha256!=expected.worker_lock_sha256||
        o.platform!=expected.platform||o.arch!=expected.arch{return Err(TrustError::InstalledMismatch);}
    Ok(())
}
fn read_installation(inputs:&mut NativeProvisioningInputs,principal:[u8;32])->TrustResult<InstallationRecord>{
    if !inputs.anchors.valid()||principal==[0;32]{return Err(TrustError::Unavailable);}
    let nonce=challenge()?;
    let record:InstallationRecord=verify(inputs.anchors.installer,INSTALL_DOMAIN,inputs.backend.installation(nonce)?)?;
    if record.schema_version!=1||record.challenge!=hex(&nonce)||record.principal_sha256!=hex(&principal)||
        !record.installed.valid()||!exact_sha(&record.device_sha256)||!exact_sha(&record.platform_verification_sha256){return Err(TrustError::InstalledMismatch);}
    Ok(record)
}
fn read_owner(inputs:&mut NativeProvisioningInputs,installation:&InstallationRecord,scope:[u8;32],now:u64)->TrustResult<LocalOwnerBinding>{
    let nonce=challenge()?;
    let record:OwnerRecord=verify(inputs.anchors.owner,OWNER_DOMAIN,inputs.backend.owner(scope,nonce)?)?;
    if record.schema_version!=1||record.challenge!=hex(&nonce)||record.installation_scope_sha256!=hex(&scope)||
        record.installed_identity_sha256!=hex(&sha(&serde_json::to_vec(&installation.installed).map_err(|_|TrustError::Invalid)?))||
        record.device_sha256!=installation.device_sha256||record.principal_sha256!=installation.principal_sha256||
        !fresh(record.not_before,record.expires,now){return Err(TrustError::Stale);}
    let key=decode(&record.owner_public_key)?;let generation=decode(&record.owner_generation)?;
    if inputs.anchors.includes(key){return Err(TrustError::Invalid);}
    Ok(LocalOwnerBinding{key,generation})
}
fn verify_state(inputs:&NativeProvisioningInputs,scope:[u8;32],nonce:[u8;32],signed:SignedBytes)->TrustResult<StateReceipt>{
    let receipt:StateReceipt=verify(inputs.anchors.state,STATE_DOMAIN,signed)?;
    if receipt.schema_version!=1||receipt.scope_sha256!=hex(&scope)||receipt.challenge!=hex(&nonce)||receipt.counter==0||receipt.observed_time==0||!receipt.state.valid(){return Err(TrustError::Rollback);}
    Ok(receipt)
}
fn read_state(inputs:&mut NativeProvisioningInputs,scope:[u8;32])->TrustResult<StateReceipt>{
    let nonce=challenge()?;let signed=inputs.backend.read_state(scope,nonce)?;verify_state(inputs,scope,nonce,signed)
}
fn commit(inputs:&mut NativeProvisioningInputs,scope:[u8;32],previous:&StateReceipt,next:Floor)->TrustResult<StateReceipt>{
    if !next.extends(&previous.state){return Err(TrustError::Rollback);}
    if next==previous.state{
        let latest=read_state(inputs,scope)?;
        if latest.counter!=previous.counter||latest.state!=previous.state||latest.observed_time<previous.observed_time{return Err(TrustError::Stale);}
        return Ok(latest);
    }
    let nonce=challenge()?;
    let signed=inputs.backend.compare_exchange(scope,previous.counter,previous.state.digest()?,&next,nonce)?;
    let receipt=verify_state(inputs,scope,nonce,signed)?;
    if receipt.counter!=previous.counter.checked_add(1).ok_or(TrustError::Rollback)?||receipt.state!=next||receipt.observed_time<previous.observed_time{return Err(TrustError::Rollback);}
    Ok(receipt)
}
fn protected_time(loader:&mut TrustLoader,state:&StateReceipt,local_now:u64)->TrustResult<u64>{
    if state.observed_time<loader.highest_time||local_now.saturating_add(MAX_CLOCK_SKEW)<loader.highest_time||
        local_now.abs_diff(state.observed_time)>MAX_CLOCK_SKEW{loader.clock_retired=true;}
    loader.time(state.observed_time)?;
    Ok(state.observed_time)
}
/// An affine native session must retain the verified inputs and provider.
/// Every recheck obtains a new signed current state and owner/installation
/// evidence; changing policy/resource/owner or protected counter retires it.
pub(super) struct Session{
    inputs:NativeProvisioningInputs,installation:InstallationRecord,scope:[u8;32],state:StateReceipt,
    resources:UntrustedInstalledResources,principal:[u8;32],retired:bool,platform_source:bool,
}
impl Session{
    // Only the real platform factory route can mark provenance. Synthetic
    // establish() sessions exercise signature/CAS but never become an issuer.
    pub(super) fn is_platform_source(&self)->bool{self.platform_source&&!self.retired}
    pub(super) fn retire(&mut self){self.retired=true;}
    pub(super) fn recheck(&mut self,loader:&mut TrustLoader,owner:&LocalOwnerBinding,now:u64)->TrustResult<u64>{
        if self.retired{return Err(TrustError::Stale);}
        let result=self.recheck_inner(loader,owner,now);
        if result.is_err(){self.retired=true;}
        result
    }
    fn recheck_inner(&mut self,loader:&mut TrustLoader,owner:&LocalOwnerBinding,now:u64)->TrustResult<u64>{
        #[cfg(not(test))]
        if native_principal()!=Ok(self.principal){return Err(TrustError::Stale);}
        let next_install=read_installation(&mut self.inputs,self.principal)?;
        if installation_scope(&self.inputs.anchors,&next_install)?!=self.scope||next_install.installed!=self.installation.installed||
            next_install.platform_verification_sha256!=self.installation.platform_verification_sha256{return Err(TrustError::Stale);}
        compare_resources(&mut self.resources,&next_install.installed)?;
        let latest=read_state(&mut self.inputs,self.scope)?;
        if latest.counter!=self.state.counter||latest.state!=self.state.state{return Err(TrustError::Stale);}
        if latest.observed_time<self.state.observed_time{loader.clock_retired=true;}
        // Persist independently attested clock advancement or retirement even
        // if policy/owner recheck is denied.
        let time=protected_time(loader,&latest,now);
        let next=self.state.state.updated(loader);
        self.state=commit(&mut self.inputs,self.scope,&latest,next)?;
        let observed=time?;
        if self.state.observed_time!=observed{return Err(TrustError::Stale);}
        if !fresh(next_install.not_before,next_install.expires,observed){return Err(TrustError::Stale);}
        let current=read_owner(&mut self.inputs,&next_install,self.scope,observed)?;
        if current.key!=owner.key||current.generation!=owner.generation{return Err(TrustError::Stale);}
        self.installation=next_install;Ok(observed)
    }
}
fn establish(mut inputs:NativeProvisioningInputs,mut resources:UntrustedInstalledResources,principal:[u8;32],now:u64)->TrustResult<InstalledInvocationTrust>{
    let installation=read_installation(&mut inputs,principal)?;
    compare_resources(&mut resources,&installation.installed)?;
    let scope=installation_scope(&inputs.anchors,&installation)?;
    let prior=read_state(&mut inputs,scope)?;
    let mut loader=prior.state.restored_loader(&inputs.anchors,installation.installed.clone());
    // Detached input is untrusted, exact resource-reader bytes only. Missing
    // inputs never bootstrap an empty or self-asserted policy.
    let DetachedStatus::Present(detached)=&resources.detached else{return Err(TrustError::Unavailable);};
    let (policy,policy_sig,receipt,receipt_sig)=detached.raw();
    let (policy,policy_sig,receipt,receipt_sig)=(policy.to_vec(),policy_sig.to_vec(),receipt.to_vec(),receipt_sig.to_vec());
    let time=protected_time(&mut loader,&prior,now);
    let accepted=time.and_then(|observed|{
        if !fresh(installation.not_before,installation.expires,observed){return Err(TrustError::Stale);}
        let parsed=VerifiedPolicy::read(&inputs.anchors.release,&installation.installed,&policy,&policy_sig)?;
        if inputs.anchors.includes(parsed.worker_key)||inputs.anchors.includes(parsed.catalog_key){return Err(TrustError::Invalid);}
        prior.state.check_policy(&parsed)?;
        loader.accept(&policy,&policy_sig,observed)?;Ok(observed)
    });
    // Persist newly authenticated policy/revocation/history/clock BEFORE
    // invoking owner/deployment gates, including signed disabled policies.
    let next=prior.state.updated(&loader);
    let state=commit(&mut inputs,scope,&prior,next)?;let observed=accepted?;
    if state.observed_time!=observed{return Err(TrustError::Stale);}
    let lease=loader.lease(observed)?;
    if sha(&receipt)!=lease.deployment_receipt_sha256{return Err(TrustError::InstalledMismatch);}
    let pins=loader.deployment_pins(observed)?;
    let candidate=resources.authenticate(&pins,&receipt,&receipt_sig).map_err(|_|TrustError::InstalledMismatch)?;
    let held=TrustedDeployment{lease,candidate};
    let owner=read_owner(&mut inputs,&installation,scope,observed)?;
    let mut joined=InstalledInvocationTrust::join(loader,owner,held,observed)?;
    joined.provisioning=Some(Session{inputs,installation,scope,state,resources,principal,retired:false,platform_source:false});
    Ok(joined)
}
pub(super) fn from_app(app:&tauri::AppHandle)->TrustResult<InstalledInvocationTrust>{
    let inputs=NativeProvisioningInputs::from_platform(app)?;
    let resources=UntrustedInstalledResources::from_app(app).map_err(|_|TrustError::Unavailable)?;
    let now=SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_|TrustError::Unavailable)?.as_secs();
    let mut joined=establish(inputs,resources,native_principal()?,now)?;
    joined.provisioning.as_mut().ok_or(TrustError::Unavailable)?.platform_source=true;
    Ok(joined)
}

#[cfg(test)]
mod tests{
    use super::*;
    use ring::signature::{Ed25519KeyPair,KeyPair};
    use std::sync::{Arc,Mutex};
    fn signer(n:u8)->Ed25519KeyPair{Ed25519KeyPair::from_seed_unchecked(&[n;32]).unwrap()}
    fn public(n:u8)->[u8;32]{signer(n).public_key().as_ref().try_into().unwrap()}
    fn sign<T:Serialize>(n:u8,domain:&[u8],value:&T)->SignedBytes{
        let raw=serde_json::to_vec(value).unwrap();let signature=signer(n).sign(&framed(domain,&raw).unwrap()).as_ref().to_vec();
        SignedBytes{raw,signature}
    }
    fn anchors()->PinnedAnchors{PinnedAnchors{release:public(1),installer:public(2),owner:public(3),state:public(4)}}
    fn empty_floor()->Floor{Floor{sequence:0,policy_sha256:None,highest_time:0,clock_retired:false,history_retired:false,revoked:BTreeSet::new(),roles:BTreeSet::new()}}
    struct FixtureState{
        installation:InstalledIdentity,principal:[u8;32],owner_key:[u8;32],owner_generation:[u8;32],
        device:[u8;32],now:u64,scope:Option<[u8;32]>,counter:u64,floor:Floor,
        installer_signer:u8,owner_signer:u8,state_signer:u8,
    }
    struct FixtureBackend(Arc<Mutex<FixtureState>>);
    impl FixtureState{
        fn state_receipt(&mut self,scope:[u8;32],nonce:[u8;32])->TrustResult<SignedBytes>{
            if self.scope.is_some_and(|s|s!=scope){return Err(TrustError::Rollback);}
            self.scope=Some(scope);
            Ok(sign(self.state_signer,STATE_DOMAIN,&StateReceipt{schema_version:1,scope_sha256:hex(&scope),challenge:hex(&nonce),
                counter:self.counter,observed_time:self.now,state:self.floor.clone()}))
        }
    }
    impl NativeProtectedBackend for FixtureBackend{
        fn installation(&mut self,nonce:[u8;32])->TrustResult<SignedBytes>{
            let s=self.0.lock().map_err(|_|TrustError::Unavailable)?;
            Ok(sign(s.installer_signer,INSTALL_DOMAIN,&InstallationRecord{schema_version:1,challenge:hex(&nonce),installed:s.installation.clone(),
                device_sha256:hex(&s.device),principal_sha256:hex(&s.principal),platform_verification_sha256:hex(&[8;32]),not_before:s.now.saturating_sub(1),expires:s.now+30}))
        }
        fn owner(&mut self,scope:[u8;32],nonce:[u8;32])->TrustResult<SignedBytes>{
            let s=self.0.lock().map_err(|_|TrustError::Unavailable)?;
            Ok(sign(s.owner_signer,OWNER_DOMAIN,&OwnerRecord{schema_version:1,challenge:hex(&nonce),installation_scope_sha256:hex(&scope),
                installed_identity_sha256:hex(&sha(&serde_json::to_vec(&s.installation).unwrap())),device_sha256:hex(&s.device),
                principal_sha256:hex(&s.principal),owner_public_key:hex(&s.owner_key),owner_generation:hex(&s.owner_generation),not_before:s.now.saturating_sub(1),expires:s.now+30}))
        }
        fn read_state(&mut self,scope:[u8;32],nonce:[u8;32])->TrustResult<SignedBytes>{
            self.0.lock().map_err(|_|TrustError::Unavailable)?.state_receipt(scope,nonce)
        }
        fn compare_exchange(&mut self,scope:[u8;32],counter:u64,prior_digest:[u8;32],next:&Floor,nonce:[u8;32])->TrustResult<SignedBytes>{
            let mut s=self.0.lock().map_err(|_|TrustError::Unavailable)?;
            if s.scope!=Some(scope)||s.counter!=counter||s.floor.digest()?!=prior_digest||!next.extends(&s.floor){return Err(TrustError::Rollback);}
            s.counter=s.counter.checked_add(1).ok_or(TrustError::Rollback)?;s.floor=next.clone();s.state_receipt(scope,nonce)
        }
    }
    struct Fixture{_temp:tempfile::TempDir,root:std::path::PathBuf,trust:std::path::PathBuf,id:String,bundle:String,
        state:Arc<Mutex<FixtureState>>,record:Record}
    impl Fixture{
        fn resources(&self)->UntrustedInstalledResources{UntrustedInstalledResources::read(&self.root,&self.trust,&self.id,&self.bundle).unwrap()}
        fn inputs(&self)->NativeProvisioningInputs{NativeProvisioningInputs{anchors:anchors(),backend:Box::new(FixtureBackend(Arc::clone(&self.state)))}}
        fn open(&self,now:u64)->TrustResult<InstalledInvocationTrust>{establish(self.inputs(),self.resources(),[9;32],now)}
        fn write_policy(&self,record:&Record,n:u8){
            let raw=serde_json::to_vec(record).unwrap();let sig=signer(n).sign(&message(&raw).unwrap());
            fs::write(self.trust.join("release-policy.json"),raw).unwrap();fs::write(self.trust.join("release-policy.sig"),sig.as_ref()).unwrap();
        }
    }
    fn fixture()->Fixture{
        let(temp,root,id,bundle)=installed_resources::tests::fixture();
        let trust=root.join("worker-trust-fixture");fs::create_dir(&trust).unwrap();
        let mut resources=UntrustedInstalledResources::read(&root,&trust,&id,&bundle).unwrap();
        let o=resources.observation().unwrap();let m:Manifest=serde_json::from_slice(resources.raw_manifest()).unwrap();
        let installed=InstalledIdentity{app_identifier:o.app_identifier,source_version:o.source_version,bundle_version:o.bundle_version,
            source_commit:o.source_commit,source_tree:o.source_tree,app_identity_sha256:o.app_identity_sha256,
            installer_sha256:hex(&[10;32]),installer_inspector_sha256:hex(&[11;32]),worker_manifest_sha256:o.worker_manifest_sha256,
            worker_lock_sha256:o.worker_lock_sha256,platform:o.platform,arch:o.arch};
        let receipt=DeploymentReceipt{schema_version:1,signer_id:"fixture-worker".into(),source_commit:installed.source_commit.clone(),source_tree:installed.source_tree.clone(),
            application_identifier:installed.app_identifier.clone(),source_version:installed.source_version.clone(),bundle_version:installed.bundle_version.clone(),
            app_identity_sha256:installed.app_identity_sha256.clone(),installer_sha256:installed.installer_sha256.clone(),installer_inspector_sha256:installed.installer_inspector_sha256.clone(),
            worker_manifest_sha256:installed.worker_manifest_sha256.clone(),worker_lock_sha256:installed.worker_lock_sha256.clone(),
            worker_binary_sha256:m.binary_sha256,worker_bytes:m.bytes,worker_version:m.worker_version,platform:m.platform,arch:m.arch,abi:m.abi,
            request_magic:m.request_magic,response_magic:m.response_magic};
        let raw=serde_json::to_vec(&receipt).unwrap();let signature=signer(5).sign(&deployment_message(&raw).unwrap());
        let record=Record{schema_version:1,sequence:1,not_before:100,expires:200,enabled:true,installed:installed.clone(),
            worker_signer_id:"fixture-worker".into(),worker_signer_public_key:hex(&public(5)),catalog_signer_public_key:hex(&public(6)),
            deployment_receipt_sha256:hex(&sha(&raw)),revoked_signer_sha256:vec![]};
        drop(resources);
        fs::write(trust.join("deployment-receipt.json"),raw).unwrap();fs::write(trust.join("deployment-receipt.sig"),signature.as_ref()).unwrap();
        let state=Arc::new(Mutex::new(FixtureState{installation:installed,principal:[9;32],owner_key:public(7),owner_generation:[12;32],device:[13;32],
            now:101,scope:None,counter:1,floor:empty_floor(),installer_signer:2,owner_signer:3,state_signer:4}));
        let f=Fixture{_temp:temp,root,trust,id,bundle,state,record};f.write_policy(&f.record,1);f
    }
    #[test]
    fn installed_protected_wire_real_synthetic_receipts_cas_and_wrong_state_issuer(){
        let f=fixture();
        let inputs=NativeProvisioningInputs{anchors:anchors(),backend:protected_wire::fixture_backend(FixtureBackend(Arc::clone(&f.state))).unwrap()};
        let mut joined=establish(inputs,f.resources(),[9;32],101).unwrap();
        assert_eq!(f.state.lock().unwrap().floor.sequence,1);
        let counter=f.state.lock().unwrap().counter;
        assert!(counter>1);
        let view=joined.recheck_at(101).unwrap();
        assert_eq!(view.role_keys(),(public(6),public(7),sha(&public(5))));
        f.state.lock().unwrap().now=102;
        assert!(joined.recheck_at(102).is_ok());
        assert_eq!(f.state.lock().unwrap().floor.highest_time,102);
        assert!(f.state.lock().unwrap().counter>counter);
        // Transport HMAC success never substitutes the independent state
        // signature trust role. A wrong signing key still retires the session.
        f.state.lock().unwrap().state_signer=15;
        assert!(matches!(joined.recheck_at(102),Err(TrustError::Signature)));
        f.state.lock().unwrap().state_signer=4;
        assert!(matches!(joined.recheck_at(102),Err(TrustError::Stale)));
    }
    #[test]
    fn installed_protected_wire_exact_cas_denial_never_mutates_and_retires(){
        let f=fixture();
        let mut inputs=NativeProvisioningInputs{anchors:anchors(),backend:protected_wire::fixture_backend(FixtureBackend(Arc::clone(&f.state))).unwrap()};
        let installation=read_installation(&mut inputs,[9;32]).unwrap();
        let scope=installation_scope(&inputs.anchors,&installation).unwrap();
        let prior=read_state(&mut inputs,scope).unwrap();let mut next=prior.state.clone();next.highest_time=101;
        let wrong=[0x77;32];assert_ne!(prior.state.digest().unwrap(),wrong);
        assert!(matches!(inputs.backend.compare_exchange(scope,prior.counter,wrong,&next,[0x78;32]),Err(TrustError::Rollback)));
        let state=f.state.lock().unwrap();assert_eq!(state.floor,prior.state);assert_eq!(state.counter,prior.counter);drop(state);
        // No automatic retry or follow-up even with a valid digest.
        assert!(matches!(inputs.backend.compare_exchange(scope,prior.counter,prior.state.digest().unwrap(),&next,[0x79;32]),Err(TrustError::Stale)));
        assert_eq!(f.state.lock().unwrap().floor,prior.state);
    }
    #[test]
    fn installed_provisioned_trust_actual_signatures_held_resources_and_owner_recheck(){
        let f=fixture();let mut joined=f.open(101).unwrap();
        assert_eq!(joined.require_platform_provisioning(),Err(ProvenanceError::SigningMetadataUnavailable));
        let floor=f.state.lock().unwrap().floor.clone();
        assert_eq!(floor.sequence,1);assert_eq!(floor.highest_time,101);assert!(floor.roles.contains(&signer_revocation_digest(&public(5))));
        let view=joined.recheck_at(101).unwrap();assert_eq!(view.role_keys(),(public(6),public(7),sha(&public(5))));
        f.state.lock().unwrap().now=102;assert!(joined.recheck_at(102).is_ok());
        assert_eq!(f.state.lock().unwrap().floor.highest_time,102);
        f.state.lock().unwrap().owner_generation=[14;32];assert!(matches!(joined.recheck_at(102),Err(TrustError::Stale)));
        f.state.lock().unwrap().owner_generation=[12;32];assert!(matches!(joined.recheck_at(102),Err(TrustError::Stale)));
    }
    #[test]
    fn installed_provisioned_trust_protected_restart_rejects_rollback_and_sticky_revocation(){
        let f=fixture();drop(f.open(101).unwrap());
        let mut disabled=f.record.clone();disabled.sequence=2;disabled.enabled=false;disabled.revoked_signer_sha256=vec![signer_revocation_digest(&public(5))];
        f.write_policy(&disabled,1);
        assert!(matches!(f.open(101),Err(TrustError::Revoked)));
        assert_eq!(f.state.lock().unwrap().floor.sequence,2);
        f.write_policy(&f.record,1);
        assert!(matches!(f.open(101),Err(TrustError::Rollback)));
        let mut missing_revocation=f.record.clone();missing_revocation.sequence=3;
        f.write_policy(&missing_revocation,1);
        assert!(matches!(f.open(101),Err(TrustError::Rollback)));
        assert_eq!(f.state.lock().unwrap().floor.sequence,2);
    }
    #[test]
    fn installed_provisioned_trust_independent_wrong_anchor_owner_and_installation_denied(){
        let f=fixture();
        f.write_policy(&f.record,15);assert!(matches!(f.open(101),Err(TrustError::Signature)));
        f.write_policy(&f.record,1);
        f.state.lock().unwrap().installer_signer=15;assert!(matches!(f.open(101),Err(TrustError::Signature)));
        f.state.lock().unwrap().installer_signer=2;
        f.state.lock().unwrap().owner_signer=15;assert!(matches!(f.open(101),Err(TrustError::Signature)));
        f.state.lock().unwrap().owner_signer=3;
        f.state.lock().unwrap().owner_key=public(5);assert!(matches!(f.open(101),Err(TrustError::Invalid)));
        f.state.lock().unwrap().owner_key=public(7);
        f.state.lock().unwrap().installation.source_tree="c".repeat(40);
        assert!(matches!(f.open(101),Err(TrustError::InstalledMismatch)));
    }
    #[test]
    fn installed_provisioned_trust_protected_clock_retires_across_restart(){
        let f=fixture();drop(f.open(101).unwrap());
        f.state.lock().unwrap().now=100;
        assert!(matches!(f.open(100),Err(TrustError::Rollback)));
        assert!(f.state.lock().unwrap().floor.clock_retired);
        f.state.lock().unwrap().now=103;assert!(matches!(f.open(103),Err(TrustError::Rollback)));
    }
    #[test]
    fn installed_provisioned_trust_upgrade_scope_stable_and_counter_change_stales_active_session(){
        let f=fixture();let mut j=f.open(101).unwrap();
        let original=j.provisioning.as_ref().unwrap().scope;
        let mut i=j.provisioning.as_ref().unwrap().installation.clone();i.installed.bundle_version="9.0.0".into();i.installed.source_tree="d".repeat(40);
        i.principal_sha256=hex(&[16;32]);
        assert_eq!(installation_scope(&anchors(),&i).unwrap(),original);
        f.state.lock().unwrap().counter+=1;
        assert!(matches!(j.recheck_at(101),Err(TrustError::Stale)));
    }
    #[test]
    fn installed_provisioned_trust_signed_state_challenge_wrong_issuer_and_cas_replay(){
        let f=fixture();let mut inputs=f.inputs();
        let installation=read_installation(&mut inputs,[9;32]).unwrap();let scope=installation_scope(&inputs.anchors,&installation).unwrap();
        let nonce=[18;32];let signed=inputs.backend.read_state(scope,nonce).unwrap();
        assert!(matches!(verify_state(&inputs,scope,[19;32],signed),Err(TrustError::Rollback)));
        let prior=read_state(&mut inputs,scope).unwrap();
        let mut next=prior.state.clone();next.highest_time=101;
        assert!(matches!(inputs.backend.compare_exchange(scope,prior.counter,[20;32],&next,nonce),Err(TrustError::Rollback)));
        f.state.lock().unwrap().state_signer=15;
        assert!(matches!(read_state(&mut inputs,scope),Err(TrustError::Signature)));
        assert_eq!(f.state.lock().unwrap().floor.sequence,0);
    }

}
