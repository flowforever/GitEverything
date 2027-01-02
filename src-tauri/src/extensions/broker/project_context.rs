//! Read-only Core project selection lease, separate from Harness/Agent authority.
//!
//! Native issuer is separate; only the native user-selected exact registered
//! checkout (or a live opaque registration for it) can construct the proof.
//! Renderer selection and recentRepos alone never mint authority.
pub(crate) mod native_issuer;
use super::{git_identity::{canonical_directory, ExactDirectory}, git_read::verify_object};
use crate::git::runner::{run_git_broker_read, BrokerGitRead};
use std::{path::{Path, PathBuf}, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
use uuid::Uuid;

type Result<T> = std::result::Result<T, &'static str>;
const SELECTION_TTL:Duration=Duration::from_secs(30);
const LEASE_TTL:Duration=Duration::from_secs(300);
const GIT_BUDGET:Duration=Duration::from_secs(8);
const COMMAND_BUDGET:Duration=Duration::from_secs(2);
const MAX_COMMIT:usize=64*1024;
const NODE_PROVIDER:&str="ge.project.node";
// Internal parent selection identity, never a registry ID or caller input.
const POLYGLOT_OWNER:&str="host.project.polyglot";

#[derive(Clone, PartialEq, Eq)]
enum LocalAccount {
    #[cfg(unix)] Unix{uid:u32,gid:u32},
    #[cfg(windows)] Windows{user:String,logon:String,session:u32},
}
impl LocalAccount {
    fn current()->Result<Self>{
        #[cfg(unix)] {
            // SAFETY: query process credentials, no lookup or guest data.
            let (uid,gid,euid,egid)=unsafe{(libc::getuid(),libc::getgid(),libc::geteuid(),libc::getegid())};
            if uid==0||uid!=euid||gid!=egid{return Err("native project account unavailable")}
            Ok(Self::Unix{uid,gid})
        }
        #[cfg(windows)] {
            let (user,logon,session)=super::windows_companion_identity::current_host_principal()?;
            Ok(Self::Windows{user,logon,session})
        }
    }
}

/// The native Core registration/selection controller constructs this
/// proof from its own exact selected directory/account/window. Never deserialize
/// a renderer path, a recentRepos row or a companion observation as this type.
/// Existing added repositories require an explicit native selection migration;
/// linked worktree proof is a separate bounded Git registration check.
struct RegisteredSelection {
    id:Uuid,
    worktree:Uuid,
    // Phase 1 admits only the exact registered checkout root. A future
    // linked-checkout selection must prove its relation to the anchor.
    checkout:ExactDirectory,
    window:Uuid,
    builtin_id:&'static str,
    builtin_epoch:u64,

}
struct VerifiedCheckout {
    registration:Uuid,
    worktree:Uuid,
    account:LocalAccount,
    checkout:ExactDirectory,
    common:ExactDirectory,
    gitdir:ExactDirectory,
    head:String,
    oid_len:usize,
}
async fn git_read(dir:&ExactDirectory,op:BrokerGitRead<'_>,limit:usize)->Result<Vec<u8>>{
    dir.verify().map_err(|_|"project checkout changed")?;
    let data=run_git_broker_read(dir.path(),op,limit,COMMAND_BUDGET).await
        .map_err(|_|"native project Git proof unavailable")?;
    dir.verify().map_err(|_|"project checkout changed")?;
    Ok(data)
}
fn path_reply(data:Vec<u8>)->Result<PathBuf>{
    let path=std::str::from_utf8(&data).map_err(|_|"invalid native project path")?.trim_end_matches(['\r','\n']);
    if path.is_empty()||path.chars().any(char::is_control){return Err("invalid native project path")}
    canonical_directory(Path::new(path)).map_err(|_|"project path changed")
}
fn head_reply(data:Vec<u8>,len:usize)->Result<String>{
    let value=std::str::from_utf8(&data).map_err(|_|"invalid project HEAD")?.trim_end_matches(['\r','\n']);
    if !matches!(len,40|64)||value.len()!=len||!value.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))||value.bytes().all(|b|b==b'0'){
        return Err("invalid project HEAD")
    }
    Ok(value.into())
}
async fn read_oid_len(dir:&ExactDirectory)->Result<usize>{
    match git_read(dir,BrokerGitRead::ObjectFormat,64).await?.as_slice(){
        b"sha1\n"|b"sha1\r\n"=>Ok(40),b"sha256\n"|b"sha256\r\n"=>Ok(64),
        _=>Err("unsupported project Git object format")
    }
}
impl VerifiedCheckout {
    // This preparation is separate from the manifest collector. No Git
    // command runs from the collector's static file reads.
    async fn from_registered(selection:RegisteredSelection)->Result<Self>{
        tokio::time::timeout(GIT_BUDGET,async move{
            let account=LocalAccount::current()?;
            let checkout=selection.checkout;
            if path_reply(git_read(&checkout,BrokerGitRead::TopLevel,4096).await?)?!=checkout.path(){
                return Err("project must be exact checkout root")
            }
            let common=ExactDirectory::capture(&path_reply(git_read(&checkout,BrokerGitRead::CommonDir,4096).await?)?)
                .map_err(|_|"project common directory invalid")?;
            let gitdir=ExactDirectory::capture(&path_reply(git_read(&checkout,BrokerGitRead::GitDir,4096).await?)?)
                .map_err(|_|"project Git directory invalid")?;
            let oid_len=read_oid_len(&checkout).await?;
            let head=head_reply(git_read(&checkout,BrokerGitRead::HeadCommit,128).await?,oid_len)?;
            let target=Self{registration:selection.id,worktree:selection.worktree,account,checkout,common,gitdir,head,oid_len};
            target.verify_git_mapping().await?;
            Ok(target)
        }).await.map_err(|_|"project selection proof timed out")?
    }
    fn verify_local(&self)->Result<()>{
        if LocalAccount::current()?!=self.account{return Err("native project account changed")}
        for dir in [&self.checkout,&self.common,&self.gitdir]{
            dir.verify().map_err(|_|"project directory replaced")?;
        }
        Ok(())
    }
    async fn verify_git_mapping(&self)->Result<()>{
        self.verify_local()?;
        if path_reply(git_read(&self.checkout,BrokerGitRead::TopLevel,4096).await?)?!=self.checkout.path()||
            path_reply(git_read(&self.checkout,BrokerGitRead::CommonDir,4096).await?)?!=self.common.path()||
            path_reply(git_read(&self.checkout,BrokerGitRead::GitDir,4096).await?)?!=self.gitdir.path()||
            read_oid_len(&self.checkout).await?!=self.oid_len||
            head_reply(git_read(&self.checkout,BrokerGitRead::HeadCommit,128).await?,self.oid_len)?!=self.head{
            return Err("project checkout mapping changed")
        }
        let bytes=git_read(&self.checkout,BrokerGitRead::Object(&self.head),MAX_COMMIT+130).await?;
        verify_object(bytes,&self.head,"commit",MAX_COMMIT).map_err(|_|"project commit proof invalid")?;
        if head_reply(git_read(&self.checkout,BrokerGitRead::HeadCommit,128).await?,self.oid_len)?!=self.head||
            path_reply(git_read(&self.checkout,BrokerGitRead::TopLevel,4096).await?)?!=self.checkout.path()||
            path_reply(git_read(&self.checkout,BrokerGitRead::CommonDir,4096).await?)?!=self.common.path()||
            path_reply(git_read(&self.checkout,BrokerGitRead::GitDir,4096).await?)?!=self.gitdir.path(){
            return Err("project HEAD or checkout mapping changed")
        }
        self.verify_local()
    }
}

#[derive(Clone,Copy,PartialEq,Eq)]
struct Request {
    window:Uuid,
    generation:u64,
    nonce:Uuid,
    expires:Instant,
    builtin_id:&'static str,
    builtin_epoch:u64,
}
struct Active<T> {
    request:Request,
    target:T,
    lease_id:Uuid,
    expires:Instant,
    retired:AtomicBool,
}
struct State<T> {
    window:Option<Uuid>,
    generation:u64,
    pending:Option<Request>,
    active:Option<Arc<Active<T>>>,
}
/// Actual owner liveness logic; no authority to select a path, no invoke or
/// provider dispatch. A single exact native window selection per state.
struct Selections<T>{state:Mutex<State<T>>}
impl<T> Default for Selections<T>{
    fn default()->Self{Self{state:Mutex::new(State{window:None,generation:0,pending:None,active:None})}}
}
impl<T> Selections<T>{
    fn retire_locked(state:&mut State<T>){
        if let Some(active)=state.active.take(){active.retired.store(true,Ordering::Release)}
        state.pending=None;
    }
    fn attach_window(&self,window:Uuid)->Result<()>{
        if window.is_nil(){return Err("invalid native window")}
        let mut state=self.state.lock().map_err(|_|"project selection unavailable")?;
        if state.window.is_some(){return Err("project window already attached")}
        state.window=Some(window);Ok(())
    }
    fn begin(&self,window:Uuid,builtin_id:&'static str,builtin_epoch:u64,now:Instant)->Result<Request>{
        let mut state=self.state.lock().map_err(|_|"project selection unavailable")?;
        if state.window!=Some(window)||window.is_nil(){return Err("project selection owner changed")}
        Self::retire_locked(&mut state);
        state.generation=state.generation.checked_add(1).ok_or("project selection generation exhausted")?;
        let request=Request{window,generation:state.generation,nonce:Uuid::new_v4(),
            expires:now.checked_add(SELECTION_TTL).ok_or("project selection clock invalid")?,builtin_id,builtin_epoch};
        state.pending=Some(request);Ok(request)
    }
    fn publish(&self,request:Request,target:T,now:Instant)->Result<Arc<Active<T>>>{
        let mut state=self.state.lock().map_err(|_|"project selection unavailable")?;
        if state.window!=Some(request.window)||state.pending!=Some(request)||now>=request.expires{
            return Err("project selection superseded or expired")
        }
        state.pending=None;
        let active=Arc::new(Active{request,target,lease_id:Uuid::new_v4(),
            expires:now.checked_add(LEASE_TTL).ok_or("project selection clock invalid")?,retired:AtomicBool::new(false)});
        state.active=Some(Arc::clone(&active));Ok(active)
    }
    fn still_pending(&self,request:Request)->bool{
        self.state.lock().ok().is_some_and(|s|s.window==Some(request.window)&&s.pending==Some(request)&&Instant::now()<request.expires)
    }
    fn retire_selection(&self,window:Uuid,generation:u64)->Result<()>{
        let mut state=self.state.lock().map_err(|_|"project selection unavailable")?;
        if state.window!=Some(window)||state.generation!=generation{return Err("project selection owner changed")}
        Self::retire_locked(&mut state);Ok(())
    }
    fn destroy_window(&self,window:Uuid)->Result<()>{
        let mut state=self.state.lock().map_err(|_|"project selection unavailable")?;
        if state.window!=Some(window){return Err("project selection owner changed")}
        Self::retire_locked(&mut state);state.window=None;Ok(())
    }
    // Publication of a bounded value only. Never hold the mutex over the
    // collector, Git, dialogue, untrusted callback or network operation.
    fn publish_result<R>(&self,active:&Arc<Active<T>>,builtin_epoch:u64,now:Instant,value:R)->Result<R>{
        let state=self.state.lock().map_err(|_|"project selection unavailable")?;
        if !state.active.as_ref().is_some_and(|current|Arc::ptr_eq(active,current))||
            state.window!=Some(active.request.window)||!active.live(builtin_epoch,now){
            return Err("project result is stale")
        }
        Ok(value)
    }
}
impl<T> Active<T>{
    fn live(&self,builtin_epoch:u64,now:Instant)->bool{
        !self.retired.load(Ordering::Acquire)&&self.request.builtin_epoch==builtin_epoch&&now<self.expires
    }
}
type ProjectSelections=Selections<VerifiedCheckout>;
struct ProjectLease(Arc<Active<VerifiedCheckout>>);
impl ProjectLease{
    fn check(&self,builtin_epoch:u64,now:Instant)->Result<()>{
        if !self.0.live(builtin_epoch,now){return Err("project lease unavailable")}
        self.0.target.verify_local()
    }
    // A future host activation wrapper must obtain current native selection
    // and current built-in epoch itself on each boundary, not from IPC.
    fn checkout(&self,builtin_epoch:u64,now:Instant)->Result<&ExactDirectory>{
        self.check(builtin_epoch,now)?;
        Ok(&self.0.target.checkout)
    }
    async fn verify_current(&self,builtin_epoch:u64)->Result<()>{
        self.check(builtin_epoch,Instant::now())?;
        let proof=self.0.target.verify_git_mapping();
        tokio::time::timeout(GIT_BUDGET,proof).await.map_err(|_|"project proof timed out")??;
        self.check(builtin_epoch,Instant::now())
    }
    fn cancelled(&self)->bool{self.0.retired.load(Ordering::Acquire)||Instant::now()>=self.0.expires}
    fn id(&self)->Uuid{self.0.lease_id}
    fn head(&self)->&str{&self.0.target.head}
    fn registration(&self)->Uuid{self.0.target.registration}
}
impl Selections<VerifiedCheckout>{
    async fn prepare_registered(&self,request:Request,selection:RegisteredSelection)->Result<ProjectLease>{
        if selection.id.is_nil()||selection.worktree.is_nil()||!matches!(selection.builtin_id,NODE_PROVIDER|POLYGLOT_OWNER){return Err("invalid native project registration")}
        if selection.window!=request.window||selection.builtin_id!=request.builtin_id||selection.builtin_epoch!=request.builtin_epoch||!self.still_pending(request){return Err("project selection changed")}
        let proof=VerifiedCheckout::from_registered(selection);
        tokio::pin!(proof);
        let target=loop{
            tokio::select!{
                result=&mut proof=>break result?,
                _=tokio::time::sleep(Duration::from_millis(20))=>{
                    if !self.still_pending(request){return Err("project selection cancelled")}
                }
            }
        };
        let active=self.publish(request,target,Instant::now())?;
        Ok(ProjectLease(active))
    }
    fn publish_project_result<R>(&self,lease:&ProjectLease,current_builtin_epoch:u64,now:Instant,value:R)->Result<R>{
        lease.check(current_builtin_epoch,now)?;
        self.publish_result(&lease.0,current_builtin_epoch,now,value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn superseded_selection_and_late_result_cannot_publish(){
        let state=Selections::<u64>::default();let window=Uuid::new_v4();let now=Instant::now();
        state.attach_window(window).unwrap();
        let first=state.begin(window,"ge.project.node",7,now).unwrap();
        let active=state.publish(first,10,now).unwrap();
        let second=state.begin(window,"ge.project.node",7,now).unwrap();
        assert!(!active.live(7,now));assert!(state.publish_result(&active,7,now,()).is_err());
        assert!(state.publish(first,1,now).is_err());
        let fresh=state.publish(second,11,now).unwrap();
        assert!(state.retire_selection(window,first.generation).is_err());
        assert_eq!(fresh.target,11);assert!(state.publish_result(&fresh,7,now,()).is_ok());
        assert!(state.publish_result(&fresh,8,now,()).is_err());
    }
    #[test]
    fn pending_expiry_and_destroyed_window_cannot_resurrect(){
        let state=Selections::<()>::default();let window=Uuid::new_v4();let now=Instant::now();
        state.attach_window(window).unwrap();
        let first=state.begin(window,"ge.project.node",1,now).unwrap();
        assert!(state.publish(first,(),now+SELECTION_TTL).is_err());
        let next=state.begin(window,"ge.project.node",1,now).unwrap();
        let active=state.publish(next,(),now).unwrap();
        state.destroy_window(window).unwrap();assert!(!active.live(1,now));
        let other=Uuid::new_v4();state.attach_window(other).unwrap();
        assert!(state.retire_selection(window,next.generation).is_err());
        assert!(state.publish(next,(),now).is_err());
        let new=state.begin(other,"ge.project.node",1,now).unwrap();
        let active=state.publish(new,(),now).unwrap();
        assert!(!active.live(1,now+LEASE_TTL));assert!(active.live(1,now));
    }
    #[test]
    fn held_project_directory_replacement_is_detected(){
        let temp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(temp.path()).unwrap();
        let project=root.join("project");std::fs::create_dir(&project).unwrap();
        let exact=ExactDirectory::capture(&project).unwrap();assert!(exact.verify().is_ok());
        // Windows pins the held directory without share-delete, so it may
        // reject replacement entirely. Both outcomes preserve the identity.
        if std::fs::rename(&project,root.join("old")).is_ok(){
            std::fs::create_dir(&project).unwrap();assert!(exact.verify().is_err());
        }else{assert!(exact.verify().is_ok());}
    }
    #[test]
    fn project_head_does_not_accept_zero_short_or_foreign_refs(){
        assert!(head_reply(b"HEAD\n".to_vec(),40).is_err());
        assert!(head_reply(vec![b'0';40],40).is_err());
        assert!(head_reply(vec![b'a';64],40).is_err());
        assert_eq!(head_reply(vec![b'a';40],40).unwrap(),"a".repeat(40));
    }
}
