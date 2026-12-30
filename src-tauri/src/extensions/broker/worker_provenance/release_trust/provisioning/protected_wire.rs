//! Bounded request/reply codec for a future protected local trust service.
//! The codec does not authenticate an OS endpoint or provision trust. A real
//! platform service must supply separately authenticated peer identities,
//! session entropy/key exchange, deadlines and protected durable CAS, plus
//! the four independent pinned public anchors. None is present here.
//! No socket/pipe/listener, service launch, key store, provider, renderer or
//! production authority. Only a test-only in-memory transport is constructible.
//! Transport HMAC correlates frames but never replaces the existing distinct
//! installer/owner/state Ed25519 receipt signatures verified by provisioning.

use super::*;
use ring::hmac;
#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))] mod linux_peer;

const MAGIC:&[u8;8]=b"GEPIPC1\0";
const DOMAIN:&[u8]=b"GitEverything protected native service frame v1\0";
const HEADER:usize=188;
const TAG:usize=32;
const MAX_BODY:usize=SIGNED_MAX+68;
const MAX_FRAME:usize=HEADER+MAX_BODY+TAG;
const MAX_EXCHANGES:usize=256;
const MAX_SESSION:Duration=Duration::from_secs(FRESH_SECONDS);

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Op{Installation=1,Owner=2,ReadState=3,CompareExchange=4}
impl Op{
    fn parse(n:u8)->TrustResult<Self>{
        match n{1=>Ok(Self::Installation),2=>Ok(Self::Owner),3=>Ok(Self::ReadState),4=>Ok(Self::CompareExchange),_=>Err(TrustError::Invalid)}
    }
    fn role(self)->u8{match self{Self::Installation=>1,Self::Owner=>2,Self::ReadState|Self::CompareExchange=>3}}
    fn scope_valid(self,scope:[u8;32])->bool{(scope==[0;32])==(self==Self::Installation)}
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Direction{Request=1,Reply=2}
impl Direction{
    fn parse(n:u8)->TrustResult<Self>{match n{1=>Ok(Self::Request),2=>Ok(Self::Reply),_=>Err(TrustError::Invalid)}}
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Binding{session:[u8;32],client:[u8;32],service:[u8;32]}
impl Binding{
    fn valid(self)->bool{
        let ids=[self.session,self.client,self.service];
        ids.iter().all(|v|*v!=[0;32])&&ids.iter().enumerate().all(|(i,v)|!ids[..i].contains(v))
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Correlation{sequence:u64,op:Op,challenge:[u8;32],scope:[u8;32]}
impl Correlation{
    fn valid(self)->bool{
        self.sequence>0&&self.sequence<=MAX_EXCHANGES as u64&&self.challenge!=[0;32]&&self.op.scope_valid(self.scope)
    }
}
fn status(error:TrustError)->u8{
    match error{TrustError::Unavailable=>1,TrustError::Signature=>2,TrustError::Invalid=>3,
        TrustError::InstalledMismatch=>4,TrustError::Rollback=>5,TrustError::Expired=>6,
        TrustError::Revoked=>7,TrustError::Stale=>8}
}
fn error_from_status(value:u8)->TrustResult<TrustError>{
    match value{1=>Ok(TrustError::Unavailable),2=>Ok(TrustError::Signature),3=>Ok(TrustError::Invalid),
        4=>Ok(TrustError::InstalledMismatch),5=>Ok(TrustError::Rollback),6=>Ok(TrustError::Expired),
        7=>Ok(TrustError::Revoked),8=>Ok(TrustError::Stale),_=>Err(TrustError::Invalid)}
}
fn status_valid(direction:Direction,status:u8,body:&[u8])->bool{
    match direction{
        Direction::Request=>status==0,
        Direction::Reply=>status==0||body.is_empty()&&error_from_status(status).is_ok(),
    }
}
fn mac_message(frame:&[u8])->Vec<u8>{
    let mut out=Vec::with_capacity(DOMAIN.len()+frame.len());out.extend(DOMAIN);out.extend(frame);out
}
fn encode(key:&hmac::Key,binding:Binding,direction:Direction,c:Correlation,status:u8,body:&[u8])->TrustResult<Vec<u8>>{
    if !binding.valid()||!c.valid()||body.len()>MAX_BODY||!status_valid(direction,status,body){return Err(TrustError::Invalid);}
    let mut out=Vec::with_capacity(HEADER+body.len()+TAG);
    out.extend(MAGIC);out.extend([1,direction as u8,c.op as u8,c.op.role(),status,0,0,0]);
    out.extend(c.sequence.to_be_bytes());
    out.extend(binding.session);out.extend(binding.client);out.extend(binding.service);
    out.extend(c.challenge);out.extend(c.scope);out.extend((body.len()as u32).to_be_bytes());
    if out.len()!=HEADER{return Err(TrustError::Invalid);}
    out.extend(body);
    let tag=hmac::sign(key,&mac_message(&out));out.extend(tag.as_ref());
    Ok(out)
}
struct Frame<'a>{direction:Direction,correlation:Correlation,status:u8,body:&'a [u8]}
fn decode_frame<'a>(key:&hmac::Key,binding:Binding,raw:&'a [u8])->TrustResult<Frame<'a>>{
    if !binding.valid()||raw.len()<HEADER+TAG||raw.len()>MAX_FRAME{return Err(TrustError::Invalid);}
    let(frame,tag)=raw.split_at(raw.len()-TAG);
    hmac::verify(key,&mac_message(frame),tag).map_err(|_|TrustError::Signature)?;
    if &frame[..8]!=MAGIC||frame[8]!=1||frame[13..16]!=[0;3]||
        frame[24..56]!=binding.session||frame[56..88]!=binding.client||frame[88..120]!=binding.service{return Err(TrustError::Invalid);}
    let direction=Direction::parse(frame[9])?;let op=Op::parse(frame[10])?;
    if frame[11]!=op.role(){return Err(TrustError::Invalid);}
    let c=Correlation{sequence:u64::from_be_bytes(frame[16..24].try_into().map_err(|_|TrustError::Invalid)?),
        op,challenge:frame[120..152].try_into().map_err(|_|TrustError::Invalid)?,
        scope:frame[152..184].try_into().map_err(|_|TrustError::Invalid)?};
    let len=u32::from_be_bytes(frame[184..188].try_into().map_err(|_|TrustError::Invalid)?)as usize;
    let body=&frame[HEADER..];let status=frame[12];
    if !c.valid()||len!=body.len()||len>MAX_BODY||!status_valid(direction,status,body){return Err(TrustError::Invalid);}
    Ok(Frame{direction,correlation:c,status,body})
}
fn signed_body(s:SignedBytes)->TrustResult<Vec<u8>>{
    if s.raw.is_empty()||s.raw.len()>SIGNED_MAX||s.signature.len()!=64{return Err(TrustError::Invalid);}
    let mut out=Vec::with_capacity(4+s.raw.len()+64);
    out.extend((s.raw.len()as u32).to_be_bytes());out.extend(s.raw);out.extend(s.signature);Ok(out)
}
fn read_signed(raw:&[u8])->TrustResult<SignedBytes>{
    if raw.len()<4+1+64||raw.len()>MAX_BODY{return Err(TrustError::Invalid);}
    let len=u32::from_be_bytes(raw[..4].try_into().map_err(|_|TrustError::Invalid)?)as usize;
    if len==0||len>SIGNED_MAX||raw.len()!=4+len+64{return Err(TrustError::Invalid);}
    Ok(SignedBytes{raw:raw[4..4+len].to_vec(),signature:raw[4+len..].to_vec()})
}
fn cas_body(counter:u64,prior:[u8;32],next:&Floor)->TrustResult<Vec<u8>>{
    if counter==0||prior==[0;32]||!next.valid(){return Err(TrustError::Invalid);}
    let json=serde_json::to_vec(next).map_err(|_|TrustError::Invalid)?;
    if json.is_empty()||json.len()>SIGNED_MAX{return Err(TrustError::Invalid);}
    let mut out=Vec::with_capacity(40+json.len());out.extend(counter.to_be_bytes());out.extend(prior);out.extend(json);Ok(out)
}
fn read_cas(raw:&[u8])->TrustResult<(u64,[u8;32],Floor)>{
    if raw.len()<41||raw.len()>40+SIGNED_MAX{return Err(TrustError::Invalid);}
    let counter=u64::from_be_bytes(raw[..8].try_into().map_err(|_|TrustError::Invalid)?);
    let prior:[u8;32]=raw[8..40].try_into().map_err(|_|TrustError::Invalid)?;
    let next:Floor=serde_json::from_slice(&raw[40..]).map_err(|_|TrustError::Invalid)?;
    // Exact canonical Floor encoding: no alternate JSON whitespace/order,
    // unknown/duplicate fields, duplicate role history or trailing bytes.
    if cas_body(counter,prior,&next)?.as_slice()!=raw{return Err(TrustError::Invalid);}
    Ok((counter,prior,next))
}
fn load_deadline(deadline:Instant)->TrustResult<()>{
    let now=Instant::now();
    if deadline<=now||deadline.duration_since(now)>MAX_SESSION{return Err(TrustError::Expired);}
    Ok(())
}
struct Replay{
    next:u64,seen:BTreeSet<[u8;32]>,deadline:Instant,retired:bool,
}
impl Replay{
    fn new(deadline:Instant)->TrustResult<Self>{
        load_deadline(deadline)?;
        Ok(Self{next:1,seen:BTreeSet::new(),deadline,retired:false})
    }
    fn alive(&self)->TrustResult<()>{
        if self.retired{return Err(TrustError::Stale);}
        if Instant::now()>=self.deadline{return Err(TrustError::Expired);}
        Ok(())
    }
    fn reserve(&mut self,c:Correlation)->TrustResult<()>{
        self.alive()?;
        if !c.valid()||c.sequence!=self.next||self.seen.len()>=MAX_EXCHANGES||!self.seen.insert(c.challenge){return Err(TrustError::Stale);}
        self.next=self.next.checked_add(1).ok_or(TrustError::Stale)?;Ok(())
    }
    fn retire(&mut self){self.retired=true;}
}

/// A future real OS transport may exist only behind a native authenticated
/// service/client channel issuer. Arbitrary socket/path/key/peer claims
/// cannot construct this uninhabited authority. A complete bounded frame
/// is exchanged once; unknown or partial I/O retires the session and may
/// never retry a possibly committed compare_exchange.
enum MissingNativeAuthenticatedServiceAuthority{}
trait ProtectedTransport:Send{
    // A future transport must enforce max_reply before allocating any body,
    // and the exact deadline during all I/O. This trait is private and no
    // real implementation exists yet; an arbitrary stream is not a permit.
    fn exchange(&mut self,request:&[u8],max_reply:usize,deadline:Instant)->TrustResult<Vec<u8>>;
}
struct ProtectedClient<T>{transport:T,key:hmac::Key,binding:Binding,replay:Replay}
impl<T:ProtectedTransport> ProtectedClient<T>{
    fn from_authenticated(authority:MissingNativeAuthenticatedServiceAuthority,_transport:T,
        _binding:Binding,_secret:[u8;32],_deadline:Instant)->TrustResult<Self>{
        match authority{}
    }
    #[cfg(test)]
    fn fixture(transport:T,key:[u8;32],binding:Binding,deadline:Instant)->TrustResult<Self>{
        if key==[0;32]||!binding.valid()||[binding.session,binding.client,binding.service].contains(&key){return Err(TrustError::Invalid);}
        Ok(Self{transport,key:hmac::Key::new(hmac::HMAC_SHA256,&key),binding,replay:Replay::new(deadline)?})
    }
    fn call_inner(&mut self,op:Op,scope:[u8;32],challenge:[u8;32],body:&[u8])->TrustResult<SignedBytes>{
        let c=Correlation{sequence:self.replay.next,op,scope,challenge};
        self.replay.reserve(c)?; // reserve before transport, never replay after ambiguity
        let request=encode(&self.key,self.binding,Direction::Request,c,0,body)?;
        let raw=self.transport.exchange(&request,MAX_FRAME,self.replay.deadline)?;
        self.replay.alive()?; // late reply, including possible CAS, cannot authorize
        let reply=decode_frame(&self.key,self.binding,&raw)?;
        if reply.direction!=Direction::Reply||reply.correlation!=c{return Err(TrustError::Stale);}
        if reply.status!=0{return Err(error_from_status(reply.status)?);}
        read_signed(reply.body)
    }
    fn call(&mut self,op:Op,scope:[u8;32],challenge:[u8;32],body:&[u8])->TrustResult<SignedBytes>{
        let result=self.call_inner(op,scope,challenge,body);
        if result.is_err(){self.replay.retire();}
        result
    }
}
impl<T:ProtectedTransport> NativeProtectedBackend for ProtectedClient<T>{
    fn installation(&mut self,challenge:[u8;32])->TrustResult<SignedBytes>{self.call(Op::Installation,[0;32],challenge,&[])}
    fn owner(&mut self,scope:[u8;32],challenge:[u8;32])->TrustResult<SignedBytes>{self.call(Op::Owner,scope,challenge,&[])}
    fn read_state(&mut self,scope:[u8;32],challenge:[u8;32])->TrustResult<SignedBytes>{self.call(Op::ReadState,scope,challenge,&[])}
    fn compare_exchange(&mut self,scope:[u8;32],counter:u64,prior_digest:[u8;32],next:&Floor,challenge:[u8;32])->TrustResult<SignedBytes>{
        let body=match cas_body(counter,prior_digest,next){Ok(x)=>x,Err(e)=>{self.replay.retire();return Err(e);}};
        self.call(Op::CompareExchange,scope,challenge,&body)
    }
}

// Shared service-side bounded dispatch. Production construction requires
// a real native authenticated service authority; fixture construction exists
// only in tests. The backend issues independently signed committed receipts.
struct ProtectedServer<B>{backend:B,key:hmac::Key,binding:Binding,replay:Replay}
impl<B:NativeProtectedBackend> ProtectedServer<B>{
    fn from_authenticated(authority:MissingNativeAuthenticatedServiceAuthority,_backend:B,
        _key:[u8;32],_binding:Binding,_deadline:Instant)->TrustResult<Self>{
        match authority{}
    }
    #[cfg(test)]
    fn new(backend:B,key:[u8;32],binding:Binding,deadline:Instant)->TrustResult<Self>{
        if key==[0;32]||!binding.valid()||[binding.session,binding.client,binding.service].contains(&key){return Err(TrustError::Invalid);}
        Ok(Self{backend,key:hmac::Key::new(hmac::HMAC_SHA256,&key),binding,replay:Replay::new(deadline)?})
    }
    fn handle_inner(&mut self,raw:&[u8])->TrustResult<Vec<u8>>{
        self.replay.alive()?;
        let frame=decode_frame(&self.key,self.binding,raw)?;
        if frame.direction!=Direction::Request{return Err(TrustError::Invalid);}
        let c=frame.correlation;
        self.replay.reserve(c)?;
        let answer=match c.op{
            Op::Installation if frame.body.is_empty()=>self.backend.installation(c.challenge),
            Op::Owner if frame.body.is_empty()=>self.backend.owner(c.scope,c.challenge),
            Op::ReadState if frame.body.is_empty()=>self.backend.read_state(c.scope,c.challenge),
            Op::CompareExchange=>{let(counter,prior,next)=read_cas(frame.body)?;self.backend.compare_exchange(c.scope,counter,prior,&next,c.challenge)},
            _=>return Err(TrustError::Invalid),
        };
        self.replay.alive()?;
        match answer{
            Ok(s)=>encode(&self.key,self.binding,Direction::Reply,c,0,&signed_body(s)?),
            Err(e)=>{self.replay.retire();encode(&self.key,self.binding,Direction::Reply,c,status(e),&[])},
        }
    }
    fn handle(&mut self,raw:&[u8])->TrustResult<Vec<u8>>{
        let out=self.handle_inner(raw);
        if out.is_err(){self.replay.retire();}
        out
    }
}
#[cfg(test)]
type FixtureServer<B> = ProtectedServer<B>;
#[cfg(test)]
struct InMemory<B>{server:FixtureServer<B>}
#[cfg(test)]
impl<B:NativeProtectedBackend> ProtectedTransport for InMemory<B>{
    fn exchange(&mut self,request:&[u8],max_reply:usize,deadline:Instant)->TrustResult<Vec<u8>>{
        if max_reply!=MAX_FRAME||deadline!=self.server.replay.deadline||request.len()>MAX_FRAME{return Err(TrustError::Invalid);}
        let reply=self.server.handle(request)?;
        if reply.len()>max_reply{return Err(TrustError::Invalid);}
        Ok(reply)
    }
}
/// Test-only adapter: exact existing synthetic signing/CAS backend, carried
/// over the actual bounded codec and a freshly generated synthetic session.
/// Neither this constructor nor its deterministic principal is shipped.
#[cfg(test)]
pub(super) fn fixture_backend<B:NativeProtectedBackend+'static>(backend:B)->TrustResult<Box<dyn NativeProtectedBackend>>{
    let binding=Binding{session:challenge()?,client:[9;32],service:[0x5a;32]};
    let secret=challenge()?;
    let deadline=Instant::now().checked_add(MAX_SESSION).ok_or(TrustError::Expired)?;
    let server=FixtureServer::new(backend,secret,binding,deadline)?;
    Ok(Box::new(ProtectedClient::fixture(InMemory{server},secret,binding,deadline)?))
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::sync::{Arc,Mutex};
    const KEY:[u8;32]=[0x51;32];
    fn bind()->Binding{Binding{session:[0x52;32],client:[0x53;32],service:[0x54;32]}}
    fn key()->hmac::Key{hmac::Key::new(hmac::HMAC_SHA256,&KEY)}
    fn deadline()->Instant{Instant::now()+Duration::from_secs(30)}
    fn c(sequence:u64,op:Op,nonce:u8)->Correlation{
        Correlation{sequence,op,challenge:[nonce;32],scope:if op==Op::Installation{[0;32]}else{[0x55;32]}}
    }
    fn floor()->Floor{Floor{sequence:0,policy_sha256:None,highest_time:101,clock_retired:false,history_retired:false,revoked:BTreeSet::new(),roles:BTreeSet::new()}}
    #[derive(Clone)]
    struct CodecBackend(Arc<Mutex<Vec<Op>>>);
    impl CodecBackend{
        fn new()->Self{Self(Arc::new(Mutex::new(Vec::new())))}
        fn count(&self)->usize{self.0.lock().unwrap().len()}
        fn reply(&mut self,op:Op)->TrustResult<SignedBytes>{
            self.0.lock().unwrap().push(op);
            // Opaque transport fixture only, deliberately NOT a valid
            // signature. Separate parent test uses actual signed receipts.
            Ok(SignedBytes{raw:vec![op as u8],signature:vec![0x5b;64]})
        }
    }
    impl NativeProtectedBackend for CodecBackend{
        fn installation(&mut self,_:[u8;32])->TrustResult<SignedBytes>{self.reply(Op::Installation)}
        fn owner(&mut self,_:[u8;32],_:[u8;32])->TrustResult<SignedBytes>{self.reply(Op::Owner)}
        fn read_state(&mut self,_:[u8;32],_:[u8;32])->TrustResult<SignedBytes>{self.reply(Op::ReadState)}
        fn compare_exchange(&mut self,_:[u8;32],_:u64,_:[u8;32],_:&Floor,_:[u8;32])->TrustResult<SignedBytes>{self.reply(Op::CompareExchange)}
    }
    fn server(b:CodecBackend,until:Instant)->FixtureServer<CodecBackend>{FixtureServer::new(b,KEY,bind(),until).unwrap()}
    fn request(c:Correlation,body:&[u8])->Vec<u8>{encode(&key(),bind(),Direction::Request,c,0,body).unwrap()}
    fn retag(mut frame:Vec<u8>)->Vec<u8>{
        frame.truncate(frame.len()-TAG);let tag=hmac::sign(&key(),&mac_message(&frame));frame.extend(tag.as_ref());frame
    }
    #[test]
    fn protected_wire_round_trip_all_four_exact_roles_and_signed_envelopes(){
        let b=CodecBackend::new();let until=deadline();
        let mut client=ProtectedClient::fixture(InMemory{server:server(b.clone(),until)},KEY,bind(),until).unwrap();
        assert_eq!(client.installation([1;32]).unwrap().raw,[1]);
        assert_eq!(client.owner([0x55;32],[2;32]).unwrap().raw,[2]);
        assert_eq!(client.read_state([0x55;32],[3;32]).unwrap().raw,[3]);
        assert_eq!(client.compare_exchange([0x55;32],1,[9;32],&floor(),[4;32]).unwrap().raw,[4]);
        assert_eq!(*b.0.lock().unwrap(),vec![Op::Installation,Op::Owner,Op::ReadState,Op::CompareExchange]);
        // A transport-authenticated opaque but unsigned receipt is not an
        // installer/owner/state signature and must never be trusted as one.
        let bad=client.installation([5;32]).unwrap();
        assert!(matches!(super::super::verify::<InstallationRecord>([1;32],INSTALL_DOMAIN,bad),Err(TrustError::Signature)));
    }
    #[test]
    fn protected_wire_rejects_bad_tag_role_direction_identity_length_or_reserved(){
        let original=request(c(1,Op::Installation,1),&[]);
        for index in [0,8,9,10,11,12,13,16,24,56,88,120,152,184,HEADER]{
            let mut bad=original.clone();bad[index]^=1;
            assert!(decode_frame(&key(),bind(),&bad).is_err());
        }
        for (index,value) in [(8,2),(9,3),(10,9),(11,2),(12,1),(13,1),(184,1)]{
            let mut bad=original.clone();bad[index]=value;
            assert!(decode_frame(&key(),bind(),&retag(bad)).is_err());
        }
        for foreign in [Binding{session:[0x60;32],..bind()},Binding{client:[0x60;32],..bind()},Binding{service:[0x60;32],..bind()}]{
            assert!(decode_frame(&key(),foreign,&original).is_err());
        }
        let mut trailing=original.clone();trailing.push(0);
        assert!(decode_frame(&key(),bind(),&trailing).is_err());
        assert!(decode_frame(&key(),bind(),&original[..HEADER]).is_err());
        assert!(decode_frame(&key(),bind(),&vec![0;MAX_FRAME+1]).is_err());
        assert!(encode(&key(),bind(),Direction::Request,c(1,Op::ReadState,1),0,&vec![0;MAX_BODY+1]).is_err());
        let b=CodecBackend::new();let mut peer=server(b.clone(),deadline());
        let mut bad=original.clone();bad[11]=2;
        assert!(peer.handle(&retag(bad)).is_err());assert!(peer.handle(&original).is_err());assert_eq!(b.count(),0);
    }
    #[test]
    fn protected_wire_server_rejects_exact_replay_nonce_reuse_and_sequence_gap(){
        for repeat in [c(1,Op::ReadState,1),c(2,Op::ReadState,1),c(3,Op::ReadState,2)]{
            let b=CodecBackend::new();let mut peer=server(b.clone(),deadline());
            assert!(peer.handle(&request(c(1,Op::ReadState,1),&[])).is_ok());
            assert!(peer.handle(&request(repeat,&[])).is_err());
            assert!(peer.handle(&request(c(2,Op::ReadState,2),&[])).is_err());
            assert_eq!(b.count(),1);
        }
    }
    struct ForgedReply{variant:u8,calls:usize}
    impl ProtectedTransport for ForgedReply{
        fn exchange(&mut self,raw:&[u8],max_reply:usize,_:Instant)->TrustResult<Vec<u8>>{
            assert_eq!(max_reply,MAX_FRAME);self.calls+=1;
            let frame=decode_frame(&key(),bind(),raw)?;let mut corr=frame.correlation;
            let mut binding=bind();let mut direction=Direction::Reply;
            match self.variant{
                0=>corr.challenge=[0x60;32],
                1=>corr.scope=[0x60;32],
                2=>corr.op=Op::Owner,
                3=>corr.sequence+=1,
                4=>binding.session=[0x60;32],
                5=>direction=Direction::Request,
                _=>unreachable!(),
            }
            let body=signed_body(SignedBytes{raw:vec![1],signature:vec![2;64]})?;
            encode(&key(),binding,direction,corr,0,&body)
        }
    }
    #[test]
    fn protected_wire_client_rejects_authenticated_wrong_reply_correlation_sticky(){
        for variant in 0..6{
            let mut client=ProtectedClient::fixture(ForgedReply{variant,calls:0},KEY,bind(),deadline()).unwrap();
            assert!(client.read_state([0x55;32],[1;32]).is_err());
            assert!(client.read_state([0x55;32],[2;32]).is_err());
            assert_eq!(client.transport.calls,1);
        }
    }
    struct LostReply{server:FixtureServer<CodecBackend>,calls:usize}
    impl ProtectedTransport for LostReply{
        fn exchange(&mut self,raw:&[u8],max_reply:usize,deadline:Instant)->TrustResult<Vec<u8>>{
            assert_eq!(max_reply,MAX_FRAME);assert_eq!(deadline,self.server.replay.deadline);
            self.calls+=1;let _=self.server.handle(raw)?;Err(TrustError::Unavailable)
        }
    }
    #[test]
    fn protected_wire_ambiguous_compare_exchange_never_replayed(){
        let b=CodecBackend::new();let until=deadline();
        let mut client=ProtectedClient::fixture(LostReply{server:server(b.clone(),until),calls:0},KEY,bind(),until).unwrap();
        assert!(matches!(client.compare_exchange([0x55;32],1,[9;32],&floor(),[1;32]),Err(TrustError::Unavailable)));
        assert!(matches!(client.compare_exchange([0x55;32],1,[9;32],&floor(),[2;32]),Err(TrustError::Stale)));
        assert_eq!(client.transport.calls,1);assert_eq!(b.count(),1);
    }
    #[test]
    fn protected_wire_strict_cas_payload_scope_and_signed_reply_bounds(){
        let raw=cas_body(1,[9;32],&floor()).unwrap();
        let(counter,prior,next)=read_cas(&raw).unwrap();assert_eq!(counter,1);assert_eq!(prior,[9;32]);assert_eq!(next,floor());
        assert!(cas_body(0,[9;32],&floor()).is_err());assert!(cas_body(1,[0;32],&floor()).is_err());
        let mut space=raw.clone();space.insert(40,b' ');assert!(read_cas(&space).is_err());
        let mut duplicate=raw.clone();duplicate.splice(41..41,b"\"sequence\":0,".iter().copied());assert!(read_cas(&duplicate).is_err());
        assert!(read_cas(&vec![0;40+SIGNED_MAX+1]).is_err());
        assert!(read_signed(&[0;68]).is_err());
        assert!(signed_body(SignedBytes{raw:vec![1],signature:vec![2;63]}).is_err());
        assert!(signed_body(SignedBytes{raw:vec![1;SIGNED_MAX+1],signature:vec![2;64]}).is_err());
        let mut invalid=c(1,Op::Installation,1);invalid.scope=[1;32];
        assert!(encode(&key(),bind(),Direction::Request,invalid,0,&[]).is_err());
        assert!(encode(&key(),bind(),Direction::Reply,c(1,Op::Owner,1),9,&[]).is_err());
        assert!(encode(&key(),bind(),Direction::Reply,c(1,Op::Owner,1),1,&[1]).is_err());
        let b=CodecBackend::new();let mut peer=server(b.clone(),deadline());
        assert!(peer.handle(&request(c(1,Op::CompareExchange,1),&space)).is_err());assert_eq!(b.count(),0);
    }
    struct LateReply{server:FixtureServer<CodecBackend>,calls:usize}
    impl ProtectedTransport for LateReply{
        fn exchange(&mut self,raw:&[u8],max_reply:usize,deadline:Instant)->TrustResult<Vec<u8>>{
            assert_eq!(max_reply,MAX_FRAME);self.calls+=1;
            let reply=self.server.handle(raw)?;
            std::thread::sleep(deadline.saturating_duration_since(Instant::now())+Duration::from_millis(1));
            Ok(reply)
        }
    }
    #[test]
    fn protected_wire_late_authenticated_reply_never_delivers_receipt(){
        let b=CodecBackend::new();let until=Instant::now()+Duration::from_millis(200);
        let mut client=ProtectedClient::fixture(LateReply{server:server(b.clone(),until),calls:0},KEY,bind(),until).unwrap();
        assert!(matches!(client.read_state([0x55;32],[1;32]),Err(TrustError::Expired)));
        assert!(matches!(client.read_state([0x55;32],[2;32]),Err(TrustError::Stale)));
        assert_eq!(client.transport.calls,1);assert_eq!(b.count(),1);
    }
    #[test]
    fn protected_wire_deadline_exchange_cap_and_zero_nonce_fail_closed(){
        assert!(Replay::new(Instant::now()).is_err());
        assert!(Replay::new(Instant::now()+MAX_SESSION+Duration::from_secs(1)).is_err());
        let b=CodecBackend::new();let until=deadline();
        let mut client=ProtectedClient::fixture(InMemory{server:server(b.clone(),until)},KEY,bind(),until).unwrap();
        client.replay.deadline=Instant::now();
        assert!(matches!(client.read_state([0x55;32],[1;32]),Err(TrustError::Expired)));
        assert_eq!(b.count(),0);
        let mut replay=Replay::new(deadline()).unwrap();
        for seq in 1..=MAX_EXCHANGES as u64{
            let mut nonce=[0;32];nonce[..8].copy_from_slice(&seq.to_be_bytes());
            assert!(replay.reserve(Correlation{challenge:nonce,..c(seq,Op::ReadState,1)}).is_ok());
        }
        assert!(replay.reserve(c(MAX_EXCHANGES as u64+1,Op::ReadState,1)).is_err());
        let mut replay=Replay::new(deadline()).unwrap();assert!(replay.reserve(c(1,Op::ReadState,0)).is_err());
    }
}
