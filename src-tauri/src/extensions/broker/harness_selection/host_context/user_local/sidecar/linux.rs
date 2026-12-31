//! Fixed first-party native Sidecar, distinct from WASM and local Agent CLIs.
//! Linux x86_64 only, immutable packaged pin; no arbitrary executable,
//! child inputs, shell, callback, network or generic platform grant.
use super::super::*;
use super::SidecarResult;
use serde::Deserialize;
use std::{os::{fd::AsRawFd,unix::{fs::MetadataExt,process::CommandExt}},process::Stdio};
use tauri::Manager;
use tokio::{io::{AsyncReadExt,AsyncWrite},process::Command};
const WALL:Duration=Duration::from_secs(10);
const MAX_IMAGE_SIZE:u64=16*1024*1024;
const MANIFEST_BYTES:usize=2048;
static CLEANUP_UNCERTAIN:AtomicBool=AtomicBool::new(false);
const READY:[u8;8]=*b"GEWTSBX1";
const DIRECTORY:&str="sidecar-resources-v1/linux-x86_64";
const FILE:&str="ge-worktree-status-sidecar";
const MANIFEST:&str="sidecar-manifest.json";
const ID:&str="giteverything.worktree-status-sidecar";
const VERSION:&str="0.1.0";
const PROTOCOL:&str="worktree-status-v1-confined";
fn unavailable()->String{"fixed native Sidecar unavailable or changed".into()}
fn pinned_digest(s:&str)->bool{s.len()==64&&s.bytes().any(|b|b!=b'0')&&s.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))}
fn compile_pin()->Option<&'static str>{option_env!("GE_USER_SIDECAR_MANIFEST_SHA256_LINUX_X64").filter(|s|pinned_digest(s))}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest{schema:u32,id:String,version:String,target:String,protocol:String,file:String,sha256:String,bytes:u64}
impl Manifest{
    fn validate(&self)->Result<()>{
        if self.schema!=1||self.id!=ID||self.version!=VERSION||self.target!="linux-x86_64"||
            self.protocol!=PROTOCOL||self.file!=FILE||!pinned_digest(&self.sha256)||self.bytes==0||self.bytes>MAX_IMAGE_SIZE{
            return Err(unavailable())
        }Ok(())
    }
}
struct Bundle{manifest:HeldProgram,binary:HeldProgram,sha:String}
impl Bundle{
    fn capture(dir:&Path,deadline:Instant)->Result<Self>{
        let pin=compile_pin().ok_or_else(unavailable)?;
        let mut manifest=HeldProgram::capture(&dir.join(DIRECTORY).join(MANIFEST),false,deadline)?;
        if manifest.digest_hex()!=pin{return Err(unavailable())}
        let len=manifest.file.metadata().map_err(|_|unavailable())?.len();
        if len==0||len>MANIFEST_BYTES as u64{return Err(unavailable())}
        manifest.file.seek(SeekFrom::Start(0)).map_err(|_|unavailable())?;
        let mut bytes=vec![0;len as usize];manifest.file.read_exact(&mut bytes).map_err(|_|unavailable())?;
        if ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref()!=manifest.digest{return Err(unavailable())}
        let parsed:Manifest=serde_json::from_slice(&bytes).map_err(|_|unavailable())?;parsed.validate()?;
        let binary=HeldProgram::capture(&dir.join(DIRECTORY).join(FILE),true,deadline)?;
        if binary.digest_hex()!=parsed.sha256||binary.file.metadata().map_err(|_|unavailable())?.len()!=parsed.bytes{return Err(unavailable())}
        manifest.verify(deadline)?;
        Ok(Self{manifest,binary,sha:parsed.sha256})
    }
    fn verify(&mut self,deadline:Instant)->Result<()>{
        self.manifest.verify(deadline)?;self.binary.verify(deadline)
    }
}
/// Native owner-backed affine typed-read consent, never a protected permit,
/// arbitrary execution grant or WASM authority. No public constructor.
pub(in crate::extensions::broker::harness_selection::host_context) struct SidecarConsent{
    host:HostContexts,window:WindowGeneration,observation:Arc<PreparedObservation>,deadline:Instant,
}
impl SidecarConsent{
    pub(in crate::extensions::broker::harness_selection::host_context) fn owns(&self,target:&PreparedObservation)->bool{
        std::ptr::eq(self.observation.as_ref(),target)
    }
    fn with_current<T>(&self,window:&WebviewWindow,action:impl FnOnce()->T)->Result<T>{
        let(actual,generation)=live_target::owner_local(window,false)?;
        if actual.owner!=self.host.owner||generation!=self.window{return Err(unavailable())}
        let state=self.host.state.lock().map_err(|_|unavailable())?;
        if Instant::now()>=self.deadline||state.window!=Some(self.window)||
            !self.observation.is_current(&state.live,self.window,Instant::now()){return Err(unavailable())}
        Ok(action())
    }
    pub(in crate::extensions::broker::harness_selection::host_context) async fn verify(&self,window:&WebviewWindow)->Result<()>{
        if Instant::now()>=self.deadline||!scope_current(&self.host,self.window,&self.observation,window,false)||
            !self.host.verify_pi_context(self.window,&self.observation).await?{return Err(unavailable())}
        self.with_current(window,||())
    }
}
fn request(head:&str,generation:u64,counts:[u32;4],call:Uuid)->Result<[u8;81]>{
    if call.is_nil()||generation==0||!matches!(head.len(),40|64)||!head.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))||
        counts.into_iter().try_fold(0u32,u32::checked_add).is_none_or(|n|n>4096){return Err(unavailable())}
    let mut raw=[0;81];raw[..8].copy_from_slice(b"GEWTST1Q");raw[8..24].copy_from_slice(call.as_bytes());
    raw[24]=(head.len()/2) as u8;
    let nibble=|b:u8|if b.is_ascii_digit(){b-b'0'}else{b-b'a'+10};
    for (i,pair) in head.as_bytes().as_chunks::<2>().0.iter().enumerate(){raw[25+i]=nibble(pair[0])*16+nibble(pair[1]);}
    if raw[25..57].iter().all(|b|*b==0){return Err(unavailable())}
    raw[57..65].copy_from_slice(&generation.to_be_bytes());
    for(i,n)in counts.into_iter().enumerate(){raw[65+4*i..69+4*i].copy_from_slice(&n.to_be_bytes());}
    Ok(raw)
}
fn response(expected:&[u8;81],actual:&[u8;82],counts:[u32;4])->Result<&'static str>{
    let (code,status)=if counts[3]!=0{(2,"conflicted")}else if counts.iter().any(|n|*n!=0){(1,"dirty")}else{(0,"clean")};
    if &actual[..8]!=b"GEWTST1R"||actual[8..81]!=expected[8..]||actual[81]!=code{return Err(unavailable())}
    Ok(status)
}
fn status_value<'a>(status:&'a str,key:&str)->Option<&'a str>{
    let mut rows=status.lines().filter_map(|line|line.strip_prefix(key).map(str::trim));
    let one=rows.next();if rows.next().is_some(){None}else{one}
}
fn filter_count(status:&str)->Option<u32>{status_value(status,"Seccomp_filters:")?.parse().ok()}
fn proc_guard(status:&str,expected_filters:u32)->bool{
    expected_filters>0&&status_value(status,"NoNewPrivs:")==Some("1")&&status_value(status,"Seccomp:")==Some("2")&&
        filter_count(status)==Some(expected_filters)&&status_value(status,"Threads:")==Some("1")
}
fn bounded_status(path:&Path)->Result<String>{
    let mut status=String::new();
    File::open(path).map_err(|_|unavailable())?.take(65537).read_to_string(&mut status).map_err(|_|unavailable())?;
    if status.len()>65536{return Err(unavailable())}Ok(status)
}
fn exact_proc(pid:u32,binary:&HeldProgram,expected_filters:u32)->Result<()>{
    // This PID is from our live unreaped owned Child ONLY (no renderer PID).
    let p=PathBuf::from(format!("/proc/{pid}"));
    let actual=std::fs::metadata(p.join("exe")).map_err(|_|unavailable())?;
    let expected=binary.file.metadata().map_err(|_|unavailable())?;
    if actual.dev()!=expected.dev()||actual.ino()!=expected.ino(){return Err(unavailable())}
    if !proc_guard(&bounded_status(&p.join("status"))?,expected_filters){return Err(unavailable())}
    Ok(())
}
fn limits()->std::io::Result<()>{
    for (resource,value) in [(libc::RLIMIT_CPU,2),(libc::RLIMIT_AS,256*1024*1024),(libc::RLIMIT_CORE,0),(libc::RLIMIT_FSIZE,0),(libc::RLIMIT_NOFILE,32)]{
        let r=libc::rlimit{rlim_cur:value,rlim_max:value};
        if unsafe{libc::setrlimit(resource,&r)}!=0{return Err(std::io::Error::last_os_error())}
    }
    if unsafe{libc::prctl(libc::PR_SET_NO_NEW_PRIVS,1,0,0,0)}!=0{return Err(std::io::Error::last_os_error())}
    Ok(())
}
/// No bundle or digest I/O may follow the final actual Git check before
/// the separately locked logical write/result acceptance.
async fn final_preflight<T>(bundle_check:impl FnOnce()->Result<()>,git_check:impl std::future::Future<Output=Result<T>>)->Result<T>{
    bundle_check()?;
    git_check.await
}
async fn execute(bundle:&mut Bundle,permit:&SidecarConsent,window:&WebviewWindow,input:[u8;81],counts:[u32;4])->Result<&'static str>{
    final_preflight(||bundle.verify(permit.deadline),permit.verify(window)).await?;
    let dir=tempfile::Builder::new().prefix("ge-fixed-sidecar-").tempdir().map_err(|_|unavailable())?;
    verify_private_local_directory(dir.path())?;
    // Execute the held exact ELF descriptor, not a reopenable selected path.
    // The descriptor remains live until this directly owned child is reaped.
    let executable=format!("/proc/self/fd/{}",bundle.binary.file.as_raw_fd());
    let mut command=Command::new(executable);
    command.arg("--worktree-status-confined-v1").env_clear().current_dir(dir.path())
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    // SAFETY: fixed async-signal-safe syscalls in the child; no allocation,
    // external callbacks, locks or arbitrary configuration before exec.
    unsafe{command.as_std_mut().process_group(0).pre_exec(limits);}
    // No await between the actual spawning thread's kernel filter count
    // and spawn. The exact trusted child must install one additional filter.
    let expected_filters=filter_count(&bounded_status(Path::new("/proc/thread-self/status"))?)
        .and_then(|n|n.checked_add(1)).ok_or_else(unavailable)?;
    let mut child=command.spawn().map_err(|_|unavailable())?;
    let outcome=tokio::time::timeout_at(tokio::time::Instant::from_std(permit.deadline),async{
        let pid=child.id().ok_or_else(unavailable)?;
        let mut output=child.stdout.take().ok_or_else(unavailable)?;
        let mut stdin=child.stdin.take().ok_or_else(unavailable)?;
        let mut ready=[0;8];output.read_exact(&mut ready).await.map_err(|_|unavailable())?;
        if ready!=READY{return Err(unavailable())}
        exact_proc(pid,&bundle.binary,expected_filters)?;
        final_preflight(||bundle.verify(permit.deadline),permit.verify(window)).await?;
        // Only fixed bytes after native successful kernel receipt.
        let mut sent=0;
        while sent<input.len(){
            let written=std::future::poll_fn(|cx|match permit.with_current(window,||
                std::pin::Pin::new(&mut stdin).poll_write(cx,&input[sent..])){
                Ok(std::task::Poll::Pending)=>std::task::Poll::Pending,
                Ok(std::task::Poll::Ready(Ok(n)))=>std::task::Poll::Ready(Ok(n)),
                _=>std::task::Poll::Ready(Err(unavailable())),
            }).await?;
            if written==0||written>input.len()-sent{return Err(unavailable())}
            sent+=written;
        }
        drop(stdin);
        let mut raw=[0;82];output.read_exact(&mut raw).await.map_err(|_|unavailable())?;
        let mut extra=[0];if output.read(&mut extra).await.map_err(|_|unavailable())?!=0{return Err(unavailable())}
        if !child.wait().await.map_err(|_|unavailable())?.success(){return Err(unavailable())}
        response(&input,&raw,counts)
    }).await;
    if !matches!(&outcome,Ok(Ok(_))){
        // Exact owned child only, no process enumeration or PID-name kill.
        // A sealed child cannot fork/exec; no results on incomplete cleanup.
        let _=child.start_kill();
        if !matches!(tokio::time::timeout(Duration::from_secs(2),child.wait()).await,Ok(Ok(_))){CLEANUP_UNCERTAIN.store(true,Ordering::Release);return Err("native Sidecar cleanup pending; no new launch".into())}
        return Err(unavailable())
    }
    final_preflight(||bundle.verify(permit.deadline),permit.verify(window)).await?;
    outcome.map_err(|_|unavailable())?
}
pub(super) async fn available(window:WebviewWindow)->bool{
    if CLEANUP_UNCERTAIN.load(Ordering::Acquire)||compile_pin().is_none()||live_target::owner_local(&window,false).is_err(){return false}
    let Ok(path)=window.app_handle().path().resource_dir()else{return false};
    tauri::async_runtime::spawn_blocking(move||Bundle::capture(&path,Instant::now()+WALL).is_ok()).await.unwrap_or(false)
}
static ACTIVE:AtomicBool=AtomicBool::new(false);
struct Active;
impl Drop for Active{fn drop(&mut self){ACTIVE.store(false,Ordering::Release);}}
pub(super) async fn run(window:WebviewWindow)->Result<SidecarResult>{
    if CLEANUP_UNCERTAIN.load(Ordering::Acquire){return Err("native Sidecar cleanup pending; no new launch".into())}
    if ACTIVE.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).is_err(){return Err(unavailable())}
    let active=Active;
    // Whole operation is independently owned to retain cleanup slot if the
    // renderer abandons IPC; current owner checked before request and result.
    tauri::async_runtime::spawn(async move{
        let _active=active;
        let( host,w)=live_target::owner_local(&window,true)?;
        let observation=Arc::new(host.observe_live(w,Instant::now())?.ok_or("prepare the native checkout first")?);
        let deadline=observation.expiry().min(Instant::now()+PICK_TTL);
        let path=window.app_handle().path().resource_dir().map_err(|_|unavailable())?;
        let mut bundle=tauri::async_runtime::spawn_blocking(move||Bundle::capture(&path,deadline)).await.map_err(|_|unavailable())??;
        let guard=PickerGuard::take()?;
        let permit=SidecarConsent{host,window:w,observation,deadline};
        permit.verify(&window).await?;
        let context=permit.observation.local_verified_context();
        choose(&window,"Run fixed read-only native Sidecar",format!(
            "First-party {ID} @ {VERSION}\nSHA-256: {}\nExact checkout: {}\nRevision: {}\nPass only revision and four bounded status counts. No filenames, file contents, credentials, shell, network or generic API. Linux kernel syscall confinement after verified startup; this is not a protected issuer or protection against a compromised OS account.",bundle.sha,display_path(permit.observation.local_checkout())?,context.head()),
            "Run once",deadline,&guard).await?;
        drop(guard);
        let head=context.head().to_owned();let generation=context.generation();
        let permit=SidecarConsent{deadline:deadline.min(Instant::now()+WALL),..permit};
        permit.verify(&window).await?;
        let counts=permit.observation.capture_local_sidecar_status(&window,&permit).await?;
        let input=request(&head,generation,counts,Uuid::new_v4())?;
        let summary=execute(&mut bundle,&permit,&window,input,counts).await?;
        permit.verify(&window).await?;
        permit.with_current(&window,||SidecarResult{revision:head,generation:generation.to_string(),summary,os_containment:true,protected_mode:false})
    }).await.map_err(|_|unavailable())?
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn typed_result_exact_and_foreign_denied(){
        let counts=[0,1,0,0];let q=request(&"a".repeat(40),1,counts,Uuid::new_v4()).unwrap();
        let mut r=[0;82];r[..81].copy_from_slice(&q);r[..8].copy_from_slice(b"GEWTST1R");r[81]=1;
        assert_eq!(response(&q,&r,counts).unwrap(),"dirty");
        r[81]=0;assert!(response(&q,&r,counts).is_err());r[81]=1;r[8]^=1;assert!(response(&q,&r,counts).is_err());
        assert!(request(&"0".repeat(40),1,counts,Uuid::new_v4()).is_err());
        assert!(request(&"a".repeat(40),1,[4097,0,0,0],Uuid::new_v4()).is_err());
    }
    #[tokio::test]
    async fn final_preflight_rejects_head_change_during_bundle_hash_before_delivery(){
        use std::cell::Cell;
        let head=Cell::new("approved");
        let checked=Cell::new(false);
        let result=final_preflight(||{head.set("changed");Ok(())},async{
            checked.set(true);
            if head.get()!="approved"{return Err(unavailable())}Ok(())
        }).await;
        assert!(checked.get()&&result.is_err());
        checked.set(false);
        assert!(final_preflight(||Err(unavailable()),async{checked.set(true);Ok(())}).await.is_err());
        assert!(!checked.get());
        assert!(final_preflight(||{head.set("approved");Ok(())},async{
            if head.get()=="approved"{Ok(())}else{Err(unavailable())}
        }).await.is_ok());
    }
    #[test]fn pinned_digest_and_foreign_revision_denied(){
        assert!(pinned_digest(&"a".repeat(64)));
        assert!(!pinned_digest(&"0".repeat(64)));assert!(!pinned_digest(&"A".repeat(64)));
        let counts=[0,0,0,0];let call=Uuid::new_v4();
        let q=request(&"a".repeat(40),1,counts,call).unwrap();
        let changed=request(&"b".repeat(40),1,counts,call).unwrap();
        let mut r=[0;82];r[..81].copy_from_slice(&changed);r[..8].copy_from_slice(b"GEWTST1R");
        assert!(response(&q,&r,counts).is_err());
    }
    #[test]fn kernel_receipt_requires_all_observations(){
        let good="NoNewPrivs:\t1\nSeccomp:\t2\nSeccomp_filters:\t1\nThreads:\t1\n";
        assert!(proc_guard(good,1));assert!(!proc_guard(good,2));
        for bad in [good.replace("Seccomp:\t2","Seccomp:\t0"),good.replace("Threads:\t1","Threads:\t2"),format!("{good}NoNewPrivs:\t1\n"),good.replace("Seccomp_filters:\t1","Seccomp_filters:\t0")]{assert!(!proc_guard(&bad,1));}
    }
}
