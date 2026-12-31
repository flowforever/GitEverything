//! Product Core read-only metadata route, not a plugin/Agent issuer.
//! Native prepared target, real Store Developer Mode and a distinct user
//! confirmation are required. The only operation is the compiled null request.
use super::{owner,HostContexts,PreparedObservation,WindowGeneration};
use crate::extensions::broker::{CoreCapabilityHost,VerifiedContext,capability_registry::CoreReadPermit};
use serde::Serialize;
use std::time::{Duration,Instant};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};

type Result<T>=std::result::Result<T,&'static str>;
const CONFIRM_TTL:Duration=Duration::from_secs(120);

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct CoreRepoMetadata{
    capability:&'static str,revision:String,generation:String,
    file_content_access:bool,connection_authorized:bool,production_authority:bool,
}
impl CoreRepoMetadata{
    pub(in crate::extensions::broker) fn from_binding(binding:&VerifiedContext)->Self{
        Self{capability:"giteverything.repo-context",revision:binding.head().into(),
            generation:binding.generation().to_string(),file_content_access:false,
            connection_authorized:false,production_authority:false}
    }
}

/// Affine, private native consent for this one Core metadata read. Holding
/// the application operation permit prevents repeated dialogs or orphan reads.
/// Neither an IPC argument nor a selected package provides a grant.
pub(in crate::extensions::broker) struct PreparedCoreRead<'a>{
    host:HostContexts,window:WindowGeneration,observation:PreparedObservation,
    mode_epoch:u64,expires:Instant,permit:CoreReadPermit<'a>,
}
async fn developer_mode_gate(host:&HostContexts,window:&WebviewWindow,deadline:Instant)->Result<tokio::sync::OwnedMutexGuard<()>>{
    let transition=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),host.lock_local_profile_transition()).await
        .map_err(|_|"native Core metadata read expired")?;
    // Retain the existing one-per-host blocking observation permit inside
    // the actual Store closure, even if the awaiting operation times out.
    let permit=host.try_local_profile_io().ok_or("native metadata observation busy")?;
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        crate::extensions::operation(window.app_handle().clone(),move|store|{let _permit=permit;store.require_developer_mode()})).await
        .map_err(|_|"native Core metadata read expired")?
        .map_err(|_|"enable Developer Mode before reading prepared metadata")?;
    Ok(transition)
}
// Await each phase in order. Async bodies are not polled until their phase;
// a failed Store check or Git recheck never polls the receipt consumer.
async fn accept_after_mode<T>(
    mode:impl std::future::Future<Output=Result<()>>,
    git:impl std::future::Future<Output=Result<()>>,
    receipt:impl std::future::Future<Output=Result<T>>,
)->Result<T>{
    mode.await?;
    git.await?;
    receipt.await
}
impl PreparedCoreRead<'_>{
    pub(in crate::extensions::broker) fn is_for(&self,host:&CoreCapabilityHost)->bool{self.permit.is_for(host)}
    pub(in crate::extensions::broker) fn binding(&self)->&VerifiedContext{&self.observation.context}
    pub(in crate::extensions::broker) fn deadline(&self)->Instant{self.expires}
    pub(in crate::extensions::broker) fn confirm_current(&self,window:&WebviewWindow)->Result<()>{
        let(host,generation)=owner(window,false)?;
        if host.owner!=self.host.owner||generation!=self.window||Instant::now()>=self.expires||
            self.host.core_read_epoch()!=Some(self.mode_epoch){return Err("native Core context changed")}
        let state=self.host.state.lock().map_err(|_|"native Core context unavailable")?;
        if state.window!=Some(self.window)||!self.observation.is_current(&state.live,self.window,Instant::now()){
            return Err("native Core context changed");
        }Ok(())
    }
    pub(in crate::extensions::broker) async fn recheck(&self,window:&WebviewWindow,deadline:Instant)->Result<()>{
        self.confirm_current(window)?;
        let end=self.expires.min(deadline);
        if Instant::now()>=end{return Err("native Core metadata read expired")}
        // Existing fixed Git read process owns kill-on-drop and platform
        // child/group guard. Timeout bounds the entire checkout recheck.
        let proved=tokio::time::timeout_at(tokio::time::Instant::from_std(end),
            self.host.verify_pi_context(self.window,&self.observation)).await
            .map_err(|_|"native Core metadata read expired")??;
        if !proved||Instant::now()>=end{return Err("native Core context changed")}
        self.confirm_current(window)
    }
    pub(in crate::extensions::broker) async fn accept<T>(&self,window:&WebviewWindow,deadline:Instant,
        take:impl FnOnce()->T)->Result<T>{
        let end=self.expires.min(deadline);
        // Store I/O must finish BEFORE the actual final Git verification.
        // The transition epoch makes a mode change across verification fatal.
        // Only a nonblocking transition lock, not another Store read, may
        // intervene before the native state/receipt acceptance.
        accept_after_mode(
            async {
                let _transition=developer_mode_gate(&self.host,window,end).await?;
                self.confirm_current(window)
            },
            self.recheck(window,end),
            async {
                let _transition=self.host.local_profile_transition.clone().try_lock_owned()
                    .map_err(|_|"native Core context changed")?;
                self.confirm_current(window)?;
                let state=self.host.state.lock().map_err(|_|"native Core context unavailable")?;
                if self.host.core_read_epoch()!=Some(self.mode_epoch)||Instant::now()>=end||
                    state.window!=Some(self.window)||!self.observation.is_current(&state.live,self.window,Instant::now()){
                    return Err("native Core context changed")
                }
                let value=take();drop(state);Ok(value)
            }
        ).await
    }
}
async fn authorize<'a>(window:&WebviewWindow,permit:CoreReadPermit<'a>)->Result<Option<PreparedCoreRead<'a>>>{
    let(host,w)=owner(window,true)?;
    let (epoch,observation)={
        let end=Instant::now().checked_add(CONFIRM_TTL).ok_or("native Core deadline unavailable")?;
        let _transition=developer_mode_gate(&host,window,end).await?;
        let(current,generation)=owner(window,true)?;
        if current.owner!=host.owner||generation!=w{return Err("native Core window changed")}
        let epoch=host.core_read_epoch().ok_or("native Core metadata unavailable")?;
        let observation=host.observe_live(w,Instant::now())?.ok_or("prepare the exact native checkout first")?;
        (epoch,observation)
    };
    let now=Instant::now();let expires=observation.expires.min(now.checked_add(CONFIRM_TTL).ok_or("native Core deadline unavailable")?);
    let lease=PreparedCoreRead{host,window:w,observation,mode_epoch:epoch,expires,permit};
    lease.recheck(window,expires).await?;
    let checkout=lease.observation.target.checkout.path().to_str()
        .filter(|s|!s.is_empty()&&s.len()<=1024&&!s.chars().any(char::is_control))
        .ok_or("native Core checkout display unavailable")?;
    let text=format!("Read repository metadata for this exact prepared checkout?\n\nCheckout: {checkout}\nRevision: {}\n\nOnly the immutable revision and native context generation will be shown. No file contents, provider account, connection or execution is authorized.",lease.binding().head());
    let(tx,rx)=tokio::sync::oneshot::channel();
    window.dialog().message(text).title("Read prepared repository metadata").kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Read metadata".into(),"Cancel".into())).parent(window)
        .show(move|approved|{let _=tx.send(approved);});
    let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await
        .map_err(|_|"native Core metadata confirmation expired")?.map_err(|_|"native Core metadata confirmation closed")?;
    if !approved{return Ok(None)}
    lease.recheck(window,expires).await?;
    {
        let _transition=developer_mode_gate(&lease.host,window,expires).await?;
        lease.confirm_current(window)?;
    }
    Ok(Some(lease))
}

/// Real app Core command; no args, paths, capability IDs or external grants.
/// The native picker/preparation alone never authorizes reads.
#[tauri::command]
pub(crate) async fn preview_read_core_repo_metadata(window:WebviewWindow)->std::result::Result<Option<CoreRepoMetadata>,String>{
    owner(&window,true)?;
    let managed=window.app_handle().try_state::<CoreCapabilityHost>().ok_or("native Core metadata unavailable")?;
    let permit=managed.try_operation().ok_or("native Core metadata read already active")?;
    let Some(lease)=authorize(&window,permit).await?else{return Ok(None)};
    managed.read_prepared(lease,&window).await.map(Some).map_err(|_|"native Core metadata read unavailable".into())
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::cell::Cell;

    #[tokio::test]
    async fn core_metadata_final_git_observes_change_during_store_and_never_takes_receipt(){
        let revision=Cell::new(1);let took=Cell::new(false);
        let result=accept_after_mode(
            async {revision.set(2);Ok(())},
            async {if revision.get()==1{Ok(())}else{Err("native Core context changed")}},
            async {took.set(true);Ok(())}
        ).await;
        assert_eq!(result,Err("native Core context changed"));
        assert!(!took.get());
    }
    #[tokio::test]
    async fn core_metadata_final_transition_contention_does_not_wait_or_take(){
        let lock=std::sync::Arc::new(tokio::sync::Mutex::new(()));
        let took=Cell::new(false);
        let _other=lock.clone().lock_owned().await;
        let result=accept_after_mode(
            async {Ok(())},async {Ok(())},
            async {
                let _transition=lock.clone().try_lock_owned().map_err(|_|"native Core context changed")?;
                took.set(true);Ok(())
            }
        ).await;
        assert_eq!(result,Err("native Core context changed"));
        assert!(!took.get());
    }
    #[tokio::test]
    async fn core_metadata_final_epoch_or_store_denial_does_not_deliver(){
        let epoch=Cell::new(1);let took=Cell::new(false);let verified=Cell::new(false);
        let result=accept_after_mode(
            async {Err("Developer Mode disabled")},
            async {verified.set(true);Ok(())},
            async {took.set(true);Ok(())}
        ).await;
        assert_eq!(result,Err("Developer Mode disabled"));
        assert!(!verified.get());assert!(!took.get());
        let result=accept_after_mode(
            async {Ok(())},
            async {epoch.set(2);Ok(())},
            async {if epoch.get()!=1{return Err("native Core context changed")}
                took.set(true);Ok(())}
        ).await;
        assert_eq!(result,Err("native Core context changed"));
        assert!(!took.get());
    }
}
