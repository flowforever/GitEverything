//! Private Windows Worker containment primitives. An exact unnamed Job with
//! kill-on-close and no breakaway is not AppContainer access isolation. Both
//! must be established atomically at process creation, validated on the
//! actual suspended token, and coupled to an independent installed image,
//! source lock, publisher trust and owner lease before ResumeThread.
//! No profile creation, broad ACL grant, arbitrary handles/path or production
//! activation constructor is added.
use std::{ffi::c_void,mem::{size_of,zeroed},ptr::{null,null_mut},os::windows::io::{OwnedHandle,AsRawHandle,FromRawHandle}};
use windows_sys::Win32::{
    Foundation::{HANDLE,ERROR_INSUFFICIENT_BUFFER,GetLastError,GetHandleInformation,HANDLE_FLAG_INHERIT,WAIT_OBJECT_0,WAIT_TIMEOUT},
    Security::{SECURITY_CAPABILITIES,PSID,IsValidSid,EqualSid,GetTokenInformation,TokenIsAppContainer,TokenIsLessPrivilegedAppContainer,TokenAppContainerSid,TokenCapabilities,TOKEN_APPCONTAINER_INFORMATION,TOKEN_QUERY},
    System::{
        JobObjects::{CreateJobObjectW,SetInformationJobObject,QueryInformationJobObject,JobObjectExtendedLimitInformation,JobObjectBasicAccountingInformation,JOBOBJECT_EXTENDED_LIMIT_INFORMATION,JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,JOB_OBJECT_LIMIT_ACTIVE_PROCESS,JOB_OBJECT_LIMIT_PROCESS_MEMORY,JOB_OBJECT_LIMIT_JOB_MEMORY,JOB_OBJECT_LIMIT_PROCESS_TIME,IsProcessInJob,TerminateJobObject},
        Threading::{InitializeProcThreadAttributeList,UpdateProcThreadAttribute,DeleteProcThreadAttributeList,LPPROC_THREAD_ATTRIBUTE_LIST,PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY,PROC_THREAD_ATTRIBUTE_JOB_LIST,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,OpenProcessToken,CreateProcessW,STARTUPINFOEXW,PROCESS_INFORMATION,STARTF_USESTDHANDLES,CREATE_SUSPENDED,EXTENDED_STARTUPINFO_PRESENT,CREATE_NO_WINDOW,CREATE_UNICODE_ENVIRONMENT,WaitForSingleObject},
    },
};
mod dedicated_pipes;
const MEMORY:usize=512*1024*1024; // committed job memory, not a claim of actual Worker RSS
const CPU_100NS:i64=50_000_000;
// The actual standalone Worker main accepts exactly this single protocol flag.
fn worker_command_line()->Vec<u16>{"ge-plugin-host --worker-v1\0".encode_utf16().collect()}
const MAX_ATTRIBUTE_BYTES:usize=64*1024;
const MAX_TOKEN_BYTES:usize=64*1024;
// PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT from Windows SDK
// winbase.h; enables LPAC policy. The actual token must independently say LPAC.
const ALL_PACKAGES_OPT_OUT:u32=1;
const LIMITS:u32=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE|JOB_OBJECT_LIMIT_ACTIVE_PROCESS|
    JOB_OBJECT_LIMIT_PROCESS_MEMORY|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_PROCESS_TIME;
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum Error{Kernel,Identity,Unsupported}
type Result<T>=std::result::Result<T,Error>;
fn own(h:HANDLE)->Result<OwnedHandle>{if h.is_null(){Err(Error::Kernel)}else{Ok(unsafe{OwnedHandle::from_raw_handle(h)})}}
fn inheritable(h:HANDLE)->Result<bool>{let mut f=0u32;if unsafe{GetHandleInformation(h,&mut f)}==0{Err(Error::Kernel)}else{Ok(f&HANDLE_FLAG_INHERIT!=0)}}

#[must_use="the unnamed exact Job must remain owned through child cleanup"]
pub(super) struct Job{handle:OwnedHandle}
impl Job{
    pub(super) fn create()->Result<Self>{
        // Null security/name means a fresh unnamed, noninheritable kernel Job.
        let h=own(unsafe{CreateJobObjectW(null(),null())})?;
        if inheritable(h.as_raw_handle())?{return Err(Error::Identity);}
        let mut info:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=unsafe{zeroed()};
        info.BasicLimitInformation.LimitFlags=LIMITS;info.BasicLimitInformation.ActiveProcessLimit=1;
        info.BasicLimitInformation.PerProcessUserTimeLimit=CPU_100NS;info.ProcessMemoryLimit=MEMORY;info.JobMemoryLimit=MEMORY;
        if unsafe{SetInformationJobObject(h.as_raw_handle(),JobObjectExtendedLimitInformation,(&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32)}==0{return Err(Error::Kernel);}
        let j=Self{handle:h};j.verify_limits()?;Ok(j)
    }
    fn verify_limits(&self)->Result<()>{
        let mut info:JOBOBJECT_EXTENDED_LIMIT_INFORMATION=unsafe{zeroed()};let mut bytes=0u32;
        if unsafe{QueryInformationJobObject(self.handle.as_raw_handle(),JobObjectExtendedLimitInformation,(&mut info as *mut JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,&mut bytes)}==0{return Err(Error::Kernel);}
        if bytes as usize!=size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>()||info.BasicLimitInformation.LimitFlags!=LIMITS||
            info.BasicLimitInformation.ActiveProcessLimit!=1||info.BasicLimitInformation.PerProcessUserTimeLimit!=CPU_100NS||
            info.ProcessMemoryLimit!=MEMORY||info.JobMemoryLimit!=MEMORY||inheritable(self.handle.as_raw_handle())?{return Err(Error::Identity);}
        Ok(())
    }
    fn active(&self)->Result<u32>{
        let mut out:JOBOBJECT_BASIC_ACCOUNTING_INFORMATION=unsafe{zeroed()};let mut bytes=0u32;
        if unsafe{QueryInformationJobObject(self.handle.as_raw_handle(),JobObjectBasicAccountingInformation,(&mut out as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(),size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,&mut bytes)}==0||bytes as usize!=size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>(){return Err(Error::Kernel);}
        Ok(out.ActiveProcesses)
    }
    // No disarm, detach or raw public Job handle. Close of the last owned
    // handle kills all processes associated with this exact Job; do not
    // turn termination-request success into a process-exit proof.
    fn terminate(&self)->Result<()>{if unsafe{TerminateJobObject(self.handle.as_raw_handle(),1)}==0{Err(Error::Kernel)}else{Ok(())}}
}
// Production profile/SID and launch handoff remain sealed. The actual
// source-pinned per-user profile and narrow read-only executable ACL are
// independently established by installation, never arbitrary renderer input.
enum MissingInstalledProfileAuthority{}
struct ProfilePin{sid:PSID,_installed:MissingInstalledProfileAuthority}
enum MissingImageAndOwnerAuthority{}
struct ExactSuspendedWorker{process:OwnedHandle,_primary_thread:OwnedHandle}
// Exact publisher-signed image plus immutable path resolver. Production
// issuance requires held non-reparse no-write/no-delete path-component locks,
// exact Authenticode publisher, signed installed deployment and owner lease.
// No public/renderer path or raw handle can construct this type.
struct LockedImage{application:Vec<u16>,directory:Vec<u16>,_pin:MissingImageAndOwnerAuthority}
struct StdioPin{pipes:dedicated_pipes::DedicatedPipeSet}

// Backing values are boxed and remain at stable addresses until Delete.
struct Attributes<'a>{
    _storage:Vec<usize>,list:LPPROC_THREAD_ATTRIBUTE_LIST,
    _job:Box<[HANDLE;1]>,_stdio:Box<[HANDLE;3]>,_caps:Box<SECURITY_CAPABILITIES>,_lpac:Box<u32>,
    _pins:std::marker::PhantomData<&'a (Job,ProfilePin,StdioPin)>,
}
impl Drop for Attributes<'_>{fn drop(&mut self){unsafe{DeleteProcThreadAttributeList(self.list)};}}
fn attr(list:LPPROC_THREAD_ATTRIBUTE_LIST,id:usize,value:*const c_void,bytes:usize)->Result<()>{
    if unsafe{UpdateProcThreadAttribute(list,0,id,value,bytes,null_mut(),null())}==0{Err(Error::Unsupported)}else{Ok(())}
}
impl<'a> Attributes<'a>{
    fn create(job:&'a Job,profile:&'a ProfilePin,stdio:&'a StdioPin)->Result<Self>{
        job.verify_limits()?;if job.active()?!=0{return Err(Error::Identity);}
        if profile.sid.is_null()||unsafe{IsValidSid(profile.sid)}==0{return Err(Error::Identity);}
        let handles=stdio.pipes.child_handles()?;
        Self::prepare(job,profile.sid,handles)
    }
    // On the dedicated launcher only. Actual CreateProcessW must use
    // CREATE_SUSPENDED|EXTENDED_STARTUPINFO_PRESENT, exact held image path and
    // explicit empty environment; no fallback to post-start Job assignment.
    fn prepare(job:&Job,sid:PSID,handles:[HANDLE;3])->Result<Self>{
        if handles.iter().any(|h|h.is_null()||*h==job.handle.as_raw_handle())||
            handles[0]==handles[1]||handles[0]==handles[2]||handles[1]==handles[2]{return Err(Error::Identity);}
        for h in handles{if !inheritable(h)?{return Err(Error::Identity);}}
        let jobs=Box::new([job.handle.as_raw_handle()]);let stdio=Box::new(handles);
        let caps=Box::new(SECURITY_CAPABILITIES{AppContainerSid:sid,Capabilities:null_mut(),CapabilityCount:0,Reserved:0});
        let lpac=Box::new(ALL_PACKAGES_OPT_OUT);let mut bytes=0usize;
        let rc=unsafe{InitializeProcThreadAttributeList(null_mut(),4,0,&mut bytes)};
        if rc!=0||unsafe{GetLastError()}!=ERROR_INSUFFICIENT_BUFFER||bytes==0||bytes>MAX_ATTRIBUTE_BYTES{return Err(Error::Unsupported);}
        let mut storage=vec![0usize;bytes.div_ceil(size_of::<usize>())];let list=storage.as_mut_ptr().cast();
        if unsafe{InitializeProcThreadAttributeList(list,4,0,&mut bytes)}==0{return Err(Error::Unsupported);}
        let result=Self{_storage:storage,list,_job:jobs,_stdio:stdio,_caps:caps,_lpac:lpac,_pins:std::marker::PhantomData};
        attr(list,PROC_THREAD_ATTRIBUTE_JOB_LIST as usize,result._job.as_ptr().cast(),size_of::<HANDLE>())?;
        attr(list,PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize,result._stdio.as_ptr().cast(),3*size_of::<HANDLE>())?;
        attr(list,PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES as usize,(&*result._caps as *const SECURITY_CAPABILITIES).cast(),size_of::<SECURITY_CAPABILITIES>())?;
        attr(list,PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY as usize,(&*result._lpac as *const u32).cast(),size_of::<u32>())?;
        Ok(result)
    }
}
fn token_info(token:HANDLE,class:i32)->Result<(Vec<usize>,usize)>{
    let mut bytes=0u32;
    if unsafe{GetTokenInformation(token,class,null_mut(),0,&mut bytes)}!=0||unsafe{GetLastError()}!=ERROR_INSUFFICIENT_BUFFER||bytes==0||bytes as usize>MAX_TOKEN_BYTES{return Err(Error::Kernel);}
    let mut buffer=vec![0usize;(bytes as usize).div_ceil(size_of::<usize>())];let mut got=0u32;
    if unsafe{GetTokenInformation(token,class,buffer.as_mut_ptr().cast(),bytes,&mut got)}==0||got==0||got>bytes{return Err(Error::Kernel);}
    Ok((buffer,got as usize))
}
fn token_bool(token:HANDLE,class:i32)->Result<bool>{
    let (b,n)=token_info(token,class)?;if n!=size_of::<u32>(){return Err(Error::Identity);}
    match unsafe{b.as_ptr().cast::<u32>().read_unaligned()}{0=>Ok(false),1=>Ok(true),_=>Err(Error::Identity)}
}
fn verify_suspended(job:&Job,profile:&ProfilePin,worker:&ExactSuspendedWorker)->Result<()>{
    // The actual process identity is the held creation handle, not a PID
    // reopened by the caller. Only a separate exact launch owner can create it.
    let process=worker.process.as_raw_handle();job.verify_limits()?;
    let mut member=0;
    if unsafe{IsProcessInJob(process,job.handle.as_raw_handle(),&mut member)}==0||member!=1||job.active()?!=1{return Err(Error::Identity);}
    let mut t=null_mut();
    if unsafe{OpenProcessToken(process,TOKEN_QUERY,&mut t)}==0{return Err(Error::Kernel);}
    let token=own(t)?;
    if !token_bool(token.as_raw_handle(),TokenIsAppContainer)?||!token_bool(token.as_raw_handle(),TokenIsLessPrivilegedAppContainer)?{return Err(Error::Identity);}
    let (caps,n)=token_info(token.as_raw_handle(),TokenCapabilities)?;
    // TOKEN_GROUPS GroupCount is the first DWORD. No capabilities means
    // no internetClient/privateNetworkClientServer or arbitrary SID grants.
    if n<size_of::<u32>()||unsafe{caps.as_ptr().cast::<u32>().read_unaligned()}!=0{return Err(Error::Identity);}
    let (sidbuf,n)=token_info(token.as_raw_handle(),TokenAppContainerSid)?;
    if n<size_of::<TOKEN_APPCONTAINER_INFORMATION>(){return Err(Error::Identity);}
    let sid=unsafe{sidbuf.as_ptr().cast::<TOKEN_APPCONTAINER_INFORMATION>().read_unaligned()}.TokenAppContainer;
    // Kernel pointer must lie within this exact returned buffer before API
    // consumption. SID header is 8 bytes and subauthority count is bounded.
    let start=sidbuf.as_ptr() as usize;let end=start.checked_add(n).ok_or(Error::Identity)?;
    let p=sid as usize;if p<start||p.checked_add(8).ok_or(Error::Identity)?>end{return Err(Error::Identity);}
    let count=unsafe{(p as *const u8).add(1).read()} as usize;
    if count>15||p.checked_add(8+4*count).ok_or(Error::Identity)?>end||unsafe{IsValidSid(sid)}==0||unsafe{EqualSid(sid,profile.sid)}==0{return Err(Error::Identity);}
    Ok(())
}
/// Held suspended process transaction. Both validated and denied variants
/// own the exact creation handles and unnamed Job. No ResumeThread API until
/// the current owner lease and source/image revalidation are implemented.
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
enum SuspendedState{Verified,Denied,TerminationRequested,Terminal}
#[must_use="keep the exact Windows job and process through terminal cleanup"]
struct SuspendedOwner{job:Job,worker:ExactSuspendedWorker,state:SuspendedState}
impl SuspendedOwner{
    fn terminate_and_check(&mut self,budget_ms:u32)->Result<bool>{
        if budget_ms==0||budget_ms>250{return Err(Error::Identity);}
        if matches!(self.state,SuspendedState::Verified|SuspendedState::Denied){
            // Retirement precedes the actual termination request; even failure
            // cannot turn this owner back into a verified launch candidate.
            self.state=SuspendedState::Denied;
            self.job.terminate()?;
            self.state=SuspendedState::TerminationRequested;
        }
        // Do not repeat the termination request after acknowledged success.
        // WAIT_FAILED (or any unexpected result) is not an ordinary timeout.
        self.job.verify_limits()?;
        match unsafe{WaitForSingleObject(self.worker.process.as_raw_handle(),budget_ms)}{
            WAIT_OBJECT_0=>match self.job.active()?{
                0=>{self.state=SuspendedState::Terminal;Ok(true)},
                1=>Ok(false),
                _=>Err(Error::Identity),
            },
            WAIT_TIMEOUT=>Ok(false),
            _=>Err(Error::Kernel),
        }
    }
}
/// Concrete fixed creation mechanics, intentionally no production caller.
/// Job list association and LPAC token are created atomically, never a race
/// where the untrusted process starts before being assigned to its Job.
fn create_suspended(job:Job,profile:&ProfilePin,stdio:&StdioPin,image:&LockedImage)->Result<SuspendedOwner>{
    let exact_path=|p:&[u16]|p.len()>1&&p.len()<=32768&&p.last()==Some(&0)&&!p[..p.len()-1].contains(&0);
    if !exact_path(&image.application)||!exact_path(&image.directory){return Err(Error::Identity);}
    let attrs=Attributes::create(&job,profile,stdio)?;
    let mut start:STARTUPINFOEXW=unsafe{zeroed()};
    start.StartupInfo.cb=size_of::<STARTUPINFOEXW>() as u32;start.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    let handles=stdio.pipes.child_handles()?;
    start.StartupInfo.hStdInput=handles[0];start.StartupInfo.hStdOutput=handles[1];start.StartupInfo.hStdError=handles[2];start.lpAttributeList=attrs.list;
    let mut command=worker_command_line();
    let mut env=[0u16;2];let mut pi:PROCESS_INFORMATION=unsafe{zeroed()};
    if unsafe{CreateProcessW(image.application.as_ptr(),command.as_mut_ptr(),null(),null(),1,
        CREATE_SUSPENDED|EXTENDED_STARTUPINFO_PRESENT|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT,
        env.as_mut_ptr().cast(),image.directory.as_ptr(),&start.StartupInfo,&mut pi)}==0{return Err(Error::Kernel);}
    drop(attrs);
    // All successful returned native handles are owned immediately;
    // invalid creation metadata terminates the exact job without fallback.
    let proc=own(pi.hProcess);let thread=own(pi.hThread);
    let (Ok(process),Ok(primary_thread))=(proc,thread) else{let _=job.terminate();return Err(Error::Identity);};
    let worker=ExactSuspendedWorker{process,_primary_thread:primary_thread};
    let state=if verify_suspended(&job,profile,&worker).is_ok(){SuspendedState::Verified}else{SuspendedState::Denied};
    let mut owner=SuspendedOwner{job,worker,state};
    if owner.state==SuspendedState::Denied&&owner.job.terminate().is_ok(){owner.state=SuspendedState::TerminationRequested;}
    // Even a failed token check returns the ownership record for bounded
    // cleanup rather than treating TerminateJobObject as a terminal receipt.
    Ok(owner)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn actual_worker_job_has_exact_limits_no_breakaway_and_empty_membership(){
        let job=Job::create().expect("actual Windows Job limit policy");
        job.verify_limits().unwrap();assert_eq!(job.active().unwrap(),0);
        assert!(!inheritable(job.handle.as_raw_handle()).unwrap());
        assert_ne!(LIMITS&JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,0);
        assert_ne!(LIMITS&JOB_OBJECT_LIMIT_ACTIVE_PROCESS,0);
    }
    #[test]
    fn actual_lpac_attribute_list_prepared_from_only_fixed_synthetic_handles(){
        use windows_sys::Win32::{Foundation::LocalFree,Security::{Authorization::ConvertStringSidToSidW,SECURITY_ATTRIBUTES},System::Threading::CreateEventW};
        // Fixed synthetic package SID. No profile creation, file/registry ACL
        // mutation or real process is required to verify the attribute recipe.
        struct TestSid(PSID);
        impl Drop for TestSid{fn drop(&mut self){unsafe{LocalFree(self.0)};}}
        let text:Vec<u16>="S-1-15-2-1-2-3-4-5-6-7\0".encode_utf16().collect();
        let mut sid=null_mut();assert_ne!(unsafe{ConvertStringSidToSidW(text.as_ptr(),&mut sid)},0);
        let sid=TestSid(sid);assert_ne!(unsafe{IsValidSid(sid.0)},0);
        let sec=SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:null_mut(),bInheritHandle:1};
        // These are inert test events with no user/credential data; only their
        // exact inheritable handles exercise the HANDLE_LIST attribute.
        let events=[own(unsafe{CreateEventW(&sec,0,0,null())}).unwrap(),
            own(unsafe{CreateEventW(&sec,0,0,null())}).unwrap(),
            own(unsafe{CreateEventW(&sec,0,0,null())}).unwrap()];
        let job=Job::create().unwrap();
        let attrs=Attributes::prepare(&job,sid.0,[events[0].as_raw_handle(),events[1].as_raw_handle(),events[2].as_raw_handle()])
            .expect("actual atomic Job+LPAC+empty capabilities+handle list attributes");
        assert_eq!(attrs._caps.CapabilityCount,0);assert!(attrs._caps.Capabilities.is_null());assert_eq!(*attrs._lpac,1);
        assert_eq!(job.active().unwrap(),0);
        drop(attrs);
    }
    #[test]
    fn worker_windows_argv_exact_standalone_protocol_no_extra_arguments(){
        let command=worker_command_line();
        let expected:Vec<u16>="ge-plugin-host --worker-v1\0".encode_utf16().collect();
        assert_eq!(command,expected);
        assert_eq!(command.last(),Some(&0));
        assert!(!command[..command.len()-1].contains(&0));
    }
    #[test]
    fn exact_worker_attribute_limits_refuse_null_or_duplicate_handles_before_launch(){
        let job=Job::create().unwrap();assert!(Attributes::prepare(&job,null_mut(),[null_mut();3]).is_err());
        let h=job.handle.as_raw_handle();assert!(Attributes::prepare(&job,null_mut(),[h;3]).is_err());
        assert_eq!(ALL_PACKAGES_OPT_OUT,1);
    }
}
