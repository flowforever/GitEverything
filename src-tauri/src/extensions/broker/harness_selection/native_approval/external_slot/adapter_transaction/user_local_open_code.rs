//! Real user-level OpenCode 2.3.2 owned local service. This is not the
//! signed external companion issuer or verified provider account. Native
//! approval selects a dedicated profile and exact executable/checkout.
//! Only one owned authenticated localhost process/session is used.
use super::{sha,Action,ActionId,ActionPermit,AdapterError,Binding,BootstrapVerifier,Capabilities,Command,InitialState,Machine,NativeActionSlot,Outcome,Phase,Protocol,ProviderIngress,ReplyKind,WireRequest,OPENCODE_SOURCE,OPENCODE_VERSION};
use super::super::super::super::host_context::user_local::{confirm_action,LocalAdmission,LocalProvider};
use super::user_local_runtime::{LocalRunEvent,LocalRunState,OpenCodeAuthInput};
use super::provider_ingress::parse_session_list_json;
use std::{sync::{Arc,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use tauri::WebviewWindow;
use tokio::sync::mpsc;
use uuid::Uuid;
use zeroize::Zeroizing;

mod transport;
mod oauth;
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
mod bridge_ipc;
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
pub(crate) use bridge_ipc::{BridgeEvent,Invocation};
pub(crate) enum OpenCodeInput{
    Provider(Vec<u8>),
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]Capability(Box<BridgeEvent>),
}
fn bridge_permissions()->serde_json::Value{serde_json::json!([
    {"action":"*","resource":"*","effect":"deny"},
    {"action":"giteverything_repo_context","resource":"*","effect":"allow"}
])}
fn exact_bridge_permissions(data:&serde_json::Value,repo_bridge:bool)->bool{
    !repo_bridge||data["permissions"]==bridge_permissions()
}

use transport::{LocalPeer,Method,Sse};

type UiResult<T>=std::result::Result<T,String>;
type Secret=Arc<Zeroizing<Vec<u8>>>;
type RawFrame=std::result::Result<Vec<u8>,AdapterError>;
const SAFE_ERROR:&str="OpenCode local adapter unavailable";
const REQUEST_TTL:Duration=Duration::from_secs(15);
const MAX_LIVE:Duration=Duration::from_secs(600);
const SSE_PATH:&str="/api/event?types=session.inbox.enqueued&types=session.inbox.delivered&types=session.execution.started&types=session.execution.succeeded&types=session.execution.failed&types=session.execution.interrupted&types=session.text.started&types=session.text.ended&types=session.tool.input.started&types=session.tool.called&types=session.tool.success&types=session.tool.failed&types=session.text.delta";

fn failed()->String{SAFE_ERROR.into()}
fn map<T,E>(value:std::result::Result<T,E>)->UiResult<T>{value.map_err(|_|failed())}
fn require(ok:bool)->UiResult<()>{if ok{Ok(())}else{Err(failed())}}
fn remaining(expires:Instant)->UiResult<Instant>{
    let now=Instant::now();require(expires>now)?;Ok(expires.min(now+REQUEST_TTL))
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct ServerInfo{
    version:String,pid:u32,urls:Vec<String>,
    #[serde(rename="hostname")]_hostname:Option<String>,
    #[serde(rename="paths")]_paths:serde_json::Value,
    #[serde(rename="capabilities")]_capabilities:Option<serde_json::Value>,
}
fn validate_info(raw:&[u8],pid:u32,origin:&str)->UiResult<()>{
    let info:ServerInfo=map(serde_json::from_slice(raw))?;
    require(pid!=0&&info.pid==pid&&info.version==OPENCODE_VERSION&&
        !info.urls.is_empty()&&info.urls.len()<=16&&info.urls.iter().all(|u|u.len()<=1024)&&
        info.urls.iter().any(|u|u==origin||u.strip_suffix('/')==Some(origin)))
}
fn validate_fresh_create(raw:&[u8],session:&str,directory:&str,auth:OpenCodeAuthInput,repo_bridge:bool)->UiResult<String>{
    let v=map(parse_session_list_json(raw))?;let d=&v["data"];
    let project=d["projectID"].as_str().unwrap_or("");
    let time=&d["time"];
    require(v.as_object().is_some_and(|m|m.len()==1&&m.contains_key("data"))&&
        d["id"]==session&&oauth::exact_session_model(d,auth)&&exact_bridge_permissions(d,repo_bridge)&&d["location"].as_object().is_some_and(|m|m.len()==1)&&
        d["location"]["directory"]==directory&&d.get("parentID").is_none()&&d.get("outcome").is_none()&&
        time.get("busy").is_none()&&time.get("idle").is_none()&&
        time["created"].as_u64().zip(time["updated"].as_u64()).is_some_and(|(a,b)|b>=a)&&
        !project.is_empty()&&project.len()<=128&&project.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'-'|b'_')))?;Ok(project.to_owned())
}
fn empty_provider_data(raw:&[u8],object:bool)->UiResult<()>{
    let v=map(parse_session_list_json(raw))?;
    require(v.as_object().is_some_and(|m|m.len()==1&&m.contains_key("data"))&&
        if object{v["data"].as_object().is_some_and(serde_json::Map::is_empty)}else{v["data"].as_array().is_some_and(Vec::is_empty)})
}
fn native_binding(admission:&LocalAdmission,peer:&LocalPeer,session:String,auth:OpenCodeAuthInput)->UiResult<Binding>{
    let directory=admission.checkout().to_str().ok_or_else(failed)?;
    let transport=Uuid::new_v4();
    let mut bytes=b"GitEverything user-level OpenCode local process v1\0".to_vec();
    bytes.extend_from_slice(admission.id().as_bytes());
    bytes.extend_from_slice(admission.window_generation().as_bytes());
    bytes.extend_from_slice(&peer.identity_digest());
    bytes.extend_from_slice(transport.as_bytes());
    for text in [directory,session.as_str(),OPENCODE_VERSION,OPENCODE_SOURCE,auth.provider(),auth.model()]{
        bytes.extend_from_slice(&(text.len() as u64).to_be_bytes());bytes.extend_from_slice(text.as_bytes());
    }
    let binding=Binding{consent:sha(&bytes),transport,provider_session:session,protocol:Protocol::OpenCode232V2};
    require(binding.valid())?;Ok(binding)
}
async fn verify(admission:&LocalAdmission,window:&WebviewWindow,peer:&Arc<LocalPeer>,expires:Instant)->UiResult<()>{
    remaining(expires)?;map(admission.verify(window).await)?;
    let peer=peer.clone();map(map(tokio::task::spawn_blocking(move||peer.verify()).await)?)?;
    map(admission.verify(window).await)?;remaining(expires)?;Ok(())
}
// No URL, method or path originates from a renderer. The transport has its
// own fixed route grammar and kernel socket owner checks. Secret allocations
// are not logged or projected; only transient native memory is used.
#[allow(clippy::too_many_arguments)]
async fn request(admission:&LocalAdmission,window:&WebviewWindow,peer:&Arc<LocalPeer>,token:Option<&Secret>,method:Method,path:String,body:Option<Vec<u8>>,expires:Instant)->UiResult<(u16,Zeroizing<Vec<u8>>)>{
    verify(admission,window,peer,expires).await?;let deadline=remaining(expires)?;
    let peer_owned=peer.clone();let token=token.cloned();let path=Zeroizing::new(path);let body=body.map(Zeroizing::new);
    let result=map(map(tokio::task::spawn_blocking(move||{
        peer_owned.json(method,path.as_str(),body.as_ref().map(|b|b.as_slice()),token.as_ref().map(|t|t.as_slice()),deadline).map(|(status,bytes)|(status,Zeroizing::new(bytes)))
    }).await)?)?;
    verify(admission,window,peer,expires).await?;Ok(result)
}
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
async fn verify_bridge_plugins(admission:&LocalAdmission,window:&WebviewWindow,peer:&Arc<LocalPeer>,token:&Secret,stage:&bridge_ipc::BridgeStage,expires:Instant)->UiResult<()>{
    stage.verify()?;let directory=admission.checkout().to_str().ok_or_else(failed)?;
    let path=format!("/api/plugin{}",oauth::query(directory)?);
    let(status,raw)=request(admission,window,peer,Some(token),Method::Get,path,None,expires).await?;
    require(status==200)?;stage.check_plugin_inventory(raw.as_slice())?;stage.verify()
}
// Preserve explicit native owner/peer/token/session/checkout/resume/deadline
// and exact provider/tool-mode bindings across the bootstrap proof.
#[allow(clippy::too_many_arguments)]
async fn bootstrap(admission:&LocalAdmission,window:&WebviewWindow,peer:&Arc<LocalPeer>,token:&Secret,session:&str,directory:&str,resume:Option<[u8;32]>,expires:Instant,auth:OpenCodeAuthInput,repo_bridge:bool)->UiResult<(InitialState,Sse,[u8;32])>{
    verify(admission,window,peer,expires).await?;
    let verifier=map(BootstrapVerifier::new_user_local_opencode(session.to_owned(),directory.to_owned(),resume))?;
    let deadline=remaining(expires)?;let peer_owned=peer.clone();let secret=token.clone();
    let (mut verifier,sse)=map(map(tokio::task::spawn_blocking(move||{
        let mut verifier=verifier;let mut sse=peer_owned.sse(SSE_PATH,Some(secret.as_slice()),deadline)?;
        for _ in 0..64{
            if Instant::now()>=deadline{return Err(AdapterError::Expired)}
            if let Some(bytes)=sse.next(&peer_owned,deadline)?{verifier.stream(&bytes,None)?;}
            if verifier.connected(){return Ok((verifier,sse))}
        }
        Err(AdapterError::Protocol)
    }).await)?)?;
    verify(admission,window,peer,expires).await?;
    let mut session_digest=None;
    for (kind,path) in [(ReplyKind::Session,map(super::oc_path(session,""))?),
        (ReplyKind::Active,"/api/session/active".into()),(ReplyKind::Inbox,map(super::oc_path(session,"/inbox"))?)]{
        let (status,raw)=request(admission,window,peer,Some(token),Method::Get,path,None,expires).await?;
        if kind==ReplyKind::Session{let v=map(parse_session_list_json(raw.as_slice()))?;require(oauth::exact_session_model(&v["data"],auth)&&exact_bridge_permissions(&v["data"],repo_bridge))?;}
        map(verifier.reply(kind,status,raw.as_slice()))?;
        if kind==ReplyKind::Session{session_digest=Some(sha(raw.as_slice()));}
    }
    require(verifier.complete())?;
    Ok((map(verifier.finish())?,sse,session_digest.ok_or_else(failed)?))
}
struct StreamOwner{
    rx:mpsc::Receiver<RawFrame>,stop:Arc<AtomicBool>,live:Arc<AtomicBool>,
    worker:Option<tokio::task::JoinHandle<()>>,
}
impl StreamOwner{
    fn start(peer:Arc<LocalPeer>,mut sse:Sse,expires:Instant)->Self{
        let (tx,rx)=mpsc::channel(64);let stop=Arc::new(AtomicBool::new(false));let live=Arc::new(AtomicBool::new(true));
        let cancel=stop.clone();let running=live.clone();
        let worker=tokio::task::spawn_blocking(move||{
            struct MarkDead(Arc<AtomicBool>);impl Drop for MarkDead{fn drop(&mut self){self.0.store(false,Ordering::Release);}}
            let _mark=MarkDead(running);
            while !cancel.load(Ordering::Acquire)&&Instant::now()<expires{
                match sse.next(&peer,expires.min(Instant::now()+Duration::from_millis(200))){
                    Ok(Some(raw))=>{if tx.try_send(Ok(raw)).is_err(){break}},
                    Ok(None)=>{},
                    Err(error)=>{let _=tx.try_send(Err(error));break}
                }
            }
        });
        Self{rx,stop,live,worker:Some(worker)}
    }
    fn valid(&self)->bool{self.live.load(Ordering::Acquire)&&!self.stop.load(Ordering::Acquire)}
    async fn next(&mut self)->UiResult<Vec<u8>>{
        require(self.valid())?;
        // Tokio mpsc recv is cancellation-safe; dropping the select future
        // does not drop a frame or the owned native socket.
        let frame=self.rx.recv().await.ok_or_else(failed)?;
        require(self.valid())?;map(frame)
    }
    async fn stop(&mut self)->UiResult<()>{
        self.stop.store(true,Ordering::Release);self.rx.close();
        if let Some(worker)=self.worker.take(){map(map(tokio::time::timeout(Duration::from_secs(2),worker).await)?)?;}
        Ok(())
    }
}
impl Drop for StreamOwner{fn drop(&mut self){self.stop.store(true,Ordering::Release);self.rx.close();}}

fn idle_frame(raw:&[u8])->bool{raw==b": heartbeat\n\n"}
struct CompletedSession{digest:[u8;32],run:Uuid}
pub(crate) struct OpenCodeClient{
    admission:LocalAdmission,peer:Arc<LocalPeer>,token:Option<Secret>,expires:Instant,auth:OpenCodeAuthInput,repo_bridge:bool,
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]bridge_worker:Option<bridge_ipc::BridgeWorker>,
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]bridge_stage:Option<Arc<bridge_ipc::BridgeStage>>,
    initial:InitialState,ready_digest:[u8;32],machine:Machine,ingress:Option<ProviderIngress>,
    stream:StreamOwner,actions:Arc<NativeActionSlot>,completed:Option<CompletedSession>,closed:bool,
}
impl OpenCodeClient{
    pub(crate) async fn connect(admission:LocalAdmission,window:&WebviewWindow,auth:OpenCodeAuthInput)->UiResult<Self>{
        let repo_bridge=admission.repo_context();
        require(admission.provider()==LocalProvider::OpenCode&&admission.entrypoint().is_none()&&
            if repo_bridge{!admission.coding_tools()&&admission.profile().is_none()}else{admission.coding_tools()&&admission.profile().is_some()})?;
        map(admission.verify(window).await)?;
        let selected=admission.executable().to_path_buf();
        let profile=admission.profile().map(std::path::Path::to_path_buf);
        let checkout=admission.checkout().to_path_buf();
        let expires=admission.expires().min(Instant::now()+MAX_LIVE);
        let deadline=remaining(expires)?;
        let session=format!("ses_{}",Uuid::new_v4().simple());let transport_session=session.clone();
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))] let mut bridge_stage=None;
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))] let mut bridge_listener=None;
        let (peer,secret)=if repo_bridge{
            #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]{
                let(stage,listener)=bridge_ipc::BridgeStage::create(&checkout,&session)?;
                bridge_stage=Some(stage.clone());bridge_listener=Some(listener);
                map(map(tokio::task::spawn_blocking(move||LocalPeer::launch_bridge(&selected,&checkout,deadline,auth,transport_session,stage)).await)?)?
            }
            #[cfg(not(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows)))]
            {return Err(failed())}
        }else{
            let profile=profile.ok_or_else(failed)?;
            map(map(tokio::task::spawn_blocking(move||LocalPeer::launch(&selected,&profile,&checkout,deadline,auth,transport_session)).await)?)?
        };
        let peer=Arc::new(peer);let token=Arc::new(secret);
        verify(&admission,window,&peer,expires).await?;
        let (status,raw)=request(&admission,window,&peer,Some(&token),Method::Get,"/api/info".into(),None,expires).await?;
        require(status==200)?;validate_info(raw.as_slice(),peer.pid(),&peer.origin())?;
        let (status,raw)=request(&admission,window,&peer,Some(&token),Method::Get,"/api/session/active".into(),None,expires).await?;
        require(status==200)?;empty_provider_data(raw.as_slice(),true)?;
        oauth::login(&admission,window,&peer,&token,expires,auth).await?;
        let (status,raw)=request(&admission,window,&peer,Some(&token),Method::Get,"/api/session/active".into(),None,expires).await?;
        require(status==200)?;empty_provider_data(raw.as_slice(),true)?;
        let directory=admission.checkout().to_str().ok_or_else(failed)?.to_owned();
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))] if let Some(stage)=&bridge_stage{verify_bridge_plugins(&admission,window,&peer,&token,stage,expires).await?;}
        let mut create=serde_json::json!({"id":session,"location":{"directory":directory},"model":{"id":auth.model(),"providerID":auth.provider()}});
        if repo_bridge{create["permissions"]=bridge_permissions();}
        let payload=map(serde_json::to_vec(&create))?;
        // Only the pinned selected model after the native device sign-in.
        // Model availability is proven by actual execution, not inferred from login.
        // No permission override: the chosen service's own rules remain.
        // Explicit common native consent covers ordinary coding-tool effects.
        let (status,raw)=request(&admission,window,&peer,Some(&token),Method::Post,"/api/session".into(),Some(payload),expires).await?;
        require(status==200)?;let project=validate_fresh_create(raw.as_slice(),&session,&directory,auth,repo_bridge)?;
        let (initial,sse,ready_digest)=bootstrap(&admission,window,&peer,&token,&session,&directory,None,expires,auth,repo_bridge).await?;
        require(matches!(&initial,InitialState::OpenCodeSubscribedIdleEmpty{directory:d,project:p} if d==&directory&&p==&project))?;
        let machine=map(Machine::bind(native_binding(&admission,&peer,session,auth)?,Capabilities{subscribe:true,send:true,cancel:true}))?;
        let stream=StreamOwner::start(peer.clone(),sse,expires);
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))] let bridge_worker=match (bridge_listener,bridge_stage.as_ref()){
            (Some(listener),Some(stage))=>Some(bridge_ipc::BridgeWorker::start(listener,stage.clone(),peer.clone(),expires)),
            (None,None)=>None,_=>return Err(failed()),
        };
        Ok(Self{admission,peer,token:Some(token),expires,auth,repo_bridge,#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]bridge_worker,#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]bridge_stage,initial,ready_digest,machine,ingress:None,stream,actions:Arc::new(NativeActionSlot::new()),completed:None,closed:false})
    }
    pub(crate) fn admission(&self)->&LocalAdmission{&self.admission}
    pub(crate) fn model_metadata(&self)->(&str,&str){(self.auth.provider(),self.auth.model())}
    async fn current(&self,window:&WebviewWindow)->UiResult<()>{
        require(!self.closed&&self.token.is_some()&&self.stream.valid())?;
        verify(&self.admission,window,&self.peer,self.expires).await
    }
    async fn action(&self,window:&WebviewWindow,action:Action,display:String)->UiResult<ActionPermit>{
        self.current(window).await?;
        let generation=self.admission.window_generation();
        let id=map(self.actions.request_local(window,generation,&self.machine.binding,action,display))?;
        struct Revoke(Arc<NativeActionSlot>,ActionId);impl Drop for Revoke{fn drop(&mut self){self.0.revoke(self.1);}}
        let _revoke=Revoke(self.actions.clone(),id);
        let deadline=self.expires.min(Instant::now()+Duration::from_secs(120));
        loop{
            self.current(window).await?;
            let decision={let pending=self.actions.pending.lock().map_err(|_|failed())?;
                pending.as_ref().filter(|p|p.id==id).map(|p|p.accepted)};
            match decision{
                Some(true)=>return map(self.actions.consume_local(window,generation,id,&self.machine.binding,action,Instant::now())),
                None=>return Err(failed()),Some(false)=>{}
            }
            require(Instant::now()<deadline)?;
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
    fn drain_idle(&mut self)->UiResult<()>{
        for _ in 0..64{
            require(self.stream.valid())?;
            match self.stream.rx.try_recv(){
                Ok(raw)=>require(idle_frame(&map(raw)?))?,
                Err(mpsc::error::TryRecvError::Empty)=>return Ok(()),
                Err(mpsc::error::TryRecvError::Disconnected)=>return Err(failed()),
            }
        }
        Err(failed())
    }
    async fn issue(&self,window:&WebviewWindow,wire:WireRequest)->UiResult<(u16,Zeroizing<Vec<u8>>)>{
        let WireRequest::OpenCodeHttp{method,path,body}=wire else{return Err(failed())};
        let method=match method{"GET"=>Method::Get,"POST"=>Method::Post,_=>return Err(failed())};
        let body=body.map(|v|serde_json::to_vec(&v)).transpose().map_err(|_|failed())?;
        request(&self.admission,window,&self.peer,self.token.as_ref(),method,path,body,self.expires).await
    }
    async fn dispatch(&mut self,window:&WebviewWindow,command:Command,kinds:&[ReplyKind])->UiResult<Option<[u8;32]>>{
        let request_id=match &command{Command::OpenCodePrompt{request,..}|Command::OpenCodeInterrupt{request,..}|Command::OpenCodeReadback{request,..}=>*request,_=>return Err(failed())};
        let wires=map(command.wire_requests())?;require(wires.len()==kinds.len())?;
        let mut session_digest=None;
        for (wire,kind) in wires.into_iter().zip(kinds.iter().copied()){
            self.current(window).await?;
            let (status,raw)=self.issue(window,wire).await?;
            if kind==ReplyKind::Session{let v=map(parse_session_list_json(raw.as_slice()))?;require(oauth::exact_session_model(&v["data"],self.auth)&&exact_bridge_permissions(&v["data"],self.repo_bridge))?;}
            map(self.ingress.as_mut().ok_or_else(failed)?.reply(&mut self.machine,kind,request_id,status,raw.as_slice()))?;
            if kind==ReplyKind::Session{session_digest=Some(sha(raw.as_slice()));}
        }
        self.current(window).await?;Ok(session_digest)
    }
    async fn verify_ready_session(&self,window:&WebviewWindow)->UiResult<()>{
        let session=&self.machine.binding.provider_session;
        let (status,raw)=request(&self.admission,window,&self.peer,self.token.as_ref(),Method::Get,map(super::oc_path(session,""))?,None,self.expires).await?;
        require(status==200&&sha(raw.as_slice())==self.ready_digest)?;
        let (status,raw)=request(&self.admission,window,&self.peer,self.token.as_ref(),Method::Get,"/api/session/active".into(),None,self.expires).await?;
        require(status==200)?;empty_provider_data(raw.as_slice(),true)?;
        let (status,raw)=request(&self.admission,window,&self.peer,self.token.as_ref(),Method::Get,map(super::oc_path(session,"/inbox"))?,None,self.expires).await?;
        require(status==200)?;empty_provider_data(raw.as_slice(),false)
    }
    async fn verify_active_session(&self,window:&WebviewWindow,run:Uuid)->UiResult<()>{
        let session=&self.machine.binding.provider_session;
        let (status,details)=request(&self.admission,window,&self.peer,self.token.as_ref(),Method::Get,map(super::oc_path(session,""))?,None,self.expires).await?;
        require(status==200)?;
        let v=map(parse_session_list_json(details.as_slice()))?;require(oauth::exact_session_model(&v["data"],self.auth)&&exact_bridge_permissions(&v["data"],self.repo_bridge))?;
        let (status,active)=request(&self.admission,window,&self.peer,self.token.as_ref(),Method::Get,"/api/session/active".into(),None,self.expires).await?;
        require(status==200)?;
        map(self.ingress.as_ref().ok_or_else(failed)?.user_local_active_readback(&self.machine,run,details.as_slice(),active.as_slice()))
    }
    pub(crate) async fn send(&mut self,window:&WebviewWindow,prompt:String)->UiResult<Uuid>{
        self.current(window).await?;require(matches!(&self.machine.phase,Phase::Ready)&&super::display_safe_prompt(&prompt))?;
        let text=format!("Send this exact prompt once to the selected locally owned OpenCode {} service?\nCheckout: {}\n\n{}",OPENCODE_VERSION,self.admission.checkout().display(),prompt);
        let permit=self.action(window,Action::Prompt(sha(prompt.as_bytes())),text).await?;
        if self.drain_idle().is_err()||self.verify_ready_session(window).await.is_err()||self.drain_idle().is_err(){let _=self.close().await;return Err(failed())}
        let result=map(self.machine.begin(permit,prompt,Instant::now()))?;
        let (run,command)=result;
        let prepared=ProviderIngress::new(self.machine.binding.clone(),&self.initial,run,&command);
        match prepared{Ok(mut ingress)=>{
            if self.repo_bridge&&ingress.enable_user_local_repo_bridge().is_err(){let _=self.close().await;return Err(failed())}
            self.ingress=Some(ingress);
        },Err(_)=>{let _=self.close().await;return Err(failed())}}
        if self.dispatch(window,command,&[ReplyKind::Prompt]).await.is_err(){let _=self.close().await;return Err(failed())}
        Ok(run)
    }
    pub(crate) async fn cancel(&mut self,window:&WebviewWindow,run:Uuid)->UiResult<()>{
        self.current(window).await?;
        let Phase::Running(active)=&self.machine.phase else{return Err(failed())};
        require(active.id==run&&active.prompt_ack&&active.started&&active.abort.is_none()&&active.execution.is_none())?;
        let permit=self.action(window,Action::Abort(run),format!("Interrupt this owned local OpenCode session once? The provider interrupt is session-scoped; the native client checks the currently observed run immediately before sending.\nCheckout: {}\nRun: {}",self.admission.checkout().display(),run)).await?;
        if self.verify_active_session(window,run).await.is_err(){let _=self.close().await;return Err(failed())}
        let command=map(self.machine.abort(permit,run,Instant::now()))?;
        if self.ingress.as_mut().ok_or_else(failed)?.register(&command).is_err()||self.dispatch(window,command,&[ReplyKind::Abort]).await.is_err(){let _=self.close().await;return Err(failed())}
        Ok(())
    }
    pub(crate) fn repo_bridge_available()->bool{
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]{bridge_ipc::BridgeStage::preflight_available()}
        #[cfg(not(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows)))]{false}
    }
    pub(crate) fn provider_session(&self)->&str{&self.machine.binding.provider_session}
    pub(crate) async fn read_input(&mut self)->UiResult<OpenCodeInput>{
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))] if let Some(worker)=self.bridge_worker.as_mut(){return tokio::select!{
            frame=self.stream.next()=>frame.map(OpenCodeInput::Provider),
            event=worker.read_event()=>event.map(|event|OpenCodeInput::Capability(Box::new(event))),
        }}
        self.stream.next().await.map(OpenCodeInput::Provider)
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    pub(crate) async fn repo_call_witness(&mut self,window:&WebviewWindow,run:Uuid,invocation:&Invocation,consume:bool)->UiResult<bool>{
        self.current(window).await?;require(self.repo_bridge&&self.bridge_stage.is_some()&&self.bridge_worker.is_some())?;
        map(self.ingress.as_mut().ok_or_else(failed)?.user_local_repo_call_witness(&self.machine,run,&invocation.session,&invocation.message,&invocation.call,consume))
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    pub(crate) async fn bridge_verify(&self,window:&WebviewWindow,run:Uuid)->UiResult<()>{
        self.current(window).await?;require(self.repo_bridge)?;
        let stage=self.bridge_stage.as_ref().ok_or_else(failed)?;
        self.verify_active_session(window,run).await?;
        verify_bridge_plugins(&self.admission,window,&self.peer,self.token.as_ref().ok_or_else(failed)?,stage,self.expires).await?;
        self.current(window).await
    }
    async fn accept_inner(&mut self,window:&WebviewWindow,raw:Vec<u8>)->UiResult<Option<LocalRunEvent>>{
        self.current(window).await?;
        if !matches!(&self.machine.phase,Phase::Running(_)){
            // Before a prompt and after a consumed terminal, no event can
            // silently create a run. Only the pinned actual heartbeat.
            require(idle_frame(&raw))?;return Ok(None)
        }
        if idle_frame(&raw){return Ok(None)}
        map(self.ingress.as_mut().ok_or_else(failed)?.push(&mut self.machine,&raw))?;
        let Phase::Running(active)=&self.machine.phase else{return Err(failed())};
        let run=active.id;let execution=active.execution;let ready=execution.is_some()&&active.prompt_ack&&active.started&&active.abort.is_none_or(|(_,ack)|ack);
        if !ready{
            let assistant_text=map(String::from_utf8(active.stream.clone()))?;
            return Ok(Some(LocalRunEvent{run,assistant_text,state:LocalRunState::Running}))
        }
        let command=map(self.machine.readback(run))?;
        let with_assistant=matches!(&command,Command::OpenCodeReadback{assistant_message_id:Some(_),..});
        map(self.ingress.as_mut().ok_or_else(failed)?.register(&command))?;
        let mut kinds=vec![ReplyKind::Session];if with_assistant{kinds.push(ReplyKind::Assistant);}
        kinds.extend([ReplyKind::Active,ReplyKind::Inbox]);
        let digest=self.dispatch(window,command,&kinds).await?;
        require(self.ingress.as_ref().is_some_and(ProviderIngress::quiescent))?;
        self.drain_idle()?;
        let Phase::Running(active)=&self.machine.phase else{return Err(failed())};
        let assistant_text=map(String::from_utf8(active.stream.clone()))?;
        let outcome=map(self.machine.terminal(run))?;
        let state=match outcome{
            Outcome::Completed=>{self.completed=Some(CompletedSession{digest:digest.ok_or_else(failed)?,run});LocalRunState::Completed},
            Outcome::Failed=>{self.completed=None;LocalRunState::Failed},
            Outcome::Cancelled=>{self.completed=None;LocalRunState::Cancelled},
        };
        self.current(window).await?;
        Ok(Some(LocalRunEvent{run,assistant_text,state}))
    }
    pub(crate) async fn accept_frame(&mut self,window:&WebviewWindow,raw:Vec<u8>)->UiResult<Option<LocalRunEvent>>{
        let result=self.accept_inner(window,raw).await;
        if result.is_err(){let _=self.close().await;}result
    }
    pub(crate) async fn resume(&mut self,window:&WebviewWindow)->UiResult<()>{
        self.current(window).await?;require(matches!(&self.machine.phase,Phase::Taken))?;
        let previous=self.completed.as_ref().ok_or_else(failed)?;
        map(confirm_action(&self.admission,window,"Resume exact previously completed local OpenCode session",
            format!("Resume the exact previously completed session in this same still-owned local process?\nCheckout: {}\nPrevious run: {}\nNo account or cross-restart session is inferred.",self.admission.checkout().display(),previous.run),"Resume once").await)?;
        self.current(window).await?;
        if self.drain_idle().is_err(){let _=self.close().await;return Err(failed())}
        let digest=self.completed.as_ref().ok_or_else(failed)?.digest;
        let session=self.machine.binding.provider_session.clone();
        let directory=self.admission.checkout().to_str().ok_or_else(failed)?.to_owned();
        if self.stream.stop().await.is_err(){let _=self.close().await;return Err(failed())}
        let token=self.token.as_ref().ok_or_else(failed)?.clone();
        let result=bootstrap(&self.admission,window,&self.peer,&token,&session,&directory,Some(digest),self.expires,self.auth,self.repo_bridge).await;
        let (initial,sse,ready_digest)=match result{Ok(v)=>v,Err(_)=>{let _=self.close().await;return Err(failed())}};
        self.machine=map(Machine::bind(native_binding(&self.admission,&self.peer,session,self.auth)?,Capabilities{subscribe:true,send:true,cancel:true}))?;
        self.initial=initial;self.ready_digest=ready_digest;self.ingress=None;self.completed=None;self.stream=StreamOwner::start(self.peer.clone(),sse,self.expires);
        Ok(())
    }
    pub(crate) async fn close(&mut self)->UiResult<()>{
        // Close only the owned stdio child (its local password lease ends).
        // No unrelated process, session, provider logout or credential access.
        self.closed=true;self.machine.retire();self.actions.close();self.completed=None;self.ingress=None;drop(self.token.take());
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))] if let Some(mut worker)=self.bridge_worker.take(){worker.retire();}
        let stream=self.stream.stop().await;
        let peer=self.peer.clone();let child=map(map(tokio::task::spawn_blocking(move||peer.close()).await)?);
        child?;stream
    }
}
impl Drop for OpenCodeClient{fn drop(&mut self){self.closed=true;self.actions.close();drop(self.token.take());self.stream.stop.store(true,Ordering::Release);}}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn actual_server_info_requires_exact_pid_version_and_origin(){
        let base=serde_json::json!({"version":"2.3.2","pid":123,"hostname":"fixture","urls":["http://127.0.0.1:3210"],"paths":{"tmp":"/tmp"}});
        assert!(validate_info(&serde_json::to_vec(&base).unwrap(),123,"http://127.0.0.1:3210").is_ok());
        for (key,value) in [("version",serde_json::json!("2.3.3")),("pid",serde_json::json!(456)),("urls",serde_json::json!(["http://127.0.0.1:3211"]))]{
            let mut bad=base.clone();bad[key]=value;assert!(validate_info(&serde_json::to_vec(&bad).unwrap(),123,"http://127.0.0.1:3210").is_err());
        }
    }
    #[test]
    fn fresh_exact_session_and_only_actual_idle_heartbeat(){
        let base=serde_json::json!({"data":{"id":"ses_fixture","projectID":"project_fixture","model":{"id":"auto","providerID":"github-copilot"},"location":{"directory":"/fixture/repo"},"time":{"created":1,"updated":1}}});
        assert!(validate_fresh_create(&serde_json::to_vec(&base).unwrap(),"ses_fixture","/fixture/repo",OpenCodeAuthInput::GithubCopilot,false).is_ok());
        for (key,value) in [("id",serde_json::json!("ses_foreign")),("location",serde_json::json!({"directory":"/other"})),("model",serde_json::json!({"id":"auto","providerID":"other"})),("outcome",serde_json::json!("succeeded")),("parentID",serde_json::json!("ses_parent"))]{
            let mut bad=base.clone();bad["data"][key]=value;assert!(validate_fresh_create(&serde_json::to_vec(&bad).unwrap(),"ses_fixture","/fixture/repo",OpenCodeAuthInput::GithubCopilot,false).is_err());
        }
        assert!(idle_frame(b": heartbeat\n\n"));assert!(!idle_frame(b"data: {}\n\n"));
        assert!(empty_provider_data(br#"{"data":{}}"#,true).is_ok());assert!(empty_provider_data(br#"{"data":[]}"#,false).is_ok());
        for bad in [br#"{"data":{"ses_other":{"type":"running"}}}"#.as_slice(),br#"{"data":[]}"#.as_slice(),br#"{"data":{},"extra":1}"#.as_slice()]{assert!(empty_provider_data(bad,true).is_err());}
    }
}
