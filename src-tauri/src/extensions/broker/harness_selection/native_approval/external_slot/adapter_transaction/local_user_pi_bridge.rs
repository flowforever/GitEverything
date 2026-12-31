//! Fixed opt-in Pi local user-mode capability channel. No strict issuer,
//! arbitrary endpoint, guest-selected provider, or tool-event authority.
//! The native actor alone processes callbacks against its positive live run.
use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use std::{collections::HashSet,path::{Path,PathBuf},time::{Duration,Instant}};
#[cfg(any(unix,windows))] use std::fs;
use tokio::{io::{AsyncReadExt,AsyncWriteExt},net::{TcpListener,TcpStream}};
use ring::{digest,hmac,rand::{SecureRandom,SystemRandom}};
use crate::extensions::broker::{capability_registry::user_local_agent::LocalAgentRunScope,harness_selection::host_context::user_local::LocalAdmission};
use tauri::WebviewWindow;
type Result<T>=std::result::Result<T,String>;
const PROTOCOL:&str="ge-local-pi-capability/1";
pub(super) const TOOL:&str="giteverything_read_repo_context";
const CAPABILITY:&str="giteverything.repo-context";
const VERSION:&str="1.0.0";
const OPERATION:&str="read-context";
const SCHEMA:&str="fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6";
const MODULE:&[u8]=include_bytes!("local_user_pi_bridge.mjs");
const MODULE_SHA:&str="608f5dea9195006c1f3a81d93650c987615e6d077f1414003bc08137bbab8d33";
pub(super) fn available()->bool{cfg!(any(unix,windows))&&sha(MODULE)==MODULE_SHA}
const MAX_LINE:usize=8192;
const MAX_CALLS:usize=32;
const TTL:Duration=Duration::from_secs(5);
fn denied()->String{"Local Pi capability unavailable".into()}
fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}
fn sha(bytes:&[u8])->String{hex(digest::digest(&digest::SHA256,bytes).as_ref())}
fn token(value:&str)->Option<[u8;32]>{
    if value.len()!=64||value.bytes().any(|b|!b.is_ascii_digit()&&!(b'a'..=b'f').contains(&b)){return None;}
    let mut out=[0;32];for (at,row) in out.iter_mut().enumerate(){*row=u8::from_str_radix(&value[at*2..at*2+2],16).ok()?;}
    (out!=[0;32]).then_some(out)
}
fn random()->Result<[u8;32]>{let mut value=[0;32];SystemRandom::new().fill(&mut value).map_err(|_|denied())?;
    if value==[0;32]{return Err(denied());}Ok(value)}
fn id(v:&str)->bool{!v.is_empty()&&v.len()<=128&&v.bytes().all(|b|b.is_ascii_alphanumeric()||b"_.:-".contains(&b))}
#[derive(Clone,Debug,PartialEq,Eq,Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CallbackKey{
    pub(super) session:String,pub(super) tool_call_id:String,pub(super) nonce:String,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Request{protocol:String,kind:String,session:String,tool_call_id:String,nonce:String,
    capability_id:String,version:String,operation:String,schema_digest:String,payload:Value}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Accept{protocol:String,kind:String,session:String,tool_call_id:String,nonce:String,
    capability_id:String,version:String,operation:String,schema_digest:String,receipt:String}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hello{protocol:String,kind:String,proof:String}
fn contract(protocol:&str,capability:&str,version:&str,operation:&str,schema:&str)->bool{
    protocol==PROTOCOL&&capability==CAPABILITY&&version==VERSION&&operation==OPERATION&&schema==SCHEMA
}
fn key(session:String,tool_call_id:String,nonce:String)->Result<CallbackKey>{
    if !id(&session)||!id(&tool_call_id)||token(&nonce).is_none(){return Err(denied());}
    Ok(CallbackKey{session,tool_call_id,nonce})
}
pub(super) enum Callback{Request(CallbackKey),Accept(CallbackKey,String)}
fn decode(raw:&[u8])->Result<Callback>{
    if raw.is_empty()||raw.len()>MAX_LINE{return Err(denied());}
    let value:Value=serde_json::from_slice(raw).map_err(|_|denied())?;
    match value.get("kind").and_then(Value::as_str){
        Some("request")=>{
            let r:Request=serde_json::from_slice(raw).map_err(|_|denied())?;
            if r.kind!="request"||!contract(&r.protocol,&r.capability_id,&r.version,&r.operation,&r.schema_digest)||!r.payload.is_null(){return Err(denied());}
            Ok(Callback::Request(key(r.session,r.tool_call_id,r.nonce)?))
        },
        Some("accept")=>{
            let r:Accept=serde_json::from_slice(raw).map_err(|_|denied())?;
            if r.kind!="accept"||!contract(&r.protocol,&r.capability_id,&r.version,&r.operation,&r.schema_digest)||token(&r.receipt).is_none(){return Err(denied());}
            Ok(Callback::Accept(key(r.session,r.tool_call_id,r.nonce)?,r.receipt))
        },
        _=>Err(denied())
    }
}
fn response(key:&CallbackKey,kind:&str,receipt:&str,value:Option<Value>)->Value{
    let mut out=json!({"protocol":PROTOCOL,"kind":kind,"session":key.session,"toolCallId":key.tool_call_id,
        "nonce":key.nonce,"capabilityId":CAPABILITY,"version":VERSION,"operation":OPERATION,"schemaDigest":SCHEMA,"receipt":receipt});
    if let Some(value)=value{out["value"]=value;}out
}
#[cfg(unix)]
mod stage{
    use super::*;
    use std::{io::{Read,Seek,SeekFrom,Write},os::unix::fs::{MetadataExt,OpenOptionsExt,PermissionsExt}};
    use crate::extensions::broker::harness_selection::host_context::user_local::verify_private_local_directory;
    #[derive(Clone,Copy,PartialEq,Eq)]
    struct Id(u64,u64);
    fn identity(m:&fs::Metadata)->Id{Id(m.dev(),m.ino())}
    pub(super) struct HeldModule{root:PathBuf,root_id:Id,path:PathBuf,module_id:Id}
    impl HeldModule{
        pub(super) fn path(&self)->&Path{&self.path}
        pub(super) fn bootstrap_absent(&self)->Result<()>{
            match fs::symlink_metadata(self.root.join("ge-local-pi-bridge.json")){
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),_=>Err(denied())}
        }
        pub(super) fn recheck(&self)->Result<()>{
            verify_private_local_directory(&self.root)?;
            let root=fs::symlink_metadata(&self.root).map_err(|_|denied())?;
            if !root.is_dir()||root.file_type().is_symlink()||identity(&root)!=self.root_id||root.permissions().mode()&0o077!=0{return Err(denied());}
            let before=fs::symlink_metadata(&self.path).map_err(|_|denied())?;
            if !before.is_file()||before.file_type().is_symlink()||before.nlink()!=1||identity(&before)!=self.module_id||before.len()!=MODULE.len() as u64||
                before.permissions().mode()&0o077!=0||before.uid()!=root.uid(){return Err(denied());}
            let mut file=fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK).open(&self.path).map_err(|_|denied())?;
            let held=file.metadata().map_err(|_|denied())?;
            if identity(&held)!=self.module_id||!held.is_file()||held.nlink()!=1||held.len()!=before.len(){return Err(denied());}
            let mut bytes=Vec::new();(&mut file).take(MODULE.len() as u64+1).read_to_end(&mut bytes).map_err(|_|denied())?;
            if bytes!=MODULE||sha(&bytes)!=MODULE_SHA||identity(&fs::symlink_metadata(&self.path).map_err(|_|denied())?)!=self.module_id{return Err(denied());}
            Ok(())
        }
    }
    fn create(path:&Path,bytes:&[u8])->Result<Id>{
        let mut f=fs::OpenOptions::new().read(true).write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK)
            .open(path).map_err(|_|denied())?;
        f.write_all(bytes).and_then(|_|f.sync_all()).map_err(|_|denied())?;
        let m=f.metadata().map_err(|_|denied())?;
        let named=fs::symlink_metadata(path).map_err(|_|denied())?;
        if !m.is_file()||m.len()!=bytes.len() as u64||m.nlink()!=1||identity(&m)!=identity(&named)||m.permissions().mode()&0o077!=0{return Err(denied());}
        f.seek(SeekFrom::Start(0)).map_err(|_|denied())?;
        let mut check=Vec::new();(&mut f).take(bytes.len() as u64+1).read_to_end(&mut check).map_err(|_|denied())?;
        if check!=bytes||identity(&fs::symlink_metadata(path).map_err(|_|denied())?)!=identity(&m){return Err(denied());}
        Ok(identity(&m))
    }
    pub(super) fn prepare(directory:&Path,entrypoint:&Path,port:u16,secret:&[u8;32])->Result<HeldModule>{
        if sha(MODULE)!=MODULE_SHA{return Err(denied());}
        let root=fs::canonicalize(directory).map_err(|_|denied())?;
        verify_private_local_directory(&root)?;
        let m=fs::symlink_metadata(&root).map_err(|_|denied())?;
        // The caller owns this fresh TempDir, not a user-selected output path.
        if !m.is_dir()||m.file_type().is_symlink()||m.permissions().mode()&0o077!=0{return Err(denied());}
        let path=root.join("local_user_pi_bridge.mjs");
        let module_id=create(&path,MODULE)?;
        let entrypoint=entrypoint.to_str().ok_or_else(denied)?;
        if !Path::new(entrypoint).is_absolute()||entrypoint.contains('\0'){return Err(denied());}
        let bytes=serde_json::to_vec(&json!({"protocol":PROTOCOL,"port":port,"secret":hex(secret),"entrypoint":entrypoint})).map_err(|_|denied())?;
        if bytes.len()>4096{return Err(denied());}
        create(&root.join("ge-local-pi-bridge.json"),&bytes)?;
        let held=HeldModule{root,root_id:identity(&m),path,module_id};held.recheck()?;Ok(held)
    }
}
#[cfg(windows)]
mod stage{
    use super::*;
    use std::{io::{Read,Seek,SeekFrom,Write},os::windows::fs::OpenOptionsExt};
    use crate::extensions::broker::{git_identity::ExactDirectory,harness_selection::host_context::user_local::{verify_private_local_bridge_file,verify_private_local_directory}};
    use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
    pub(super) struct HeldModule{root:ExactDirectory,path:PathBuf,file:fs::File}
    impl HeldModule{
        pub(super) fn path(&self)->&Path{&self.path}
        pub(super) fn bootstrap_absent(&self)->Result<()>{
            self.root.verify().map_err(|_|denied())?;
            match fs::symlink_metadata(self.root.path().join("ge-local-pi-bridge.json")){
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),_=>Err(denied())}
        }
        pub(super) fn recheck(&self)->Result<()>{
            self.root.verify().map_err(|_|denied())?;verify_private_local_directory(self.root.path())?;
            verify_private_local_bridge_file(&self.file,&self.path)?;
            let mut held=self.file.try_clone().map_err(|_|denied())?;
            held.seek(SeekFrom::Start(0)).map_err(|_|denied())?;
            let mut bytes=Vec::new();(&mut held).take(MODULE.len() as u64+1).read_to_end(&mut bytes).map_err(|_|denied())?;
            if bytes!=MODULE||sha(&bytes)!=MODULE_SHA{return Err(denied());}
            verify_private_local_bridge_file(&self.file,&self.path)
        }
    }
    fn create(path:&Path,bytes:&[u8])->Result<fs::File>{
        let mut f=fs::OpenOptions::new().read(true).write(true).create_new(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path).map_err(|_|denied())?;
        // Actual held-file owner and DACL before storing even one secret
        // byte. An unsafe inherited ACE fails closed while file is empty.
        verify_private_local_bridge_file(&f,path)?;
        f.write_all(bytes).and_then(|_|f.sync_all()).map_err(|_|denied())?;
        verify_private_local_bridge_file(&f,path)?;
        f.seek(SeekFrom::Start(0)).map_err(|_|denied())?;let mut check=Vec::new();
        (&mut f).take(bytes.len() as u64+1).read_to_end(&mut check).map_err(|_|denied())?;
        if check!=bytes{return Err(denied());}
        verify_private_local_bridge_file(&f,path)?;Ok(f)
    }
    pub(super) fn prepare(directory:&Path,entrypoint:&Path,port:u16,secret:&[u8;32])->Result<HeldModule>{
        if sha(MODULE)!=MODULE_SHA{return Err(denied());}
        let root=ExactDirectory::capture(directory).map_err(|_|denied())?;
        root.verify().map_err(|_|denied())?;verify_private_local_directory(root.path())?;
        let path=root.path().join("local_user_pi_bridge.mjs");let file=create(&path,MODULE)?;
        let entrypoint=dunce::simplified(entrypoint);
        let entrypoint=entrypoint.to_str().ok_or_else(denied)?;
        if !Path::new(entrypoint).is_absolute()||entrypoint.contains('\0'){return Err(denied());}
        let bytes=serde_json::to_vec(&json!({"protocol":PROTOCOL,"port":port,"secret":hex(secret),"entrypoint":entrypoint})).map_err(|_|denied())?;
        if bytes.len()>4096{return Err(denied());}
        drop(create(&root.path().join("ge-local-pi-bridge.json"),&bytes)?);
        let held=HeldModule{root,path,file};held.recheck()?;Ok(held)
    }
}
#[cfg(not(any(unix,windows)))]
mod stage{
    use super::*;
    pub(super) struct HeldModule{path:PathBuf}
    impl HeldModule{pub(super) fn path(&self)->&Path{&self.path}pub(super) fn recheck(&self)->Result<()>{Err(denied())}
        pub(super) fn bootstrap_absent(&self)->Result<()>{Err(denied())}}
    pub(super) fn prepare(_: &Path,_:&Path,_:u16,_:&[u8;32])->Result<HeldModule>{Err(denied())}
}
pub(super) struct PiBridgeStage{listener:TcpListener,module:stage::HeldModule,secret:[u8;32]}
impl PiBridgeStage{
    pub(super) async fn prepare(directory:&Path,entrypoint:&Path)->Result<Self>{
        if !available(){return Err(denied());}
        let listener=TcpListener::bind((std::net::Ipv4Addr::LOCALHOST,0)).await.map_err(|_|denied())?;
        let address=listener.local_addr().map_err(|_|denied())?;
        if !address.ip().is_loopback()||address.port()==0{return Err(denied());}
        let secret=random()?;let module=stage::prepare(directory,entrypoint,address.port(),&secret)?;
        Ok(Self{listener,module,secret})
    }
    pub(super) fn module_path(&self)->Result<&Path>{self.module.recheck()?;Ok(self.module.path())}
    // Exactly one accepted native-owned socket, no reconnect or fallback.
    pub(super) async fn ready(mut self,expires:Instant)->Result<PiBridge>{
        let deadline=expires.min(Instant::now()+TTL);
        let (mut socket,peer)=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.listener.accept()).await.map_err(|_|denied())?.map_err(|_|denied())?;
        if !peer.ip().is_loopback(){return Err(denied());}
        let mut buffer=Vec::new();let mut started=None;
        let (raw,_)=read_line(&mut socket,&mut buffer,&mut started,deadline).await?;
        let hello:Hello=serde_json::from_slice(&raw).map_err(|_|denied())?;
        if hello.protocol!=PROTOCOL||hello.kind!="hello"{return Err(denied());}
        let proof=token(&hello.proof).ok_or_else(denied)?;
        hmac::verify(&hmac::Key::new(hmac::HMAC_SHA256,&self.secret),PROTOCOL.as_bytes(),&proof).map_err(|_|denied())?;
        self.secret.fill(0);
        self.module.recheck()?;self.module.bootstrap_absent()?;
        write_line(&mut socket,json!({"protocol":PROTOCOL,"kind":"ready"}),deadline).await?;
        Ok(PiBridge{socket,module:self.module,buffer:Vec::new(),started:None,seen:HashSet::new(),seen_nonce:HashSet::new(),pending:None,offering:None,accept_preflight:None,expires})
    }
}
// Buffer survives cancellation of an actor select branch; no partial-line
// replay or second coalesced message in this sequential protocol.
async fn read_line(socket:&mut TcpStream,buffer:&mut Vec<u8>,started:&mut Option<Instant>,expires:Instant)->Result<(Vec<u8>,Instant)>{
    loop{
        let until=started.map_or(expires,|t|(t+TTL).min(expires));
        let mut bytes=[0u8;1024];
        let n=tokio::time::timeout_at(tokio::time::Instant::from_std(until),socket.read(&mut bytes)).await.map_err(|_|denied())?.map_err(|_|denied())?;
        if n==0||buffer.len()+n>MAX_LINE{return Err(denied());}
        if started.is_none(){*started=Some(Instant::now());}
        if let Some(at)=bytes[..n].iter().position(|b|*b==b'\n'){
            if at+1!=n{return Err(denied());}
            buffer.extend_from_slice(&bytes[..at]);let line_started=started.take().ok_or_else(denied)?;
            return if buffer.is_empty(){Err(denied())}else{Ok((std::mem::take(buffer),line_started))};
        }
        buffer.extend_from_slice(&bytes[..n]);
    }
}
async fn write_line(socket:&mut TcpStream,value:Value,until:Instant)->Result<()>{
    let mut bytes=serde_json::to_vec(&value).map_err(|_|denied())?;bytes.push(b'\n');
    if bytes.len()>MAX_LINE||Instant::now()>=until{return Err(denied());}
    tokio::time::timeout_at(tokio::time::Instant::from_std(until),socket.write_all(&bytes)).await.map_err(|_|denied())?.map_err(|_|denied())
}
struct Pending{key:CallbackKey,receipt:String,deadline:Instant}
pub(super) struct PiBridge{socket:TcpStream,module:stage::HeldModule,buffer:Vec<u8>,started:Option<Instant>,
    seen:HashSet<String>,seen_nonce:HashSet<String>,pending:Option<Pending>,offering:Option<(CallbackKey,Instant)>,accept_preflight:Option<(CallbackKey,String)>,expires:Instant}
impl PiBridge{
    pub(super) async fn next(&mut self)->Result<Callback>{
        if self.offering.is_some(){return Err(denied());}
        let until=self.pending.as_ref().map_or(self.expires,|p|p.deadline.min(self.expires));
        let (raw,line_started)=read_line(&mut self.socket,&mut self.buffer,&mut self.started,until).await?;
        let callback=decode(&raw)?;
        match &callback{
            Callback::Request(key)=>{
                if self.pending.is_some()||self.seen.len()>=MAX_CALLS||!self.seen.insert(key.tool_call_id.clone())||!self.seen_nonce.insert(key.nonce.clone()){return Err(denied());}
                self.offering=Some((key.clone(),(line_started+TTL).min(self.expires)));
            },
            Callback::Accept(key,receipt)=>{
                if self.pending.as_ref().is_none_or(|p|&p.key!=key||&p.receipt!=receipt||Instant::now()>=p.deadline){return Err(denied());}
            }
        }Ok(callback)
    }
    pub(super) fn request_deadline(&self,key:&CallbackKey)->Result<Instant>{
        self.offering.as_ref().filter(|(expected,until)|expected==key&&Instant::now()<*until).map(|(_,until)|*until).ok_or_else(denied)
    }
    // Actor has checked the actual positive current run and exact callback;
    // only an opaque receipt is offered, never a result before fresh accept.
    pub(super) async fn offer(&mut self,key:&CallbackKey)->Result<String>{
        let deadline=self.request_deadline(key)?;
        let receipt=hex(&random()?);
        self.offering.take();self.pending=Some(Pending{key:key.clone(),receipt:receipt.clone(),deadline});
        self.module.recheck()?;
        write_line(&mut self.socket,response(key,"offered",&receipt,None),deadline).await?;
        Ok(receipt)
    }
    pub(super) fn accept_deadline(&self,key:&CallbackKey,receipt:&str)->Result<Instant>{
        self.pending.as_ref().filter(|p|&p.key==key&&p.receipt==receipt&&Instant::now()<p.deadline).map(|p|p.deadline).ok_or_else(denied)
    }
    /// All held-file/DACL/package I/O occurs before the Registry's final
    /// actual Git recheck. This exact one-use preflight cannot be reused by
    /// a different callback or result.
    pub(super) fn verify_accept(&mut self,key:&CallbackKey,receipt:&str)->Result<Instant>{
        let deadline=self.accept_deadline(key,receipt)?;
        if self.accept_preflight.is_some(){return Err(denied());}
        self.module.recheck()?;
        if Instant::now()>=deadline{return Err(denied());}
        self.accept_preflight=Some((key.clone(),receipt.into()));Ok(deadline)
    }
    #[allow(clippy::too_many_arguments)] // Exact callback, owner, target and delivery guard remain distinct.
    pub(super) async fn accept(&mut self,key:&CallbackKey,receipt:&str,value:Value,scope:&LocalAgentRunScope,
        admission:&LocalAdmission,window:&WebviewWindow,current:impl Fn()->bool)->Result<()>{
        let until=self.accept_deadline(key,receipt)?;
        take_accept_preflight(&mut self.accept_preflight,key,receipt,current())?;
        self.pending.take();
        let mut bytes=serde_json::to_vec(&response(key,"accepted",receipt,Some(value))).map_err(|_|denied())?;bytes.push(b'\n');
        if bytes.len()>MAX_LINE||Instant::now()>=until{return Err(denied());}
        let mut checked=CheckedSocket{socket:&mut self.socket,scope,admission,window,until,current:&current};
        tokio::time::timeout_at(tokio::time::Instant::from_std(until),checked.write_all(&bytes)).await.map_err(|_|denied())?.map_err(|_|denied())?;
        if !current(){return Err(denied());}Ok(())
    }
}
fn take_accept_preflight(preflight:&mut Option<(CallbackKey,String)>,key:&CallbackKey,receipt:&str,current:bool)->Result<()>{
    let exact=preflight.take().is_some_and(|(expected,token)|&expected==key&&token==receipt);
    if !exact||!current{return Err(denied());}Ok(())
}
// Linearize each nonblocking result write with exact native generation.
// A partial retired line is not a valid response; the actor closes the socket.
struct CheckedSocket<'a,F>{socket:&'a mut TcpStream,scope:&'a LocalAgentRunScope,admission:&'a LocalAdmission,
    window:&'a WebviewWindow,until:Instant,current:&'a F}
impl<F:Fn()->bool> tokio::io::AsyncWrite for CheckedSocket<'_,F>{
    fn poll_write(self:std::pin::Pin<&mut Self>,cx:&mut std::task::Context<'_>,buf:&[u8])->std::task::Poll<std::io::Result<usize>>{
        let this=self.get_mut();
        if !(this.current)(){return std::task::Poll::Ready(Err(std::io::Error::other("local Pi callback retired")));}
        this.scope.with_current(this.admission,this.window,this.until,||tokio::io::AsyncWrite::poll_write(std::pin::Pin::new(&mut *this.socket),cx,buf))
            .unwrap_or_else(|_|std::task::Poll::Ready(Err(std::io::Error::other("local Pi callback retired"))))
    }
    fn poll_flush(self:std::pin::Pin<&mut Self>,cx:&mut std::task::Context<'_>)->std::task::Poll<std::io::Result<()>>{
        let this=self.get_mut();
        if !(this.current)(){return std::task::Poll::Ready(Err(std::io::Error::other("local Pi callback retired")));}
        this.scope.with_current(this.admission,this.window,this.until,||tokio::io::AsyncWrite::poll_flush(std::pin::Pin::new(&mut *this.socket),cx))
            .unwrap_or_else(|_|std::task::Poll::Ready(Err(std::io::Error::other("local Pi callback retired"))))
    }
    fn poll_shutdown(self:std::pin::Pin<&mut Self>,cx:&mut std::task::Context<'_>)->std::task::Poll<std::io::Result<()>>{
        tokio::io::AsyncWrite::poll_shutdown(std::pin::Pin::new(&mut *self.get_mut().socket),cx)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    fn request()->Value{json!({"protocol":PROTOCOL,"kind":"request","session":"pi-session","toolCallId":"tool-a",
        "nonce":"a".repeat(64),"capabilityId":CAPABILITY,"version":VERSION,"operation":OPERATION,"schemaDigest":SCHEMA,"payload":null})}
    #[cfg(unix)]
    #[test]
    fn local_pi_bridge_private_stage_exact_module_and_one_use_bootstrap(){
        use std::os::unix::fs::PermissionsExt;
        let root=tempfile::tempdir().unwrap();fs::set_permissions(root.path(),fs::Permissions::from_mode(0o700)).unwrap();
        let module=stage::prepare(root.path(),Path::new("/synthetic/pi-entry.mjs"),32123,&[7;32]).unwrap();
        assert_eq!(fs::read(module.path()).unwrap(),MODULE);
        assert!(module.bootstrap_absent().is_err());module.recheck().unwrap();
        fs::remove_file(root.path().join("ge-local-pi-bridge.json")).unwrap();module.bootstrap_absent().unwrap();
        let path=module.path().to_owned();fs::rename(&path,root.path().join("prior-module")).unwrap();fs::write(&path,MODULE).unwrap();fs::set_permissions(&path,fs::Permissions::from_mode(0o600)).unwrap();
        assert!(module.recheck().is_err());
    }
    #[test]
    fn local_pi_bridge_stale_head_or_revoked_after_module_preflight_cannot_accept(){
        let key=CallbackKey{session:"pi-session".into(),tool_call_id:"call-a".into(),nonce:"a".repeat(64)};
        let receipt="b".repeat(64);
        // A failed actual final Git/owner check is passed as false; the
        // already verified module cannot authorize stale delivery or retry.
        let mut preflight=Some((key.clone(),receipt.clone()));
        assert!(take_accept_preflight(&mut preflight,&key,&receipt,false).is_err());
        assert!(take_accept_preflight(&mut preflight,&key,&receipt,true).is_err());
        let mut preflight=Some((key.clone(),receipt.clone()));
        assert!(take_accept_preflight(&mut preflight,&key,&"c".repeat(64),true).is_err());
        let mut preflight=Some((key.clone(),receipt.clone()));
        assert!(take_accept_preflight(&mut preflight,&key,&receipt,true).is_ok());
        assert!(take_accept_preflight(&mut preflight,&key,&receipt,true).is_err());
    }
    #[test]
    fn local_pi_bridge_exact_callback_parser_denies_foreign_contract_duplicate_and_payload(){
        let raw=|v:&Value|serde_json::to_vec(v).unwrap();
        assert!(matches!(decode(&raw(&request())).unwrap(),Callback::Request(_)));
        for pair in [("schemaDigest",json!("b".repeat(64))),("version",json!("2.0.0")),("payload",json!({"path":"foreign"})),("nonce",json!("0".repeat(64))),("session",json!("foreign/session")),("provider",json!("unapproved"))]{
            let mut value=request();value[pair.0]=pair.1;assert!(decode(&raw(&value)).is_err());
        }
        let duplicate=request().to_string().replacen("{","{\"session\":\"other\",",1);assert!(decode(duplicate.as_bytes()).is_err());
        let mut accept=request();let object=accept.as_object_mut().unwrap();object.remove("payload");object.insert("kind".into(),json!("accept"));
        object.insert("receipt".into(),json!("b".repeat(64)));assert!(matches!(decode(&raw(&accept)).unwrap(),Callback::Accept(_, _)));
    }
}
