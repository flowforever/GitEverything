//! User-level local adapter actor, separate from release-signed external
//! transaction authority and existing built-in Core Agent. At most one live
//! local session per app. Renderer only requests scoped actions and acks.
use crate::extensions::broker::harness_selection::host_context::{user_local::{self,LocalAdmission,LocalProvider},verify_user_local_operation_window,user_local_available};
use super::{local_user_pi::PiClient,user_local_open_code::{OpenCodeClient,OpenCodeInput},local_user_pi_bridge::{self,PiBridge,Callback,CallbackKey}};
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
use super::user_local_open_code::{BridgeEvent,Invocation};
use crate::extensions::broker::{capability_registry::user_local_agent::LocalAgentRunPermit,worker_activation::user_mode::UserModeRuntime};
use serde::{Serialize,Deserialize};
use std::{sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use tauri::{Manager,WebviewWindow,State,ipc::Channel};
use tokio::sync::{mpsc,oneshot,watch};
use uuid::Uuid;
type Result<T>=std::result::Result<T,String>;
const MAX_SEQUENCE:u64=4096;
const ACK_TTL:Duration=Duration::from_secs(30);
const ACTOR_TTL:Duration=Duration::from_secs(180);
#[derive(Clone,Copy,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) enum LocalProviderInput{Pi,OpenCode}
impl LocalProviderInput{
    fn native(self)->LocalProvider{match self{Self::Pi=>LocalProvider::Pi,Self::OpenCode=>LocalProvider::OpenCode}}
    fn version(self)->&'static str{match self{Self::Pi=>"1.12.0",Self::OpenCode=>"2.3.2"}}
}
#[derive(Clone,Copy,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) enum OpenCodeAuthInput{GithubCopilot,OpenAiCodex}
#[derive(Clone,Copy,PartialEq,Eq,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) enum LocalRunState{Running,Completed,Failed,Cancelled,Disconnected}
pub(crate) struct LocalRunEvent{pub(crate) run:Uuid,pub(crate) assistant_text:String,pub(crate) state:LocalRunState}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct LocalEnvelope{
    session_id:String,sequence:u64,run_id:Option<String>,state:LocalRunState,assistant_text:String,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct LocalSessionInfo{
    session_id:String,provider:LocalProviderInput,version:&'static str,expires_in_seconds:u64,
    provider_account_verified:bool,signed_extension:bool,coding_tools:bool,repo_context:bool,
    executable_sha256:String,entrypoint_sha256:Option<String>,open_code_auth:Option<OpenCodeAuthInput>,
    model_provider:String,model_id:String,
}
enum Adapter {Pi(Box<PiClient>),OpenCode(Box<OpenCodeClient>)}
impl Adapter{
    fn admission(&self)->&LocalAdmission{match self{Self::Pi(p)=>p.admission(),Self::OpenCode(p)=>p.admission()}}
    fn model_metadata(&self)->(&str,&str){match self{Self::Pi(p)=>p.model_metadata(),Self::OpenCode(p)=>p.model_metadata()}}
    fn take_pi_bridge(&mut self)->Option<PiBridge>{match self{Self::Pi(p)=>p.take_bridge(),Self::OpenCode(_)=>None}}
    fn pi_bridge_positive(&self,run:Uuid)->Option<&str>{match self{Self::Pi(p)=>p.bridge_positive(run),Self::OpenCode(_)=>None}}
    fn pi_bridge_callback_current(&self,run:Uuid,key:&CallbackKey)->bool{match self{Self::Pi(p)=>p.bridge_callback_current(run,key),Self::OpenCode(_)=>false}}
    async fn connect(provider:LocalProviderInput,admission:LocalAdmission,window:&WebviewWindow,auth:Option<OpenCodeAuthInput>)->Result<Self>{
        match (provider,auth){
            (LocalProviderInput::Pi,None)=>PiClient::connect(admission,window).await.map(|a|Self::Pi(Box::new(a))),
            (LocalProviderInput::OpenCode,Some(auth))=>OpenCodeClient::connect(admission,window,auth).await.map(|a|Self::OpenCode(Box::new(a))),
            _=>Err("local Harness authentication method invalid".into()),
        }
    }
    async fn send(&mut self,w:&WebviewWindow,prompt:String)->Result<Uuid>{
        match self{Self::Pi(p)=>p.send(w,prompt).await,Self::OpenCode(p)=>p.send(w,prompt).await}
    }
    async fn cancel(&mut self,w:&WebviewWindow,run:Uuid)->Result<()>{
        match self{Self::Pi(p)=>p.cancel(w,run).await,Self::OpenCode(p)=>p.cancel(w,run).await}
    }
    async fn resume(&mut self,w:&WebviewWindow)->Result<()>{
        match self{Self::Pi(p)=>p.resume(w).await,Self::OpenCode(p)=>p.resume(w).await}
    }
    async fn read_frame(&mut self)->Result<OpenCodeInput>{
        match self{Self::Pi(p)=>p.read_frame().await.map(OpenCodeInput::Provider),Self::OpenCode(p)=>p.read_input().await}
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    async fn open_repo_witness(&mut self,w:&WebviewWindow,run:Uuid,call:&Invocation,consume:bool)->Result<bool>{
        match self{Self::OpenCode(p)=>p.repo_call_witness(w,run,call,consume).await,Self::Pi(_)=>Err("local OpenCode bridge unavailable".into())}
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    async fn open_bridge_verify(&self,w:&WebviewWindow,run:Uuid)->Result<()>{
        match self{Self::OpenCode(p)=>p.bridge_verify(w,run).await,Self::Pi(_)=>Err("local OpenCode bridge unavailable".into())}
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    fn open_provider_session(&self)->Option<&str>{match self{Self::OpenCode(p)=>Some(p.provider_session()),Self::Pi(_)=>None}}
    async fn accept_frame(&mut self,w:&WebviewWindow,frame:Vec<u8>)->Result<Option<LocalRunEvent>>{
        match self{Self::Pi(p)=>p.accept_frame(w,frame).await,Self::OpenCode(p)=>p.accept_frame(w,frame).await}
    }
    async fn close(&mut self)->Result<()>{match self{Self::Pi(p)=>p.close().await,Self::OpenCode(p)=>p.close().await}}
}
enum Request{
    Send{prompt:String,reply:oneshot::Sender<Result<Uuid>>},
    Cancel{run:Uuid,reply:oneshot::Sender<Result<()>>},
    Resume{reply:oneshot::Sender<Result<()>>},
    Ack{sequence:u64,reply:oneshot::Sender<Result<()>>},
}
#[derive(Clone)]
struct Handle{session:Uuid,window:Uuid,tx:mpsc::Sender<Request>,retired:Arc<AtomicBool>,stop:watch::Sender<bool>,closed:watch::Receiver<Option<Result<()>>>}
#[derive(Default)]
struct Registry{reserved:Option<Uuid>,active:Option<Handle>}
#[derive(Clone,Default)]
pub(crate) struct UserLocalRuntime(Arc<Mutex<Registry>>);
struct Reservation{registry:UserLocalRuntime,id:Uuid}
impl Drop for Reservation{
    fn drop(&mut self){
        if let Ok(mut r)=self.registry.0.lock(){if r.reserved==Some(self.id){r.reserved=None;}}
    }
}
impl UserLocalRuntime{
    fn reserve(&self)->Result<Reservation>{
        let mut r=self.0.lock().map_err(|_|"local Harness runtime unavailable")?;
        if r.reserved.is_some()||r.active.is_some(){return Err("disconnect the existing local Harness first".into())}
        let id=Uuid::new_v4();r.reserved=Some(id);
        Ok(Reservation{registry:self.clone(),id})
    }
    fn install(&self,reservation:&Reservation,handle:Handle)->Result<()>{
        let mut r=self.0.lock().map_err(|_|"local Harness runtime unavailable")?;
        if r.reserved!=Some(reservation.id)||r.active.is_some(){return Err("local Harness reservation stale".into())}
        r.reserved=None;r.active=Some(handle);Ok(())
    }
    fn retire(&self,session:Uuid){
        if let Ok(mut r)=self.0.lock(){if r.active.as_ref().is_some_and(|h|h.session==session){r.active=None;}}
    }
    fn lookup(&self,w:&WebviewWindow,session:&str)->Result<Handle>{
        let id=canonical_uuid(session)?;
        let r=self.0.lock().map_err(|_|"local Harness runtime unavailable")?;
        let handle=r.active.as_ref().filter(|h|h.session==id).ok_or("local Harness session stale")?;
        if !verify_user_local_operation_window(w,handle.window,false){return Err("local Harness window stale".into())}
        Ok(handle.clone())
    }
}
fn canonical_uuid(v:&str)->Result<Uuid>{
    Uuid::parse_str(v).ok().filter(|u|!u.is_nil()&&u.to_string()==v).ok_or_else(||"local Harness identifier invalid".into())
}
async fn request<T>(handle:Handle,build:impl FnOnce(oneshot::Sender<Result<T>>)->Request)->Result<T>{
    let (tx,rx)=oneshot::channel();
    // Never wait on a full queue while a native confirmation is active.
    handle.tx.try_send(build(tx)).map_err(|_|"local Harness action queue busy")?;
    tokio::time::timeout(ACTOR_TTL,rx).await.map_err(|_|"local Harness action timed out")?.map_err(|_|"local Harness session closed")?
}
/// One-slot owner-bound channel. A delivery must be applied and then acked
/// by the exact session/window/sequence before another frame is read.
struct Delivery{sequence:u64,pending:Option<(u64,Instant)>}
impl Delivery{
    fn new()->Self{Self{sequence:0,pending:None}}
    fn emit(&mut self,channel:&Channel<LocalEnvelope>,session:Uuid,event:LocalRunEvent)->Result<()>{
        if self.pending.is_some()||event.run.is_nil()||event.assistant_text.len()>64*1024||event.state==LocalRunState::Disconnected{
            return Err("local Harness delivery invalid".into())
        }
        let n=self.sequence.checked_add(1).filter(|n|*n<MAX_SEQUENCE).ok_or("local Harness delivery limit")?;
        channel.send(LocalEnvelope{session_id:session.to_string(),sequence:n,run_id:Some(event.run.to_string()),
            state:event.state,assistant_text:event.assistant_text}).map_err(|_|"local Harness channel closed")?;
        self.sequence=n;self.pending=Some((n,Instant::now()+ACK_TTL));Ok(())
    }
    fn ack(&mut self,sequence:u64)->Result<()>{
        if self.pending.is_none_or(|(expected,deadline)|expected!=sequence||deadline<=Instant::now()){
            return Err("local Harness delivery acknowledgement stale".into())
        }
        self.pending=None;Ok(())
    }
}
enum Input{Request(Option<Request>),Frame(Result<OpenCodeInput>),Capability(Result<Callback>),Tick,Retired}
// Separate native OpenCode bridge state, not shared Pi wire identity.
#[derive(Default)]
struct OpenBridgeState{
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]pending:Option<(Invocation,oneshot::Sender<Result<String>>,Instant)>,
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]offered:Option<(Invocation,String,Uuid,Instant)>,
}
impl OpenBridgeState{
    fn has_pending(&self)->bool{
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]{self.pending.is_some()||self.offered.is_some()}
        #[cfg(not(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows)))]{false}
    }
}
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
fn open_bridge_receipt()->Result<String>{
    use ring::rand::{SecureRandom,SystemRandom};
    let mut bytes=[0u8;32];SystemRandom::new().fill(&mut bytes).map_err(|_|"local OpenCode bridge entropy unavailable")?;
    if bytes.iter().all(|b|*b==0){return Err("local OpenCode bridge entropy unavailable".into())}
    Ok(bytes.iter().map(|b|format!("{b:02x}")).collect())
}
struct ActorRetirement{registry:UserLocalRuntime,session:Uuid,closed:watch::Sender<Option<Result<()>>>,result:Option<Result<()>>}
impl Drop for ActorRetirement{fn drop(&mut self){self.registry.retire(self.session);let _=self.closed.send_replace(Some(self.result.take().unwrap_or_else(||Err("local Harness cleanup unverified".into()))));}}
async fn wait_retired(stop:&mut watch::Receiver<bool>,owner:&mut watch::Receiver<Option<Uuid>>,expected:Uuid,expires:Instant){
    loop{
        if *stop.borrow()||*owner.borrow()!=Some(expected)||Instant::now()>=expires{return}
        tokio::select!{
            r=stop.changed()=>{if r.is_err(){return}},
            r=owner.changed()=>{if r.is_err(){return}},
            _=tokio::time::sleep_until(tokio::time::Instant::from_std(expires))=>return,
        }
    }
}
// Exact owner, transport, channel and lifecycle watch are intentionally
// explicit; the actor owns all of them for the whole connection.
#[allow(clippy::too_many_arguments)]
async fn run_actor(mut adapter:Adapter,window:WebviewWindow,registry:UserLocalRuntime,session:Uuid,
    channel:Channel<LocalEnvelope>,mut requests:mpsc::Receiver<Request>,mut stop:watch::Receiver<bool>,closed:watch::Sender<Option<Result<()>>>){
    let mut retirement=ActorRetirement{registry,session,closed,result:None};
    let generation=adapter.admission().window_generation();let expires=adapter.admission().expires();
    let mut owner=adapter.admission().watch_window();
    let mut delivery=Delivery::new();
    let mut active:Option<Uuid>=None;
    let mut bridge=adapter.take_pi_bridge();
    let mut local_run:Option<LocalAgentRunPermit>=None;
    let mut pending_callback:Option<CallbackKey>=None;
    let mut offered:Option<(CallbackKey,String,Uuid)>=None;
    let mut open=OpenBridgeState::default();
    let mut can_resume=false;
    let mut retire_after_ack=false;
    let mut tick=tokio::time::interval(Duration::from_millis(250));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut next_full=Instant::now()+Duration::from_secs(15);
    loop {
        if !adapter.admission().current(&window)||delivery.pending.is_some_and(|(_,expiry)|expiry<=Instant::now()){break}
        // The actual provider event and the separate suspended native
        // callback can arrive in either order. Hold at most one callback
        // briefly; never use the observed tool record as authorization.
        if let Some(key)=pending_callback.as_ref(){
            let Some(run)=active else{break};
            let Some(transport)=bridge.as_mut() else{break};
            let Ok(deadline)=transport.request_deadline(key) else{break};
            if adapter.pi_bridge_callback_current(run,key){
                if local_run.is_none(){
                    let Some(provider_session)=adapter.pi_bridge_positive(run) else{break};
                    let Ok(permit)=LocalAgentRunPermit::from_positive_run(adapter.admission(),&window,session,run,provider_session)else{break};
                    local_run=Some(permit);
                }
                let Some(permit)=local_run.as_ref() else{break};
                if !permit.scope().matches_callback(&key.session,run)||!permit.scope().confirm_current(adapter.admission(),&window,deadline){break}
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=transport.offer(key)=>Some(r)};
                let Some(Ok(receipt))=result else{break};
                offered=Some((key.clone(),receipt,run));pending_callback.take();
            }
        }
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
        if let Some((invocation,_,until))=open.pending.as_ref(){
            let Some(run)=active else{break};
            if Instant::now()>=*until{break}
            let observed=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.open_repo_witness(&window,run,invocation,false)=>Some(r)};
            match observed{
                Some(Ok(false))=>{}, // callback before the already-published SSE reaches actor
                Some(Ok(true))=>{
                    let Some((invocation,reply,_))=open.pending.take()else{break};
                    let deadline=expires.min(Instant::now()+Duration::from_secs(135));
                    let current=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.open_bridge_verify(&window,run)=>Some(r)};
                    if !matches!(current,Some(Ok(()))){break}
                    let allowed=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,
                        r=user_local::confirm_action(adapter.admission(),&window,"Allow OpenCode to read GitEverything Repo Context once",
                            format!("The exact selected local OpenCode read-only Session requested repository context for {}. Allow the named Core capability to return only repository/worktree/revision identifiers? No file content or write access.",adapter.admission().checkout().display()),"Allow read once")=>Some(r)};
                    if !matches!(allowed,Some(Ok(()))){let _=reply.send(Err("local repository-context read declined".into()));break}
                    let current=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.open_bridge_verify(&window,run)=>Some(r)};
                    if !matches!(current,Some(Ok(()))){break}
                    if local_run.is_none(){
                        let Some(provider_session)=adapter.open_provider_session()else{break};
                        let Ok(permit)=LocalAgentRunPermit::from_positive_run(adapter.admission(),&window,session,run,provider_session)else{break};
                        local_run=Some(permit);
                    }
                    let Some(permit)=local_run.as_ref()else{break};let scope=permit.scope();
                    if !scope.matches_callback(&invocation.session,run)||!scope.confirm_current(adapter.admission(),&window,deadline){break}
                    let Ok(receipt)=open_bridge_receipt()else{break};
                    if !matches!(scope.with_current(adapter.admission(),&window,deadline,||reply.send(Ok(receipt.clone()))),Ok(Ok(()))){break}
                    open.offered=Some((invocation,receipt,run,deadline));
                },
                _=>break,
            }
        }
        let input=tokio::select!{
            biased;
            _=wait_retired(&mut stop,&mut owner,generation,expires)=>Input::Retired,
            request=requests.recv()=>Input::Request(request),
            _=tick.tick()=>Input::Tick,
            callback=async{bridge.as_mut().ok_or_else(||"local Pi bridge unavailable".to_owned())?.next().await},if bridge.is_some()&&pending_callback.is_none()=>Input::Capability(callback),
            frame=adapter.read_frame(),if delivery.pending.is_none()&&!can_resume&&!retire_after_ack=>Input::Frame(frame),
        };
        match input{
            Input::Tick=>{
                // Actual complete Git+file provenance periodically and
                // independently before native dispatch/terminal; cheap owner
                // directory identity check above gates every projection.
                if Instant::now()>=next_full {
                    if adapter.admission().verify(&window).await.is_err(){break}
                    next_full=Instant::now()+Duration::from_secs(15);
                }
            },
            Input::Request(None)|Input::Retired|Input::Capability(Err(_))=>break,
            Input::Capability(Ok(Callback::Request(key)))=>{
                if active.is_none()||offered.is_some()||pending_callback.is_some(){break}
                pending_callback=Some(key);
            },
            Input::Capability(Ok(Callback::Accept(key,receipt)))=>{
                let Some((expected,token,run))=offered.take()else{break};
                if key!=expected||receipt!=token||active!=Some(run)||!adapter.pi_bridge_callback_current(run,&key){break}
                let Some(permit)=local_run.as_ref()else{break};
                let Some(transport)=bridge.as_mut()else{break};
                let Ok(deadline)=transport.verify_accept(&key,&receipt)else{break};
                let scope=permit.scope();
                if !scope.matches_callback(&key.session,run)||!scope.confirm_current(adapter.admission(),&window,deadline){break}
                let Some(runtime)=window.app_handle().try_state::<UserModeRuntime>()else{break};
                // The actual managed user-mode Registry, distinct native
                // local Agent principal, Core read-only provider, no spoofed
                // signed Agent/account or plugin consumer installation.
                let read=runtime.capability_broker().read_local_agent_repo_context(scope,adapter.admission(),&window,deadline);
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=read=>Some(r)};
                let Some(Ok(value))=result else{break};
                let current=||scope.logical_current(adapter.admission(),&window,deadline)&&adapter.pi_bridge_callback_current(run,&key);
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=transport.accept(&key,&receipt,value,scope,adapter.admission(),&window,current)=>Some(r)};
                if !matches!(result,Some(Ok(()))){break}
            },
            Input::Request(Some(Request::Ack{sequence,reply}))=>{
                let result=delivery.ack(sequence);let accepted=result.is_ok();let _=reply.send(result);
                if accepted&&retire_after_ack{break}
            },
            Input::Request(Some(Request::Send{prompt,reply}))=>{
                if active.is_some()||delivery.pending.is_some()||can_resume{
                    let _=reply.send(Err("local Harness must be idle and resumed".into()));continue
                }
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.send(&window,prompt)=>Some(r)};
                let Some(result)=result else{let _=reply.send(Err("local Harness owner retired".into()));break};
                match result{
                    Ok(run) if !run.is_nil()=>{local_run.take();active=Some(run);let _=reply.send(Ok(run));}
                    Ok(_)=>{let _=reply.send(Err("local Harness run invalid".into()));break}
                    Err(e)=>{
                        let decline=e=="native confirmation declined";
                        let _=reply.send(Err(e));if !decline{break}
                    }
                }
            },
            Input::Request(Some(Request::Cancel{run,reply}))=>{
                if active!=Some(run){let _=reply.send(Err("local Harness run stale".into()));continue}
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.cancel(&window,run)=>Some(r)};
                let Some(result)=result else{let _=reply.send(Err("local Harness owner retired".into()));break};
                match result{
                    Ok(())=>{local_run.take();if pending_callback.is_some()||offered.is_some()||open.has_pending(){let _=reply.send(Ok(()));break}let _=reply.send(Ok(()));}
                    Err(e)=>{
                        let recoverable=e=="native confirmation declined"||e=="local Pi not ready to cancel";
                        let _=reply.send(Err(e));if !recoverable{break}
                    }
                }
            },
            Input::Request(Some(Request::Resume{reply}))=>{
                if active.is_some()||delivery.pending.is_some()||!can_resume{
                    let _=reply.send(Err("local Harness has no verified terminal turn to resume".into()));continue
                }
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.resume(&window)=>Some(r)};
                let Some(result)=result else{let _=reply.send(Err("local Harness owner retired".into()));break};
                match result{
                    Ok(())=>{can_resume=false;let _=reply.send(Ok(()));}
                    Err(e)=>{let decline=e=="native confirmation declined";let _=reply.send(Err(e));if !decline{break}}
                }
            },
            #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
            Input::Frame(Ok(OpenCodeInput::Capability(event)))=>match *event{
            BridgeEvent::Offer{invocation,reply}=>{
                if active.is_none()||open.has_pending()||bridge.is_some(){break}
                open.pending=Some((invocation,reply,Instant::now()+Duration::from_secs(5)));
            },
            BridgeEvent::Accepted{invocation,receipt,mut channel,reply}=>{
                let Some((expected,token,run,deadline))=open.offered.take()else{break};
                if invocation!=expected||receipt!=token||active!=Some(run)||Instant::now()>=deadline{break}
                let current=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.open_bridge_verify(&window,run)=>Some(r)};
                if !matches!(current,Some(Ok(()))){break}
                let witness=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.open_repo_witness(&window,run,&invocation,true)=>Some(r)};
                if !matches!(witness,Some(Ok(true))){break}
                let Some(permit)=local_run.as_ref()else{break};let scope=permit.scope();
                if !scope.matches_callback(&invocation.session,run)||!scope.confirm_current(adapter.admission(),&window,deadline){break}
                let Some(runtime)=window.app_handle().try_state::<UserModeRuntime>()else{break};
                if !matches!(tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=channel.verify_accept()=>Some(r)},Some(Ok(()))){break}
                let read=runtime.capability_broker().read_local_agent_repo_context(scope,adapter.admission(),&window,deadline);
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=read=>Some(r)};
                let Some(Ok(value))=result else{break};
                if !scope.logical_current(adapter.admission(),&window,deadline){break}
                // Actual data is written by the actor through the same native
                // owner lock on each nonblocking write, never handed to a
                // background worker with a stale/revoked scope.
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,
                    r=channel.write_capability_result(&invocation,&receipt,value,scope,adapter.admission(),&window,deadline)=>Some(r)};
                if !matches!(result,Some(Ok(())))||reply.send(Ok(channel)).is_err(){break}
            },
            },
            Input::Frame(Ok(OpenCodeInput::Provider(frame)))=>{
                let result=tokio::select!{biased;_=wait_retired(&mut stop,&mut owner,generation,expires)=>None,r=adapter.accept_frame(&window,frame)=>Some(r)};
                let event=match result{Some(Ok(e))=>e,_=>break};
                if let Some(event)=event{
                    if active!=Some(event.run)||!adapter.admission().current(&window){break}
                    if event.state!=LocalRunState::Running {
                        local_run.take();if pending_callback.is_some()||offered.is_some()||open.has_pending(){break}
                        active=None;can_resume=event.state==LocalRunState::Completed;retire_after_ack = !can_resume;
                    }
                    if delivery.emit(&channel,session,event).is_err(){break}
                }
            },
            Input::Frame(Err(_))=>break,
        }
    }
    // Only actual native owned session closed. No fabricated cancellation or
    // successful terminal result after I/O/owner timeout/bad protocol.
    drop(local_run);drop(bridge);
    retirement.result=Some(adapter.close().await);
    if retirement.result.as_ref().is_some_and(|r|r.is_ok())&&verify_user_local_operation_window(&window,adapter.admission().window_generation(),false)&&delivery.pending.is_none(){
        if let Some(sequence)=delivery.sequence.checked_add(1).filter(|n|*n<=MAX_SEQUENCE){
            let _=channel.send(LocalEnvelope{session_id:session.to_string(),sequence,run_id:active.map(|r|r.to_string()),
                state:LocalRunState::Disconnected,assistant_text:String::new()});
        }
    }
}
#[tauri::command]
pub(crate) async fn user_local_harness_available(window:WebviewWindow)->bool{user_local_available(&window)}
#[tauri::command]
pub(crate) async fn user_local_repo_context_available(window:WebviewWindow)->bool{
    user_local_available(&window)&&local_user_pi_bridge::available()&&window.app_handle().try_state::<UserModeRuntime>().is_some()
}
#[tauri::command]
pub(crate) async fn user_local_opencode_repo_context_available(window:WebviewWindow)->bool{
    if !user_local_available(&window)||window.app_handle().try_state::<UserModeRuntime>().is_none(){return false}
    // This provider preflight checks actual managed configuration paths
    // (and the Windows native account/ProgramData), unlike Pi's embedded
    // module digest. A timed-out scan keeps the existing bounded IO slot
    // until it really finishes. No blocking filesystem work on the UI.
    let observed=(||{
        let host=window.app_handle().try_state::<crate::extensions::broker::harness_selection::host_context::HostContexts>()?;
        let generation=*host.watch_window_generation().borrow();
        Some((host.try_local_profile_io()?,generation?))
    })();
    let Some((permit,generation))=observed else{return false};
    if !verify_user_local_operation_window(&window,generation,false){return false}
    let work=tauri::async_runtime::spawn_blocking(move||{
        let _permit=permit;
        OpenCodeClient::repo_bridge_available()
    });
    matches!(tokio::time::timeout(Duration::from_secs(20),work).await,Ok(Ok(true)))&&
        verify_user_local_operation_window(&window,generation,false)&&window.app_handle().try_state::<UserModeRuntime>().is_some()
}
#[tauri::command]
pub(crate) async fn user_local_harness_start(window:WebviewWindow,state:State<'_,UserLocalRuntime>,
    provider:LocalProviderInput,coding_tools:bool,open_code_auth:Option<OpenCodeAuthInput>,repo_context:Option<bool>,channel:Channel<LocalEnvelope>)->Result<LocalSessionInfo>{
    if !matches!((provider,open_code_auth),(LocalProviderInput::Pi,None)|(LocalProviderInput::OpenCode,Some(_))){return Err("local Harness authentication method invalid".into())}
    let registry=(*state).clone();
    let reservation=registry.reserve()?;
    let repo_context=repo_context.unwrap_or(false);
    if repo_context&&(coding_tools||!match provider{LocalProviderInput::Pi=>user_local_repo_context_available(window.clone()).await,LocalProviderInput::OpenCode=>user_local_opencode_repo_context_available(window.clone()).await}){
        return Err("local repository-context bridge unavailable".into());
    }
    let admission=user_local::approve(&window,provider.native(),coding_tools,repo_context).await?;
    let window_generation=admission.window_generation();
    let(executable_sha256,entrypoint_sha256)=admission.fingerprints()?;
    let expires=admission.expires();
    let mut adapter=Adapter::connect(provider,admission,&window,open_code_auth).await?;
    if !adapter.admission().current(&window){adapter.close().await?;return Err("local Harness owner retired".into())}
    let(model_provider,model_id)=adapter.model_metadata();
    let valid=|s:&str|!s.is_empty()&&s.len()<=256&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b"_-.:/".contains(&b));
    if !valid(model_provider)||!valid(model_id){adapter.close().await?;return Err("local Harness model identity unavailable".into())}
    let(model_provider,model_id)=(model_provider.to_owned(),model_id.to_owned());
    let seconds=expires.saturating_duration_since(Instant::now()).as_secs();
    if seconds==0{adapter.close().await?;return Err("local Harness context expired".into())}
    let session=Uuid::new_v4();
    let(tx,rx)=mpsc::channel(8);
    let retired=adapter.admission().revocation();
    let(stop,stop_rx)=watch::channel(false);let(closed_tx,closed)=watch::channel(None);
    let handle=Handle{session,window:window_generation,tx,retired,stop,closed};
    if let Err(e)=registry.install(&reservation,handle){adapter.close().await?;return Err(e)}
    let info=LocalSessionInfo{session_id:session.to_string(),provider,version:provider.version(),expires_in_seconds:seconds,
        provider_account_verified:false,signed_extension:false,coding_tools,repo_context,executable_sha256,entrypoint_sha256,open_code_auth,model_provider,model_id};
    let _actor=tauri::async_runtime::spawn(run_actor(adapter,window,registry,session,channel,rx,stop_rx,closed_tx));
    Ok(info)
}
#[tauri::command]
pub(crate) async fn user_local_harness_send(window:WebviewWindow,state:State<'_,UserLocalRuntime>,session_id:String,prompt:String)->Result<String>{
    if prompt.is_empty()||prompt.len()>4096{return Err("local Harness prompt invalid".into())}
    request(state.lookup(&window,&session_id)?,|reply|Request::Send{prompt,reply}).await.map(|r|r.to_string())
}
#[tauri::command]
pub(crate) async fn user_local_harness_cancel(window:WebviewWindow,state:State<'_,UserLocalRuntime>,session_id:String,run_id:String)->Result<()>{
    let run=canonical_uuid(&run_id)?;
    request(state.lookup(&window,&session_id)?,|reply|Request::Cancel{run,reply}).await
}
#[tauri::command]
pub(crate) async fn user_local_harness_resume(window:WebviewWindow,state:State<'_,UserLocalRuntime>,session_id:String)->Result<()>{
    request(state.lookup(&window,&session_id)?,|reply|Request::Resume{reply}).await
}
#[tauri::command]
pub(crate) async fn user_local_harness_ack(window:WebviewWindow,state:State<'_,UserLocalRuntime>,session_id:String,sequence:u64)->Result<()>{
    request(state.lookup(&window,&session_id)?,|reply|Request::Ack{sequence,reply}).await
}
#[tauri::command]
pub(crate) async fn user_local_harness_disconnect(window:WebviewWindow,state:State<'_,UserLocalRuntime>,session_id:String)->Result<()>{
    let mut handle=state.lookup(&window,&session_id)?;
    handle.retired.store(true,Ordering::Release);let _=handle.stop.send_replace(true);
    let wait=async{loop{if let Some(result)=handle.closed.borrow().clone(){return result}handle.closed.changed().await.map_err(|_|"local Harness retirement unavailable")?;}};
    tokio::time::timeout(Duration::from_secs(10),wait).await.map_err(|_|"local Harness disconnect still pending")?
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn local_runtime_reservation_never_replaces_an_active_or_pending_session(){
        let r=UserLocalRuntime::default();let first=r.reserve().unwrap();
        assert!(r.reserve().is_err());
        let(tx,_)=mpsc::channel(1);let session=Uuid::new_v4();
        let(stop,_)=watch::channel(false);let(_,closed)=watch::channel(None);
        r.install(&first,Handle{session,window:Uuid::new_v4(),tx,retired:Arc::new(AtomicBool::new(false)),stop,closed}).unwrap();
        drop(first);assert!(r.reserve().is_err());r.retire(Uuid::new_v4());assert!(r.reserve().is_err());
        r.retire(session);assert!(r.reserve().is_ok());
    }
    #[tokio::test]
    async fn local_actor_watch_revokes_only_exact_owner_or_stop(){
        let id=Uuid::new_v4();let(stop_tx,mut stop)=watch::channel(false);let(owner_tx,mut owner)=watch::channel(Some(id));
        assert!(tokio::time::timeout(Duration::from_millis(10),wait_retired(&mut stop,&mut owner,id,Instant::now()+Duration::from_secs(1))).await.is_err());
        owner_tx.send_replace(Some(Uuid::new_v4()));
        tokio::time::timeout(Duration::from_millis(100),wait_retired(&mut stop,&mut owner,id,Instant::now()+Duration::from_secs(1))).await.unwrap();
        owner_tx.send_replace(Some(id));stop_tx.send_replace(true);
        tokio::time::timeout(Duration::from_millis(100),wait_retired(&mut stop,&mut owner,id,Instant::now()+Duration::from_secs(1))).await.unwrap();
    }
    #[test]
    fn local_delivery_unmatched_or_duplicate_ack_does_not_consume(){
        let mut delivery=Delivery::new();delivery.pending=Some((4,Instant::now()+ACK_TTL));
        assert!(delivery.ack(3).is_err());assert_eq!(delivery.pending.map(|p|p.0),Some(4));
        delivery.ack(4).unwrap();assert!(delivery.ack(4).is_err());
    }
}
