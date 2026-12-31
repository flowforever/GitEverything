//! Fixed-route bounded HTTP/SSE for native selected OpenCode process.
//! User-level boundary excludes malicious same-UID/OS compromise. Owned
//! child uses its fresh local password only; no attach or pairing fallback.
//! No proxy, redirects, arbitrary host, shell, provider discovery or fallback.
use super::super::{AdapterError,Result};
use std::{path::Path,time::Instant};
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) enum Method{Get,Post,Delete}


use base64::{engine::general_purpose::{STANDARD,URL_SAFE_NO_PAD},Engine as _};
use std::{collections::HashSet,io::{Read,Write},net::{Ipv4Addr,SocketAddr,SocketAddrV4,TcpStream},thread,time::Duration};
use zeroize::{Zeroize,Zeroizing};
#[path="owned_child.rs"]
mod owned_child;
const MAX_HEADER:usize=16*1024;
const MAX_LINE:usize=8*1024;
const MAX_BODY:usize=1024*1024;
const MAX_SSE_EVENT:usize=64*1024;
const MAX_CHUNK:usize=1024*1024;
const SSE_PATH:&str="/api/event?types=session.inbox.enqueued&types=session.inbox.delivered&types=session.execution.started&types=session.execution.succeeded&types=session.execution.failed&types=session.execution.interrupted&types=session.text.started&types=session.text.ended&types=session.tool.input.started&types=session.tool.called&types=session.tool.success&types=session.tool.failed&types=session.text.delta";
fn require(ok:bool,err:AdapterError)->Result<()>{if ok{Ok(())}else{Err(err)}}
fn remaining(deadline:Instant)->Result<Duration>{let d=deadline.checked_duration_since(Instant::now()).ok_or(AdapterError::Expired)?;require(!d.is_zero(),AdapterError::Expired)?;Ok(d)}
fn io_error(e:std::io::Error)->AdapterError{match e.kind(){std::io::ErrorKind::TimedOut|std::io::ErrorKind::WouldBlock=>AdapterError::Expired,_=>AdapterError::Closed}}
fn numeric(s:&str)->Option<u64>{if s.is_empty()||!s.bytes().all(|b|b.is_ascii_digit()){None}else{s.parse().ok()}}

#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
mod linux{
use super::*;

use ring::digest::{Context,SHA256};
use std::{collections::BTreeSet,fs::{self,File,OpenOptions,Metadata},io::{Seek,SeekFrom},os::{fd::{AsRawFd,OwnedFd,FromRawFd},unix::fs::{MetadataExt,OpenOptionsExt}},path::{Component,PathBuf}};


const MAX_ELF:u64=512*1024*1024;
const MAX_FDS:usize=4096;
const MAX_TCP:usize=2*1024*1024;
fn bounded_read(path:&Path,limit:usize)->Result<Vec<u8>>{
    let f=File::open(path).map_err(|_|AdapterError::Stale)?;
    let mut v=Vec::new();f.take(limit as u64+1).read_to_end(&mut v).map_err(|_|AdapterError::Stale)?;
    require(v.len()<=limit,AdapterError::Limit)?;Ok(v)
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct FileStamp{dev:u64,ino:u64,mode:u32,owner:u32,group:u32,size:u64,links:u64,mtime:i64,mtime_ns:i64,ctime:i64,ctime_ns:i64}
impl FileStamp{fn of(m:&Metadata)->Self{Self{dev:m.dev(),ino:m.ino(),mode:m.mode(),owner:m.uid(),group:m.gid(),size:m.len(),links:m.nlink(),mtime:m.mtime(),mtime_ns:m.mtime_nsec(),ctime:m.ctime(),ctime_ns:m.ctime_nsec()}}}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct KernelId{dev:u64,ino:u64}
impl KernelId{fn of(m:&Metadata)->Result<Self>{require(m.ino()!=0,AdapterError::Stale)?;Ok(Self{dev:m.dev(),ino:m.ino()})}}
fn uid()->Result<u32>{let (r,e)=unsafe{(libc::getuid(),libc::geteuid())};require(r==e&&e!=0,AdapterError::Denied)?;Ok(e)}
fn valid_path(path:&Path,owner:u32)->Result<()>{
    require(path.is_absolute()&&path.components().all(|x|matches!(x,Component::RootDir|Component::Normal(_))),AdapterError::Denied)?;
    let mut ancestors=path.ancestors().collect::<Vec<_>>();ancestors.reverse();
    for a in ancestors{
        let m=fs::symlink_metadata(a).map_err(|_|AdapterError::Denied)?;
        require(!m.file_type().is_symlink()&&(m.uid()==owner||m.uid()==0)&&m.mode()&0o022==0,AdapterError::Denied)?;
        require(if a==path{m.is_file()}else{m.is_dir()},AdapterError::Denied)?;
    }
    require(fs::canonicalize(path).map_err(|_|AdapterError::Denied)?==path,AdapterError::Denied)
}
fn open_elf(path:&Path,owner:u32)->Result<(File,FileStamp)>{
    valid_path(path,owner)?;
    let f=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(path).map_err(|_|AdapterError::Denied)?;
    let m=f.metadata().map_err(|_|AdapterError::Denied)?;let st=FileStamp::of(&m);
    require(m.is_file()&&st.ino!=0&&st.links==1&&st.mode&0o111!=0&&st.mode&0o6022==0&&(st.owner==owner||st.owner==0)&&st.size>=64&&st.size<=MAX_ELF,AdapterError::Denied)?;
    require(FileStamp::of(&fs::symlink_metadata(path).map_err(|_|AdapterError::Denied)?)==st,AdapterError::Stale)?;
    Ok((f,st))
}
fn elf_hash(f:&mut File,stamp:FileStamp)->Result<[u8;32]>{
    f.seek(SeekFrom::Start(0)).map_err(|_|AdapterError::Stale)?;
    let mut head=[0u8;64];f.read_exact(&mut head).map_err(|_|AdapterError::Denied)?;
    let machine=u16::from_le_bytes([head[18],head[19]]);
    let arch=if cfg!(target_arch="x86_64"){62}else if cfg!(target_arch="aarch64"){183}else{0};
    require(&head[..7]==b"\x7fELF\x02\x01\x01"&&arch!=0&&machine==arch&&matches!(u16::from_le_bytes([head[16],head[17]]),2|3),AdapterError::Unsupported)?;
    let mut h=Context::new(&SHA256);h.update(&head);let mut total=64u64;let mut b=[0u8;65536];
    loop{let n=f.read(&mut b).map_err(|_|AdapterError::Stale)?;if n==0{break}total=total.checked_add(n as u64).ok_or(AdapterError::Limit)?;require(total<=stamp.size,AdapterError::Stale)?;h.update(&b[..n]);}
    require(total==stamp.size&&FileStamp::of(&f.metadata().map_err(|_|AdapterError::Stale)?)==stamp,AdapterError::Stale)?;
    Ok(h.finish().as_ref().try_into().expect("SHA256"))
}
fn proc_path(pid:u32,leaf:&str)->PathBuf{PathBuf::from(format!("/proc/{pid}")).join(leaf)}
fn start_time(pid:u32)->Result<u64>{
    let raw=bounded_read(&proc_path(pid,"stat"),8192)?;let s=std::str::from_utf8(&raw).map_err(|_|AdapterError::Stale)?;
    require(s.starts_with(&format!("{pid} (")),AdapterError::Stale)?;
    let (_,tail)=s.rsplit_once(") ").ok_or(AdapterError::Stale)?;let mut fields=tail.split_ascii_whitespace();
    let state=fields.next().ok_or(AdapterError::Stale)?;require(!matches!(state,"Z"|"X"|"x"),AdapterError::Stale)?;
    let start=fields.nth(18).and_then(numeric).ok_or(AdapterError::Stale)?;require(start>0,AdapterError::Stale)?;Ok(start)
}
fn process_owner(pid:u32,owner:u32)->Result<()>{
    let raw=bounded_read(&proc_path(pid,"status"),65536)?;let s=std::str::from_utf8(&raw).map_err(|_|AdapterError::Stale)?;
    let u=s.lines().find_map(|l|l.strip_prefix("Uid:")).ok_or(AdapterError::Stale)?;
    let values=u.split_ascii_whitespace().collect::<Vec<_>>();
    require(values.len()==4&&values.iter().all(|v|numeric(v)==Some(owner as u64)),AdapterError::Denied)?;
    for n in ["CapEff:","CapPrm:"]{let v=s.lines().find_map(|l|l.strip_prefix(n)).ok_or(AdapterError::Stale)?.trim();require(!v.is_empty()&&v.bytes().all(|b|b==b'0'),AdapterError::Denied)?;}
    Ok(())
}
fn socket_ids(pid:u32)->Result<BTreeSet<u64>>{
    let mut out=BTreeSet::new();let list=fs::read_dir(proc_path(pid,"fd")).map_err(|_|AdapterError::Stale)?;
    for(index,entry)in list.enumerate(){
        require(index<MAX_FDS,AdapterError::Limit)?;
        let entry=entry.map_err(|_|AdapterError::Stale)?;
        let link=match fs::read_link(entry.path()){Ok(v)=>v,Err(e)if e.kind()==std::io::ErrorKind::NotFound=>continue,Err(_)=>return Err(AdapterError::Stale)};
        if let Some(v)=link.to_str().and_then(|x|x.strip_prefix("socket:[")).and_then(|x|x.strip_suffix(']')){
            let i=numeric(v).ok_or(AdapterError::Stale)?;require(i>0,AdapterError::Stale)?;out.insert(i);
        }
    }Ok(out)
}
#[derive(Clone,Debug,PartialEq,Eq)]
struct TcpRow{local:String,port:u16,remote:String,remote_port:u16,state:u8,uid:u32,inode:u64,v6:bool}
fn endpoint(s:&str,v6:bool)->Result<(String,u16)>{
    let (host,port)=s.split_once(':').ok_or(AdapterError::Protocol)?;
    require(host.len()==(if v6{32}else{8})&&host.bytes().all(|b|b.is_ascii_hexdigit())&&port.len()==4&&port.bytes().all(|b|b.is_ascii_hexdigit()),AdapterError::Protocol)?;
    Ok((host.to_ascii_uppercase(),u16::from_str_radix(port,16).map_err(|_|AdapterError::Protocol)?))
}
fn parse_tcp(raw:&[u8],v6:bool)->Result<Vec<TcpRow>>{
    let s=std::str::from_utf8(raw).map_err(|_|AdapterError::Protocol)?;let mut lines=s.lines();
    require(lines.next().is_some_and(|h|h.contains("local_address")&&(h.contains("rem_address")||h.contains("remote_address"))),AdapterError::Protocol)?;
    let mut out=Vec::new();
    for line in lines{let f=line.split_ascii_whitespace().collect::<Vec<_>>();require(f.len()>=10&&f[3].len()==2,AdapterError::Protocol)?;
        let(local,port)=endpoint(f[1],v6)?;let(remote,remote_port)=endpoint(f[2],v6)?;
        let state=u8::from_str_radix(f[3],16).map_err(|_|AdapterError::Protocol)?;
        let uid=numeric(f[7]).and_then(|v|u32::try_from(v).ok()).ok_or(AdapterError::Protocol)?;
        let inode=numeric(f[9]).ok_or(AdapterError::Protocol)?;
        out.push(TcpRow{local,port,remote,remote_port,state,uid,inode,v6});
    }Ok(out)
}
fn tcp_rows()->Result<Vec<TcpRow>>{
    let mut rows=parse_tcp(&bounded_read(Path::new("/proc/self/net/tcp"),MAX_TCP)?,false)?;
    // IPv6 listening on the same port is conservatively an ambiguity,
    // including dual-stack/reuse. If unavailable, do not assume absence.
    rows.extend(parse_tcp(&bounded_read(Path::new("/proc/self/net/tcp6"),MAX_TCP)?,true)?);Ok(rows)
}
const LOOP:&str="0100007F";
fn select_listener(rows:&[TcpRow],owned:&BTreeSet<u64>,owner:u32)->Result<Option<(u16,u64)>>{
    let ours=rows.iter().filter(|r|r.state==10&&owned.contains(&r.inode)).collect::<Vec<_>>();
    if ours.is_empty(){return Ok(None)}
    require(ours.len()==1,AdapterError::Denied)?;let r=ours[0];
    require(!r.v6&&r.local==LOOP&&r.remote=="00000000"&&r.remote_port==0&&r.port>0&&r.inode>0&&r.uid==owner,AdapterError::Denied)?;
    require(rows.iter().filter(|x|x.state==10&&x.port==r.port).count()==1,AdapterError::Denied)?;
    Ok(Some((r.port,r.inode)))
}
fn accepted_inode(rows:&[TcpRow],owned:&BTreeSet<u64>,owner:u32,port:u16,client:u16)->Result<Option<u64>>{
    let found=rows.iter().filter(|r|!r.v6&&r.local==LOOP&&r.remote==LOOP&&r.port==port&&r.remote_port==client&&r.state==1).collect::<Vec<_>>();
    if found.is_empty(){return Ok(None)}
    require(found.len()==1,AdapterError::Stale)?;let r=found[0];
    if r.inode==0{return Ok(None)}
    require(r.uid==owner,AdapterError::Denied)?;
    Ok(owned.contains(&r.inode).then_some(r.inode))
}
fn live(pidfd:&OwnedFd)->Result<()>{
    let mut p=libc::pollfd{fd:pidfd.as_raw_fd(),events:libc::POLLIN,revents:0};
    require(unsafe{libc::poll(&mut p,1,0)}==0&&p.revents==0,AdapterError::Stale)
}
fn hold_pid(pid:u32)->Result<OwnedFd>{
    let n=unsafe{libc::syscall(libc::SYS_pidfd_open,pid as libc::pid_t,0)};
    if n<0||n>i32::MAX as libc::c_long{return Err(AdapterError::Unsupported)}
    let fd=unsafe{OwnedFd::from_raw_fd(n as i32)};
    let flags=unsafe{libc::fcntl(fd.as_raw_fd(),libc::F_GETFD)};
    require(flags>=0&&flags&libc::FD_CLOEXEC!=0,AdapterError::Stale)?;
    live(&fd)?;Ok(fd)
}
fn network_ns(pid:u32)->Result<(File,KernelId)>{
    let f=File::open(proc_path(pid,"ns/net")).map_err(|_|AdapterError::Stale)?;
    let id=KernelId::of(&f.metadata().map_err(|_|AdapterError::Stale)?)?;
    let own=KernelId::of(&fs::metadata("/proc/self/ns/net").map_err(|_|AdapterError::Stale)?)?;
    require(id==own,AdapterError::Denied)?;Ok((f,id))
}
pub(super) struct LinuxPeer{
    path:PathBuf,image:File,stamp:FileStamp,image_sha:[u8;32],owner:u32,pid:u32,start:u64,pidfd:OwnedFd,net:File,net_id:KernelId,port:u16,listener:u64,
}
impl LinuxPeer{
    pub(super) fn from_pid(path:&Path,pid:u32,port:u16)->Result<Self>{
        let owner=uid()?;let(mut image,stamp)=open_elf(path,owner)?;let image_sha=elf_hash(&mut image,stamp)?;
        process_owner(pid,owner)?;let start=start_time(pid)?;let pidfd=hold_pid(pid)?;let(net,net_id)=network_ns(pid)?;
        require(start_time(pid)?==start&&fs::read_link(proc_path(pid,"exe")).map_err(|_|AdapterError::Stale)?==path,AdapterError::Stale)?;
        require(FileStamp::of(&fs::metadata(proc_path(pid,"exe")).map_err(|_|AdapterError::Stale)?)==stamp,AdapterError::Stale)?;
        let(actual_port,listener)=select_listener(&tcp_rows()?,&socket_ids(pid)?,owner)?.ok_or(AdapterError::Denied)?;
        require(actual_port==port,AdapterError::Denied)?;
        let peer=Self{path:path.to_owned(),image,stamp,image_sha,owner,pid,start,pidfd,net,net_id,port,listener};peer.verify()?;Ok(peer)
    }
    pub(super) fn verify(&self)->Result<()>{
        live(&self.pidfd)?;require(uid()?==self.owner&&start_time(self.pid)?==self.start,AdapterError::Stale)?;
        process_owner(self.pid,self.owner)?;
        valid_path(&self.path,self.owner)?;
        require(FileStamp::of(&self.image.metadata().map_err(|_|AdapterError::Stale)?)==self.stamp&&
            FileStamp::of(&fs::symlink_metadata(&self.path).map_err(|_|AdapterError::Stale)?)==self.stamp&&
            fs::read_link(proc_path(self.pid,"exe")).map_err(|_|AdapterError::Stale)?==self.path&&
            FileStamp::of(&fs::metadata(proc_path(self.pid,"exe")).map_err(|_|AdapterError::Stale)?)==self.stamp,AdapterError::Stale)?;
        require(KernelId::of(&self.net.metadata().map_err(|_|AdapterError::Stale)?)?==self.net_id&&network_ns(self.pid)?.1==self.net_id,AdapterError::Stale)?;
        require(select_listener(&tcp_rows()?,&socket_ids(self.pid)?,self.owner)?==Some((self.port,self.listener)),AdapterError::Stale)?;
        live(&self.pidfd)?;require(start_time(self.pid)?==self.start,AdapterError::Stale)
    }
    pub(super) fn identity_digest(&self)->[u8;32]{
        let mut h=Context::new(&SHA256);h.update(b"GitEverything user-mode local OpenCode identity v1\0");
        h.update(&self.pid.to_be_bytes());h.update(&self.start.to_be_bytes());h.update(&self.owner.to_be_bytes());
        h.update(&self.image_sha);h.update(&self.stamp.dev.to_be_bytes());h.update(&self.stamp.ino.to_be_bytes());
        h.update(&self.net_id.dev.to_be_bytes());h.update(&self.net_id.ino.to_be_bytes());
        h.update(&self.port.to_be_bytes());h.update(&self.listener.to_be_bytes());
        h.finish().as_ref().try_into().expect("SHA256")
    }
    pub(super) fn accepted(&self,client:u16)->Result<Option<u64>>{self.verify()?;let result=accepted_inode(&tcp_rows()?,&socket_ids(self.pid)?,self.owner,self.port,client)?;self.verify()?;Ok(result)}

}

#[cfg(test)] mod tests{use super::*;
#[test]fn exact_one_listener_and_accepted_tuple(){
    let header="sl local_address rem_address st tx_queue rx_queue tr tm->when retrnsmt uid timeout inode\n";
    // proc tcp has merged tx/rx and timer columns; exact row matching.
    let wire=format!("{header}0: 0100007F:1234 00000000:0000 0A 0:0 0:0 0 1000 0 7\n1: 0100007F:1234 0100007F:4321 01 0:0 0:0 0 1000 0 8\n");
    let rows=parse_tcp(wire.as_bytes(),false).unwrap();let held=BTreeSet::from([7,8]);
    assert_eq!(select_listener(&rows,&held,1000).unwrap(),Some((0x1234,7)));
    assert_eq!(accepted_inode(&rows,&held,1000,0x1234,0x4321).unwrap(),Some(8));
    assert_eq!(accepted_inode(&rows,&BTreeSet::from([7]),1000,0x1234,0x4321).unwrap(),None);
    let mut duplicate=rows.clone();let mut other=rows[0].clone();other.inode=99;other.local="00000000".into();duplicate.push(other);
    assert!(select_listener(&duplicate,&held,1000).is_err());
    assert_eq!(accepted_inode(&rows,&held,1000,0x1234,0x4322).unwrap(),None);
}
}

}
pub(super) struct LocalPeer{child:owned_child::OwnedPeer,choice:super::OpenCodeAuthInput,directory:String,session:String,
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]bridge:Option<std::sync::Arc<super::bridge_ipc::BridgeStage>>,
}
impl LocalPeer{
    pub(super) fn launch(executable:&Path,profile:&Path,checkout:&Path,deadline:Instant,choice:super::OpenCodeAuthInput,session:String)->Result<(Self,Zeroizing<Vec<u8>>)>{
        let directory=checkout.to_str().ok_or(AdapterError::Denied)?.to_owned();
        require(valid_id(&session,"ses_")&&!directory.is_empty()&&directory.len()<=4096&&!directory.chars().any(char::is_control),AdapterError::Denied)?;
        let(child,secret)=owned_child::OwnedPeer::launch(executable,profile,checkout,deadline)?;Ok((Self{child,choice,directory,session,#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]bridge:None},secret))
    }
    #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
    pub(super) fn launch_bridge(executable:&Path,checkout:&Path,deadline:Instant,choice:super::OpenCodeAuthInput,session:String,stage:std::sync::Arc<super::bridge_ipc::BridgeStage>)->Result<(Self,Zeroizing<Vec<u8>>)> {
        let directory=checkout.to_str().ok_or(AdapterError::Denied)?.to_owned();
        require(valid_id(&session,"ses_")&&!directory.is_empty()&&directory.len()<=4096&&!directory.chars().any(char::is_control),AdapterError::Denied)?;
        stage.verify().map_err(|_|AdapterError::Denied)?;
        let(child,secret)=owned_child::OwnedPeer::launch_bridge(executable,checkout,deadline,&stage)?;
        Ok((Self{child,choice,directory,session,bridge:Some(stage)},secret))
    }
    fn bridge_only(&self)->bool{
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]{self.bridge.is_some()}
        #[cfg(not(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows)))]{false}
    }
    pub(super) fn close(&self)->Result<()>{self.child.close()}
    pub(super) fn verify(&self)->Result<()>{
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]if let Some(stage)=&self.bridge{stage.verify().map_err(|_|AdapterError::Stale)?;}
        self.child.verify()?;
        #[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]if let Some(stage)=&self.bridge{stage.verify().map_err(|_|AdapterError::Stale)?;}
        Ok(())
    }
    pub(super) fn pid(&self)->u32{self.child.pid()}
    pub(super) fn origin(&self)->String{self.child.origin()}
    pub(super) fn identity_digest(&self)->[u8;32]{self.child.identity_digest()}
    fn port(&self)->u16{self.child.port()}
    fn accepted(&self,client:u16)->Result<Option<u64>>{self.child.accepted(client)}
    fn connect(&self,deadline:Instant)->Result<Connection>{
        self.verify()?;
        let addr=SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST,self.port()));
        let stream=TcpStream::connect_timeout(&addr,remaining(deadline)?).map_err(io_error)?;
        let local=stream.local_addr().map_err(io_error)?;
        let SocketAddr::V4(local)=local else{return Err(AdapterError::Denied)};
        require(*local.ip()==Ipv4Addr::LOCALHOST&&local.port()!=0&&stream.peer_addr().map_err(io_error)?==addr,AdapterError::Denied)?;
        stream.set_nodelay(true).map_err(io_error)?;
        let client=local.port();
        // No request bytes until the exact accepted TCP tuple is native-proven
        // to belong to the approved live process; platform-specific identity.
        let inode=loop{let left=remaining(deadline)?;if let Some(i)=self.accepted(client)?{break i}thread::sleep(left.min(Duration::from_millis(10)))};
        let conn=Connection{stream,client,inode,peer:self.identity_digest(),buf:[0;8192],cursor:0,used:0};conn.verify(self)?;Ok(conn)
    }
    pub(super) fn json(&self,method:Method,path:&str,body:Option<&[u8]>,auth:Option<&[u8]>,deadline:Instant)->Result<(u16,Vec<u8>)>{
        validate_route(method,path,false,auth,body,self.choice,&self.directory,&self.session,self.bridge_only())?;
        let mut c=self.connect(deadline)?;
        c.request(self,method,path,body,auth,false,deadline)?;
        let(status,framing)=response_head(&mut c,false,deadline)?;
        let mut body_reader=Body::new(c,framing);let mut result=Zeroizing::new(Vec::new());
        while let Some(b)=body_reader.byte(deadline)?{require(result.len()<MAX_BODY,AdapterError::Limit)?;result.push(b);}
        require(body_reader.conn.cursor==body_reader.conn.used,AdapterError::Protocol)?;
        body_reader.conn.verify(self)?;Ok((status,std::mem::take(&mut *result)))
    }
    pub(super) fn sse(&self,path:&str,auth:Option<&[u8]>,deadline:Instant)->Result<Sse>{
        validate_route(Method::Get,path,true,auth,None,self.choice,&self.directory,&self.session,self.bridge_only())?;
        let mut c=self.connect(deadline)?;
        c.request(self,Method::Get,path,None,auth,true,deadline)?;
        let(status,framing)=response_head(&mut c,true,deadline)?;
        require(status==200&&matches!(framing,Framing::Chunked),AdapterError::Protocol)?;
        c.verify(self)?;
        Ok(Sse{body:Body::new(c,framing),record:Vec::new(),line:0,total:0,retired:false})
    }
}
fn canonical_url(s:&str,n:usize)->bool{URL_SAFE_NO_PAD.decode(s).is_ok_and(|v|{let v=Zeroizing::new(v);v.len()==n&&URL_SAFE_NO_PAD.encode(v.as_slice())==s})}
fn valid_id(s:&str,prefix:&str)->bool{s.starts_with(prefix)&&s.len()>prefix.len()&&s.len()<=128&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-')}
fn valid_password(raw:&[u8])->bool{raw.len()==43&&std::str::from_utf8(raw).is_ok_and(|s|canonical_url(s,32))}
// Only the independently pinned public GitHub and OpenAI device flows. The directory
// is percent-encoded in native code, never a renderer URL. No generic
// integration list, arbitrary provider, key, external/command, or complete.
fn oauth_route(method:Method,path:&str,sse:bool,body:Option<&[u8]>,choice:super::OpenCodeAuthInput,directory:&str,repo_only:bool)->Option<bool>{
    let (route,query)=path.split_once("?location%5Bdirectory%5D=")?;
    if !route.starts_with("/api/integration/")&&route!="/api/plugin"{return None}
    let bytes=query.as_bytes();
    let (chunks,remainder)=bytes.as_chunks::<3>();
    let exact_directory=!bytes.is_empty()&&bytes.len()<=12288&&remainder.is_empty()&&chunks.iter().all(|chunk|chunk[0]==b'%'&&chunk[1..].iter().all(|b|b.is_ascii_digit()||matches!(*b,b'A'..=b'F')));
    if sse||!exact_directory{return Some(false)}
    let decoded=chunks.iter().map(|c|u8::from_str_radix(std::str::from_utf8(&c[1..]).ok()?,16).ok()).collect::<Option<Vec<_>>>();
    if decoded.as_deref().and_then(|v|std::str::from_utf8(v).ok())!=Some(directory){return Some(false)}
    if route=="/api/plugin"{return Some(repo_only&&method==Method::Get&&body.is_none())}
    let root=match choice{super::OpenCodeAuthInput::GithubCopilot=>"/api/integration/github-copilot",super::OpenCodeAuthInput::OpenAiCodex=>"/api/integration/openai"};
    if route!=root&&!route.strip_prefix(root).is_some_and(|p|p.starts_with("/")){return Some(false)}
    if matches!(route,"/api/integration/github-copilot"|"/api/integration/openai"){return Some(method==Method::Get&&body.is_none())}
    const GITHUB:&str="/api/integration/github-copilot/connect/oauth";
    const CODEX:&str="/api/integration/openai/connect/oauth";
    if route==GITHUB{return Some(method==Method::Post&&body==Some(br#"{"answer":{"deploymentType":"github.com"},"methodID":"device"}"#.as_slice()))}
    if route==CODEX{return Some(method==Method::Post&&body==Some(br#"{"methodID":"chatgpt-headless"}"#.as_slice()))}
    for prefix in ["/api/integration/github-copilot/connect/oauth/","/api/integration/openai/connect/oauth/"]{
        if let Some(attempt)=route.strip_prefix(prefix){return Some(valid_id(attempt,"con_")&&matches!(method,Method::Get|Method::Delete)&&body.is_none())}
    }
    Some(false)
}
// Keep the exact method/body/auth/route and native provider/session/checkout policy
// explicit at this validation boundary; never collapse them into caller authority.
#[allow(clippy::too_many_arguments)]
fn validate_route(method:Method,path:&str,sse:bool,auth:Option<&[u8]>,body:Option<&[u8]>,choice:super::OpenCodeAuthInput,directory:&str,session:&str,repo_only:bool)->Result<()>{
    require(auth.is_some_and(valid_password),AdapterError::Denied)?;
    if let Some(ok)=oauth_route(method,path,sse,body,choice,directory,repo_only){return require(ok,AdapterError::Denied)}
    require(path.len()<=2048&&path.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'/'|b'_'|b'-'|b'.'|b'?'|b'='|b'&')),AdapterError::Denied)?;
    if sse{return require(method==Method::Get&&path==SSE_PATH&&body.is_none(),AdapterError::Denied)}
    let good=match method{
        Method::Get=>{
            let parts=path.strip_prefix("/api/session/").map(|p|p.split('/').collect::<Vec<_>>());
            matches!(path,"/api/info"|"/api/session/active")||parts.is_some_and(|p|{
                p[0]==session&&(p.len()==1||(p.len()==2&&p[1]=="inbox")||(p.len()==3&&p[1]=="message"&&valid_id(p[2],"msg_")))
            })
        },
        Method::Delete=>false,
        Method::Post=>path=="/api/session"||path.strip_prefix("/api/session/").is_some_and(|p|{
            let parts=p.split('/').collect::<Vec<_>>();parts.len()==2&&parts[0]==session&&matches!(parts[1],"prompt"|"interrupt?resume=false")
        }),
    };
    require(good&&match method{
        Method::Get|Method::Delete=>body.is_none(),
        Method::Post if path.ends_with("/interrupt?resume=false")=>body.is_none(),
        Method::Post if path=="/api/session"=>body.is_some_and(|b|b.len()<=64*1024&&
            super::parse_session_list_json(b).is_ok_and(|v|{
                let mut expected=serde_json::json!({"id":session,"location":{"directory":directory},"model":{"id":choice.model(),"providerID":choice.provider()}});
                if repo_only{expected["permissions"]=super::bridge_permissions();}
                v==expected
            })),
        Method::Post if path.ends_with("/prompt")=>body.is_some_and(|b|b.len()<=64*1024&&
            super::parse_session_list_json(b).is_ok_and(|v|v.as_object().is_some_and(|o|o.len()==4)&&
                v["id"].as_str().is_some_and(|id|valid_id(id,"msg_"))&&v["text"].as_str().is_some_and(super::super::display_safe_prompt)&&v["delivery"]=="steer"&&v["resume"]==true)),
        _=>false
    },AdapterError::Denied)
}
struct Connection{stream:TcpStream,client:u16,inode:u64,peer:[u8;32],buf:[u8;8192],cursor:usize,used:usize}
impl Connection{
    fn verify(&self,peer:&LocalPeer)->Result<()>{
        require(self.peer==peer.identity_digest()&&peer.accepted(self.client)?==Some(self.inode),AdapterError::Stale)
    }
    // Explicit owned peer, authenticated request and absolute deadline travel
    // together to the checked socket write; no ambient transport authority.
    #[allow(clippy::too_many_arguments)]
    fn request(&mut self,peer:&LocalPeer,method:Method,path:&str,body:Option<&[u8]>,auth:Option<&[u8]>,sse:bool,deadline:Instant)->Result<()>{
        self.verify(peer)?;let mut req=Zeroizing::new(Vec::new());
        let meth=match method{Method::Get=>"GET",Method::Post=>"POST",Method::Delete=>"DELETE"};let accept=if sse{"text/event-stream"}else{"application/json"};
        write!(&mut *req,"{meth} {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAccept: {accept}\r\nConnection: keep-alive\r\n",peer.port()).map_err(|_|AdapterError::State)?;
        if let Some(token)=auth{let mut raw=Zeroizing::new(b"opencode:".to_vec());raw.extend_from_slice(token);let encoded=Zeroizing::new(STANDARD.encode(&*raw));write!(&mut *req,"Authorization: Basic {}\r\n",*encoded).map_err(|_|AdapterError::State)?;}
        if let Some(body)=body{write!(&mut *req,"Content-Type: application/json\r\nContent-Length: {}\r\n",body.len()).map_err(|_|AdapterError::State)?;}else if method==Method::Post{req.extend_from_slice(b"Content-Length: 0\r\n");}
        req.extend_from_slice(b"\r\n");if let Some(body)=body{req.extend_from_slice(body)}
        let mut pos=0;while pos<req.len(){self.stream.set_write_timeout(Some(remaining(deadline)?)).map_err(io_error)?;
            let n=self.stream.write(&req[pos..]).map_err(io_error)?;require(n>0,AdapterError::Closed)?;pos+=n;
        }
        self.verify(peer)
    }
    fn byte(&mut self,deadline:Instant)->Result<u8>{
        remaining(deadline)?;
        if self.cursor==self.used{
            self.stream.set_read_timeout(Some(remaining(deadline)?)).map_err(io_error)?;
            self.used=self.stream.read(&mut self.buf).map_err(io_error)?;self.cursor=0;
            require(self.used>0,AdapterError::Closed)?;
        }
        let b=self.buf[self.cursor];self.cursor+=1;Ok(b)
    }
}
impl Drop for Connection{fn drop(&mut self){self.buf.zeroize();let _=self.stream.shutdown(std::net::Shutdown::Both);}}
#[derive(Clone,Copy)]
enum Framing{Length(usize),Chunked}
trait Octets{fn read_byte(&mut self,deadline:Instant)->Result<u8>;}
impl Octets for Connection{fn read_byte(&mut self,deadline:Instant)->Result<u8>{self.byte(deadline)}}
fn header_line(c:&mut impl Octets,total:&mut usize,deadline:Instant)->Result<Vec<u8>>{
    let mut v=Vec::new();loop{let b=c.read_byte(deadline)?;*total=total.checked_add(1).ok_or(AdapterError::Limit)?;require(*total<=MAX_HEADER&&v.len()<MAX_LINE,AdapterError::Limit)?;
        if b==b'\n'{require(v.pop()==Some(b'\r'),AdapterError::Protocol)?;return Ok(v)}
        require(b==b'\r'||b==b'\t'||(32..=126).contains(&b),AdapterError::Protocol)?;v.push(b);
    }
}
fn exact_media_type(actual:&str,expected:&str)->bool{
    let mut fields=actual.split(';');
    if fields.next().map(str::trim)!=Some(expected){return false}
    match fields.next(){None=>true,Some(parameter)=>parameter.trim()=="charset=utf-8"&&fields.next().is_none()}
}
fn response_head(c:&mut impl Octets,sse:bool,deadline:Instant)->Result<(u16,Framing)>{
    let mut total=0;let first=header_line(c,&mut total,deadline)?;let first=std::str::from_utf8(&first).map_err(|_|AdapterError::Protocol)?;
    let mut p=first.splitn(3,' ');require(p.next()==Some("HTTP/1.1"),AdapterError::Protocol)?;
    let status=p.next().filter(|x|x.len()==3).and_then(numeric).and_then(|n|u16::try_from(n).ok()).ok_or(AdapterError::Protocol)?;
    require((200..=599).contains(&status)&&!(300..=399).contains(&status)&&p.next().is_some(),AdapterError::Protocol)?;
    let mut seen=HashSet::new();let(mut content_type,mut length,mut chunked)=(None,None,false);
    loop{let line=header_line(c,&mut total,deadline)?;if line.is_empty(){break}
        require(seen.len()<64,AdapterError::Limit)?;
        let line=std::str::from_utf8(&line).map_err(|_|AdapterError::Protocol)?;
        let(k,v)=line.split_once(':').ok_or(AdapterError::Protocol)?;
        require(!k.is_empty()&&k.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'),AdapterError::Protocol)?;
        let k=k.to_ascii_lowercase();let v=v.trim_matches([' ','\t']);
        require(!v.contains('\r'),AdapterError::Protocol)?;
        // Unrelated repeatable headers (e.g. Vary) are not authority. Exact
        // duplicate-sensitive framing/content/redirect headers are rejected.
        if matches!(k.as_str(),"content-length"|"transfer-encoding"|"content-type"|"content-encoding"|"connection"|"location"){
            require(seen.insert(k.clone()),AdapterError::Protocol)?;
        }else{seen.insert(k.clone());}
        match k.as_str(){
            "content-length"=>{let n=numeric(v).and_then(|x|usize::try_from(x).ok()).ok_or(AdapterError::Protocol)?;require(n<=MAX_BODY,AdapterError::Limit)?;length=Some(n);}
            "transfer-encoding"=>{require(v.eq_ignore_ascii_case("chunked"),AdapterError::Protocol)?;chunked=true;}
            "content-type"=>content_type=Some(v.to_ascii_lowercase()),
            "content-encoding"=>require(v.eq_ignore_ascii_case("identity"),AdapterError::Protocol)?,
            "connection"=>require(v.eq_ignore_ascii_case("keep-alive"),AdapterError::Protocol)?,
            "location"|"upgrade"=>return Err(AdapterError::Protocol),
            _=>{}
        }
    }
    require(!(chunked&&length.is_some()),AdapterError::Protocol)?;
    if sse{require(status==200&&content_type.as_deref().is_some_and(|t|exact_media_type(t,"text/event-stream"))&&chunked,AdapterError::Protocol)?;}
    else if status==204{require(!chunked&&length.unwrap_or(0)==0,AdapterError::Protocol)?;return Ok((status,Framing::Length(0)))}
    else{require(content_type.as_deref().is_some_and(|t|exact_media_type(t,"application/json")),AdapterError::Protocol)?;}
    Ok((status,if chunked{Framing::Chunked}else{Framing::Length(length.ok_or(AdapterError::Protocol)?)}))
}
enum Chunk{Size(Vec<u8>),Data(usize),DataCrlf(usize),EndCrlf(usize),Done}
struct Body<C>{conn:C,remaining:Option<usize>,chunk:Chunk}
impl<C:Octets> Body<C>{
    fn new(conn:C,framing:Framing)->Self{Self{conn,remaining:match framing{Framing::Length(n)=>Some(n),Framing::Chunked=>None},chunk:Chunk::Size(Vec::new())}}
    fn byte(&mut self,deadline:Instant)->Result<Option<u8>>{
        if let Some(left)=self.remaining.as_mut(){if *left==0{return Ok(None)}let b=self.conn.read_byte(deadline)?;*left-=1;return Ok(Some(b))}
        loop{match &mut self.chunk{
            Chunk::Size(line)=>{
                let b=self.conn.read_byte(deadline)?;
                if b==b'\n'{require(line.pop()==Some(b'\r')&&!line.is_empty()&&line.len()<=8&&line.iter().all(u8::is_ascii_hexdigit),AdapterError::Protocol)?;
                    let n=usize::from_str_radix(std::str::from_utf8(line).map_err(|_|AdapterError::Protocol)?,16).map_err(|_|AdapterError::Protocol)?;
                    require(n<=MAX_CHUNK,AdapterError::Limit)?;self.chunk=if n==0{Chunk::EndCrlf(0)}else{Chunk::Data(n)};
                }else{require(line.len()<9&&(b==b'\r'||b.is_ascii_hexdigit()),AdapterError::Protocol)?;line.push(b);}
            },
            Chunk::Data(left)=>{let b=self.conn.read_byte(deadline)?;*left-=1;if *left==0{self.chunk=Chunk::DataCrlf(0)}return Ok(Some(b))},
            Chunk::DataCrlf(i)=>{let b=self.conn.read_byte(deadline)?;require(b==b"\r\n"[*i],AdapterError::Protocol)?;*i+=1;if *i==2{self.chunk=Chunk::Size(Vec::new())}},
            Chunk::EndCrlf(i)=>{let b=self.conn.read_byte(deadline)?;require(b==b"\r\n"[*i],AdapterError::Protocol)?;*i+=1;if *i==2{self.chunk=Chunk::Done}},
            Chunk::Done=>return Ok(None),
        }}
    }
}
pub(super) struct Sse{body:Body<Connection>,record:Vec<u8>,line:usize,total:u64,retired:bool}
impl Sse{
    pub(super) fn next(&mut self,peer:&LocalPeer,deadline:Instant)->Result<Option<Vec<u8>>>{
        require(!self.retired,AdapterError::Closed)?;
        let result=self.next_inner(peer,deadline);
        if result.is_err(){self.retired=true;let _=self.body.conn.stream.shutdown(std::net::Shutdown::Both);}
        result
    }
    fn next_inner(&mut self,peer:&LocalPeer,deadline:Instant)->Result<Option<Vec<u8>>>{
        self.body.conn.verify(peer)?;
        loop{
            let b=match self.body.byte(deadline){Ok(Some(b))=>b,Ok(None)=>return Err(AdapterError::Closed),Err(AdapterError::Expired)=>{self.body.conn.verify(peer)?;return Ok(None)},Err(e)=>return Err(e)};
            self.total=self.total.checked_add(1).ok_or(AdapterError::Limit)?;require(self.total<=16*1024*1024&&self.record.len()<MAX_SSE_EVENT&&self.line<MAX_SSE_EVENT,AdapterError::Limit)?;
            require(b!=0,AdapterError::Protocol)?;
            self.record.push(b);
            if b==b'\n'{
                let empty=self.line==0||(self.line==1&&self.record.get(self.record.len()-2)==Some(&b'\r'));
                self.line=0;
                if empty{
                    let frame=std::mem::take(&mut self.record);require(std::str::from_utf8(&frame).is_ok(),AdapterError::Protocol)?;
                    self.body.conn.verify(peer)?;return Ok(Some(frame))
                }
            }else{self.line+=1;}
        }
    }
}
#[cfg(test)]
mod tests{
use super::*;
struct Bytes{wire:Vec<u8>,at:usize,timeout_at:Option<usize>}
impl Bytes{fn new(wire:&[u8])->Self{Self{wire:wire.to_vec(),at:0,timeout_at:None}}}
impl Octets for Bytes{fn read_byte(&mut self,_:Instant)->Result<u8>{
    if self.timeout_at==Some(self.at){self.timeout_at=None;return Err(AdapterError::Expired)}
    let b=*self.wire.get(self.at).ok_or(AdapterError::Closed)?;self.at+=1;Ok(b)
}}
#[test]fn http_framing_strict_and_chunk_state_survives_poll_timeout(){
    let deadline=Instant::now()+Duration::from_secs(1);
    let mut wire=Bytes::new(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}");
    let(status,f)=response_head(&mut wire,false,deadline).unwrap();assert_eq!(status,200);
    let mut b=Body::new(wire,f);assert_eq!(b.byte(deadline).unwrap(),Some(b'{'));assert_eq!(b.byte(deadline).unwrap(),Some(b'}'));assert_eq!(b.byte(deadline).unwrap(),None);
    for head in [
        &b"HTTP/1.1 302 Found\r\nLocation: http://elsewhere/\r\nContent-Length: 0\r\n\r\n"[..],
        &b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\n"[..],
        &b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n"[..],
        &b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Encoding: gzip\r\nContent-Length: 2\r\n\r\n"[..],
    ]{assert!(response_head(&mut Bytes::new(head),false,deadline).is_err());}
    let mut w=Bytes::new(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n0\r\n\r\n");
    let(_,f)=response_head(&mut w,true,deadline).unwrap();
    w.timeout_at=Some(w.at+1);let mut b=Body::new(w,f);
    assert_eq!(b.byte(deadline),Err(AdapterError::Expired));
    assert_eq!(b.byte(deadline).unwrap(),Some(b'a'));assert_eq!(b.byte(deadline).unwrap(),Some(b'b'));assert_eq!(b.byte(deadline).unwrap(),Some(b'c'));assert_eq!(b.byte(deadline).unwrap(),None);
    for bad in [&b"2;ext=x\r\nab\r\n0\r\n\r\n"[..],&b"2\r\nabX\n0\r\n\r\n"[..],&b"0\r\ntrailer: x\r\n\r\n"[..]]{
        let mut b=Body::new(Bytes::new(bad),Framing::Chunked);
        let mut got_error=false;for _ in 0..4{match b.byte(deadline){Err(_)=>{got_error=true;break},Ok(None)=>break,Ok(Some(_))=>{}}}assert!(got_error);
    }
}
#[test]fn exact_optional_utf8_media_type_only(){
    for good in ["application/json","application/json; charset=utf-8","application/json;charset=utf-8"]{assert!(exact_media_type(good,"application/json"));}
    for bad in ["text/html","application/json;charset=latin1","application/json; charset=utf-8; x=y","application/json;","application/jsonx"]{assert!(!exact_media_type(bad,"application/json"));}
}

fn route(method:Method,path:&str,sse:bool,auth:Option<&[u8]>,body:Option<&[u8]>)->Result<()>{
    validate_route(method,path,sse,auth,body,super::super::OpenCodeAuthInput::GithubCopilot,"/repo","ses_1",false)
}
#[test]fn owned_exact_route_and_password_only(){
    let password=URL_SAFE_NO_PAD.encode([3u8;32]);let token=format!("1234567890.{}",URL_SAFE_NO_PAD.encode([2u8;32]));
    assert!(route(Method::Get,"/api/info",false,Some(password.as_bytes()),None).is_ok());
    assert!(route(Method::Get,SSE_PATH,true,Some(password.as_bytes()),None).is_ok());
    assert!(route(Method::Post,"/api/session/ses_1/prompt",false,Some(password.as_bytes()),Some(br#"{"id":"msg_1","text":"hello","delivery":"steer","resume":true}"#)).is_ok());
    assert!(route(Method::Post,"/api/session/ses_1/interrupt?resume=false",false,Some(password.as_bytes()),None).is_ok());
    assert!(route(Method::Post,"/api/session/ses_1/interrupt?resume=false",false,Some(password.as_bytes()),Some(b"{}")).is_err());
    assert!(route(Method::Get,"/api/info",false,Some(token.as_bytes()),None).is_err());
    assert!(route(Method::Get,"/api/info",false,None,None).is_err());
    for p in ["http://127.0.0.1/api/info","//api/info","/api/session/../info","/api/session/ses_1/inbox?x=1","/api/info%0a","/api/session/ses_1/message/other","/auth/connect/abcdefghijklmnopqrstuw"]{
        assert!(route(Method::Get,p,false,Some(password.as_bytes()),None).is_err());
    }
    assert!(route(Method::Post,"/api/info",false,Some(password.as_bytes()),Some(b"{}")).is_err());
    assert!(route(Method::Get,"/api/session/ses_foreign",false,Some(password.as_bytes()),None).is_err());
    assert!(route(Method::Post,"/api/session",false,Some(password.as_bytes()),Some(br#"{"id":"ses_1","location":{"directory":"/repo"},"model":{"id":"auto","providerID":"github-copilot"}}"#)).is_ok());
    assert!(route(Method::Post,"/api/session",false,Some(password.as_bytes()),Some(br#"{"id":"ses_1","location":{"directory":"/other"},"model":{"id":"auto","providerID":"github-copilot"}}"#)).is_err());
    assert!(route(Method::Post,"/api/session",false,Some(password.as_bytes()),Some(br#"{"id":"ses_1","location":{"directory":"/repo"},"model":{"id":"auto","providerID":"github-copilot"},"permissions":[]}"#)).is_err());
}
#[test]fn exact_public_github_oauth_routes_and_fixed_body_only(){
    let password=URL_SAFE_NO_PAD.encode([3u8;32]);let auth=Some(password.as_bytes());
    let q="?location%5Bdirectory%5D=%2F%72%65%70%6F";
    let github_route=format!("/api/integration/github-copilot/connect/oauth{q}");
    let body=br#"{"answer":{"deploymentType":"github.com"},"methodID":"device"}"#;
    assert!(route(Method::Post,&github_route,false,auth,Some(body)).is_ok());
    for bad in [br#"{"answer":{"deploymentType":"enterprise","enterpriseUrl":"evil"},"methodID":"device"}"#.as_slice(),br#"{"methodID":"command"}"#.as_slice()]{
        assert!(route(Method::Post,&github_route,false,auth,Some(bad)).is_err());
    }
    let attempt=format!("/api/integration/github-copilot/connect/oauth/con_exact{q}");
    assert!(route(Method::Get,&attempt,false,auth,None).is_ok());
    assert!(route(Method::Delete,&attempt,false,auth,None).is_ok());
    for invalid in [format!("/api/integration/other/connect/oauth{q}"),format!("/api/integration/github-copilot/connect/oauth/con_exact/complete{q}"),github_route.replace("%2F","%2f"),github_route.replace("%2F","%0D%0A&x=")]{
        assert!(route(Method::Post,&invalid,false,auth,Some(body)).is_err());
    }
    assert!(route(Method::Get,&format!("/api/model{q}"),false,auth,None).is_err());
    let codex=format!("/api/integration/openai/connect/oauth{q}");
    assert!(validate_route(Method::Post,&codex,false,auth,Some(br#"{"methodID":"chatgpt-headless"}"#),super::super::OpenCodeAuthInput::OpenAiCodex,"/repo","ses_1",false).is_ok());
    assert!(route(Method::Post,&codex,false,auth,Some(br#"{"methodID":"chatgpt-browser"}"#)).is_err());
    assert!(route(Method::Post,&codex,false,auth,Some(body)).is_err());
    assert!(route(Method::Post,&github_route,false,auth,Some(br#"{"methodID":"chatgpt-headless"}"#)).is_err());
    assert!(route(Method::Get,&format!("/api/integration/openai{q}"),false,auth,None).is_err());
    assert!(route(Method::Post,&github_route.replace("%72","%73"),false,auth,Some(body)).is_err());
    for truncated in [format!("{github_route}%"),format!("{github_route}%F")]{
        assert!(route(Method::Post,&truncated,false,auth,Some(body)).is_err());
    }
    let plugin=format!("/api/plugin{q}");assert!(route(Method::Get,&plugin,false,auth,None).is_err());
    assert!(validate_route(Method::Get,&plugin,false,auth,None,super::super::OpenCodeAuthInput::GithubCopilot,"/repo","ses_1",true).is_ok());
    let create=serde_json::to_vec(&serde_json::json!({"id":"ses_1","location":{"directory":"/repo"},"model":{"id":"auto","providerID":"github-copilot"},"permissions":super::super::bridge_permissions()})).unwrap();
    assert!(validate_route(Method::Post,"/api/session",false,auth,Some(&create),super::super::OpenCodeAuthInput::GithubCopilot,"/repo","ses_1",true).is_ok());
    assert!(route(Method::Post,"/api/session",false,auth,Some(&create)).is_err());
}

}
