//! Closed native external Harness transport contract. No production launcher,
//! provider credentials, executable discovery, network, IPC or host commands.
//! The actual fixed child is the Rust test executable, cfg(test) only.
use super::opaque_label;
// Separate closed authenticated peer framing and loopback fixtures.
mod peer;
#[cfg(all(feature="native-companion-fixture",target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
pub(in crate::extensions::broker) use peer::fixture_bridge::{fixture_binding_sha,fixture_host_exchange,FixtureSessionReceipt};
// Only the dedicated isolated fixture binary may call this. No production
// feature/IPC, actual provider, generic endpoint or external command.
#[cfg(all(feature="native-companion-fixture",target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
pub fn run_native_companion_fixture_peer()->std::result::Result<(),&'static str>{
    peer::fixture_bridge::run_peer()
}
#[cfg(test)]
pub(super) fn verified_external_companion_fixture(
    consent:super::harness_selection::native_approval::external_slot::ExternalConsent,mode:u8){
    peer::verified_external_companion_fixture(consent,mode);
}

use serde::{de::DeserializeOwned,Deserialize,Serialize};
use std::{collections::HashSet,io::{Read,Write}};

const VERSION:u32=1;
const MAX_FRAME:usize=8*1024;
const MAX_MESSAGE:usize=4096;
const MAX_RUNS:usize=8;
const MAX_SEQUENCE:u64=64;
const MAX_EVENT_BYTES:usize=32*1024;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Malformed,TooLarge,Io,Denied,WrongScope,WrongSequence,WrongPhase,Unsupported,Timeout,Closed}
type Result<T>=std::result::Result<T,Error>;

/// A documented or synthetic capability never makes a real provider
/// available. No production trust/transport/authority constructor exists.
pub(crate) fn external_harness_available()->bool{false}

#[derive(Debug,Clone,Copy,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="snake_case")]
enum ProviderFamily{OpenCode,Pi,Python}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Binding{
    provider:ProviderFamily,adapter_id:String,connection_id:String,account_id:String,
    repo_id:String,worktree_id:String,generation:String,session_id:String,
}
impl Binding{
    fn valid(&self)->bool{
        [&self.adapter_id,&self.connection_id,&self.account_id,&self.repo_id,&self.worktree_id,&self.generation,&self.session_id]
            .into_iter().all(|s|opaque_label(s))
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="snake_case")]
enum Capability{SubscribeEvents,SendMessage,CancelRun}
const FIXTURE_CAPABILITIES:[Capability;3]=[Capability::SubscribeEvents,Capability::SendMessage,Capability::CancelRun];
#[derive(Debug,Clone,Copy,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="snake_case")]
enum Unsupported{DiscoverExternalSessions,OpenOriginalSession,ReconnectTransport,SteerActiveRun,QueueFollowUp,
    Review,Skills,EditActivity,Usage,SubAgentUsage,HostCommand}
#[derive(Debug,Clone,Copy,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="snake_case")]
enum Outcome{Completed,Cancelled,Failed}

#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(tag="type",rename_all="snake_case",deny_unknown_fields)]
enum Request {
    Attach{version:u32,binding:Binding},
    Begin{binding:Binding,run_id:String,message:String},
    Cancel{binding:Binding,run_id:String,request_id:String},
    ProbeUnsupported{binding:Binding,capability:Unsupported,request_id:String},
    // Fixture-only lifecycle controls, not actual provider operations.
    CompleteFixture{binding:Binding,run_id:String},
    StallFixture{binding:Binding},
    Shutdown{binding:Binding},
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(tag="type",rename_all="snake_case",deny_unknown_fields)]
enum Response{
    Hello{version:u32,binding:Binding,capabilities:Vec<Capability>},
    Started{binding:Binding,run_id:String,sequence:u64},
    Delta{binding:Binding,run_id:String,sequence:u64,text:String},
    CancelReceived{binding:Binding,run_id:String,request_id:String},
    Terminal{binding:Binding,run_id:String,sequence:u64,outcome:Outcome},
    Rejected{binding:Binding},
    Unsupported{binding:Binding,capability:Unsupported,request_id:String},
    Closed{binding:Binding},
}
struct BoundedBody{bytes:Vec<u8>,overflow:bool}
impl Write for BoundedBody{
    fn write(&mut self,bytes:&[u8])->std::io::Result<usize>{
        if self.bytes.len().checked_add(bytes.len()).is_none_or(|n|n>MAX_FRAME){
            self.overflow=true;return Err(std::io::Error::other("bounded fixture frame exceeded"));
        }
        self.bytes.extend_from_slice(bytes);Ok(bytes.len())
    }
    fn flush(&mut self)->std::io::Result<()>{Ok(())}
}
fn write_frame<T:Serialize>(mut output:impl Write,value:&T)->Result<()>{
    let mut body=BoundedBody{bytes:Vec::new(),overflow:false};
    if serde_json::to_writer(&mut body,value).is_err(){return Err(if body.overflow{Error::TooLarge}else{Error::Malformed});}
    if body.bytes.is_empty(){return Err(Error::Malformed);}
    output.write_all(&(body.bytes.len() as u32).to_be_bytes()).and_then(|_|output.write_all(&body.bytes))
        .and_then(|_|output.flush()).map_err(|_|Error::Io)
}
fn read_frame<T:DeserializeOwned>(mut input:impl Read)->Result<Option<T>>{
    let mut prefix=[0u8;4];
    loop {
        match input.read(&mut prefix[..1]){
            Ok(0)=>return Ok(None),
            Ok(1)=>break,
            Err(error) if error.kind()==std::io::ErrorKind::Interrupted=>continue,
            _=>return Err(Error::Io),
        }
    }
    input.read_exact(&mut prefix[1..]).map_err(|_|Error::Malformed)?;
    let length=u32::from_be_bytes(prefix) as usize;
    if length==0||length>MAX_FRAME{return Err(Error::TooLarge);}
    let mut body=vec![0u8;length];input.read_exact(&mut body).map_err(|_|Error::Malformed)?;
    serde_json::from_slice(&body).map(Some).map_err(|_|Error::Malformed)
}
fn message_valid(message:&str)->bool{
    !message.is_empty()&&message.len()<=MAX_MESSAGE&&!message.contains('\0')
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Phase{AwaitHello,Idle,AwaitStarted,Working,Terminal(Outcome),Closed}
/// Private host state, not a production session/permission grant. All frames
/// must arrive on the exact separately authenticated transport instance.
struct HostSession{
    binding:Binding,phase:Phase,active:Option<String>,seen:HashSet<String>,sequence:u64,event_bytes:usize,
    cancel_pending:Option<String>,cancel_ack:bool,probe_pending:Option<(Unsupported,String)>,shutdown_pending:bool,
}
impl HostSession{
    fn new(binding:Binding)->Result<Self>{
        if !binding.valid(){return Err(Error::Denied);}
        Ok(Self{binding,phase:Phase::AwaitHello,active:None,seen:HashSet::new(),sequence:0,event_bytes:0,
            cancel_pending:None,cancel_ack:false,probe_pending:None,shutdown_pending:false})
    }
    fn attach(&self)->Request{Request::Attach{version:VERSION,binding:self.binding.clone()}}
    fn begin(&mut self,run_id:&str,message:&str)->Result<Request>{
        if !matches!(self.phase,Phase::Idle|Phase::Terminal(_))||self.shutdown_pending||self.probe_pending.is_some(){return Err(Error::WrongPhase);}
        if self.seen.len()>=MAX_RUNS||self.seen.contains(run_id)||!opaque_label(run_id)||!message_valid(message){return Err(Error::Denied);}
        self.seen.insert(run_id.into());self.active=Some(run_id.into());self.sequence=0;self.event_bytes=0;
        self.cancel_pending=None;self.cancel_ack=false;self.phase=Phase::AwaitStarted;
        Ok(Request::Begin{binding:self.binding.clone(),run_id:run_id.into(),message:message.into()})
    }
    fn cancel(&mut self,run_id:&str)->Result<Request>{
        if self.phase!=Phase::Working||self.active.as_deref()!=Some(run_id)||self.cancel_pending.is_some(){return Err(Error::WrongPhase);}
        let request_id=uuid::Uuid::new_v4().to_string();
        self.cancel_pending=Some(request_id.clone());
        Ok(Request::Cancel{binding:self.binding.clone(),run_id:run_id.into(),request_id})
    }
    fn probe(&mut self,capability:Unsupported)->Result<Request>{
        if matches!(self.phase,Phase::AwaitHello|Phase::Closed)||self.probe_pending.is_some()||self.shutdown_pending{return Err(Error::WrongPhase);}
        let request_id=uuid::Uuid::new_v4().to_string();
        self.probe_pending=Some((capability,request_id.clone()));
        Ok(Request::ProbeUnsupported{binding:self.binding.clone(),capability,request_id})
    }
    fn shutdown(&mut self)->Result<Request>{
        if !matches!(self.phase,Phase::Idle|Phase::Terminal(_))||self.shutdown_pending||self.probe_pending.is_some(){return Err(Error::WrongPhase);}
        self.shutdown_pending=true;
        Ok(Request::Shutdown{binding:self.binding.clone()})
    }
    fn check(&self,binding:&Binding,run_id:&str,sequence:u64)->Result<()>{
        if binding!=&self.binding||self.active.as_deref()!=Some(run_id){return Err(Error::WrongScope);}
        if sequence==0||sequence>MAX_SEQUENCE||self.sequence.checked_add(1)!=Some(sequence){return Err(Error::WrongSequence);}
        Ok(())
    }
    fn accept(&mut self,frame:Response)->Result<()>{
        match frame{
            Response::Hello{version,binding,capabilities}=>{
                if self.phase!=Phase::AwaitHello||binding!=self.binding||version!=VERSION||capabilities.as_slice()!=FIXTURE_CAPABILITIES.as_slice(){
                    return Err(Error::Denied);
                }
                self.phase=Phase::Idle;
            }
            Response::Started{binding,run_id,sequence}=>{
                self.check(&binding,&run_id,sequence)?;
                if self.phase!=Phase::AwaitStarted{return Err(Error::WrongPhase);}
                self.sequence=sequence;self.phase=Phase::Working;
            }
            Response::Delta{binding,run_id,sequence,text}=>{
                self.check(&binding,&run_id,sequence)?;
                if self.phase!=Phase::Working||!message_valid(&text){return Err(Error::WrongPhase);}
                let bytes=self.event_bytes.checked_add(text.len()).filter(|n|*n<=MAX_EVENT_BYTES).ok_or(Error::TooLarge)?;
                self.event_bytes=bytes;self.sequence=sequence;
            }
            Response::CancelReceived{binding,run_id,request_id}=>{
                if binding!=self.binding||self.active.as_deref()!=Some(run_id.as_str()){return Err(Error::WrongScope);}
                if self.phase!=Phase::Working||self.cancel_pending.as_deref()!=Some(request_id.as_str())||self.cancel_ack{return Err(Error::WrongPhase);}
                // Receipt means cancellation accepted, never terminal proof.
                self.cancel_ack=true;
            }
            Response::Terminal{binding,run_id,sequence,outcome}=>{
                self.check(&binding,&run_id,sequence)?;
                if self.phase!=Phase::Working||(outcome==Outcome::Cancelled&&(self.cancel_pending.is_none()||!self.cancel_ack)){
                    return Err(Error::WrongPhase);
                }
                self.sequence=sequence;self.phase=Phase::Terminal(outcome);self.active=None;
            }
            Response::Unsupported{binding,capability,request_id}=>{
                if binding!=self.binding||self.probe_pending.as_ref()!=Some(&(capability,request_id)){return Err(Error::WrongScope);}
                self.probe_pending=None;
            }
            Response::Rejected{binding}=>{
                if binding!=self.binding||matches!(self.phase,Phase::AwaitHello|Phase::Closed){return Err(Error::WrongScope);}
                // Refusal grants nothing and cannot manufacture a terminal.
            }
            Response::Closed{binding}=>{
                if binding!=self.binding||!matches!(self.phase,Phase::Idle|Phase::Terminal(_))||self.probe_pending.is_some()||!self.shutdown_pending{
                    return Err(Error::WrongPhase);
                }
                self.phase=Phase::Closed;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::{fs,process::{Child,Command,Stdio},sync::mpsc,thread,time::{Duration,Instant}};
    use uuid::Uuid;
    const CHILD_MARKER:&str="GE_NATIVE_HARNESS_SYNTHETIC_CHILD";
    const CHILD_TEST:&str="extensions::broker::harness_process::tests::fixture_child_entry";
    const MAX_FIXTURE_FRAMES:usize=64;
    const WALL:Duration=Duration::from_secs(15);
    fn binding(provider:ProviderFamily)->Binding{
        Binding{provider,adapter_id:"fixture-adapter".into(),connection_id:Uuid::new_v4().to_string(),
            account_id:Uuid::new_v4().to_string(),repo_id:Uuid::new_v4().to_string(),worktree_id:Uuid::new_v4().to_string(),
            generation:Uuid::new_v4().to_string(),session_id:Uuid::new_v4().to_string()}
    }
    fn run_id()->String{Uuid::new_v4().to_string()}
    /// This is not an external real provider. It performs only finite
    /// synthetic protocol operations and no filesystem/network/process calls.
    fn fixture_loop(mut input:impl Read,mut output:impl Write)->Result<()>{
        let Request::Attach{version,binding}=read_frame::<Request>(&mut input)?.ok_or(Error::Closed)? else{return Err(Error::Denied);};
        if version!=VERSION||!binding.valid(){return Err(Error::Denied);}
        write_frame(&mut output,&Response::Hello{version:VERSION,binding:binding.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()})?;
        let mut active:Option<String>=None;let mut seen=HashSet::new();
        for _ in 0..MAX_FIXTURE_FRAMES{
            let request=read_frame::<Request>(&mut input)?.ok_or(Error::Closed)?;
            match request{
                Request::Begin{binding:requested,run_id,message} if requested==binding&&active.is_none()&&seen.len()<MAX_RUNS&&
                    !seen.contains(&run_id)&&opaque_label(&run_id)&&message_valid(&message)=>{
                    seen.insert(run_id.clone());active=Some(run_id.clone());
                    write_frame(&mut output,&Response::Started{binding:binding.clone(),run_id:run_id.clone(),sequence:1})?;
                    write_frame(&mut output,&Response::Delta{binding:binding.clone(),run_id,sequence:2,text:"synthetic fixture response".into()})?;
                }
                Request::Cancel{binding:requested,run_id,request_id} if requested==binding&&active.as_deref()==Some(run_id.as_str())&&opaque_label(&request_id)=>{
                    write_frame(&mut output,&Response::CancelReceived{binding:binding.clone(),run_id:run_id.clone(),request_id})?;
                    write_frame(&mut output,&Response::Terminal{binding:binding.clone(),run_id,sequence:3,outcome:Outcome::Cancelled})?;
                    active=None;
                }
                Request::CompleteFixture{binding:requested,run_id} if requested==binding&&active.as_deref()==Some(run_id.as_str())=>{
                    write_frame(&mut output,&Response::Terminal{binding:binding.clone(),run_id,sequence:3,outcome:Outcome::Completed})?;
                    active=None;
                }
                Request::ProbeUnsupported{binding:requested,capability,request_id} if requested==binding&&opaque_label(&request_id)=>{
                    write_frame(&mut output,&Response::Unsupported{binding:binding.clone(),capability,request_id})?;
                }
                Request::StallFixture{binding:requested} if requested==binding=>{
                    // Deliberately stalled test fixture. Parent must kill/reap
                    // on deadline, not invent a successful terminal.
                    thread::sleep(Duration::from_secs(60));return Err(Error::Timeout);
                }
                Request::Shutdown{binding:requested} if requested==binding&&active.is_none()=>{
                    write_frame(&mut output,&Response::Closed{binding:binding.clone()})?;return Ok(());
                }
                _=>write_frame(&mut output,&Response::Rejected{binding:binding.clone()})?,
            }
        }
        Err(Error::TooLarge)
    }
    #[test]
    fn fixture_child_entry(){
        if std::env::var_os(CHILD_MARKER).as_deref()!=Some(std::ffi::OsStr::new("1")){return;}
        // stdout belongs to libtest and is discarded by the parent.
        // stderr is the dedicated raw frame pipe only for this test child.
        // No production protocol relies on libtest or stderr.
        fixture_loop(std::io::stdin().lock(),std::io::stderr().lock()).unwrap();
    }
    type WriteJob=(Vec<u8>,mpsc::Sender<Result<()>>);
    struct FixtureProcess{
        child:Child,_root:tempfile::TempDir,
        input:Option<mpsc::SyncSender<WriteJob>>,frames:mpsc::Receiver<Result<Option<Response>>>,
        writer:Option<thread::JoinHandle<()>>,reader:Option<thread::JoinHandle<()>>,
        deadline:Instant,reaped:bool,
    }
    impl FixtureProcess{
        fn spawn()->Result<Self>{
            // Fixed already-running Rust test binary, never executable path
            // from a manifest/env/request, no PATH/shell or provider process.
            let executable=fs::canonicalize(std::env::current_exe().map_err(|_|Error::Io)?).map_err(|_|Error::Io)?;
            if !executable.is_absolute()||!executable.is_file(){return Err(Error::Denied);}
            let root=tempfile::tempdir().map_err(|_|Error::Io)?;
            let mut cmd=Command::new(executable);
            cmd.args(["--exact",CHILD_TEST,"--nocapture","--test-threads=1"]).current_dir(root.path())
                .env_clear().env(CHILD_MARKER,"1").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
            #[cfg(windows)]
            for name in ["SYSTEMROOT","WINDIR"]{
                if let Some(value)=std::env::var_os(name).filter(|v|std::path::Path::new(v).is_absolute()){cmd.env(name,value);}
            }
            Self::spawn_fixed(cmd,root,true)
        }
        #[cfg(target_os="linux")]
        fn spawn_python()->Result<Self>{
            use std::os::unix::fs::{MetadataExt,OpenOptionsExt,PermissionsExt};
            // Only the Linux opt-in synthetic test may launch this fixed,
            // root-owned hosted interpreter. No PATH/user executable lookup.
            let executable=fs::canonicalize("/usr/bin/python3").map_err(|_|Error::Io)?;
            let metadata=fs::metadata(&executable).map_err(|_|Error::Io)?;
            if executable.parent()!=Some(std::path::Path::new("/usr/bin"))||
                !metadata.is_file()||metadata.uid()!=0||metadata.permissions().mode()&0o022!=0{
                return Err(Error::Denied);
            }
            let root=tempfile::Builder::new().prefix("ge-python-native-fixture-")
                .permissions(fs::Permissions::from_mode(0o700)).tempdir_in("/tmp").map_err(|_|Error::Io)?;
            if fs::symlink_metadata(root.path()).map_err(|_|Error::Io)?.permissions().mode()&0o777!=0o700{
                return Err(Error::Denied);
            }
            // Exact reviewed fixture bytes from this test binary's source
            // checkout; runtime cannot replace them through env or a path.
            let script=root.path().join("python-native-reference.py");
            let mut file=fs::OpenOptions::new().write(true).create_new(true).mode(0o600)
                .open(&script).map_err(|_|Error::Io)?;
            let file_metadata=file.metadata().map_err(|_|Error::Io)?;
            if file_metadata.permissions().mode()&0o777!=0o600||file_metadata.nlink()!=1{
                return Err(Error::Denied);
            }
            file.write_all(include_bytes!("../../../../packages/plugin-sdk/python-native-reference.py")).map_err(|_|Error::Io)?;
            drop(file);
            let mut cmd=Command::new(executable);
            cmd.args(["-I","-B"]).arg(&script).arg("--synthetic-native-fixture")
                .current_dir(root.path()).env_clear().stdin(Stdio::piped())
                .stdout(Stdio::piped()).stderr(Stdio::null());
            Self::spawn_fixed(cmd,root,false)
        }
        fn spawn_fixed(mut cmd:Command,root:tempfile::TempDir,response_stderr:bool)->Result<Self>{
            let mut child=cmd.spawn().map_err(|_|Error::Io)?;
            let output:Option<Box<dyn Read+Send>>=if response_stderr{
                child.stderr.take().map(|pipe|Box::new(pipe) as Box<dyn Read+Send>)
            }else{
                child.stdout.take().map(|pipe|Box::new(pipe) as Box<dyn Read+Send>)
            };
            let (Some(mut stdin),Some(mut output))=(child.stdin.take(),output)else{
                let _=child.kill();let _=child.wait();return Err(Error::Io);
            };
            let (input,commands)=mpsc::sync_channel::<WriteJob>(1);
            let writer=match thread::Builder::new().name("synthetic-harness-input".into()).spawn(move||{
                for (bytes,reply) in commands{
                    let result=stdin.write_all(&bytes).and_then(|_|stdin.flush()).map_err(|_|Error::Io);
                    let failed=result.is_err();let _=reply.send(result);if failed{break;}
                }
            }){
                Ok(thread)=>thread,Err(_)=>{let _=child.kill();let _=child.wait();return Err(Error::Io);}
            };
            // Bounded queue; at most MAX_FIXTURE_FRAMES plus one EOF/error.
            let (tx,frames)=mpsc::sync_channel(MAX_FIXTURE_FRAMES+1);
            let reader=match thread::Builder::new().name("synthetic-harness-output".into()).spawn(move||{
                for _ in 0..MAX_FIXTURE_FRAMES{
                    let frame=read_frame::<Response>(&mut output);
                    let stop=!matches!(&frame,Ok(Some(_)));
                    if tx.send(frame).is_err()||stop{return;}
                }
                let _=tx.send(Err(Error::TooLarge));
            }){
                Ok(thread)=>thread,Err(_)=>{
                    drop(input);let _=child.kill();let _=child.wait();let _=writer.join();return Err(Error::Io);
                }
            };
            Ok(Self{child,_root:root,input:Some(input),frames,writer:Some(writer),reader:Some(reader),
                deadline:Instant::now()+WALL,reaped:false})
        }
        fn remaining(&self)->Duration{self.deadline.saturating_duration_since(Instant::now())}
        fn send(&mut self,request:&Request)->Result<()>{
            let mut bytes=Vec::new();write_frame(&mut bytes,request)?;
            let (tx,rx)=mpsc::channel();
            self.input.as_ref().ok_or(Error::Closed)?.try_send((bytes,tx)).map_err(|_|Error::Io)?;
            match rx.recv_timeout(self.remaining()){
                Ok(result)=>result,
                Err(_)=>{self.terminate();Err(Error::Timeout)}
            }
        }
        fn recv(&mut self)->Result<Option<Response>>{
            match self.frames.recv_timeout(self.remaining()){
                Ok(Ok(frame))=>Ok(frame),
                Ok(Err(error))=>{self.terminate();Err(error)},
                Err(mpsc::RecvTimeoutError::Timeout)=>{self.terminate();Err(Error::Timeout)},
                Err(_)=>{self.terminate();Err(Error::Closed)},
            }
        }
        fn receive(&mut self)->Result<Response>{self.recv()?.ok_or(Error::Closed)}
        fn wait_success(&mut self)->Result<()>{
            self.input.take();
            loop{
                match self.child.try_wait().map_err(|_|Error::Io)?{
                    Some(status)=>{self.reaped=true;return if status.success(){Ok(())}else{Err(Error::Io)};},
                    None if self.remaining().is_zero()=>{self.terminate();return Err(Error::Timeout);},
                    None=>thread::sleep(Duration::from_millis(5)),
                }
            }
        }
        fn terminate(&mut self){
            self.input.take();
            if !self.reaped{let _=self.child.kill();self.reaped=self.child.wait().is_ok();}
        }
    }
    impl Drop for FixtureProcess{
        fn drop(&mut self){
            self.terminate();
            // Fixed fixture does not create children or inherit external
            // descriptors. Killing/reaping closes both private pipe endpoints.
            if let Some(thread)=self.writer.take(){let _=thread.join();}
            if let Some(thread)=self.reader.take(){let _=thread.join();}
        }
    }
    fn attached(provider:ProviderFamily)->(FixtureProcess,HostSession){
        let mut process=FixtureProcess::spawn().unwrap();let mut host=HostSession::new(binding(provider)).unwrap();
        process.send(&host.attach()).unwrap();host.accept(process.receive().unwrap()).unwrap();
        assert_eq!(host.phase,Phase::Idle);(process,host)
    }
    fn begin(process:&mut FixtureProcess,host:&mut HostSession,run:&str){
        process.send(&host.begin(run,"synthetic prompt").unwrap()).unwrap();
        host.accept(process.receive().unwrap()).unwrap();host.accept(process.receive().unwrap()).unwrap();
        assert_eq!(host.phase,Phase::Working);assert_eq!(host.sequence,2);
    }
    fn shutdown(mut process:FixtureProcess,host:&mut HostSession){
        process.send(&host.shutdown().unwrap()).unwrap();
        host.accept(process.receive().unwrap()).unwrap();assert_eq!(host.phase,Phase::Closed);
        assert_eq!(process.recv().unwrap(),None);process.wait_success().unwrap();assert!(process.reaped);
    }
    #[test]
    fn real_synthetic_harness_process_cancel_receipt_then_terminal_same_session_followup(){
        assert!(!external_harness_available());
        let (mut process,mut host)=attached(ProviderFamily::OpenCode);
        assert_ne!(process.child.id(),std::process::id());
        let first=run_id();begin(&mut process,&mut host,&first);
        process.send(&Request::Cancel{binding:host.binding.clone(),run_id:run_id(),request_id:run_id()}).unwrap();
        let rejected=process.receive().unwrap();assert!(matches!(&rejected,Response::Rejected{..}));host.accept(rejected).unwrap();
        let cancel=host.cancel(&first).unwrap();process.send(&cancel).unwrap();
        assert_eq!(host.accept(Response::CancelReceived{binding:host.binding.clone(),run_id:first.clone(),request_id:run_id()}),Err(Error::WrongPhase));
        assert!(!host.cancel_ack);
        let received=process.receive().unwrap();assert!(matches!(&received,Response::CancelReceived{..}));host.accept(received).unwrap();
        assert_eq!(host.phase,Phase::Working);assert!(host.cancel_ack);
        host.accept(process.receive().unwrap()).unwrap();assert_eq!(host.phase,Phase::Terminal(Outcome::Cancelled));
        assert!(host.begin(&first,"duplicate run").is_err());
        let second=run_id();let original=host.binding.clone();begin(&mut process,&mut host,&second);
        assert_eq!(host.binding,original);
        assert_eq!(host.accept(Response::Terminal{binding:original.clone(),run_id:first,sequence:3,outcome:Outcome::Cancelled}),Err(Error::WrongScope));
        assert_eq!(host.phase,Phase::Working);
        process.send(&Request::CompleteFixture{binding:original,run_id:second}).unwrap();
        host.accept(process.receive().unwrap()).unwrap();assert_eq!(host.phase,Phase::Terminal(Outcome::Completed));
        shutdown(process,&mut host);
    }
    #[test]
    fn real_synthetic_harness_two_processes_foreign_events_and_unsupported_capabilities(){
        let (mut left,mut a)=attached(ProviderFamily::Pi);let (mut right,mut b)=attached(ProviderFamily::Python);
        assert_ne!(left.child.id(),right.child.id());assert_ne!(a.binding,b.binding);
        let ar=run_id();let br=run_id();begin(&mut left,&mut a,&ar);begin(&mut right,&mut b,&br);
        left.send(&Request::Cancel{binding:b.binding.clone(),run_id:br.clone(),request_id:run_id()}).unwrap();
        a.accept(left.receive().unwrap()).unwrap();assert_eq!(a.phase,Phase::Working);assert_eq!(b.phase,Phase::Working);
        for cap in [Unsupported::DiscoverExternalSessions,Unsupported::OpenOriginalSession,Unsupported::ReconnectTransport,
            Unsupported::SteerActiveRun,Unsupported::QueueFollowUp,Unsupported::Review,Unsupported::Skills,Unsupported::EditActivity,
            Unsupported::Usage,Unsupported::SubAgentUsage,Unsupported::HostCommand]{
            left.send(&a.probe(cap).unwrap()).unwrap();
            assert_eq!(a.accept(Response::Unsupported{binding:a.binding.clone(),capability:cap,request_id:run_id()}),Err(Error::WrongScope));
            let result=left.receive().unwrap();assert!(matches!(&result,Response::Unsupported{capability,..} if *capability==cap));
            a.accept(result).unwrap();
        }
        let foreign=Response::Delta{binding:b.binding.clone(),run_id:br.clone(),sequence:3,text:"foreign synthetic".into()};
        assert_eq!(a.accept(foreign),Err(Error::WrongScope));assert_eq!(a.sequence,2);
        for (process,host,run) in [(&mut left,&mut a,ar),(&mut right,&mut b,br)]{
            process.send(&Request::CompleteFixture{binding:host.binding.clone(),run_id:run}).unwrap();host.accept(process.receive().unwrap()).unwrap();
        }
        shutdown(left,&mut a);shutdown(right,&mut b);
    }
    #[test]
    fn real_synthetic_harness_stall_timeout_kills_reaps_without_terminal(){
        let (mut process,mut host)=attached(ProviderFamily::Python);let run=run_id();begin(&mut process,&mut host,&run);
        process.send(&Request::StallFixture{binding:host.binding.clone()}).unwrap();
        process.deadline=Instant::now()+Duration::from_millis(250);
        assert_eq!(process.recv(),Err(Error::Timeout));assert!(process.reaped);
        assert!(process.child.try_wait().unwrap().is_some());assert_eq!(host.phase,Phase::Working);
        // Process timeout is not a provider terminal or successful cancellation.
    }
    #[cfg(target_os="linux")]
    fn attached_python()->(FixtureProcess,HostSession){
        let mut process=FixtureProcess::spawn_python().unwrap();
        let mut host=HostSession::new(binding(ProviderFamily::Python)).unwrap();
        process.send(&host.attach()).unwrap();
        let hello=process.receive().unwrap();
        assert!(matches!(&hello,Response::Hello{version:VERSION,capabilities,..} if capabilities.as_slice()==FIXTURE_CAPABILITIES.as_slice()));
        host.accept(hello).unwrap();
        assert_eq!(host.phase,Phase::Idle);
        assert_ne!(process.child.id(),std::process::id());
        (process,host)
    }
    #[cfg(target_os="linux")]
    #[test]
    #[ignore="explicit hosted Linux fixed Python fixture; not provider approval"]
    fn real_python_native_fixture_cancel_terminal_and_same_session_followup(){
        assert!(!external_harness_available());
        let (mut process,mut host)=attached_python();
        let first=run_id();begin(&mut process,&mut host,&first);
        process.send(&Request::Cancel{binding:host.binding.clone(),run_id:run_id(),request_id:run_id()}).unwrap();
        let denied=process.receive().unwrap();
        assert!(matches!(&denied,Response::Rejected{..}));host.accept(denied).unwrap();
        let cancel=host.cancel(&first).unwrap();process.send(&cancel).unwrap();
        let receipt=process.receive().unwrap();assert!(matches!(&receipt,Response::CancelReceived{..}));
        host.accept(receipt.clone()).unwrap();assert!(host.cancel_ack);assert_eq!(host.phase,Phase::Working);
        assert_eq!(host.accept(receipt),Err(Error::WrongPhase));assert_eq!(host.sequence,2);
        let old=process.receive().unwrap();assert!(matches!(&old,Response::Terminal{outcome:Outcome::Cancelled,..}));
        host.accept(old.clone()).unwrap();assert_eq!(host.phase,Phase::Terminal(Outcome::Cancelled));
        let second=run_id();begin(&mut process,&mut host,&second);
        assert_eq!(host.accept(old),Err(Error::WrongScope));assert_eq!(host.phase,Phase::Working);assert_eq!(host.sequence,2);
        process.send(&Request::CompleteFixture{binding:host.binding.clone(),run_id:second}).unwrap();
        host.accept(process.receive().unwrap()).unwrap();assert_eq!(host.phase,Phase::Terminal(Outcome::Completed));
        assert!(host.begin(&first,"duplicate run").is_err());
        for cap in [Unsupported::DiscoverExternalSessions,Unsupported::OpenOriginalSession,Unsupported::ReconnectTransport,
            Unsupported::SteerActiveRun,Unsupported::QueueFollowUp,Unsupported::Review,Unsupported::Skills,Unsupported::EditActivity,
            Unsupported::Usage,Unsupported::SubAgentUsage,Unsupported::HostCommand]{
            process.send(&host.probe(cap).unwrap()).unwrap();
            let actual=process.receive().unwrap();assert!(matches!(&actual,Response::Unsupported{capability,..} if *capability==cap));
            host.accept(actual).unwrap();
        }
        shutdown(process,&mut host);
    }
    #[cfg(target_os="linux")]
    #[test]
    #[ignore="explicit hosted Linux fixed Python fixture; not provider approval"]
    fn real_python_native_fixture_delayed_old_terminal_cannot_settle_new_scope(){
        let (mut left,mut old)=attached_python();
        let run=run_id();begin(&mut left,&mut old,&run);
        left.send(&old.cancel(&run).unwrap()).unwrap();
        old.accept(left.receive().unwrap()).unwrap();assert!(old.cancel_ack);assert_eq!(old.phase,Phase::Working);
        let (mut right,mut new)=attached_python();
        assert_ne!(left.child.id(),right.child.id());assert_ne!(old.binding.generation,new.binding.generation);
        assert_ne!(old.binding.session_id,new.binding.session_id);
        begin(&mut right,&mut new,&run);
        // Exact old-child terminal received only after the new child is live.
        let late=left.receive().unwrap();assert!(matches!(&late,Response::Terminal{outcome:Outcome::Cancelled,..}));
        assert_eq!(new.accept(late.clone()),Err(Error::WrongScope));assert_eq!(new.phase,Phase::Working);
        assert_eq!(new.sequence,2);assert!(!new.cancel_ack);
        old.accept(late).unwrap();assert_eq!(old.phase,Phase::Terminal(Outcome::Cancelled));
        right.send(&Request::Cancel{binding:old.binding.clone(),run_id:run.clone(),request_id:run_id()}).unwrap();
        let denied=right.receive().unwrap();assert!(matches!(&denied,Response::Rejected{..}));new.accept(denied).unwrap();
        right.send(&Request::CompleteFixture{binding:new.binding.clone(),run_id:run}).unwrap();
        new.accept(right.receive().unwrap()).unwrap();assert_eq!(new.phase,Phase::Terminal(Outcome::Completed));
        shutdown(left,&mut old);shutdown(right,&mut new);
    }
    #[cfg(target_os="linux")]
    #[test]
    #[ignore="explicit hosted Linux fixed Python fixture; not provider approval"]
    fn real_python_native_fixture_stall_kills_reaps_without_terminal(){
        let (mut process,mut host)=attached_python();let run=run_id();begin(&mut process,&mut host,&run);
        process.send(&Request::StallFixture{binding:host.binding.clone()}).unwrap();
        process.deadline=Instant::now()+Duration::from_millis(250);
        assert_eq!(process.recv(),Err(Error::Timeout));assert!(process.reaped);
        assert!(process.child.try_wait().unwrap().is_some());
        assert_eq!(host.phase,Phase::Working);assert_eq!(host.sequence,2);assert!(!host.cancel_ack);
    }
    #[test]
    fn harness_frame_exact_interoperability_and_run_data_budgets(){
        let bound=Binding{provider:ProviderFamily::Python,adapter_id:"A".into(),connection_id:"C".into(),
            account_id:"U".into(),repo_id:"R".into(),worktree_id:"W".into(),generation:"G".into(),session_id:"S".into()};
        let raw=br#"{"type":"attach","version":1,"binding":{"provider":"python","adapterId":"A","connectionId":"C","accountId":"U","repoId":"R","worktreeId":"W","generation":"G","sessionId":"S"}}"#;
        let mut exact=(raw.len() as u32).to_be_bytes().to_vec();exact.extend_from_slice(raw);
        let request=Request::Attach{version:VERSION,binding:bound.clone()};
        let mut written=Vec::new();write_frame(&mut written,&request).unwrap();assert_eq!(written,exact);
        assert_eq!(read_frame::<Request>(exact.as_slice()).unwrap(),Some(request));
        let mut host=HostSession::new(bound.clone()).unwrap();
        host.accept(Response::Hello{version:VERSION,binding:bound.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()}).unwrap();
        for index in 0..MAX_RUNS{
            let run=format!("fixture-run-{index}");host.begin(&run,"fixture").unwrap();
            host.accept(Response::Started{binding:bound.clone(),run_id:run.clone(),sequence:1}).unwrap();
            if index==0{
                for sequence in 2..=9{
                    host.accept(Response::Delta{binding:bound.clone(),run_id:run.clone(),sequence,text:"x".repeat(MAX_MESSAGE)}).unwrap();
                }
                assert_eq!(host.event_bytes,MAX_EVENT_BYTES);
                assert_eq!(host.accept(Response::Delta{binding:bound.clone(),run_id:run.clone(),sequence:10,text:"extra".into()}),Err(Error::TooLarge));
                assert_eq!(host.sequence,9);
            }
            host.accept(Response::Terminal{binding:bound.clone(),run_id:run,sequence:host.sequence+1,outcome:Outcome::Completed}).unwrap();
        }
        assert_eq!(host.begin("excess-run","fixture"),Err(Error::Denied));
        assert_eq!(host.accept(Response::Closed{binding:bound.clone()}),Err(Error::WrongPhase));
        host.shutdown().unwrap();host.accept(Response::Closed{binding:bound}).unwrap();
    }
    #[test]
    fn harness_frame_bounds_exact_sequence_and_no_fabricated_terminal(){
        let bind=binding(ProviderFamily::OpenCode);let mut host=HostSession::new(bind.clone()).unwrap();
        assert!(host.accept(Response::Hello{version:2,binding:bind.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()}).is_err());
        host.accept(Response::Hello{version:VERSION,binding:bind.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()}).unwrap();
        let run=run_id();host.begin(&run,"fixture").unwrap();
        let start=Response::Started{binding:bind.clone(),run_id:run.clone(),sequence:1};host.accept(start.clone()).unwrap();
        assert_eq!(host.accept(start),Err(Error::WrongSequence));
        assert_eq!(host.accept(Response::Delta{binding:bind.clone(),run_id:run.clone(),sequence:3,text:"gap".into()}),Err(Error::WrongSequence));
        assert_eq!(host.accept(Response::Terminal{binding:bind.clone(),run_id:run.clone(),sequence:2,outcome:Outcome::Cancelled}),Err(Error::WrongPhase));
        assert_eq!(host.phase,Phase::Working);
        for body in [b"{}".as_slice(),br#"{"type":"closed","type":"closed"}"#,br#"{"type":"closed","extra":1}"#,&[0xff][..]]{
            let mut bytes=(body.len() as u32).to_be_bytes().to_vec();bytes.extend_from_slice(body);
            assert_eq!(read_frame::<Response>(bytes.as_slice()),Err(Error::Malformed));
        }
        assert_eq!(read_frame::<Response>(&[0,0,0,0][..]),Err(Error::TooLarge));
        assert_eq!(read_frame::<Response>(&((MAX_FRAME as u32)+1).to_be_bytes()[..]),Err(Error::TooLarge));
        assert_eq!(read_frame::<Response>(&[0,0,0,2,b'{'][..]),Err(Error::Malformed));
        assert_eq!(read_frame::<Response>(&[][..]),Ok(None));
        let mut out=Vec::new();let request=Request::Begin{binding:bind,run_id:run,message:"x".repeat(MAX_FRAME)};
        assert_eq!(write_frame(&mut out,&request),Err(Error::TooLarge));assert!(out.is_empty());
    }
}
