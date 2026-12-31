//! Explicit one-use native developer key review; never substitutes release
//! catalog trust, opens a connection, launches a process or authorizes data.
use super::{Artifacts,Error as TrustError,ExactScope,LaunchReadiness,Provider,RolePins,TrustedCatalog,VerifiedExternal,
    ProviderProfile,PackageBinding,PROFILE_DOMAIN,BINDING_DOMAIN,MAX_ARTIFACT,sha,hex,verify_signed};
use super::super::host_context::{HostContexts,WindowGeneration};
use crate::extensions::registry::{DescriptorQuery,Store};
use std::{sync::{Arc,Mutex},time::{Duration,Instant,SystemTime}};
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

const TTL:Duration=Duration::from_secs(120);
#[derive(Debug,PartialEq,Eq)]
pub(super) enum Error{Invalid,Denied,Expired,Closed,Conflict,Registry,Trust(TrustError),Internal}
type Result<T>=std::result::Result<T,Error>;
fn label(s:&str,max:usize)->bool{!s.is_empty()&&s.len()<=max&&s.bytes().all(|b|(0x20..=0x7e).contains(&b))}
/// Complete immutable snapshot, not a trusted key. Two keys must be distinct
/// and obtained as candidate public keys, never from installed descriptor
/// authority. No private key or credentials are handled.
pub(super) struct Candidate{
    provider_key:[u8;32],publisher_key:[u8;32],profile:Vec<u8>,binding:Vec<u8>,
    profile_sig:[u8;64],binding_sig:[u8;64],p:ProviderProfile,b:PackageBinding,
}
impl Candidate{
    pub(super) fn new(provider_key:[u8;32],publisher_key:[u8;32],a:&Artifacts<'_>)->Result<Self>{
        if provider_key==publisher_key||provider_key==[0;32]||publisher_key==[0;32]||
            a.profile.is_empty()||a.binding.is_empty()||a.profile.len()>MAX_ARTIFACT||a.binding.len()>MAX_ARTIFACT{
            return Err(Error::Invalid)
        }
        let p:ProviderProfile=serde_json::from_slice(a.profile).map_err(|_|Error::Invalid)?;
        let b:PackageBinding=serde_json::from_slice(a.binding).map_err(|_|Error::Invalid)?;
        if [&p.signer,&p.profile_id,&p.provider,&p.provider_version,&p.app_release,&p.os,&p.arch,
            &b.signer,&b.publisher,&b.package_id,&b.package_version,&b.contribution_id].iter().any(|v|!label(v,128))||
            p.signer==b.signer||b.publisher=="giteverything"||b.package_id.starts_with("giteverything."){
            return Err(Error::Invalid)
        }
        let c=Self{provider_key,publisher_key,profile:a.profile.to_vec(),binding:a.binding.to_vec(),
            profile_sig:a.profile_signature.try_into().map_err(|_|Error::Invalid)?,
            binding_sig:a.binding_signature.try_into().map_err(|_|Error::Invalid)?,p,b};
        let cat=c.catalog()?;cat.verify_role_separation().map_err(Error::Trust)?;
        verify_signed(&cat.provider,PROFILE_DOMAIN,&c.profile,&c.profile_sig).map_err(Error::Trust)?;
        verify_signed(&cat.package,BINDING_DOMAIN,&c.binding,&c.binding_sig).map_err(Error::Trust)?;
        Ok(c)
    }
    fn catalog(&self)->Result<TrustedCatalog<'_>>{
        let provider=match self.p.provider.as_str(){
            "opencode"=>Provider::OpenCode,"pi"=>Provider::Pi,_=>return Err(Error::Invalid)
        };
        Ok(TrustedCatalog{
            provider:RolePins{signer:&self.p.signer,key:self.provider_key,raw_sha:sha(&self.profile),
                epoch:self.p.catalog_epoch,minimum_epoch:self.p.catalog_epoch,revoked:false},
            package:RolePins{signer:&self.b.signer,key:self.publisher_key,raw_sha:sha(&self.binding),
                epoch:self.b.catalog_epoch,minimum_epoch:self.b.catalog_epoch,revoked:false},
            provider_family:provider,provider_version:&self.p.provider_version,profile_id:&self.p.profile_id,
            publisher:&self.b.publisher,app_release:&self.p.app_release,os:&self.p.os,arch:&self.p.arch,
        })
    }
    fn artifacts(&self)->Artifacts<'_>{
        Artifacts{profile:&self.profile,binding:&self.binding,profile_signature:&self.profile_sig,binding_signature:&self.binding_sig}
    }
    fn verify(&self,lease:&mut LaunchReadiness,store:&Store,q:&DescriptorQuery<'_>,scope:&ExactScope,
        now:Instant,wall:SystemTime)->Result<VerifiedExternal>{
        lease.check(scope,now).map_err(|e|Error::Trust(TrustError::Selection(e)))?;
        store.with_current_harness_descriptor(q,|observation|Ok(
            self.catalog().and_then(|cat|cat.verify(lease.selected.id,&lease.selected.scope,lease.selected.sha,
                observation,&self.artifacts(),wall).map_err(Error::Trust))
        )).map_err(|_|Error::Registry)?
    }
}
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct EnrollmentId{slot:Uuid,sequence:u64,nonce:Uuid}
struct Pending{id:EnrollmentId,owner:WindowGeneration,candidate:Candidate,lease:LaunchReadiness,proof:VerifiedExternal,expiry:Instant,approved:bool}
#[derive(Default)]
struct State{sequence:u64,pending:Option<Pending>}
pub(super) struct EnrollmentSlot{namespace:Uuid,state:Mutex<State>}
// Separate type, no conversion to release catalog or ExternalConsent.
pub(super) struct DeveloperMetadata{_proof:VerifiedExternal}
impl EnrollmentSlot{
    pub(super) fn new()->Self{Self{namespace:Uuid::new_v4(),state:Mutex::new(State::default())}}
    // Keep independent signed-candidate, native owner, scope and freshness proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn reserve(&self,host:&HostContexts,candidate:Candidate,mut lease:LaunchReadiness,
        store:&Store,q:&DescriptorQuery<'_>,scope:&ExactScope,now:Instant,wall:SystemTime)->Result<(EnrollmentId,String)>{
        let owner=host.current_window().ok_or(Error::Denied)?;
        let proof=candidate.verify(&mut lease,store,q,scope,now,wall)?;
        if !proof.revalidates(&proof){return Err(Error::Registry)}
        if host.current_window()!=Some(owner){return Err(Error::Closed)}
        let expiry=now.checked_add(TTL).ok_or(Error::Expired)?.min(lease.expires);
        if expiry<=now{return Err(Error::Expired)}
        let description=format!("DEVELOPER MODE ONLY - trust these exact public keys for one verification?\n\nProvider signer: {}\nProvider key SHA-256: {}\nPublisher signer: {}\nPublisher key SHA-256: {}\nProvider: {} {}\nProfile SHA-256: {} / epoch {}\nPackage: {} {}\nPackage SHA-256: {}\nBinding SHA-256: {} / epoch {}\nContribution: {}\nExecutable SHA-256: {}\nApp release: {}\nRequested capabilities: {}\n\nCompare both fingerprints against independent trusted sources. This does NOT authorize a connection, plugin execution, shell or data access. Approval is one-use and expires within two minutes.",
            candidate.p.signer,hex(&sha(&candidate.provider_key)),candidate.b.signer,hex(&sha(&candidate.publisher_key)),
            candidate.p.provider,candidate.p.provider_version,hex(&proof.profile_sha),proof.provider_epoch,
            proof.observation.package().id(),proof.observation.package().version(),proof.observation.package().digest(),hex(&proof.binding_sha),
            proof.package_epoch,proof.observation.adapter().id,hex(&proof.binary_sha),proof.observation.app_release(),proof.observation.requested().join(", "));
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_some_and(|p|p.expiry<=now||p.owner!=owner){state.pending=None}
        if state.pending.is_some(){return Err(Error::Conflict)}
        state.sequence=state.sequence.checked_add(1).ok_or(Error::Internal)?;
        let id=EnrollmentId{slot:self.namespace,sequence:state.sequence,nonce:Uuid::new_v4()};
        state.pending=Some(Pending{id,owner,candidate,lease,proof,expiry,approved:false});Ok((id,description))
    }
    // Actual native dialog seam. No frontend command registered; the host
    // selection route is intentionally not integrated until reviewed.
    // Keep independent signed-candidate, native owner, scope and freshness proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn request_native(self:&Arc<Self>,window:&WebviewWindow,host:&HostContexts,candidate:Candidate,lease:LaunchReadiness,
        store:&Store,q:&DescriptorQuery<'_>,scope:&ExactScope)->Result<EnrollmentId>{
        if window.label()!="main"||!window.is_visible().unwrap_or(false)||!window.is_focused().unwrap_or(false){return Err(Error::Denied)}
        let (id,text)=self.reserve(host,candidate,lease,store,q,scope,Instant::now(),SystemTime::now())?;
        let host=host.clone();let weak=Arc::downgrade(self);
        window.dialog().message(text).title("Verify developer signing keys")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Trust once".into(),"Cancel".into()))
            .parent(window).show(move|approved|if let Some(slot)=weak.upgrade(){let _=slot.decision(id,&host,approved,Instant::now());});
        Ok(id)
    }
    pub(super) fn decision(&self,id:EnrollmentId,host:&HostContexts,approved:bool,now:Instant)->Result<()>{
        let owner=host.current_window().ok_or(Error::Closed)?;
        let mut s=self.state.lock().map_err(|_|Error::Internal)?;
        let p=s.pending.as_mut().filter(|p|p.id==id&&p.owner==owner).ok_or(Error::Closed)?;
        if p.approved{return Err(Error::Closed)}
        if !approved||p.expiry<=now{s.pending=None;return Err(if approved{Error::Expired}else{Error::Denied})}
        p.approved=true;Ok(())
    }
    pub(super) fn revoke(&self,id:EnrollmentId,host:&HostContexts)->Result<()>{
        let owner=host.current_window().ok_or(Error::Closed)?;
        let mut s=self.state.lock().map_err(|_|Error::Internal)?;
        if s.pending.as_ref().is_none_or(|p|p.id!=id||p.owner!=owner){return Err(Error::Closed)}
        s.pending=None;Ok(())
    }
    // Keep independent signed-candidate, native owner, scope and freshness proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn consume(&self,id:EnrollmentId,host:&HostContexts,store:&Store,q:&DescriptorQuery<'_>,
        scope:&ExactScope,now:Instant,wall:SystemTime)->Result<DeveloperMetadata>{
        let owner=host.current_window().ok_or(Error::Closed)?;
        // Host generation -> Store ordinary -> descriptor -> epochs -> slot. Take
        // approved exact candidate once, reverify held selection and current
        // registry, never export a caller-selected trust root.
        let result=host.with_window_generation(owner,||store.with_current_harness_descriptor(q,|observation|Ok((||{
            let mut state=self.state.lock().map_err(|_|Error::Internal)?;
            let pending=state.pending.as_ref().filter(|p|p.id==id&&p.owner==owner).ok_or(Error::Closed)?;
            if !pending.approved{return Err(Error::Denied)}
            let mut p=state.pending.take().ok_or(Error::Closed)?;
            if p.expiry<=now{return Err(Error::Expired)}
            p.lease.check(scope,now).map_err(|e|Error::Trust(TrustError::Selection(e)))?;
            let proof=p.candidate.catalog()?.verify(p.lease.selected.id,&p.lease.selected.scope,p.lease.selected.sha,
                observation,&p.candidate.artifacts(),wall).map_err(Error::Trust)?;
            if !p.proof.revalidates(&proof){return Err(Error::Registry)}
            Ok(DeveloperMetadata{_proof:proof})
        })()))).ok_or(Error::Closed)?;
        match result{Ok(result)=>result,Err(_)=>{let _=self.revoke(id,host);Err(Error::Registry)}}
    }
}
