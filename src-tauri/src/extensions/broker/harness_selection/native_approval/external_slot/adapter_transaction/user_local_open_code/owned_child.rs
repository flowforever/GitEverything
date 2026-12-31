//! Native-owned OpenCode 2.3.2 stdio child, local ephemeral endpoint and
//! real process/socket custody. User-mode trust only, not an OS sandbox or
//! protected service. No arbitrary endpoint, ambient credential discovery,
//! remote service registration or process discovery/attachment.
use super::{AdapterError,Result,require,remaining,numeric};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD,Engine as _};
use ring::{digest::{Context,SHA256},rand::{SecureRandom,SystemRandom}};
use serde::Deserialize;
use std::{ffi::OsString,fs::{self,File},io::Read,path::{Path,PathBuf},process::{Child,ChildStdin,ChildStdout,Command,Stdio},sync::Mutex,thread,time::{Duration,Instant}};
use zeroize::Zeroizing;
use crate::extensions::broker::{git_identity::ExactDirectory,harness_selection::{open_regular_for,stamp_for,hash_regular_for,Stamp}};

const MAX_HELLO:usize=1024;
const EXIT_TTL:Duration=Duration::from_secs(2);
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hello{url:String}
fn parse_hello(raw:&[u8])->Result<u16>{
    require(!raw.is_empty()&&raw.len()<=MAX_HELLO,AdapterError::Protocol)?;
    let hello:Hello=serde_json::from_slice(raw).map_err(|_|AdapterError::Protocol)?;
    let tail=hello.url.strip_prefix("http://127.0.0.1:").ok_or(AdapterError::Denied)?;
    let value=tail.strip_suffix('/').unwrap_or(tail);
    let port=numeric(value).and_then(|n|u16::try_from(n).ok()).filter(|n|*n>0).ok_or(AdapterError::Denied)?;
    require(value==port.to_string(),AdapterError::Denied)?;Ok(port)
}

struct Image{parent:ExactDirectory,name:OsString,file:File,stamp:Stamp,sha:[u8;32],path:PathBuf}
impl Image{
    fn hold(path:&Path,deadline:Instant)->Result<Self>{
        let parent=ExactDirectory::capture(path.parent().ok_or(AdapterError::Denied)?).map_err(|_|AdapterError::Denied)?;
        let name=path.file_name().ok_or(AdapterError::Denied)?.to_os_string();
        require(path.is_absolute()&&parent.path().join(&name)==path,AdapterError::Denied)?;
        let mut file=open_regular_for(&parent,&name,true).map_err(|_|AdapterError::Denied)?;
        let stamp=stamp_for(&file,true).map_err(|_|AdapterError::Denied)?;
        let sha=hash_regular_for(&mut file,stamp,true,Some(deadline)).map_err(|_|AdapterError::Denied)?;
        let out=Self{parent,name,file,stamp,sha,path:path.to_owned()};out.verify()?;Ok(out)
    }
    fn verify(&self)->Result<()>{
        self.parent.verify().map_err(|_|AdapterError::Stale)?;
        let fresh=open_regular_for(&self.parent,&self.name,true).map_err(|_|AdapterError::Stale)?;
        require(stamp_for(&fresh,true).map_err(|_|AdapterError::Stale)?==self.stamp&&
            stamp_for(&self.file,true).map_err(|_|AdapterError::Stale)?==self.stamp,AdapterError::Stale)?;
        self.parent.verify().map_err(|_|AdapterError::Stale)
    }
}
fn private_profile(path:&Path)->Result<()> {
    use crate::extensions::broker::harness_selection::host_context::user_local::verify_private_local_directory;
    verify_private_local_directory(path).map_err(|_|AdapterError::Denied)?;
    let exact=ExactDirectory::capture(path).map_err(|_|AdapterError::Denied)?;
    require(exact.path()==path,AdapterError::Denied)?;
    // The common native admission already verified ownership/ACL of all
    // these exact selected directories. Hold no provider credential bytes.
    for leaf in ["config","data","state","cache"]{
        let dir=path.join(leaf);let a=ExactDirectory::capture(&dir).map_err(|_|AdapterError::Denied)?;
        require(a.path()==dir,AdapterError::Denied)?;
        let sub=dir.join("opencode");let b=ExactDirectory::capture(&sub).map_err(|_|AdapterError::Denied)?;
        require(b.path()==sub,AdapterError::Denied)?;b.verify().map_err(|_|AdapterError::Stale)?;
        a.verify().map_err(|_|AdapterError::Stale)?;
    }exact.verify().map_err(|_|AdapterError::Stale)
}

#[cfg(windows)]
mod win{
    use super::*;
    use std::{ffi::c_void,mem::{size_of,MaybeUninit},os::windows::{io::{AsRawHandle,FromRawHandle,OwnedHandle},ffi::OsStringExt}};
    use windows_sys::Win32::System::JobObjects::{AssignProcessToJobObject,CreateJobObjectW,SetInformationJobObject,IsProcessInJob,JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,JobObjectExtendedLimitInformation,JOBOBJECT_EXTENDED_LIMIT_INFORMATION};
    #[repr(C)]struct Time{lo:u32,hi:u32}
    #[link(name="kernel32")]
    extern "system"{
        fn GetSystemDirectoryW(buffer:*mut u16,size:u32)->u32;
        fn GetProcessId(handle:*mut c_void)->u32;
        fn GetProcessTimes(handle:*mut c_void,creation:*mut Time,exit:*mut Time,kernel:*mut Time,user:*mut Time)->i32;
        fn QueryFullProcessImageNameW(handle:*mut c_void,flags:u32,buf:*mut u16,size:*mut u32)->i32;
        fn PeekNamedPipe(handle:*mut c_void,buf:*mut c_void,size:u32,read:*mut u32,available:*mut u32,left:*mut u32)->i32;
    }
    #[link(name="iphlpapi")]
    extern "system"{fn GetExtendedTcpTable(table:*mut c_void,size:*mut u32,order:i32,af:u32,class:i32,reserved:u32)->u32;}
    #[repr(C)]
    #[derive(Clone,Copy)]
    struct Row4{state:u32,local:u32,lport:u32,remote:u32,rport:u32,pid:u32}
    #[repr(C)]
    #[derive(Clone,Copy)]
    struct Row6{local:[u8;16],lscope:u32,lport:u32,remote:[u8;16],rscope:u32,rport:u32,state:u32,pid:u32}
    const MAX_TABLE:usize=4*1024*1024;
    const LISTEN:u32=2;const ESTABLISHED:u32=5;
    fn table<T:Copy>(af:u32)->Result<Vec<T>>{
        let mut size=0u32;
        let status=unsafe{GetExtendedTcpTable(std::ptr::null_mut(),&mut size,0,af,5,0)};
        require(status==122&&(size as usize)>=4&&(size as usize)<=MAX_TABLE,AdapterError::Unsupported)?;
        // Aligned DWORD buffer; both owner-PID row layouts are DWORD aligned.
        // Bounded headroom handles ordinary unrelated connections appearing between the two calls.
        let capacity=(size as usize).saturating_add(64*1024).min(MAX_TABLE);
        let mut buf=vec![0u32;capacity.div_ceil(4)];size=u32::try_from(buf.len()*4).map_err(|_|AdapterError::Limit)?;
        let status=unsafe{GetExtendedTcpTable(buf.as_mut_ptr().cast(),&mut size,0,af,5,0)};
        require(status==0&&(size as usize)>=4&&(size as usize)<=buf.len()*4,AdapterError::Stale)?;
        let count=buf[0]as usize;let bytes=count.checked_mul(size_of::<T>()).and_then(|v|v.checked_add(4)).ok_or(AdapterError::Limit)?;
        require(bytes<=size as usize,AdapterError::Stale)?;
        let ptr=unsafe{buf.as_ptr().add(1).cast::<T>()};
        Ok((0..count).map(|i|unsafe{std::ptr::read_unaligned(ptr.add(i))}).collect())
    }
    fn port(v:u32)->u16{u16::from_be(v as u16)}
    fn loopback(v:u32)->bool{v.to_ne_bytes()==[127,0,0,1]}
    pub(super) fn system()->Result<PathBuf>{
        let mut b=vec![0u16;32768];let n=unsafe{GetSystemDirectoryW(b.as_mut_ptr(),b.len()as u32)}as usize;
        require(n>0&&n<b.len(),AdapterError::Unsupported)?;
        let p=PathBuf::from(OsString::from_wide(&b[..n]));
        require(p.is_absolute()&&p.file_name().is_some_and(|x|x.to_string_lossy().eq_ignore_ascii_case("System32")),AdapterError::Denied)?;Ok(p)
    }
    pub(super) fn available(stdout:&ChildStdout)->Result<usize>{
        let mut n=0u32;
        require(unsafe{PeekNamedPipe(stdout.as_raw_handle().cast(),std::ptr::null_mut(),0,std::ptr::null_mut(),&mut n,std::ptr::null_mut())}!=0,AdapterError::Closed)?;
        Ok(n as usize)
    }
    // Same trusted direct child, actual unnamed Job, no breakaway flags.
    // Assignment follows spawn; no adapter request is issued before it.
    // This is not an atomic process-tree sandbox and does not claim escaped
    // pre-assignment children are covered.
    pub(super) fn own_job(child:&Child)->Result<OwnedHandle>{
        let h=unsafe{CreateJobObjectW(std::ptr::null(),std::ptr::null())};
        require(!h.is_null(),AdapterError::Unsupported)?;
        let owned=unsafe{OwnedHandle::from_raw_handle(h)};
        let mut info:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=unsafe{std::mem::zeroed()};
        info.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        require(unsafe{SetInformationJobObject(h,JobObjectExtendedLimitInformation,(&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>()as u32)}!=0,AdapterError::Unsupported)?;
        require(unsafe{AssignProcessToJobObject(h,child.as_raw_handle())}!=0,AdapterError::Denied)?;
        job_contains(child,&owned)?;Ok(owned)
    }
    pub(super) fn job_contains(child:&Child,job:&OwnedHandle)->Result<()>{
        let mut yes=0;require(unsafe{IsProcessInJob(child.as_raw_handle(),job.as_raw_handle(),&mut yes)}!=0&&yes!=0,AdapterError::Stale)
    }
    pub(super) fn process(child:&Child,path:&Path)->Result<u64>{
        let h=child.as_raw_handle();let pid=unsafe{GetProcessId(h.cast())};
        require(pid>1&&pid==child.id(),AdapterError::Stale)?;
        let mut a=MaybeUninit::<Time>::uninit();let mut b=MaybeUninit::<Time>::uninit();let mut c=MaybeUninit::<Time>::uninit();let mut d=MaybeUninit::<Time>::uninit();
        require(unsafe{GetProcessTimes(h.cast(),a.as_mut_ptr(),b.as_mut_ptr(),c.as_mut_ptr(),d.as_mut_ptr())}!=0,AdapterError::Stale)?;
        let a=unsafe{a.assume_init()};let birth=((a.hi as u64)<<32)|a.lo as u64;
        require(birth>0,AdapterError::Stale)?;
        let mut buf=vec![0u16;32768];let mut n=buf.len()as u32;
        require(unsafe{QueryFullProcessImageNameW(h.cast(),0,buf.as_mut_ptr(),&mut n)}!=0&&n>0&&(n as usize)<buf.len(),AdapterError::Stale)?;
        let actual=PathBuf::from(OsString::from_wide(&buf[..n as usize]));
        require(fs::canonicalize(actual).map_err(|_|AdapterError::Stale)?==fs::canonicalize(path).map_err(|_|AdapterError::Stale)?,AdapterError::Stale)?;
        Ok(birth)
    }
    fn select(v4:&[Row4],v6:&[Row6],pid:u32,server:u16,client:Option<u16>)->Result<Option<u64>>{
        let ours=v4.iter().filter(|r|r.state==LISTEN&&r.pid==pid).collect::<Vec<_>>();
        require(ours.len()==1&&v6.iter().all(|r|r.state!=LISTEN||r.pid!=pid),AdapterError::Denied)?;
        let row=ours[0];
        // LISTEN rows have no meaningful remote address/port; accepted rows
        // below still require the exact established remote loopback tuple.
        require(loopback(row.local)&&port(row.lport)==server,AdapterError::Denied)?;
        require(v4.iter().filter(|r|r.state==LISTEN&&port(r.lport)==server).count()==1&&
                !v6.iter().any(|r|r.state==LISTEN&&port(r.lport)==server),AdapterError::Denied)?;
        let Some(client)=client else{return Ok(None)};
        let found=v4.iter().filter(|r|r.state==ESTABLISHED&&loopback(r.local)&&loopback(r.remote)&&port(r.lport)==server&&port(r.rport)==client).collect::<Vec<_>>();
        if found.is_empty(){return Ok(None)}
        require(found.len()==1&&found[0].pid==pid,AdapterError::Denied)?;
        // TCP table provides actual owning PID/tuple, not an inode. The
        // retained live Child handle prevents PID reuse; the connected client
        // socket keeps this exact local tuple. No claim of Linux pidfd identity.
        Ok(Some(((pid as u64)<<32)|((server as u64)<<16)|client as u64))
    }
    pub(super) fn endpoint(pid:u32,server:u16,client:Option<u16>)->Result<Option<u64>>{select(&table::<Row4>(2)?,&table::<Row6>(23)?,pid,server,client)}
    #[cfg(test)]
    mod tests{
        use super::*;
        #[test]fn owned_tuple_rejects_other_pid_or_v6_listener(){
            let lp=u32::from_ne_bytes([127,0,0,1]);let server=8080u16;let client=19000u16;let pid=8;
            let mut rows=vec![Row4{state:LISTEN,local:lp,lport:server.to_be()as u32,remote:0,rport:0,pid},
                Row4{state:ESTABLISHED,local:lp,lport:server.to_be()as u32,remote:lp,rport:client.to_be()as u32,pid}];
            assert!(select(&rows,&[],pid,server,Some(client)).unwrap().is_some());
            rows[0].remote=123;rows[0].rport=456; // undefined on LISTEN only
            assert!(select(&rows,&[],pid,server,Some(client)).unwrap().is_some());
            rows[1].pid=9;assert!(select(&rows,&[],pid,server,Some(client)).is_err());
            rows[1].pid=pid;rows.push(Row4{state:LISTEN,local:0,lport:server.to_be()as u32,remote:0,rport:0,pid:9});
            assert!(select(&rows,&[],pid,server,None).is_err());
        }
    }
}

#[cfg(target_os="macos")]
mod mac{
    use super::*;
    extern "C"{
        fn ge_oc_macos_process(pid:i32,uid:u32,path:*mut libc::c_char,cap:u32,sec:*mut u64,usec:*mut u64)->i32;
        fn ge_oc_macos_tcp(pid:i32,port:u16,remote:u16,listener:*mut u64,accepted:*mut u64)->i32;
    }
    pub(super) fn process(child:&Child,path:&Path)->Result<(u64,u64)>{
        let mut buf=[0u8;4096];let(mut sec,mut usec)=(0,0);let uid=unsafe{libc::geteuid()};
        require(child.id()>1&&child.id()<=i32::MAX as u32&&unsafe{ge_oc_macos_process(child.id()as i32,uid,buf.as_mut_ptr().cast(),buf.len()as u32,&mut sec,&mut usec)}==1,AdapterError::Stale)?;
        let n=buf.iter().position(|x|*x==0).ok_or(AdapterError::Stale)?;
        let text=std::str::from_utf8(&buf[..n]).map_err(|_|AdapterError::Stale)?;
        require(sec>0&&usec<1_000_000&&fs::canonicalize(text).map_err(|_|AdapterError::Stale)?==path,AdapterError::Stale)?;
        Ok((sec,usec))
    }
    pub(super) fn endpoint(pid:u32,port:u16,client:Option<u16>)->Result<(u64,Option<u64>)>{
        let(mut listener,mut accepted)=(0,0);
        require(pid>1&&pid<=i32::MAX as u32&&unsafe{ge_oc_macos_tcp(pid as i32,port,client.unwrap_or(0),&mut listener,&mut accepted)}==1&&listener>0,AdapterError::Stale)?;
        Ok((listener,(accepted!=0).then_some(accepted)))
    }
}

#[cfg(unix)]
fn nonblocking(stdout:&ChildStdout)->Result<()>{
    use std::os::fd::AsRawFd;
    let fd=stdout.as_raw_fd();let flags=unsafe{libc::fcntl(fd,libc::F_GETFL)};
    require(flags>=0&&unsafe{libc::fcntl(fd,libc::F_SETFL,flags|libc::O_NONBLOCK)}==0,AdapterError::Unsupported)
}
#[cfg(not(unix))]
fn nonblocking(_: &ChildStdout)->Result<()>{Ok(())}
fn read_available(out:&mut ChildStdout,buf:&mut [u8])->Result<Option<usize>>{
    #[cfg(windows)]let offered=win::available(out)?.min(buf.len());
    #[cfg(not(windows))]let offered=buf.len();
    if offered==0{return Ok(None)}
    match out.read(&mut buf[..offered]){
        Ok(0)=>Err(AdapterError::Closed),Ok(n)=>Ok(Some(n)),
        Err(e)if e.kind()==std::io::ErrorKind::WouldBlock=>Ok(None),
        Err(_)=>Err(AdapterError::Closed),
    }
}
struct OwnedChild{
    child:Child,input:Option<ChildStdin>,output:Option<ChildStdout>,
    _home:tempfile::TempDir,closed:bool,
    #[cfg(windows)]job:Option<std::os::windows::io::OwnedHandle>,
}
impl OwnedChild{
    fn live(&mut self)->Result<()>{
        require(!self.closed&&matches!(self.child.try_wait(),Ok(None)),AdapterError::Closed)?;
        #[cfg(windows)]win::job_contains(&self.child,self.job.as_ref().ok_or(AdapterError::Stale)?)?;
        Ok(())
    }
    fn hello(&mut self,deadline:Instant)->Result<u16>{
        let mut raw=Vec::new();let mut buf=[0u8;256];
        loop{
            self.live()?;let left=remaining(deadline)?;
            match read_available(self.output.as_mut().ok_or(AdapterError::Closed)?,&mut buf)?{
                Some(n)=>{
                    require(raw.len().checked_add(n).is_some_and(|len|len<=MAX_HELLO),AdapterError::Limit)?;
                    raw.extend_from_slice(&buf[..n]);
                    if let Some(i)=raw.iter().position(|b|*b==b'\n'){
                        require(i+1==raw.len(),AdapterError::Protocol)?;
                        let line=raw[..i].strip_suffix(b"\r").unwrap_or(&raw[..i]);
                        return parse_hello(line);
                    }
                },
                None=>thread::sleep(left.min(Duration::from_millis(10))),
            }
        }
    }
    fn quiet(&mut self)->Result<()>{
        self.live()?;let mut b=[0u8;1];
        require(read_available(self.output.as_mut().ok_or(AdapterError::Closed)?,&mut b)?.is_none(),AdapterError::Protocol)
    }
    fn close(&mut self)->Result<()>{
        if self.closed{return Ok(())}
        self.input.take(); // upstream --stdio exits on actual owned stdin EOF.
        let until=Instant::now()+EXIT_TTL;
        loop{
            match self.child.try_wait(){Ok(Some(_))=>{self.closed=true;self.output.take();
                #[cfg(windows)]{self.job.take();}
                return Ok(())},Ok(None)=>{},Err(_)=>break}
            if Instant::now()>=until{break}thread::sleep(Duration::from_millis(20));
        }
        #[cfg(unix)]
        if matches!(self.child.try_wait(),Ok(None)){let pid=self.child.id();
            if pid>1&&pid<=i32::MAX as u32&&unsafe{libc::getpgid(pid as i32)}==pid as i32{
                crate::git::runner::kill_process_group(pid);
            }}
        #[cfg(windows)]{self.job.take();}
        if matches!(self.child.try_wait(),Ok(None)){let _=self.child.kill();}
        let until=Instant::now()+EXIT_TTL;
        loop{match self.child.try_wait(){Ok(Some(_))=>{self.closed=true;self.output.take();return Ok(())},Ok(None)=>{},Err(_)=>return Err(AdapterError::Closed)}
            if Instant::now()>=until{return Err(AdapterError::Closed)}thread::sleep(Duration::from_millis(20))}
    }
}
impl Drop for OwnedChild{fn drop(&mut self){let _=self.close();}}

pub(super) struct OwnedPeer{
    state:Mutex<OwnedChild>,image:Image,pid:u32,port:u16,identity:[u8;32],
    #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]linux:super::linux::LinuxPeer,
    #[cfg(windows)]birth:u64,
    #[cfg(target_os="macos")]birth:(u64,u64),
    #[cfg(target_os="macos")]listener:u64,
}
impl OwnedPeer{
    #[cfg(not(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows)))]
    pub(super) fn launch(_: &Path,_:&Path,_:&Path,_:Instant)->Result<(Self,Zeroizing<Vec<u8>>)>{Err(AdapterError::Unsupported)}
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    pub(super) fn launch(executable:&Path,profile:&Path,checkout:&Path,deadline:Instant)->Result<(Self,Zeroizing<Vec<u8>>)> {
        Self::launch_scoped(executable,profile,checkout,deadline,None)
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    pub(super) fn launch_bridge(executable:&Path,checkout:&Path,deadline:Instant,stage:&super::super::bridge_ipc::BridgeStage)->Result<(Self,Zeroizing<Vec<u8>>)> {
        stage.verify().map_err(|_|AdapterError::Denied)?;
        let config=stage.config().map_err(|_|AdapterError::Denied)?;
        let result=Self::launch_scoped(executable,stage.profile(),checkout,deadline,Some(&config))?;
        stage.verify().map_err(|_|AdapterError::Stale)?;Ok(result)
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    fn launch_scoped(executable:&Path,profile:&Path,checkout:&Path,deadline:Instant,bridge_config:Option<&str>)->Result<(Self,Zeroizing<Vec<u8>>)>{
        remaining(deadline)?;
        let image=Image::hold(executable,deadline)?;private_profile(profile)?;
        let root=ExactDirectory::capture(checkout).map_err(|_|AdapterError::Denied)?;require(root.path()==checkout,AdapterError::Denied)?;
        let home=tempfile::Builder::new().prefix("giteverything-local-opencode-").tempdir().map_err(|_|AdapterError::State)?;
        use crate::extensions::broker::harness_selection::host_context::user_local::verify_private_local_directory;
        let tmp=home.path().join("tmp");
        #[cfg(unix)] let mut builder=fs::DirBuilder::new();
        #[cfg(not(unix))] let builder=fs::DirBuilder::new();
        #[cfg(unix)]{use std::os::unix::fs::DirBuilderExt;builder.mode(0o700);}
        builder.create(&tmp).map_err(|_|AdapterError::State)?;
        verify_private_local_directory(home.path()).map_err(|_|AdapterError::Denied)?;
        verify_private_local_directory(&tmp).map_err(|_|AdapterError::Denied)?;
        let mut random=Zeroizing::new(vec![0u8;32]);SystemRandom::new().fill(&mut random).map_err(|_|AdapterError::State)?;
        let password=Zeroizing::new(URL_SAFE_NO_PAD.encode(&*random).into_bytes());
        let password_text=std::str::from_utf8(&password).map_err(|_|AdapterError::State)?;
        let mut cmd=Command::new(executable);
        cmd.args(["serve","--stdio","--hostname","127.0.0.1","--port","0"])
            .current_dir(checkout).env_clear()
            .env("HOME",home.path()).env("TMPDIR",&tmp).env("TMP",&tmp).env("TEMP",&tmp)
            .env("XDG_CONFIG_HOME",profile.join("config")).env("XDG_DATA_HOME",profile.join("data"))
            .env("XDG_STATE_HOME",profile.join("state")).env("XDG_CACHE_HOME",profile.join("cache"))
            .env("OPENCODE_PASSWORD",password_text).env("OPENCODE_DB",":memory:")
            .env("OPENCODE_CONFIG_CONTENT",bridge_config.unwrap_or(r#"{"experimental":{"automations":false}}"#))
            .env("TERM","dumb").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        if bridge_config.is_some(){
            // Only the native separate fresh profile and fixed plugin. The
            // platform managed-source guard was not bypassed; Stage verifies
            // absence rather than passing any system-directory override.
            cmd.env("OPENCODE_CONFIG_PROJECT_DISABLE","1").env("OPENCODE_DISABLE_CLAUDE_CODE","1");
        }
        #[cfg(unix)]{
            use std::os::unix::process::CommandExt;
            cmd.env("PATH","/usr/bin:/bin:/usr/sbin:/sbin").env("LANG","C.UTF-8").process_group(0);
        }
        #[cfg(windows)]{
            let system=win::system()?;let os_root=system.parent().ok_or(AdapterError::Denied)?;
            cmd.env("SYSTEMROOT",os_root).env("WINDIR",os_root).env("COMSPEC",system.join("cmd.exe"))
                .env("USERPROFILE",home.path()).env("APPDATA",home.path()).env("LOCALAPPDATA",home.path())
                .env("PATH",system);
            if bridge_config.is_some(){cmd.env("ProgramData",r"C:\ProgramData");}
        }
        image.verify()?;root.verify().map_err(|_|AdapterError::Stale)?;private_profile(profile)?;
        verify_private_local_directory(home.path()).map_err(|_|AdapterError::Denied)?;
        verify_private_local_directory(&tmp).map_err(|_|AdapterError::Denied)?;remaining(deadline)?;
        let child=cmd.spawn().map_err(|_|AdapterError::Closed)?;drop(cmd);
        let mut owner=OwnedChild{child,input:None,output:None,_home:home,closed:false,#[cfg(windows)]job:None};
        #[cfg(windows)]{owner.job=Some(win::own_job(&owner.child)?);}
        owner.input=Some(owner.child.stdin.take().ok_or(AdapterError::Closed)?);
        owner.output=Some(owner.child.stdout.take().ok_or(AdapterError::Closed)?);
        nonblocking(owner.output.as_ref().ok_or(AdapterError::Closed)?)?;
        let port=owner.hello(deadline)?;owner.quiet()?;image.verify()?;let pid=owner.child.id();
        #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
        let linux=super::linux::LinuxPeer::from_pid(executable,pid,port)?;
        #[cfg(windows)]
        let birth=win::process(&owner.child,executable)?;
        #[cfg(windows)]{win::endpoint(pid,port,None)?;}
        #[cfg(target_os="macos")]
        let birth=mac::process(&owner.child,executable)?;
        #[cfg(target_os="macos")]
        let(listener,_)=mac::endpoint(pid,port,None)?;
        let mut h=Context::new(&SHA256);h.update(b"GitEverything owned user-mode OpenCode 2.3.2\0");
        h.update(&image.sha);h.update(&pid.to_be_bytes());h.update(&port.to_be_bytes());
        #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]h.update(&linux.identity_digest());
        #[cfg(windows)]h.update(&birth.to_be_bytes());
        #[cfg(target_os="macos")]{h.update(&birth.0.to_be_bytes());h.update(&birth.1.to_be_bytes());h.update(&listener.to_be_bytes());}
        let identity=h.finish().as_ref().try_into().expect("SHA256");
        let result=Self{state:Mutex::new(owner),image,pid,port,identity,
            #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]linux,#[cfg(windows)]birth,#[cfg(target_os="macos")]birth,#[cfg(target_os="macos")]listener};
        result.verify()?;Ok((result,password))
    }
    pub(super) fn verify(&self)->Result<()>{
        let mut owner=self.state.lock().map_err(|_|AdapterError::State)?;
        owner.quiet()?;require(owner.child.id()==self.pid,AdapterError::Stale)?;self.image.verify()?;
        #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]self.linux.verify()?;
        #[cfg(windows)]{require(win::process(&owner.child,&self.image.path)?==self.birth,AdapterError::Stale)?;win::endpoint(self.pid,self.port,None)?;}
        #[cfg(target_os="macos")]{require(mac::process(&owner.child,&self.image.path)?==self.birth&&mac::endpoint(self.pid,self.port,None)?.0==self.listener,AdapterError::Stale)?;}
        owner.live()?;Ok(())
    }
    pub(super) fn pid(&self)->u32{self.pid}
    pub(super) fn port(&self)->u16{self.port}
    pub(super) fn origin(&self)->String{format!("http://127.0.0.1:{}",self.port)}
    pub(super) fn identity_digest(&self)->[u8;32]{self.identity}
    pub(super) fn accepted(&self,client:u16)->Result<Option<u64>>{
        require(client>0,AdapterError::Denied)?;self.verify()?;
        #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]let accepted=self.linux.accepted(client)?;
        #[cfg(windows)]let accepted=win::endpoint(self.pid,self.port,Some(client))?;
        #[cfg(target_os="macos")]let accepted={let(listener,accepted)=mac::endpoint(self.pid,self.port,Some(client))?;require(listener==self.listener,AdapterError::Stale)?;accepted};
        #[cfg(not(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows)))]let accepted=None;
        self.verify()?;Ok(accepted)
    }
    pub(super) fn close(&self)->Result<()>{self.state.lock().map_err(|_|AdapterError::State)?.close()}
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn only_one_exact_loopback_url_hello(){
        for good in [br#"{"url":"http://127.0.0.1:12345"}"#.as_slice(),br#"{"url":"http://127.0.0.1:12345/"}"#]{
            assert_eq!(parse_hello(good).unwrap(),12345)
        }
        for bad in [br#"{"url":"http://localhost:12345"}"#.as_slice(),br#"{"url":"http://0.0.0.0:12"}"#,
            br#"{"url":"http://127.0.0.1:0"}"#,br#"{"url":"http://127.0.0.1:001"}"#,
            br#"{"url":"http://127.0.0.1:12/api"}"#,br#"{"url":"http://127.0.0.1:12","pid":2}"#,
            br#"{"url":"http://127.0.0.1:12","url":"http://127.0.0.1:13"}"#,
            br#"{"url":"http://127.0.0.1:65536"}"#,br#"{"url":"http://127.0.0.1:12"}{}"#]{
            assert!(parse_hello(bad).is_err())
        }
    }
}
