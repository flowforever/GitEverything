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
