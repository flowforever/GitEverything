//! Native-owned Worker invocation handshake. No IPC, renderer input, signing
//! key, arbitrary path, worker launch, or permission elevation. A real
//! authenticated installed deployment and independently enrolled owner are
//! prerequisites even to display an execution confirmation.
use super::{enrollment::{self,AdmittedInactive,EnrollmentDenied,QuarantinedInactiveConsent,QuarantinedEnrollmentOffer,ExecutionConsentDenied,ExecutionOffer},*};
use crate::extensions::broker::{
    harness_selection::host_context::live_target::{WorkerTargetLease,QuarantineOwner},
    worker_provenance::{InstalledInvocationTrust,InvocationTrustView,AuthenticatedDeploymentCandidate},
    component_snapshot::abi2_catalog::{CompatibleAbi2Package,inactive_admission::{Abi2InactiveRegistry,AdmissionDenied,NativeOffer,AdmittedAbi2Inactive,SnapshotInvocationGrant}},
};
use super::{output_publication::NativeStatusRequest,registered_snapshot_transport::{RegisteredSnapshotTransport,RegisteredLaunch,RegisteredPublicationPermit}};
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
impl From<AdmissionDenied> for NativeInvocationDenied{
    fn from(e:AdmissionDenied)->Self{match e{
        AdmissionDenied::TrustUnavailable=>Self::SignedDeploymentUnavailable,
        AdmissionDenied::Owner=>Self::ContextUnavailable,AdmissionDenied::Signature=>Self::OwnerConsentUnavailable,
        AdmissionDenied::Stale=>Self::Expired,AdmissionDenied::Package=>Self::InstalledComponentUnavailable,
        AdmissionDenied::State=>Self::State,
    }}
}
impl From<EnrollmentDenied> for NativeInvocationDenied{
    fn from(e:EnrollmentDenied)->Self{match e{
        EnrollmentDenied::TrustUnavailable|EnrollmentDenied::WorkerUnavailable=>Self::SignedDeploymentUnavailable,
        EnrollmentDenied::OwnerConsentRequired=>Self::OwnerConsentUnavailable,
        EnrollmentDenied::Stale=>Self::Expired,
        EnrollmentDenied::InvalidCatalog|EnrollmentDenied::SnapshotUnavailable=>Self::InstalledComponentUnavailable,
        EnrollmentDenied::State=>Self::State,
    }}
}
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
    abi2_inactive:Abi2InactiveRegistry,
    slot:Arc<PromptSlot>,
    output:super::output_publication::PublicationGate,
}
impl NativeInvocationBroker{
    pub(crate) fn new()->Self{
        Self{registry:ExecutableRegistry::new(),abi2_inactive:Abi2InactiveRegistry::new(),slot:Arc::new(PromptSlot::default()),output:super::output_publication::PublicationGate::default()}
    }
    // Native window/context teardown retires the current exact slot. The
    // physical dialog remains occupied until its callback actually closes.
    pub(crate) fn retire_context(&self){
        self.output.retire_context();
        self.abi2_inactive.retire_context();
        if let Ok(mut slot)=self.slot.0.lock(){
            if let Some(s)=slot.as_mut(){s.cancelled=true;}
        }
    }
    /// Inactive enrollment stays separate from execution. The native trusted
    /// catalog/owner path uses this exact broker-owned registry; it cannot
    /// acquire a grant from an SDK/readiness response.
    pub(in crate::extensions::broker) fn registry(&self)->&ExecutableRegistry{&self.registry}
    /// Native-only intake of an independently signed inactive receipt. The
    /// Store root/version comes from the exact native app, never a renderer
    /// path or package source. Existing Settings Request enable remains a
    /// read-only denial. Catalog/owner signer provisioning still external.
    pub(in crate::extensions::broker) fn admit_inactive<'a>(&'a self,window:&WebviewWindow,
        consent:QuarantinedInactiveConsent,trust:InstalledInvocationTrust,view:&InvocationTrustView)
        ->NativeResult<AdmittedInactive<'a>>{
        use tauri::Manager;
        let owner=QuarantineOwner::capture(window).map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let app=window.app_handle();
        let managed=app.try_state::<NativeInvocationBroker>().ok_or(NativeInvocationDenied::ContextUnavailable)?;
        if !std::ptr::eq(&*managed,self){return Err(NativeInvocationDenied::ContextUnavailable);}
        if app.config().identifier!=crate::app_identity::APP_IDENTIFIER{return Err(NativeInvocationDenied::ContextUnavailable);}
        let root=app.path().app_data_dir().map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let store=crate::extensions::registry::Store::new(root,env!("CARGO_PKG_VERSION").into(),app.package_info().version.to_string());
        AdmittedInactive::admit(&self.registry,store,consent,trust,view,owner,window).map_err(NativeInvocationDenied::from)
    }
    /// Native-only inactive enrollment confirmation. Signed catalog bytes
    /// must be acquired by the independent native release provider, not a
    /// renderer command. The app-installed protected trust factory denies
    /// before any modal until genuinely provisioned. No signer is created.
    pub(in crate::extensions::broker) async fn request_inactive<'a>(&'a self,window:&WebviewWindow,
        exact:&crate::extensions::registry::executable_quarantine::Exact,
        raw_catalog:&[u8],catalog_signature:&[u8])->NativeResult<NativeInactiveDecision<'a>>{
        use tauri::Manager;
        let owner=QuarantineOwner::capture(window).map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let app=window.app_handle();
        let managed=app.try_state::<NativeInvocationBroker>().ok_or(NativeInvocationDenied::ContextUnavailable)?;
        if !std::ptr::eq(&*managed,self)||app.config().identifier!=crate::app_identity::APP_IDENTIFIER{return Err(NativeInvocationDenied::ContextUnavailable);}
        let root=app.path().app_data_dir().map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let store=crate::extensions::registry::Store::new(root,env!("CARGO_PKG_VERSION").into(),app.package_info().version.to_string());
        let mut trust=InstalledInvocationTrust::from_installed_app(app).map_err(|_|NativeInvocationDenied::SignedDeploymentUnavailable)?;
        trust.require_platform_provisioning().map_err(|_|NativeInvocationDenied::SignedDeploymentUnavailable)?;
        let(offer,view)=enrollment::offer_quarantined_trusted(&self.registry,&store,exact,raw_catalog,catalog_signature,&mut trust).map_err(NativeInvocationDenied::from)?;
        let deadline=offer.expires();
        let reservation=self.slot.reserve(deadline)?;
        let challenge=sha(offer.challenge_bytes());
        let mut decision=NativeInactiveDecision{broker:self,reservation,owner,store,trust,view,offer,challenge};
        decision.recheck(window)?;
        let text=decision.offer.native_review_text();
        let(tx,rx)=tokio::sync::oneshot::channel();
        let slot=Arc::clone(&decision.reservation.slot);let token=decision.reservation.token;
        slot.opened(token)?;
        window.dialog().message(text).title("Approve exact inactive extension").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Approve inactive only".into(),"Cancel".into())).parent(window)
            .show(move|approved|{slot.closed(token);let _=tx.send(approved);});
        let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),rx).await
            .map_err(|_|NativeInvocationDenied::Expired)?.map_err(|_|NativeInvocationDenied::Cancelled)?;
        if !approved{return Err(NativeInvocationDenied::Cancelled)}
        decision.recheck(window)?;
        Ok(decision)
    }

    /// Separate native ABI2 inactive admission. The exact compatible
    /// package must already be authenticated by the protected ABI2 catalog.
    /// No renderer route or owner signer is provided here; unavailable
    /// protected policy denies before the shared native dialog is opened.
    pub(in crate::extensions::broker) async fn request_abi2_inactive<'a>(&'a self,window:&WebviewWindow,
        package:CompatibleAbi2Package,worker:&mut AuthenticatedDeploymentCandidate)->NativeResult<NativeAbi2InactiveDecision<'a>>{
        use tauri::Manager;
        let app=window.app_handle();
        let managed=app.try_state::<NativeInvocationBroker>().ok_or(NativeInvocationDenied::ContextUnavailable)?;
        if !std::ptr::eq(&*managed,self)||app.config().identifier!=crate::app_identity::APP_IDENTIFIER{
            return Err(NativeInvocationDenied::ContextUnavailable);
        }
        let offer=self.abi2_inactive.begin_native(window,package,worker)?;
        let deadline=offer.expires();let reservation=self.slot.reserve(deadline)?;
        let challenge=sha(offer.challenge_bytes(window)?);
        let decision=NativeAbi2InactiveDecision{broker:self,reservation,offer,challenge};
        decision.recheck(window)?;
        let text=decision.offer.native_review_text();let(tx,rx)=tokio::sync::oneshot::channel();
        let slot=Arc::clone(&decision.reservation.slot);let token=decision.reservation.token;
        slot.opened(token)?;
        window.dialog().message(text).title("Approve exact inactive ABI2 extension").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Approve inactive only".into(),"Cancel".into())).parent(window)
            .show(move|approved|{slot.closed(token);let _=tx.send(approved);});
        let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),rx).await
            .map_err(|_|NativeInvocationDenied::Expired)?.map_err(|_|NativeInvocationDenied::Cancelled)?;
        if !approved{return Err(NativeInvocationDenied::Cancelled);}
        decision.recheck(window)?;Ok(decision)
    }

    /// Actual native status capture step for ABI2. The independently issued
    /// snapshot permission is opaque and uninhabited today. No renderer
    /// path, counts, bytes or owner token are accepted.
    pub(super) async fn capture_abi2_status(&self,window:&WebviewWindow,
        permission:crate::extensions::broker::harness_selection::host_context::live_target::status_capture::StatusSnapshotPermit)
        ->NativeResult<(WorkerTargetLease,NativeStatusRequest)>{
        use tauri::Manager;
        let app=window.app_handle();
        let managed=app.try_state::<NativeInvocationBroker>().ok_or(NativeInvocationDenied::ContextUnavailable)?;
        if !std::ptr::eq(&*managed,self)||app.config().identifier!=crate::app_identity::APP_IDENTIFIER{return Err(NativeInvocationDenied::ContextUnavailable);}
        let target=WorkerTargetLease::capture(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let status=RegisteredSnapshotTransport::capture_native(window,&target,permission).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        Ok((target,status))
    }
    /// Join only the broker's own distinct ABI2 inactive admission to
    /// actual native status, separate invocation/launch/publication grants.
    /// This prepares an exact private frame; no OS launch or worker output
    /// delivery is authorized by this application bridge.
    // Distinct affine invocation, launch and publication inputs stay explicit in the broker.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn prepare_abi2_registered<'a>(&self,window:&WebviewWindow,
        admitted:&'a AdmittedAbi2Inactive<'_>,worker:&mut AuthenticatedDeploymentCandidate,
        target:&WorkerTargetLease,status:NativeStatusRequest,grant:SnapshotInvocationGrant,
        launch:RegisteredLaunch,publication:RegisteredPublicationPermit)->NativeResult<RegisteredSnapshotTransport<'a>>{
        use tauri::Manager;
        let app=window.app_handle();let managed=app.try_state::<NativeInvocationBroker>().ok_or(NativeInvocationDenied::ContextUnavailable)?;
        if !std::ptr::eq(&*managed,self)||app.config().identifier!=crate::app_identity::APP_IDENTIFIER||
            !admitted.is_for(&self.abi2_inactive){return Err(NativeInvocationDenied::ContextUnavailable);}
        RegisteredSnapshotTransport::prepare_native(admitted,worker,window,target,status,grant,launch,publication).await
            .map_err(|_|NativeInvocationDenied::OsEnforcementUnavailable)
    }

    /// The only supported transform input is the exact prepared immutable
    /// checkout HEAD. No argument accepts a path, provider, account, guest
    /// bytes, arbitrary transform data or a renderer approval flag.
    pub(in crate::extensions::broker) async fn request<'a>(
        &'a self,window:&WebviewWindow,mut admitted:AdmittedInactive<'a>,
    )->NativeResult<NativeOwnerDecision<'a>>{
        if !admitted.is_for(&self.registry){return Err(NativeInvocationDenied::InstalledComponentUnavailable);}
        let identity=admitted.identity().clone();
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
        let(offer,view)=admitted.offer_head(window,target.context().clone(),&input,lifetime).map_err(NativeInvocationDenied::from)?;
        let reservation=self.slot.reserve(deadline)?;
        target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        reservation.slot.check(reservation.token)?;
        admitted.recheck_inactive(window).map_err(NativeInvocationDenied::from)?;
        target.confirm_current_head_generation().map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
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
        admitted.recheck_inactive(window).map_err(NativeInvocationDenied::from)?;
        target.confirm_current_head_generation().map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        Ok(NativeOwnerDecision{broker:self,reservation,target,admitted,view,offer,input,challenge})
    }
}
fn hex(bytes:&[u8])->String{bytes.iter().map(|x|format!("{x:02x}")).collect()}

/// Affirmative native inactive-only choice still requires the independent
/// exact owner signature. Dropping the result retires the exact new row.
#[must_use="inactive ABI2 choice only; not an execution grant"]
pub(in crate::extensions::broker) struct NativeAbi2InactiveDecision<'a>{
    broker:&'a NativeInvocationBroker,reservation:Reservation,offer:NativeOffer,challenge:[u8;32],
}
impl<'a> NativeAbi2InactiveDecision<'a>{
    fn recheck(&self,window:&WebviewWindow)->NativeResult<()>{
        self.reservation.slot.check(self.reservation.token)?;
        if sha(self.offer.challenge_bytes(window)?)!=self.challenge{return Err(NativeInvocationDenied::State);}
        self.reservation.slot.check(self.reservation.token)
    }
    pub(in crate::extensions::broker) fn challenge_bytes(&self,window:&WebviewWindow)->NativeResult<&[u8]>{
        self.recheck(window)?;Ok(self.offer.challenge_bytes(window)?)
    }
    pub(in crate::extensions::broker) fn cancel(self)->NativeResult<()>{self.reservation.slot.cancel(self.reservation.token)}
    pub(in crate::extensions::broker) fn finish(self,window:&WebviewWindow,
        worker:&mut AuthenticatedDeploymentCandidate,signature:&[u8])->NativeResult<AdmittedAbi2Inactive<'a>>{
        self.recheck(window)?;
        let Self{broker,reservation,offer,challenge:_}=self;
        let inactive=broker.abi2_inactive.approve_native(window,offer,worker,signature)?;
        reservation.slot.check(reservation.token)?;
        Ok(inactive)
    }
}

/// A native affirmative inactive-only decision, bound to the original
/// window generation, durable quarantine, protected trust, and one physical
/// broker slot. It is not a signature, capability or executable grant. No
/// renderer serialization, clone, or arbitrary input constructor.
#[must_use="inactive decision only; dropping retires the exact native prompt"]
pub(in crate::extensions::broker) struct NativeInactiveDecision<'a>{
    broker:&'a NativeInvocationBroker,reservation:Reservation,owner:QuarantineOwner,
    store:crate::extensions::registry::Store,trust:InstalledInvocationTrust,
    view:InvocationTrustView,offer:QuarantinedEnrollmentOffer,challenge:[u8;32],
}
impl<'a> NativeInactiveDecision<'a>{
    fn recheck(&mut self,window:&WebviewWindow)->NativeResult<()>{
        self.reservation.slot.check(self.reservation.token)?;
        self.owner.recheck(window).map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        if sha(self.offer.challenge_bytes())!=self.challenge{return Err(NativeInvocationDenied::State);}
        enrollment::recheck_quarantined_trusted(&self.broker.registry,&self.store,&self.offer,&mut self.trust,&self.view).map_err(NativeInvocationDenied::from)?;
        self.owner.recheck(window).map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        self.reservation.slot.check(self.reservation.token)
    }
    /// Only a real independently provisioned owner signer consumes these
    /// exact challenge bytes; a native dialog result is not a signature.
    pub(in crate::extensions::broker) fn challenge_bytes(&mut self,window:&WebviewWindow)->NativeResult<&[u8]>{
        self.recheck(window)?;
        Ok(self.offer.challenge_bytes())
    }
    pub(in crate::extensions::broker) fn cancel(self)->NativeResult<()>{self.reservation.slot.cancel(self.reservation.token)}
    /// Consume exactly one affirmative native choice plus independent signed
    /// owner receipt. The original window owner, Store and trust are retained,
    /// not recaptured. Existing native admission checks the protected service
    /// and atomically owns/retire the inactive row; durable quarantine stays
    /// disabled. A retired prompt after admission drops the exact row.
    pub(in crate::extensions::broker) fn finish(mut self,window:&WebviewWindow,owner_signature:&[u8])->NativeResult<AdmittedInactive<'a>>{
        self.recheck(window)?;
        let Self{broker,reservation,owner,store,mut trust,view,offer,challenge:_}=self;
        let consent=enrollment::approve_quarantined_trusted(&broker.registry,&store,offer,owner_signature,&mut trust,&view).map_err(NativeInvocationDenied::from)?;
        owner.recheck(window).map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        reservation.slot.check(reservation.token)?;
        let admitted=AdmittedInactive::admit(&broker.registry,store,consent,trust,&view,owner,window).map_err(NativeInvocationDenied::from)?;
        reservation.slot.check(reservation.token)?;
        Ok(admitted)
    }
}

/// This affine native callback decision is not a release signature, owner
/// signature, launch capability or completed operation. No Deserialize/Clone.
pub(in crate::extensions::broker) struct NativeOwnerDecision<'a>{
    broker:&'a NativeInvocationBroker,
    reservation:Reservation,
    target:WorkerTargetLease,
    admitted:AdmittedInactive<'a>,
    view:InvocationTrustView,
    offer:ExecutionOffer,
    input:Vec<u8>,
    challenge:[u8;32],
}
impl<'a> NativeOwnerDecision<'a>{
    /// Only a real, independent native owner signer may consume these bytes.
    /// The SDK/renderer cannot sign a native decision or replay another one.
    pub(in crate::extensions::broker) fn challenge_bytes(&mut self,window:&WebviewWindow)->NativeResult<&[u8]>{
        self.reservation.slot.check(self.reservation.token)?;
        self.admitted.recheck_inactive(window).map_err(NativeInvocationDenied::from)?;
        self.target.confirm_current_head_generation().map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        let bytes=self.offer.challenge_bytes();
        if sha(bytes)!=self.challenge{return Err(NativeInvocationDenied::State)}
        Ok(bytes)
    }
    pub(in crate::extensions::broker) fn cancel(self)->NativeResult<()>{
        self.reservation.slot.cancel(self.reservation.token)
    }
    /// Consume exactly one dialog decision and independent owner signature.
    /// Supported real Linux HEAD preflight stages the held authenticated
    /// image without removing its original protected trust session. The
    /// returned object is explicitly non-launchable, not readiness or grant.
    pub(in crate::extensions::broker) async fn finish(self,window:&WebviewWindow,
        owner_signature:&[u8])->NativeResult<NativeStagedHead<'a>>{
        let Self{broker,reservation,target,mut admitted,view,offer,input,challenge}=self;
        reservation.slot.check(reservation.token)?;
        if sha(offer.challenge_bytes())!=challenge{return Err(NativeInvocationDenied::State)}
        target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        reservation.slot.check(reservation.token)?;
        let authorized=admitted.approve_head(window,offer,target.context(),&input,&view,owner_signature).map_err(NativeInvocationDenied::from)?;
        target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        reservation.slot.check(reservation.token)?;
        #[cfg(all(target_os="linux",target_arch="x86_64"))]
        {
            let prepared=admitted.prepare_head_frame(window,authorized,target.context(),&input,&view).map_err(NativeInvocationDenied::from)?;
            target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
            reservation.slot.check(reservation.token)?;
            let image=admitted.stage_head_image(window,&view).map_err(NativeInvocationDenied::from)?;
            // No native slot/launch/reaper authority exists. Only this opaque
            // stage may be returned, following a second full exact recheck.
            NativeStagedHead{broker,reservation,target,admitted,view,input,prepared,image}.recheck(window).await
        }
        #[cfg(not(all(target_os="linux",target_arch="x86_64")))]
        {
            // This platform has no native staging authority; retain the exact denial.
            let _ = broker;
            Err(admitted.deny_head_preflight(window,authorized,target.context(),&input,&view).into())
        }
    }

}

/// Affine non-launchable staged native HEAD object. Never passed to a guest,
/// renderer, executable activation or typed Worktree status publisher. Real
/// independent confinement/atomic launcher, durable reaper/cleanup receipt
/// and separate typed contribution/status permission still required. No
/// public frame/FD/operation extraction or constructor.
#[cfg(all(target_os="linux",target_arch="x86_64"))]
#[must_use="non-launchable signed stage; dropping retires its private native decision"]
pub(in crate::extensions::broker) struct NativeStagedHead<'a>{
    broker:&'a NativeInvocationBroker,reservation:Reservation,target:WorkerTargetLease,
    admitted:AdmittedInactive<'a>,view:InvocationTrustView,input:Vec<u8>,prepared:enrollment::HeadPrelaunch,
    image:crate::extensions::broker::worker_provenance::TrustBoundStagedImage,
}
#[cfg(all(target_os="linux",target_arch="x86_64"))]
impl<'a> NativeStagedHead<'a>{
    /// Consume self on any failure; a stale stage cannot be revived after
    /// restored bytes/policy/target. No lock across native IO or async checks.
    pub(in crate::extensions::broker) async fn recheck(mut self,window:&WebviewWindow)->NativeResult<Self>{
        self.reservation.slot.check(self.reservation.token)?;
        self.target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        self.admitted.recheck_head_stage(window,&self.view,&mut self.image,&self.prepared,self.target.context(),&self.input)
            .map_err(NativeInvocationDenied::from)?;
        self.target.recheck(window).await.map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        self.reservation.slot.check(self.reservation.token)?;
        self.admitted.recheck_inactive(window).map_err(NativeInvocationDenied::from)?;
        self.target.confirm_current_head_generation().map_err(|_|NativeInvocationDenied::ContextUnavailable)?;
        Ok(self)
    }
}
#[cfg(not(all(target_os="linux",target_arch="x86_64")))]
pub(in crate::extensions::broker) struct NativeStagedHead<'a>{
    _unavailable:std::convert::Infallible,_lifetime:std::marker::PhantomData<&'a NativeInvocationBroker>,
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
