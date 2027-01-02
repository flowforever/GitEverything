//! Owned Linux/macOS task process group and Windows suspended Job Object. Never accepts a caller PID, argv, shell
//! command or environment. Other platforms remain unavailable until their
//! native process ownership adapter has been implemented and qualified.
use super::*;
use serde::Serialize;
use std::sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}};

const MAX_OUTPUT:usize=256*1024;
const MAX_RUN:Duration=Duration::from_secs(300);
#[derive(Clone,Copy,Debug,Serialize,PartialEq,Eq)]
#[serde(rename_all="camelCase")]
pub(crate) enum RunPhase{Preparing,Running,Succeeded,Failed,Stopped,Unavailable}
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct RunStatus{
    pub(in crate::extensions::broker) phase:RunPhase,
    pub(in crate::extensions::broker) output:String,
    pub(in crate::extensions::broker) truncated:bool,
    pub(in crate::extensions::broker) exit_code:Option<i32>,
}
struct Output{phase:RunPhase,bytes:Vec<u8>,truncated:bool,exit_code:Option<i32>}
pub(in crate::extensions::broker) struct RunHandle{
    pub(in crate::extensions::broker) id:Uuid,
    cancelled:AtomicBool,output:Mutex<Output>,
}
impl RunHandle{
    pub(in crate::extensions::broker) fn new()->Arc<Self>{
        Arc::new(Self{id:Uuid::new_v4(),cancelled:AtomicBool::new(false),
            output:Mutex::new(Output{phase:RunPhase::Preparing,bytes:Vec::new(),truncated:false,exit_code:None})})
    }
    pub(in crate::extensions::broker) fn stop(&self){self.cancelled.store(true,Ordering::Release);}
    pub(in crate::extensions::broker) fn cancelled(&self)->bool{self.cancelled.load(Ordering::Acquire)}
    pub(in crate::extensions::broker) fn terminal(&self)->bool{
        self.output.lock().map_or(true,|o|!matches!(o.phase,RunPhase::Preparing|RunPhase::Running))
    }
    pub(in crate::extensions::broker) fn status(&self)->std::result::Result<RunStatus,&'static str>{
        let o=self.output.lock().map_err(|_|"project task output unavailable")?;
        // Output is always plain text; do not pass raw terminal control sequences
        // to HTML/terminal execution. Text can be lossy for split UTF-8 packets.
        let output=String::from_utf8_lossy(&o.bytes).chars().filter(|c|!c.is_control()||matches!(c,'\n'|'\r'|'\t')).collect();
        Ok(RunStatus{phase:o.phase,output,truncated:o.truncated,exit_code:o.exit_code})
    }
    fn append(&self,bytes:&[u8]){
        if let Ok(mut o)=self.output.lock(){
            let room=MAX_OUTPUT.saturating_sub(o.bytes.len());
            o.bytes.extend_from_slice(&bytes[..room.min(bytes.len())]);
            if bytes.len()>room{o.truncated=true;}
        }
    }
    pub(in crate::extensions::broker) fn finish(&self,phase:RunPhase,code:Option<i32>){
        if let Ok(mut o)=self.output.lock(){o.phase=phase;o.exit_code=code;}
    }
}
enum Launch{Node(ReadyLaunch),Direct(polyglot_plan::DirectReady)}
impl Launch{
    fn cwd(&self)->&ExactDirectory{match self{Self::Node(v)=>&v.cwd,Self::Direct(v)=>&v.cwd}}
    #[cfg(windows)] fn exe(&self)->&Path{match self{Self::Node(v)=>&v.tool.node.path,Self::Direct(v)=>v.tool.exe()}}
    fn verify(&self,live:&mut impl FnMut()->bool)->Result<()>{match self{Self::Node(v)=>v.verify_source(live),Self::Direct(v)=>v.verify(live)}}
    #[cfg(windows)] fn verify_before_resume(&self,live:&mut impl FnMut()->bool)->Result<()>{
        if let Self::Node(v)=self{let deadline=Instant::now()+TOOL_BUDGET;v.tool.node.verify(deadline,live)?;v.tool.entry.verify(deadline,live)?;}
        self.verify(live)
    }
}
pub(in crate::extensions::broker) fn available()->bool{cfg!(any(target_os="linux",target_os="macos",windows))}
#[cfg(windows)]
mod windows_task;

#[cfg(any(target_os="linux",target_os="macos"))]
mod posix{
    use super::*;
    use std::{io::{self,Read},os::{fd::AsRawFd,unix::process::CommandExt},process::{Child,Command,Stdio},thread};
    // Group ID equals the PID of the child we create. The leader stays
    // unreaped until cleanup, preventing PID/group reuse before group signal.
    struct OwnedChild{child:Child,pgid:libc::pid_t,reaped:bool}
    impl OwnedChild{
        fn exited(&self)->io::Result<bool>{
            // SAFETY: wait on exact owned child only, do not reap.
            loop{
                // Darwin leaves siginfo untouched with WNOHANG and no
                // observation. Initialize on every call, including EINTR.
                let mut info:libc::siginfo_t=unsafe{std::mem::zeroed()};
                let rc=unsafe{libc::waitid(libc::P_PID,self.pgid as libc::id_t,&mut info,libc::WEXITED|libc::WNOHANG|libc::WNOWAIT)};
                if rc==0{
                    #[cfg(target_os="linux")] let observed=unsafe{info.si_pid()};
                    #[cfg(target_os="macos")] let observed=info.si_pid;
                    if observed==0{return Ok(false);}
                    if observed!=self.pgid{return Err(io::Error::other("unexpected child wait observation"));}
                    return Ok(true);
                }
                let error=io::Error::last_os_error();if error.kind()!=io::ErrorKind::Interrupted{return Err(error);}
            }
        }
        fn kill_group(&mut self){
            if self.reaped||self.pgid<=1||self.exited().is_err(){return;}
            // SAFETY: verified fresh owned process group, leader unreaped;
            // never caller PID or a group derived from external monitoring.
            unsafe{libc::kill(-self.pgid,libc::SIGKILL);}
            // Also stop the still-owned leader if it moved out of its group.
            let _=self.child.kill();
        }
        fn reap(&mut self)->io::Result<std::process::ExitStatus>{
            if self.reaped{return Err(io::Error::other("task process already reaped"));}
            // Always clean descendants in the still-owned group before reaping
            // the leader, including normal task completion.
            self.kill_group();
            let result=self.child.wait();self.reaped=result.is_ok();result
        }
    }
    impl Drop for OwnedChild{fn drop(&mut self){if !self.reaped{self.kill_group();let _=self.child.wait();self.reaped=true;}}}
    fn nonblocking<T:AsRawFd>(stream:&T)->io::Result<()>{
        let fd=stream.as_raw_fd();let old=unsafe{libc::fcntl(fd,libc::F_GETFL)};
        if old<0||unsafe{libc::fcntl(fd,libc::F_SETFL,old|libc::O_NONBLOCK)}<0{return Err(io::Error::last_os_error());}
        Ok(())
    }
    fn drain(stream:&mut impl Read,handle:&RunHandle){
        let mut buf=[0u8;8192];
        // Bounded each cycle even if a child floods output.
        for _ in 0..16{match stream.read(&mut buf){
            Ok(0)=>break,Ok(n)=>handle.append(&buf[..n]),Err(e) if e.kind()==io::ErrorKind::Interrupted=>continue,Err(_)=>break,
        }}
    }
    fn profile(ready:&ReadyLaunch,home:&Path)->std::result::Result<Command,&'static str>{
        let node_dir=ready.tool.node.path.parent().ok_or("Node install unavailable")?;
        let path=std::env::join_paths([node_dir,Path::new("/usr/bin"),Path::new("/bin")]).map_err(|_|"Node path unavailable")?;
        // npm 11 rejects the very same /dev/null path as both user/global
        // config ("double-loading config"). The task-specific private HOME
        // gets two distinct empty files; never touch actual user rc.
        let user_config=home.join("npmrc-user");let global_config=home.join("npmrc-global");
        for path in [&user_config,&global_config]{
            std::fs::OpenOptions::new().write(true).create_new(true).open(path)
                .map_err(|_|"task config environment unavailable")?;
        }
        let mut cmd=Command::new(&ready.tool.node.path);
        cmd.args(&ready.argv).current_dir(ready.cwd.path()).env_clear()
            .env("PATH",path).env("HOME",home).env("XDG_CONFIG_HOME",home).env("XDG_CACHE_HOME",home).env("TMPDIR",home)
            .env("LANG","C.UTF-8").env("CI","1").env("NO_COLOR","1")
            .env("npm_config_userconfig",&user_config).env("npm_config_globalconfig",&global_config)
            .env("npm_config_script_shell","/bin/sh").env("npm_config_update_notifier","false")
            .env("npm_config_audit","false").env("npm_config_fund","false")
            .env("npm_config_cache",home)
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0);
        // A hard host exit also kills the direct manager. Detached descendants
        // that intentionally escape their group are outside this ownership
        // model; do not claim OS containment.
        #[cfg(target_os="linux")]
        let owner=unsafe{libc::getpid()};
        #[cfg(target_os="linux")]
        unsafe{cmd.pre_exec(move||{
            if libc::prctl(libc::PR_SET_PDEATHSIG,libc::SIGKILL,0,0,0)!=0{return Err(io::Error::last_os_error());}
            if libc::getppid()!=owner{return Err(io::Error::from_raw_os_error(libc::ESRCH));}
            Ok(())
        });}
        match ready.tool.manager{
            Manager::Npm=>{cmd.env("npm_config_prefix",home);}
            Manager::Pnpm=>{
                // pnpm v10 config accepts npm_config and uses pnpm_config in
                // some newer workspace precedence paths. Both fixed guards
                // are supplied; native source rejects all redirecting config.
                cmd.env("npm_config_manage_package_manager_versions","false")
                    .env("pnpm_config_manage_package_manager_versions","false")
                    .env("npm_config_package_manager_strict_version","true")
                    .env("pnpm_config_package_manager_strict_version","true")
                    .env("npm_config_verify_deps_before_run","false")
                    .env("pnpm_config_verify_deps_before_run","false")
                    .env("npm_config_offline","true")
                    .env("pnpm_config_offline","true")
                    .env("XDG_DATA_HOME",home).env("XDG_STATE_HOME",home);
            }
            Manager::Yarn=>{
                cmd.env("YARN_IGNORE_PATH","1");
                if version(&ready.tool.version).map_err(|_|"invalid trusted Yarn version")?==4{
                    cmd.env("YARN_ENABLE_NETWORK","0").env("YARN_ENABLE_TELEMETRY","0")
                        .env("YARN_GLOBAL_FOLDER",home);
                }
            }
        }
        for (key,value) in &ready.guard_env{cmd.env(key,value);}
        Ok(cmd)
    }
    fn direct_profile(ready:&polyglot_plan::DirectReady,home:&Path)->std::result::Result<Command,&'static str>{
        let exe=ready.tool.exe();let parent=exe.parent().ok_or("installed tool directory unavailable")?;
        let path=std::env::join_paths([parent,Path::new("/usr/bin"),Path::new("/bin")]).map_err(|_|"project tool PATH unavailable")?;
        let mut cmd=Command::new(exe);
        cmd.args(ready.args(home).map_err(|_|"JVM launcher profile unavailable")?).current_dir(ready.cwd.path()).env_clear().env("PATH",path).env("HOME",home)
            .env("XDG_CONFIG_HOME",home).env("XDG_CACHE_HOME",home).env("TMPDIR",home).env("LANG","C.UTF-8").env("CI","1").env("NO_COLOR","1")
            .envs(ready.tool.env(home)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0);
        #[cfg(target_os="linux")] let owner=unsafe{libc::getpid()};
        #[cfg(target_os="linux")] unsafe{cmd.pre_exec(move||{
            if libc::prctl(libc::PR_SET_PDEATHSIG,libc::SIGKILL,0,0,0)!=0{return Err(io::Error::last_os_error());}
            if libc::getppid()!=owner{return Err(io::Error::from_raw_os_error(libc::ESRCH));}Ok(())
        });}
        Ok(cmd)
    }
    #[cfg(test)]
    #[test]
    fn wait_nohang_initializes_siginfo_and_exited_child_remains_waitable(){
        let child=Command::new("/bin/sh").args(["-c","sleep 0.15; exit 23"])
            .process_group(0).spawn().unwrap();
        let mut owned=OwnedChild{pgid:child.id() as libc::pid_t,child,reaped:false};
        assert!(!owned.exited().unwrap());
        let deadline=Instant::now()+Duration::from_secs(2);
        while !owned.exited().unwrap()&&Instant::now()<deadline{thread::sleep(Duration::from_millis(10));}
        assert!(owned.exited().unwrap());assert!(owned.exited().unwrap());
        assert_eq!(owned.reap().unwrap().code(),Some(23));
    }
    #[cfg(test)]
    #[test]
    fn exact_unreaped_child_group_cleanup_does_not_stop_unrelated_child(){
        let mut unrelated=Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let child=Command::new("/bin/sh").args(["-c","printf fixture; sleep 30 & wait"])
            .stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0).spawn().unwrap();
        let pgid=child.id() as libc::pid_t;
        let mut owned=OwnedChild{child,pgid,reaped:false};
        let mut stdout=owned.child.stdout.take().unwrap();nonblocking(&stdout).unwrap();
        let handle=RunHandle::new();
        let deadline=Instant::now()+Duration::from_secs(2);
        while Instant::now()<deadline&&!handle.status().unwrap().output.contains("fixture"){
            drain(&mut stdout,&handle);thread::sleep(Duration::from_millis(20));
        }
        assert!(handle.status().unwrap().output.contains("fixture"));
        assert!(!owned.exited().unwrap());
        let status=owned.reap().unwrap();assert!(!status.success());
        assert!(unrelated.try_wait().unwrap().is_none());
        unrelated.kill().unwrap();unrelated.wait().unwrap();
    }
    pub(super) fn run(ready:Launch,handle:Arc<RunHandle>,mut live:impl FnMut()->bool)->std::result::Result<(),&'static str>{
        // User-supplied project task is not a sandbox. It can execute programs
        // and write/network with the user's ordinary permissions.
        let home=tempfile::Builder::new().prefix("ge-project-task-").tempdir_in("/tmp").map_err(|_|"task environment unavailable")?;
        if !live()||handle.cancelled(){return Err("project task cancelled before launch");}
        ready.cwd().verify().map_err(|_|"project task directory changed")?;
        // The one-use consume just rechecked the complete tool and source;
        // avoid another slow distribution scan between validation and spawn.
        let mut cmd=match &ready{Launch::Node(v)=>profile(v,home.path())?,Launch::Direct(v)=>direct_profile(v,home.path())?};
        ready.verify(&mut ||live()&&!handle.cancelled()).map_err(|_|"project task source changed before spawn")?;
        if !live()||handle.cancelled(){return Err("project task cancelled before launch");}
        let child=cmd.spawn().map_err(|_|"unable to start installed project tool")?;
        let pgid=i32::try_from(child.id()).map_err(|_|"invalid owned child id")?;
        let mut owned=OwnedChild{child,pgid,reaped:false};
        if unsafe{libc::getpgid(pgid)}!=pgid&&!owned.exited().map_err(|_|"owned task process unavailable")?{
            return Err("owned task process group unavailable");
        }
        let mut stdout=owned.child.stdout.take().ok_or("task output unavailable")?;
        let mut stderr=owned.child.stderr.take().ok_or("task error output unavailable")?;
        nonblocking(&stdout).map_err(|_|"task output setup failed")?;
        nonblocking(&stderr).map_err(|_|"task output setup failed")?;
        handle.finish(RunPhase::Running,None);
        let deadline=Instant::now()+MAX_RUN;
        let stopped=loop{
            drain(&mut stdout,&handle);drain(&mut stderr,&handle);
            if handle.cancelled()||!live()||Instant::now()>=deadline{break true;}
            if owned.exited().map_err(|_|"task process ownership unavailable")?{break false;}
            thread::sleep(Duration::from_millis(25));
        };
        let status=owned.reap().map_err(|_|"task process cleanup unavailable")?;
        drain(&mut stdout,&handle);drain(&mut stderr,&handle);
        handle.finish(if stopped{RunPhase::Stopped}else if status.success(){RunPhase::Succeeded}else{RunPhase::Failed},status.code());
        Ok(())
    }
}
pub(in crate::extensions::broker) fn run(ready:ReadyLaunch,handle:Arc<RunHandle>,live:impl FnMut()->bool){run_launch(Launch::Node(ready),handle,live)}
pub(in crate::extensions::broker) fn run_direct(ready:polyglot_plan::DirectReady,handle:Arc<RunHandle>,live:impl FnMut()->bool){run_launch(Launch::Direct(ready),handle,live)}
fn run_launch(ready:Launch,handle:Arc<RunHandle>,live:impl FnMut()->bool){
    #[cfg(any(target_os="linux",target_os="macos"))]
    if posix::run(ready,handle.clone(),live).is_err(){handle.finish(if handle.cancelled(){RunPhase::Stopped}else{RunPhase::Unavailable},None);}
    #[cfg(windows)]
    if windows_task::run(ready,handle.clone(),live).is_err(){handle.finish(if handle.cancelled(){RunPhase::Stopped}else{RunPhase::Unavailable},None);}
    #[cfg(not(any(target_os="linux",target_os="macos",windows)))]
    {let _=(ready,live);handle.finish(RunPhase::Unavailable,None);}
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn capped_plain_output_and_terminal_status(){
        let run=RunHandle::new();
        run.append(b"hello\x1b[31m\n");
        run.append(&vec![b'x';MAX_OUTPUT]);
        let status=run.status().unwrap();
        assert!(status.truncated);
        assert!(!status.output.contains('\x1b'));
        assert!(status.output.len()<=MAX_OUTPUT);
        assert!(!run.terminal());
        run.stop();assert!(run.cancelled());
        run.finish(RunPhase::Stopped,None);assert!(run.terminal());
    }
}
