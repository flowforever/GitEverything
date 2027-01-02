//! Compiled optional Terminal host. Unlike declarative extensions, this
//! endpoint is not in the guest/Agent capability registry. A native folder
//! selection plus explicit native approval establishes only a volatile exact
//! checkout/window/epoch authorization. Subsequent deliberate New Tab re-proves
//! the same held checkout; never restore a global or persistent shell grant.
//! A shell starts at the verified checkout; it has the user's ordinary OS
//! permissions, not a project filesystem sandbox. Never run project tasks here.
use super::*;
use crate::pty::{self, PtyEvent, PtyState};
use crate::error::AppError;
use tauri::ipc::Channel;

const TERMINAL: &str = "ge.repo-terminal";
const MAX_SESSIONS: usize = 12;
const PREFIX: &str = "ge-workspace-terminal:";
struct ScopedSession {
    window: Uuid,
    target: Arc<VerifiedCheckout>,
}
#[derive(Default)]
pub(crate) struct TerminalHost {
    sessions: Mutex<HashMap<String, ScopedSession>>,
    pending: Mutex<HashMap<String, PendingRequest>>,
    approved: Mutex<Vec<CheckoutApproval>>,
    cancelled: Mutex<HashMap<(Uuid,String), Instant>>,
    disabling: Arc<AtomicBool>,
}
struct PendingRequest { owner: Uuid, expected: String }
#[derive(Clone)]
struct CheckoutApproval {
    window: Uuid,
    epoch: u64,
    target: Arc<VerifiedCheckout>,
}
struct PendingTerminal<'a>{host:&'a TerminalHost,key:String,owner:Uuid}
impl PendingTerminal<'_>{
    fn live(&self)->Result<()>{
        if self.host.pending.lock().map_err(|_|"terminal host unavailable")?.get(&self.key).map(|r|r.owner)!=Some(self.owner){return Err("terminal request cancelled")}
        Ok(())
    }
}
impl Drop for PendingTerminal<'_>{
    fn drop(&mut self){if let Ok(mut p)=self.host.pending.lock(){if p.get(&self.key).map(|r|r.owner)==Some(self.owner){p.remove(&self.key);}}}
}
type TerminalResult<T> = std::result::Result<T, String>;
fn enabled(window: &WebviewWindow) -> Result<u64> {
    let store=Store::new(app_data(window)?,env!("CARGO_PKG_VERSION").into(),window.app_handle().package_info().version.to_string());
    store.builtin_enabled_epoch(TERMINAL).map_err(|_|"Terminal plugin is disabled or unavailable")
}
fn terminal_owner(window:&WebviewWindow,focus:bool)->Result<(ProjectToolsHost,Uuid)>{
    if window.label()=="main"{return window_owner(window,focus)}
    if !window.is_visible().unwrap_or(false)||!app_origin(window)||(focus&&!window.is_focused().unwrap_or(false)){
        return Err("terminal requires the actual active repository window")
    }
    let (owner,_)=crate::repo_windows::terminal_owner(window).map_err(|_|"detached checkout owner unavailable")?;
    let project=window.app_handle().try_state::<ProjectToolsHost>().ok_or("terminal host unavailable")?.inner().clone();
    Ok((project,owner))
}
fn require_window_checkout(window:&WebviewWindow,expected:&str)->Result<()>{
    if window.label()=="main"{
        if !crate::repo_windows::terminal_main_checkout_available(window,expected).map_err(|_|"repository window ownership unavailable")?{
            return Err("checkout is owned by or moving to another window")
        }
    }else{
        let (_,path)=crate::repo_windows::terminal_owner(window).map_err(|_|"detached checkout owner unavailable")?;
        if !same_display_path(Path::new(&path),expected){return Err("terminal checkout is not owned by this window")}
    }
    Ok(())
}
fn identity(window: &WebviewWindow, focus: bool) -> Result<Uuid> {
    let (_, id)=terminal_owner(window,focus)?;
    enabled(window)?;
    Ok(id)
}
fn ptys(window: &WebviewWindow) -> Result<PtyState> {
    window.app_handle().try_state::<PtyState>().map(|s|s.inner().clone()).ok_or("terminal host unavailable")
}
fn dimensions(cols:u16,rows:u16)->Result<()> {
    if !(1..=1000).contains(&cols)||!(1..=1000).contains(&rows){return Err("invalid terminal dimensions")}
    Ok(())
}
fn profile_valid(profile:&str)->bool {
    match profile {
        "default" => true,
        "bash" | "zsh" | "fish" => !cfg!(windows),
        "powershell" | "cmd" => cfg!(windows),
        _ => false,
    }
}
fn native_key(id:&str)->Result<&str>{
    let uuid=id.strip_prefix(PREFIX).ok_or("invalid terminal identity")?;
    if exact_id(uuid).is_err(){return Err("invalid terminal identity")}
    Ok(id)
}
fn err(e:AppError)->String{e.to_string()}
fn same_checkout(a:&VerifiedCheckout,b:&VerifiedCheckout)->bool{
    a.checkout.path()==b.checkout.path()&&a.common.path()==b.common.path()&&
        a.gitdir.path()==b.gitdir.path()&&a.account==b.account
}
async fn fresh_approved(window:&WebviewWindow,approval:&CheckoutApproval)->Result<VerifiedCheckout>{
    same(window,approval.window,approval.epoch)?;
    require_window_checkout(window,&approval.target.checkout.path().to_string_lossy())?;
    approval.target.verify_local()?;
    let checkout=ExactDirectory::capture(approval.target.checkout.path()).map_err(|_|"approved checkout changed")?;
    let fresh=VerifiedCheckout::from_registered(RegisteredSelection{
        id:approval.target.registration,worktree:approval.target.worktree,checkout,window:approval.window,
        builtin_id:TERMINAL,builtin_epoch:approval.epoch,
    }).await?;
    if !same_checkout(&approval.target,&fresh){return Err("approved checkout identity changed")}
    approval.target.verify_local()?;
    require_registered(&app_data(window)?,&fresh).await?;
    same(window,approval.window,approval.epoch)?;
    Ok(fresh)
}
fn approval_constraint(grant_owner:Uuid,grant_epoch:u64,grant_path:&Path,owner:Uuid,epoch:u64,expected:&str)->bool{
    grant_owner==owner&&grant_epoch==epoch&&same_display_path(grant_path,expected)
}
fn forget_path(host:&TerminalHost,owner:Uuid,expected:&str){
    if let Ok(mut approved)=host.approved.lock(){
        approved.retain(|a|a.window!=owner||!same_display_path(a.target.checkout.path(),expected));
    }
}
fn same(window:&WebviewWindow, owner:Uuid, epoch:u64)->Result<()>{
    if identity(window,false)?!=owner||enabled(window)?!=epoch{return Err("terminal owner or preference changed")}
    Ok(())
}
#[tauri::command]
pub(crate) async fn workspace_terminal_open(
    window:WebviewWindow, request_id:String, expected_repo_path:String, profile:String,
    cols:u16, rows:u16, on_event:Channel<PtyEvent>,
)->TerminalResult<String>{
    dimensions(cols,rows)?;
    if !profile_valid(&profile){return Err("unsupported terminal profile".into())}
    if expected_repo_path.is_empty()||expected_repo_path.len()>4096||expected_repo_path.chars().any(char::is_control){
        return Err("invalid current checkout constraint".into())
    }
    let (project,owner)=terminal_owner(&window,true)?;
    require_window_checkout(&window,&expected_repo_path)?;
    let epoch=enabled(&window)?;
    let app=window.app_handle().clone();
    let host=app.try_state::<TerminalHost>().ok_or("terminal host unavailable")?;
    if host.sessions.lock().map_err(|_|"terminal host unavailable")?.len()>=MAX_SESSIONS{return Err("close a terminal before opening another".into())}
    exact_id(&request_id)?;
    {
        let mut p=host.pending.lock().map_err(|_|"terminal host unavailable")?;
        let mut cancelled=host.cancelled.lock().map_err(|_|"terminal host unavailable")?;
        cancelled.retain(|_,expires|*expires>Instant::now());
        if cancelled.remove(&(owner,request_id.clone())).is_some(){return Err("terminal request cancelled".into())}
        if host.disabling.load(Ordering::Acquire){return Err("Terminal preferences are changing".into())}
        if !p.is_empty(){return Err("another Terminal approval is pending".into())}
        p.insert(request_id.clone(),PendingRequest{owner,expected:expected_repo_path.clone()});
    }
    let pending=PendingTerminal{host:host.inner(),key:request_id,owner};
    let approval={
        let mut approved=host.approved.lock().map_err(|_|"terminal host unavailable")?;
        approved.retain(|a|a.epoch==epoch&&a.target.verify_local().is_ok());
        approved.iter().find(|a|approval_constraint(a.window,a.epoch,a.target.checkout.path(),owner,epoch,&expected_repo_path)).cloned()
    };
    let target=if let Some(approval)=approval{
        // Deliberate new-tab click reuses only this exact volatile grant.
        match fresh_approved(&window,&approval).await{
            Ok(value)=>Arc::new(value),
            Err(e)=>{forget_path(host.inner(),owner,&expected_repo_path);return Err(e.into())}
        }
    }else{
        let physical=Exclusive::take(&project.0.physical_picker)?;
        let expires=Instant::now()+PICK_TTL;
        let (tx,rx)=tokio::sync::oneshot::channel();
        let hold=Arc::new(physical);
        let keep=hold.clone();
        let dialog=window.dialog().file().set_title("Select the exact open Repo or Worktree for Terminal").set_can_create_directories(false);
        #[cfg(any(windows,target_os="macos"))] let dialog=dialog.set_parent(&window);
        dialog.pick_folder(move|p|{let _hold=keep;let _=tx.send(p);});
        let selected=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await
            .map_err(|_|"terminal selection expired")?.map_err(|_|"terminal selection unavailable")?
            .ok_or("terminal selection cancelled")?.into_path().map_err(|_|"terminal directory unavailable")?;
        pending.live()?;
        same(&window,owner,epoch)?;
        let checkout=ExactDirectory::capture(&selected).map_err(|_|"selected terminal checkout is not an exact local directory")?;
        if !same_display_path(checkout.path(),&expected_repo_path){return Err("select the exact currently open checkout".into())}
        let verified=VerifiedCheckout::from_registered(RegisteredSelection{
            id:Uuid::new_v4(),worktree:Uuid::new_v4(),checkout,window:owner,builtin_id:TERMINAL,builtin_epoch:epoch,
        }).await?;
        require_registered(&app_data(&window)?,&verified).await?;
        pending.live()?;
        same(&window,owner,epoch)?;
        let (tx,rx)=tokio::sync::oneshot::channel();
        let keep=hold.clone();
        window.dialog().message(format!(
            "Allow interactive Terminal tabs in {} for this open checkout and window? Shells run with your normal account permissions, including access outside the checkout. They start only when you click New terminal. This permission is not saved and ends when the checkout closes or Terminal is disabled.",
            verified.checkout.path().display()
        )).title("Start Terminal").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Allow and start shell".into(),"Cancel".into())).parent(&window)
            .show(move|approved|{let _hold=keep;let _=tx.send(approved);});
        let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await
            .map_err(|_|"terminal confirmation expired")?.map_err(|_|"terminal confirmation unavailable")?;
        if !approved{return Err("terminal start cancelled".into())}
        pending.live()?;
        same(&window,owner,epoch)?;
        let target=Arc::new(verified);
        let fresh=fresh_approved(&window,&CheckoutApproval{window:owner,epoch,target}).await?;
        drop(hold);
        Arc::new(fresh)
    };
    pending.live()?;
    same(&window,owner,epoch)?;
    let grant=CheckoutApproval{window:owner,epoch,target:target.clone()};
    {
        // Document close takes the same request lock before clearing approvals.
        let p=host.pending.lock().map_err(|_|"terminal host unavailable")?;
        if p.get(&pending.key).map(|r|r.owner)!=Some(owner){return Err("terminal request cancelled".into())}
        let mut approved=host.approved.lock().map_err(|_|"terminal host unavailable")?;
        approved.retain(|a|a.window!=owner||!same_display_path(a.target.checkout.path(),&expected_repo_path));
        if approved.len()>=MAX_REGISTRATIONS{return Err("terminal checkout approval capacity reached".into())}
        approved.push(grant.clone());
    }
    let state=ptys(&window)?;
    let id=format!("{PREFIX}{}",Uuid::new_v4());
    {
        let mut map=host.sessions.lock().map_err(|_|"terminal host unavailable")?;
        if map.len()>=MAX_SESSIONS{return Err("terminal capacity reached".into())}
        map.insert(id.clone(),ScopedSession{window:owner,target:target.clone()});
    }
    let result=pty::workspace_shell(&state,id.clone(),target.checkout.path(),&profile,cols,rows,on_event,||{
        let check=||->Result<()>{
            pending.live()?;
            if host.disabling.load(Ordering::Acquire){return Err("Terminal preferences are changing")}
            same(&window,owner,epoch)?;
            target.verify_local()?;
            let map=host.sessions.lock().map_err(|_|"terminal host unavailable")?;
            if !map.get(&id).is_some_and(|entry|entry.window==owner&&Arc::ptr_eq(&entry.target,&target)){return Err("terminal launch retired")}
            Ok(())
        };
        check().map_err(|e|AppError::Command(e.into()))
    }).await;
    let reproof=fresh_approved(&window,&grant).await.is_ok();
    let still_current=!host.disabling.load(Ordering::Acquire)&&reproof&&pending.live().is_ok()&&same(&window,owner,epoch).is_ok()&&target.verify_local().is_ok()&&
        host.sessions.lock().ok().is_some_and(|map|map.get(&id).is_some_and(|entry|entry.window==owner&&Arc::ptr_eq(&entry.target,&target)));
    if result.is_err()||!still_current {
        let _=pty::close_inner(&state,&id);
        if let Ok(mut map)=host.sessions.lock(){map.remove(&id);}
        if !still_current{forget_path(host.inner(),owner,&expected_repo_path);}
        return Err(result.err().map(err).unwrap_or_else(||"terminal launch retired".into()))
    }
    Ok(id)
}
fn authorize(window:&WebviewWindow,id:&str,focus:bool)->TerminalResult<PtyState>{
    native_key(id)?;
    let owner=identity(window,focus)?;
    let host=window.app_handle().try_state::<TerminalHost>().ok_or("terminal host unavailable")?;
    let target={
        let map=host.sessions.lock().map_err(|_|"terminal host unavailable")?;
        map.get(id).filter(|s|s.window==owner).map(|s|s.target.clone()).ok_or("terminal session unavailable")?
    };
    let state=ptys(window)?;
    require_window_checkout(window,&target.checkout.path().to_string_lossy())?;
    if target.verify_local().is_err(){
        if let Ok(mut a)=host.approved.lock(){a.retain(|approval|approval.window!=owner||!same_checkout(&approval.target,&target));}
        if let Ok(mut map)=host.sessions.lock(){map.remove(id);}
        let _=pty::close_inner(&state,id);
        return Err("terminal checkout identity changed".into())
    }
    Ok(state)
}
#[tauri::command]
pub(crate) async fn workspace_terminal_write(window:WebviewWindow,id:String,data:String)->TerminalResult<()>{
    if data.len()>1024*1024{return Err("terminal input exceeds limit".into())}
    pty::write_inner(&authorize(&window,&id,true)?,&id,data).map_err(err)
}
#[tauri::command]
pub(crate) async fn workspace_terminal_resize(window:WebviewWindow,id:String,cols:u16,rows:u16)->TerminalResult<()>{
    dimensions(cols,rows)?;
    pty::resize_inner(&authorize(&window,&id,false)?,&id,cols,rows).map_err(err)
}
#[tauri::command]
pub(crate) fn workspace_terminal_close(window:WebviewWindow,id:String)->TerminalResult<()>{
    native_key(&id)?;
    // Closing remains possible after preference revocation or directory change.
    let (_,owner)=terminal_owner(&window,false)?;
    let host=window.app_handle().try_state::<TerminalHost>().ok_or("terminal host unavailable")?;
    {
        let mut map=host.sessions.lock().map_err(|_|"terminal host unavailable")?;
        if !map.get(&id).is_some_and(|s|s.window==owner){return Ok(())}
        map.remove(&id);
    }
    pty::close_inner(&ptys(&window)?,&id).map_err(err)
}
#[tauri::command]
pub(crate) fn workspace_terminal_cancel(window:WebviewWindow,request_id:String)->TerminalResult<()>{
    exact_id(&request_id)?;
    let (_,owner)=terminal_owner(&window,false)?;
    let host=window.app_handle().try_state::<TerminalHost>().ok_or("terminal host unavailable")?;
    let mut p=host.pending.lock().map_err(|_|"terminal host unavailable")?;
    if p.get(&request_id).map(|r|r.owner)==Some(owner){p.remove(&request_id);}
    else {
        let mut cancelled=host.cancelled.lock().map_err(|_|"terminal host unavailable")?;
        cancelled.retain(|_,expires|*expires>Instant::now());
        if cancelled.len()>=64{return Err("terminal cancellation capacity reached".into())}
        cancelled.insert((owner,request_id),Instant::now()+PICK_TTL);
    }
    Ok(())
}
#[tauri::command]
pub(crate) fn workspace_terminal_retire_checkout(window:WebviewWindow,expected_repo_path:String)->TerminalResult<()>{
    let (_,owner)=terminal_owner(&window,false)?;
    let host=window.app_handle().try_state::<TerminalHost>().ok_or("terminal host unavailable")?;
    if window.label()!="main"{require_window_checkout(&window,&expected_repo_path)?;}
    {
        let mut pending=host.pending.lock().map_err(|_|"terminal host unavailable")?;
        pending.retain(|_,p|p.owner!=owner||!same_display_path(Path::new(&p.expected),&expected_repo_path));
        forget_path(host.inner(),owner,&expected_repo_path);
    }
    let ids={
        let mut map=host.sessions.lock().map_err(|_|"terminal host unavailable")?;
        let ids=map.iter().filter(|(_,s)|s.window==owner&&same_display_path(s.target.checkout.path(),&expected_repo_path)).map(|(id,_)|id.clone()).collect::<Vec<_>>();
        for id in &ids{map.remove(id);}
        ids
    };
    let state=ptys(&window)?;
    for id in ids{let _=pty::close_inner(&state,&id);}
    Ok(())
}
fn live_count(host:&TerminalHost,state:&PtyState,owner:Option<Uuid>,expected:Option<&str>)->Result<usize>{
    let pending=host.pending.lock().map_err(|_|"terminal host unavailable")?;
    let count=pending.values().filter(|p|owner.is_none_or(|id|p.owner==id)&&
        expected.is_none_or(|path|same_display_path(Path::new(&p.expected),path))).count();
    drop(pending);
    let sessions=host.sessions.lock().map_err(|_|"terminal host unavailable")?;
    Ok(count+sessions.iter().filter(|(id,s)|owner.is_none_or(|o|s.window==o)&&
        expected.is_none_or(|path|same_display_path(s.target.checkout.path(),path))&&pty::has_live_inner(state,id)).count())
}
async fn confirm_close_dialog(window:&WebviewWindow,count:usize,message:&str)->Result<bool>{
    if count==0{return Ok(true)}
    let (tx,rx)=tokio::sync::oneshot::channel();
    window.dialog().message(format!("{message}\n\n{count} running or starting terminal session(s) will be closed."))
        .title("Close running terminals?").kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Close terminals".into(),"Cancel".into())).parent(window)
        .show(move|answer|{let _=tx.send(answer);});
    tokio::time::timeout(PICK_TTL,rx).await.map_err(|_|"terminal confirmation expired")?.map_err(|_|"terminal confirmation unavailable")
}
pub(crate) struct DisableGuard{_hold:Exclusive}
pub(crate) async fn confirm_disable(window:&WebviewWindow)->TerminalResult<DisableGuard>{
    let (_,_) = window_owner(window,true)?;
    let host=window.app_handle().try_state::<TerminalHost>().ok_or("terminal host unavailable")?;
    let hold=Exclusive::take(&host.disabling)?;
    let count=live_count(host.inner(),&ptys(window)?,None,None)?;
    if !confirm_close_dialog(window,count,"Disable the Terminal plugin?").await?{return Err("Terminal disable cancelled".into())}
    Ok(DisableGuard{_hold:hold})
}
#[tauri::command]
pub(crate) async fn workspace_terminal_confirm_checkout_close(window:WebviewWindow,expected_repo_path:String)->TerminalResult<bool>{
    confirm_document_change(&window,&expected_repo_path).await
}
pub(crate) async fn confirm_document_change(window:&WebviewWindow,expected_repo_path:&str)->TerminalResult<bool>{
    let Some(host)=window.app_handle().try_state::<TerminalHost>()else{return Ok(true)};
    // Terminal must not block existing repository window operations when no
    // terminal process/approval is present (including disabled/unavailable).
    if host.pending.lock().map_err(|_|"terminal host unavailable")?.is_empty()&&
       host.sessions.lock().map_err(|_|"terminal host unavailable")?.is_empty(){return Ok(true)}
    let (_,owner)=terminal_owner(window,true)?;
    require_window_checkout(window,expected_repo_path)?;
    let count=live_count(host.inner(),&ptys(window)?,Some(owner),Some(expected_repo_path))?;
    confirm_close_dialog(window,count,"Close or move this repository document?").await.map_err(str::to_owned)
}
pub(crate) fn retire_owner(app:&tauri::AppHandle,owner:Uuid){
    let Some(host)=app.try_state::<TerminalHost>()else{return};
    let Some(state)=app.try_state::<PtyState>()else{return};
    if let Ok(mut p)=host.pending.lock(){p.retain(|_,r|r.owner!=owner);}
    if let Ok(mut a)=host.approved.lock(){a.retain(|v|v.window!=owner);}
    if let Ok(mut c)=host.cancelled.lock(){c.retain(|(id,_),_|*id!=owner);}
    let ids=match host.sessions.lock(){
        Ok(mut map)=>{
            let ids=map.iter().filter(|(_,s)|s.window==owner).map(|(id,_)|id.clone()).collect::<Vec<_>>();
            for id in &ids{map.remove(id);}
            ids
        }
        Err(_)=>return,
    };
    for id in ids{let _=pty::close_inner(&state,&id);}
}
pub(crate) fn retire_all(app:&tauri::AppHandle){
    let Some(host)=app.try_state::<TerminalHost>()else{return};
    let Some(state)=app.try_state::<PtyState>()else{return};
    if let Ok(mut p)=host.pending.lock(){p.clear();}
    if let Ok(mut a)=host.approved.lock(){a.clear();}
    if let Ok(mut c)=host.cancelled.lock(){c.clear();}
    let ids=match host.sessions.lock(){Ok(mut map)=>map.drain().map(|(id,_)|id).collect::<Vec<_>>(),Err(_)=>return};
    for id in ids{let _=pty::close_inner(&state,&id);}
}
pub(crate) fn reconcile(app:&tauri::AppHandle){
    let allowed=app.get_webview_window("main").is_some_and(|window|enabled(&window).is_ok());
    if !allowed{retire_all(app);}
    else if let Some(host)=app.try_state::<TerminalHost>(){
        let epoch=app.get_webview_window("main").and_then(|w|enabled(&w).ok());
        if let Ok(mut a)=host.approved.lock(){a.retain(|approval|Some(approval.epoch)==epoch);}
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn fixed_profiles_and_dimensions(){
        assert!(profile_valid("default")); assert!(!profile_valid("bash -c"));assert!(!profile_valid("/tmp/shell"));
        assert!(dimensions(80,24).is_ok()); assert!(dimensions(0,24).is_err());assert!(dimensions(80,1001).is_err());
    }
    #[test]
    fn volatile_approval_requires_exact_owner_epoch_checkout(){
        let owner=Uuid::new_v4();let other=Uuid::new_v4();
        let path=if cfg!(windows){"C:/fixture/repo"}else{"/fixture/repo"};
        let sibling=if cfg!(windows){"C:/fixture/repo/worktree"}else{"/fixture/repo/worktree"};
        assert!(approval_constraint(owner,7,Path::new(path),owner,7,path));
        assert!(!approval_constraint(owner,7,Path::new(path),other,7,path));
        assert!(!approval_constraint(owner,7,Path::new(path),owner,8,path));
        assert!(!approval_constraint(owner,7,Path::new(path),owner,7,sibling));
    }
    #[test]
    fn scoped_ids_reject_legacy_and_nil(){
        assert!(native_key(&format!("{PREFIX}{}",Uuid::new_v4())).is_ok());
        assert!(native_key("legacy").is_err());
        assert!(native_key(&format!("{PREFIX}{}",Uuid::nil())).is_err());
    }
}

// Linux native-core qualification only. Never compiled into the application or
// invoked by ordinary tests, and never used as a substitute for native UI consent.
#[cfg(all(test, target_os = "linux"))]
mod native_terminal_qualification {
    use super::*;
    use base64::Engine;
    use std::os::unix::fs::MetadataExt;
    use std::process::Command;
    use tauri::ipc::InvokeResponseBody;

    const ROOT: &str = "/fixture";
    const EPOCH: u64 = 7;
    const TIMEOUT: Duration = Duration::from_secs(12);

    fn offline_fixture() -> PathBuf {
        assert_eq!(std::env::var("GE_TERMINAL_NATIVE_FIXTURE").as_deref(), Ok("offline-owned-v1"));
        assert_eq!(std::env::var("HOME").as_deref(), Ok("/fixture/home"));
        assert_eq!(std::env::var("SHELL").as_deref(), Ok("/bin/bash"));
        assert_eq!(std::env::var("GIT_CONFIG_NOSYSTEM").as_deref(), Ok("1"));
        assert_eq!(std::env::var("GIT_CONFIG_GLOBAL").as_deref(), Ok("/dev/null"));
        assert_eq!(std::env::var("GIT_ALLOW_PROTOCOL").as_deref(), Ok("file"));
        let allowed = ["PATH", "HOME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "XDG_CONFIG_HOME",
            "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "GIT_CONFIG_NOSYSTEM",
            "GIT_CONFIG_GLOBAL", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT", "GE_TERMINAL_NATIVE_FIXTURE"];
        assert!(std::env::vars_os().all(|(key, _)| allowed.iter().any(|name| key.as_os_str() == std::ffi::OsStr::new(*name))),
            "unexpected inherited process environment");
        for (key, path) in [("TMPDIR", "/fixture/tmp"), ("XDG_CONFIG_HOME", "/fixture/config"),
            ("XDG_DATA_HOME", "/fixture/data"), ("XDG_CACHE_HOME", "/fixture/cache"),
            ("XDG_RUNTIME_DIR", "/fixture/runtime")] {
            assert_eq!(std::env::var(key).as_deref(), Ok(path));
        }
        // A real non-root isolated network namespace, not merely an env marker.
        // SAFETY: query the test process credentials; no external principal or user lookup.
        let (uid, euid, gid, egid) = unsafe { (libc::getuid(), libc::geteuid(), libc::getgid(), libc::getegid()) };
        assert!(uid != 0 && uid == euid && gid == egid);
        let interfaces = fs::read_to_string("/proc/net/dev").unwrap();
        let names: Vec<_> = interfaces.lines().skip(2)
            .map(|line| line.split_once(':').unwrap().0.trim()).collect();
        assert_eq!(names, ["lo"], "native qualification requires an offline container");
        let routes = fs::read_to_string("/proc/net/route").unwrap();
        assert!(routes.lines().skip(1).all(|line| line.split_whitespace().next() == Some("lo")));
        // Exact clean fixture only; never point the native shell toward a developer repository.
        let root = PathBuf::from(ROOT);
        let meta = fs::symlink_metadata(&root).unwrap();
        assert!(meta.is_dir() && !meta.file_type().is_symlink() && meta.uid() == uid && meta.gid() == gid);
        assert_eq!(root.canonicalize().unwrap(), root);
        for child in ["home", "config", "data", "cache", "runtime", "tmp"] {
            let p = root.join(child);
            let meta = fs::symlink_metadata(&p).unwrap();
            assert!(meta.is_dir() && !meta.file_type().is_symlink() && meta.uid() == uid && meta.gid() == gid);
            assert_eq!(p.canonicalize().unwrap(), p);
            assert!(fs::read_dir(&p).unwrap().next().is_none(), "fixture directory not empty");
        }
        root
    }

    fn fixture_git(cwd: &Path, args: &[&str]) -> String {
        let output = Command::new("/usr/bin/git").current_dir(cwd)
            .env_clear().env("PATH", "/usr/bin:/bin").env("HOME", "/fixture/home")
            .env("LANG", "C.UTF-8").env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null").env("GIT_ALLOW_PROTOCOL", "file")
            .args(["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
                "-c", "user.name=Terminal Qualification", "-c", "user.email=fixture@example.invalid"])
            .args(args).output().unwrap();
        assert!(output.status.success(), "synthetic Git fixture failed: {}", String::from_utf8_lossy(&output.stderr));
        String::from_utf8(output.stdout).unwrap().trim_end().to_owned()
    }

    async fn prove(cwd: &Path, owner: Uuid) -> VerifiedCheckout {
        VerifiedCheckout::from_registered(RegisteredSelection {
            id: Uuid::new_v4(), worktree: Uuid::new_v4(),
            checkout: ExactDirectory::capture(cwd).unwrap(), window: owner,
            builtin_id: TERMINAL, builtin_epoch: EPOCH,
        }).await.expect("actual held checkout/Git mapping")
    }

    #[derive(Default)]
    struct Output {
        bytes: Vec<u8>,
        exits: Vec<Option<u32>>,
        invalid: bool,
    }
    type Stream = Arc<Mutex<Output>>;

    fn stream() -> (Stream, Channel<PtyEvent>) {
        let state = Arc::new(Mutex::new(Output::default()));
        let captured = state.clone();
        // This is Tauri's real native Channel API, not a fake PTY or fabricated
        // frontend event. The receiver intentionally exists without a Webview.
        let channel = Channel::<PtyEvent>::new(move |body| {
            let mut out = captured.lock().unwrap();
            let parse = (|| -> Option<()> {
                let InvokeResponseBody::Json(raw) = body else { return None };
                let json: serde_json::Value = serde_json::from_str(&raw).ok()?;
                match json.get("type")?.as_str()? {
                    "output" => {
                        let bytes = base64::engine::general_purpose::STANDARD.decode(json.get("data")?.as_str()?).ok()?;
                        if out.bytes.len() + bytes.len() > 2*1024*1024 { return None }
                        out.bytes.extend(bytes);
                    }
                    "exit" => {
                        let code = match json.get("code") {
                            Some(serde_json::Value::Null) => None,
                            Some(value) => Some(u32::try_from(value.as_u64()?).ok()?),
                            None => return None,
                        };
                        if !out.exits.is_empty() { return None }
                        out.exits.push(code);
                    }
                    _ => return None,
                }
                Some(())
            })();
            if parse.is_none() { out.invalid = true; }
            Ok(())
        });
        (state, channel)
    }
    fn lines(stream: &Stream) -> Vec<String> {
        let out = stream.lock().unwrap();
        assert!(!out.invalid, "invalid or oversized actual PTY event");
        String::from_utf8_lossy(&out.bytes).split(['\r','\n'])
            .map(str::to_owned).collect()
    }
    fn has_line(stream: &Stream, expected: &str) -> bool {
        lines(stream).iter().any(|line| line == expected)
    }
    fn wait_until(label: &str, mut predicate: impl FnMut() -> bool) {
        let start = Instant::now();
        while start.elapsed() < TIMEOUT {
            if predicate() { return }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("native PTY qualification timed out: {label}");
    }
    fn wait_line(stream: &Stream, expected: &str) {
        wait_until(expected, || has_line(stream, expected));
        assert_eq!(lines(stream).iter().filter(|line| line.as_str() == expected).count(), 1);
    }
    fn unique_prefixed(stream: &Stream, prefix: &str) -> String {
        wait_until(prefix, || lines(stream).iter().any(|line| line.starts_with(prefix)));
        let hits: Vec<_> = lines(stream).into_iter().filter(|line| line.starts_with(prefix)).collect();
        assert_eq!(hits.len(), 1, "duplicate native marker");
        hits.into_iter().next().unwrap()
    }
    fn send(state: &PtyState, id: &str, command: &str) {
        // Fixed fixture commands only, never interpolate user input/path.
        pty::write_inner(state, id, format!("{command}\r")).unwrap();
    }

    #[derive(Debug, Clone)]
    struct ProcessIdentity { pid: u32, start_ticks: u64 }
    struct ProcStat { parent: u32, start_ticks: u64, state: String }
    fn proc_stat(pid: u32) -> Option<ProcStat> {
        let data = match fs::read_to_string(format!("/proc/{pid}/stat")) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound || e.raw_os_error() == Some(libc::ESRCH) => return None,
            Err(e) => panic!("cannot inspect owned PID {pid}: {e}"),
        };
        let (_, after) = data.rsplit_once(')').expect("actual proc stat");
        let fields: Vec<_> = after.split_whitespace().collect();
        assert!(fields.len() > 19);
        Some(ProcStat {
            state: fields[0].to_owned(),
            parent: fields[1].parse().unwrap(),
            start_ticks: fields[19].parse().unwrap(),
        })
    }
    fn identify(marker: &str, prefix: &str, cwd: &Path, parent: u32) -> ProcessIdentity {
        let (_, rest) = marker.split_once(prefix).unwrap();
        let (raw_pid, actual_cwd) = rest.split_once('|').unwrap();
        let pid: u32 = raw_pid.parse().unwrap();
        assert!(pid > 1 && pid != std::process::id() && pid != parent);
        assert_eq!(Path::new(actual_cwd), cwd);
        let stat = proc_stat(pid).expect("actual shell process absent");
        assert_eq!(stat.parent, parent, "shell is not an owned child");
        assert_ne!(stat.state, "Z");
        let root = PathBuf::from(format!("/proc/{pid}"));
        assert_eq!(fs::read_link(root.join("cwd")).unwrap(), cwd);
        assert_eq!(fs::read_link(root.join("exe")).unwrap(), Path::new("/bin/bash").canonicalize().unwrap());
        // SAFETY: query the current fixture process real UID only.
        assert_eq!(fs::metadata(&root).unwrap().uid(), unsafe { libc::getuid() });
        let after = proc_stat(pid).expect("owned shell exited during identity observation");
        assert_eq!((after.parent, after.start_ticks), (stat.parent, stat.start_ticks));
        assert_ne!(after.state, "Z");
        ProcessIdentity { pid, start_ticks: stat.start_ticks }
    }
    fn still_owned(process: &ProcessIdentity) -> bool {
        proc_stat(process.pid).is_some_and(|s| s.start_ticks == process.start_ticks)
    }
    fn require_reaped(process: &ProcessIdentity, label: &str) {
        // A zombie with the same starttime is not a reaped process. No fake
        // proof from registry removal, PTY Exit, or PID alone.
        let start = Instant::now();
        loop {
            match proc_stat(process.pid) {
                None => return,
                Some(s) if s.start_ticks != process.start_ticks => return,
                Some(s) if start.elapsed() >= TIMEOUT => panic!(
                    "{label}: pid={} start_ticks={} state={} parent={}",
                    process.pid, process.start_ticks, s.state, s.parent),
                Some(_) => std::thread::sleep(Duration::from_millis(20)),
            }
        }
    }
    fn receipt(stage: &str, observed: serde_json::Value) {
        println!("GE_NATIVE_TERMINAL_CHECK {}", serde_json::json!({
            "stage": stage, "observed": observed, "layer": "native-core-qualification",
            "uiConsentVerified": false, "signedPackageVerified": false, "caseAdmitted": false
        }));
    }

    struct Cleanup { state: PtyState, ids: Vec<String> }
    impl Drop for Cleanup {
        fn drop(&mut self) {
            for id in &self.ids { let _ = pty::close_inner(&self.state, id); }
            // The outer isolated container is separately bounded and destroyed,
            // so even a product orphan cannot leak into a developer session.
        }
    }

    // Explicit --ignored exact test only. The normal native IPC still requires
    // a real owner window, picker and dialog confirmation, which are NOT
    // replaced or credited here. This qualifies the real internal PTY core
    // and existing checkout/approval primitives on synthetic owned data.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "requires dedicated non-root network-none native PTY fixture"]
    async fn real_two_workspace_pty_sessions_qualification() {
        let root = offline_fixture();
        let temp = tempfile::Builder::new().prefix("terminal-owned-").tempdir_in(&root).unwrap();
        let repo = temp.path().join("Repo");
        let linked = temp.path().join("Worktree");
        let data = temp.path().join("profile");
        fs::create_dir(&repo).unwrap();
        fs::create_dir(&data).unwrap();
        fixture_git(&repo, &["init", "-b", "main"]);
        fixture_git(&repo, &["commit", "--allow-empty", "-m", "synthetic terminal fixture"]);
        fixture_git(&repo, &["worktree", "add", "-b", "fixture-linked", linked.to_str().unwrap()]);
        let head = fixture_git(&repo, &["rev-parse", "HEAD"]);
        assert_eq!(fixture_git(&linked, &["rev-parse", "HEAD"]), head);
        fs::write(data.join("settings.json"), serde_json::to_vec(&serde_json::json!({
            "settings": {"recentRepos": [{"path": repo.to_str().unwrap()}]}
        })).unwrap()).unwrap();
        // The app's ordinary Git route resolves the process-wide trusted binary
        // before the private broker will read. This standalone libtest process
        // has no App startup and the independent fixture_git above does not
        // populate that cache. First prove the cold private broker still denies.
        use crate::git::runner::{git_bin, run_git_broker_read, BrokerGitRead};
        assert!(matches!(run_git_broker_read(&repo, BrokerGitRead::TopLevel, 4096,
            Duration::from_secs(2)).await, Err(AppError::GitNotFound)));
        // The sanitized fixture PATH has the image's own packaged Git first;
        // prove that exact immutable system executable before invoking the
        // ordinary resolver. Never write the private cache or launch a shell
        // fallback on a missing binary.
        assert_eq!(std::env::var("PATH").as_deref(), Ok("/usr/bin:/bin"));
        let packaged_git = Path::new("/usr/bin/git");
        let meta = fs::symlink_metadata(packaged_git).unwrap();
        assert!(meta.is_file() && !meta.file_type().is_symlink() && meta.uid() == 0 &&
            meta.mode() & 0o111 != 0 && meta.mode() & 0o022 == 0);
        assert_eq!(packaged_git.canonicalize().unwrap(), packaged_git);
        let resolved_git = git_bin().await.expect("ordinary trusted Git resolver");
        assert_eq!(resolved_git, packaged_git);
        assert_eq!(resolved_git.canonicalize().unwrap(), packaged_git);
        let top_level = run_git_broker_read(&repo, BrokerGitRead::TopLevel, 4096,
            Duration::from_secs(2)).await.expect("actual warm private broker Git read");
        assert_eq!(path_reply(top_level).unwrap(), repo);
        let owner = Uuid::new_v4();
        let foreign = Uuid::new_v4();
        let a = Arc::new(prove(&repo, owner).await);
        let b = Arc::new(prove(&linked, owner).await);
        assert_eq!(require_registered(&data, &a).await.unwrap(), repo);
        assert_eq!(require_registered(&data, &b).await.unwrap(), repo, "linked checkout must have actual registered anchor");
        assert_eq!(a.common.path(), b.common.path());
        assert_ne!(a.gitdir.path(), b.gitdir.path());
        assert!(!same_checkout(&a, &b));
        assert!(approval_constraint(owner, EPOCH, a.checkout.path(), owner, EPOCH, repo.to_str().unwrap()));
        assert!(!approval_constraint(owner, EPOCH, a.checkout.path(), foreign, EPOCH, repo.to_str().unwrap()));
        assert!(!approval_constraint(owner, EPOCH, a.checkout.path(), owner, EPOCH+1, repo.to_str().unwrap()));
        assert!(!approval_constraint(owner, EPOCH, a.checkout.path(), owner, EPOCH, linked.to_str().unwrap()));

        // Test-owned state only; no AppHandle, native grant IPC or consent bypass.
        // Retirement uses exactly the same volatile receipt primitive as production.
        let host = TerminalHost::default();
        host.approved.lock().unwrap().push(CheckoutApproval { window: owner, epoch: EPOCH, target: a.clone() });
        forget_path(&host, foreign, repo.to_str().unwrap());
        assert_eq!(host.approved.lock().unwrap().len(), 1);
        forget_path(&host, owner, repo.to_str().unwrap());
        assert!(host.approved.lock().unwrap().is_empty());
        let request = Uuid::new_v4().to_string();
        host.pending.lock().unwrap().insert(request.clone(), PendingRequest { owner, expected: repo.to_str().unwrap().to_owned() });
        let current = PendingTerminal { host: &host, key: request.clone(), owner };
        let wrong = PendingTerminal { host: &host, key: request.clone(), owner: foreign };
        assert!(current.live().is_ok()); assert!(wrong.live().is_err());
        drop(wrong);
        assert!(current.live().is_ok());
        host.pending.lock().unwrap().remove(&request);
        assert!(current.live().is_err());
        drop(current);

        // Actual held directory replacement fails, and the real PTY validation
        // callback refuses to spawn before any live handle can be registered.
        let stale_path = temp.path().join("Stale");
        fixture_git(&repo, &["worktree", "add", "-b", "fixture-stale", stale_path.to_str().unwrap()]);
        let stale = prove(&stale_path, owner).await;
        assert_eq!(require_registered(&data, &stale).await.unwrap(), repo);
        fs::rename(&stale_path, temp.path().join("Retired")).unwrap();
        fs::create_dir(&stale_path).unwrap();
        assert_eq!(stale.verify_local(), Err("project directory replaced"));
        let cleanup = Cleanup { state: PtyState::default(), ids: vec![
            format!("{PREFIX}{}", Uuid::new_v4()),
            format!("{PREFIX}{}", Uuid::new_v4()),
            format!("{PREFIX}{}", Uuid::new_v4()),
        ] };
        let [id_a, id_b, denied] = cleanup.ids.as_slice() else { unreachable!() };
        assert!(native_key(id_a).is_ok() && native_key(id_b).is_ok() && native_key(denied).is_ok());
        assert!(native_key("legacy").is_err());
        let (denied_stream, denied_channel) = stream();
        let mut validated = false;
        let denied_result = pty::workspace_shell(&cleanup.state, denied.clone(), &stale_path, "default", 80, 24, denied_channel, || {
            validated = true;
            stale.verify_local().map_err(|message| AppError::Command(message.into()))
        }).await;
        assert!(validated, "actual pre-spawn checkout validator was not invoked");
        assert!(matches!(denied_result, Err(AppError::Command(ref message)) if message == "project directory replaced"),
            "expected exact held-directory replacement denial");
        assert!(!pty::has_live_inner(&cleanup.state, denied));
        {
            let out = denied_stream.lock().unwrap();
            // Empty UTF-8 text splits into one empty field; inspect the raw
            // accumulated bytes and event state, not the marker line helper.
            assert!(!out.invalid && out.bytes.is_empty() && out.exits.is_empty(),
                "pre-spawn denial must emit no PTY output or Exit event");
        }
        receipt("held-checkout-and-receipt-primitives", serde_json::json!({
            "main":repo, "linked":linked, "head":head, "commonGitDirMatches":true,
            "coldPrivateBrokerDenied":true, "ordinaryGitResolverPath":resolved_git, "warmPrivateBrokerTopLevel":true,
            "foreignOwnerDenied":true, "staleEpochDenied":true, "retiredPendingDenied":true,
            "heldDirectoryReplacementDeniedBeforeSpawn":true,
            "preSpawnValidatorInvoked":validated, "preSpawnDenialEventStreamEmpty":true
        }));

        // Internal real PTY entry only after exact fixture proof; no application
        // owner window or production authorization is fabricated.
        let (out_a, channel_a) = stream();
        let (out_b, channel_b) = stream();
        for (id, target, channel, cols, rows) in [
            (id_a, &a, channel_a, 80, 24), (id_b, &b, channel_b, 91, 25)
        ] {
            target.verify_git_mapping().await.unwrap();
            assert_eq!(require_registered(&data, target).await.unwrap(), repo);
            pty::workspace_shell(&cleanup.state, id.clone(), target.checkout.path(), "default", cols, rows, channel, || {
                target.verify_local().map_err(|message| AppError::Command(message.into()))
            }).await.unwrap();
            assert!(pty::has_live_inner(&cleanup.state, id));
        }
        send(&cleanup.state, id_a, r#"stty -echo; printf '%s|%s|%s\n' GEQ-A-ID "$$" "$(pwd -P)""#);
        send(&cleanup.state, id_b, r#"stty -echo; printf '%s|%s|%s\n' GEQ-B-ID "$$" "$(pwd -P)""#);
        let proc_a = identify(&unique_prefixed(&out_a, "GEQ-A-ID|"), "GEQ-A-ID|", &repo, std::process::id());
        let proc_b = identify(&unique_prefixed(&out_b, "GEQ-B-ID|"), "GEQ-B-ID|", &linked, std::process::id());
        assert_ne!(proc_a.pid, proc_b.pid);
        assert!(still_owned(&proc_a) && still_owned(&proc_b));
        receipt("native-shell-identities", serde_json::json!({
            "a":{"pid":proc_a.pid,"startTicks":proc_a.start_ticks,"cwd":repo},
            "b":{"pid":proc_b.pid,"startTicks":proc_b.start_ticks,"cwd":linked}
        }));
        pty::resize_inner(&cleanup.state, id_a, 113, 37).unwrap();
        send(&cleanup.state, id_a, r#"printf '%s|%s\n' GEQ-A-SIZE "$(stty size)""#);
        send(&cleanup.state, id_b, r#"printf '%s|%s\n' GEQ-B-SIZE "$(stty size)""#);
        wait_line(&out_a, "GEQ-A-SIZE|37 113");
        wait_line(&out_b, "GEQ-B-SIZE|25 91");
        receipt("independent-native-resize", serde_json::json!({"aRows":37,"aCols":113,"bRows":25,"bCols":91}));

        // Native reader continuation while A's consumer is not rendering. The
        // synthetic checkpoint lets B answer before A finishes, deterministically.
        send(&cleanup.state, id_a, r#"for i in 1 2 3 4; do printf '%s-%02d\n' GEQ-A-HIDDEN "$i"; done; while [ ! -f .ge-qualification-release ]; do /bin/sleep .05; done; for i in 5 6 7 8; do printf '%s-%02d\n' GEQ-A-HIDDEN "$i"; done; printf '%s\n' GEQ-A-FINISH"#);
        wait_line(&out_a, "GEQ-A-HIDDEN-04");
        assert!(!has_line(&out_a, "GEQ-A-FINISH"));
        send(&cleanup.state, id_b, r#"printf '%s|%s|%s\n' GEQ-B-RESPONSIVE "$$" "$(pwd -P)""#);
        let responsive = identify(&unique_prefixed(&out_b, "GEQ-B-RESPONSIVE|"), "GEQ-B-RESPONSIVE|", &linked, std::process::id());
        assert_eq!((responsive.pid, responsive.start_ticks), (proc_b.pid, proc_b.start_ticks));
        assert!(!has_line(&out_a, "GEQ-A-FINISH"));
        fs::write(repo.join(".ge-qualification-release"), b"release").unwrap();
        wait_line(&out_a, "GEQ-A-FINISH");
        fs::remove_file(repo.join(".ge-qualification-release")).unwrap();
        let expected: Vec<_> = (1..=8).map(|i| format!("GEQ-A-HIDDEN-{i:02}")).collect();
        let actual: Vec<_> = lines(&out_a).into_iter().filter(|line| line.starts_with("GEQ-A-HIDDEN-")).collect();
        assert_eq!(actual, expected);
        send(&cleanup.state, id_a, r#"printf '%s|%s|%s\n' GEQ-A-RETURN "$$" "$(pwd -P)""#);
        let resumed = identify(&unique_prefixed(&out_a, "GEQ-A-RETURN|"), "GEQ-A-RETURN|", &repo, std::process::id());
        assert_eq!((resumed.pid, resumed.start_ticks), (proc_a.pid, proc_a.start_ticks));
        assert!(!lines(&out_a).iter().any(|line| line.starts_with("GEQ-B-")));
        assert!(!lines(&out_b).iter().any(|line| line.starts_with("GEQ-A-")));
        receipt("native-reader-continuation", serde_json::json!({
            "orderedMarkers":actual, "aSamePidAndStartTicks":true, "bResponsiveBeforeACompleted":true,
            "separateOutput":true, "webviewHideShowVerified":false
        }));

        // Close a real foreground child under continuous output; independently
        // verify both old PID identities are gone, including no zombie/reap gap.
        send(&cleanup.state, id_a, r#"/bin/bash -c 'printf "%s|%s|%s\n" GEQ-A-CHILD "$$" "$(pwd -P)"; while :; do printf "%s\n" GEQ-A-CLOSING; read -r -t .05 ignored || :; done'"#);
        let child = identify(&unique_prefixed(&out_a, "GEQ-A-CHILD|"), "GEQ-A-CHILD|", &repo, proc_a.pid);
        wait_until("active close output", || has_line(&out_a, "GEQ-A-CLOSING"));
        assert!(still_owned(&child));
        receipt("close-owned-running-processes", serde_json::json!({
            "aPid":proc_a.pid,"aStartTicks":proc_a.start_ticks,"foregroundChildPid":child.pid,
            "foregroundChildStartTicks":child.start_ticks,"actualOutputWhileClosing":true
        }));
        pty::close_inner(&cleanup.state, id_a).unwrap();
        assert!(!pty::has_live_inner(&cleanup.state, id_a));
        require_reaped(&proc_a, "closed A shell still exists (including zombie)");
        require_reaped(&child, "closed A foreground child still exists");
        wait_until("actual A Exit event", || out_a.lock().unwrap().exits.len() == 1);
        assert!(!out_a.lock().unwrap().invalid);
        receipt("native-close-reap", serde_json::json!({"aReaped":true,"foregroundChildReaped":true,"exitEventObserved":true}));
        assert!(pty::has_live_inner(&cleanup.state, id_b) && still_owned(&proc_b));
        send(&cleanup.state, id_b, r#"printf '%s\n' GEQ-B-AFTER-CLOSE"#);
        wait_line(&out_b, "GEQ-B-AFTER-CLOSE");
        send(&cleanup.state, id_b, "exit 23");
        wait_until("actual B clean Exit status", || out_b.lock().unwrap().exits == vec![Some(23)]);
        assert!(!out_b.lock().unwrap().invalid);
        require_reaped(&proc_b, "B shell not reaped after normal exit");
        assert!(!pty::has_live_inner(&cleanup.state, id_b));
        assert_eq!(fixture_git(&repo, &["rev-parse", "HEAD"]), head);
        assert_eq!(fixture_git(&linked, &["rev-parse", "HEAD"]), head);
        assert!(fixture_git(&repo, &["status", "--porcelain"]).is_empty());
        assert!(fixture_git(&linked, &["status", "--porcelain"]).is_empty());
        receipt("native-normal-exit-and-git-integrity", serde_json::json!({"bReaped":true,"bExitCode":23,"bothHeadUnchanged":true,"bothClean":true}));
        println!("GE_NATIVE_TERMINAL_CORE_QUALIFICATION: real Linux PTYs, held checkout proof, independent streamed sessions, resize, exact process identities/reap; UI consent/installed package NOT tested");
    }
}

// Separate held macOS test-only qualification; existing Linux V6 remains byte-identical.
#[cfg(all(test, target_os = "macos"))]
mod native_terminal_macos_qualification {
    use super::*;
    use base64::Engine;
    use std::os::unix::fs::MetadataExt;
    use std::process::Command;
    use tauri::ipc::InvokeResponseBody;

    mod observer {
        //! Test-only Darwin process observer for GE458 held native PTY qualification.
        //! Source-supported adapter, not an executed/native-platform qualification.
        //! Never signal, wait/reap, inspect arbitrary PIDs, or mutate process state.
        //! Caller must supply PID emitted by the exact owned synthetic shell and its
        //! independently established direct parent; use only in isolated test process.
        #![cfg(all(test, target_os = "macos"))]

        use std::{
            ffi::OsString,
            io,
            mem::{size_of, MaybeUninit},
            os::unix::ffi::OsStringExt,
            path::{Path, PathBuf},
            thread,
            time::{Duration, Instant},
        };

        #[derive(Debug, Copy, Clone, Eq, PartialEq)]
        pub(crate) struct ProcessStamp {
            pub pid: u32,
            pub start_seconds: u64,
            pub start_microseconds: u64,
        }

        #[derive(Debug, Clone, Eq, PartialEq)]
        pub(crate) struct OwnedProcess {
            pub stamp: ProcessStamp,
            pub parent: u32,
            pub uid: u32,
            pub gid: u32,
            pub cwd: PathBuf,
            pub image: PathBuf,
        }

        #[derive(Debug, Copy, Clone, Eq, PartialEq)]
        pub(crate) enum ReapObservation {
            NoProcess,
            PidReused(ProcessStamp),
        }

        fn invalid(message: &'static str) -> io::Error {
            io::Error::new(io::ErrorKind::InvalidData, message)
        }

        fn bsd_info(pid: u32) -> io::Result<Option<libc::proc_bsdinfo>> {
            let pid = i32::try_from(pid).map_err(|_| invalid("PID overflow"))?;
            if pid <= 1 {
                return Err(invalid("not a test-owned child PID"));
            }
            let mut row = MaybeUninit::<libc::proc_bsdinfo>::zeroed();
            // The nonzero arg is essential: Darwin's PROC_PIDTBSDINFO with arg=1
            // searches zombie records too. With arg=0, ESRCH can mean a zombie
            // rather than a reaped process. Exact Darwin kernel source verified.
            // SAFETY: valid sized writable buffer for the pinned libc C ABI.
            let n = unsafe {
                libc::proc_pidinfo(
                    pid,
                    libc::PROC_PIDTBSDINFO,
                    1,
                    row.as_mut_ptr().cast(),
                    size_of::<libc::proc_bsdinfo>() as i32,
                )
            };
            if n == 0 {
                let err = io::Error::last_os_error();
                return if err.raw_os_error() == Some(libc::ESRCH) {
                    Ok(None)
                } else {
                    Err(err)
                };
            }
            if n != size_of::<libc::proc_bsdinfo>() as i32 {
                return Err(invalid("incomplete Darwin BSD process record"));
            }
            // SAFETY: the API returned exactly the entire zeroed output struct.
            let row = unsafe { row.assume_init() };
            if row.pbi_pid != pid as u32 || row.pbi_start_tvsec == 0 || row.pbi_start_tvusec >= 1_000_000 {
                return Err(invalid("invalid Darwin process stamp"));
            }
            Ok(Some(row))
        }

        fn stamp(row: &libc::proc_bsdinfo) -> ProcessStamp {
            ProcessStamp {
                pid: row.pbi_pid,
                start_seconds: row.pbi_start_tvsec,
                start_microseconds: row.pbi_start_tvusec,
            }
        }

        fn decode_path(bytes: &[u8]) -> io::Result<PathBuf> {
            let end = bytes.iter().position(|b| *b == 0).ok_or_else(|| invalid("unterminated Darwin path"))?;
            if end == 0 || bytes[..end].iter().any(|b| b.is_ascii_control()) {
                return Err(invalid("invalid Darwin process path"));
            }
            let p = PathBuf::from(OsString::from_vec(bytes[..end].to_vec()));
            if !p.is_absolute() {
                return Err(invalid("non-absolute Darwin process path"));
            }
            Ok(p)
        }

        fn cwd(pid: u32) -> io::Result<PathBuf> {
            let mut row = MaybeUninit::<libc::proc_vnodepathinfo>::zeroed();
            // SAFETY: valid sized writable buffer for the pinned libc C ABI.
            let n = unsafe {
                libc::proc_pidinfo(
                    i32::try_from(pid).map_err(|_| invalid("PID overflow"))?,
                    libc::PROC_PIDVNODEPATHINFO,
                    0,
                    row.as_mut_ptr().cast(),
                    size_of::<libc::proc_vnodepathinfo>() as i32,
                )
            };
            if n == 0 {
                return Err(io::Error::last_os_error());
            }
            if n != size_of::<libc::proc_vnodepathinfo>() as i32 {
                return Err(invalid("incomplete Darwin vnode path record"));
            }
            // SAFETY: the API returned exactly the entire zeroed output struct.
            let row = unsafe { row.assume_init() };
            // libc 0.2.191 represents vip_path as [[c_char; 32]; 32].
            let bytes: Vec<u8> = row.pvi_cdir.vip_path.iter().flatten().map(|b| *b as u8).collect();
            decode_path(&bytes)
        }

        fn image(pid: u32) -> io::Result<PathBuf> {
            let mut bytes = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
            // SAFETY: bounded valid writable buffer; no memory mapping or remote reads.
            let n = unsafe {
                libc::proc_pidpath(
                    i32::try_from(pid).map_err(|_| invalid("PID overflow"))?,
                    bytes.as_mut_ptr().cast(),
                    bytes.len() as u32,
                )
            };
            if n <= 0 {
                return Err(io::Error::last_os_error());
            }
            if n as usize >= bytes.len() {
                return Err(invalid("truncated Darwin executable path"));
            }
            decode_path(&bytes)
        }

        fn local_credentials() -> io::Result<(u32, u32)> {
            // SAFETY: read current process credentials only.
            let (uid, gid, euid, egid) = unsafe { (libc::getuid(), libc::getgid(), libc::geteuid(), libc::getegid()) };
            if uid == 0 || uid != euid || gid != egid {
                return Err(invalid("nonroot stable Darwin credentials required"));
            }
            Ok((uid, gid))
        }

        fn live_row_matches(row: &libc::proc_bsdinfo, parent: u32, uid: u32, gid: u32) -> bool {
            row.pbi_ppid == parent && row.pbi_uid == uid && row.pbi_ruid == uid
                && row.pbi_gid == gid && row.pbi_rgid == gid && row.pbi_status != 0
                && row.pbi_status != libc::SZOMB
        }

        pub(crate) fn observe_owned(
            pid: u32,
            expected_parent: u32,
            expected_cwd: &Path,
            expected_image: &Path,
        ) -> io::Result<OwnedProcess> {
            if pid == std::process::id() || pid == expected_parent || expected_parent <= 1
                || !expected_cwd.is_absolute() || !expected_image.is_absolute() {
                return Err(invalid("invalid owned Darwin process constraint"));
            }
            let (uid, gid) = local_credentials()?;
            let first = bsd_info(pid)?.ok_or_else(|| invalid("owned Darwin process absent"))?;
            if !live_row_matches(&first, expected_parent, uid, gid) {
                return Err(invalid("Darwin process owner/parent/liveness mismatch"));
            }
            let cwd = cwd(pid)?.canonicalize()?;
            let image = image(pid)?.canonicalize()?;
            if cwd != expected_cwd.canonicalize()? || image != expected_image.canonicalize()? {
                return Err(invalid("Darwin process cwd/image mismatch"));
            }
            let second = bsd_info(pid)?.ok_or_else(|| invalid("owned Darwin process exited during observation"))?;
            if stamp(&second) != stamp(&first) || !live_row_matches(&second, expected_parent, uid, gid) {
                return Err(invalid("Darwin process identity changed during observation"));
            }
            Ok(OwnedProcess { stamp: stamp(&second), parent: expected_parent, uid, gid, cwd, image })
        }

        // Observer only. Never calls waitpid, kill, signal, or a registry removal.
        // A zombie record with the retained stamp remains a failure until it disappears.
        pub(crate) fn require_reaped(process: &OwnedProcess, timeout: Duration) -> io::Result<ReapObservation> {
            if timeout.is_zero() {
                return Err(invalid("zero Darwin reap budget"));
            }
            let (uid, gid) = local_credentials()?;
            if (uid, gid) != (process.uid, process.gid) {
                return Err(invalid("Darwin observer principal changed"));
            }
            let begin = Instant::now();
            loop {
                match bsd_info(process.stamp.pid)? {
                    None => return Ok(ReapObservation::NoProcess),
                    Some(row) if stamp(&row) != process.stamp => return Ok(ReapObservation::PidReused(stamp(&row))),
                    Some(row) if begin.elapsed() >= timeout => {
                        return Err(io::Error::new(
                            io::ErrorKind::TimedOut,
                            format!("original Darwin PID {} still present (status {}, zombie {})", process.stamp.pid,
                                row.pbi_status, row.pbi_status == libc::SZOMB),
                        ));
                    }
                    Some(_) => thread::sleep(Duration::from_millis(20)),
                }
            }
        }

        #[cfg(test)]
        mod tests {
            use super::*;

            #[test]
            fn exact_absolute_nul_terminated_path_only() {
                assert_eq!(decode_path(b"/private/tmp/fixture\0\0").unwrap(), Path::new("/private/tmp/fixture"));
                for bad in [&b""[..], &b"\0"[..], &b"/unterminated"[..], &b"relative\0"[..], &b"/bad\npath\0"[..]] {
                    assert!(decode_path(bad).is_err());
                }
            }
        }

        #[cfg(test)]
        pub(crate) fn calibrate_zombie() -> io::Result<()> {
            let (uid, gid) = local_credentials()?;
            // Calibration child only. Never apply these waits to the product PTY.
            let mut child = std::process::Command::new("/usr/bin/true").spawn()?;
            let pid = child.id();
            let start = Instant::now();
            let seen = (|| -> io::Result<ProcessStamp> {
                loop {
                    let row = bsd_info(pid)?.ok_or_else(|| invalid("owned calibration PID absent before wait"))?;
                    if row.pbi_ppid != std::process::id() || row.pbi_uid != uid || row.pbi_ruid != uid
                        || row.pbi_gid != gid || row.pbi_rgid != gid {
                        return Err(invalid("calibration ownership mismatch"));
                    }
                    if row.pbi_status == libc::SZOMB {
                        return Ok(stamp(&row));
                    }
                    if start.elapsed() >= Duration::from_secs(5) {
                        return Err(invalid("owned calibration child did not become observable zombie"));
                    }
                    thread::sleep(Duration::from_millis(20));
                }
            })();
            let status = child.wait()?;
            let seen = seen?;
            if !status.success() || bsd_info(pid)?.is_some_and(|row| stamp(&row) == seen) {
                return Err(invalid("calibration zombie was not reaped by its parent"));
            }
            Ok(())
        }

    }

    const EPOCH: u64 = 7;
    const TIMEOUT: Duration = Duration::from_secs(12);

    fn denied_by_sandbox(error: &std::io::Error) -> bool {
        matches!(error.raw_os_error(), Some(libc::EPERM) | Some(libc::EACCES))
    }
    fn offline_fixture() -> PathBuf {
        assert_eq!(std::env::var("GE_TERMINAL_NATIVE_FIXTURE").as_deref(), Ok("offline-owned-macos-v1"));
        assert_eq!(std::env::var("SHELL").as_deref(), Ok("/bin/bash"));
        assert_eq!(std::env::var("PATH").as_deref(), Ok("/usr/bin:/bin"));
        assert_eq!(std::env::var("GIT_CONFIG_NOSYSTEM").as_deref(), Ok("1"));
        assert_eq!(std::env::var("GIT_CONFIG_GLOBAL").as_deref(), Ok("/dev/null"));
        assert_eq!(std::env::var("GIT_ALLOW_PROTOCOL").as_deref(), Ok("file"));
        let allowed = ["PATH", "HOME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "XDG_CONFIG_HOME",
            "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "GIT_CONFIG_NOSYSTEM",
            "GIT_CONFIG_GLOBAL", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT", "GE_TERMINAL_NATIVE_FIXTURE",
            "GE_TERMINAL_FIXTURE_ROOT", "GE_TERMINAL_SANDBOX_PORT", "GE_TERMINAL_DENIED_SENTINEL"];
        assert!(std::env::vars_os().all(|(key, _)| allowed.iter().any(|name| key.as_os_str() == std::ffi::OsStr::new(*name))),
            "unexpected inherited process environment");
        let (uid, euid, gid, egid) = unsafe { (libc::getuid(), libc::geteuid(), libc::getgid(), libc::getegid()) };
        assert!(uid != 0 && uid == euid && gid == egid);
        let root = PathBuf::from(std::env::var_os("GE_TERMINAL_FIXTURE_ROOT").unwrap());
        assert!(root.is_absolute() && root.file_name().unwrap() == "fixture");
        let parent = root.parent().unwrap();
        assert!(parent.file_name().unwrap().to_str().unwrap().starts_with("ge458-macos-native-"));
        let meta = fs::symlink_metadata(&root).unwrap();
        assert!(meta.is_dir() && !meta.file_type().is_symlink() && meta.uid() == uid && meta.gid() == gid && meta.mode() & 0o777 == 0o700);
        assert_eq!(root.canonicalize().unwrap(), root);
        let pm = fs::symlink_metadata(parent).unwrap();
        assert!(pm.is_dir() && !pm.file_type().is_symlink() && pm.uid() == uid && pm.gid() == gid && pm.mode() & 0o777 == 0o700);
        for child in ["home", "config", "data", "cache", "runtime", "tmp"] {
            let p = root.join(child);
            let meta = fs::symlink_metadata(&p).unwrap();
            assert!(meta.is_dir() && !meta.file_type().is_symlink() && meta.uid() == uid && meta.gid() == gid && meta.mode() & 0o777 == 0o700);
            assert_eq!(p.canonicalize().unwrap(), p);
            assert!(fs::read_dir(&p).unwrap().next().is_none(), "fixture directory not empty");
        }
        let mut actual_names: Vec<_> = fs::read_dir(&root).unwrap().map(|entry| {
            entry.unwrap().file_name().into_string().expect("synthetic fixture name")
        }).collect();
        actual_names.sort();
        assert_eq!(actual_names.iter().map(String::as_str).collect::<Vec<_>>(), ["cache", "config", "data", "home", "runtime", "tmp"]);
        // Positive actual in-fixture write in this native process. The earlier
        // Python sandbox probe ran in a different disposable tree; never
        // delete or reuse caches from the probe to manufacture a clean fixture.
        let positive = root.join("sandbox-positive");
        {
            use std::io::Write;
            let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&positive).unwrap();
            file.write_all(b"owned synthetic native fixture").unwrap();
        }
        assert_eq!(fs::read(&positive).unwrap().as_slice(), b"owned synthetic native fixture");
        fs::remove_file(&positive).unwrap();
        for (key, child) in [("HOME", "home"), ("TMPDIR", "tmp"), ("XDG_CONFIG_HOME", "config"),
            ("XDG_DATA_HOME", "data"), ("XDG_CACHE_HOME", "cache"), ("XDG_RUNTIME_DIR", "runtime")] {
            assert_eq!(PathBuf::from(std::env::var_os(key).unwrap()), root.join(child));
        }
        // Actual sandbox enforcement in this test process, not merely an env marker:
        // outer launcher owns the still-listening synthetic loopback socket and sentinel.
        let port: u16 = std::env::var("GE_TERMINAL_SANDBOX_PORT").unwrap().parse().unwrap();
        assert!(port > 1023);
        let address = std::net::SocketAddr::from(([127,0,0,1], port));
        let failure = std::net::TcpStream::connect_timeout(&address, Duration::from_secs(2)).expect_err("sandbox unexpectedly allowed loopback");
        assert!(denied_by_sandbox(&failure), "loopback failed for a reason other than sandbox denial: {failure}");
        let sentinel = PathBuf::from(std::env::var_os("GE_TERMINAL_DENIED_SENTINEL").unwrap());
        assert_eq!(sentinel, parent.join("denied-write-sentinel"));
        let failure = fs::OpenOptions::new().write(true).open(&sentinel).expect_err("sandbox unexpectedly allowed out-of-fixture write");
        assert!(denied_by_sandbox(&failure), "write failed for a reason other than sandbox denial: {failure}");
        observer::calibrate_zombie().expect("actual Darwin zombie-inclusive observer calibration");
        root
    }

    fn fixture_git(cwd: &Path, args: &[&str]) -> String {
        let output = Command::new("/usr/bin/git").current_dir(cwd)
            .env_clear().env("PATH", "/usr/bin:/bin").env("HOME", std::env::var_os("HOME").unwrap())
            .env("LANG", "C").env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null").env("GIT_ALLOW_PROTOCOL", "file")
            .args(["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
                "-c", "user.name=Terminal Qualification", "-c", "user.email=fixture@example.invalid"])
            .args(args).output().unwrap();
        assert!(output.status.success(), "synthetic Git fixture failed: {}", String::from_utf8_lossy(&output.stderr));
        String::from_utf8(output.stdout).unwrap().trim_end().to_owned()
    }

    async fn prove(cwd: &Path, owner: Uuid) -> VerifiedCheckout {
        VerifiedCheckout::from_registered(RegisteredSelection {
            id: Uuid::new_v4(), worktree: Uuid::new_v4(),
            checkout: ExactDirectory::capture(cwd).unwrap(), window: owner,
            builtin_id: TERMINAL, builtin_epoch: EPOCH,
        }).await.expect("actual held checkout/Git mapping")
    }

    #[derive(Default)]
    struct Output {
        bytes: Vec<u8>,
        exits: Vec<Option<u32>>,
        invalid: bool,
    }
    type Stream = Arc<Mutex<Output>>;

    fn stream() -> (Stream, Channel<PtyEvent>) {
        let state = Arc::new(Mutex::new(Output::default()));
        let captured = state.clone();
        // This is Tauri's real native Channel API, not a fake PTY or fabricated
        // frontend event. The receiver intentionally exists without a Webview.
        let channel = Channel::<PtyEvent>::new(move |body| {
            let mut out = captured.lock().unwrap();
            let parse = (|| -> Option<()> {
                let InvokeResponseBody::Json(raw) = body else { return None };
                let json: serde_json::Value = serde_json::from_str(&raw).ok()?;
                match json.get("type")?.as_str()? {
                    "output" => {
                        let bytes = base64::engine::general_purpose::STANDARD.decode(json.get("data")?.as_str()?).ok()?;
                        if out.bytes.len() + bytes.len() > 2*1024*1024 { return None }
                        out.bytes.extend(bytes);
                    }
                    "exit" => {
                        let code = match json.get("code") {
                            Some(serde_json::Value::Null) => None,
                            Some(value) => Some(u32::try_from(value.as_u64()?).ok()?),
                            None => return None,
                        };
                        if !out.exits.is_empty() { return None }
                        out.exits.push(code);
                    }
                    _ => return None,
                }
                Some(())
            })();
            if parse.is_none() { out.invalid = true; }
            Ok(())
        });
        (state, channel)
    }
    fn lines(stream: &Stream) -> Vec<String> {
        let out = stream.lock().unwrap();
        assert!(!out.invalid, "invalid or oversized actual PTY event");
        String::from_utf8_lossy(&out.bytes).split(['\r','\n'])
            .map(str::to_owned).collect()
    }
    fn has_line(stream: &Stream, expected: &str) -> bool {
        lines(stream).iter().any(|line| line == expected)
    }
    fn wait_until(label: &str, mut predicate: impl FnMut() -> bool) {
        let start = Instant::now();
        while start.elapsed() < TIMEOUT {
            if predicate() { return }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("native PTY qualification timed out: {label}");
    }
    fn wait_line(stream: &Stream, expected: &str) {
        wait_until(expected, || has_line(stream, expected));
        assert_eq!(lines(stream).iter().filter(|line| line.as_str() == expected).count(), 1);
    }
    fn unique_prefixed(stream: &Stream, prefix: &str) -> String {
        wait_until(prefix, || lines(stream).iter().any(|line| line.starts_with(prefix)));
        let hits: Vec<_> = lines(stream).into_iter().filter(|line| line.starts_with(prefix)).collect();
        assert_eq!(hits.len(), 1, "duplicate native marker");
        hits.into_iter().next().unwrap()
    }
    fn send(state: &PtyState, id: &str, command: &str) {
        // Fixed fixture commands only, never interpolate user input/path.
        pty::write_inner(state, id, format!("{command}\r")).unwrap();
    }

    type ProcessIdentity = observer::OwnedProcess;
    fn identify(marker: &str, prefix: &str, cwd: &Path, parent: u32) -> ProcessIdentity {
        let (_, rest) = marker.split_once(prefix).unwrap();
        let (raw_pid, actual_cwd) = rest.split_once('|').unwrap();
        let pid: u32 = raw_pid.parse().unwrap();
        assert_eq!(Path::new(actual_cwd), cwd);
        observer::observe_owned(pid, parent, cwd, Path::new("/bin/bash")).expect("actual owned Darwin shell")
    }
    fn still_owned(process: &ProcessIdentity) -> bool {
        observer::observe_owned(process.stamp.pid, process.parent, &process.cwd, &process.image)
            .is_ok_and(|current| current.stamp == process.stamp)
    }
    fn require_reaped(process: &ProcessIdentity, label: &str) {
        observer::require_reaped(process, TIMEOUT).unwrap_or_else(|error| panic!("{label}: {error}"));
    }
    fn receipt(stage: &str, observed: serde_json::Value) {
        println!("GE_NATIVE_TERMINAL_CHECK {}", serde_json::json!({
            "stage": stage, "observed": observed, "layer": "native-core-qualification",
            "uiConsentVerified": false, "signedPackageVerified": false, "caseAdmitted": false
        }));
    }

    struct Cleanup { state: PtyState, ids: Vec<String> }
    impl Drop for Cleanup {
        fn drop(&mut self) {
            for id in &self.ids { let _ = pty::close_inner(&self.state, id); }
            // The outer isolated container is separately bounded and destroyed,
            // so even a product orphan cannot leak into a developer session.
        }
    }

    // Explicit --ignored exact test only. The normal native IPC still requires
    // a real owner window, picker and dialog confirmation, which are NOT
    // replaced or credited here. This qualifies the real internal PTY core
    // and existing checkout/approval primitives on synthetic owned data.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "requires dedicated non-root sandboxed macOS PTY fixture"]
    async fn real_two_workspace_macos_pty_sessions_qualification() {
        let root = offline_fixture();
        let temp = tempfile::Builder::new().prefix("terminal-owned-").tempdir_in(&root).unwrap();
        let repo = temp.path().join("Repo");
        let linked = temp.path().join("Worktree");
        let data = temp.path().join("profile");
        fs::create_dir(&repo).unwrap();
        fs::create_dir(&data).unwrap();
        fixture_git(&repo, &["init", "-b", "main"]);
        fixture_git(&repo, &["commit", "--allow-empty", "-m", "synthetic terminal fixture"]);
        fixture_git(&repo, &["worktree", "add", "-b", "fixture-linked", linked.to_str().unwrap()]);
        let head = fixture_git(&repo, &["rev-parse", "HEAD"]);
        assert_eq!(fixture_git(&linked, &["rev-parse", "HEAD"]), head);
        fs::write(data.join("settings.json"), serde_json::to_vec(&serde_json::json!({
            "settings": {"recentRepos": [{"path": repo.to_str().unwrap()}]}
        })).unwrap()).unwrap();
        // The app's ordinary Git route resolves the process-wide trusted binary
        // before the private broker will read. This standalone libtest process
        // has no App startup and the independent fixture_git above does not
        // populate that cache. First prove the cold private broker still denies.
        use crate::git::runner::{git_bin, run_git_broker_read, BrokerGitRead};
        assert!(matches!(run_git_broker_read(&repo, BrokerGitRead::TopLevel, 4096,
            Duration::from_secs(2)).await, Err(AppError::GitNotFound)));
        // The sanitized fixture PATH has the image's own packaged Git first;
        // prove that exact immutable system executable before invoking the
        // ordinary resolver. Never write the private cache or launch a shell
        // fallback on a missing binary.
        assert_eq!(std::env::var("PATH").as_deref(), Ok("/usr/bin:/bin"));
        let packaged_git = Path::new("/usr/bin/git");
        let meta = fs::symlink_metadata(packaged_git).unwrap();
        assert!(meta.is_file() && !meta.file_type().is_symlink() && meta.uid() == 0 &&
            meta.mode() & 0o111 != 0 && meta.mode() & 0o022 == 0);
        assert_eq!(packaged_git.canonicalize().unwrap(), packaged_git);
        let resolved_git = git_bin().await.expect("ordinary trusted Git resolver");
        assert_eq!(resolved_git, packaged_git);
        assert_eq!(resolved_git.canonicalize().unwrap(), packaged_git);
        let top_level = run_git_broker_read(&repo, BrokerGitRead::TopLevel, 4096,
            Duration::from_secs(2)).await.expect("actual warm private broker Git read");
        assert_eq!(path_reply(top_level).unwrap(), repo);
        let owner = Uuid::new_v4();
        let foreign = Uuid::new_v4();
        let a = Arc::new(prove(&repo, owner).await);
        let b = Arc::new(prove(&linked, owner).await);
        assert_eq!(require_registered(&data, &a).await.unwrap(), repo);
        assert_eq!(require_registered(&data, &b).await.unwrap(), repo, "linked checkout must have actual registered anchor");
        assert_eq!(a.common.path(), b.common.path());
        assert_ne!(a.gitdir.path(), b.gitdir.path());
        assert!(!same_checkout(&a, &b));
        assert!(approval_constraint(owner, EPOCH, a.checkout.path(), owner, EPOCH, repo.to_str().unwrap()));
        assert!(!approval_constraint(owner, EPOCH, a.checkout.path(), foreign, EPOCH, repo.to_str().unwrap()));
        assert!(!approval_constraint(owner, EPOCH, a.checkout.path(), owner, EPOCH+1, repo.to_str().unwrap()));
        assert!(!approval_constraint(owner, EPOCH, a.checkout.path(), owner, EPOCH, linked.to_str().unwrap()));

        // Test-owned state only; no AppHandle, native grant IPC or consent bypass.
        // Retirement uses exactly the same volatile receipt primitive as production.
        let host = TerminalHost::default();
        host.approved.lock().unwrap().push(CheckoutApproval { window: owner, epoch: EPOCH, target: a.clone() });
        forget_path(&host, foreign, repo.to_str().unwrap());
        assert_eq!(host.approved.lock().unwrap().len(), 1);
        forget_path(&host, owner, repo.to_str().unwrap());
        assert!(host.approved.lock().unwrap().is_empty());
        let request = Uuid::new_v4().to_string();
        host.pending.lock().unwrap().insert(request.clone(), PendingRequest { owner, expected: repo.to_str().unwrap().to_owned() });
        let current = PendingTerminal { host: &host, key: request.clone(), owner };
        let wrong = PendingTerminal { host: &host, key: request.clone(), owner: foreign };
        assert!(current.live().is_ok()); assert!(wrong.live().is_err());
        drop(wrong);
        assert!(current.live().is_ok());
        host.pending.lock().unwrap().remove(&request);
        assert!(current.live().is_err());
        drop(current);

        // Actual held directory replacement fails, and the real PTY validation
        // callback refuses to spawn before any live handle can be registered.
        let stale_path = temp.path().join("Stale");
        fixture_git(&repo, &["worktree", "add", "-b", "fixture-stale", stale_path.to_str().unwrap()]);
        let stale = prove(&stale_path, owner).await;
        assert_eq!(require_registered(&data, &stale).await.unwrap(), repo);
        fs::rename(&stale_path, temp.path().join("Retired")).unwrap();
        fs::create_dir(&stale_path).unwrap();
        assert_eq!(stale.verify_local(), Err("project directory replaced"));
        let cleanup = Cleanup { state: PtyState::default(), ids: vec![
            format!("{PREFIX}{}", Uuid::new_v4()),
            format!("{PREFIX}{}", Uuid::new_v4()),
            format!("{PREFIX}{}", Uuid::new_v4()),
        ] };
        let [id_a, id_b, denied] = cleanup.ids.as_slice() else { unreachable!() };
        assert!(native_key(id_a).is_ok() && native_key(id_b).is_ok() && native_key(denied).is_ok());
        assert!(native_key("legacy").is_err());
        let (denied_stream, denied_channel) = stream();
        let mut validated = false;
        let denied_result = pty::workspace_shell(&cleanup.state, denied.clone(), &stale_path, "default", 80, 24, denied_channel, || {
            validated = true;
            stale.verify_local().map_err(|message| AppError::Command(message.into()))
        }).await;
        assert!(validated, "actual pre-spawn checkout validator was not invoked");
        assert!(matches!(denied_result, Err(AppError::Command(ref message)) if message == "project directory replaced"),
            "expected exact held-directory replacement denial");
        assert!(!pty::has_live_inner(&cleanup.state, denied));
        {
            let out = denied_stream.lock().unwrap();
            // Empty UTF-8 text splits into one empty field; inspect the raw
            // accumulated bytes and event state, not the marker line helper.
            assert!(!out.invalid && out.bytes.is_empty() && out.exits.is_empty(),
                "pre-spawn denial must emit no PTY output or Exit event");
        }
        receipt("held-checkout-and-receipt-primitives", serde_json::json!({
            "main":repo, "linked":linked, "head":head, "commonGitDirMatches":true,
            "coldPrivateBrokerDenied":true, "ordinaryGitResolverPath":resolved_git, "warmPrivateBrokerTopLevel":true,
            "foreignOwnerDenied":true, "staleEpochDenied":true, "retiredPendingDenied":true,
            "heldDirectoryReplacementDeniedBeforeSpawn":true,
            "preSpawnValidatorInvoked":validated, "preSpawnDenialEventStreamEmpty":true,
            "macosSandboxNetworkDenied":true, "macosSandboxWriteDenied":true, "macosZombieObserverCalibrated":true,
            "macosInitialFixtureEmpty":true, "macosSandboxInsideWriteVerified":true
        }));

        // Internal real PTY entry only after exact fixture proof; no application
        // owner window or production authorization is fabricated.
        let (out_a, channel_a) = stream();
        let (out_b, channel_b) = stream();
        for (id, target, channel, cols, rows) in [
            (id_a, &a, channel_a, 80, 24), (id_b, &b, channel_b, 91, 25)
        ] {
            target.verify_git_mapping().await.unwrap();
            assert_eq!(require_registered(&data, target).await.unwrap(), repo);
            pty::workspace_shell(&cleanup.state, id.clone(), target.checkout.path(), "default", cols, rows, channel, || {
                target.verify_local().map_err(|message| AppError::Command(message.into()))
            }).await.unwrap();
            assert!(pty::has_live_inner(&cleanup.state, id));
        }
        send(&cleanup.state, id_a, r#"stty -echo; printf '%s|%s|%s\n' GEQ-A-ID "$$" "$(pwd -P)""#);
        send(&cleanup.state, id_b, r#"stty -echo; printf '%s|%s|%s\n' GEQ-B-ID "$$" "$(pwd -P)""#);
        let proc_a = identify(&unique_prefixed(&out_a, "GEQ-A-ID|"), "GEQ-A-ID|", &repo, std::process::id());
        let proc_b = identify(&unique_prefixed(&out_b, "GEQ-B-ID|"), "GEQ-B-ID|", &linked, std::process::id());
        assert_ne!(proc_a.stamp.pid, proc_b.stamp.pid);
        assert!(still_owned(&proc_a) && still_owned(&proc_b));
        receipt("native-shell-identities", serde_json::json!({
            "a":{"pid":proc_a.stamp.pid,"startSeconds":proc_a.stamp.start_seconds,"startMicroseconds":proc_a.stamp.start_microseconds,"cwd":repo},
            "b":{"pid":proc_b.stamp.pid,"startSeconds":proc_b.stamp.start_seconds,"startMicroseconds":proc_b.stamp.start_microseconds,"cwd":linked}
        }));
        pty::resize_inner(&cleanup.state, id_a, 113, 37).unwrap();
        send(&cleanup.state, id_a, r#"printf '%s|%s\n' GEQ-A-SIZE "$(stty size)""#);
        send(&cleanup.state, id_b, r#"printf '%s|%s\n' GEQ-B-SIZE "$(stty size)""#);
        wait_line(&out_a, "GEQ-A-SIZE|37 113");
        wait_line(&out_b, "GEQ-B-SIZE|25 91");
        receipt("independent-native-resize", serde_json::json!({"aRows":37,"aCols":113,"bRows":25,"bCols":91}));

        // Native reader continuation while A's consumer is not rendering. The
        // synthetic checkpoint lets B answer before A finishes, deterministically.
        send(&cleanup.state, id_a, r#"for i in 1 2 3 4; do printf '%s-%02d\n' GEQ-A-HIDDEN "$i"; done; while [ ! -f .ge-qualification-release ]; do /bin/sleep .05; done; for i in 5 6 7 8; do printf '%s-%02d\n' GEQ-A-HIDDEN "$i"; done; printf '%s\n' GEQ-A-FINISH"#);
        wait_line(&out_a, "GEQ-A-HIDDEN-04");
        assert!(!has_line(&out_a, "GEQ-A-FINISH"));
        send(&cleanup.state, id_b, r#"printf '%s|%s|%s\n' GEQ-B-RESPONSIVE "$$" "$(pwd -P)""#);
        let responsive = identify(&unique_prefixed(&out_b, "GEQ-B-RESPONSIVE|"), "GEQ-B-RESPONSIVE|", &linked, std::process::id());
        assert_eq!(responsive.stamp, proc_b.stamp);
        assert!(!has_line(&out_a, "GEQ-A-FINISH"));
        fs::write(repo.join(".ge-qualification-release"), b"release").unwrap();
        wait_line(&out_a, "GEQ-A-FINISH");
        fs::remove_file(repo.join(".ge-qualification-release")).unwrap();
        let expected: Vec<_> = (1..=8).map(|i| format!("GEQ-A-HIDDEN-{i:02}")).collect();
        let actual: Vec<_> = lines(&out_a).into_iter().filter(|line| line.starts_with("GEQ-A-HIDDEN-")).collect();
        assert_eq!(actual, expected);
        send(&cleanup.state, id_a, r#"printf '%s|%s|%s\n' GEQ-A-RETURN "$$" "$(pwd -P)""#);
        let resumed = identify(&unique_prefixed(&out_a, "GEQ-A-RETURN|"), "GEQ-A-RETURN|", &repo, std::process::id());
        assert_eq!(resumed.stamp, proc_a.stamp);
        assert!(!lines(&out_a).iter().any(|line| line.starts_with("GEQ-B-")));
        assert!(!lines(&out_b).iter().any(|line| line.starts_with("GEQ-A-")));
        receipt("native-reader-continuation", serde_json::json!({
            "orderedMarkers":actual, "aSamePidAndStartTime":true, "bResponsiveBeforeACompleted":true,
            "separateOutput":true, "webviewHideShowVerified":false
        }));

        // Close a real foreground child under continuous output; independently
        // verify both old PID identities are gone, including no zombie/reap gap.
        send(&cleanup.state, id_a, r#"/bin/bash -c 'printf "%s|%s|%s\n" GEQ-A-CHILD "$$" "$(pwd -P)"; while :; do printf "%s\n" GEQ-A-CLOSING; read -r -t 1 ignored || :; done'"#);
        let child = identify(&unique_prefixed(&out_a, "GEQ-A-CHILD|"), "GEQ-A-CHILD|", &repo, proc_a.stamp.pid);
        wait_until("active close output", || has_line(&out_a, "GEQ-A-CLOSING"));
        assert!(still_owned(&child));
        receipt("close-owned-running-processes", serde_json::json!({
            "aPid":proc_a.stamp.pid,"aStartSeconds":proc_a.stamp.start_seconds,"aStartMicroseconds":proc_a.stamp.start_microseconds,"foregroundChildPid":child.stamp.pid,
            "foregroundChildStartSeconds":child.stamp.start_seconds,"foregroundChildStartMicroseconds":child.stamp.start_microseconds,"actualOutputWhileClosing":true
        }));
        pty::close_inner(&cleanup.state, id_a).unwrap();
        assert!(!pty::has_live_inner(&cleanup.state, id_a));
        require_reaped(&proc_a, "closed A shell still exists (including zombie)");
        require_reaped(&child, "closed A foreground child still exists");
        wait_until("actual A Exit event", || out_a.lock().unwrap().exits.len() == 1);
        assert!(!out_a.lock().unwrap().invalid);
        receipt("native-close-reap", serde_json::json!({"aReaped":true,"foregroundChildReaped":true,"exitEventObserved":true}));
        assert!(pty::has_live_inner(&cleanup.state, id_b) && still_owned(&proc_b));
        send(&cleanup.state, id_b, r#"printf '%s\n' GEQ-B-AFTER-CLOSE"#);
        wait_line(&out_b, "GEQ-B-AFTER-CLOSE");
        send(&cleanup.state, id_b, "exit 23");
        wait_until("actual B clean Exit status", || out_b.lock().unwrap().exits == vec![Some(23)]);
        assert!(!out_b.lock().unwrap().invalid);
        require_reaped(&proc_b, "B shell not reaped after normal exit");
        assert!(!pty::has_live_inner(&cleanup.state, id_b));
        assert_eq!(fixture_git(&repo, &["rev-parse", "HEAD"]), head);
        assert_eq!(fixture_git(&linked, &["rev-parse", "HEAD"]), head);
        assert!(fixture_git(&repo, &["status", "--porcelain"]).is_empty());
        assert!(fixture_git(&linked, &["status", "--porcelain"]).is_empty());
        receipt("native-normal-exit-and-git-integrity", serde_json::json!({"bReaped":true,"bExitCode":23,"bothHeadUnchanged":true,"bothClean":true}));
        println!("GE_NATIVE_TERMINAL_MACOS_CORE_QUALIFICATION: real macOS PTYs, held checkout proof, independent streamed sessions, resize, exact process identities/reap; UI consent/installed package NOT tested");
    }
}
