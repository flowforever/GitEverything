//! Native-owned Worker invocation handshake. No IPC, renderer input, signing
//! key, arbitrary path, worker launch, or permission elevation. A real
//! authenticated installed deployment and independently enrolled owner are
//! prerequisites even to display an execution confirmation.
use super::{enrollment::{self,ExecutionConsentDenied,ExecutionOffer},*};
use crate::extensions::broker::{
    harness_selection::host_context::live_target::WorkerTargetLease,
    worker_provenance::{InstalledInvocationTrust,InvocationTrustView},
};
use std::sync::Arc;
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};

/// Machine-readable native failure reasons. None conveys a grant, run ID,
/// command, path, or a claim that a physical platform was validated.
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(in crate::extensions::broker) enum NativeInvocationDenied{
    ContextUnavailable,Busy,Cancelled,Expired,State,
    SignedDeploymentUnavailable,OwnerConsentUnavailable,
    InstalledComponentUnavailable,UnsupportedPlatform,InvalidInput,
    OsEnforcementUnavailable,
}
type NativeResult<T>=std::result::Result<T,NativeInvocationDenied>;
impl From<ExecutionConsentDenied> for NativeInvocationDenied{
    fn from(e:ExecutionConsentDenied)->Self{
        match e{
            ExecutionConsentDenied::TrustUnavailable|ExecutionConsentDenied::WorkerUnavailable=>Self::SignedDeploymentUnavailable,
            ExecutionConsentDenied::UnsupportedPlatform=>Self::UnsupportedPlatform,
            ExecutionConsentDenied::InvalidInput=>Self::InvalidInput,
            ExecutionConsentDenied::NotEnrolled=>Self::InstalledComponentUnavailable,
            ExecutionConsentDenied::OwnerConsentRequired=>Self::OwnerConsentUnavailable,
            ExecutionConsentDenied::Stale=>Self::Expired,
            ExecutionConsentDenied::State=>Self::State,
            ExecutionConsentDenied::EnforcedWorkerUnavailable=>Self::OsEnforcementUnavailable,
        }
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct PromptToken(Uuid);
struct PromptState{token:PromptToken,deadline:Instant,cancelled:bool,dialog_open:bool,retired:bool}
#[derive(Default)]
struct PromptSlot(Mutex<Option<PromptState>>);
impl PromptSlot{
    fn reserve(self:&Arc<Self>,deadline:Instant)->NativeResult<Reservation>{
        if deadline<=Instant::now(){return Err(NativeInvocationDenied::Expired)}
        let mut slot=self.0.lock().map_err(|_|NativeInvocationDenied::State)?;
        // Never open a second physical native dialog while an earlier dialog
        // is still visible, even if the first's future timed out or cancelled.
        if slot.is_some(){return Err(NativeInvocationDenied::Busy)}
        let token=PromptToken(Uuid::new_v4());
        *slot=Some(PromptState{token,deadline,cancelled:false,dialog_open:false,retired:false});
        Ok(Reservation{slot:Arc::clone(self),token})
    }
    fn check(&self,token:PromptToken)->NativeResult<()>{
        let slot=self.0.lock().map_err(|_|NativeInvocationDenied::State)?;
        let s=slot.as_ref().filter(|s|s.token==token&&!s.retired).ok_or(NativeInvocationDenied::Cancelled)?;
        if s.cancelled{return Err(NativeInvocationDenied::Cancelled)}
        if Instant::now()>=s.deadline{return Err(NativeInvocationDenied::Expired)}
        Ok(())
    }
    fn opened(&self,token:PromptToken)->NativeResult<()>{
        let mut slot=self.0.lock().map_err(|_|NativeInvocationDenied::State)?;
        let s=slot.as_mut().filter(|s|s.token==token&&!s.retired&&!s.dialog_open).ok_or(NativeInvocationDenied::State)?;
        if s.cancelled{return Err(NativeInvocationDenied::Cancelled)}
        if Instant::now()>=s.deadline{return Err(NativeInvocationDenied::Expired)}
        s.dialog_open=true;Ok(())
    }
    fn closed(&self,token:PromptToken){
        if let Ok(mut slot)=self.0.lock(){if let Some(s)=slot.as_mut().filter(|s|s.token==token&&s.dialog_open){
            s.dialog_open=false;if s.retired{*slot=None}
        }}
    }
    fn retire(&self,token:PromptToken){
        if let Ok(mut slot)=self.0.lock(){if let Some(s)=slot.as_mut().filter(|s|s.token==token){
            s.retired=true;if !s.dialog_open{*slot=None}
        }}
    }
    fn cancel(&self,token:PromptToken)->NativeResult<()>{
        let mut slot=self.0.lock().map_err(|_|NativeInvocationDenied::State)?;
        let s=slot.as_mut().filter(|s|s.token==token&&!s.retired).ok_or(NativeInvocationDenied::Cancelled)?;
        s.cancelled=true;Ok(())
    }
}
struct Reservation{slot:Arc<PromptSlot>,token:PromptToken}
impl Drop for Reservation{fn drop(&mut self){self.slot.retire(self.token)}}

/// A broker instance owns its immutable native registry and the one physical
/// consent slot. No substitute registry or cloned native offer can be bound.
pub(crate) struct NativeInvocationBroker{
    registry:ExecutableRegistry,
    slot:Arc<PromptSlot>,
    output:super::output_publication::PublicationGate,
}
impl NativeInvocationBroker{
    pub(crate) fn new()->Self{
        Self{registry:ExecutableRegistry::new(),slot:Arc::new(PromptSlot::default()),output:super::output_publication::PublicationGate::default()}
    }
    // Native window/context teardown retires the current exact slot. The
    // physical dialog remains occupied until its callback actually closes.
    pub(crate) fn retire_context(&self){
        self.output.retire_context();
        if let Ok(mut slot)=self.slot.0.lock(){
            if let Some(s)=slot.as_mut(){s.cancelled=true;}
        }
    }
    /// Inactive enrollment stays separate from execution. The native trusted
    /// catalog/owner path uses this exact broker-owned registry; it cannot
    /// acquire a grant from an SDK/readiness response.
    pub(in crate::extensions::broker) fn registry(&self)->&ExecutableRegistry{&self.registry}
    /// The only supported transform input is the exact prepared immutable
    /// checkout HEAD. No argument accepts a path, provider, account, guest
    /// bytes, arbitrary transform data or a renderer approval flag.
    pub(in crate::extensions::broker) async fn request<'a>(
        &'a self,window:&WebviewWindow,identity:&InstalledComponentIdentity,
        mut trust:InstalledInvocationTrust,
    )->NativeResult<NativeOwnerDecision<'a>>{
        let target=WorkerTargetLease::capture(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let input=target.input();
        let now=Instant::now();
        // The existing signed offer uses exact integer milliseconds and a
        // ten-second maximum. The context deadline can only shorten it.
        let millis=target.deadline().saturating_duration_since(now).as_millis().min(MAX_LIFETIME.as_millis());
        if millis==0{return Err(NativeInvocationDenied::Expired)}
        let lifetime=Duration::from_millis(millis as u64);
        let deadline=now.checked_add(lifetime).ok_or(NativeInvocationDenied::State)?;
        // Existing actual signed deployment verification + inactive enrollment
        // + current host policy. No dialog at all if trust is missing.
        let (offer,view)=enrollment::offer_trusted(&self.registry,identity,target.context().clone(),
            &input,lifetime,&mut trust).map_err(NativeInvocationDenied::from)?;
        let reservation=self.slot.reserve(deadline)?;
        target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        reservation.slot.check(reservation.token)?;
        let challenge=sha(offer.challenge_bytes());
        let text=format!("Approve exactly one isolated zero-import transform?\n\nPlugin: {} @ {}\nPackage SHA-256: {}\nComponent SHA-256: {}\nPrepared HEAD: {}\nInput: immutable commit identifier only ({} bytes)\nConsent challenge SHA-256: {}\n\nThis native decision alone cannot grant execution. An independently authenticated owner signature and enforced Worker are mandatory. No Git write, filesystem, provider, network or credentials are authorized.",
            identity.id,identity.version,hex(&identity.package_digest),hex(&identity.component_digest),
            target.context().head(),input.len(),hex(&challenge));
        let (tx,rx)=tokio::sync::oneshot::channel();
        let slot=Arc::clone(&reservation.slot);let token=reservation.token;
        slot.opened(token)?;
        window.dialog().message(text).title("Approve exact Worker transform").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Approve once".into(),"Cancel".into())).parent(window)
            .show(move|approved|{slot.closed(token);let _=tx.send(approved);});
        let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),rx).await
            .map_err(|_|NativeInvocationDenied::Expired)?.map_err(|_|NativeInvocationDenied::Cancelled)?;
        if !approved{return Err(NativeInvocationDenied::Cancelled)}
        reservation.slot.check(token)?;
        target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        reservation.slot.check(token)?;
        Ok(NativeOwnerDecision{broker:self,reservation,target,trust,view,offer,input,challenge})
    }
}
fn hex(bytes:&[u8])->String{bytes.iter().map(|x|format!("{x:02x}")).collect()}

/// This affine native callback decision is not a release signature, owner
/// signature, launch capability or completed operation. No Deserialize/Clone.
pub(in crate::extensions::broker) struct NativeOwnerDecision<'a>{
    broker:&'a NativeInvocationBroker,
    reservation:Reservation,
    target:WorkerTargetLease,
    trust:InstalledInvocationTrust,
    view:InvocationTrustView,
    offer:ExecutionOffer,
    input:Vec<u8>,
    challenge:[u8;32],
}
impl NativeOwnerDecision<'_>{
    /// Only a real, independent native owner signer may consume these bytes.
    /// The SDK/renderer cannot sign a native decision or replay another one.
    pub(in crate::extensions::broker) fn challenge_bytes(&self)->NativeResult<&[u8]>{
        self.reservation.slot.check(self.reservation.token)?;
        let bytes=self.offer.challenge_bytes();
        if sha(bytes)!=self.challenge{return Err(NativeInvocationDenied::State)}
        Ok(bytes)
    }
    pub(in crate::extensions::broker) fn cancel(self)->NativeResult<()>{
        self.reservation.slot.cancel(self.reservation.token)
    }
    /// Consume exactly one dialog decision and the independent owner signature.
    /// Existing final preflight retains closed OS authority, never weakening
    /// it into a worker command or a synthetic test grant.
    pub(in crate::extensions::broker) async fn finish(self,window:&WebviewWindow,
        owner_signature:&[u8])->NativeInvocationDenied{
        let Self{broker,reservation,target,mut trust,view,offer,input,challenge}=self;
        if let Err(e)=reservation.slot.check(reservation.token){return e}
        if sha(offer.challenge_bytes())!=challenge{return NativeInvocationDenied::State}
        if target.recheck(window).await.is_err(){return NativeInvocationDenied::ContextUnavailable}
        if let Err(e)=reservation.slot.check(reservation.token){return e}
        let authorization=match enrollment::approve_trusted(&broker.registry,offer,target.context(),
            &input,&mut trust,&view,owner_signature){Ok(a)=>a,Err(e)=>return e.into()};
        if target.recheck(window).await.is_err(){return NativeInvocationDenied::ContextUnavailable}
        if let Err(e)=reservation.slot.check(reservation.token){return e}
        enrollment::preflight_trusted(&broker.registry,authorization,target.context(),&input,&mut trust,&view).into()
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn slot()->Arc<PromptSlot>{Arc::new(PromptSlot::default())}
    fn deadline()->Instant{Instant::now()+Duration::from_secs(5)}
    #[test]
    fn native_worker_prompt_cancelled_or_dropped_keeps_physical_slot_until_close(){
        let s=slot();let first=s.reserve(deadline()).unwrap();let token=first.token;
        s.opened(token).unwrap();s.cancel(token).unwrap();
        assert_eq!(s.check(token),Err(NativeInvocationDenied::Cancelled));
        drop(first);assert!(matches!(s.reserve(deadline()),Err(NativeInvocationDenied::Busy)));
        s.closed(token);let next=s.reserve(deadline()).unwrap();
        s.closed(token);assert!(s.check(next.token).is_ok());
        assert_eq!(s.cancel(token),Err(NativeInvocationDenied::Cancelled));
    }
    #[test]
    fn native_worker_prompt_callback_cannot_retire_new_owner_or_reopen_old_dialog(){
        let s=slot();let first=s.reserve(deadline()).unwrap();let token=first.token;
        s.opened(token).unwrap();assert_eq!(s.opened(token),Err(NativeInvocationDenied::State));
        s.closed(token);drop(first);let next=s.reserve(deadline()).unwrap();
        assert!(matches!(s.opened(token),Err(NativeInvocationDenied::State)));
        s.retire(token);assert!(s.check(next.token).is_ok());
        assert!(s.reserve(Instant::now()).is_err());
    }
    #[test]
    fn native_worker_denials_distinguish_owner_release_context_os_and_no_ready_variant(){
        assert_eq!(NativeInvocationDenied::from(ExecutionConsentDenied::TrustUnavailable),NativeInvocationDenied::SignedDeploymentUnavailable);
        assert_eq!(NativeInvocationDenied::from(ExecutionConsentDenied::OwnerConsentRequired),NativeInvocationDenied::OwnerConsentUnavailable);
        assert_eq!(NativeInvocationDenied::from(ExecutionConsentDenied::NotEnrolled),NativeInvocationDenied::InstalledComponentUnavailable);
        assert_eq!(NativeInvocationDenied::from(ExecutionConsentDenied::EnforcedWorkerUnavailable),NativeInvocationDenied::OsEnforcementUnavailable);
        let b=NativeInvocationBroker::new();assert!(b.registry.state.lock().unwrap().installed.is_empty());
        let wire=serde_json::to_value(InvocationAvailability::read()).unwrap();
        assert_eq!(wire,serde_json::json!({"schemaVersion":1,"kind":"unavailable","purpose":"immutable-head-transform",
            "abi":"1.0.0","maxInputBytes":65536,"maxOutputBytes":65536,"maxWallMillis":10000,
            "blockers":["signed-deployment-unavailable","native-owner-issuer-unavailable","installed-executable-unavailable",
                "os-enforcement-unavailable","hard-resource-limits-unavailable","output-publication-unavailable"]}));
    }
}

/// Public-to-host diagnostic for the current executable-disabled release.
/// Fixed ABI/limits, no execution result variant, no trust receipt or handle.
/// This is never consulted as an authority by the broker.
#[derive(Debug,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct InvocationAvailability{
    schema_version:u8,kind:&'static str,purpose:&'static str,abi:&'static str,
    max_input_bytes:usize,max_output_bytes:usize,max_wall_millis:u64,
    blockers:Vec<&'static str>,
}
impl InvocationAvailability{
    pub(crate) fn read()->Self{
        let mut blockers=Vec::with_capacity(6);
        if InstalledInvocationTrust::from_installed_host().is_err(){blockers.push("signed-deployment-unavailable")}
        // These independent production authorities remain absent; a valid
        // static binary, OS probe or SDK manifest cannot make them true.
        blockers.extend(["native-owner-issuer-unavailable","installed-executable-unavailable",
            "os-enforcement-unavailable","hard-resource-limits-unavailable","output-publication-unavailable"]);
        Self{schema_version:1,kind:"unavailable",purpose:"immutable-head-transform",
            abi:crate::extensions::worker_readiness::WORKER_ABI,
            max_input_bytes:MAX_CONTEXT_BYTES,max_output_bytes:MAX_OUTPUT_BYTES,
            max_wall_millis:crate::extensions::worker_readiness::MAX_WALL_MILLIS,blockers}
    }
}
