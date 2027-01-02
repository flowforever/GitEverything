//! Deliberately Linux-only until native process ownership is qualified elsewhere.
use super::*;
use std::{fs::{self,OpenOptions},io,os::{fd::AsRawFd,unix::{fs::{MetadataExt,OpenOptionsExt},process::CommandExt}},process::{Child,Command,Stdio},thread};

#[derive(Clone,PartialEq,Eq)]
pub(super) struct Executable{pub(super) path:PathBuf,digest:String,dev:u64,ino:u64,modified:(i64,i64)}
impl Executable{
    pub(super) fn inspect(path:&Path,name:&str,root:&Path,deadline:Instant,live:&mut impl FnMut()->bool)->Result<Self>{
        check(deadline,live)?;
        if !path.is_absolute()||path.file_name().and_then(|v|v.to_str())!=Some(name)||path.starts_with(root)||fs::canonicalize(path).map_err(|_|"installed server unavailable")?!=path{return Err("installed executable path invalid")}
        let mut file=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC).open(path).map_err(|_|"installed executable unavailable")?;
        let meta=file.metadata().map_err(|_|"installed executable unavailable")?;
        if !meta.is_file()||meta.nlink()!=1||meta.mode()&0o111==0||meta.len()>128*1024*1024{return Err("installed executable unsupported")}
        let mut magic=[0;4];file.read_exact(&mut magic).map_err(|_|"installed executable invalid")?;
        if magic!=*b"\x7fELF"{return Err("installed executable is not a Linux native binary")}
        let mut hash=Context::new(&SHA256);hash.update(&magic);let mut total=4u64;let mut buf=[0u8;65536];
        loop{check(deadline,live)?;let n=file.read(&mut buf).map_err(|_|"installed executable unavailable")?;if n==0{break;}total+=n as u64;if total>128*1024*1024{return Err("installed executable over limit")}hash.update(&buf[..n]);}
        let same=|m:&fs::Metadata|m.is_file()&&m.nlink()==1&&m.dev()==meta.dev()&&m.ino()==meta.ino()&&m.len()==meta.len()&&m.mtime()==meta.mtime()&&m.mtime_nsec()==meta.mtime_nsec()&&m.ctime()==meta.ctime()&&m.ctime_nsec()==meta.ctime_nsec();
        if total!=meta.len()||!same(&file.metadata().map_err(|_|"installed executable changed")?)||!same(&fs::symlink_metadata(path).map_err(|_|"installed executable changed")?){return Err("installed executable changed")}
        let digest=hash.finish().as_ref().iter().map(|b|format!("{b:02x}")).collect();
        Ok(Self{path:path.into(),digest,dev:meta.dev(),ino:meta.ino(),modified:(meta.mtime(),meta.mtime_nsec())})
    }
}
struct Process{child:Child,pgid:libc::pid_t}
impl Drop for Process{fn drop(&mut self){
    // The leader has never been reaped: signal only its exact owned group.
    let mut info:libc::siginfo_t=unsafe{std::mem::zeroed()};
    loop{let rc=unsafe{libc::waitid(libc::P_PID,self.pgid as libc::id_t,&mut info,libc::WEXITED|libc::WNOHANG|libc::WNOWAIT)};
        if rc==0{if self.pgid>1&&(unsafe{info.si_pid()}==0||unsafe{info.si_pid()}==self.pgid){unsafe{libc::kill(-self.pgid,libc::SIGKILL);}let _=self.child.kill();}break;}
        if io::Error::last_os_error().kind()!=io::ErrorKind::Interrupted{break;}
    }
    let _=self.child.wait();
}}
fn nonblocking<T:AsRawFd>(stream:&T)->Result<()>{let fd=stream.as_raw_fd();let old=unsafe{libc::fcntl(fd,libc::F_GETFL)};if old<0||unsafe{libc::fcntl(fd,libc::F_SETFL,old|libc::O_NONBLOCK)}<0{Err("language transport unavailable")}else{Ok(())}}
struct Wire<I:Write,O:Read>{input:I,output:O,buffer:Vec<u8>,messages:usize,bytes:usize}
impl<I:Write,O:Read> Wire<I,O>{
    fn send(&mut self,value:&Value,deadline:Instant,live:&mut impl FnMut()->bool)->Result<()>{
        let bytes=frame(value)?;let mut rest=bytes.as_slice();
        while !rest.is_empty(){check(deadline,live)?;match self.input.write(rest){Ok(0)=>return Err("language server closed"),Ok(n)=>rest=&rest[n..],Err(e)if e.kind()==io::ErrorKind::WouldBlock=>thread::sleep(Duration::from_millis(5)),Err(e)if e.kind()==io::ErrorKind::Interrupted=>{},Err(_)=>return Err("language transport failed")}}
        Ok(())
    }
    fn reply(&mut self,id:u32,deadline:Instant,live:&mut impl FnMut()->bool)->Result<Value>{
        loop{check(deadline,live)?;
            if let Some(v)=take_frame(&mut self.buffer)?{
                self.messages+=1;if self.messages>128{return Err("language message budget exceeded")}
                if v.get("jsonrpc").and_then(Value::as_str)!=Some("2.0"){return Err("invalid language RPC version")}
                if v.get("method").is_some(){
                    // A language server has no method invocation authority. In
                    // particular workspace/applyEdit/executeCommand never run.
                    if let Some(server_id)=v.get("id"){
                        if !(server_id.is_i64()||server_id.is_u64()||server_id.as_str().is_some_and(|s|s.len()<=100)){return Err("invalid language server request id")}
                        self.send(&json!({"jsonrpc":"2.0","id":server_id,"error":{"code":-32601,"message":"Client method not supported"}}),deadline,live)?;
                    }continue;
                }
                if v.get("id").and_then(Value::as_u64)!=Some(id as u64)||v.get("error").is_some(){return Err("language request unavailable")}
                return v.get("result").cloned().ok_or("invalid language response");
            }
            let mut buf=[0u8;8192];match self.output.read(&mut buf){Ok(0)=>return Err("language server closed"),Ok(n)=>{self.bytes+=n;if self.bytes>4*MAX_FRAME||self.buffer.len()+n>MAX_FRAME+1024+4{return Err("language response budget exceeded")}self.buffer.extend_from_slice(&buf[..n]);},Err(e)if e.kind()==io::ErrorKind::WouldBlock=>thread::sleep(Duration::from_millis(5)),Err(e)if e.kind()==io::ErrorKind::Interrupted=>{},Err(_)=>return Err("language transport failed")}
        }
    }
}
pub(super) fn navigate(root:&ExactDirectory,server:&Executable,go:&Executable,request:&NavigationRequest,deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Vec<Location>,bool)>{
    require_qualification()?;
    let text=source(root,&request.path,deadline,live)?;
    if digest_string(text.as_bytes())!=request.source_digest||!valid_position(&text,Position{line:request.line,character:request.character}){return Err("language source observation changed")}
    if Executable::inspect(&server.path,"gopls",root.path(),deadline,live)?!=*server||Executable::inspect(&go.path,"go",root.path(),deadline,live)?!=*go{return Err("installed language toolchain changed")}
    // A private runtime home/cache, offline module resolution and an explicit
    // local Go binary. This is user-level trust, NOT a sandbox; an approved
    // arbitrary installed binary can still act with the user's permissions.
    let temp=tempfile::tempdir().map_err(|_|"language temporary environment unavailable")?;
    let path=std::env::join_paths([go.path.parent().ok_or("Go installation invalid")?,Path::new("/usr/bin"),Path::new("/bin")]).map_err(|_|"Go path unavailable")?;
    root.verify().map_err(|_|"language project changed")?;check(deadline,live)?;
    let mut command=Command::new(&server.path);command.arg("serve").current_dir(root.path()).env_clear().env("PATH",path)
        .env("HOME",temp.path()).env("XDG_CONFIG_HOME",temp.path()).env("XDG_CACHE_HOME",temp.path()).env("TMPDIR",temp.path())
        .env("GOPATH",temp.path().join("go")).env("GOCACHE",temp.path().join("cache")).env("GOMODCACHE",temp.path().join("modules"))
        .env("GOENV","off").env("GOTOOLCHAIN","local").env("GOPROXY","off").env("GOSUMDB","off").env("GONOPROXY","none").env("GOVCS","*:off").env("GOTELEMETRY","off").env("GOFLAGS","-mod=readonly").env("GOWORK","off").env("CGO_ENABLED","0")
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).process_group(0);
    let owner=unsafe{libc::getpid()};unsafe{command.pre_exec(move||{if libc::prctl(libc::PR_SET_PDEATHSIG,libc::SIGKILL,0,0,0)!=0{return Err(io::Error::last_os_error())}if libc::getppid()!=owner{return Err(io::Error::from_raw_os_error(libc::ESRCH))}Ok(())});}
    let child=command.spawn().map_err(|_|"installed language server failed to start")?;let pgid=child.id() as libc::pid_t;let mut process=Process{child,pgid};
    let input=process.child.stdin.take().ok_or("language input unavailable")?;let output=process.child.stdout.take().ok_or("language output unavailable")?;
    nonblocking(&input)?;nonblocking(&output)?;let mut wire=Wire{input,output,buffer:Vec::new(),messages:0,bytes:0};
    let uri=file_url(&root.path().join(&request.path))?;let root_uri=file_url(root.path())?;
    wire.send(&json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"processId":owner,"rootUri":root_uri,"workspaceFolders":[{"uri":root_uri,"name":"Selected checkout"}],"capabilities":{"general":{"positionEncodings":["utf-16"]},"workspace":{"applyEdit":false,"configuration":false,"workspaceFolders":false},"textDocument":{"definition":{"linkSupport":true}}}}}),deadline,live)?;
    let init=wire.reply(1,deadline,live)?;let caps=init.get("capabilities").ok_or("language server capabilities unavailable")?;
    if caps.get("positionEncoding").is_some_and(|x|x.as_str()!=Some("utf-16")){return Err("unsupported language position encoding")}
    let supported=match request.kind{NavigationKind::Definition=>"definitionProvider",NavigationKind::References=>"referencesProvider"};
    if !caps.get(supported).is_some_and(|v|v.as_bool()==Some(true)||v.is_object()){return Err("language navigation capability unavailable")}
    wire.send(&json!({"jsonrpc":"2.0","method":"initialized","params":{}}),deadline,live)?;
    wire.send(&json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":uri,"languageId":"go","version":1,"text":text}}}),deadline,live)?;
    let mut params=json!({"textDocument":{"uri":uri},"position":{"line":request.line,"character":request.character}});
    if matches!(request.kind,NavigationKind::References){params["context"]=json!({"includeDeclaration":true});}
    wire.send(&json!({"jsonrpc":"2.0","id":2,"method":request.kind.method(),"params":params}),deadline,live)?;
    let result=wire.reply(2,deadline,live)?;let (found,partial)=locations(root,&result,deadline,live)?;
    wire.send(&json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}),deadline,live)?;
    wire.send(&json!({"jsonrpc":"2.0","id":3,"method":"shutdown","params":null}),deadline,live)?;wire.reply(3,deadline,live)?;
    wire.send(&json!({"jsonrpc":"2.0","method":"exit"}),deadline,live)?;drop(wire);drop(process);
    if digest_string(source(root,&request.path,deadline,live)?.as_bytes())!=request.source_digest{return Err("language source observation changed")}
    for loc in &found{if digest_string(source(root,&loc.path,deadline,live)?.as_bytes())!=loc.source_digest{return Err("language target observation changed")}}
    check(deadline,live)?;Ok((found,partial))
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn synthetic_server_requests_cannot_edit_and_exact_reply_survives(){
        let mut bytes=frame(&json!({"jsonrpc":"2.0","id":"foreign","method":"workspace/applyEdit","params":{"edit":{"changes":{}}}})).unwrap();
        bytes.extend(frame(&json!({"jsonrpc":"2.0","method":"window/logMessage","params":{"message":"ignored"}})).unwrap());
        bytes.extend(frame(&json!({"jsonrpc":"2.0","id":2,"result":[]})).unwrap());
        let mut wire=Wire{input:Vec::new(),output:io::Cursor::new(bytes),buffer:vec![],messages:0,bytes:0};
        let result=wire.reply(2,Instant::now()+Duration::from_secs(1),&mut||true).unwrap();assert_eq!(result,json!([]));
        let response=take_frame(&mut wire.input).unwrap().unwrap();assert_eq!(response["id"],"foreign");assert_eq!(response["error"]["code"],-32601);assert!(wire.input.is_empty());
        let mut foreign=Wire{input:Vec::new(),output:io::Cursor::new(frame(&json!({"jsonrpc":"2.0","id":9,"result":[]})).unwrap()),buffer:vec![],messages:0,bytes:0};
        assert!(foreign.reply(2,Instant::now()+Duration::from_secs(1),&mut||true).is_err());
        assert!(foreign.reply(2,Instant::now()+Duration::from_secs(1),&mut||false).is_err());
    }
}
