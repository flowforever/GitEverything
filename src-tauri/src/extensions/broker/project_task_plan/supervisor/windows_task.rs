//! Core-owned direct Windows Node task. Private child handles only; no Pi
//! transport/agent authority. Exact user-approved Node and JS argv from the
//! one-use task plan. Suspended child cannot run until job, identity and native
//! liveness have been verified. No late assignment or shell wrapper.
use super::*;
use crate::extensions::broker::windows_companion_identity;
use std::{ffi::{OsStr,c_void},fs::{self,File,OpenOptions},mem::{size_of,zeroed},ptr,
    os::windows::{ffi::{OsStrExt,OsStringExt},fs::MetadataExt,io::{AsRawHandle,FromRawHandle,OwnedHandle}},
    io::Read,thread};
use windows_sys::Win32::{
    Foundation::{HANDLE,INVALID_HANDLE_VALUE,GetLastError,DuplicateHandle,WAIT_OBJECT_0,WAIT_TIMEOUT},
    Security::SECURITY_ATTRIBUTES,
    Storage::FileSystem::{CreateFileW,FILE_SHARE_READ,FILE_SHARE_WRITE,OPEN_EXISTING},
    System::{
        Pipes::{CreatePipe,PeekNamedPipe},
        Threading::{CreateProcessW,DeleteProcThreadAttributeList,InitializeProcThreadAttributeList,
            UpdateProcThreadAttribute,ResumeThread,TerminateProcess,WaitForSingleObject,GetExitCodeProcess,
            STARTUPINFOEXW,PROCESS_INFORMATION,STARTF_USESTDHANDLES,GetCurrentProcess,
            CREATE_SUSPENDED,CREATE_NO_WINDOW,CREATE_UNICODE_ENVIRONMENT,EXTENDED_STARTUPINFO_PRESENT},
        JobObjects::{CreateJobObjectW,SetInformationJobObject,AssignProcessToJobObject,IsProcessInJob,TerminateJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION,JobObjectExtendedLimitInformation,JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            QueryInformationJobObject,JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,JobObjectBasicAccountingInformation},
    }
};
type WinResult<T>=std::result::Result<T,&'static str>;
const MAX_ATTR_BYTES:usize=64*1024;
const HANDLE_LIST:usize=0x00020002;
#[link(name="kernel32")]
unsafe extern "system"{
    fn GetSystemWindowsDirectoryW(buffer:*mut u16,size:u32)->u32;
    fn GetSystemDirectoryW(buffer:*mut u16,size:u32)->u32;
}
fn owned(handle:HANDLE)->WinResult<OwnedHandle>{
    if handle.is_null()||handle==INVALID_HANDLE_VALUE{return Err("native Windows handle unavailable");}
    Ok(unsafe{OwnedHandle::from_raw_handle(handle)})
}
fn wide(value:&OsStr)->WinResult<Vec<u16>>{
    let mut units=value.encode_wide().collect::<Vec<_>>();
    if units.is_empty()||units.len()>32760||units.contains(&0){return Err("invalid Windows task argument");}
    units.push(0);Ok(units)
}
fn quote_arg(value:&OsStr)->WinResult<Vec<u16>>{
    let units=value.encode_wide().collect::<Vec<_>>();
    if units.is_empty()||units.contains(&0){return Err("invalid Windows task argument");}
    // Exact inverse of CRT argv parsing; this is not cmd.exe escaping.
    let mut out=vec![34];let mut slashes=0usize;
    for unit in units{
        if unit==92{slashes+=1;continue;}
        if unit==34{out.extend(std::iter::repeat_n(92,slashes*2+1));}
        else{out.extend(std::iter::repeat_n(92,slashes));}
        slashes=0;out.push(unit);
    }
    out.extend(std::iter::repeat_n(92,slashes*2));out.push(34);Ok(out)
}
fn command_line(args:&[OsString])->WinResult<Vec<u16>>{
    let mut result=Vec::new();
    for (index,arg) in args.iter().enumerate(){
        if index>0{result.push(32);}
        result.extend(quote_arg(arg)?);
        if result.len()>32760{return Err("Windows task command line too long");}
    }
    result.push(0);Ok(result)
}
fn env_block(mut entries:Vec<(&'static str,OsString)>)->WinResult<Vec<u16>>{
    entries.sort_by_key(|(key,_)|key.to_ascii_uppercase());
    if entries.windows(2).any(|pair|pair[0].0.eq_ignore_ascii_case(pair[1].0)){return Err("duplicate Windows task environment");}
    let mut result=Vec::new();
    for (key,value) in entries{
        result.extend(key.encode_utf16());result.push(61);result.extend(wide(&value)?);
        if result.len()>32760{return Err("Windows task environment too large");}
    }
    result.push(0);Ok(result)
}
fn os_directory(get:unsafe extern "system" fn(*mut u16,u32)->u32)->WinResult<PathBuf>{
    let mut buf=vec![0u16;32768];let n=unsafe{get(buf.as_mut_ptr(),buf.len() as u32)} as usize;
    if n==0||n>=buf.len(){return Err("Windows system directory unavailable");}
    let path=PathBuf::from(OsString::from_wide(&buf[..n]));
    let held=ExactDirectory::capture(&path).map_err(|_|"Windows system directory invalid")?;
    Ok(dunce::simplified(held.path()).to_owned())
}
struct Environment{root:ExactDirectory,dirs:Vec<ExactDirectory>,entries:Vec<u16>,home:PathBuf,_temp:tempfile::TempDir}
impl Environment{
    fn verify(&self)->WinResult<()>{
        windows_companion_identity::verify_local_profile_owner(&self.root)?;
        for dir in &self.dirs{windows_companion_identity::verify_local_profile_owner(dir)?;}
        Ok(())
    }
    fn create(ready:&Launch)->WinResult<Self>{
        // Native known local application data profile only, no renderer/temp
        // env supplied by project. Verify account-owned DACL before use.
        let profile=dirs::data_local_dir().ok_or("Windows local profile unavailable")?;
        let profile=ExactDirectory::capture(&profile).map_err(|_|"Windows local profile invalid")?;
        windows_companion_identity::verify_local_profile_owner(&profile)?;
        let temp=tempfile::Builder::new().prefix("ge-project-task-").tempdir_in(profile.path()).map_err(|_|"private Windows task directory unavailable")?;
        let root=ExactDirectory::capture(temp.path()).map_err(|_|"private Windows task directory invalid")?;
        windows_companion_identity::verify_local_profile_owner(&root)?;
        let mut dirs=Vec::new();
        for name in ["home","appdata","local","scratch"]{
            let path=root.path().join(name);fs::create_dir(&path).map_err(|_|"private Windows task subdirectory unavailable")?;
            let held=ExactDirectory::capture(&path).map_err(|_|"private Windows task subdirectory invalid")?;
            windows_companion_identity::verify_local_profile_owner(&held)?;dirs.push(held);
        }
        let paths:Vec<_>=dirs.iter().map(|dir|dunce::simplified(dir.path()).to_owned()).collect();
        let home=&paths[0];let appdata=&paths[1];let local=&paths[2];let scratch=&paths[3];
        let windows=os_directory(GetSystemWindowsDirectoryW)?;let system=os_directory(GetSystemDirectoryW)?;
        if !system.starts_with(&windows){return Err("Windows system directory scope invalid");}
        let shell=system.join("cmd.exe");
        let metadata=fs::symlink_metadata(&shell).map_err(|_|"Windows system shell unavailable")?;
        if !metadata.is_file()||metadata.file_attributes()&0x400!=0{return Err("Windows system shell invalid");}
        let node_parent=dunce::simplified(ready.exe().parent().ok_or("Project tool install unavailable")?);
        let path=std::env::join_paths([node_parent,&system,&windows]).map_err(|_|"Windows task path invalid")?;
        let mut entries=vec![
            ("APPDATA",appdata.as_os_str().to_owned()),("LOCALAPPDATA",local.as_os_str().to_owned()),
            ("USERPROFILE",home.as_os_str().to_owned()),("HOME",home.as_os_str().to_owned()),
            ("TEMP",scratch.as_os_str().to_owned()),("TMP",scratch.as_os_str().to_owned()),
            ("SystemRoot",windows.as_os_str().to_owned()),("WINDIR",windows.as_os_str().to_owned()),
            ("COMSPEC",shell.as_os_str().to_owned()),("PATH",path),("PATHEXT",".COM;.EXE;.BAT;.CMD".into()),
            ("LANG","C.UTF-8".into()),("CI","1".into()),("NO_COLOR","1".into()),
        ];
        match ready{
            Launch::Direct(v)=>entries.extend(v.tool.env(home)),
            Launch::Node(v)=>{
                let user=home.join("npmrc-user");let global=home.join("npmrc-global");
                for path in [&user,&global]{OpenOptions::new().write(true).create_new(true).open(path).map_err(|_|"private Windows npm config unavailable")?;}
                entries.extend([("npm_config_userconfig",user.into_os_string()),("npm_config_globalconfig",global.into_os_string()),
                    ("npm_config_script_shell",shell.as_os_str().to_owned()),("npm_config_update_notifier","false".into()),
                    ("npm_config_audit","false".into()),("npm_config_fund","false".into()),("npm_config_cache",home.as_os_str().to_owned())]);
                match v.tool.manager{
                    Manager::Npm=>entries.push(("npm_config_prefix",home.as_os_str().to_owned())),
                    Manager::Pnpm=>entries.extend([("npm_config_manage_package_manager_versions","false".into()),("pnpm_config_manage_package_manager_versions","false".into()),("npm_config_package_manager_strict_version","true".into()),("pnpm_config_package_manager_strict_version","true".into()),("npm_config_verify_deps_before_run","false".into()),("pnpm_config_verify_deps_before_run","false".into()),("npm_config_offline","true".into()),("pnpm_config_offline","true".into())]),
                    Manager::Yarn=>{entries.push(("YARN_IGNORE_PATH","1".into()));if version(&v.tool.version).map_err(|_|"invalid trusted Yarn version")?==4{entries.extend([("YARN_ENABLE_NETWORK","0".into()),("YARN_ENABLE_TELEMETRY","0".into()),("YARN_GLOBAL_FOLDER",home.as_os_str().to_owned())]);}}
                }
                for (key,value) in &v.guard_env{if let Some((_,existing))=entries.iter().find(|(k,_)|k.eq_ignore_ascii_case(key)){if existing.as_os_str()!=OsStr::new(*value){return Err("conflicting Windows task guard");}}else{entries.push((*key,(*value).into()));}}
            }
        }
        let result=Self{_temp:temp,root,dirs,home:home.clone(),entries:env_block(entries)?};result.verify()?;Ok(result)
    }
}
fn sa()->SECURITY_ATTRIBUTES{
    SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:ptr::null_mut(),bInheritHandle:0}
}
fn pipe()->WinResult<(OwnedHandle,OwnedHandle)>{
    let(mut read,mut write)=(ptr::null_mut(),ptr::null_mut());
    if unsafe{CreatePipe(&mut read,&mut write,&sa(),0)}==0{
        if let Ok(h)=owned(read){drop(h);}if let Ok(h)=owned(write){drop(h);}
        return Err("Windows task pipe unavailable");
    }
    Ok((owned(read)?,owned(write)?))
}
fn inheritable_copy(original:&OwnedHandle)->WinResult<OwnedHandle>{
    let current=unsafe{GetCurrentProcess()};let mut copy=ptr::null_mut();
    if unsafe{DuplicateHandle(current,original.as_raw_handle(),current,&mut copy,0,1,2)}==0{return Err("Windows inherited task handle unavailable");}
    owned(copy)
}
struct Attributes{storage:Vec<usize>}
impl Attributes{
    fn pointer(&mut self)->*mut c_void{self.storage.as_mut_ptr().cast()}
    fn new(handles:&[HANDLE;3])->WinResult<Self>{
        let mut size=0usize;
        if unsafe{InitializeProcThreadAttributeList(ptr::null_mut(),1,0,&mut size)}!=0||
            unsafe{GetLastError()}!=122||size==0||size>MAX_ATTR_BYTES{return Err("Windows task attribute size unavailable");}
        let mut storage=vec![0usize;size.div_ceil(size_of::<usize>())];
        if unsafe{InitializeProcThreadAttributeList(storage.as_mut_ptr().cast(),1,0,&mut size)}==0{return Err("Windows task attributes unavailable");}
        let mut result=Self{storage};
        if unsafe{UpdateProcThreadAttribute(result.pointer().cast(),0,HANDLE_LIST,handles.as_ptr().cast(),size_of::<[HANDLE;3]>(),ptr::null_mut(),ptr::null_mut())}==0{
            return Err("Windows task handle list unavailable");
        }
        Ok(result)
    }
}
impl Drop for Attributes{fn drop(&mut self){unsafe{DeleteProcThreadAttributeList(self.pointer().cast());}}}
fn job()->WinResult<OwnedHandle>{
    let handle=owned(unsafe{CreateJobObjectW(ptr::null(),ptr::null())})?;
    let mut limits:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=unsafe{zeroed()};
    limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if unsafe{SetInformationJobObject(handle.as_raw_handle(),JobObjectExtendedLimitInformation,
        ptr::from_ref(&limits).cast(),size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32)}==0{
        return Err("Windows task job limit unavailable");
    }
    // Confirm exact no-breakaway kill-on-close flags, not just request success.
    let mut got:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=unsafe{zeroed()};
    if unsafe{QueryInformationJobObject(handle.as_raw_handle(),JobObjectExtendedLimitInformation,ptr::from_mut(&mut got).cast(),
        size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,ptr::null_mut())}==0||got.BasicLimitInformation.LimitFlags!=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE{
        return Err("Windows task job limit unverified");
    }
    Ok(handle)
}
struct Suspended{process:Option<OwnedHandle>,thread:OwnedHandle,job:Option<OwnedHandle>}
impl Drop for Suspended{
    fn drop(&mut self){
        if let Some(process)=self.process.as_ref(){unsafe{TerminateProcess(process.as_raw_handle(),1);}}
        // Job handle closes and kills any assigned child tree.
    }
}
struct OwnedTask{process:OwnedHandle,job:OwnedHandle,stdout:File,stderr:File}
impl OwnedTask{
    fn exit_code(&self)->WinResult<Option<u32>>{
        match unsafe{WaitForSingleObject(self.process.as_raw_handle(),0)}{
            WAIT_TIMEOUT=>Ok(None),
            WAIT_OBJECT_0=>{
                let mut code=0u32;
                if unsafe{GetExitCodeProcess(self.process.as_raw_handle(),&mut code)}==0{return Err("Windows task exit code unavailable");}
                Ok(Some(code))
            }
            _=>Err("Windows task wait unavailable"),
        }
    }
    fn active(&self)->WinResult<u32>{
        let mut info:JOBOBJECT_BASIC_ACCOUNTING_INFORMATION=unsafe{zeroed()};
        if unsafe{QueryInformationJobObject(self.job.as_raw_handle(),JobObjectBasicAccountingInformation,ptr::from_mut(&mut info).cast(),
            size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>()as u32,ptr::null_mut())}==0{return Err("Windows task job accounting unavailable");}
        Ok(info.ActiveProcesses)
    }
    fn cleanup(&self)->WinResult<()>{
        if self.active()?>0&&unsafe{TerminateJobObject(self.job.as_raw_handle(),1)}==0{return Err("Windows task job stop unavailable");}
        let deadline=Instant::now()+Duration::from_secs(2);
        while self.active()?>0{
            if Instant::now()>=deadline{return Err("Windows task job cleanup pending");}
            thread::sleep(Duration::from_millis(20));
        }
        Ok(())
    }
    fn drain(&mut self,handle:&RunHandle){
        drain(&mut self.stdout,handle);drain(&mut self.stderr,handle);
    }
}
impl Drop for OwnedTask{
    fn drop(&mut self){unsafe{TerminateJobObject(self.job.as_raw_handle(),1);}}
}
fn drain(file:&mut File,handle:&RunHandle){
    let mut buf=[0u8;8192];
    // Sole reader of private pipe; only read exact bytes currently available,
    // bounded per iteration; do not wait for child output before cancellation.
    for _ in 0..16{
        let mut available=0u32;
        if unsafe{PeekNamedPipe(file.as_raw_handle(),ptr::null_mut(),0,ptr::null_mut(),&mut available,ptr::null_mut())}==0||available==0{break;}
        let count=buf.len().min(available as usize);
        match file.read(&mut buf[..count]){Ok(0)|Err(_)=>break,Ok(n)=>handle.append(&buf[..n])}
    }
}
fn spawn(ready:&Launch,env:&Environment,mut live:impl FnMut()->bool)->WinResult<OwnedTask>{
    env.verify()?;ready.cwd().verify().map_err(|_|"Windows task cwd changed")?;
    if !live(){return Err("Windows task cancelled before spawn");}
    let exe=dunce::simplified(ready.exe());
    let mut args=vec![exe.as_os_str().to_owned()];
    match ready{
        Launch::Node(v)=>{let entry=v.argv.first().ok_or("Windows task entrypoint missing")?;if Path::new(entry)!=v.tool.entry.path.as_path(){return Err("Windows task entrypoint mismatch");}args.push(dunce::simplified(Path::new(entry)).as_os_str().to_owned());args.extend(v.argv.iter().skip(1).cloned());}
        Launch::Direct(v)=>args.extend(v.args(&env.home).map_err(|_|"JVM launcher profile unavailable")?),
    }
    let app=wide(exe.as_os_str())?;let cwd=wide(dunce::simplified(ready.cwd().path()).as_os_str())?;
    let mut line=command_line(&args)?;
    let (out,child_out_original)=pipe()?;let (err,child_err_original)=pipe()?;
    let null=wide(OsStr::new("NUL"))?;
    let input_original=owned(unsafe{CreateFileW(null.as_ptr(),0x80000000,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa(),OPEN_EXISTING,0,ptr::null_mut())})?;
    let job=job()?;
    let input=inheritable_copy(&input_original)?;let output=inheritable_copy(&child_out_original)?;let stderr=inheritable_copy(&child_err_original)?;
    drop(input_original);drop(child_out_original);drop(child_err_original);
    let handles=[input.as_raw_handle(),output.as_raw_handle(),stderr.as_raw_handle()];
    let mut attrs=Attributes::new(&handles)?;
    let mut start:STARTUPINFOEXW=unsafe{zeroed()};
    start.StartupInfo.cb=size_of::<STARTUPINFOEXW>() as u32;start.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    start.StartupInfo.hStdInput=handles[0];start.StartupInfo.hStdOutput=handles[1];start.StartupInfo.hStdError=handles[2];
    start.lpAttributeList=attrs.pointer().cast();
    let mut proc:PROCESS_INFORMATION=unsafe{zeroed()};
    let flags=CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT;
    // Application name is explicit; no cmd.exe, PATH lookup or .cmd shell
    // wrapper. CRT quoting represents only the closed plan arguments.
    if unsafe{CreateProcessW(app.as_ptr(),line.as_mut_ptr(),ptr::null(),ptr::null(),1,flags,
        env.entries.as_ptr().cast(),cwd.as_ptr(),&start.StartupInfo,&mut proc)}==0{return Err("Windows suspended task creation failed");}
    drop(input);drop(output);drop(stderr);drop(attrs);
    let process=owned(proc.hProcess)?;
    let thread=match owned(proc.hThread){Ok(v)=>v,Err(e)=>{unsafe{TerminateProcess(process.as_raw_handle(),1);}return Err(e);}};
    let mut pending=Suspended{process:Some(process),thread,job:Some(job)};
    let process=pending.process.as_ref().ok_or("Windows task child unavailable")?;
    let job=pending.job.as_ref().ok_or("Windows task job unavailable")?;
    let mut member=0;
    if unsafe{AssignProcessToJobObject(job.as_raw_handle(),process.as_raw_handle())}==0||
        unsafe{IsProcessInJob(process.as_raw_handle(),job.as_raw_handle(),&mut member)}==0||member==0{
        return Err("Windows suspended task job assignment failed");
    }
    windows_companion_identity::verify_local_child_process(process,proc.dwProcessId,ready.exe())?;
    ready.cwd().verify().map_err(|_|"Windows task cwd changed")?;env.verify()?;
    ready.verify_before_resume(&mut live).map_err(|_|"Windows task source or tool changed before resume")?;
    if !live()||unsafe{ResumeThread(pending.thread.as_raw_handle())}!=1{return Err("Windows suspended task resume denied");}
    Ok(OwnedTask{process:pending.process.take().ok_or("Windows task child unavailable")?,
        job:pending.job.take().ok_or("Windows task job unavailable")?,stdout:File::from(out),stderr:File::from(err)})
}
pub(super) fn run(ready:Launch,handle:Arc<RunHandle>,mut live:impl FnMut()->bool)->WinResult<()>{
    let env=Environment::create(&ready)?;
    let mut child=spawn(&ready,&env,||live()&&!handle.cancelled())?;
    handle.finish(RunPhase::Running,None);
    let deadline=Instant::now()+MAX_RUN;
    let (stopped,code)=loop{
        child.drain(&handle);
        if handle.cancelled()||!live()||Instant::now()>=deadline{break (true,None);}
        if let Some(code)=child.exit_code()?{break (false,Some(code));}
        thread::sleep(Duration::from_millis(25));
    };
    child.cleanup()?;child.drain(&handle);
    let phase=if stopped{RunPhase::Stopped}else if code==Some(0){RunPhase::Succeeded}else{RunPhase::Failed};
    handle.finish(phase,code.and_then(|c|i32::try_from(c).ok()));
    Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn quoting_preserves_spaces_quotes_and_trailing_slashes(){
        assert_eq!(String::from_utf16(&quote_arg(OsStr::new("C:\\a b\\")).unwrap()).unwrap(),"\"C:\\a b\\\\\"");
        assert_eq!(String::from_utf16(&quote_arg(OsStr::new("a\"b")).unwrap()).unwrap(),"\"a\\\"b\"");
        assert_eq!(String::from_utf16(&quote_arg(OsStr::new("a & b")).unwrap()).unwrap(),"\"a & b\"");
    }
    #[test]
    fn env_is_case_insensitive_unique_and_double_nul_terminated(){
        assert!(env_block(vec![("PATH","one".into()),("Path","two".into())]).is_err());
        let value=env_block(vec![("WINDIR","os".into()),("HOME","private".into())]).unwrap();
        assert_eq!(&value[value.len()-2..],&[0,0]);
        assert_eq!(String::from_utf16(&value).unwrap(),"HOME=private\0WINDIR=os\0\0");
    }
    #[test]
    fn windows_suspended_fixture_child(){
        if std::env::var_os("GE_WINDOWS_TASK_FIXTURE_CHILD").is_some(){thread::sleep(Duration::from_secs(20));}
    }
    #[test]
    fn suspended_job_assign_resume_and_stop_exact_owned_fixture(){
        // Synthetic test-only current Rust binary, never a repo executable.
        // Exercise kernel job membership before ResumeThread, exact process
        // wait and Stop; no product admission bypass is compiled outside test.
        let exe=std::env::current_exe().unwrap();
        let exe=dunce::simplified(&exe);
        let module=module_path!().split_once("::").unwrap().1;
        let fixture=format!("{module}::windows_suspended_fixture_child");
        let args=vec![exe.as_os_str().to_owned(),"--exact".into(),fixture.clone().into()];
        let mut line=command_line(&args).unwrap();let app=wide(exe.as_os_str()).unwrap();
        let cwd=wide(exe.parent().unwrap().as_os_str()).unwrap();
        let windows=os_directory(GetSystemWindowsDirectoryW).unwrap();
        let system=os_directory(GetSystemDirectoryW).unwrap();
        let env=env_block(vec![("GE_WINDOWS_TASK_FIXTURE_CHILD","1".into()),
            ("SystemRoot",windows.as_os_str().to_owned()),("WINDIR",windows.as_os_str().to_owned()),
            ("PATH",std::env::join_paths([&system,&windows]).unwrap())]).unwrap();
        let job=job().unwrap();
        let mut start:STARTUPINFOEXW=unsafe{zeroed()};start.StartupInfo.cb=std::mem::size_of_val(&start.StartupInfo) as u32;
        let mut proc:PROCESS_INFORMATION=unsafe{zeroed()};
        assert_ne!(unsafe{CreateProcessW(app.as_ptr(),line.as_mut_ptr(),ptr::null(),ptr::null(),0,
            CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT,env.as_ptr().cast(),cwd.as_ptr(),
            &start.StartupInfo,&mut proc)},0);
        let mut pending=Suspended{process:Some(owned(proc.hProcess).unwrap()),thread:owned(proc.hThread).unwrap(),job:Some(job)};
        let process=pending.process.as_ref().unwrap();let job=pending.job.as_ref().unwrap();
        let mut member=0;
        assert_ne!(unsafe{AssignProcessToJobObject(job.as_raw_handle(),process.as_raw_handle())},0);
        assert_ne!(unsafe{IsProcessInJob(process.as_raw_handle(),job.as_raw_handle(),&mut member)},0);
        assert_ne!(member,0);
        assert_eq!(unsafe{ResumeThread(pending.thread.as_raw_handle())},1);
        assert_eq!(unsafe{WaitForSingleObject(process.as_raw_handle(),0)},WAIT_TIMEOUT);
        struct Sibling(std::process::Child);
        impl Drop for Sibling{fn drop(&mut self){let _=self.0.kill();let _=self.0.wait();}}
        let mut sibling=Sibling(std::process::Command::new(exe).args(["--exact",fixture.as_str()])
            .env("GE_WINDOWS_TASK_FIXTURE_CHILD","1").spawn().unwrap());
        assert_ne!(unsafe{TerminateJobObject(job.as_raw_handle(),1)},0);
        assert_eq!(unsafe{WaitForSingleObject(process.as_raw_handle(),2000)},WAIT_OBJECT_0);
        assert!(sibling.0.try_wait().unwrap().is_none());
        // Dispose exactly the test child and its private group; guard handles
        // any early assertion failure.
        pending.process.take();pending.job.take();
    }

    #[test]
    fn real_fresh_job_has_exact_kill_on_close_limit(){
        let job=job().unwrap();
        let mut info:JOBOBJECT_BASIC_ACCOUNTING_INFORMATION=unsafe{zeroed()};
        assert_ne!(unsafe{QueryInformationJobObject(job.as_raw_handle(),JobObjectBasicAccountingInformation,
            ptr::from_mut(&mut info).cast(),size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,ptr::null_mut())},0);
        assert_eq!(info.ActiveProcesses,0);
    }
}
