//! Native optional control of an already user-started legacy Agent run.
//! No external plugin or process launch authority; separate native callback
//! and exact live generation for every cancel/steer operation.
use super::{codex_live,AgentKind};
use crate::{error::{AppError,AppResult},state::AppState,extensions::broker::harness_selection::host_context::live_target::LegacyAgentScope};
use std::{collections::HashMap,path::Path,sync::{Arc,Mutex,OnceLock,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use serde::{Deserialize,Serialize};
use tauri::{ipc::Channel,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogKind,MessageDialogButtons};
use tokio::sync::{Notify,oneshot};
use uuid::Uuid;

const MAX_LIVE:usize=32;
const MAX_DRAFT:usize=4096;
const MAX_CONFIRM:Duration=Duration::from_secs(120);
fn denied()->AppError{AppError::Command("This exact native Agent run or approval is no longer active.".into())}
#[derive(Clone,Debug,Serialize)]
#[serde(tag="kind",rename_all="camelCase",rename_all_fields="camelCase")]
pub(crate) enum NativeControlEvent{
    Ready{handle:String,legacy_id:String,provider:&'static str,mode:&'static str,turn_id:Option<String>},
    Retired{handle:String},
}
/// Tauri implements CommandArg for Channel itself, but not for Option<Channel>.
/// Decode its public typed optional JavaScript channel identifier using Tauri's
/// own argument parser, then bind only a present valid ID to the originating
/// webview. Missing/null preserve the legacy route; malformed values are errors.
pub(crate) struct OptionalNativeControl(Option<Channel<NativeControlEvent>>);
impl OptionalNativeControl {
    pub(super) fn into_inner(self) -> Option<Channel<NativeControlEvent>> { self.0 }
}
impl<'de, R: tauri::Runtime> tauri::ipc::CommandArg<'de, R> for OptionalNativeControl {
    fn from_command(command: tauri::ipc::CommandItem<'de, R>)
        -> Result<Self, tauri::ipc::InvokeError> {
        let webview = command.message.webview();
        let id = <Option<tauri::ipc::JavaScriptChannelId> as tauri::ipc::CommandArg<'de, R>>::from_command(command)?;
        Ok(Self(id.map(|id| id.channel_on(webview))))
    }
}
#[derive(Clone)]
struct Entry{scope:Arc<LegacyAgentScope>,legacy_id:String,generation:Uuid,notify:Arc<Notify>,provider:&'static str,mode:&'static str,turn:Option<String>,steer_pending:Option<Uuid>,steer_claimed:bool,steer_uncertain:bool}
static ACTIVE:OnceLock<Mutex<HashMap<Uuid,Entry>>>=OnceLock::new();
fn active()->&'static Mutex<HashMap<Uuid,Entry>>{ACTIVE.get_or_init(||Mutex::new(HashMap::new()))}
pub(super) struct Offer<'a>{window:WebviewWindow,scope:Arc<LegacyAgentScope>,state:&'a AppState,legacy_id:String,generation:Uuid,notify:Arc<Notify>,provider:&'static str,mode:&'static str,events:Channel<NativeControlEvent>}
impl<'a> Offer<'a>{
    // Keep exact native run generation, cancellation and owner/event bindings explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn prepare(window:&WebviewWindow,path:&str,state:&'a AppState,legacy_id:&str,generation:Uuid,notify:Arc<Notify>,kind:AgentKind,mode:&'static str,events:Option<Channel<NativeControlEvent>>)->Option<Self>{
        let events=events?;
        let provider=match kind{AgentKind::Codex=>"codex",AgentKind::Claude=>"claude",_=>return None};
        let scope=Arc::new(LegacyAgentScope::capture(window,Path::new(path)).await.ok()?);
        if !state.native_agent_run_current(legacy_id,generation,&notify){return None}
        Some(Self{window:window.clone(),scope,state,legacy_id:legacy_id.into(),generation,notify,provider,mode,events})
    }
    pub(super) fn generation(&self)->Uuid{self.generation}
    pub(super) async fn recheck_active(&self)->bool{
        if self.scope.recheck(&self.window).await.is_err(){return false}
        self.scope.with_owner(&self.window,||self.state.native_agent_run_current(&self.legacy_id,self.generation,&self.notify)).unwrap_or(false)
    }
    /// One-way commit of an accepted queued operation under the exact owner,
    /// handle, generation, turn and acknowledgement fences. No async I/O occurs
    /// under either lock. Retirement before this claim prevents dispatch;
    /// retirement after the claim cannot reassign this operation to a successor.
    pub(super) fn claim_steer(&self,lease:&Lease,operation:QueuedSteer,turn:&str,ack:&oneshot::Sender<AppResult<()>>)->bool{
        if lease.handle!=operation.handle||lease.generation!=self.generation||operation.generation!=self.generation{return false}
        self.scope.with_owner(&self.window,||{
            let mut entries=active().lock().map_err(|_|denied())?;
            let e=entries.get_mut(&operation.handle).ok_or_else(denied)?;
            if e.generation!=self.generation||e.legacy_id!=self.legacy_id||!Arc::ptr_eq(&e.scope,&self.scope)||!Arc::ptr_eq(&e.notify,&self.notify)||e.turn.as_deref()!=Some(turn){return Err(denied())}
            self.state.with_native_agent_run(&e.legacy_id,e.generation,&e.notify,||{
                if !claim_pending(e.steer_pending,&mut e.steer_claimed,e.steer_uncertain,operation.token,ack.is_closed()){return Err(denied())}
                Ok(())
            })
        }).ok().is_some_and(|r|r.is_ok())
    }
    /// Called only after actual CLI spawn or exact Codex inProgress response.
    /// Failure removes only the optional controls; the original run continues.
    pub(super) fn activate(&self,turn:Option<&str>)->Option<Lease>{
        if turn.is_some()&&(self.provider!="codex"||self.mode!="session"){return None}
        let handle=Uuid::new_v4();
        self.scope.with_owner(&self.window,||{
            let mut entries=active().lock().ok()?;
            if entries.len()>=MAX_LIVE||entries.contains_key(&handle)||entries.values().any(|e|e.generation==self.generation){return None}
            self.state.with_native_agent_run(&self.legacy_id,self.generation,&self.notify,||{
                entries.insert(handle,Entry{scope:Arc::clone(&self.scope),legacy_id:self.legacy_id.clone(),generation:self.generation,notify:Arc::clone(&self.notify),
                    provider:self.provider,mode:self.mode,turn:turn.map(str::to_owned),steer_pending:None,steer_claimed:false,steer_uncertain:false});
                Ok(())
            }).ok()?;
            Some(())
        }).ok()??;
        let lease=Lease{handle,generation:self.generation,events:self.events.clone()};
        if self.events.send(NativeControlEvent::Ready{handle:handle.to_string(),legacy_id:self.legacy_id.clone(),provider:self.provider,mode:self.mode,turn_id:turn.map(str::to_owned)}).is_err(){
            drop(lease);return None
        }
        Some(lease)
    }
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) struct QueuedSteer{pub(super) handle:Uuid,pub(super) generation:Uuid,pub(super) token:Uuid}
fn claim_pending(pending:Option<Uuid>,claimed:&mut bool,uncertain:bool,token:Uuid,ack_closed:bool)->bool{
    if pending!=Some(token)||*claimed||uncertain||ack_closed{return false}
    *claimed=true;true
}
pub(super) struct Lease{handle:Uuid,generation:Uuid,events:Channel<NativeControlEvent>}
impl Drop for Lease{
    fn drop(&mut self){
        if let Ok(mut state)=active().lock(){if state.get(&self.handle).is_some_and(|e|e.generation==self.generation){state.remove(&self.handle);}}
        let _=self.events.send(NativeControlEvent::Retired{handle:self.handle.to_string()});
    }
}

static DIALOG:AtomicBool=AtomicBool::new(false);
struct DialogLease;
impl DialogLease{fn acquire()->AppResult<Arc<Self>>{DIALOG.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).map_err(|_|denied())?;Ok(Arc::new(Self))}}
impl Drop for DialogLease{fn drop(&mut self){DIALOG.store(false,Ordering::Release);}}
#[derive(Deserialize)]
#[serde(tag="kind",rename_all="camelCase",rename_all_fields="camelCase",deny_unknown_fields)]
pub(crate) enum NativeControlAction{Cancel,Steer{expected_turn_id:String,draft:String}}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct NativeControlReceipt{handle:String,kind:&'static str,state:&'static str}
fn visible_dialog_char(c:char)->bool{
    !c.is_control()&&!c.escape_debug().to_string().starts_with("\\u{")&&!matches!(c,'\u{00ad}'|'\u{061c}'|'\u{180e}'|'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}'|'\u{fff9}'..='\u{fffb}'|'\u{e0001}'|'\u{e0020}'..='\u{e007f}')
}
fn safe_draft(s:&str)->bool{!s.trim().is_empty()&&s.len()<=MAX_DRAFT&&s.chars().all(|c|matches!(c,'\n'|'\t')||visible_dialog_char(c))}
fn safe_display_path(s:&str)->bool{!s.is_empty()&&s.chars().all(visible_dialog_char)}
fn exact_entry<'a>(entries:&'a mut HashMap<Uuid,Entry>,handle:Uuid,expected:&Entry)->AppResult<&'a mut Entry>{
    let e=entries.get_mut(&handle).ok_or_else(denied)?;
    if e.generation!=expected.generation||e.legacy_id!=expected.legacy_id||e.turn!=expected.turn||!Arc::ptr_eq(&e.scope,&expected.scope)||!Arc::ptr_eq(&e.notify,&expected.notify){return Err(denied())}
    Ok(e)
}
struct PendingSteer{handle:Uuid,token:Uuid,confirmed:bool}
impl Drop for PendingSteer{
    fn drop(&mut self){
        if let Ok(mut entries)=active().lock(){
            if let Some(e)=entries.get_mut(&self.handle).filter(|e|e.steer_pending==Some(self.token)){
                e.steer_pending=None;e.steer_claimed=false;if !self.confirmed{e.steer_uncertain=true;}
            }
        }
    }
}
pub(super) async fn control(window:WebviewWindow,state:&AppState,handle:String,action:NativeControlAction)->AppResult<NativeControlReceipt>{
    let key=Uuid::parse_str(&handle).map_err(|_|denied())?;
    if key.is_nil()||key.to_string()!=handle{return Err(denied())}
    let expected=active().lock().map_err(|_|denied())?.get(&key).cloned().ok_or_else(denied)?;
    let action_text=match &action{
        NativeControlAction::Cancel=>"Stop this exact currently running Agent process?".into(),
        NativeControlAction::Steer{expected_turn_id,draft}=>{
            if expected.turn.as_ref()!=Some(expected_turn_id)||!safe_draft(draft)||expected.steer_pending.is_some()||expected.steer_uncertain{return Err(denied())}
            format!("Send this exact follow-up once to the current Codex turn?\n\n{draft}")
        }
    };
    let reservation=DialogLease::acquire()?;let started=Instant::now();
    expected.scope.recheck(&window).await.map_err(|_|denied())?;
    if !state.native_agent_run_current(&expected.legacy_id,expected.generation,&expected.notify){return Err(denied())}
    let checkout=expected.scope.display_checkout().map_err(|_|denied())?;
    if !safe_display_path(checkout){return Err(denied())}
    let display=format!("{action_text}\n\nProvider: {}\nMode: {}\nCheckout: {checkout}",expected.provider,expected.mode);
    let (tx,rx)=oneshot::channel();let held=Arc::clone(&reservation);
    window.dialog().message(display).title("Agent run control").kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Confirm".into(),"Cancel".into())).parent(&window)
        .show(move|yes|{let _held=held;let _=tx.send(yes);});
    if !rx.await.unwrap_or(false)||started.elapsed()>MAX_CONFIRM{return Err(denied())}
    expected.scope.recheck(&window).await.map_err(|_|denied())?;
    if started.elapsed()>MAX_CONFIRM{return Err(denied())}
    match action{
        NativeControlAction::Cancel=>{
            expected.scope.with_owner(&window,||{
                let mut entries=active().lock().map_err(|_|denied())?;let _=exact_entry(&mut entries,key,&expected)?;
                state.cancel_native_agent_run(&expected.legacy_id,expected.generation,&expected.notify)
            }).map_err(|_|denied())??;
            Ok(NativeControlReceipt{handle,kind:"cancel",state:"signalled"})
        },
        NativeControlAction::Steer{expected_turn_id,draft}=>{
            let token=Uuid::new_v4();
            let ack=expected.scope.with_owner(&window,||{
                let mut entries=active().lock().map_err(|_|denied())?;let e=exact_entry(&mut entries,key,&expected)?;
                if e.turn.as_ref()!=Some(&expected_turn_id)||e.steer_pending.is_some()||e.steer_uncertain{return Err(denied())}
                let ack=state.with_native_agent_run(&e.legacy_id,e.generation,&e.notify,||
                    codex_live::enqueue_native_steer(&e.legacy_id,QueuedSteer{handle:key,generation:e.generation,token},&expected_turn_id,draft))?;
                e.steer_pending=Some(token);e.steer_claimed=false;Ok(ack)
            }).map_err(|_|denied())??;
            let mut pending=PendingSteer{handle:key,token,confirmed:false};
            let accepted=tokio::time::timeout(Duration::from_secs(15),ack).await.map_err(|_|denied())?.map_err(|_|denied())?;
            accepted?;
            expected.scope.recheck(&window).await.map_err(|_|denied())?;
            expected.scope.with_owner(&window,||{
                let mut entries=active().lock().map_err(|_|denied())?;let e=exact_entry(&mut entries,key,&expected)?;
                if e.steer_pending!=Some(token)||!e.steer_claimed||!state.native_agent_run_current(&e.legacy_id,e.generation,&e.notify){return Err(denied())}
                pending.confirmed=true;Ok(())
            }).map_err(|_|denied())??;
            Ok(NativeControlReceipt{handle,kind:"steer",state:"acknowledged"})
        }
    }
}

#[cfg(test)]
mod tests{
    #[tauri::command]
    async fn native_optional_channel_probe(native_control: super::OptionalNativeControl) -> Option<u32> {
        native_control.into_inner().map(|channel| channel.id())
    }
    #[test]
    fn native_optional_channel_ipc_preserves_legacy_and_rejects_malformed() {
        let app=tauri::test::mock_builder()
            .invoke_handler(tauri::generate_handler![native_optional_channel_probe])
            .build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let window=tauri::WebviewWindowBuilder::new(&app,"main",Default::default()).build().unwrap();
        let invoke=|body| tauri::test::get_ipc_response(&window,tauri::webview::InvokeRequest{
            cmd:"native_optional_channel_probe".into(),callback:tauri::ipc::CallbackFn(0),
            error:tauri::ipc::CallbackFn(1),
            url:if cfg!(any(windows,target_os="android")){"http://tauri.localhost"}else{"tauri://localhost"}.parse().unwrap(),
            body:tauri::ipc::InvokeBody::Json(body),headers:Default::default(),
            invoke_key:tauri::test::INVOKE_KEY.to_string(),
        });
        for body in [serde_json::json!({}),serde_json::json!({"nativeControl":null})] {
            assert_eq!(invoke(body).unwrap().deserialize::<Option<u32>>().unwrap(),None);
        }
        let present=invoke(serde_json::json!({"nativeControl":"__CHANNEL__:17"})).unwrap();
        assert_eq!(present.deserialize::<Option<u32>>().unwrap(),Some(17));
        for bad in [serde_json::json!("not-a-channel"),serde_json::json!("__CHANNEL__:4294967296"),
            serde_json::json!(17),serde_json::json!({"id":17}),serde_json::json!(false)] {
            assert!(invoke(serde_json::json!({"nativeControl":bad})).is_err());
        }
    }

    use super::*;
    #[test]
    fn native_queued_steer_claim_once_and_never_after_retired_or_closed_ack(){
        let token=Uuid::new_v4();let other=Uuid::new_v4();let mut claimed=false;
        assert!(!claim_pending(None,&mut claimed,false,token,false));
        assert!(!claim_pending(Some(other),&mut claimed,false,token,false));
        let (tx,rx)=oneshot::channel::<AppResult<()>>();drop(rx);
        assert!(!claim_pending(Some(token),&mut claimed,false,token,tx.is_closed()));
        assert!(!claim_pending(Some(token),&mut claimed,true,token,false));
        assert!(claim_pending(Some(token),&mut claimed,false,token,false));
        assert!(!claim_pending(Some(token),&mut claimed,false,token,false));
    }
    #[test]
    fn native_confirmation_rejects_hidden_checkout_direction_and_format(){
        assert!(safe_display_path("/synthetic/ordinary 目录"));
        for path in ["/test/\u{202e}reversed","/test/\u{2066}hidden","/test/\u{200b}zero","/test/\u{feff}hidden","/test/\u{0600}format"]{assert!(!safe_display_path(path));assert!(!safe_draft(path));}
        assert!(!safe_display_path("/test/line\nwrap"));assert!(safe_draft("exact line\nwith tab\tend"));
        assert!(safe_draft("ordinary 目录"));
    }
}
