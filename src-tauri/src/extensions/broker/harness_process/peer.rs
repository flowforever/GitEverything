//! Closed authenticated framing for a selected private Harness protocol peer.
//! No production socket, provider endpoint, token mint or transport launcher.
//! The native tests use only a host-created private loopback synthetic peer.
//! HMAC authenticates these fixture frames; it is not encryption, process
//! attestation or an approved production channel.
use super::*;
use ring::{digest,hmac};
use std::io::{Read,Write};

const PEER_VERSION:u32=1;
const MAX_WIRE_BODY:usize=MAX_FRAME+4;
const MAX_WIRE_FRAMES:u64=128;
const TRANSCRIPT_DOMAIN:&[u8]=b"GitEverything Harness Peer Transcript V1\0";
const PROOF_DOMAIN:&[u8]=b"GitEverything Harness Peer Proof V1\0";
const FRAME_DOMAIN:&[u8]=b"GitEverything Harness Peer Frame V1\0";
const CHALLENGE:u8=1;const CONFIRM:u8=2;
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Role{Host,Peer}
impl Role{
    fn outgoing(self)->u8{match self{Self::Host=>1,Self::Peer=>2}}
    fn incoming(self)->u8{match self{Self::Host=>2,Self::Peer=>1}}
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Profile{
    provider:ProviderFamily,adapter_version:String,profile_id:String,protocol:u32,
    capabilities:Vec<Capability>,
}
impl Profile{
    fn valid(&self,binding:&Binding)->bool{
        // Exact bounded protocol profile; fixture supports these three only.
        // No semver range, extra capability, or dynamic provider negotiation.
        self.provider==binding.provider&&opaque_label(&self.profile_id)&&self.protocol==PEER_VERSION&&
            !self.adapter_version.is_empty()&&self.adapter_version.len()<=64&&
            self.adapter_version.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'-'|b'+'))&&
            self.capabilities.as_slice()==FIXTURE_CAPABILITIES.as_slice()
    }
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Offer{profile:Profile,binding:Binding,host_nonce:[u8;32]}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Challenge{peer_nonce:[u8;32],proof:[u8;32]}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Confirmation{proof:[u8;32]}
/// A preselected exact synthetic endpoint/profile with independent key.
/// Production cannot construct this authority; no picker, provider account,
/// OS isolation, confidential transport, or automatic detection exists.
struct Pin{
    profile:Profile,binding:Binding,key:hmac::Key,
    #[cfg(not(any(test,feature="native-companion-fixture")))]
    _unavailable:std::convert::Infallible,
}
impl Pin{
    fn verify_offer(&self,offer:&Offer)->Result<()>{
        if !self.binding.valid()||!self.profile.valid(&self.binding)||offer.profile!=self.profile||
            offer.binding!=self.binding||offer.host_nonce==[0;32]{
            return Err(Error::Denied);
        }
        Ok(())
    }
}
fn transcript(offer:&Offer,peer_nonce:[u8;32])->Result<[u8;32]>{
    if peer_nonce==[0;32]||peer_nonce==offer.host_nonce{return Err(Error::Denied);}
    let mut raw=Vec::new();write_frame(&mut raw,offer)?;
    let mut ctx=digest::Context::new(&digest::SHA256);
    ctx.update(TRANSCRIPT_DOMAIN);ctx.update(&raw);ctx.update(&peer_nonce);
    Ok(ctx.finish().as_ref().try_into().expect("sha256 width"))
}
fn proof_message(transcript:[u8;32],purpose:u8)->Vec<u8>{
    let mut message=Vec::with_capacity(PROOF_DOMAIN.len()+33);
    message.extend_from_slice(PROOF_DOMAIN);message.extend_from_slice(&transcript);message.push(purpose);message
}
fn sign_proof(key:&hmac::Key,t:[u8;32],purpose:u8)->[u8;32]{
    hmac::sign(key,&proof_message(t,purpose)).as_ref().try_into().expect("HMAC width")
}
fn verify_proof(key:&hmac::Key,t:[u8;32],purpose:u8,presented:&[u8;32])->Result<()>{
    hmac::verify(key,&proof_message(t,purpose),presented).map_err(|_|Error::Denied)
}
fn authenticate_host<T:Read+Write>(mut io:T,pin:Pin,nonce:[u8;32])->Result<Wire<T>>{
    let offer=Offer{profile:pin.profile.clone(),binding:pin.binding.clone(),host_nonce:nonce};
    pin.verify_offer(&offer)?;write_frame(&mut io,&offer)?;
    let challenge=read_frame::<Challenge>(&mut io)?.ok_or(Error::Closed)?;
    let t=transcript(&offer,challenge.peer_nonce)?;
    verify_proof(&pin.key,t,CHALLENGE,&challenge.proof)?;
    write_frame(&mut io,&Confirmation{proof:sign_proof(&pin.key,t,CONFIRM)})?;
    Ok(Wire::new(io,pin.key,t,Role::Host))
}
fn authenticate_peer<T:Read+Write>(mut io:T,pin:Pin,nonce:[u8;32])->Result<Wire<T>>{
    let offer=read_frame::<Offer>(&mut io)?.ok_or(Error::Closed)?;
    pin.verify_offer(&offer)?;
    let t=transcript(&offer,nonce)?;
    write_frame(&mut io,&Challenge{peer_nonce:nonce,proof:sign_proof(&pin.key,t,CHALLENGE)})?;
    let confirmation=read_frame::<Confirmation>(&mut io)?.ok_or(Error::Closed)?;
    verify_proof(&pin.key,t,CONFIRM,&confirmation.proof)?;
    Ok(Wire::new(io,pin.key,t,Role::Peer))
}
fn frame_message(t:[u8;32],direction:u8,sequence:u64,body:&[u8])->Vec<u8>{
    let mut data=Vec::with_capacity(FRAME_DOMAIN.len()+45+body.len());
    data.extend_from_slice(FRAME_DOMAIN);data.extend_from_slice(&t);data.push(direction);
    data.extend_from_slice(&sequence.to_be_bytes());data.extend_from_slice(&(body.len() as u32).to_be_bytes());data.extend_from_slice(body);
    data
}
/// Wire layout: length:u32 BE of complete inner frame, sequence:u64 BE,
/// HMAC-SHA256:32, inner original bounded length-prefixed JSON frame.
/// Direction and transcript are authenticated, not caller-added fields.
/// Any framing/authentication/IO failure latches the transport closed.
struct Wire<T>{io:T,key:hmac::Key,t:[u8;32],role:Role,sent:u64,received:u64,closed:bool}
impl<T:Read+Write> Wire<T>{
    fn new(io:T,key:hmac::Key,t:[u8;32],role:Role)->Self{Self{io,key,t,role,sent:0,received:0,closed:false}}
    fn send<V:Serialize>(&mut self,value:&V)->Result<()>{
        if self.closed{return Err(Error::Closed);}
        let result=self.send_one(value);
        if result.is_err(){self.closed=true;}result
    }
    fn send_one<V:Serialize>(&mut self,value:&V)->Result<()>{
        let sequence=self.sent.checked_add(1).filter(|n|*n<=MAX_WIRE_FRAMES).ok_or(Error::TooLarge)?;
        let mut body=Vec::new();write_frame(&mut body,value)?;
        if body.len()>MAX_WIRE_BODY{return Err(Error::TooLarge);}
        let tag=hmac::sign(&self.key,&frame_message(self.t,self.role.outgoing(),sequence,&body));
        self.io.write_all(&(body.len() as u32).to_be_bytes()).and_then(|_|self.io.write_all(&sequence.to_be_bytes()))
            .and_then(|_|self.io.write_all(tag.as_ref())).and_then(|_|self.io.write_all(&body))
            .and_then(|_|self.io.flush()).map_err(io_error)?;
        self.sent=sequence;Ok(())
    }
    fn receive<V:DeserializeOwned>(&mut self)->Result<V>{
        if self.closed{return Err(Error::Closed);}
        let result=self.receive_one();
        if result.is_err(){self.closed=true;}result
    }
    fn receive_one<V:DeserializeOwned>(&mut self)->Result<V>{
        let sequence=self.received.checked_add(1).filter(|n|*n<=MAX_WIRE_FRAMES).ok_or(Error::TooLarge)?;
        let mut len=[0;4];self.io.read_exact(&mut len).map_err(io_error)?;
        let len=u32::from_be_bytes(len) as usize;
        if !(5..=MAX_WIRE_BODY).contains(&len){return Err(Error::TooLarge);}
        let mut seq=[0;8];self.io.read_exact(&mut seq).map_err(io_error)?;
        if u64::from_be_bytes(seq)!=sequence{return Err(Error::WrongSequence);}
        let mut tag=[0;32];self.io.read_exact(&mut tag).map_err(io_error)?;
        let mut body=vec![0;len];self.io.read_exact(&mut body).map_err(io_error)?;
        hmac::verify(&self.key,&frame_message(self.t,self.role.incoming(),sequence,&body),&tag).map_err(|_|Error::Denied)?;
        let mut cursor=std::io::Cursor::new(body.as_slice());
        let value=read_frame::<V>(&mut cursor)?.ok_or(Error::Malformed)?;
        if cursor.position()!=len as u64{return Err(Error::Malformed);}
        self.received=sequence;Ok(value)
    }
}
fn io_error(error:std::io::Error)->Error{
    match error.kind(){
        std::io::ErrorKind::TimedOut|std::io::ErrorKind::WouldBlock=>Error::Timeout,
        std::io::ErrorKind::UnexpectedEof|std::io::ErrorKind::BrokenPipe|std::io::ErrorKind::ConnectionReset=>Error::Closed,
        _=>Error::Io,
    }
}

#[cfg(test)]
pub(super) fn verified_external_companion_fixture(
    consent:super::super::harness_selection::native_approval::external_slot::ExternalConsent,mode:u8){
    tests::verified_external_companion_fixture(consent,mode);
}
#[cfg(test)]
mod tests{
    use super::*;
    use ring::rand::{SecureRandom,SystemRandom};
    use std::{net::{Ipv4Addr,SocketAddr,SocketAddrV4,TcpListener,TcpStream},time::{Duration,Instant},thread};
    const WALL:Duration=Duration::from_secs(10);
    fn nonce()->[u8;32]{let mut n=[0;32];SystemRandom::new().fill(&mut n).unwrap();n}
    fn key(bytes:[u8;32])->hmac::Key{hmac::Key::new(hmac::HMAC_SHA256,&bytes)}
    fn binding(provider:ProviderFamily)->Binding{
        let id=||uuid::Uuid::new_v4().to_string();
        Binding{provider,adapter_id:"fixture-adapter".into(),connection_id:id(),account_id:id(),repo_id:id(),worktree_id:id(),generation:id(),session_id:id()}
    }
    fn pin(binding:Binding,secret:[u8;32])->Pin{
        Pin{profile:Profile{provider:binding.provider,adapter_version:"fixture-1.0.0".into(),profile_id:"exact-fixture-profile".into(),
            protocol:PEER_VERSION,capabilities:FIXTURE_CAPABILITIES.to_vec()},binding,key:key(secret)}
    }
    /// Absolute deadline, checked before each read/write. A trickle cannot
    /// turn a per-read timeout into unlimited connection lifetime.
    struct Timed{stream:TcpStream,deadline:Instant}
    impl Timed{
        fn new(stream:TcpStream,deadline:Instant)->Self{
            // Winsock accept inherits the listener's properties; the
            // bounded accept loop must not leave an accepted endpoint in
            // nonblocking mode (Linux does not inherit this setting).
            // Deadlines still cap every blocking read/write below.
            stream.set_nonblocking(false).expect("synthetic endpoint blocking mode");
            Self{stream,deadline}
        }
        fn remaining(&self)->std::io::Result<Duration>{
            let remaining=self.deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero(){Err(std::io::ErrorKind::TimedOut.into())}else{Ok(remaining)}
        }
    }
    fn fixture_io<T>(operation:&str,result:std::io::Result<T>)->std::io::Result<T>{
        if let Err(ref error)=result{
            eprintln!("synthetic peer {operation}: kind={:?} os={:?}",error.kind(),error.raw_os_error());
        }
        result
    }
    impl Read for Timed{
        fn read(&mut self,buf:&mut[u8])->std::io::Result<usize>{
            fixture_io("set-read-timeout",self.stream.set_read_timeout(Some(self.remaining()?)))?;
            fixture_io("read",self.stream.read(buf))
        }
    }
    impl Write for Timed{
        fn write(&mut self,buf:&[u8])->std::io::Result<usize>{
            fixture_io("set-write-timeout",self.stream.set_write_timeout(Some(self.remaining()?)))?;
            fixture_io("write",self.stream.write(buf))
        }
        fn flush(&mut self)->std::io::Result<()>{self.remaining()?;fixture_io("flush",self.stream.flush())}
    }
    /// Exact explicit socket, bound by this fixture only. No DNS, arbitrary
    /// endpoint, scanning, external connection, or OS command.
    fn pair()->(Timed,Timed){
        let listener=TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST,0)).unwrap();
        let endpoint=listener.local_addr().unwrap();assert!(matches!(endpoint,SocketAddr::V4(v) if *v.ip()==Ipv4Addr::LOCALHOST));
        let host=TcpStream::connect_timeout(&endpoint,WALL).unwrap();
        listener.set_nonblocking(true).unwrap();
        let deadline=Instant::now()+WALL;
        let peer=loop{match listener.accept(){
            Ok((s,remote))=>{assert!(remote.ip().is_loopback());assert_eq!(host.local_addr().unwrap(),remote);
                assert_eq!(s.local_addr().unwrap(),endpoint);break s;},
            Err(e) if e.kind()==std::io::ErrorKind::WouldBlock&&Instant::now()<deadline=>thread::sleep(Duration::from_millis(1)),
            Err(e)=>panic!("synthetic loopback accept failed: {e:?}"),
        }};
        (Timed::new(host,deadline),Timed::new(peer,deadline))
    }
    fn synthetic_peer(mut wire:Wire<Timed>,bind:Binding)->Result<()>{
        if wire.receive::<Request>()?!= (Request::Attach{version:VERSION,binding:bind.clone()}){return Err(Error::Denied);}
        wire.send(&Response::Hello{version:VERSION,binding:bind.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()})?;
        let Request::Begin{binding,run_id,message}=wire.receive::<Request>()? else{return Err(Error::WrongPhase);};
        if binding!=bind||!opaque_label(&run_id)||message!="synthetic request"{return Err(Error::WrongScope);}
        wire.send(&Response::Started{binding:bind.clone(),run_id:run_id.clone(),sequence:1})?;
        wire.send(&Response::Delta{binding:bind.clone(),run_id:run_id.clone(),sequence:2,text:"synthetic delta".into()})?;
        let Request::Cancel{binding,run_id:requested,request_id}=wire.receive::<Request>()? else{return Err(Error::WrongPhase);};
        if binding!=bind||requested!=run_id||!opaque_label(&request_id){return Err(Error::WrongScope);}
        wire.send(&Response::CancelReceived{binding:bind.clone(),run_id:run_id.clone(),request_id})?;
        wire.send(&Response::Terminal{binding:bind.clone(),run_id,sequence:3,outcome:Outcome::Cancelled})?;
        let Request::ProbeUnsupported{binding,capability,request_id}=wire.receive::<Request>()? else{return Err(Error::WrongPhase);};
        if binding!=bind||!opaque_label(&request_id){return Err(Error::WrongScope);}
        wire.send(&Response::Unsupported{binding:bind.clone(),capability,request_id})?;
        if wire.receive::<Request>()?!= (Request::Shutdown{binding:bind.clone()}){return Err(Error::WrongPhase);}
        wire.send(&Response::Closed{binding:bind})?;
        Ok(())
    }
    pub(super) fn verified_external_companion_fixture(
        consent:super::super::super::harness_selection::native_approval::external_slot::ExternalConsent,mode:u8){
        use super::super::super::native_run::Provider;
        // One affine consent, one real OS socket pair. Keep consent/retained
        // file alive through the complete exchange. The test starts the
        // private synthetic companion itself; no external binary is launched.
        let i=consent.fixture_identity().unwrap();
        let provider=match i.provider{Provider::OpenCode=>ProviderFamily::OpenCode,
            Provider::Pi=>ProviderFamily::Pi,Provider::Python=>ProviderFamily::Python,_=>panic!("unsupported")};
        let bind=Binding{provider,adapter_id:i.contribution,connection_id:i.connection,account_id:i.account,
            repo_id:i.repository,worktree_id:i.worktree,generation:i.generation,session_id:i.session};
        let secret=nonce();let(host,peer)=pair();
        let mut host_pin=pin(bind.clone(),secret);host_pin.profile.profile_id=i.profile_id.clone();
        host_pin.profile.adapter_version=i.version.clone();
        let mut peer_pin=pin(bind.clone(),secret);peer_pin.profile.profile_id=i.profile_id;
        peer_pin.profile.adapter_version=i.version;
        match mode{
            0=>{
                let bp=bind.clone();let join=thread::spawn(move||synthetic_peer(authenticate_peer(peer,peer_pin,nonce())?,bp));
                let mut wire=authenticate_host(host,host_pin,nonce()).unwrap();
                let mut session=HostSession::new(bind).unwrap();
                wire.send(&session.attach()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
                wire.send(&session.begin("run-1","synthetic request").unwrap()).unwrap();
                session.accept(wire.receive().unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
                wire.send(&session.cancel("run-1").unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
                session.accept(wire.receive().unwrap()).unwrap();assert_eq!(session.phase,Phase::Terminal(Outcome::Cancelled));
                wire.send(&session.probe(Unsupported::Usage).unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
                wire.send(&session.shutdown().unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
                assert_eq!(session.phase,Phase::Closed);assert_eq!(join.join().unwrap(),Ok(()));
            },
            1|2|3=>{
                match mode{1=>peer_pin.profile.profile_id="other-valid-artifact-binding".into(),
                    2=>peer_pin.key=key(nonce()),_=>peer_pin.binding.generation="foreign-generation".into()}
                let join=thread::spawn(move||authenticate_peer(peer,peer_pin,nonce()).err());
                let host_error=authenticate_host(host,host_pin,nonce()).err();
                let peer_error=join.join().unwrap();
                if mode==2{assert_eq!(host_error,Some(Error::Denied));assert_eq!(peer_error,Some(Error::Closed));}
                else{assert_eq!(peer_error,Some(Error::Denied));assert_eq!(host_error,Some(Error::Closed));}
            },
            _=>panic!("invalid fixture mode"),
        }
        drop(consent);assert!(!external_harness_available());
    }
    #[test]
    fn private_peer_exact_profile_authentication_cancel_terminal_and_close(){
        for provider in [ProviderFamily::OpenCode,ProviderFamily::Pi,ProviderFamily::Python]{
            let bind=binding(provider);let secret=nonce();let(host,peer)=pair();
            let bp=bind.clone();let join=thread::spawn(move||synthetic_peer(authenticate_peer(peer,pin(bp.clone(),secret),nonce())?,bp));
            let mut wire=authenticate_host(host,pin(bind.clone(),secret),nonce()).unwrap();
            let mut session=HostSession::new(bind).unwrap();
            wire.send(&session.attach()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
            wire.send(&session.begin("run-1","synthetic request").unwrap()).unwrap();
            session.accept(wire.receive().unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
            wire.send(&session.cancel("run-1").unwrap()).unwrap();
            session.accept(wire.receive().unwrap()).unwrap();assert_eq!(session.phase,Phase::Working);assert!(session.cancel_ack);
            session.accept(wire.receive().unwrap()).unwrap();assert_eq!(session.phase,Phase::Terminal(Outcome::Cancelled));
            wire.send(&session.probe(Unsupported::Usage).unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
            wire.send(&session.shutdown().unwrap()).unwrap();session.accept(wire.receive().unwrap()).unwrap();
            assert_eq!(session.phase,Phase::Closed);assert_eq!(join.join().unwrap(),Ok(()));
            assert_eq!(wire.receive::<Response>(),Err(Error::Closed));
        }
        assert!(!external_harness_available());
    }
    #[test]
    fn private_peer_wrong_secret_version_profile_capabilities_and_scope_deny(){
        for mode in 0..5{
            let bind=binding(ProviderFamily::OpenCode);let secret=nonce();let(host,peer)=pair();
            let mut peer_pin=pin(bind.clone(),secret);
            match mode{
                0=>peer_pin.key=key(nonce()),1=>peer_pin.profile.adapter_version="fixture-2.0.0".into(),
                2=>peer_pin.profile.profile_id="other-profile".into(),3=>peer_pin.profile.capabilities.pop().map(|_|()).unwrap(),
                _=>peer_pin.binding.worktree_id="other-worktree".into(),
            }
            let join=thread::spawn(move||authenticate_peer(peer,peer_pin,nonce()).err());
            let host_error=authenticate_host(host,pin(bind,secret),nonce()).err();
            let peer_error=join.join().unwrap();
            // Do not let a broken transport make authentication negatives
            // pass vacuously. The rejecting side must be the precise policy
            // denial; the other observes that no handshake completed.
            if mode==0{
                assert_eq!(host_error,Some(Error::Denied));
                assert_eq!(peer_error,Some(Error::Closed));
            }else{
                assert_eq!(peer_error,Some(Error::Denied));
                assert_eq!(host_error,Some(Error::Closed));
            }
        }
    }
    #[test]
    fn private_peer_authenticated_foreign_session_and_timeout_never_terminal(){
        let bind=binding(ProviderFamily::Pi);let foreign=binding(ProviderFamily::Pi);let secret=nonce();let(host,peer)=pair();
        let bp=bind.clone();let (release,wait)=std::sync::mpsc::channel();let join=thread::spawn(move||{
            let mut wire=authenticate_peer(peer,pin(bp,secret),nonce()).unwrap();
            assert!(matches!(wire.receive::<Request>().unwrap(),Request::Attach{..}));
            wire.send(&Response::Hello{version:VERSION,binding:foreign.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()}).unwrap();
            // Peer then stalls (still connected) until host times out.
            wait.recv_timeout(WALL).unwrap();
        });
        let mut wire=authenticate_host(host,pin(bind.clone(),secret),nonce()).unwrap();
        let mut session=HostSession::new(bind).unwrap();wire.send(&session.attach()).unwrap();
        assert_eq!(session.accept(wire.receive().unwrap()),Err(Error::Denied));assert_eq!(session.phase,Phase::AwaitHello);
        let start=Instant::now();
        wire.io.deadline=start+Duration::from_millis(100);
        assert_eq!(wire.receive::<Response>(),Err(Error::Timeout));
        // The peer is held open until the release below: an immediate
        // WouldBlock is not a bounded blocking timeout proof.
        assert!(start.elapsed()>=Duration::from_millis(50));assert_eq!(wire.receive::<Response>(),Err(Error::Closed));
        assert_eq!(session.phase,Phase::AwaitHello);release.send(()).unwrap();join.join().unwrap();
    }
    #[test]
    fn private_peer_replay_direction_transcript_and_bounded_wire_refuse(){
        let bind=binding(ProviderFamily::Python);let secret=nonce();
        let p=pin(bind.clone(),secret);let first=Offer{profile:p.profile.clone(),binding:bind.clone(),host_nonce:nonce()};
        let t1=transcript(&first,nonce()).unwrap();let second=Offer{host_nonce:nonce(),..first.clone()};let t2=transcript(&second,nonce()).unwrap();
        let proof=sign_proof(&p.key,t1,CHALLENGE);assert_eq!(verify_proof(&p.key,t1,CHALLENGE,&proof),Ok(()));
        assert_eq!(verify_proof(&p.key,t1,CONFIRM,&proof),Err(Error::Denied));assert_eq!(verify_proof(&p.key,t2,CHALLENGE,&proof),Err(Error::Denied));
        assert_eq!(transcript(&first,first.host_nonce),Err(Error::Denied));
        let value=Request::Attach{version:VERSION,binding:bind};
        let mut writer=Wire::new(std::io::Cursor::new(Vec::new()),key(secret),t1,Role::Host);writer.send(&value).unwrap();
        let raw=writer.io.into_inner();
        for (role,transcript,expected) in [(Role::Host,t1,Error::Denied),(Role::Peer,t2,Error::Denied)]{
            let mut reader=Wire::new(std::io::Cursor::new(raw.clone()),key(secret),transcript,role);
            assert_eq!(reader.receive::<Request>(),Err(expected));assert_eq!(reader.receive::<Request>(),Err(Error::Closed));
        }
        let mut replay=raw.clone();replay.extend_from_slice(&raw);
        let mut reader=Wire::new(std::io::Cursor::new(replay),key(secret),t1,Role::Peer);
        assert_eq!(reader.receive::<Request>(),Ok(value));assert_eq!(reader.receive::<Request>(),Err(Error::WrongSequence));
        let mut reader=Wire::new(std::io::Cursor::new(((MAX_WIRE_BODY as u32)+1).to_be_bytes().to_vec()),key(secret),t1,Role::Peer);
        assert_eq!(reader.receive::<Request>(),Err(Error::TooLarge));assert_eq!(reader.received,0);
        let mut tamper=raw;*tamper.last_mut().unwrap()^=1;
        let mut reader=Wire::new(std::io::Cursor::new(tamper),key(secret),t1,Role::Peer);
        assert_eq!(reader.receive::<Request>(),Err(Error::Denied));
        // Authenticate complete inner frame, including its length, and
        // fail closed on output overflow or surplus fully signed body bytes.
        let mut writer=Wire::new(std::io::Cursor::new(Vec::new()),key(secret),t1,Role::Host);
        assert_eq!(writer.send(&"x".repeat(MAX_FRAME)),Err(Error::TooLarge));assert!(writer.io.get_ref().is_empty());
        assert_eq!(writer.send(&"small"),Err(Error::Closed));
        let mut writer=Wire::new(std::io::Cursor::new(Vec::new()),key(secret),t1,Role::Host);
        for _ in 0..MAX_WIRE_FRAMES{writer.send(&true).unwrap();}
        assert_eq!(writer.send(&true),Err(Error::TooLarge));
        let mut reader=Wire::new(std::io::Cursor::new(writer.io.into_inner()),key(secret),t1,Role::Peer);
        for _ in 0..MAX_WIRE_FRAMES{assert_eq!(reader.receive::<bool>(),Ok(true));}
        assert_eq!(reader.receive::<bool>(),Err(Error::TooLarge));
        let mut body=Vec::new();write_frame(&mut body,&true).unwrap();body.push(0);
        let tag=hmac::sign(&key(secret),&frame_message(t1,1,1,&body));
        let mut encoded=(body.len() as u32).to_be_bytes().to_vec();encoded.extend_from_slice(&1u64.to_be_bytes());
        encoded.extend_from_slice(tag.as_ref());encoded.extend_from_slice(&body);
        let mut reader=Wire::new(std::io::Cursor::new(encoded),key(secret),t1,Role::Peer);
        assert_eq!(reader.receive::<bool>(),Err(Error::Malformed));
    }
    #[test]
    fn private_peer_exact_hmac_interoperability_vector(){
        let raw=br#"{"fixture":true}"#;
        let mut body=(raw.len() as u32).to_be_bytes().to_vec();body.extend_from_slice(raw);
        let tag=hmac::sign(&key([0x11;32]),&frame_message([0x22;32],1,1,&body));
        let hex:String=tag.as_ref().iter().map(|b|format!("{b:02x}")).collect();
        assert_eq!(hex,"ef3ed9acea5f882e421ef7a3059f2e1e2c90359db70b99877c73781166937638");
    }
}

#[cfg(all(feature="native-companion-fixture",target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
pub(in crate::extensions::broker) mod fixture_bridge;
