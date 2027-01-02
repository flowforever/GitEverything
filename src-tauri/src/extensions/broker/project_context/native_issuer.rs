//! First production read-only Project Tools issuer. Native directory picker is
//! the selection authority; a renderer path is only an equality constraint.
//! Registrations are session-local. No task execution, permission grant or
//! Agent/companion context is minted.
use super::*;
pub(crate) mod polyglot;
pub(crate) mod terminal;
pub(crate) use polyglot::PolyglotToolsHost;
use polyglot::{polyglot_owner,polyglot_enabled};
mod artifact;
use artifact::{ArtifactGrant,ArtifactOpened,ArtifactRequest,ArtifactText,Candidate};
use crate::extensions::{registry::Store, package};
use crate::extensions::broker::project_manifest_snapshot::{self,ManifestSnapshot,SnapshotIdentity};
use serde::{Deserialize,Serialize};
use std::{collections::HashMap,fs::{self,OpenOptions},io::Read};
use tauri::{Manager,WebviewWindow,WindowEvent};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use crate::extensions::broker::project_task_plan::{installation::InstalledProof,TrustedInstallation,
    NativeClick,NativeRunGrant,Plans,Selection,TaskTrust,supervisor::{self,RunHandle,RunPhase,RunStatus}};

const MAX_REGISTRATIONS:usize=32;
const MAX_SETTINGS:u64=2*1024*1024;
const PICK_TTL:Duration=Duration::from_secs(120);
const MAX_RECENTS:usize=200;
type ActiveProject=Active<VerifiedCheckout>;
#[derive(Clone)]
struct Pending{request:Request,expected:String,claimed:bool}
struct KnownRegistration{active:Arc<ActiveProject>,anchor:PathBuf}
struct Observation{identity:SnapshotIdentity,manifests:HashMap<String,String>}
struct ProjectRun{lease_id:Uuid,handle:Arc<RunHandle>}
struct RunGuard{handle:Arc<RunHandle>,published:bool}
impl Drop for RunGuard{
    fn drop(&mut self){if !self.published{self.handle.stop();self.handle.finish(RunPhase::Unavailable,None);}}
}
#[derive(Default)]
struct State{
    pending:Option<Pending>,
    known:HashMap<Uuid,KnownRegistration>,
    trusted_tools:HashMap<Uuid,Arc<InstalledProof>>,
    trusted_tasks:HashMap<Uuid,Vec<TaskTrust>>,
    observation:Option<Observation>,
    run:Option<ProjectRun>,
    artifacts:HashMap<Uuid,Arc<ArtifactGrant>>,
}
struct Inner{
    builtin_id:&'static str,
    selections:ProjectSelections,
    state:Mutex<State>,
    physical_picker:Arc<AtomicBool>,
    collecting:Arc<AtomicBool>,
    artifact_read:Arc<AtomicBool>,
}
#[derive(Clone)]
pub(crate) struct ProjectToolsHost(Arc<Inner>);
impl Default for ProjectToolsHost{
    fn default()->Self{
        Self::new(NODE_PROVIDER,Arc::new(AtomicBool::new(false)),Arc::new(AtomicBool::new(false)))
    }
}
struct PendingGuard {host:ProjectToolsHost,request:Request,done:bool}
impl Drop for PendingGuard{
    fn drop(&mut self){
        if !self.done{let _=self.host.cancel(self.request.window,self.request.nonce,false);}
    }
}
struct Exclusive(Arc<AtomicBool>);
impl Exclusive{
    fn take(flag:&Arc<AtomicBool>)->Result<Self>{
        if flag.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).is_err(){return Err("project operation busy")}
        Ok(Self(flag.clone()))
    }
}
impl Drop for Exclusive{fn drop(&mut self){self.0.store(false,Ordering::Release)}}

impl ProjectToolsHost{
    fn new(builtin_id:&'static str,physical_picker:Arc<AtomicBool>,collecting:Arc<AtomicBool>)->Self{
        Self(Arc::new(Inner{builtin_id,selections:Selections::default(),state:Mutex::new(State::default()),physical_picker,collecting,artifact_read:Arc::new(AtomicBool::new(false))}))
    }
    pub(crate) fn polyglot(&self)->PolyglotToolsHost{
        PolyglotToolsHost::new(Self::new(POLYGLOT_OWNER,self.0.physical_picker.clone(),Arc::new(AtomicBool::new(false))))
    }
    pub(crate) fn attach_main_window(&self,window:&WebviewWindow){
        if window.label()!="main"{return}
        let id=Uuid::new_v4();
        if self.0.selections.attach_window(id).is_err(){return}
        let host=self.clone();
        window.on_window_event(move|event|{
            if matches!(event,WindowEvent::Destroyed){
                if let Ok(mut state)=host.0.state.lock(){
                    if host.0.selections.destroy_window(id).is_ok(){state.pending=None;state.known.clear();state.trusted_tools.clear();state.trusted_tasks.clear();retire_run(&mut state);}
                }
            }
        });
    }
    fn window(&self)->Result<Uuid>{
        self.0.selections.state.lock().map_err(|_|"project owner unavailable")?.window.ok_or("project owner unavailable")
    }
    fn invalidate(&self){
        if let Ok(mut state)=self.0.state.lock(){
            if let Ok(window)=self.window(){
                if let Ok(mut selection)=self.0.selections.state.lock(){
                    if selection.window==Some(window){Selections::retire_locked(&mut selection);}
                }
            }
            state.known.clear();state.trusted_tools.clear();state.trusted_tasks.clear();retire_run(&mut state);state.pending=None;
        }
    }
    fn begin(&self,window:Uuid,expected:String,epoch:u64)->Result<Request>{
        if expected.is_empty()||expected.len()>4096||expected.chars().any(char::is_control){return Err("invalid current repository constraint")}
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        state.known.retain(|_,a|a.active.request.builtin_epoch==epoch&&a.active.request.window==window);
        prune_tools(&mut state);
        let now=Instant::now();
        let mut request=self.0.selections.begin(window,self.0.builtin_id,epoch,now)?;
        retire_run(&mut state);
        // Native dialog may take longer than the normal fixed Git proof.
        request.expires=now.checked_add(PICK_TTL).ok_or("project selection clock invalid")?;
        {
            let mut selection=self.0.selections.state.lock().map_err(|_|"project owner unavailable")?;
            selection.pending=Some(request);
        }
        state.pending=Some(Pending{request,expected,claimed:false});Ok(request)
    }
    fn claim(&self,window:Uuid,id:Uuid,epoch:u64)->Result<Pending>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        let p=state.pending.as_mut().ok_or("project selection unavailable")?;
        if p.request.window!=window||p.request.nonce!=id||p.request.builtin_epoch!=epoch||
            p.claimed||!self.0.selections.still_pending(p.request){
            return Err("project selection changed")
        }
        p.claimed=true;Ok(p.clone())
    }
    fn pending_current(&self,p:&Pending)->bool{
        self.0.selections.still_pending(p.request)
    }
    fn remember(&self,p:&Pending,lease:&ProjectLease,anchor:PathBuf)->Result<()>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        if !state.pending.as_ref().is_some_and(|current|current.request==p.request)||
            self.0.selections.publish_result(&lease.0,p.request.builtin_epoch,Instant::now(),()).is_err(){
            return Err("project selection superseded")
        }
        // Replace previous approval for same canonical path instead of
        // accumulating handles to the same checkout.
        state.known.retain(|id,a|*id==lease.registration()||a.active.target.checkout.path()!=lease.0.target.checkout.path());
        prune_tools(&mut state);
        if state.known.len()>=MAX_REGISTRATIONS&&!state.known.contains_key(&lease.registration()){
            let _=self.0.selections.retire_selection(p.request.window,p.request.generation);
            return Err("project registration capacity reached")
        }
        state.known.insert(lease.registration(),KnownRegistration{active:lease.0.clone(),anchor});
        state.pending=None;Ok(())
    }
    fn known(&self,id:Uuid,p:&Pending)->Result<Arc<ActiveProject>>{
        let state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        let a=state.known.get(&id).map(|r|&r.active).filter(|a|a.request.window==p.request.window&&
            a.request.builtin_epoch==p.request.builtin_epoch).ok_or("project registration unavailable")?;
        if !same_display_path(a.target.checkout.path(),&p.expected){return Err("project registration is not this checkout")}
        Ok(a.clone())
    }
    fn forget_checkout(&self,window:Uuid,path:&str)->Result<()>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        let mut selection=self.0.selections.state.lock().map_err(|_|"project owner unavailable")?;
        if selection.window!=Some(window){return Err("project owner changed")}
        state.known.retain(|_,r|!same_display_path(r.active.target.checkout.path(),path)&&!same_display_path(&r.anchor,path));
        prune_tools(&mut state);
        let retire=selection.active.as_ref().is_some_and(|a|!state.known.contains_key(&a.target.registration))||
            state.pending.as_ref().is_some_and(|p|p.expected==path);
        if retire{Selections::retire_locked(&mut selection);state.pending=None;retire_run(&mut state);}
        Ok(())
    }
    fn revoke_registration(&self,lease:&ProjectLease){
        let id=lease.registration();
        if let Ok(mut state)=self.0.state.lock(){
            if state.known.get(&id).is_some_and(|r|Arc::ptr_eq(&r.active,&lease.0)){state.known.remove(&id);state.trusted_tools.remove(&id);state.trusted_tasks.remove(&id);}
            if let Ok(mut selection)=self.0.selections.state.lock(){
                if selection.active.as_ref().is_some_and(|a|Arc::ptr_eq(a,&lease.0)){
                    Selections::retire_locked(&mut selection);state.pending=None;retire_run(&mut state);
                }
            }
        }
    }
    fn active(&self,window:Uuid,id:Uuid,epoch:u64)->Result<ProjectLease>{
        let state=self.0.selections.state.lock().map_err(|_|"project owner unavailable")?;
        let a=state.active.as_ref().filter(|a|a.lease_id==id&&a.request.window==window&&a.live(epoch,Instant::now()))
            .ok_or("project lease unavailable")?;
        Ok(ProjectLease(a.clone()))
    }
    fn trusted_installation(&self,window:Uuid,lease_id:Uuid,epoch:u64)->Result<TrustedInstallation>{
        let lease=self.active(window,lease_id,epoch)?;
        lease.checkout(epoch,Instant::now())?;
        let state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        let known=state.known.get(&lease.registration()).ok_or("unknown registered project")?;
        if !Arc::ptr_eq(&known.active,&lease.0)||known.active.target.account!=lease.0.target.account{
            return Err("toolchain registration changed")
        }
        let proof=state.trusted_tools.get(&lease.registration()).ok_or("installed toolchain not trusted")?.clone();
        Ok(proof.record())
    }
    fn artifact_current(&self,lease:&ProjectLease,epoch:u64,revision:&str)->bool{
        if lease.cancelled(){return false;}
        let Ok(state)=self.0.state.lock()else{return false};
        if !state.observation.as_ref().is_some_and(|o|o.identity.generation==lease.id().to_string()&&o.identity.revision==revision){return false;}
        self.0.selections.publish_project_result(lease,epoch,Instant::now(),()).is_ok()
    }
    fn publish_artifact(&self,lease:&ProjectLease,epoch:u64,artifact:ArtifactGrant)->Result<ArtifactOpened>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        self.0.selections.publish_project_result(lease,epoch,Instant::now(),())?;
        if !state.observation.as_ref().is_some_and(|o|o.identity.generation==lease.id().to_string()&&o.identity.revision==artifact.revision){
            return Err("artifact source observation changed")
        }
        // Bounded ephemeral grants; a fifth artifact requires closing/replacing
        // the old grant or refreshing the exact native project observation.
        if state.artifacts.len()>=4{return Err("close a package source before opening another")}
        let opened=artifact.opened();
        state.artifacts.insert(artifact.id,Arc::new(artifact));
        Ok(opened)
    }
    fn artifact(&self,lease:&ProjectLease,epoch:u64,id:Uuid)->Result<Arc<ArtifactGrant>>{
        let state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        self.0.selections.publish_project_result(lease,epoch,Instant::now(),())?;
        let grant=state.artifacts.get(&id).filter(|g|state.observation.as_ref().is_some_and(|o|o.identity.generation==lease.id().to_string()&&o.identity.revision==g.revision))
            .ok_or("package source grant unavailable")?;
        Ok(grant.clone())
    }
    fn reserve_run(&self,lease:&ProjectLease,epoch:u64,revision:&str,manifest_path:&str,digest:&str,script:String)
        ->Result<(Selection,Arc<RunHandle>)>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        self.0.selections.publish_project_result(lease,epoch,Instant::now(),())?;
        let observation=state.observation.as_ref().filter(|o|o.identity.generation==lease.id().to_string()&&
            o.identity.revision==revision&&o.manifests.get(manifest_path).is_some_and(|d|d==digest)).ok_or("project source observation changed")?;
        let selection=Selection{identity:observation.identity.clone(),builtin_epoch:epoch,
            manifest_path:manifest_path.into(),manifest_digest:digest.into(),script};
        if state.run.as_ref().is_some_and(|r|!r.handle.terminal()){return Err("a project task is already running")}
        let handle=RunHandle::new();state.run=Some(ProjectRun{lease_id:lease.id(),handle:handle.clone()});
        Ok((selection,handle))
    }
    fn run_live(&self,lease:&ProjectLease,handle:&Arc<RunHandle>,epoch:u64,observation:Option<&SnapshotIdentity>)->bool{
        if handle.cancelled()||lease.cancelled(){return false;}
        let Ok(state)=self.0.state.lock()else{return false};
        if !state.run.as_ref().is_some_and(|r|r.lease_id==lease.id()&&Arc::ptr_eq(&r.handle,handle))||
            !state.trusted_tools.contains_key(&lease.registration())||
            observation.is_some_and(|i|!state.observation.as_ref().is_some_and(|o|&o.identity==i)){return false;}
        self.0.selections.publish_project_result(lease,epoch,Instant::now(),()).is_ok()
    }
    fn task_is_trusted(&self,lease:&ProjectLease,key:&TaskTrust)->Result<bool>{
        let state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        Ok(state.trusted_tasks.get(&lease.registration()).is_some_and(|tasks|tasks.contains(key)))
    }
    fn remember_task(&self,lease:&ProjectLease,handle:&Arc<RunHandle>,epoch:u64,key:TaskTrust)->Result<()>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        self.0.selections.publish_project_result(lease,epoch,Instant::now(),())?;
        if !state.run.as_ref().is_some_and(|r|r.lease_id==lease.id()&&Arc::ptr_eq(&r.handle,handle))||handle.cancelled(){
            return Err("project Run operation changed")
        }
        let slots=state.trusted_tasks.entry(lease.registration()).or_default();
        if !slots.contains(&key){if slots.len()>=128{slots.remove(0);}slots.push(key);}
        Ok(())
    }
    fn task_handle(&self,lease_id:Uuid,run_id:Uuid)->Result<Arc<RunHandle>>{
        let state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        state.run.as_ref().filter(|r|r.lease_id==lease_id&&r.handle.id==run_id).map(|r|r.handle.clone()).ok_or("project task unavailable")
    }
    fn cancel(&self,window:Uuid,id:Uuid,lease_id:bool)->Result<()>{
        let mut state=self.0.state.lock().map_err(|_|"project owner unavailable")?;
        let generation={
            let selection=self.0.selections.state.lock().map_err(|_|"project owner unavailable")?;
            if selection.window!=Some(window){return Err("project owner changed")}
            if lease_id{selection.active.as_ref().filter(|a|a.lease_id==id).map(|a|a.request.generation)}
            else{selection.pending.filter(|p|p.nonce==id).map(|p|p.generation)
                .or_else(||selection.active.as_ref().filter(|a|a.request.nonce==id).map(|a|a.request.generation))}
        };
        if let Some(generation)=generation{self.0.selections.retire_selection(window,generation)?;retire_run(&mut state);}
        if !lease_id&&state.pending.as_ref().is_some_and(|p|p.request.nonce==id){state.pending=None;}
        Ok(())
    }
}
fn retire_run(state:&mut State){
    state.observation=None;state.artifacts.clear();
    if let Some(run)=state.run.take(){run.handle.stop();}
}
fn prune_tools(state:&mut State){
    let known=&state.known;
    state.trusted_tools.retain(|id,_|known.contains_key(id));
    state.trusted_tasks.retain(|id,_|known.contains_key(id));
}
fn app_origin(window:&WebviewWindow)->bool{
    let app=window.app_handle();
    if app.config().identifier!=crate::app_identity::APP_IDENTIFIER{return false}
    let Ok(url)=window.url()else{return false};
    if !url.username().is_empty()||url.password().is_some(){return false}
    if cfg!(windows){
        let https=app.config().app.windows.iter().find(|w|w.label=="main").is_some_and(|w|w.use_https_scheme);
        url.scheme()==(if https{"https"}else{"http"})&&url.host_str()==Some("tauri.localhost")&&
            url.port_or_known_default()==Some(if https{443}else{80})
    }else{url.scheme()=="tauri"&&url.host_str()==Some("localhost")&&url.port().is_none()}
}
fn native_owner(window:&WebviewWindow,focus:bool,visible:bool)->Result<(ProjectToolsHost,Uuid)>{
    if window.label()!="main"||(visible&&!window.is_visible().unwrap_or(false))||!app_origin(window)||
        (focus&&!window.is_focused().unwrap_or(false)){return Err("project tools require the actual main application window")}
    let host=window.app_handle().try_state::<ProjectToolsHost>().ok_or("project owner unavailable")?.inner().clone();
    let id=host.window()?;Ok((host,id))
}
fn window_owner(window:&WebviewWindow,focus:bool)->Result<(ProjectToolsHost,Uuid)>{native_owner(window,focus,true)}
fn app_data(window:&WebviewWindow)->Result<PathBuf>{
    let path=window.app_handle().path().app_data_dir().map_err(|_|"project settings unavailable")?;
    fs::canonicalize(path).map_err(|_|"project settings unavailable")
}
fn builtin_epoch(window:&WebviewWindow)->Result<u64>{
    let app=window.app_handle();
    let store=Store::new(app_data(window)?,env!("CARGO_PKG_VERSION").into(),app.package_info().version.to_string());
    store.builtin_enabled_epoch(NODE_PROVIDER).map_err(|_|"Node Project Tools is not enabled")
}
// Only UI equality check. Never open a renderer-supplied path.
fn same_display_path(selected:&Path,expected:&str)->bool{
    #[cfg(unix)] {selected==Path::new(expected)}
    #[cfg(windows)] {
        let selected=dunce::simplified(selected).to_string_lossy().replace('\\',"/");
        let expected=dunce::simplified(Path::new(expected)).to_string_lossy().replace('\\',"/");
        selected.eq_ignore_ascii_case(&expected)
    }
}
#[derive(Deserialize)]
struct Saved{settings:SavedSettings}
#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct SavedSettings{recent_repos:Vec<SavedRepo>}
#[derive(Deserialize)]
struct SavedRepo{path:String}
fn saved_roots(data:&Path)->Result<Vec<String>>{
    let root=ExactDirectory::capture(data).map_err(|_|"project settings root changed")?;
    let path=root.path().join("settings.json");
    let mut options=OpenOptions::new();options.read(true);
    #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt;options.custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC);}
    #[cfg(windows)] {use std::os::windows::fs::OpenOptionsExt;options.custom_flags(0x00200000);}
    let file=options.open(&path).map_err(|_|"project catalog unavailable")?;
    let meta=file.metadata().map_err(|_|"project catalog unavailable")?;
    if !package::plain_file(&meta)||meta.len()>MAX_SETTINGS{return Err("project catalog is unsafe or too large")}
    #[cfg(windows)] package::verify_registry_file(&file,&path).map_err(|_|"project catalog changed")?;
    let mut bytes=Vec::new();file.take(MAX_SETTINGS+1).read_to_end(&mut bytes).map_err(|_|"project catalog unreadable")?;
    root.verify().map_err(|_|"project settings root changed")?;
    if bytes.len() as u64>MAX_SETTINGS{return Err("project catalog too large")}
    let saved:Saved=serde_json::from_slice(&bytes).map_err(|_|"project catalog invalid")?;
    if saved.settings.recent_repos.len()>MAX_RECENTS{return Err("project catalog too large")}
    Ok(saved.settings.recent_repos.into_iter().map(|r|r.path).collect())
}
// Git porcelain -z is a fixed native read. Each record has exactly one
// worktree path; prunable/bare entries are not admitted. Treat path strings
// as constraints only until the held directory + common Git proof succeeds.
fn worktree_paths(bytes:&[u8])->Result<Vec<String>>{
    if bytes.is_empty()||bytes.len()>128*1024||!bytes.ends_with(&[0,0]){return Err("invalid worktree list")}
    let mut current:Option<String>=None;
    let mut excluded=false;let mut head=false;let mut rows=Vec::new();let mut count=0usize;
    for field in bytes.split(|b|*b==0){
        if field.is_empty(){
            if let Some(path)=current.take(){
                count+=1;if count>256{return Err("worktree list exceeds limit")}
                if !excluded&&head{rows.push(path);}
            }
            excluded=false;head=false;continue;
        }
        let field=std::str::from_utf8(field).map_err(|_|"invalid worktree list")?;
        if let Some(path)=field.strip_prefix("worktree "){
            if current.is_some()||path.is_empty()||path.len()>4096||path.chars().any(char::is_control)||
                !Path::new(path).is_absolute(){return Err("invalid worktree path")}
            current=Some(path.to_owned());
        }else if current.is_none(){return Err("invalid worktree record")}
        else if let Some(oid)=field.strip_prefix("HEAD "){
            if head||!matches!(oid.len(),40|64)||!oid.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){
                return Err("invalid worktree HEAD")
            }
            head=true;
        }else if field=="bare"||field=="prunable"||field.starts_with("prunable "){excluded=true;}
        else if field=="detached"||field=="locked"||field.starts_with("locked ")||field.starts_with("branch "){}
        else{return Err("unsupported worktree record")}
    }
    Ok(rows)
}
async fn require_registered(data:&Path,target:&VerifiedCheckout)->Result<PathBuf>{
    target.verify_local()?;
    let saved=saved_roots(data)?;
    if saved.iter().any(|row|same_display_path(target.checkout.path(),row)){return Ok(target.checkout.path().to_owned())}
    // For a user-picked linked worktree, prove both selected worktree and an
    // already registered anchor are in the same bounded native Git list.
    // Never read a manifest from the anchor and never use renderer paths as
    // the source of Git cwd; only an exact path from the verified listing.
    tokio::time::timeout(GIT_BUDGET,async{
        let records=worktree_paths(&git_read(&target.checkout,BrokerGitRead::WorktreeList,128*1024).await?)?;
        if !records.iter().any(|path|same_display_path(target.checkout.path(),path)){
            return Err("selected worktree absent from its native registration")
        }
        for path in records{
            if !saved.iter().any(|row|same_display_path(Path::new(&path),row)){continue}
            let anchor=ExactDirectory::capture(Path::new(&path)).map_err(|_|"registered worktree anchor changed")?;
            if path_reply(git_read(&anchor,BrokerGitRead::TopLevel,4096).await?)?!=anchor.path()||
                path_reply(git_read(&anchor,BrokerGitRead::CommonDir,4096).await?)?!=target.common.path(){continue}
            anchor.verify().map_err(|_|"registered worktree anchor changed")?;
            target.verify_local()?;
            return Ok(anchor.path().to_owned())
        }
        Err("Open or add the repository before enabling this exact linked worktree")
    }).await.map_err(|_|"project worktree proof timed out")?
}
fn exact_id(raw:&str)->Result<Uuid>{
    if raw.len()!=36{return Err("invalid project identifier")}
    Uuid::parse_str(raw).ok().filter(|v|!v.is_nil()).ok_or("invalid project identifier")
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct SelectionRequest{request_id:String}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Activation{registration_id:String,lease_id:String,worktree_id:String,repo_path:String}
fn activation(p:&Pending,lease:&ProjectLease)->Activation{
    Activation{registration_id:lease.registration().to_string(),lease_id:lease.id().to_string(),worktree_id:lease.0.target.worktree.to_string(),repo_path:p.expected.clone()}
}
fn same_owner(window:&WebviewWindow,p:&Pending,host:&ProjectToolsHost)->Result<()>{
    let (current,id,epoch)=if host.0.builtin_id==POLYGLOT_OWNER{
        let (current,id)=polyglot_owner(window,false,true)?;let(epoch,_)=polyglot_enabled(window)?;(current,id,epoch)
    }else{let(current,id)=window_owner(window,false)?;(current,id,builtin_epoch(window)?)};
    if !Arc::ptr_eq(&current.0,&host.0)||id!=p.request.window||epoch!=p.request.builtin_epoch{
        return Err("project selection owner changed")
    }
    Ok(())
}
#[tauri::command]
pub(crate) fn project_tools_begin(window:WebviewWindow,expected_repo_path:String)->std::result::Result<SelectionRequest,String>{
    let(host,id)=window_owner(&window,false)?;
    let epoch=builtin_epoch(&window)?;
    let request=host.begin(id,expected_repo_path,epoch)?;
    Ok(SelectionRequest{request_id:request.nonce.to_string()})
}
#[tauri::command]
pub(crate) async fn project_tools_activate(window:WebviewWindow,request_id:String)->std::result::Result<Activation,String>{
    let(host,id)=window_owner(&window,true)?;
    let epoch=builtin_epoch(&window)?;
    activate_for(window,request_id,host,id,epoch).await
}
async fn activate_for(window:WebviewWindow,request_id:String,host:ProjectToolsHost,id:Uuid,epoch:u64)->std::result::Result<Activation,String>{
    let pending=host.claim(id,exact_id(&request_id)?,epoch)?;
    let mut guard=PendingGuard{host:host.clone(),request:pending.request,done:false};
    let physical=Exclusive::take(&host.0.physical_picker)?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let title=if host.0.builtin_id==POLYGLOT_OWNER{"Select this checkout for enabled language Project Tools (read-only manifests)"}else{"Select this repository checkout for read-only Project Tools"};
    let dialog=window.dialog().file().set_title(title).set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))] let dialog=dialog.set_parent(&window);
    dialog.pick_folder(move|path|{let _hold=physical;let _=tx.send(path);});
    let picked=tokio::time::timeout_at(tokio::time::Instant::from_std(pending.request.expires),rx).await
        .map_err(|_|"project directory selection expired")?.map_err(|_|"project directory selection unavailable")?
        .ok_or("Project Tools activation cancelled")?;
    if !host.pending_current(&pending){return Err("project selection superseded".into())}
    same_owner(&window,&pending,&host)?;
    let selected=picked.into_path().map_err(|_|"project directory unavailable")?;
    let checkout=ExactDirectory::capture(&selected).map_err(|_|"selected checkout is not an exact local directory")?;
    if !same_display_path(checkout.path(),&pending.expected){return Err("Select the exact repository currently open in GitEverything".into())}
    let data=app_data(&window)?;
    let lease=host.0.selections.prepare_registered(pending.request,RegisteredSelection{id:Uuid::new_v4(),worktree:Uuid::new_v4(),
        checkout,window:id,builtin_id:host.0.builtin_id,builtin_epoch:epoch}).await?;
    same_owner(&window,&pending,&host)?;
    let anchor=require_registered(&data,&lease.0.target).await?;
    same_owner(&window,&pending,&host)?;
    host.remember(&pending,&lease,anchor)?;guard.done=true;
    Ok(activation(&pending,&lease))
}
#[tauri::command]
pub(crate) async fn project_tools_select(window:WebviewWindow,request_id:String,registration_id:String)->std::result::Result<Activation,String>{
    let(host,id)=window_owner(&window,false)?;
    let epoch=builtin_epoch(&window)?;
    select_for(window,request_id,registration_id,host,id,epoch).await
}
async fn select_for(window:WebviewWindow,request_id:String,registration_id:String,host:ProjectToolsHost,id:Uuid,epoch:u64)->std::result::Result<Activation,String>{
    let pending=host.claim(id,exact_id(&request_id)?,epoch)?;
    let mut guard=PendingGuard{host:host.clone(),request:pending.request,done:false};
    let registration=host.known(exact_id(&registration_id)?,&pending)?;
    registration.target.verify_local()?;
    let checkout=ExactDirectory::capture(registration.target.checkout.path()).map_err(|_|"registered project checkout changed")?;
    let lease=host.0.selections.prepare_registered(pending.request,RegisteredSelection{id:registration.target.registration,worktree:registration.target.worktree,
        checkout,window:id,builtin_id:host.0.builtin_id,builtin_epoch:epoch}).await?;
    same_owner(&window,&pending,&host)?;
    // A new HEAD is permitted, but a different directory/Git mapping or
    // account requires a new explicit native approval.
    registration.target.verify_local()?;
    if lease.0.target.account!=registration.target.account||lease.0.target.common.path()!=registration.target.common.path()||
        lease.0.target.gitdir.path()!=registration.target.gitdir.path(){return Err("registered project mapping changed".into())}
    let anchor=require_registered(&app_data(&window)?,&lease.0.target).await?;
    same_owner(&window,&pending,&host)?;
    host.remember(&pending,&lease,anchor)?;guard.done=true;
    Ok(activation(&pending,&lease))
}
#[derive(Serialize)]
pub(crate) struct TrustedToolchainStatus{label:String}
/// Explicit native selection + confirmation, no process or execution grant.
/// The renderer supplies only the opaque active lease id; the native picker
/// provides executable and distribution paths. Reuse is session-local.
#[tauri::command]
pub(crate) async fn project_tools_trust_node_toolchain(window:WebviewWindow,lease_id:String)
    ->std::result::Result<TrustedToolchainStatus,String>{
    let(host,id)=window_owner(&window,true)?;
    let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    let data=app_data(&window)?;
    require_registered(&data,&lease.0.target).await?;
    lease.verify_current(epoch).await?;
    let physical=Arc::new(Exclusive::take(&host.0.physical_picker)?);
    let expires=Instant::now()+PICK_TTL;
    let same=||->Result<()>{
        let(current,owner)=window_owner(&window,false)?;
        if !Arc::ptr_eq(&current.0,&host.0)||owner!=id||builtin_epoch(&window)?!=epoch||
            host.active(id,lease.id(),epoch).is_err()||Instant::now()>=expires{return Err("project toolchain selection expired or changed")}
        Ok(())
    };
    same()?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let keep=physical.clone();
    let dialog=window.dialog().file().set_title("Choose your installed Node executable (node or node.exe)");
    #[cfg(any(windows,target_os="macos"))] let dialog=dialog.set_parent(&window);
    dialog.pick_file(move|path|{let _hold=keep;let _=tx.send(path);});
    let node=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await
        .map_err(|_|"Node selection expired")?.map_err(|_|"Node selection unavailable")?
        .ok_or("Node selection cancelled")?.into_path().map_err(|_|"Node path unavailable")?;
    same()?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let keep=physical.clone();
    let dialog=window.dialog().file().set_title("Choose the installed npm, pnpm, or Yarn package directory (contains package.json)")
        .set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))] let dialog=dialog.set_parent(&window);
    dialog.pick_folder(move|path|{let _hold=keep;let _=tx.send(path);});
    let dist=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await
        .map_err(|_|"Manager selection expired")?.map_err(|_|"Manager selection unavailable")?
        .ok_or("Manager selection cancelled")?.into_path().map_err(|_|"Manager path unavailable")?;
    same()?;
    let target=lease.0.clone();
    let keep=physical.clone();
    let candidate=tauri::async_runtime::spawn_blocking(move||{
        let _hold=keep;
        let lease=ProjectLease(target);
        let root=lease.checkout(epoch,Instant::now())?;
        InstalledProof::inspect(root,&node,&dist,&mut ||!lease.cancelled()&&Instant::now()<expires)
    }).await.map_err(|_|"installed toolchain inspection failed")??;
    same()?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let keep=physical.clone();
    window.dialog().message(candidate.summary()).title("Trust installed project toolchain").kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Trust for this project".into(),"Cancel".into())).parent(&window)
        .show(move|approved|{let _hold=keep;let _=tx.send(approved);});
    let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await
        .map_err(|_|"Toolchain confirmation expired")?.map_err(|_|"Toolchain confirmation unavailable")?;
    if !approved{return Err("Toolchain approval cancelled".into())}
    same()?;
    let candidate=Arc::new(candidate);
    let proof=candidate.clone();let target=lease.0.clone();
    let keep=physical.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let _hold=keep;let lease=ProjectLease(target);
        lease.checkout(epoch,Instant::now())?;
        proof.recheck(&mut ||!lease.cancelled()&&Instant::now()<expires)
    }).await.map_err(|_|"installed toolchain verification failed")??;
    same()?;
    lease.verify_current(epoch).await?;
    require_registered(&data,&lease.0.target).await?;
    same()?;
    // Publish while holding state/selection ordering used by native activate.
    let mut state=host.0.state.lock().map_err(|_|"project owner unavailable")?;
    host.0.selections.publish_project_result(&lease,epoch,Instant::now(),())?;
    let known=state.known.get(&lease.registration()).ok_or("unknown registered project")?;
    if !Arc::ptr_eq(&known.active,&lease.0){return Err("project registration changed".into())}
    let status=TrustedToolchainStatus{label:candidate.label()};
    // New toolchain requires new task approval. Stop any owned active run.
    if let Some(run)=state.run.take(){run.handle.stop();}
    state.trusted_tasks.remove(&lease.registration());
    state.trusted_tools.insert(lease.registration(),candidate);
    Ok(status)
}
#[tauri::command]
pub(crate) async fn project_tools_scan(window:WebviewWindow,lease_id:String)->std::result::Result<ManifestSnapshot,String>{
    let(host,id)=window_owner(&window,false)?;
    let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    let data=app_data(&window)?;
    let slot=Arc::new(Exclusive::take(&host.0.collecting)?);
    if let Err(error)=require_registered(&data,&lease.0.target).await{host.revoke_registration(&lease);return Err(error.into())}
    lease.verify_current(epoch).await?;
    let held_slot=slot.clone();
    let observation=Uuid::new_v4().to_string();
    let target=lease.0.clone();
    let result=tauri::async_runtime::spawn_blocking(move||{
        let _slot=held_slot;
        let lease=ProjectLease(target);
        let identity=SnapshotIdentity{checkout_id:lease.registration().to_string(),worktree_id:lease.0.target.worktree.to_string(),
            generation:lease.id().to_string(),revision:observation};
        let root=lease.checkout(epoch,Instant::now())?;
        project_manifest_snapshot::collect(root,identity,||!lease.cancelled())
            .map_err(|_|"project manifest scan stale or unavailable")
    }).await.map_err(|_|"project manifest scan did not complete")??;
    let(current,window_id)=window_owner(&window,false)?;
    if !Arc::ptr_eq(&current.0,&host.0)||window_id!=id||builtin_epoch(&window)?!=epoch{return Err("project selection changed".into())}
    lease.verify_current(epoch).await?;
    if let Err(error)=require_registered(&data,&lease.0.target).await{host.revoke_registration(&lease);return Err(error.into())}
    let(current,window_id)=window_owner(&window,false)?;
    if !Arc::ptr_eq(&current.0,&host.0)||window_id!=id||builtin_epoch(&window)?!=epoch{return Err("project selection changed".into())}
    let mut state=host.0.state.lock().map_err(|_|"project owner unavailable")?;
    let result=host.0.selections.publish_project_result(&lease,epoch,Instant::now(),result).map_err(str::to_owned)?;
    state.artifacts.clear();
    state.observation=if result.complete{Some(Observation{identity:result.identity.clone(),
        manifests:result.files.iter().filter(|f|f.path.ends_with("package.json")&&f.text.is_some())
            .map(|f|(f.path.clone(),f.digest.clone())).collect()})}else{None};
    Ok(result)
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ProjectRunStarted{run_id:String}
/// Open installed artifact only from the exact current native project
/// observation and actual visible importer/source/lock digests. Local package
/// paths derive from native metadata; external cache requires exact native
/// file/folder picker and warning confirmation. No arbitrary renderer path.
#[tauri::command]
pub(crate) async fn project_tools_open_artifact(window:WebviewWindow,lease_id:String,request:ArtifactRequest)
    ->std::result::Result<ArtifactOpened,String>{
    let(host,id)=window_owner(&window,true)?;
    let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    exact_id(&request.revision)?;
    let revision=request.revision.clone();
    let data=app_data(&window)?;
    require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;
    let slot=Arc::new(Exclusive::take(&host.0.artifact_read)?);
    let same=||->Result<()>{
        let(current,owner)=window_owner(&window,false)?;
        if !Arc::ptr_eq(&current.0,&host.0)||owner!=id||builtin_epoch(&window)?!=epoch||
            !host.artifact_current(&lease,epoch,&revision){return Err("artifact project selection changed")}
        Ok(())
    };
    same()?;
    let target=lease.0.clone();let worker_host=host.clone();let worker_revision=revision.clone();let keep=slot.clone();
    let candidate=tauri::async_runtime::spawn_blocking(move||{
        let _slot=keep;let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
        Candidate::prepare(root,request,&mut ||worker_host.artifact_current(&lease,epoch,&worker_revision))
    }).await.map_err(|_|"artifact metadata verification unavailable")??;
    same()?;
    let external=if candidate.requires_consent(lease.checkout(epoch,Instant::now())?){
        let physical=Arc::new(Exclusive::take(&host.0.physical_picker)?);
        let (tx,rx)=tokio::sync::oneshot::channel();let keep=physical.clone();
        let dialog=window.dialog().file().set_title(format!("Select exact package artifact: {}",candidate.path().display())).set_can_create_directories(false);
        #[cfg(any(windows,target_os="macos"))] let dialog=dialog.set_parent(&window);
        if candidate.archive(){dialog.add_filter("ZIP package",&["zip"]).pick_file(move|path|{let _hold=keep;let _=tx.send(path);});}
        else{dialog.pick_folder(move|path|{let _hold=keep;let _=tx.send(path);});}
        let path=tokio::time::timeout(PICK_TTL,rx).await.map_err(|_|"artifact selection expired")?
            .map_err(|_|"artifact selection unavailable")?.ok_or("artifact selection cancelled")?.into_path().map_err(|_|"artifact selection invalid")?;
        if !candidate.matches_path(&path){return Err("Select the exact package artifact resolved from this checkout's metadata".into())}
        same()?;
        let (tx,rx)=tokio::sync::oneshot::channel();let keep=physical.clone();
        window.dialog().message(candidate.summary()).title("Read installed package source").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Read package source".into(),"Cancel".into())).parent(&window)
            .show(move|approved|{let _hold=keep;let _=tx.send(approved);});
        if !tokio::time::timeout(PICK_TTL,rx).await.map_err(|_|"artifact approval expired")?
            .map_err(|_|"artifact approval unavailable")?{return Err("external artifact approval cancelled".into())}
        same()?;Some(path)
    }else{None};
    let target=lease.0.clone();let worker_host=host.clone();let worker_revision=revision.clone();let keep=slot.clone();
    let grant=tauri::async_runtime::spawn_blocking(move||{
        let _slot=keep;let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
        candidate.grant(root,lease.registration(),lease.0.target.worktree,lease.id(),external,
            &mut ||worker_host.artifact_current(&lease,epoch,&worker_revision))
    }).await.map_err(|_|"installed artifact inspect failed")??;
    same()?;lease.verify_current(epoch).await?;require_registered(&data,&lease.0.target).await?;same()?;
    host.publish_artifact(&lease,epoch,grant).map_err(str::to_owned)
}
#[tauri::command]
pub(crate) async fn project_tools_read_artifact(window:WebviewWindow,lease_id:String,grant_id:String,path:String)
    ->std::result::Result<ArtifactText,String>{
    let(host,id)=window_owner(&window,false)?;let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    let grant=host.artifact(&lease,epoch,exact_id(&grant_id)?)?;
    let data=app_data(&window)?;require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;
    let slot=Arc::new(Exclusive::take(&host.0.artifact_read)?);
    let target=lease.0.clone();let worker_host=host.clone();let worker_grant=grant.clone();
    let result=tauri::async_runtime::spawn_blocking(move||{
        let _slot=slot;let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
        worker_grant.read(root,&path,&mut ||worker_host.artifact_current(&lease,epoch,&worker_grant.revision)&&
            worker_host.artifact(&lease,epoch,worker_grant.id).is_ok())
    }).await.map_err(|_|"package source read unavailable")??;
    let(current,owner)=window_owner(&window,false)?;
    if !Arc::ptr_eq(&current.0,&host.0)||owner!=id||builtin_epoch(&window)?!=epoch{return Err("artifact project selection changed".into())}
    lease.verify_current(epoch).await?;require_registered(&data,&lease.0.target).await?;
    let(current,owner)=window_owner(&window,false)?;
    if !Arc::ptr_eq(&current.0,&host.0)||owner!=id||builtin_epoch(&window)?!=epoch{return Err("artifact project selection changed".into())}
    if !host.artifact_current(&lease,epoch,&grant.revision)||host.artifact(&lease,epoch,grant.id).is_err(){return Err("package source grant changed".into())}
    Ok(result)
}
#[tauri::command]
pub(crate) fn project_tools_close_artifact(window:WebviewWindow,lease_id:String,grant_id:String)->std::result::Result<(),String>{
    let(host,id)=native_owner(&window,false,false)?;let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    let grant=host.artifact(&lease,epoch,exact_id(&grant_id)?)?;
    let mut state=host.0.state.lock().map_err(|_|"project owner unavailable")?;
    host.0.selections.publish_project_result(&lease,epoch,Instant::now(),())?;
    state.artifacts.remove(&grant.id);Ok(())
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ProjectRunCapability{
    platform_available:bool,available:bool,toolchain_label:Option<String>,manager:Option<&'static str>,
}
#[tauri::command]
pub(crate) fn project_tools_run_capability(window:WebviewWindow,lease_id:String)->std::result::Result<ProjectRunCapability,String>{
    let(host,id)=window_owner(&window,false)?;
    let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    let state=host.0.state.lock().map_err(|_|"project owner unavailable")?;
    let proof=state.trusted_tools.get(&lease.registration());
    Ok(ProjectRunCapability{platform_available:supervisor::available(),available:proof.is_some_and(|p|p.supports_run()),
        toolchain_label:proof.map(|p|p.label()),manager:proof.map(|p|p.manager_label())})
}
#[tauri::command]
pub(crate) fn project_tools_run_available(window:WebviewWindow,lease_id:String)->std::result::Result<bool,String>{
    Ok(project_tools_run_capability(window,lease_id)?.available)
}
/// Called only by explicit Run on exact visible source. No arbitrary process,
/// environment, CWD, executable, shell, or command line arguments are accepted.
#[tauri::command]
pub(crate) async fn project_tools_run(window:WebviewWindow,lease_id:String,revision:String,
    manifest_path:String,manifest_digest:String,script:String)->std::result::Result<ProjectRunStarted,String>{
    if !supervisor::available(){return Err("native project Run is not yet supported on this platform".into())}
    let(host,id)=window_owner(&window,true)?;
    let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    exact_id(&revision)?;
    if manifest_path.len()>1024||manifest_digest.len()!=64||script.len()>256{return Err("invalid task selector".into())}
    let data=app_data(&window)?;
    require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;
    let installation=host.trusted_installation(id,lease.id(),epoch)?;
    let (selection,handle)=host.reserve_run(&lease,epoch,&revision,&manifest_path,&manifest_digest,script)?;
    let mut guard=RunGuard{handle:handle.clone(),published:false};
    let identity=selection.identity.clone();
    let same=||->Result<()>{
        let(current,owner)=window_owner(&window,false)?;
        if !Arc::ptr_eq(&current.0,&host.0)||owner!=id||builtin_epoch(&window)?!=epoch||
            !host.run_live(&lease,&handle,epoch,Some(&identity)){return Err("project Run operation changed")}
        Ok(())
    };
    same()?;
    let child_host=host.clone();let target=lease.0.clone();let child_handle=handle.clone();let source=identity.clone();
    let (plans,preview,key)=tauri::async_runtime::spawn_blocking(move||{
        let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
        let mut plans=Plans::default();
        let preview=plans.prepare(root,&source,epoch,NativeClick{selection},installation,
            ||child_host.run_live(&lease,&child_handle,epoch,Some(&source))).map_err(|_|"project task or trusted toolchain changed")?;
        let key=plans.trust_key(preview.id).map_err(|_|"project task plan unavailable")?;
        Ok::<_,&'static str>((plans,preview,key))
    }).await.map_err(|_|"project task preparation unavailable")??;
    same()?;
    if !host.task_is_trusted(&lease,&key)?{
        let physical=Arc::new(Exclusive::take(&host.0.physical_picker)?);
        let (tx,rx)=tokio::sync::oneshot::channel();
        let keep=physical.clone();
        window.dialog().message(format!("Run {} using {} {}?\n\nProject directory: {}\n\nThis exact task may execute programs, read/write files and access the network with your user permissions. Future clicks on this unchanged task reuse this approval during this session.",
            preview.script,preview.manager,preview.version,if preview.project.is_empty(){"(checkout root)"}else{&preview.project}))
            .title("Trust this project task").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Run task".into(),"Cancel".into())).parent(&window)
            .show(move|approved|{let _hold=keep;let _=tx.send(approved);});
        let approved=tokio::time::timeout(Duration::from_secs(60),rx).await.map_err(|_|"task approval expired")?
            .map_err(|_|"task approval unavailable")?;
        if !approved{return Err("project task cancelled".into())}
        same()?;
    }
    lease.verify_current(epoch).await?;require_registered(&data,&lease.0.target).await?;
    same()?;
    // Keep the exact owner alive in the monitor. If the window is destroyed,
    // lease retired, registration removed or built-in disabled, stop the
    // owned handle, not any process selected by the renderer.
    let monitor=handle.clone();let watch_host=host.clone();let watch_target=lease.0.clone();let watch_window=window.clone();
    tauri::async_runtime::spawn(async move{
        let lease=ProjectLease(watch_target);
        while !monitor.terminal(){
            if !watch_host.run_live(&lease,&monitor,epoch,None)||lease.checkout(epoch,Instant::now()).is_err()||
                native_owner(&watch_window,false,false).map_or(true,|(h,w)|!Arc::ptr_eq(&h.0,&watch_host.0)||w!=id)||
                builtin_epoch(&watch_window).map_or(true,|e|e!=epoch){monitor.stop();break;}
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    });
    let child_host=host.clone();let target=lease.0.clone();let child_handle=handle.clone();let source=identity.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let lease=ProjectLease(target);
        let result=(||{
            let root=lease.checkout(epoch,Instant::now())?;
            let mut plans=plans;
            let ready=plans.consume(root,&source,epoch,preview.id,NativeRunGrant{id:preview.id},
                ||child_host.run_live(&lease,&child_handle,epoch,Some(&source))).map_err(|_|"project task plan changed")?;
            child_host.remember_task(&lease,&child_handle,epoch,key)?;
            supervisor::run(ready,child_handle.clone(),||child_host.run_live(&lease,&child_handle,epoch,None));
            Ok::<_,&'static str>(())
        })();
        if result.is_err(){child_handle.finish(if child_handle.cancelled(){RunPhase::Stopped}else{RunPhase::Unavailable},None);}
    });
    guard.published=true;
    Ok(ProjectRunStarted{run_id:handle.id.to_string()})
}
#[tauri::command]
pub(crate) fn project_tools_run_status(window:WebviewWindow,lease_id:String,run_id:String)->std::result::Result<RunStatus,String>{
    let(host,id)=window_owner(&window,false)?;let epoch=builtin_epoch(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;
    host.task_handle(lease.id(),exact_id(&run_id)?)?.status().map_err(str::to_owned)
}
#[tauri::command]
pub(crate) fn project_tools_stop(window:WebviewWindow,lease_id:String,run_id:String)->std::result::Result<(),String>{
    let(host,_)=native_owner(&window,false,false)?;
    host.task_handle(exact_id(&lease_id)?,exact_id(&run_id)?)?.stop();Ok(())
}
#[tauri::command]
pub(crate) fn project_tools_cancel(window:WebviewWindow,request_id:String)->std::result::Result<(),String>{
    let(host,id)=native_owner(&window,false,false)?;host.cancel(id,exact_id(&request_id)?,false).map_err(str::to_owned)
}
#[tauri::command]
pub(crate) fn project_tools_retire(window:WebviewWindow,lease_id:String)->std::result::Result<(),String>{
    let(host,id)=native_owner(&window,false,false)?;host.cancel(id,exact_id(&lease_id)?,true).map_err(str::to_owned)
}
#[tauri::command]
pub(crate) fn project_tools_forget_checkout(window:WebviewWindow,repo_path:String)->std::result::Result<(),String>{
    // Revocation only: detached packaged Core windows may remove an added
    // repository, but can never activate or collect through this route.
    if !app_origin(&window){return Err("project revocation origin unavailable".into())}
    let host=window.app_handle().try_state::<ProjectToolsHost>().ok_or("project owner unavailable")?.inner().clone();
    let id=host.window()?;
    if repo_path.len()>4096{return Err("invalid project revocation constraint".into())}
    host.forget_checkout(id,&repo_path).map_err(str::to_owned)?;
    if let Some(poly)=window.app_handle().try_state::<PolyglotToolsHost>(){if let Ok(id)=poly.host.window(){poly.host.forget_checkout(id,&repo_path).map_err(str::to_owned)?;}}
    Ok(())
}
pub(crate) fn invalidate_app(app:&tauri::AppHandle){
    if let Some(host)=app.try_state::<ProjectToolsHost>(){host.invalidate()}
    if let Some(poly)=app.try_state::<PolyglotToolsHost>(){poly.invalidate()}
    terminal::reconcile(app);
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn renderer_constraint_is_not_registration(){
        let host=ProjectToolsHost::default();let window=Uuid::new_v4();host.0.selections.attach_window(window).unwrap();
        let request=host.begin(window,"/fixture/repo".into(),3).unwrap();
        let p=host.claim(window,request.nonce,3).unwrap();
        assert!(host.known(Uuid::new_v4(),&p).is_err());
        assert!(host.claim(window,request.nonce,3).is_err());
        host.cancel(window,request.nonce,false).unwrap();
        assert!(!host.pending_current(&p));
    }
    #[test]
    fn native_worktree_porcelain_requires_complete_records_and_rejects_prunable(){
        let root=if cfg!(windows){"C:/fixture"}else{"/fixture"};
        let oid="a".repeat(40);
        let rows=format!("worktree {root}/main\0HEAD {oid}\0branch refs/heads/main\0\0worktree {root}/dead\0HEAD {oid}\0prunable gone\0\0");
        assert_eq!(worktree_paths(rows.as_bytes()).unwrap(),vec![format!("{root}/main")]);
        assert!(worktree_paths(b"worktree relative\0HEAD invalid\0\0").is_err());
        assert!(worktree_paths(b"worktree /unclosed\0").is_err());
    }
    #[test]
    fn stale_cancel_cannot_retire_successor(){
        let host=ProjectToolsHost::default();let window=Uuid::new_v4();host.0.selections.attach_window(window).unwrap();
        let old=host.begin(window,"/fixture/one".into(),3).unwrap();
        let new=host.begin(window,"/fixture/two".into(),3).unwrap();
        host.cancel(window,old.nonce,false).unwrap();
        assert!(host.0.selections.still_pending(new));
        host.invalidate();assert!(!host.0.selections.still_pending(new));
    }
}
