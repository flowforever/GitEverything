//! Explicit user-level CLI admission. This is not a signed extension grant,
//! protected service identity, account verification or hostile same-UID sandbox.
use super::{HostContexts,WindowGeneration,live_target::{self,PreparedObservation}};
use super::super::{open_regular_for,stamp_for,hash_regular_for,Stamp};
use crate::extensions::broker::git_identity::ExactDirectory;
use std::{fs::File,io::{Read,Seek,SeekFrom},path::{Path,PathBuf,Component},sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt,MessageDialogKind,MessageDialogButtons};
use uuid::Uuid;

type Result<T>=std::result::Result<T,String>;
const PICK_TTL:Duration=Duration::from_secs(120);
const VERIFY_TTL:Duration=Duration::from_secs(20);

#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(crate) enum LocalProvider { Pi, OpenCode }
impl LocalProvider {
    fn name(self)->&'static str { match self {Self::Pi=>"Pi Agent",Self::OpenCode=>"OpenCode"} }
}
pub(super) struct PickerGuard{
    _physical:crate::extensions::broker::harness_selection::native_approval::external_slot::adapter_transaction::NativeDialogLease,
}
impl PickerGuard {
    pub(super) fn take()->Result<Arc<Self>>{
        let physical=crate::extensions::broker::harness_selection::native_approval::external_slot::adapter_transaction::acquire_local_dialog_lease()?;
        Ok(Arc::new(Self{_physical:physical}))
    }
}
fn display_path(path:&Path)->Result<&str>{
    path.to_str().filter(|s|!s.is_empty()&&s.len()<=1024&&s.chars().all(|c|!c.is_control()&&
        !matches!(c,'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')))
        .ok_or_else(||"native Harness path cannot be displayed safely".into())
}
fn native_header(bytes:&[u8])->bool{
    #[cfg(target_os="linux")]{
        bytes.len()>=20&&bytes.starts_with(b"\x7fELF")&&bytes[4]==2&&bytes[5]==1&&
            (cfg!(target_arch="x86_64")&&bytes[18..20]==[62,0]||cfg!(target_arch="aarch64")&&bytes[18..20]==[183,0])
    }
    #[cfg(target_os="macos")]{
        bytes.len()>=20&&matches!(&bytes[..4],b"\xcf\xfa\xed\xfe"|b"\xca\xfe\xba\xbe"|b"\xca\xfe\xba\xbf")
    }
    #[cfg(windows)]{bytes.len()>=20&&bytes.starts_with(b"MZ")}
    #[cfg(not(any(target_os="linux",target_os="macos",windows)))]{let _=bytes;false}
}
fn check_selected_mode(file:&mut File,executable:bool)->Result<()>{
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        let m=file.metadata().map_err(|_|"native selected file mode unavailable")?;
        // Root- or user-owned installations are allowed; never an elevated
        // setuid/setgid executable or a group/other writable selected file.
        if (m.uid()!=0&&m.uid()!=unsafe{libc::geteuid()})||m.mode()&0o7022!=0{
            return Err("native selected file owner or mode invalid".into())
        }
    }
    #[cfg(target_os="linux")]
    if executable{
        use std::os::fd::AsRawFd;
        let rc=unsafe{libc::fgetxattr(file.as_raw_fd(),c"security.capability".as_ptr(),std::ptr::null_mut(),0)};
        if rc>=0||!std::io::Error::last_os_error().raw_os_error().is_some_and(|e|e==libc::ENODATA||e==libc::ENOTSUP){
            return Err("native selected executable capabilities unavailable or elevated".into())
        }
    }
    if executable{
        let mut header=[0u8;20];file.seek(SeekFrom::Start(0)).map_err(|_|"native executable header unavailable")?;
        file.read_exact(&mut header).map_err(|_|"native executable header unavailable")?;
        if !native_header(&header){return Err("select the actual native executable, not a script or shim".into())}
    }
    Ok(())
}
struct HeldProgram {
    parent:ExactDirectory,name:std::ffi::OsString,file:File,stamp:Stamp,digest:[u8;32],executable:bool,
}
impl HeldProgram {
    fn capture(path:&Path,executable:bool,deadline:Instant)->Result<Self>{
        if !path.is_absolute()||path.components().any(|p|matches!(p,Component::CurDir|Component::ParentDir)){
            return Err("select an exact absolute native file".into())
        }
        display_path(path)?;
        let parent=ExactDirectory::capture(path.parent().ok_or("native file has no parent")?).map_err(|_|"native file parent invalid")?;
        let name=path.file_name().ok_or("native file name invalid")?.to_owned();
        let mut file=open_regular_for(&parent,&name,executable).map_err(|_|"native file invalid or redirected")?;
        check_selected_mode(&mut file,executable)?;
        let stamp=stamp_for(&file,executable).map_err(|_|"native file identity unavailable")?;
        let digest=hash_regular_for(&mut file,stamp,executable,Some(deadline)).map_err(|_|"native file hash unavailable")?;
        let mut held=Self{parent,name,file,stamp,digest,executable};held.verify(deadline)?;Ok(held)
    }
    fn verify(&mut self,deadline:Instant)->Result<()>{
        let mut reopened=open_regular_for(&self.parent,&self.name,self.executable).map_err(|_|"native selected file replaced")?;
        check_selected_mode(&mut reopened,self.executable)?;check_selected_mode(&mut self.file,self.executable)?;
        if stamp_for(&reopened,self.executable).map_err(|_|"native file identity unavailable")?!=self.stamp||
            hash_regular_for(&mut reopened,self.stamp,self.executable,Some(deadline)).map_err(|_|"native selected file changed")?!=self.digest||
            hash_regular_for(&mut self.file,self.stamp,self.executable,Some(deadline)).map_err(|_|"native held file changed")?!=self.digest{
            return Err("native selected file changed".into())
        }
        self.parent.verify().map_err(|_|"native selected parent changed".into())
    }
    fn path(&self)->PathBuf {self.parent.path().join(&self.name)}
    fn digest_hex(&self)->String {self.digest.iter().map(|x|format!("{x:02x}")).collect()}
}
struct Selection {
    executable:HeldProgram,entrypoint:Option<HeldProgram>,profile:Option<ExactDirectory>,profile_roots:Vec<ExactDirectory>,
}
impl Selection {
    fn verify(&mut self,deadline:Instant)->Result<()>{
        self.executable.verify(deadline)?;
        if let Some(entry)=self.entrypoint.as_mut(){entry.verify(deadline)?;}
        if let Some(profile)=self.profile.as_ref(){verify_profile_root(profile)?;}
        for root in &self.profile_roots{verify_profile(root)?;}
        Ok(())
    }
}
fn verify_profile(profile:&ExactDirectory)->Result<()>{
    profile.verify().map_err(|_|"selected provider profile directory changed")?;
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        let m=profile.held_file().metadata().map_err(|_|"selected profile identity unavailable")?;
        // An already configured user profile is not an immutable package:
        // credentials are never read and normal profile updates are allowed.
        // Refuse another UID or group/other writable directory.
        if m.uid()!=unsafe{libc::geteuid()}||m.mode()&0o7022!=0{return Err("selected provider profile is not owned by this user".into())}
        Ok(())
    }
    #[cfg(windows)]{
        crate::extensions::broker::windows_companion_identity::verify_local_profile_owner(profile).map_err(str::to_owned)
    }
    #[cfg(not(any(unix,windows)))]{Err("local provider profile ownership unavailable on this platform".into())}
}
fn verify_profile_root(root:&ExactDirectory)->Result<()>{
    verify_profile(root)?;
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        // Credential-bearing root is physically inaccessible to other UIDs,
        // regardless of ordinary provider-created child directory modes.
        let m=root.held_file().metadata().map_err(|_|"native profile root mode unavailable")?;
        if m.mode()&0o077!=0{return Err("select an owner-only private provider profile directory".into())}
    }
    Ok(())
}
pub(crate) fn verify_private_local_directory(path:&Path)->Result<()>{
    let directory=ExactDirectory::capture(path).map_err(|_|"native private directory invalid")?;
    verify_profile_root(&directory)
}
#[cfg(windows)]
pub(crate) fn verify_private_local_bridge_file(file:&std::fs::File,path:&Path)->Result<()>{
    crate::extensions::broker::windows_companion_identity::verify_local_bridge_file(file,path).map_err(str::to_owned)
}
// Exact OpenCode v2.3.2 Global roots append "opencode" to each
// XDG base. Existing login/profile is deliberately dedicated to this
// adapter; no default home or personal/shared DB can be inferred.
fn opencode_profile_roots(root:&ExactDirectory)->Result<Vec<ExactDirectory>>{
    let mut roots=Vec::with_capacity(8);
    for name in ["config","data","state","cache"]{
        for path in [root.path().join(name),root.path().join(name).join("opencode")]{
            let selected=ExactDirectory::capture(&path).map_err(|_|"OpenCode requires dedicated configured config/data/state/cache opencode directories")?;
            verify_profile(&selected)?;roots.push(selected);
        }
    }
    Ok(roots)
}
/// Affine, nonserializable owner consent minted only by native picker and
/// actual affirmative dialog. Never convertible into ExternalConsent.
pub(crate) struct LocalAdmission{
    host:HostContexts,window:WindowGeneration,context:Arc<PreparedObservation>,
    selection:Arc<Mutex<Selection>>,executable:PathBuf,entrypoint:Option<PathBuf>,profile:Option<PathBuf>,
    expires:Instant,id:Uuid,provider:LocalProvider,coding_tools:bool,repo_context:bool,retired:Arc<AtomicBool>,
}
impl LocalAdmission {
    pub(crate) fn id(&self)->Uuid{self.id}
    pub(crate) fn window_generation(&self)->Uuid{self.window.nonce}
    pub(crate) fn revocation(&self)->Arc<AtomicBool>{Arc::clone(&self.retired)}
    pub(crate) fn watch_window(&self)->tokio::sync::watch::Receiver<Option<Uuid>>{self.host.watch_window_generation()}
    pub(crate) fn provider(&self)->LocalProvider{self.provider}
    pub(crate) fn checkout(&self)->&Path{self.context.local_checkout()}
    // Native bridge scope only; no permission or provider account is minted.
    pub(in crate::extensions::broker) fn verified_context(&self)->crate::extensions::broker::VerifiedContext{self.context.local_verified_context().clone()}
    pub(crate) fn executable(&self)->&Path{&self.executable}
    pub(crate) fn entrypoint(&self)->Option<&Path>{self.entrypoint.as_deref()}
    pub(crate) fn profile(&self)->Option<&Path>{self.profile.as_deref()}
    pub(crate) fn expires(&self)->Instant{self.expires}
    pub(crate) fn coding_tools(&self)->bool{self.coding_tools}
    /// Explicit separate native opt-in; not itself a capability receipt.
    pub(crate) fn repo_context(&self)->bool{self.repo_context}
    pub(crate) fn fingerprints(&self)->Result<(String,Option<String>)>{
        let s=self.selection.lock().map_err(|_|"native selection unavailable")?;
        Ok((s.executable.digest_hex(),s.entrypoint.as_ref().map(HeldProgram::digest_hex)))
    }
    pub(crate) fn current(&self,window:&WebviewWindow)->bool{
        !self.retired.load(Ordering::Acquire)&&Instant::now()<self.expires&&
            scope_current(&self.host,self.window,&self.context,window,false)
    }
    /// Logical generation acceptance only after verify_for_delivery:
    /// hold current native state through this synchronous nonblocking poll.
    /// No directory/profile/digest verification here; callers must complete
    /// the actual native checks first. Do not re-enter or wait in callback.
    pub(crate) fn with_current<T>(&self,window:&WebviewWindow,action:impl FnOnce()->T)->Result<T>{
        let(actual,generation)=live_target::owner_local(window,false)?;
        if actual.owner!=self.host.owner||generation!=self.window{return Err("native local Harness owner stale".into())}
        let state=self.host.state.lock().map_err(|_|"native local Harness context unavailable")?;
        if self.retired.load(Ordering::Acquire)||Instant::now()>=self.expires||state.window!=Some(self.window)||
            !self.context.is_current(&state.live,self.window,Instant::now()){
            return Err("native local Harness context retired".into())
        }
        Ok(action())
    }
    /// Final actual Git check after all native selection/profile/digest
    /// work. No physical verification after this final target observation;
    /// caller may only accept its exact generation under with_current.
    pub(crate) async fn verify_for_delivery(&self,window:&WebviewWindow)->Result<()>{
        let outcome:Result<()>=async {
            if !self.current(window){return Err("native local Harness owner stale".into())}
            check_selection(&self.host,Arc::clone(&self.selection),self.expires).await?;
            if !self.host.verify_pi_context(self.window,&self.context).await?{
                return Err("native local Harness checkout changed".into())
            }
            self.with_current(window,||())
        }.await;
        if outcome.is_err(){self.retired.store(true,Ordering::Release);}
        outcome
    }
    pub(crate) async fn verify(&self,window:&WebviewWindow)->Result<()>{
        let outcome:Result<()>=async {
            if !self.current(window){return Err("native local Harness owner stale".into())}
            if !self.host.verify_pi_context(self.window,&self.context).await?{return Err("native local Harness checkout changed".into())}
            check_selection(&self.host,Arc::clone(&self.selection),self.expires).await?;
            if !self.host.verify_pi_context(self.window,&self.context).await?||!self.current(window){
                return Err("native local Harness owner or checkout changed".into())
            }
            Ok(())
        }.await;
        if outcome.is_err(){self.retired.store(true,Ordering::Release);}
        outcome
    }
}
fn scope_current(host:&HostContexts,w:WindowGeneration,context:&PreparedObservation,window:&WebviewWindow,focus:bool)->bool{
    if !context.local_identity_current(){return false}
    let Ok((actual,generation))=live_target::owner_local(window,focus)else{return false};
    if actual.owner!=host.owner||generation!=w{return false}
    let Ok(s)=host.state.lock()else{return false};
    s.window==Some(w)&&context.is_current(&s.live,w,Instant::now())
}
async fn check_selection(host:&HostContexts,selection:Arc<Mutex<Selection>>,expires:Instant)->Result<()>{
    let permit=host.try_local_profile_io().ok_or("native file verification busy")?;
    let deadline=expires.min(Instant::now()+VERIFY_TTL);
    let job=tauri::async_runtime::spawn_blocking(move||{
        let _permit=permit;
        selection.lock().map_err(|_|"native selection unavailable".to_owned())?.verify(deadline)
    });
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),job).await
        .map_err(|_|"native file verification expired")?.map_err(|_|"native file verification unavailable")?
}
async fn capture_program(host:&HostContexts,path:PathBuf,executable:bool,expires:Instant)->Result<HeldProgram>{
    let permit=host.try_local_profile_io().ok_or("native file verification busy")?;
    let deadline=expires.min(Instant::now()+VERIFY_TTL);
    let worker=tauri::async_runtime::spawn_blocking(move||{let _permit=permit;HeldProgram::capture(&path,executable,deadline)});
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),worker).await
        .map_err(|_|"native file verification expired")?.map_err(|_|"native file verification unavailable")?
}
async fn pick(window:&WebviewWindow,title:&str,folder:bool,deadline:Instant,lease:&Arc<PickerGuard>)->Result<PathBuf>{
    let (tx,rx)=tokio::sync::oneshot::channel();
    let picker=window.dialog().file().set_title(title).set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))]
    let picker=picker.set_parent(window);
    let physical=Arc::clone(lease);
    if folder{picker.pick_folder(move|p|{let _physical=physical;let _=tx.send(p);});}
    else{picker.pick_file(move|p|{let _physical=physical;let _=tx.send(p);});}
    let path=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),rx).await
        .map_err(|_|"native selection expired")?.map_err(|_|"native selection closed")?
        .ok_or("native selection cancelled")?;
    path.into_path().map_err(|_|"native path invalid".into())
}
async fn choose(window:&WebviewWindow,title:&str,body:String,button:&str,deadline:Instant,lease:&Arc<PickerGuard>)->Result<()>{
    let (tx,rx)=tokio::sync::oneshot::channel();
    let physical=Arc::clone(lease);
    window.dialog().message(body).title(title).kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(button.into(),"Cancel".into()))
        .parent(window).show(move|yes|{let _physical=physical;let _=tx.send(yes);});
    let yes=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),rx).await
        .map_err(|_|"native confirmation expired")?.map_err(|_|"native confirmation closed")?;
    if !yes{return Err("native confirmation declined".into())}Ok(())
}
/// Explicit user-level native selection. Pi selects the actual installed Node
/// executable, JavaScript CLI entrypoint and configured agent directory;
/// OpenCode selects its actual native service image and dedicated profile,
/// then requires separate transport and no-autonomy proof in its adapter. No renderer filesystem input.
pub(crate) async fn approve(window:&WebviewWindow,provider:LocalProvider,coding_tools:bool,repo_context:bool)->Result<LocalAdmission>{
    if !cfg!(any(unix,windows)){return Err("local native child platform unavailable".into())}
    if repo_context&&coding_tools{return Err("repository-context bridge requires bridge-only mode without coding tools".into())}
    if provider==LocalProvider::OpenCode&&repo_context&&!cfg!(any(target_os="linux",target_os="macos",windows)){
        return Err("local OpenCode repository-context bridge unavailable on this platform".into())
    }
    if provider==LocalProvider::OpenCode&&!coding_tools&&!repo_context{return Err("local OpenCode requires explicit coding-tool consent or the separate read-only bridge mode".into())}
    let guard=PickerGuard::take()?;
    let(host,w)=live_target::owner_local(window,true)?;
    let context=Arc::new(host.observe_live(w,Instant::now())?.ok_or("prepare the native checkout first")?);
    let deadline=(Instant::now()+PICK_TTL).min(context.expiry());
    let require_owner=||if scope_current(&host,w,&context,window,false){Ok(())}else{Err("native local Harness owner changed".to_owned())};
    if !host.verify_pi_context(w,&context).await?{return Err("native checkout changed".into())}
    let title=if provider==LocalProvider::Pi{"Select the actual installed Node executable (not an npm shim)"}else{"Select the actual local OpenCode executable"};
    let file=pick(window,title,false,deadline,&guard).await?;require_owner()?;
    let executable=capture_program(&host,file,true,deadline).await?;require_owner()?;
    let entrypoint=if provider==LocalProvider::Pi{
        let path=pick(window,"Select the installed Pi JavaScript CLI entrypoint",false,deadline,&guard).await?;require_owner()?;
        if !path.extension().and_then(|v|v.to_str()).is_some_and(|v|matches!(v,"js"|"mjs"|"cjs")){
            return Err("select the actual installed Pi JavaScript entrypoint".into())
        }
        let entry=capture_program(&host,path,false,deadline).await?;require_owner()?;
        Some(entry)
    }else{None};
    // OpenCode bridge-only mode has no selected profile or imported
    // existing credentials/config. The transport stages a fresh private
    // profile and proves its exact fixed IPC/plugin policy before launch.
    let(profile,profile_roots)=if provider==LocalProvider::OpenCode&&repo_context{
        (None,Vec::new())
    }else{
        let title=if provider==LocalProvider::Pi{"Select your configured Pi agent directory (existing login)"}else{"Select your dedicated GitEverything OpenCode profile root (config/data/state/cache, separately configured provider)"};
        let path=pick(window,title,true,deadline,&guard).await?;require_owner()?;
        let root=ExactDirectory::capture(&path).map_err(|_|"selected provider profile invalid")?;
        display_path(root.path())?;verify_profile_root(&root)?;
        let checkout=context.local_checkout();
        if root.path().starts_with(checkout)||checkout.starts_with(root.path()){return Err("select a dedicated profile outside and separate from this checkout".into())}
        let profile_roots=if provider==LocalProvider::OpenCode{opencode_profile_roots(&root)?}else{Vec::new()};
        (Some(root),profile_roots)
    };
    let executable_path=executable.path();
    let entrypoint_path=entrypoint.as_ref().map(HeldProgram::path);
    let profile_path=profile.as_ref().map(|p|p.path().to_owned());
    let tool_notice=if coding_tools{"Coding tools requested: the selected CLI may use its own coding tools and execute code with your OS account's normal permissions. The checkout is its initial working directory, not a filesystem boundary."}else{"Coding tools are not authorized. Only the separately approved bounded repository-context bridge may be enabled."};
    let mut text=format!("Connect {} as your own local user?\n\nExact checkout: {}\nSelected executable: {}\nSHA-256: {}\n",
        provider.name(),display_path(context.local_checkout())?,display_path(&executable_path)?,executable.digest_hex());
    if let Some(entry)=entrypoint.as_ref(){text.push_str(&format!("CLI entrypoint: {}\nSHA-256: {}\n",display_path(&entry.path())?,entry.digest_hex()));}
    if let Some(path)=profile_path.as_ref(){text.push_str(&format!("Existing provider profile: {}\n",display_path(path)?));}
    if provider==LocalProvider::Pi{text.push_str("\nPi uses built-in tools only when allowed; extension/MCP/skill/template/theme/context discovery and trust-gated project resources are disabled. Automatic package installs/updates and model-catalog refresh are disabled; use a locally configured model and login. No ambient login environment is inherited. Explicitly requested provider calls remain possible. The CLI can perform its normal selected-profile or project migration/config maintenance; this is not an OS read-only guarantee.\n");}
    else if repo_context{text.push_str("\nThis is a fresh, dedicated OpenCode bridge-only session. No existing personal provider profile, stored login, configuration, automation or session is imported. A separate native device-sign-in confirmation is required for the supported provider. The adapter must verify the fixed bundled bridge and deny every other tool, with no managed configuration or fallback, before starting the owned service.\n");}
    else{text.push_str("\nUse a dedicated OpenCode profile with separately configured provider settings. A fresh isolated in-memory session database is used; existing stored sessions, automations and database-backed login are not imported. Existing profile config may be used; if needed, a later separate native confirmation starts the selected supported device sign-in (GitHub Copilot or OpenAI Codex). You enter its device code in your own browser, never in GitEverything. The app does not read or transfer your provider credentials. Do not use a shared personal profile. Its selected XDG config/data/state/cache roots are used without copying credentials; additional native runtime preflight must approve before launch.\n");}
    text.push_str(&format!("\n{tool_notice}\n\nThis is a trusted local installation, not a signed extension or protection against other processes running as you. It may use its existing provider login (and incur provider charges). GitEverything does not read or transfer credentials or verify which provider account is logged in. No generic host capability or shell API is granted. Approval is for this native window and exact checkout only, until context expiry or disconnect."));
    choose(window,"Authorize local Harness",text,"Connect local Harness",deadline,&guard).await?;
    require_owner()?;
    if repo_context{
        choose(window,"Authorize read-only GitEverything repository context",format!("Allow the exact bundled GitEverything {} bridge to request giteverything.repo-context @ 1.0.0 / read-context for this selected checkout only?\n\nCheckout: {}\nSchema: fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6\n\nOnly opaque repository/worktree identifiers, base/head revision and generation are returned. No local paths, file contents, write, shell, network, generic API or other capability grant. The result may be sent to your selected model when it calls the tool. The bridge requires a genuine current native Harness run and separate governed platform authorization; approval ends with that run/window/context.",provider.name(),display_path(context.local_checkout())?),"Allow read-only repository context",deadline,&guard).await?;
        require_owner()?;
    }
    let selection=Arc::new(Mutex::new(Selection{executable,entrypoint,profile,profile_roots}));
    check_selection(&host,Arc::clone(&selection),deadline).await?;
    if !host.verify_pi_context(w,&context).await?{return Err("native checkout changed".into())}
    require_owner()?;
    let expires=context.expiry();
    if deadline<=Instant::now()||expires<=Instant::now(){return Err("native approval expired".into())}
    Ok(LocalAdmission{host,window:w,context,selection,executable:executable_path,entrypoint:entrypoint_path,
        profile:profile_path,expires,id:Uuid::new_v4(),provider,coding_tools,repo_context,retired:Arc::new(AtomicBool::new(false))})
}
/// Native caller-only bounded action confirmation. The renderer cannot call
/// this function directly or substitute its context/window.
pub(crate) async fn confirm_action(admission:&LocalAdmission,window:&WebviewWindow,title:&str,body:String,button:&str)->Result<()>{
    if body.is_empty()||body.len()>8192||body.chars().any(|c|!matches!(c,'\n'|'\t')&&(c.is_control()||matches!(c,'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))){
        return Err("local Harness action display invalid".into())
    }
    let _guard=PickerGuard::take()?;
    admission.verify(window).await?;
    if !scope_current(&admission.host,admission.window,&admission.context,window,true){return Err("local Harness window is not focused".into())}
    choose(window,title,body,button,admission.expires.min(Instant::now()+PICK_TTL),&guard).await?;
    admission.verify(window).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_display_refuses_control_and_bidi(){
        assert!(display_path(Path::new("/tmp/normal")).is_ok());
        assert!(display_path(Path::new("/tmp/a\u{202e}")).is_err());
        assert!(display_path(Path::new("/tmp/a\nb")).is_err());
    }
    #[test]
    fn local_native_executable_rejects_script_or_shim(){
        assert!(!native_header(b"#!/usr/bin/env node\n"));
        assert!(!native_header(b"arbitrary file bytes!"));
        #[cfg(target_os="linux")]{let mut h=[0u8;20];h[..4].copy_from_slice(b"\x7fELF");h[4]=2;h[5]=1;
            if cfg!(target_arch="x86_64"){h[18]=62;assert!(native_header(&h))}else if cfg!(target_arch="aarch64"){h[18]=183;assert!(native_header(&h))}}
    }
    #[cfg(unix)]
    #[test]
    fn local_selected_entrypoint_detects_same_inode_bytes_and_replacement(){
        use std::os::unix::fs::PermissionsExt;
        let temp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(temp.path()).unwrap();let path=root.join("cli.mjs");
        std::fs::write(&path,b"export default 1;").unwrap();std::fs::set_permissions(&path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let deadline=Instant::now()+Duration::from_secs(10);let mut first=HeldProgram::capture(&path,false,deadline).unwrap();
        std::fs::write(&path,b"export default 2;").unwrap();assert!(first.verify(deadline).is_err());
        let mut second=HeldProgram::capture(&path,false,deadline).unwrap();let renamed=root.join("old.mjs");
        std::fs::rename(&path,&renamed).unwrap();std::fs::write(&path,b"export default 2;").unwrap();
        assert!(second.verify(deadline).is_err());
        std::fs::remove_file(&path).unwrap();std::os::unix::fs::symlink(&renamed,&path).unwrap();assert!(HeldProgram::capture(&path,false,deadline).is_err());
    }
    #[test]
    fn local_picker_reservation_is_affine(){
        let first=PickerGuard::take().unwrap();assert!(PickerGuard::take().is_err());
        let physical=Arc::clone(&first);drop(first);assert!(PickerGuard::take().is_err());drop(physical);assert!(PickerGuard::take().is_ok());
    }
}

pub(crate) mod sidecar;
