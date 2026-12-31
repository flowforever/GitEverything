//! Windows direct user-level CLI child. The primary thread stays suspended
//! until a fresh kill-on-close job and actual native process owner/image
//! checks succeed. Explicit inherited handle list only; no shell/shim,
//! ambient credential environment, retry or child-process fallback.
#![cfg(windows)]
use crate::extensions::broker::{git_identity::ExactDirectory,windows_companion_identity};
use crate::extensions::broker::harness_selection::host_context::user_local::LocalAdmission;
use std::{ffi::{OsStr,OsString,c_void},fs::{self,File},io::{Read,Write},mem::{size_of,zeroed},
    os::windows::{ffi::{OsStrExt,OsStringExt},io::{OwnedHandle,AsRawHandle,FromRawHandle}},
    path::{Path,PathBuf},ptr,time::Duration};
use tokio::sync::{mpsc,oneshot};
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HANDLE,INVALID_HANDLE_VALUE,GetLastError,DuplicateHandle,WAIT_OBJECT_0,WAIT_TIMEOUT},
    Security::SECURITY_ATTRIBUTES,
    Storage::FileSystem::{CreateFileW,FILE_SHARE_READ,FILE_SHARE_WRITE,OPEN_EXISTING},
    System::{
        Pipes::CreatePipe,
        Threading::{CreateProcessW,DeleteProcThreadAttributeList,InitializeProcThreadAttributeList,
            UpdateProcThreadAttribute,ResumeThread,TerminateProcess,WaitForSingleObject,GetExitCodeProcess,
            STARTUPINFOEXW,PROCESS_INFORMATION,STARTF_USESTDHANDLES,GetCurrentProcess,
            CREATE_SUSPENDED,CREATE_NO_WINDOW,CREATE_UNICODE_ENVIRONMENT,EXTENDED_STARTUPINFO_PRESENT},
        JobObjects::{CreateJobObjectW,SetInformationJobObject,AssignProcessToJobObject,IsProcessInJob,TerminateJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION,JobObjectExtendedLimitInformation,JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            QueryInformationJobObject,JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,JobObjectBasicAccountingInformation},
    }
};
type Result<T>=std::result::Result<T,String>;
const MAX_ATTR_BYTES:usize=64*1024;
const MAX_LINE:usize=64*1024;
const HANDLE_LIST:usize=0x00020002;
// Exact documented Kernel32 ABI; no environment-supplied SystemRoot.
#[link(name="kernel32")]
unsafe extern "system"{
    fn GetSystemWindowsDirectoryW(buffer:*mut u16,size:u32)->u32;
    fn GetSystemDirectoryW(buffer:*mut u16,size:u32)->u32;
}
fn owned(h:HANDLE)->Result<OwnedHandle>{
    if h.is_null()||h==INVALID_HANDLE_VALUE{return Err("native Windows handle unavailable".into())}
    // SAFETY: handles come from successful exclusive Win32 creation only.
    Ok(unsafe{OwnedHandle::from_raw_handle(h)})
}
fn wide(v:&OsStr)->Result<Vec<u16>>{
    let mut out=v.encode_wide().collect::<Vec<_>>();
    if out.is_empty()||out.len()>32760||out.contains(&0){return Err("native Windows argument invalid".into())}
    out.push(0);Ok(out)
}
fn quote_arg(v:&OsStr)->Result<Vec<u16>>{
    let units=v.encode_wide().collect::<Vec<_>>();
    if units.is_empty()||units.contains(&0){return Err("native Windows argument invalid".into())}
    // Inverse of the standard Windows CRT argument parsing. Always quote,
    // including the exact argv0; application name is independently explicit.
    let mut result=vec![34];let mut slashes=0usize;
    for c in units{
        if c==92{slashes+=1;continue}
        if c==34{result.extend(std::iter::repeat_n(92,slashes*2+1));}
        else{result.extend(std::iter::repeat_n(92,slashes));}
        slashes=0;result.push(c);
    }
    result.extend(std::iter::repeat_n(92,slashes*2));result.push(34);Ok(result)
}
fn command_line(args:&[OsString])->Result<Vec<u16>>{
    let mut line=Vec::new();
    for (index,arg) in args.iter().enumerate(){
        if index>0{line.push(32);}
        line.extend(quote_arg(arg)?);
        if line.len()>32760{return Err("native Windows command line too long".into())}
    }
    line.push(0);Ok(line)
}
fn env_block(mut entries:Vec<(&'static str,OsString)>)->Result<Vec<u16>>{
    entries.sort_by_key(|(k,_)|k.to_ascii_uppercase());
    if entries.windows(2).any(|p|p[0].0.eq_ignore_ascii_case(p[1].0)){return Err("native Windows duplicate environment key".into())}
    let mut out=Vec::new();
    for(key,value)in entries{
        out.extend(key.encode_utf16());out.push(61);out.extend(wide(&value)?);
        if out.len()>32760{return Err("native Windows environment too long".into())}
    }
    out.push(0);Ok(out)
}
fn os_directory(get:unsafe extern "system" fn(*mut u16,u32)->u32)->Result<PathBuf>{
    let mut buffer=vec![0u16;32768];
    let n=unsafe{get(buffer.as_mut_ptr(),buffer.len() as u32)} as usize;
    if n==0||n>=buffer.len(){return Err("native Windows system directory unavailable".into())}
    let path=PathBuf::from(OsString::from_wide(&buffer[..n]));
    let held=ExactDirectory::capture(&path).map_err(|_|"native Windows system directory invalid")?;
    Ok(dunce::simplified(held.path()).to_owned())
}
fn private_subdir(root:&Path,name:&str,create:bool)->Result<PathBuf>{
    let path=root.join(name);
    if create{fs::create_dir(&path).map_err(|_|"native Windows private directory setup failed")?;}
    let held=ExactDirectory::capture(&path).map_err(|_|"native Windows private directory invalid")?;
    windows_companion_identity::verify_local_profile_owner(&held)?;
    Ok(dunce::simplified(held.path()).to_owned())
}
pub(super) struct WinEnvironment{entries:Vec<u16>,held:Vec<ExactDirectory>}
impl WinEnvironment{
    pub(super) fn verify(&self)->Result<()>{for dir in &self.held{windows_companion_identity::verify_local_profile_owner(dir)?;}Ok(())}
}
pub(super) fn environment(profile:&Path,session_dir:&Path)->Result<WinEnvironment>{
    let root=ExactDirectory::capture(session_dir).map_err(|_|"native Windows owned session directory invalid")?;
    windows_companion_identity::verify_local_profile_owner(&root)?;
    let windows=os_directory(GetSystemWindowsDirectoryW)?;
    let system=os_directory(GetSystemDirectoryW)?;
    if !system.starts_with(&windows){return Err("native Windows system directory scope invalid".into())}
    let home=private_subdir(session_dir,"home",true)?;
    let appdata=private_subdir(session_dir,"appdata",true)?;
    let local=private_subdir(session_dir,"local",true)?;
    let temp=private_subdir(session_dir,"private-scratch",true)?;
    let comspec=system.join("cmd.exe");
    let meta=fs::symlink_metadata(&comspec).map_err(|_|"native Windows system shell unavailable")?;
    use std::os::windows::fs::MetadataExt;
    if !meta.is_file()||meta.file_attributes()&0x400!=0{return Err("native Windows system shell invalid".into())}
    let path=std::env::join_paths([&system,&windows]).map_err(|_|"native Windows system path invalid")?;
    let held=std::iter::once(root).chain([&home,&appdata,&local,&temp].into_iter().map(|p|ExactDirectory::capture(p)).collect::<std::result::Result<Vec<_>,_>>().map_err(|_|"native Windows session subroot invalid")?).collect();
    let entries=env_block(vec![
        ("APPDATA",appdata.into_os_string()),("COMSPEC",comspec.into_os_string()),("HOME",home.clone().into_os_string()),
        ("LOCALAPPDATA",local.into_os_string()),("PATH",path),("PATHEXT",OsString::from(".COM;.EXE;.BAT;.CMD")),
        ("PI_CODING_AGENT_DIR",dunce::simplified(profile).as_os_str().to_owned()),("PI_OFFLINE",OsString::from("1")),
        ("SystemRoot",windows.clone().into_os_string()),("TEMP",temp.clone().into_os_string()),
        ("TERM",OsString::from("dumb")),("TMP",temp.into_os_string()),("USERPROFILE",home.into_os_string()),
        ("WINDIR",windows.into_os_string()),
    ])?;
    let result=WinEnvironment{entries,held};result.verify()?;Ok(result)
}
fn sa()->SECURITY_ATTRIBUTES{
    // Both original pipe ends are noninheritable. Only the child copies
    // below become inheritable for the immediate explicit handle list.
    SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:ptr::null_mut(),bInheritHandle:0}
}
fn pipe()->Result<(OwnedHandle,OwnedHandle)>{
    let(mut read,mut write)=(ptr::null_mut(),ptr::null_mut());
    // SAFETY: two exclusive returned handles and a valid noninheritable SA.
    if unsafe{CreatePipe(&mut read,&mut write,&sa(),0)}==0{
        if let Ok(h)=owned(read){drop(h)}
        if let Ok(h)=owned(write){drop(h)}
        return Err("native Windows pipe creation failed".into())
    }
    let read=owned(read)?;let write=owned(write)?;Ok((read,write))
}
fn inheritable_copy(original:&OwnedHandle)->Result<OwnedHandle>{
    let current=unsafe{GetCurrentProcess()};let mut copied=ptr::null_mut();
    // Actual owned handle, same process, exact rights, explicit child copy.
    // Parent pipe ends never become inheritable.
    if unsafe{DuplicateHandle(current,original.as_raw_handle(),current,&mut copied,0,1,2)}==0{
        return Err("native Windows child pipe handle unavailable".into())
    }
    owned(copied)
}
struct Attributes{storage:Vec<usize>}
impl Attributes{
    fn pointer(&mut self)->*mut c_void{self.storage.as_mut_ptr().cast()}
    fn new(handles:&[HANDLE;3])->Result<Self>{
        let mut size=0usize;
        if unsafe{InitializeProcThreadAttributeList(ptr::null_mut(),1,0,&mut size)}!=0||
            unsafe{GetLastError()}!=122||size==0||size>MAX_ATTR_BYTES{
            return Err("native Windows process attribute size invalid".into())
        }
        let mut storage=vec![0usize;size.div_ceil(size_of::<usize>())];
        if unsafe{InitializeProcThreadAttributeList(storage.as_mut_ptr().cast(),1,0,&mut size)}==0{
            return Err("native Windows process attributes unavailable".into())
        }
        let mut result=Self{storage};
        if unsafe{UpdateProcThreadAttribute(result.pointer().cast(),0,HANDLE_LIST,handles.as_ptr().cast(),size_of::<[HANDLE;3]>(),ptr::null_mut(),ptr::null_mut())}==0{
            return Err("native Windows explicit handle inheritance unavailable".into())
        }
        Ok(result)
    }
}
impl Drop for Attributes{fn drop(&mut self){unsafe{DeleteProcThreadAttributeList(self.pointer().cast())}}}
fn job()->Result<OwnedHandle>{
    let handle=owned(unsafe{CreateJobObjectW(ptr::null(),ptr::null())})?;
    let mut info:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=unsafe{zeroed()};
    info.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if unsafe{SetInformationJobObject(handle.as_raw_handle(),JobObjectExtendedLimitInformation,
        ptr::from_ref(&info).cast(),size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32)}==0{
        return Err("native Windows child job unavailable".into())
    }
    Ok(handle)
}
struct Suspended{process:Option<OwnedHandle>,thread:OwnedHandle,job:Option<OwnedHandle>}
impl Drop for Suspended{
    fn drop(&mut self){
        // Unresumed or untransferred exact native child only.
        if let Some(process)=self.process.as_ref(){let _=unsafe{TerminateProcess(process.as_raw_handle(),1)};}
    }
}
pub(super) struct WinChild{process:OwnedHandle,job:Option<OwnedHandle>}
impl WinChild{
    pub(super) fn request_shutdown(&mut self){} // stdin EOF is Pi's native shutdown
    pub(super) fn stop(&mut self){
        if let Some(job)=self.job.take(){let _=unsafe{TerminateJobObject(job.as_raw_handle(),1)};drop(job);}
    }
    pub(super) async fn finish_job(&mut self)->Result<()>{
        let Some(job)=self.job.as_ref()else{return Err("native Windows child job custody lost".into())};
        let active=|job:&OwnedHandle|->Result<u32>{
            let mut info:JOBOBJECT_BASIC_ACCOUNTING_INFORMATION=unsafe{zeroed()};
            if unsafe{QueryInformationJobObject(job.as_raw_handle(),JobObjectBasicAccountingInformation,ptr::from_mut(&mut info).cast(),size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,ptr::null_mut())}==0{
                return Err("native Windows child job accounting unavailable".into())
            }
            Ok(info.ActiveProcesses)
        };
        if active(job)?>0&&unsafe{TerminateJobObject(job.as_raw_handle(),1)}==0{return Err("native Windows child job termination unverified".into())}
        let deadline=std::time::Instant::now()+Duration::from_secs(2);
        while active(job)?>0{
            if std::time::Instant::now()>=deadline{return Err("native Windows child job cleanup pending".into())}
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        self.job.take();Ok(())
    }
    pub(super) async fn wait_success(&mut self)->Result<bool>{
        loop{
            match unsafe{WaitForSingleObject(self.process.as_raw_handle(),0)}{
                WAIT_OBJECT_0=>{
                    let mut code=0u32;
                    if unsafe{GetExitCodeProcess(self.process.as_raw_handle(),&mut code)}==0{return Err("native Windows child status unavailable".into())}
                    return Ok(code==0)
                },
                WAIT_TIMEOUT=>tokio::time::sleep(Duration::from_millis(20)).await,
                _=>return Err("native Windows child wait failed".into()),
            }
        }
    }
}
impl Drop for WinChild{fn drop(&mut self){self.stop();}}
struct WriteRequest{bytes:Vec<u8>,done:oneshot::Sender<Result<()>>}
pub(super) struct WinInput(mpsc::Sender<WriteRequest>);
impl WinInput{
    pub(super) async fn write(&mut self,bytes:Vec<u8>)->Result<()>{
        let(done,rx)=oneshot::channel();
        self.0.send(WriteRequest{bytes,done}).await.map_err(|_|"native Windows child pipe closed")?;
        rx.await.map_err(|_|"native Windows child pipe closed")?
    }
}
pub(super) struct WinOutput(mpsc::Receiver<Result<Vec<u8>>>);
impl WinOutput{
    pub(super) async fn read(&mut self)->Result<Option<Vec<u8>>>{
        self.0.recv().await.transpose()
    }
}
fn writer(handle:OwnedHandle)->Result<WinInput>{
    let(mut file, (tx,mut rx))=(File::from(handle),mpsc::channel::<WriteRequest>(1));
    let _worker=std::thread::Builder::new().name("ge-local-pi-input".into()).spawn(move||{
        while let Some(request)=rx.blocking_recv(){
            let result=if request.bytes.is_empty()||request.bytes.len()>MAX_LINE{Err("native Windows child request invalid".into())}
                else{file.write_all(&request.bytes).map_err(|_|"native Windows child write failed".into())};
            let failed=result.is_err();let _=request.done.send(result);if failed{break}
        }
    }).map_err(|_|"native Windows pipe writer unavailable")?;
    Ok(WinInput(tx))
}
fn reader(handle:OwnedHandle)->Result<WinOutput>{
    let(mut file,(tx,rx))=(File::from(handle),mpsc::channel::<Result<Vec<u8>>>(2));
    let _worker=std::thread::Builder::new().name("ge-local-pi-output".into()).spawn(move||{
        let mut buf=[0u8;4096];
        loop{
            match file.read(&mut buf){
                Ok(0)=>break,
                Ok(n)=>if tx.blocking_send(Ok(buf[..n].to_vec())).is_err(){break},
                Err(_)=>{let _=tx.blocking_send(Err("native Windows child read failed".into()));break}
            }
        }
    }).map_err(|_|"native Windows pipe reader unavailable")?;
    Ok(WinOutput(rx))
}
pub(super) fn spawn(admission:&LocalAdmission,window:&WebviewWindow,session_dir:&Path,system_env:&WinEnvironment,version:bool,bridge:Option<&Path>)->Result<(WinChild,WinInput,WinOutput)>{
    let exe=admission.executable();
    let entry=admission.entrypoint().ok_or("local Pi entrypoint missing")?;
    let profile=admission.profile().ok_or("local Pi profile missing")?;
    system_env.verify()?;
    let path=dunce::simplified(exe);
    let mut args=vec![path.as_os_str().to_owned(),dunce::simplified(entry).as_os_str().to_owned(),
        OsString::from("--agent-dir"),dunce::simplified(profile).as_os_str().to_owned(),OsString::from("--no-approve"),OsString::from("--offline")];
    if bridge.is_some()&&(version||!admission.repo_context()||admission.coding_tools()){
        return Err("native Pi bridge launch scope invalid".into())
    }
    if !version&&admission.repo_context()!=bridge.is_some(){return Err("native Pi bridge launch scope missing".into())}
    if version{args.push("--version".into());}
    else{
        args.extend(["--mode","rpc","--session-dir"].into_iter().map(OsString::from));
        args.push(dunce::simplified(session_dir).as_os_str().to_owned());
        args.extend(["--no-session","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"].into_iter().map(OsString::from));
        if !admission.coding_tools(){args.push("--no-tools".into());}
        if let Some(module)=bridge{
            if !module.is_absolute()||!module.starts_with(session_dir)||module.components().any(|c|matches!(c,std::path::Component::ParentDir|std::path::Component::CurDir)){
                return Err("native Pi bridge module outside private session".into())
            }
            args.push("--extension".into());
            args.push(dunce::simplified(module).as_os_str().to_owned());
        }
    }
    let app=wide(path.as_os_str())?;let cwd=wide(dunce::simplified(admission.checkout()).as_os_str())?;
    let mut line=command_line(&args)?;
    let (child_read_original,parent_write)=pipe()?;let(parent_read,child_write_original)=pipe()?;
    let null=wide(OsStr::new("NUL"))?;
    let stderr_original=owned(unsafe{CreateFileW(null.as_ptr(),0x40000000,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa(),OPEN_EXISTING,0,ptr::null_mut())})?;
    let job=job()?;
    let child_read=inheritable_copy(&child_read_original)?;let child_write=inheritable_copy(&child_write_original)?;
    let stderr=inheritable_copy(&stderr_original)?;
    drop(child_read_original);drop(child_write_original);drop(stderr_original);
    let handles=[child_read.as_raw_handle(),child_write.as_raw_handle(),stderr.as_raw_handle()];
    let mut attr=Attributes::new(&handles)?;
    let mut start:STARTUPINFOEXW=unsafe{zeroed()};
    start.StartupInfo.cb=size_of::<STARTUPINFOEXW>() as u32;
    start.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    start.StartupInfo.hStdInput=handles[0];start.StartupInfo.hStdOutput=handles[1];start.StartupInfo.hStdError=handles[2];
    start.lpAttributeList=attr.pointer().cast();
    let mut process:PROCESS_INFORMATION=unsafe{zeroed()};
    let flags=CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT;
    // SAFETY: explicit exact application, mutable NUL-terminated command
    // line, strict private environment block, exact cwd and only 3 inherited
    // pipe/NUL handles. No shell or process is resumed yet.
    if unsafe{CreateProcessW(app.as_ptr(),line.as_mut_ptr(),ptr::null(),ptr::null(),1,flags,
        system_env.entries.as_ptr().cast(),cwd.as_ptr(),&start.StartupInfo,&mut process)}==0{
        return Err("native Windows suspended child creation failed".into())
    }
    // Immediately close temporary inheritable copies after CreateProcessW.
    // Unrelated parent pipe handles never had inheritable bits.
    drop(child_read);drop(child_write);drop(stderr);drop(attr);
    let process_handle=owned(process.hProcess)?;
    let thread=match owned(process.hThread){Ok(h)=>h,Err(e)=>{let _=unsafe{TerminateProcess(process_handle.as_raw_handle(),1)};return Err(e)}};
    let mut pending=Suspended{process:Some(process_handle),thread,job:Some(job)};
    let child=pending.process.as_ref().ok_or("native Windows child handle missing")?;
    let job=pending.job.as_ref().ok_or("native Windows child job missing")?;
    let mut member=0i32;
    if unsafe{AssignProcessToJobObject(job.as_raw_handle(),child.as_raw_handle())}==0||
        unsafe{IsProcessInJob(child.as_raw_handle(),job.as_raw_handle(),&mut member)}==0||member==0{
        return Err("native Windows suspended child job assignment failed".into())
    }
    windows_companion_identity::verify_local_child_process(child,process.dwProcessId,exe)?;
    // Parent pipe workers start before resume; on any failure pending Drop
    // terminates the actual suspended process, never running unowned code.
    let input=writer(parent_write)?;let output=reader(parent_read)?;
    if !admission.current(window)||unsafe{ResumeThread(pending.thread.as_raw_handle())}!=1{
        return Err("native Windows child resume denied".into())
    }
    let child=WinChild{process:pending.process.take().ok_or("native Windows child handle missing")?,job:pending.job.take()};
    Ok((child,input,output))
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn exact_windows_native_command_line_quotes_space_and_trailing_backslash(){
        let v=quote_arg(OsStr::new("C:\\a b\\")).unwrap();
        assert_eq!(String::from_utf16(&v).unwrap(),"\"C:\\a b\\\\\"");
        assert_eq!(String::from_utf16(&quote_arg(OsStr::new("a\"b")).unwrap()).unwrap(),"\"a\\\"b\"");
    }
}
