//! Actual user-approved Pi 1.12.0 direct child JSONL transport. No signed
//! peer/ExternalConsent is constructed, and no arbitrary renderer command
//! or path reaches this transport. No provider account verification claim.
use super::{Action,ActionId,ActionPermit,Binding,Capabilities,Command,Machine,NativeActionSlot,display_safe_prompt,Outcome,Phase,Protocol,ProviderIngress,WireRequest,InitialState,pi_rpc,sha,safe_session};
use super::provider_ingress::{BootstrapVerifier,parse_session_list_json};
use super::user_local_runtime::{LocalRunEvent,LocalRunState};
use super::local_user_pi_bridge::{self,PiBridge,PiBridgeStage,CallbackKey};
use crate::extensions::broker::harness_selection::host_context::user_local::{LocalAdmission,LocalProvider,confirm_action};
use std::{sync::Arc,time::{Duration,Instant}};
use serde_json::Value;
use tauri::WebviewWindow;
#[cfg(unix)] use std::process::Stdio;
#[cfg(unix)] use tokio::{io::{AsyncReadExt,AsyncWriteExt},process::{Child,ChildStdin,ChildStdout,Command as ProcessCommand}};
#[cfg(windows)] mod windows_child;
#[cfg(unix)] type NativeChild=OwnedChild;
#[cfg(unix)] type NativeInput=ChildStdin;
#[cfg(unix)] type NativeOutput=ChildStdout;
#[cfg(windows)] use windows_child::{WinChild as NativeChild,WinInput as NativeInput,WinOutput as NativeOutput};
use uuid::Uuid;
type Result<T>=std::result::Result<T,String>;
const MAX_LINE:usize=64*1024;
const MAX_BUFFER:usize=MAX_LINE+4096;
const IO_TTL:Duration=Duration::from_secs(15);
fn protocol<T>(r:super::Result<T>)->Result<T>{r.map_err(|_|"local Pi protocol rejected".into())}

struct LineReader{stdout:NativeOutput,buffer:Vec<u8>}
impl LineReader{
    /// Cancellation-safe: only Tokio read awaits. All partial bytes are
    /// retained in self; the actor may select a native cancel while waiting.
    async fn next(&mut self)->Result<Vec<u8>>{
        loop{
            if let Some(i)=self.buffer.iter().position(|b|*b==b'\n'){
                if i==0||i>=MAX_LINE{return Err("local Pi frame exceeds limit".into())}
                return Ok(self.buffer.drain(..=i).collect())
            }
            if self.buffer.len()>=MAX_LINE{return Err("local Pi frame exceeds limit".into())}
            let chunk=read_chunk(&mut self.stdout).await?.ok_or("local Pi child disconnected")?;
            if self.buffer.len()+chunk.len()>MAX_BUFFER{return Err("local Pi frame exceeds limit".into())}
            self.buffer.extend_from_slice(&chunk);
        }
    }
}
#[cfg(unix)]
fn command(admission:&LocalAdmission,session_dir:&std::path::Path,version:bool,bridge:Option<&std::path::Path>)->Result<ProcessCommand>{
    let entry=admission.entrypoint().ok_or("local Pi entrypoint missing")?;
    let profile=admission.profile().ok_or("local Pi profile missing")?;
    let mut cmd=ProcessCommand::new(admission.executable());
    cmd.arg(entry).current_dir(admission.checkout()).env_clear()
        // Use only the expressly selected existing Pi profile, not the app's
        // ambient credentials, PATH shims, NODE_OPTIONS or other env tokens.
        .env("HOME",session_dir).env("PI_CODING_AGENT_DIR",profile).env("PI_OFFLINE","1").env("PATH","/usr/bin:/bin:/usr/sbin:/sbin")
        .env("LANG","C.UTF-8").env("TERM","dumb")
        .stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    if version{
        if bridge.is_some(){return Err("local Pi version probe cannot load bridge".into())}
        cmd.arg("--agent-dir").arg(profile).args(["--no-approve","--offline","--version"]).stdin(Stdio::piped());
    }else{
        cmd.args(["--mode","rpc","--agent-dir"]).arg(profile).arg("--session-dir").arg(session_dir)
            .args(["--no-session","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files","--no-approve","--offline"])
            .stdin(Stdio::piped());
        if !admission.coding_tools(){cmd.arg("--no-tools");}
        if let Some(path)=bridge{
            if !admission.repo_context()||admission.coding_tools(){return Err("local Pi bridge consent missing".into())}
            cmd.arg("--extension").arg(path);
        }else if admission.repo_context(){return Err("local Pi bridge missing".into())}
    }
    // Create a fresh owned Unix process group; only the still-held direct
    // child leader can authorize group cleanup. Detached processes remain
    // outside this user-level trust guarantee.
    #[cfg(unix)] cmd.process_group(0);
    Ok(cmd)
}
#[cfg(unix)]
struct OwnedChild(Child);
#[cfg(unix)]
impl std::ops::Deref for OwnedChild{type Target=Child;fn deref(&self)->&Child{&self.0}}
#[cfg(unix)]
impl std::ops::DerefMut for OwnedChild{fn deref_mut(&mut self)->&mut Child{&mut self.0}}
#[cfg(unix)]
impl OwnedChild{
    async fn wait_success(&mut self)->Result<bool>{self.0.wait().await.map(|s|s.success()).map_err(|_|"local Pi child wait failed".into())}
    fn request_shutdown(&mut self){
        if !matches!(self.0.try_wait(),Ok(None)){return}
        #[cfg(unix)]
        if let Some(pid)=self.0.id().filter(|pid|*pid>1&&*pid<=i32::MAX as u32){
            // Exact unreaped direct child: give Pi its documented graceful
            // SIGTERM/stdin EOF path to dispose tracked detached tool children.
            let _=unsafe{libc::kill(pid as libc::pid_t,libc::SIGTERM)};
        }
    }
    fn stop(&mut self){
        // Do not signal a reaped or uncertain/reused PID. The original live
        // child handle is retained and no concurrent waiter can reap it.
        if !matches!(self.0.try_wait(),Ok(None)){return}
        #[cfg(unix)]
        if let Some(pid)=self.0.id().filter(|pid|*pid>1&&*pid<=i32::MAX as u32){
            // SAFETY: numeric PID from our actual unreaped child, verified
            // exact new group leader; never caller-provided or discovered.
            if unsafe{libc::getpgid(pid as libc::pid_t)}==pid as libc::pid_t{
                crate::git::runner::kill_process_group(pid);
            }
        }
        let _=self.0.start_kill();
    }
}
#[cfg(unix)]
impl Drop for OwnedChild{fn drop(&mut self){self.stop();}}
#[cfg(unix)]
async fn read_chunk(output:&mut NativeOutput)->Result<Option<Vec<u8>>>{
    let mut bytes=[0u8;4096];
    let n=output.read(&mut bytes).await.map_err(|_|"local Pi output unavailable")?;
    Ok((n!=0).then(||bytes[..n].to_vec()))
}
#[cfg(windows)]
async fn read_chunk(output:&mut NativeOutput)->Result<Option<Vec<u8>>>{output.read().await}
#[cfg(unix)]
async fn input_write(input:&mut NativeInput,wire:Vec<u8>)->Result<()>{
    input.write_all(&wire).await.map_err(|_|"local Pi request failed")?;
    input.flush().await.map_err(|_|"local Pi request failed".into())
}
#[cfg(windows)]
async fn input_write(input:&mut NativeInput,wire:Vec<u8>)->Result<()>{input.write(wire).await}
#[cfg(unix)]
type NativeEnvironment=();
#[cfg(windows)]
type NativeEnvironment=windows_child::WinEnvironment;
#[cfg(windows)]
fn environment(a:&LocalAdmission,session:&std::path::Path)->Result<NativeEnvironment>{
    windows_child::environment(a.profile().ok_or("local Pi profile missing")?,session)
}
#[cfg(unix)]
fn spawn_cli(a:&LocalAdmission,w:&WebviewWindow,session:&std::path::Path,_:&NativeEnvironment,version:bool,bridge:Option<&std::path::Path>)->Result<(NativeChild,NativeInput,NativeOutput)>{
    if !a.current(w){return Err("local Pi owner retired".into())}
    let mut child=OwnedChild(command(a,session,version,bridge)?.spawn().map_err(|_|"selected local Pi executable start failed")?);
    let stdin=child.stdin.take().ok_or("local Pi input unavailable")?;
    let stdout=child.stdout.take().ok_or("local Pi output unavailable")?;
    Ok((child,stdin,stdout))
}
#[cfg(windows)]
fn spawn_cli(a:&LocalAdmission,w:&WebviewWindow,session:&std::path::Path,env:&NativeEnvironment,version:bool,bridge:Option<&std::path::Path>)->Result<(NativeChild,NativeInput,NativeOutput)>{
    windows_child::spawn(a,w,session,env,version,bridge)
}
async fn version_output(output:&mut NativeOutput)->Result<Vec<u8>>{
    let mut result=Vec::new();
    while let Some(chunk)=read_chunk(output).await?{
        if result.len()+chunk.len()>128{return Err("local Pi version output invalid".into())}
        result.extend_from_slice(&chunk);
    }
    Ok(result)
}
async fn write_line(stdin:&mut NativeInput,wire:Vec<u8>,expires:Instant)->Result<()>{
    if wire.is_empty()||wire.len()>MAX_LINE||wire.last()!=Some(&b'\n'){return Err("local Pi request invalid".into())}
    let deadline=expires.min(Instant::now()+IO_TTL);
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),input_write(stdin,wire)).await.map_err(|_|"local Pi request timed out")?
}
fn pi_wire(cmd:&Command)->Result<Vec<u8>>{
    let mut all=protocol(cmd.wire_requests())?;
    if all.len()!=1{return Err("local Pi request invalid".into())}
    match all.pop(){Some(WireRequest::PiJsonLine(v))=>Ok(v),_=>Err("local Pi request invalid".into())}
}
fn state_wire(request:Uuid)->Result<Vec<u8>>{
    match protocol(pi_rpc(request,"get_state",None))?{
        WireRequest::PiJsonLine(v)=>Ok(v),_=>Err("local Pi state request invalid".into())
    }
}
#[derive(Clone,Debug,Eq,PartialEq)]
struct ModelIdentity{provider:String,id:String}
fn model_identifier(value:&Value)->Option<&str>{
    value.as_str().filter(|s|!s.is_empty()&&s.len()<=256&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b"_-.:/".contains(&b)))
}
fn state_model(data:&Value)->Result<ModelIdentity>{
    let model=&data["model"];
    Ok(ModelIdentity{
        provider:model_identifier(&model["provider"]).ok_or("local Pi model provider unavailable")?.into(),
        id:model_identifier(&model["id"]).ok_or("local Pi model identity unavailable")?.into(),
    })
}
fn state_response(raw:&[u8],request:Uuid,expected:Option<(&str,u64,&ModelIdentity)>)->Result<(String,u64,ModelIdentity)>{
    let data=protocol(parse_session_list_json(raw.strip_suffix(b"\n").ok_or("local Pi partial frame")?))?;
    if data["data"].get("sessionFile").is_some_and(|v|!v.is_null()){return Err("local Pi unexpectedly persisted a session".into())}
    let session=data["data"]["sessionId"].as_str().filter(|v|safe_session(v,Protocol::Pi1120)).ok_or("local Pi session identity missing")?;
    let mut bootstrap=protocol(BootstrapVerifier::new(Protocol::Pi1120,session.into(),"owned-local-checkout".into()))?;
    protocol(bootstrap.stream(raw,Some(request)))?;
    let InitialState::PiIdleEmpty{message_count}=protocol(bootstrap.finish())?else{return Err("local Pi idle state invalid".into())};
    let model=state_model(&data["data"])?;
    if let Some((id,count,previous))=expected{if session!=id||message_count!=count||&model!=previous{return Err("local Pi session or model changed".into())}}
    else if message_count!=0{return Err("local Pi did not create a fresh empty session".into())}
    Ok((session.into(),message_count,model))
}
/// Actual affirmative native operation callback. Reuses the existing
/// physical dialog and affine ActionPermit receipt, with the distinct
/// local-user owner policy. This is not signed ExternalConsent.
async fn local_action(admission:&LocalAdmission,window:&WebviewWindow,binding:&Binding,action:Action,display:String)->Result<ActionPermit>{
    admission.verify(window).await?;
    let slot=Arc::new(NativeActionSlot::new());
    let id=protocol(slot.request_local(window,admission.window_generation(),binding,action,display))?;
    struct Revoke(Arc<NativeActionSlot>,ActionId);
    impl Drop for Revoke{fn drop(&mut self){self.0.revoke(self.1);}}
    let _revoke=Revoke(Arc::clone(&slot),id);
    let deadline=admission.expires().min(Instant::now()+Duration::from_secs(120));
    loop{
        if !admission.current(window)||Instant::now()>=deadline{return Err("local Pi native confirmation expired".into())}
        let decision={
            let pending=slot.pending.lock().map_err(|_|"local Pi confirmation unavailable")?;
            pending.as_ref().filter(|p|p.id==id).map(|p|p.accepted)
        };
        match decision{
            Some(true)=>break,
            Some(false)=>tokio::time::sleep(Duration::from_millis(50)).await,
            None=>return Err("native confirmation declined".into()),
        }
    }
    admission.verify(window).await?;
    if Instant::now()>=deadline{return Err("local Pi native confirmation expired".into())}
    protocol(slot.consume_local(window,admission.window_generation(),id,binding,action,Instant::now()))
}
// Observations only constrain the independently authenticated callback.
// They never issue a native capability grant or supply session authority.
fn bridge_event(raw:&[u8])->Result<Option<(bool,String)>>{
    let value=protocol(parse_session_list_json(raw.strip_suffix(b"\n").ok_or("local Pi partial frame")?))?;
    let empty=|v:&serde_json::Value|v.as_object().is_some_and(|o|o.is_empty());
    match value["type"].as_str(){
        Some("message_update")=>{
            let event=&value["assistantMessageEvent"];
            match event["type"].as_str(){
                Some("toolcall_start") if event["toolName"]!=local_user_pi_bridge::TOOL=>return Err("local Pi unauthorized tool".into()),
                Some("toolcall_end") if event["toolCall"]["name"]!=local_user_pi_bridge::TOOL||!empty(&event["toolCall"]["arguments"])=>return Err("local Pi unauthorized tool arguments".into()),
                _=>{}
            }
        },
        Some("tool_execution_start"|"tool_execution_update"|"tool_execution_end")=>{
            if value["toolName"]!=local_user_pi_bridge::TOOL{return Err("local Pi unauthorized tool execution".into());}
            let kind=value["type"].as_str().ok_or("local Pi tool kind missing")?;
            if kind!="tool_execution_end"&&!empty(&value["args"]){return Err("local Pi unauthorized tool arguments".into());}
            if kind!="tool_execution_update"{
                let id=value["toolCallId"].as_str().ok_or("local Pi tool identity missing")?;
                return Ok(Some((kind=="tool_execution_start",id.into())));
            }
        },
        _=>{}
    }Ok(None)
}
struct ActiveRun{run:Uuid,machine:Machine,ingress:ProviderIngress,bridge_tool:Option<String>}
pub(crate) struct PiClient{
    admission:LocalAdmission,child:NativeChild,stdin:Option<NativeInput>,reader:LineReader,
    environment:NativeEnvironment,_session_dir:tempfile::TempDir,session:String,message_count:u64,model:ModelIdentity,transport:Uuid,active:Option<ActiveRun>,bridge:Option<PiBridge>,
}
impl PiClient{
    pub(crate) fn admission(&self)->&LocalAdmission{&self.admission}
    pub(crate) fn model_metadata(&self)->(&str,&str){(&self.model.provider,&self.model.id)}
    pub(super) fn take_bridge(&mut self)->Option<PiBridge>{self.bridge.take()}
    pub(super) fn bridge_positive(&self,run:Uuid)->Option<&str>{
        let active=self.active.as_ref().filter(|a|a.run==run)?;
        let Phase::Running(state)=&active.machine.phase else{return None};
        (self.admission.repo_context()&&state.started&&state.prompt_ack&&!state.settled&&state.abort.is_none()).then_some(self.session.as_str())
    }
    pub(super) fn bridge_callback_current(&self,run:Uuid,callback:&CallbackKey)->bool{
        self.bridge_positive(run)==Some(callback.session.as_str())&&self.active.as_ref().and_then(|a|a.bridge_tool.as_deref())==Some(callback.tool_call_id.as_str())
    }
    fn verify_environment(&self)->Result<()>{
        #[cfg(windows)]{self.environment.verify()}
        #[cfg(unix)]{let _=&self.environment;Ok(())}
    }
    pub(crate) async fn connect(admission:LocalAdmission,window:&WebviewWindow)->Result<Self>{
        if admission.provider()!=LocalProvider::Pi{return Err("local Pi admission required".into())}
        if admission.repo_context()&&(!local_user_pi_bridge::available()||admission.coding_tools()){
            return Err("local Pi repository-context bridge unavailable".into());
        }
        admission.verify(window).await?;
        #[cfg(unix)]
        let session_dir=tempfile::Builder::new().prefix("giteverything-local-pi-").tempdir().map_err(|_|"private Pi session directory unavailable")?;
        #[cfg(windows)]
        let session_dir=tempfile::Builder::new().prefix("ge-local-pi-").tempdir_in(admission.profile().ok_or("local Pi profile missing")?).map_err(|_|"private Pi session directory unavailable")?;
        #[cfg(windows)] let native_env=environment(&admission,session_dir.path())?;
        #[cfg(windows)] let env=&native_env;
        #[cfg(unix)] let env=&();
        // The --version executable is the exact same user-selected Node/CLI
        // pair, started only after affirmative native launch consent.
        let(mut version,version_in,mut version_out)=spawn_cli(&admission,window,session_dir.path(),env,true,None)?;
        drop(version_in);
        let deadline=admission.expires().min(Instant::now()+IO_TTL);
        let result=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),async{
            let bytes=version_output(&mut version_out).await?;
            let success=version.wait_success().await?;
            Ok::<_,String>((success,bytes))
        }).await;
        if !matches!(result,Ok(Ok((true,bytes))) if bytes==b"1.12.0\n"||bytes==b"1.12.0\r\n"||bytes==b"1.12.0"){
            version.stop();let _=tokio::time::timeout(Duration::from_secs(2),version.wait_success()).await;
            return Err("local Pi must report supported version 1.12.0".into())
        }
        drop(version);
        admission.verify(window).await?;
        let stage=if admission.repo_context(){
            Some(PiBridgeStage::prepare(session_dir.path(),admission.entrypoint().ok_or("local Pi entrypoint missing")?).await?)
        }else{None};
        admission.verify(window).await?;
        let module=stage.as_ref().map(PiBridgeStage::module_path).transpose()?;
        let(child,mut stdin,stdout)=spawn_cli(&admission,window,session_dir.path(),env,false,module)?;
        let bridge=if let Some(stage)=stage{Some(stage.ready(admission.expires()).await?)}else{None};
        let mut reader=LineReader{stdout,buffer:Vec::new()};
        let request=Uuid::new_v4();
        write_line(&mut stdin,state_wire(request)?,admission.expires()).await?;
        let deadline=admission.expires().min(Instant::now()+IO_TTL);
        let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),reader.next()).await.map_err(|_|"local Pi bootstrap timed out")??;
        let(session,message_count,model)=state_response(&raw,request,None)?;
        confirm_action(&admission,window,"Approve configured Pi model",format!("Connect to configured Pi model {}/{}? The host has not verified provider account or entitlement. Sending prompts may incur provider charges.",model.provider,model.id),"Use this model").await?;
        admission.verify(window).await?;
        Ok(Self{admission,child,stdin:Some(stdin),reader,_session_dir:session_dir,environment:{
            #[cfg(windows)]{native_env}
            #[cfg(unix)]{()}
        },session,message_count,model,transport:Uuid::new_v4(),active:None,bridge})
    }
    fn input(&mut self)->Result<&mut NativeInput>{self.stdin.as_mut().ok_or_else(||"local Pi input closed".into())}
    pub(crate) async fn send(&mut self,window:&WebviewWindow,prompt:String)->Result<Uuid>{
        if self.active.is_some(){return Err("local Pi run already active".into())}
        if !display_safe_prompt(&prompt)||prompt.trim_start().starts_with('/') {return Err("local Pi prompt invalid".into())}
        self.verify_environment()?;
        let binding=Binding{consent:sha(self.admission.id().as_bytes()),transport:self.transport,
            provider_session:self.session.clone(),protocol:Protocol::Pi1120};
        let capability=if self.admission.repo_context(){
            "\n\nFor this run only, allow the fixed read-only GitEverything repository context tool (opaque identifiers, revisions and generation) to return metadata to this selected model. No coding tools, paths, file contents or other native capabilities."
        }else{""};
        let permit=local_action(&self.admission,window,&binding,Action::Prompt(sha(prompt.as_bytes())),
            format!("Send this exact prompt to the selected local Pi session?\n\n{prompt}{capability}")).await?;
        self.verify_environment()?;
        let expires=self.admission.expires();
        // Same live child only: verify exact prior provider session and
        // message roster before every subsequent turn; no session path or
        // cross-restart discovery/resume is authorized.
        let request=Uuid::new_v4();
        write_line(self.input()?,state_wire(request)?,expires).await?;
        let deadline=expires.min(Instant::now()+IO_TTL);
        let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.reader.next()).await.map_err(|_|"local Pi idle verification timed out")??;
        state_response(&raw,request,Some((&self.session,self.message_count,&self.model)))?;
        self.admission.verify(window).await?;self.verify_environment()?;
        // Binding is an internal protocol correlation only, not signed
        // transport/consent or a capability grant. The affine LocalAdmission
        // and actual host-created child pipes independently gate every I/O.
        let mut machine=protocol(Machine::bind(binding.clone(),Capabilities{subscribe:true,send:true,cancel:true}))?;
        let now=Instant::now();
        let(run,command)=protocol(machine.begin(permit,prompt,now))?;
        let ingress=protocol(ProviderIngress::new(binding,&InitialState::PiIdleEmpty{message_count:self.message_count},run,&command))?;
        write_line(self.input()?,pi_wire(&command)?,expires).await?;
        self.active=Some(ActiveRun{run,machine,ingress,bridge_tool:None});Ok(run)
    }
    pub(crate) async fn cancel(&mut self,window:&WebviewWindow,run:Uuid)->Result<()>{
        if self.active.as_ref().is_none_or(|a|a.run!=run){return Err("local Pi run stale".into())}
        let Some(active)=self.active.as_ref()else{return Err("local Pi run stale".into())};
        let Phase::Running(r)=&active.machine.phase else{return Err("local Pi run stale".into())};
        if !r.started||!r.prompt_ack||r.pi_end.is_some()||r.abort.is_some(){return Err("local Pi not ready to cancel".into())}
        self.verify_environment()?;
        let binding=active.machine.binding.clone();
        let permit=local_action(&self.admission,window,&binding,Action::Abort(run),
            "Cancel this exact currently running local Pi turn? Cancellation is reported only after Pi confirms final idle state.".into()).await?;
        self.verify_environment()?;
        let expires=self.admission.expires();
        let now=Instant::now();
        let active=self.active.as_mut().ok_or("local Pi run stale")?;
        let command=protocol(active.machine.abort(permit,run,now))?;
        protocol(active.ingress.register(&command))?;
        write_line(self.input()?,pi_wire(&command)?,expires).await
    }
    pub(crate) async fn resume(&mut self,window:&WebviewWindow)->Result<()>{
        if self.active.is_some(){return Err("local Pi run already active".into())}
        self.verify_environment()?;
        confirm_action(&self.admission,window,"Resume local Pi session","Continue this same live local Pi session? No other session or stored history is opened.".into(),"Resume same session").await?;
        let expires=self.admission.expires();let request=Uuid::new_v4();
        write_line(self.input()?,state_wire(request)?,expires).await?;
        let deadline=expires.min(Instant::now()+IO_TTL);
        let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.reader.next()).await.map_err(|_|"local Pi resume verification timed out")??;
        state_response(&raw,request,Some((&self.session,self.message_count,&self.model)))?;
        self.admission.verify(window).await?;self.verify_environment()
    }
    pub(crate) async fn read_frame(&mut self)->Result<Vec<u8>>{self.reader.next().await}
    pub(crate) async fn accept_frame(&mut self,window:&WebviewWindow,raw:Vec<u8>)->Result<Option<LocalRunEvent>>{
        if !self.admission.current(window){return Err("local Pi owner retired".into())}
        let expires=self.admission.expires();
        let edge=if self.admission.repo_context(){bridge_event(&raw)?}else{None};
        let active=self.active.as_mut().ok_or("unexpected idle local Pi output")?;
        let before=active.machine.sequence;
        protocol(active.ingress.push(&mut active.machine,&raw))?;
        if let Some((start,id))=edge{
            if start{if active.bridge_tool.replace(id).is_some(){return Err("parallel local Pi bridge calls denied".into())}}
            else if active.bridge_tool.take().as_deref()!=Some(id.as_str()){return Err("local Pi bridge tool mismatch".into())}
        }
        let Phase::Running(r)=&active.machine.phase else{return Err("local Pi run retired".into())};
        let readback=r.readback.is_none()&&r.started&&r.prompt_ack&&r.settled&&!r.abort.is_some_and(|(_,ack)|!ack);
        if readback{
            let command=protocol(active.machine.readback(active.run))?;
            protocol(active.ingress.register(&command))?;
            write_line(self.input()?,pi_wire(&command)?,expires).await?;
        }
        let active=self.active.as_mut().ok_or("local Pi run retired")?;
        let Phase::Running(r)=&active.machine.phase else{return Err("local Pi run retired".into())};
        if !self.admission.coding_tools()&&!self.admission.repo_context()&&!r.tools.is_empty(){return Err("local Pi emitted unauthorized tool activity".into())}
        let outcome=r.verified;
        if outcome.is_none()&&before==active.machine.sequence{return Ok(None)}
        let assistant_text=String::from_utf8(r.stream.clone()).map_err(|_|"local Pi assistant output invalid")?;
        let run=active.run;
        if let Some(outcome)=outcome{
            if !active.ingress.quiescent(){return Err("local Pi terminal frame incomplete".into())}
            let parsed=protocol(parse_session_list_json(raw.strip_suffix(b"\n").ok_or("local Pi partial terminal")?))?;
            let count=parsed["data"]["messageCount"].as_u64().ok_or("local Pi terminal message count missing")?;
            if parsed["data"].get("sessionFile").is_some_and(|v|!v.is_null())||parsed["data"]["sessionId"]!=self.session||count<self.message_count||state_model(&parsed["data"])?!=self.model{return Err("local Pi terminal session or model changed".into())}
            if protocol(active.machine.terminal(run))?!=outcome{return Err("local Pi terminal outcome mismatch".into())}
            self.admission.verify(window).await?;self.verify_environment()?;
            self.message_count=count;self.active=None;
            let state=match outcome{Outcome::Completed=>LocalRunState::Completed,Outcome::Failed=>LocalRunState::Failed,Outcome::Cancelled=>LocalRunState::Cancelled};
            Ok(Some(LocalRunEvent{run,assistant_text,state}))
        }else{
            if !self.admission.current(window){return Err("local Pi owner retired".into())}
            Ok(Some(LocalRunEvent{run,assistant_text,state:LocalRunState::Running}))
        }
    }
    pub(crate) async fn close(&mut self)->Result<()>{
        self.active=None;self.stdin.take();
        // Actual owned child only; process exit is never provider abort proof.
        self.child.request_shutdown();
        let graceful=matches!(tokio::time::timeout(Duration::from_secs(2),self.child.wait_success()).await,Ok(Ok(_)));
        #[cfg(unix)]{
            if !graceful{
                self.child.stop();
                if !matches!(tokio::time::timeout(Duration::from_secs(2),self.child.wait_success()).await,Ok(Ok(_))){
                    return Err("local Pi owned child cleanup pending".into())
                }
            }
            Ok(())
        }
        #[cfg(windows)]{
            // Even if the primary exits normally, prove no live member
            // remains in the actual held job before releasing its handle.
            let job=self.child.finish_job().await;
            if job.is_err(){self.child.stop();return Err("local Pi Windows owned job cleanup unverified".into())}
            if !graceful&&!matches!(tokio::time::timeout(Duration::from_secs(2),self.child.wait_success()).await,Ok(Ok(_))){
                return Err("local Pi Windows owned child cleanup pending".into())
            }
            Ok(())
        }
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn local_pi_bridge_observations_only_allow_exact_tool_and_empty_input(){
        let row=|name:&str,args:serde_json::Value|format!("{}\n",serde_json::json!({"type":"tool_execution_start","toolCallId":"call-a","toolName":name,"args":args}));
        assert_eq!(bridge_event(row(local_user_pi_bridge::TOOL,serde_json::json!({})).as_bytes()).unwrap(),Some((true,"call-a".into())));
        assert!(bridge_event(row("bash",serde_json::json!({})).as_bytes()).is_err());
        assert!(bridge_event(row(local_user_pi_bridge::TOOL,serde_json::json!({"path":"foreign"})).as_bytes()).is_err());
    }
    #[test]
    fn actual_bootstrap_shape_requires_owned_fresh_session_and_exact_request(){
        let session=Uuid::new_v4().to_string();let request=Uuid::new_v4();
        let raw=|id:Uuid,count:u64,pending:u64|format!("{}\n",serde_json::json!({"type":"response","command":"get_state","id":id,"success":true,"data":{"sessionId":session,"model":{"provider":"test-provider","id":"test-model"},"isStreaming":false,"isCompacting":false,"pendingMessageCount":pending,"messageCount":count}}));
        assert_eq!(state_response(raw(request,0,0).as_bytes(),request,None).unwrap(),(session.clone(),0,ModelIdentity{provider:"test-provider".into(),id:"test-model".into()}));
        assert!(state_response(raw(request,1,0).as_bytes(),request,None).is_err());
        assert!(state_response(raw(request,0,1).as_bytes(),request,None).is_err());
        assert!(state_response(raw(Uuid::new_v4(),0,0).as_bytes(),request,None).is_err());
        assert!(state_response(raw(request,3,0).as_bytes(),request,Some((&session,3,&ModelIdentity{provider:"test-provider".into(),id:"test-model".into()}))).is_ok());
        assert!(state_response(raw(request,3,0).as_bytes(),request,Some((&session,2,&ModelIdentity{provider:"test-provider".into(),id:"test-model".into()}))).is_err());
        let mut persisted:serde_json::Value=serde_json::from_str(&raw(request,0,0)).unwrap();persisted["data"]["sessionFile"]=serde_json::json!("/foreign/session.jsonl");
        assert!(state_response(format!("{persisted}\n").as_bytes(),request,None).is_err());
        let mut missing:Value=serde_json::from_str(&raw(request,0,0)).unwrap();
        missing["data"].as_object_mut().unwrap().remove("model");
        assert!(state_response(format!("{missing}\n").as_bytes(),request,None).is_err());
        assert!(state_response(raw(request,3,0).as_bytes(),request,Some((&session,3,&ModelIdentity{provider:"other".into(),id:"test-model".into()}))).is_err());
    }
}
