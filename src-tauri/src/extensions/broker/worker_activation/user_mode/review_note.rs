//! Actual local branch review-note proposal. The guest can only propose
//! bounded text; no store mutation occurs in the fixed Worker invocation.
//! A separate exact native owner confirmation may create an absent note
//! once after a successful run. No overwrite, clear or remote submission.
use super::*;
use crate::extensions::broker::harness_selection::host_context::live_target::user_mode_core_reads::ReviewNoteScope;
const PROPOSAL_TTL:Duration=Duration::from_secs(120);
fn note_text(body:&str)->bool{
    !body.trim().is_empty()&&body.len()<=4096&&
        !body.chars().any(|c|(c.is_control()&&c!='\n')||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{feff}'))
}
pub(super) struct ReviewNoteProposal{scope:ReviewNoteScope,body:String}
pub(super) struct PendingReviewNote{
    token:Uuid,identity:Exact,target:WorkerTargetLease,scope:ReviewNoteScope,body:String,epoch:u64,expires:Instant,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ReviewNoteOffer{token:String}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ReviewNoteCreated{kind:&'static str,created:bool}
fn token(raw:&str)->Result<Uuid>{
    let id=Uuid::parse_str(raw).map_err(|_|unavailable())?;
    if id.is_nil()||id.get_version_num()!=4||id.to_string()!=raw{return Err(unavailable());}Ok(id)
}
fn declared(profile:&UserModeHostManifest)->bool{
    profile.permissions().contains(&UserModeHostPermission::PlatformCapability)&&profile.consumes().iter().any(|req|
        req.capability_id=="giteverything.review-note"&&capability_version_matches("1.0.0",&req.version_range)&&
        req.operations.iter().any(|op|op.name=="propose-create"&&op.kind==CapabilityOperationKind::Request))
}
impl UserModeInvocationContext<'_>{
    pub(in crate::extensions::broker) async fn propose_review_note(&self,window:&WebviewWindow,body:&str,deadline:Instant)->Result<()>{
        if !note_text(body)||!self.approved_permissions.contains(&UserModeHostPermission::PlatformCapability)||
            self.profile().is_none_or(|p|!declared(p)){return Err(unavailable());}
        let deadline=deadline.min(self.deadline);
        self.recheck(window).await?;
        let scope=self.target.capture_review_note_scope(window,deadline).await.map_err(|_|unavailable())?;
        let existing=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
            crate::review_notes::user_mode_read_exact(scope.repo().into(),scope.branch().into()))
            .await.map_err(|_|unavailable())?.map_err(|_|unavailable())?;
        if existing.is_some(){return Err(invalid("A local note already exists for the selected branch."));}
        if self.target.capture_review_note_scope(window,deadline).await.map_err(|_|unavailable())?!=scope{return Err(unavailable());}
        self.confirm_current()?;
        let mut slot=self.review_note.lock().map_err(|_|unavailable())?;
        if slot.is_some()||Instant::now()>=deadline{return Err(unavailable());}
        *slot=Some(ReviewNoteProposal{scope,body:body.into()});Ok(())
    }
    /// Called only in the final successful native current-reply gate. A
    /// failed/trapped/abandoned run drops the private proposal with context.
    pub(super) fn publish_review_note(&self)->Result<Option<ReviewNoteOffer>>{
        let Some(proposal)=self.review_note.lock().map_err(|_|unavailable())?.take()else{return Ok(None);};
        let token=Uuid::new_v4();let expires=self.target.deadline().min(Instant::now()+PROPOSAL_TTL);
        if token.is_nil()||Instant::now()>=expires{return Err(unavailable());}
        let pending=PendingReviewNote{token,identity:self.identity.clone(),target:self.target.duplicate_for_user_mode(),
            scope:proposal.scope,body:proposal.body,epoch:self.lease.epoch,expires};
        *self.runtime.pending_review_note.lock().map_err(|_|unavailable())?=Some(pending);
        Ok(Some(ReviewNoteOffer{token:token.to_string()}))
    }
}
impl UserModeRuntime{
    fn take_review_note(&self,identity:&Exact,owner:Uuid,raw:&str)->Result<PendingReviewNote>{
        let id=token(raw)?;
        let mut slot=self.pending_review_note.lock().map_err(|_|unavailable())?;
        if slot.as_ref().is_none_or(|p|p.token!=id||&p.identity!=identity||p.target.window_nonce()!=owner||
            live_epoch(&self.epoch)!=Some(p.epoch)||Instant::now()>=p.expires){return Err(unavailable());}
        slot.take().ok_or_else(unavailable)
    }
}
async fn current_package(window:&WebviewWindow,identity:&Exact,deadline:Instant)->Result<()>{
    let exact=identity.clone();
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),operation(window.app_handle().clone(),move|store|{
        let(profile,_)=typed_material(&store,&exact)?;
        if !declared(&profile){return Err(unavailable());}Ok(())
    })).await.map_err(|_|unavailable())?
}
#[tauri::command]
pub(crate) async fn executable_user_mode_review_note_dismiss(window:WebviewWindow,identity:Exact,token:String)->Result<bool>{
    let owner=UserModeOwner::capture(&window)?;let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    owner.recheck(&window)?;let _pending=runtime.take_review_note(&identity,owner.window_nonce(),&token)?;Ok(true)
}
#[tauri::command]
pub(crate) async fn executable_user_mode_review_note_create(window:WebviewWindow,identity:Exact,token:String)->Result<ReviewNoteCreated>{
    let owner=UserModeOwner::capture(&window)?;let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve(Some(identity.clone()),owner.window_nonce())?;
    let pending=runtime.take_review_note(&identity,owner.window_nonce(),&token)?;
    let deadline=pending.expires.min(Instant::now()+PROPOSAL_TTL);
    current_package(&window,&identity,deadline).await?;
    if pending.target.capture_review_note_scope(&window,deadline).await.map_err(|_|unavailable())?!=pending.scope{return Err(unavailable());}
    owner.recheck(&window)?;runtime.check(&lease)?;
    let checkout=pending.target.display_checkout().map_err(|_|unavailable())?;
    let message=format!("Create this local Notes for reviewers entry?\n\nCheckout: {checkout}\nBranch: {}\nRevision: {}\nPlugin: {} @ {}\nPackage SHA-256: {}\n\n{}\n\nCreate only if absent. No overwrite, clearing, Git change or remote submission.",
        pending.scope.branch(),pending.target.context().head(),identity.identity.id,identity.identity.version,identity.identity.package_sha256,pending.body);
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        confirm(&window,lease.signal.clone(),"Create proposed local review note",message,"Create note"))
        .await.map_err(|_|unavailable())??;
    current_package(&window,&identity,deadline).await?;owner.recheck(&window)?;runtime.check(&lease)?;
    let permit=UserModeReviewCommit{window:window.clone(),target:pending.target,scope:pending.scope,body:pending.body,
        epoch:runtime.epoch.clone(),expected_epoch:lease.epoch,signal:lease.signal.clone(),deadline};
    // Wait for the actual bounded native commit outcome; do not time out
    // its receipt after the atomic write may already have succeeded.
    let created=crate::review_notes::user_mode_create_exact(permit).await
        .map_err(|_|invalid("Local review note not created; it may already exist or the selected branch changed."))?;
    if !created{return Err(unavailable());}
    // Actual confirmed durable local creation. The result is not a submit.
    Ok(ReviewNoteCreated{kind:"review-note-created",created:true})
}
/// Native caller only, after that exact affirmative dialog. This affine
/// type never leaves the process or comes from a plugin/renderer.
pub(crate) struct UserModeReviewCommit{
    window:WebviewWindow,target:WorkerTargetLease,scope:ReviewNoteScope,body:String,
    epoch:Arc<AtomicU64>,expected_epoch:u64,signal:Arc<AtomicBool>,deadline:Instant,
}
impl UserModeReviewCommit{
    pub(crate) fn note(&self)->(&str,&str,&str){(self.scope.repo(),self.scope.branch(),&self.body)}
    fn current(&self)->bool{!self.signal.load(Ordering::Acquire)&&live_epoch(&self.epoch)==Some(self.expected_epoch)&&Instant::now()<self.deadline}
    pub(crate) async fn verify_final(&self)->Result<()>{
        if !self.current(){return Err(unavailable());}
        if self.target.capture_review_note_scope(&self.window,self.deadline).await.map_err(|_|unavailable())?!=self.scope||!self.current(){
            return Err(unavailable());
        }Ok(())
    }
    pub(crate) fn commit<T>(&self,action:impl FnOnce()->T)->Result<T>{
        self.target.with_current_user_mode(||{
            if !self.current(){return Err(unavailable());}Ok(action())
        }).map_err(|_|unavailable())?
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn review_note_proposal_text_and_token_are_closed(){
        assert!(note_text("Plain note\nSecond line"));assert!(!note_text(" "));assert!(!note_text("a".repeat(4097).as_str()));
        assert!(!note_text("a\r\nb"));assert!(!note_text("\u{202e}unsafe"));
        assert!(token(&Uuid::new_v4().to_string()).is_ok());assert!(token("00000000-0000-0000-0000-000000000000").is_err());
    }
}
