//! Separate opt-in native Repo Context bridge for the owned OpenCode child.
//! This is not the ordinary coding session. Fresh private profile, fixed
//! bundled local plugin, no project/user/managed plugin activation. A
//! kernel-authenticated peer is an additional join, never Registry authority.
//! Windows uses an exact interactive-logon DACL and kernel client PID/session
//! witness on the same owned pipe handle.
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
mod platform {
use super::super::{failed,map,require,UiResult,LocalPeer,Arc,Instant};
use crate::extensions::broker::{git_identity::ExactDirectory,harness_selection::host_context::user_local::verify_private_local_directory};
use ring::{digest::SHA256,rand::{SecureRandom,SystemRandom}};
use std::{fs::{self,File,OpenOptions,DirBuilder},io::{Read,Write},path::{Path,PathBuf}};
#[cfg(unix)]use std::os::unix::fs::{DirBuilderExt,MetadataExt,OpenOptionsExt,FileTypeExt,PermissionsExt};
#[cfg(windows)]use std::{io::{Seek,SeekFrom},os::windows::fs::OpenOptionsExt};
#[cfg(windows)]use crate::extensions::broker::{windows_companion_identity::{create_local_bridge_named_pipe,verify_local_bridge_named_pipe,current_host_principal},harness_selection::host_context::user_local::verify_private_local_bridge_file};
#[cfg(windows)]use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
#[cfg(target_os="macos")]use std::ffi::CStr;
use tokio::io::{AsyncReadExt,AsyncWriteExt};
#[cfg(unix)]use tokio::net::{UnixListener as BridgeListener,UnixStream as BridgeStream};
#[cfg(windows)]use tokio::net::windows::named_pipe::NamedPipeServer as BridgeStream;
#[cfg(windows)]type BridgeListener=BridgeStream;
use serde_json::{Value,json};
use zeroize::Zeroizing;
const SOURCE:&[u8]=include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"),"/native/opencode-repo-context-plugin.mjs"));
const MANIFEST:&[u8]=br#"{"name":"giteverything-local-repo-context-bridge","version":"1.0.0","type":"module","exports":{"./server":"./index.mjs"}}"#;
const MAX_FRAME:usize=8192;
const PROTOCOL:&str="ge-local-opencode-capability/1";
const CONTRACT:&str="fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6";
fn no_path(path:&Path)->UiResult<()>{
    match fs::symlink_metadata(path){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),_=>Err(failed())}
}
#[cfg(target_os="macos")]
fn username()->UiResult<String>{
    let uid=unsafe{libc::geteuid()};let mut storage=vec![0u8;16384];
    let mut pwd=std::mem::MaybeUninit::<libc::passwd>::uninit();let mut result=std::ptr::null_mut();
    let rc=unsafe{libc::getpwuid_r(uid,pwd.as_mut_ptr(),storage.as_mut_ptr().cast(),storage.len(),&mut result)};
    require(rc==0&&!result.is_null())?;
    let pwd=unsafe{pwd.assume_init()};
    require(pwd.pw_uid==uid&&!pwd.pw_name.is_null())?;
    let value=map(unsafe{CStr::from_ptr(pwd.pw_name)}.to_str())?;
    require(!value.is_empty()&&value.len()<=128&&value.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'))&&value!="."&&value!="..")?;
    Ok(value.to_owned())
}
fn no_managed_sources()->UiResult<()>{
    // Exact upstream ConfigDiscovery paths, NOT options.system=false or
    // a replacement directory. Refuse an existing managed config even if
    // apparently empty; do not inspect or bypass its contents.
    #[cfg(target_os="linux")]no_path(Path::new("/etc/opencode"))?;
    #[cfg(target_os="macos")]{
        no_path(Path::new("/Library/Application Support/opencode"))?;
        let managed=Path::new("/Library/Managed Preferences");
        no_path(&managed.join("ai.opencode.managed.plist"))?;
        no_path(&managed.join(username()?).join("ai.opencode.managed.plist"))?;
    }
    #[cfg(windows)]{
        let root=PathBuf::from(r"C:\ProgramData");
        // Only the upstream default on an ordinary Windows installation.
        // Reject relocated/overridden ProgramData rather than bypass it.
        let actual=std::env::var_os("ProgramData").ok_or_else(failed)?;
        require(Path::new(&actual)==root.as_path())?;
        require(root.is_absolute()&&root.components().all(|p|!matches!(p,std::path::Component::ParentDir|std::path::Component::CurDir)))?;
        let held=map(ExactDirectory::capture(&root))?;map(held.verify())?;
        no_path(&held.path().join("opencode"))?;map(held.verify())?;
    }
    Ok(())
}
fn random_hex()->UiResult<String>{
    let mut bytes=Zeroizing::new([0u8;16]);map(SystemRandom::new().fill(&mut *bytes))?;
    require(bytes.iter().any(|x|*x!=0))?;Ok(bytes.iter().map(|b|format!("{b:02x}")).collect())
}
fn private_dir(path:&Path)->UiResult<ExactDirectory>{
    #[cfg(unix)]let mut builder=DirBuilder::new();#[cfg(windows)]let builder=DirBuilder::new();#[cfg(unix)]builder.mode(0o700);map(builder.create(path))?;
    map(verify_private_local_directory(path))?;map(ExactDirectory::capture(path))
}
fn names_exact(path:&Path,expected:&[&str])->UiResult<()>{
    let mut observed=Vec::new();
    for(index,item)in map(fs::read_dir(path))?.enumerate(){
        require(index<64)?;let item=map(item)?;
        let name=item.file_name().into_string().map_err(|_|failed())?;observed.push(name);
    }
    observed.sort();let mut expected=expected.iter().map(|s|(*s).to_owned()).collect::<Vec<_>>();expected.sort();
    require(observed==expected)
}
#[cfg(unix)]
struct HeldSource{path:PathBuf,file:File,dev:u64,ino:u64,digest:[u8;32],size:u64}
#[cfg(unix)]
impl HeldSource{
    fn create(path:PathBuf,bytes:&[u8])->UiResult<Self>{
        require(!bytes.is_empty()&&bytes.len()<=65536)?;
        let mut out=map(OpenOptions::new().write(true).create_new(true).mode(0o400).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(&path))?;
        map(out.write_all(bytes))?;map(out.sync_all())?;drop(out);
        let file=map(OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(&path))?;
        let meta=map(file.metadata())?;let digest=ring::digest::digest(&SHA256,bytes).as_ref().try_into().expect("SHA256");
        let value=Self{path,file,dev:meta.dev(),ino:meta.ino(),digest,size:bytes.len()as u64};value.verify()?;Ok(value)
    }
    fn stamp(&self,m:&fs::Metadata)->bool{
        m.is_file()&&m.dev()==self.dev&&m.ino()==self.ino&&m.nlink()==1&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o777==0o400&&m.len()==self.size
    }
    fn verify(&self)->UiResult<()>{
        let fresh=map(OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(&self.path))?;
        require(self.stamp(&map(self.file.metadata())?)&&self.stamp(&map(fresh.metadata())?)&&self.stamp(&map(fs::symlink_metadata(&self.path))?))?;
        let mut bytes=Vec::new();map(fresh.take(self.size+1).read_to_end(&mut bytes))?;
        let hash:[u8;32]=ring::digest::digest(&SHA256,&bytes).as_ref().try_into().expect("SHA256");
        require(bytes.len()as u64==self.size&&hash==self.digest)
    }
}
#[cfg(windows)]
struct HeldSource{path:PathBuf,file:File,digest:[u8;32],size:u64}
#[cfg(windows)]
impl HeldSource{
    fn create(path:PathBuf,bytes:&[u8])->UiResult<Self>{
        require(!bytes.is_empty()&&bytes.len()<=65536)?;
        let mut f=map(OpenOptions::new().read(true).write(true).create_new(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT).open(&path))?;
        map(verify_private_local_bridge_file(&f,&path))?;
        map(f.write_all(bytes))?;map(f.sync_all())?;
        let digest=ring::digest::digest(&SHA256,bytes).as_ref().try_into().expect("SHA256");
        let value=Self{path,file:f,digest,size:bytes.len() as u64};value.verify()?;Ok(value)
    }
    fn verify(&self)->UiResult<()>{
        map(verify_private_local_bridge_file(&self.file,&self.path))?;
        let mut f=map(self.file.try_clone())?;map(f.seek(SeekFrom::Start(0)))?;
        let mut data=Vec::new();map(f.take(self.size+1).read_to_end(&mut data))?;
        let hash:[u8;32]=ring::digest::digest(&SHA256,&data).as_ref().try_into().expect("SHA256");
        require(data.len() as u64==self.size&&hash==self.digest)?;
        map(verify_private_local_bridge_file(&self.file,&self.path))
    }
}
pub(in super::super) struct BridgeStage{
    root:ExactDirectory,profile:PathBuf,dirs:Vec<ExactDirectory>,plugin:ExactDirectory,
    source:HeldSource,manifest:HeldSource,socket:PathBuf,#[cfg(unix)]socket_dev:u64,#[cfg(unix)]socket_ino:u64,
    generation:String,session:String,directory:String,_temp:tempfile::TempDir,
}
impl BridgeStage{
    pub(in super::super) fn preflight_available()->bool{
        #[cfg(unix)]let owner=(unsafe{libc::geteuid()})!=0&&(unsafe{libc::geteuid()})==(unsafe{libc::getuid()});
        #[cfg(windows)]let owner=current_host_principal().is_ok_and(|(_,_,session)|session!=0);
        owner&&no_managed_sources().is_ok()
    }
    pub(in super::super) fn create(checkout:&Path,session:&str)->UiResult<(Arc<Self>,BridgeListener)>{
        no_managed_sources()?;
        let directory=checkout.to_str().ok_or_else(failed)?.to_owned();
        require(checkout.is_absolute()&&!directory.is_empty()&&directory.len()<=4096&&!directory.chars().any(char::is_control)&&
            valid_id(session,"ses_"))?;
        require(Self::preflight_available())?;
        // Short socket path for the AF_UNIX native length limit; OS-selected
        // /tmp is resolved, and a fresh actual private random root is held.
        #[cfg(unix)]let tmp=map(fs::canonicalize("/tmp"))?;
        #[cfg(windows)]let tmp=map(fs::canonicalize(std::env::temp_dir()))?;
        let temp=map(tempfile::Builder::new().prefix("ge-oc-").tempdir_in(tmp))?;
        map(verify_private_local_directory(temp.path()))?;let root=map(ExactDirectory::capture(temp.path()))?;
        let profile= root.path().join("profile");let mut dirs=vec![private_dir(&profile)?];
        for name in ["config","data","state","cache"]{
            let base=profile.join(name);dirs.push(private_dir(&base)?);dirs.push(private_dir(&base.join("opencode"))?);
        }
        let plugin=private_dir(&root.path().join("bridge"))?;
        let source=HeldSource::create(plugin.path().join("index.mjs"),SOURCE)?;
        let manifest=HeldSource::create(plugin.path().join("package.json"),MANIFEST)?;
        #[cfg(unix)]let socket=root.path().join(format!("ge-oc-capability-{}.sock",random_hex()?));
        #[cfg(unix)]{require(socket.to_str().is_some_and(|p|p.len()<=100))?;no_path(&socket)?;}
        #[cfg(unix)]let listener=map(BridgeListener::bind(&socket))?;
        #[cfg(unix)]map(fs::set_permissions(&socket,fs::Permissions::from_mode(0o600)))?;
        #[cfg(unix)]let sm=map(fs::symlink_metadata(&socket))?;
        #[cfg(unix)]require(sm.file_type().is_socket()&&sm.uid()==unsafe{libc::geteuid()}&&sm.mode()&0o777==0o600&&sm.nlink()==1)?;
        #[cfg(windows)]let socket=PathBuf::from(format!(r"\\.\pipe\ge-oc-capability-{}",random_hex()?));
        #[cfg(windows)]let listener=map(create_local_bridge_named_pipe(socket.to_str().ok_or_else(failed)?))?;
        let stage=Arc::new(Self{_temp:temp,root,profile,dirs,plugin,source,manifest,socket,#[cfg(unix)]socket_dev:sm.dev(),#[cfg(unix)]socket_ino:sm.ino(),generation:random_hex()?,session:session.to_owned(),directory});
        stage.verify()?;Ok((stage,listener))
    }
    pub(in super::super) fn profile(&self)->&Path{&self.profile}
    pub(in super::super) fn check_plugin_inventory(&self,raw:&[u8])->UiResult<()> {
        self.verify()?;
        exact_plugin_inventory(raw,&self.directory,dunce::simplified(self.plugin.path()).to_str().ok_or_else(failed)?)?;
        self.verify()
    }
    pub(in super::super) fn config(&self)->UiResult<String>{
        self.verify()?;
        let package=dunce::simplified(self.plugin.path()).to_str().ok_or_else(failed)?;
        let endpoint=self.socket.to_str().ok_or_else(failed)?;
        map(serde_json::to_string(&json!({"experimental":{"automations":false},"plugins":[{"package":package,"options":{
            "endpoint":endpoint,"generation":self.generation,"sessionID":self.session,"directory":self.directory}}]})))
    }
    pub(in super::super) fn verify(&self)->UiResult<()>{
        no_managed_sources()?;map(self.root.verify())?;map(self.plugin.verify())?;
        map(verify_private_local_directory(self.root.path()))?;map(verify_private_local_directory(self.plugin.path()))?;
        for dir in &self.dirs{map(dir.verify())?;map(verify_private_local_directory(dir.path()))?;}
        names_exact(self.plugin.path(),&["index.mjs","package.json"])?;
        // No other user/plugin config source. Data/cache/state may evolve
        // for the actual provider; config remains deliberately empty.
        names_exact(&self.profile.join("config"),&["opencode"])?;
        names_exact(&self.profile.join("config/opencode"),&[])?;
        self.source.verify()?;self.manifest.verify()?;
        #[cfg(unix)]{let sm=map(fs::symlink_metadata(&self.socket))?;
        require(sm.file_type().is_socket()&&sm.dev()==self.socket_dev&&sm.ino()==self.socket_ino&&sm.nlink()==1&&
            sm.uid()==unsafe{libc::geteuid()}&&sm.mode()&0o777==0o600)?;}
        Ok(())
    }
}
fn exact_plugin_inventory(raw:&[u8],directory:&str,plugin_path:&str)->UiResult<()>{
        let v=map(super::super::parse_session_list_json(raw))?;
        require(exact(&v,&["location","data"])&&exact(&v["location"],&["directory"])&&v["location"]["directory"]==directory)?;
        let rows=v["data"].as_array().ok_or_else(failed)?;require(!rows.is_empty()&&rows.len()<=256)?;
        let mut local=0;let mut ids=std::collections::HashSet::new();
        for row in rows{
            require(exact(row,&["id","source","features","state"])&&exact(&row["state"],&["status"])&&row["state"]["status"]=="active")?;
            let id=row["id"].as_str().ok_or_else(failed)?;require(!id.is_empty()&&id.len()<=256&&ids.insert(id))?;
            match row["source"]["type"].as_str(){
                Some("builtin")=>require(exact(&row["source"],&["type"]))?,
                Some("local")=>{local+=1;require(id=="giteverything.repo-context-bridge"&&exact(&row["source"],&["type","path"])&&row["source"]["path"].as_str()==Some(plugin_path)&&row["features"]==json!({"server":true}))?;},
                _=>return Err(failed()),
            }
        }

        require(local==1)
}
fn valid_id(v:&str,prefix:&str)->bool{v.starts_with(prefix)&&v.len()>prefix.len()&&v.len()<=128&&v.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))}
fn hex(v:&str,n:usize)->bool{v.len()==n&&v.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))&&v.bytes().any(|b|b!=b'0')}
fn exact(v:&Value,keys:&[&str])->bool{v.as_object().is_some_and(|o|o.len()==keys.len()&&keys.iter().all(|k|o.contains_key(*k)))}
fn valid_result(v:&Value)->bool{
    if !exact(v,&["repository","worktree","base","head","generation"]){return false}
    let label=|key:&str|v[key].as_str().is_some_and(|s|!s.is_empty()&&s.chars().count()<=128&&!s.chars().any(char::is_control));
    let oid=|key:&str|v[key].as_str().is_some_and(|s|matches!(s.len(),40|64)&&s.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f')));
    let generation=v["generation"].as_str().is_some_and(|s|!s.is_empty()&&s.len()<=20&&s.bytes().all(|b|b.is_ascii_digit())&&(s=="0"||!s.starts_with('0'))&&s.parse::<u64>().is_ok());
    label("repository")&&label("worktree")&&oid("base")&&oid("head")&&v["base"].as_str().map(str::len)==v["head"].as_str().map(str::len)&&generation
}
#[derive(Clone,PartialEq,Eq)]
pub(crate) struct Invocation{
    pub(crate) session:String,pub(crate) message:String,pub(crate) call:String,
    nonce:String,generation:String,
}
impl Invocation{
    fn parse(v:&Value,stage:&BridgeStage)->UiResult<Self>{Self::parse_exact(v,&stage.generation,&stage.session)}
    fn parse_exact(v:&Value,generation:&str,session:&str)->UiResult<Self>{
        require(exact(v,&["type","protocol","generation","sessionID","messageID","callID","nonce","capability","version","operation","contractDigest","args"])&&
            v["type"]=="invoke"&&v["protocol"]==PROTOCOL&&v["generation"]==generation&&v["sessionID"]==session&&
            v["capability"]=="giteverything.repo-context"&&v["version"]=="1.0.0"&&v["operation"]=="read-context"&&v["contractDigest"]==CONTRACT&&v["args"].is_null())?;
        let message=v["messageID"].as_str().ok_or_else(failed)?;let call=v["callID"].as_str().ok_or_else(failed)?;let nonce=v["nonce"].as_str().ok_or_else(failed)?;
        require(valid_id(message,"msg_")&&!call.is_empty()&&call.len()<=128&&call.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b':'))&&hex(nonce,64))?;
        Ok(Self{session:session.to_owned(),message:message.to_owned(),call:call.to_owned(),nonce:nonce.to_owned(),generation:generation.to_owned()})
    }
    fn envelope(&self,kind:&str,receipt:&str)->Value{
        json!({"type":kind,"protocol":PROTOCOL,"generation":self.generation,"sessionID":self.session,"messageID":self.message,"callID":self.call,"nonce":self.nonce,"receipt":receipt})
    }
    pub(in super::super) fn offer(&self,receipt:&str)->UiResult<Value>{require(hex(receipt,64))?;Ok(self.envelope("offer",receipt))}
    pub(in super::super) fn exact_accept(&self,row:&Value,receipt:&str)->bool{hex(receipt,64)&&*row==self.envelope("accept",receipt)}
    pub(in super::super) fn result(&self,receipt:&str,value:Value)->UiResult<Value>{
        require(hex(receipt,64)&&valid_result(&value))?;
        let mut result=self.envelope("result",receipt);result["value"]=value;Ok(result)
    }
    pub(crate) fn replay_key(&self)->(&str,&str,&str){(&self.message,&self.call,&self.nonce)}
}
pub(crate) struct BridgeChannel{
    stream:BridgeStream,stage:Arc<BridgeStage>,peer:Arc<LocalPeer>,line:Zeroizing<Vec<u8>>,
}
impl BridgeChannel{
    async fn verify(&self)->UiResult<()>{
        self.stage.verify()?;
        let peer=self.peer.clone();map(map(tokio::task::spawn_blocking(move||peer.verify()).await)?)?;
        #[cfg(unix)]{let credentials=map(self.stream.peer_cred())?;
        require(credentials.uid()==unsafe{libc::geteuid()}&&credentials.pid().and_then(|x|u32::try_from(x).ok())==Some(self.peer.pid()))?;}
        #[cfg(windows)]map(verify_local_bridge_named_pipe(&self.stream,self.peer.pid()))?;
        let peer=self.peer.clone();map(map(tokio::task::spawn_blocking(move||peer.verify()).await)?)?;
        self.stage.verify()
    }
    pub(in super::super) async fn accept(listener:BridgeListener,stage:Arc<BridgeStage>,peer:Arc<LocalPeer>,deadline:Instant)->UiResult<Self>{
        stage.verify()?;
        #[cfg(unix)]let (stream,_)=map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),listener.accept()).await)?)?;
        #[cfg(unix)]drop(listener);
        #[cfg(windows)]let stream={map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),listener.connect()).await)?)?;listener};
        // Single first accepted connection—foreign attempt retires, no reconnect.
        let result=Self{stream,stage,peer,line:Zeroizing::new(Vec::new())};result.verify().await?;Ok(result)
    }
    // Run in the connection worker, never directly as a cancelled actor
    // select branch: delivery after full frame verification is atomic via
    // owned bounded channel and no partial read/frame is silently dropped.
    pub(in super::super) async fn read(&mut self,deadline:Instant)->UiResult<Value>{
        self.verify().await?;let mut byte=[0u8;1];
        loop{
            let read=map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.stream.read(&mut byte)).await)?)?;
            require(read==1&&byte[0]!=0&&byte[0]!=b'\r'&&self.line.len()<MAX_FRAME)?;
            if byte[0]==b'\n'{break}
            self.line.push(byte[0]);
        }
        let raw=std::mem::take(&mut *self.line);let raw=Zeroizing::new(raw);
        let value=map(super::super::parse_session_list_json(raw.as_slice()))?;
        self.verify().await?;Ok(value)
    }
    pub(in super::super) async fn invocation(&mut self,deadline:Instant)->UiResult<Invocation>{
        let row=self.read(deadline).await?;Invocation::parse(&row,&self.stage)
    }
    pub(in super::super) async fn write(&mut self,value:&Value,deadline:Instant)->UiResult<()>{
        self.verify().await?;
        let mut body=Zeroizing::new(map(serde_json::to_vec(value))?);require(body.len()<MAX_FRAME)?;body.push(b'\n');
        // Actor must not cancel write halfway and reuse the connection.
        map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.stream.write_all(body.as_slice())).await)?)?;
        self.verify().await
    }
    pub(crate) async fn verify_accept(&self)->UiResult<()>{self.verify().await}
    // Keep the one-use invocation/receipt, actual result, live native scope,
    // admission/window and deadline explicit for every atomic result write.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn write_capability_result(&mut self,invocation:&Invocation,receipt:&str,value:Value,
        scope:&crate::extensions::broker::capability_registry::user_local_agent::LocalAgentRunScope,
        admission:&super::super::LocalAdmission,window:&super::super::WebviewWindow,deadline:Instant)->UiResult<()>{
        let mut body=Zeroizing::new(map(serde_json::to_vec(&invocation.result(receipt,value)?))?);
        require(body.len()<MAX_FRAME)?;body.push(b'\n');
        let mut sent=0;
        while sent<body.len(){
            map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.stream.writable()).await)?)?;
            let result=scope.with_current(admission,window,deadline,||self.stream.try_write(&body[sent..])).map_err(|_|failed())?;
            match result{
                Ok(n)=>{require(n>0)?;sent+=n},
                Err(e)if e.kind()==std::io::ErrorKind::WouldBlock=>continue,
                Err(_)=>return Err(failed()),
            }
        }
        require(scope.logical_current(admission,window,deadline))
    }

}
pub(crate) enum BridgeEvent{
    Offer{invocation:Invocation,reply:tokio::sync::oneshot::Sender<UiResult<String>>},
    Accepted{invocation:Invocation,receipt:String,channel:BridgeChannel,reply:tokio::sync::oneshot::Sender<UiResult<BridgeChannel>>},
}
pub(in super::super) struct BridgeWorker{
    event:tokio::sync::mpsc::Receiver<BridgeEvent>,
    task:Option<tokio::task::JoinHandle<()>>,
}
impl BridgeWorker{
    pub(in super::super) fn start(listener:BridgeListener,stage:Arc<BridgeStage>,peer:Arc<LocalPeer>,expires:Instant)->Self{
        let(tx,event)=tokio::sync::mpsc::channel(1);
        let task=tokio::spawn(async move{
            // Own the stream in one worker. The actor selects a cancellation-
            // safe MPSC receiver alongside SSE, never a partial wire read.
            let _=async{
                let mut channel=BridgeChannel::accept(listener,stage,peer,expires).await?;
                let mut seen=std::collections::HashSet::<(String,String)>::new();
                let mut nonces=std::collections::HashSet::<String>::new();
                loop{
                    require(Instant::now()<expires&&seen.len()<64)?;
                    let invocation=channel.invocation(expires).await?;
                    let(message,call,nonce)=invocation.replay_key();
                    require(seen.insert((message.to_owned(),call.to_owned()))&&nonces.insert(nonce.to_owned()))?;
                    let deadline=expires.min(Instant::now()+std::time::Duration::from_secs(145));
                    let(reply,receipt)=tokio::sync::oneshot::channel();
                    map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),tx.send(BridgeEvent::Offer{invocation:invocation.clone(),reply})).await)?)?;
                    let receipt=map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),receipt).await)?)??;
                    channel.write(&invocation.offer(&receipt)?,deadline).await?;
                    let row=channel.read(deadline).await?;require(invocation.exact_accept(&row,&receipt))?;
                    let(reply,returned)=tokio::sync::oneshot::channel();
                    // Native actor takes the actual channel for result write,
                    // under its current Registry scope/owner lock; the worker
                    // never receives capability data or writes it unchecked.
                    map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),tx.send(BridgeEvent::Accepted{invocation:invocation.clone(),receipt:receipt.clone(),channel,reply})).await)?)?;
                    channel=map(map(tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),returned).await)?)??;
                }
                #[allow(unreachable_code)]Ok::<(),String>(())
            }.await;
        });
        Self{event,task:Some(task)}
    }
    pub(in super::super) async fn read_event(&mut self)->UiResult<BridgeEvent>{self.event.recv().await.ok_or_else(failed)}
    pub(in super::super) fn retire(&mut self){self.event.close();if let Some(task)=self.task.take(){task.abort();}}
}
impl Drop for BridgeWorker{fn drop(&mut self){self.retire();}}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn only_one_exact_local_plugin_and_builtins(){
        let directory="/fixture/repo";let plugin="/fixture/bridge";
        let builtin=json!({"id":"builtin.provider","source":{"type":"builtin"},"features":{"server":true},"state":{"status":"active"}});
        let local=json!({"id":"giteverything.repo-context-bridge","source":{"type":"local","path":plugin},"features":{"server":true},"state":{"status":"active"}});
        let v=json!({"location":{"directory":directory},"data":[builtin,local]});
        assert!(exact_plugin_inventory(&serde_json::to_vec(&v).unwrap(),directory,plugin).is_ok());
        for variation in 0..5{
            let mut bad=v.clone();
            match variation{
                0=>bad["data"][1]["source"]["path"]=json!("/foreign/plugin"),
                1=>bad["data"][0]["source"]=json!({"type":"package","target":"foreign"}),
                2=>bad["data"][1]["state"]=json!({"status":"failed","error":"fixture"}),
                3=>bad["location"]["directory"]=json!("/foreign/repo"),
                _=>{let local=bad["data"][1].clone();bad["data"].as_array_mut().unwrap().push(local);},
            }
            assert!(exact_plugin_inventory(&serde_json::to_vec(&bad).unwrap(),directory,plugin).is_err());
        }
    }
    #[test]fn invocation_and_receipt_exact_and_nonempty(){
        let gen="a".repeat(32);let nonce="b".repeat(64);let receipt="c".repeat(64);let session="ses_fixture";
        let v=json!({"type":"invoke","protocol":PROTOCOL,"generation":gen,"sessionID":session,
            "messageID":"msg_fixture","callID":"call_fixture","nonce":nonce,"capability":"giteverything.repo-context",
            "version":"1.0.0","operation":"read-context","contractDigest":CONTRACT,"args":null});
        let i=Invocation::parse_exact(&v,&gen,session).unwrap();
        let offer=i.offer(&receipt).unwrap();assert_eq!(offer["type"],"offer");
        let mut accepted=offer.clone();accepted["type"]=json!("accept");assert!(i.exact_accept(&accepted,&receipt));
        accepted["nonce"]=json!("d".repeat(64));assert!(!i.exact_accept(&accepted,&receipt));
        assert!(i.offer(&"0".repeat(64)).is_err());
        for(key,value)in [("args",json!({})),("sessionID",json!("ses_other")),("generation",json!("d".repeat(32))),
            ("operation",json!("write")),("contractDigest",json!("0".repeat(64))),("nonce",json!("0".repeat(64)))]{
            let mut bad=v.clone();bad[key]=value;assert!(Invocation::parse_exact(&bad,&gen,session).is_err());
        }
        let value=json!({"repository":"repo","worktree":"main","base":"a".repeat(40),"head":"b".repeat(40),"generation":"1"});
        assert!(i.result(&receipt,value.clone()).is_ok());let mut bad=value;bad["generation"]=json!("18446744073709551616");assert!(i.result(&receipt,bad).is_err());
    }
}

}
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
pub(super) use platform::{BridgeStage,BridgeWorker};
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
pub(crate) use platform::{BridgeEvent,Invocation};
