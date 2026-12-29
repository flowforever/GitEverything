//! Authenticated raw provider packet transport, independent of the provider
//! receiver codec. Existing HMAC transcript binds the exact native profile,
//! selected account/context/session and direction. HMAC alone is NOT OS
//! process/installation authority. Only a verified OS peer may mint the
//! private NativePeerInput; that production issuer is deliberately absent.
use super::{authenticate_host,Wire,Pin,Error,Result};
use serde::{Serialize,Deserialize};
use std::io::{Read,Write};
use uuid::Uuid;
use crate::extensions::broker::harness_selection::native_approval::external_slot::adapter_transaction::{ApprovedProviderRequest,OutboundParts,OutboundKind};
const MAX_CHUNK:usize=1024;
const MAX_REPLY:usize=64*1024;
#[derive(Clone,Copy,PartialEq,Eq,Deserialize,Serialize)]
#[serde(rename_all="snake_case")]
pub(in crate::extensions::broker) enum ReplyKind{Prompt,Abort,Session,Assistant,Active,Inbox}
#[derive(Deserialize,Serialize)]
#[serde(tag="kind",rename_all="snake_case",deny_unknown_fields)]
enum Payload{
    Stream{bytes:Vec<u8>},
    Reply{request:Uuid,reply_kind:ReplyKind,status:u16,total:u32,offset:u32,bytes:Vec<u8>},
    End{},
}
#[derive(Serialize)]
#[serde(deny_unknown_fields)]
struct HostPacket<'a>{
    consent_sha:[u8;32],transport:Uuid,run:Uuid,request:Uuid,
    operation:&'a str,method:Option<&'a str>,path:Option<&'a str>,
    total:u32,offset:u32,bytes:&'a [u8],
}
#[derive(Deserialize,Serialize)]
#[serde(deny_unknown_fields)]
struct Packet{consent_sha:[u8;32],transport:Uuid,run:Uuid,payload:Payload}
/// Never accepts a TcpStream or serialized "isTrusted" flag from app UI.
/// Production OS-specific resolver must prove exact selected process image,
/// account, live start identity, root/endpoint, and private channel handoff;
/// the HMAC Pin is obtained through that native-only handoff.
struct NativePeerInput<T>{
    io:T,pin:Pin,consent:[u8;32],transport:Uuid,
    #[cfg(not(test))]
    _missing_native_os_issuer:std::convert::Infallible,
}
pub(in crate::extensions::broker) enum Received{Stream(Vec<u8>),Reply{request:Uuid,kind:ReplyKind,status:u16,bytes:Vec<u8>},End}
struct PendingReply{request:Uuid,kind:ReplyKind,status:u16,total:usize,bytes:Vec<u8>}
struct ExpectedReply{request:Uuid,kind:ReplyKind}
/// Affine, transport-instance-bound proof issued only after the native OS
/// input was admitted and the exact private HMAC transcript authenticated.
/// No public constructor, Clone, serde, secret export, or generic socket.
pub(in crate::extensions::broker) struct AdapterTransportProof{consent:[u8;32],transport:Uuid,instance:Uuid,transcript:[u8;32]}
impl AdapterTransportProof{
    pub(in crate::extensions::broker) fn matches_binding(&self,consent:[u8;32],transport:Uuid)->bool{
        self.consent==consent&&self.transport==transport&&!self.instance.is_nil()&&self.transcript!=[0;32]
    }
}
/// Affine deadline receipt from an actual concrete OS-owned stream, bound
/// to the receiver instance, authenticated transcript, consent, native owner
/// window and transport. No generic Read+Write or caller timeout can mint it.
pub(in crate::extensions::broker) struct NativePeerDeadline{
    consent:[u8;32],transport:Uuid,instance:Uuid,transcript:[u8;32],owner_window:Uuid,expires:std::time::Instant,
}
#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
pub(in crate::extensions::broker) type NativeDeadlineIo=crate::extensions::broker::linux_companion_identity::NativePacketIo;
#[cfg(target_os="macos")]
pub(in crate::extensions::broker) type NativeDeadlineIo=crate::extensions::broker::macos_companion_identity::NativePeerIo;
#[cfg(windows)]
pub(in crate::extensions::broker) type NativeDeadlineIo=crate::extensions::broker::windows_companion_identity::NativeWindowsPeerIo;
fn exact_native_deadline(native:std::time::Instant,requested:std::time::Instant,now:std::time::Instant)->bool{
    native==requested&&requested>now
}
/// Holds a single exact native connection and run. Read errors, bad tag,
/// foreign context, duplicate/out-of-order frames or truncated reply latch
/// closed. No automatic retry, reconnect, queue mutation, or grant.
pub(in crate::extensions::broker) struct AdapterPacketReceiver<T>{
    wire:Wire<T>,consent:[u8;32],transport:Uuid,instance:Uuid,issued:bool,deadline_issued:bool,bootstrapping:bool,bootstrap_done:bool,run:Option<Uuid>,
    expected:Vec<ExpectedReply>,pending:Option<PendingReply>,closed:bool,
}
#[cfg(any(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")),target_os="macos",windows))]
impl AdapterPacketReceiver<NativeDeadlineIo>{
    /// Only the authenticated receiver owning the native concrete channel may
    /// issue its one deadline receipt. NativePeerInput's actual OS issuer
    /// remains uninhabited; no raw socket can invoke this in production.
    pub(in crate::extensions::broker) fn issue_native_deadline(&mut self,owner_window:Uuid,expires:std::time::Instant)->Result<NativePeerDeadline>{
        if self.closed||self.wire.closed||self.deadline_issued||self.issued||self.run.is_some()||
            owner_window.is_nil()||!exact_native_deadline(self.wire.io.absolute_deadline(),expires,std::time::Instant::now()){return Err(Error::Denied)}
        self.wire.io.verify_current().map_err(|_|Error::Denied)?;
        if expires<=std::time::Instant::now(){return Err(Error::Timeout)}
        self.deadline_issued=true;
        Ok(NativePeerDeadline{consent:self.consent,transport:self.transport,instance:self.instance,transcript:self.wire.t,owner_window,expires})
    }
}
impl<T:Read+Write> AdapterPacketReceiver<T>{
    fn authenticate(input:NativePeerInput<T>,nonce:[u8;32])->Result<Self>{
        if input.consent==[0;32]||input.transport.is_nil()||nonce==[0;32]{return Err(Error::Denied)}
        // Native adapter profile identifier must be the digest of the exact
        // retained consent + scope + transport/session/source binding.
        let label=input.consent.iter().map(|b|format!("{b:02x}")).collect::<String>();
        if input.pin.profile.profile_id!=label{return Err(Error::Denied)}
        let wire=authenticate_host(input.io,input.pin,nonce)?;
        Ok(Self{wire,consent:input.consent,transport:input.transport,instance:Uuid::new_v4(),issued:false,deadline_issued:false,bootstrapping:false,bootstrap_done:false,run:None,expected:Vec::new(),pending:None,closed:false})
    }
    pub(in crate::extensions::broker) fn matches_native_deadline(&self,receipt:&NativePeerDeadline,owner_window:Uuid,expires:std::time::Instant)->bool{
        self.deadline_issued&&!self.closed&&!self.wire.closed&&receipt.instance==self.instance&&
            receipt.consent==self.consent&&receipt.transport==self.transport&&receipt.transcript==self.wire.t&&
            receipt.owner_window==owner_window&&receipt.expires==expires&&expires>std::time::Instant::now()
    }
    pub(in crate::extensions::broker) fn issue_receipt(&mut self)->Result<AdapterTransportProof>{
        if self.closed||self.issued||self.run.is_some(){return Err(Error::Denied)}
        self.issued=true;
        Ok(AdapterTransportProof{consent:self.consent,transport:self.transport,instance:self.instance,transcript:self.wire.t})
    }
    pub(in crate::extensions::broker) fn matches_proof(&self,proof:&AdapterTransportProof)->bool{
        !self.closed&&self.issued&&self.consent==proof.consent&&self.transport==proof.transport&&self.instance==proof.instance&&self.wire.t==proof.transcript
    }
    pub(in crate::extensions::broker) fn bind_bootstrap(&mut self,run:Uuid)->Result<()>{
        if self.closed||!self.issued||self.run.is_some()||self.bootstrap_done||run.is_nil(){return Err(Error::Denied)}
        self.run=Some(run);self.bootstrapping=true;Ok(())
    }
    pub(in crate::extensions::broker) fn finish_bootstrap(&mut self,run:Uuid)->Result<()>{
        if self.closed||!self.bootstrapping||self.bootstrap_done||self.run!=Some(run)||self.pending.is_some()||!self.expected.is_empty(){return Err(Error::WrongPhase)}
        self.run=None;self.bootstrapping=false;self.bootstrap_done=true;Ok(())
    }
    pub(in crate::extensions::broker) fn bind_run(&mut self,run:Uuid)->Result<()>{
        if self.closed||!self.issued||self.run.is_some()||self.bootstrapping||run.is_nil(){return Err(Error::Denied)}
        #[cfg(not(test))]
        if !self.bootstrap_done{return Err(Error::Denied)}
        self.run=Some(run);Ok(())
    }
    /// The native adapter command sender registers the fixed reply order it
    /// actually sent. A response cannot select a request kind or path.
    pub(in crate::extensions::broker) fn expect_reply(&mut self,request:Uuid,kinds:&[ReplyKind])->Result<()>{
        if self.closed||self.run.is_none()||request.is_nil()||kinds.is_empty()||kinds.len()>4||
            self.expected.len().checked_add(kinds.len()).is_none_or(|n|n>8)||
            self.expected.iter().any(|v|v.request==request){return Err(Error::Denied)}
        let known=matches!(kinds,[ReplyKind::Prompt]|[ReplyKind::Abort]|[ReplyKind::Session]|[ReplyKind::Assistant]|[ReplyKind::Active]|[ReplyKind::Inbox]);
        if !known{return Err(Error::Unsupported)}
        self.expected.extend(kinds.iter().map(|kind|ExpectedReply{request,kind:*kind}));Ok(())
    }
    /// Only the native transaction can mint ApprovedProviderRequest. The
    /// packet layer never accepts caller URLs or arbitrary provider commands.
    /// Register one expected HTTP reply before sending a bounded request.
    pub(in crate::extensions::broker) fn send_approved(&mut self,approved:ApprovedProviderRequest)->Result<()>{
        if self.closed{return Err(Error::Closed)}
        let result=self.send_approved_inner(approved);
        if result.is_err(){self.closed=true;self.pending=None;self.expected.clear();}
        result
    }
    fn send_approved_inner(&mut self,approved:ApprovedProviderRequest)->Result<()>{
        let OutboundParts{consent,transport,run,request,kind,method,path,body}=approved.into_parts();
        if !self.matches_binding(consent,transport,run)||request.is_nil()||body.len()>MAX_REPLY{return Err(Error::WrongScope)}
        let (operation,reply)=match kind{
            OutboundKind::PiPrompt=>("pi_prompt",None),OutboundKind::PiAbort=>("pi_abort",None),OutboundKind::PiState=>("pi_state",None),
            OutboundKind::OpenCodeSubscribe=>("opencode_subscribe",None),
            OutboundKind::OpenCodePrompt=>("opencode_prompt",Some(ReplyKind::Prompt)),
            OutboundKind::OpenCodeAbort=>("opencode_interrupt",Some(ReplyKind::Abort)),
            OutboundKind::OpenCodeSession=>("opencode_session",Some(ReplyKind::Session)),
            OutboundKind::OpenCodeAssistant=>("opencode_assistant",Some(ReplyKind::Assistant)),
            OutboundKind::OpenCodeActive=>("opencode_active",Some(ReplyKind::Active)),
            OutboundKind::OpenCodeInbox=>("opencode_inbox",Some(ReplyKind::Inbox)),
        };
        let bootstrap_allowed=matches!(kind,OutboundKind::PiState|OutboundKind::OpenCodeSubscribe|OutboundKind::OpenCodeSession|OutboundKind::OpenCodeActive|OutboundKind::OpenCodeInbox);
        if self.bootstrapping&&!bootstrap_allowed||!self.bootstrapping&&matches!(kind,OutboundKind::OpenCodeSubscribe){return Err(Error::Denied)}
        if let Some(kind)=reply{
            if self.pending.is_some()||!self.expected.is_empty()||method.is_none()||path.is_none(){return Err(Error::WrongPhase)}
            self.expect_reply(request,&[kind])?;
        }else if kind==OutboundKind::OpenCodeSubscribe{
            if method!=Some("GET")||path.as_deref().is_none_or(|p|!p.starts_with("/api/event?types="))||!body.is_empty(){return Err(Error::Denied)}
        }else if method.is_some()||path.is_some()||body.is_empty(){return Err(Error::Denied)}
        let total=body.len() as u32;
        if body.is_empty(){
            self.wire.send(&HostPacket{consent_sha:consent,transport,run,request,operation,method,path:path.as_deref(),total,offset:0,bytes:&[]})?;
        }else{
            for (i,bytes) in body.chunks(MAX_CHUNK).enumerate(){
                self.wire.send(&HostPacket{consent_sha:consent,transport,run,request,operation,method,path:path.as_deref(),total,
                    offset:(i*MAX_CHUNK) as u32,bytes})?;
            }
        }Ok(())
    }
    pub(in crate::extensions::broker) fn receive(&mut self)->Result<Option<Received>>{
        if self.closed{return Err(Error::Closed)}
        let result=self.receive_one();
        if result.is_err(){self.closed=true;self.pending=None;self.expected.clear();}
        result
    }
    pub(in crate::extensions::broker) fn matches_binding(&self,consent:[u8;32],transport:Uuid,run:Uuid)->bool{
        !self.closed&&self.consent==consent&&self.transport==transport&&self.run==Some(run)
    }
    fn receive_one(&mut self)->Result<Option<Received>>{
        let packet:Packet=self.wire.receive()?;
        if packet.consent_sha!=self.consent||packet.transport!=self.transport||Some(packet.run)!=self.run{return Err(Error::WrongScope)}
        match packet.payload{
            Payload::Stream{bytes}=>{
                if bytes.is_empty()||bytes.len()>MAX_CHUNK{return Err(Error::TooLarge)}
                // SSE and HTTP reply chunks can interleave; they retain
                // independent ordered framing within the authenticated wire.
                Ok(Some(Received::Stream(bytes)))
            },
            Payload::Reply{request,reply_kind,status,total,offset,bytes}=>{
                let total=total as usize;let offset=offset as usize;
                let expected=self.expected.first().ok_or(Error::WrongPhase)?;
                if expected.request!=request||expected.kind!=reply_kind||!(100..=599).contains(&status){return Err(Error::WrongScope)}
                if total==0||total>MAX_REPLY||bytes.is_empty()||bytes.len()>MAX_CHUNK||
                    offset.checked_add(bytes.len()).is_none_or(|n|n>total){return Err(Error::TooLarge)}
                if self.pending.is_none(){
                    if offset!=0{return Err(Error::WrongSequence)}
                    self.pending=Some(PendingReply{request,kind:reply_kind,status,total,bytes:Vec::new()});
                }
                let pending=self.pending.as_mut().expect("created");
                if pending.request!=request||pending.kind!=reply_kind||pending.status!=status||pending.total!=total||
                    pending.bytes.len()!=offset{return Err(Error::WrongSequence)}
                pending.bytes.extend(bytes);
                if pending.bytes.len()!=total{return Ok(None)}
                let p=self.pending.take().expect("finished");self.expected.remove(0);
                Ok(Some(Received::Reply{request:p.request,kind:p.kind,status:p.status,bytes:p.bytes}))
            },
            Payload::End{}=>{
                if self.pending.is_some()||!self.expected.is_empty(){return Err(Error::WrongPhase)}
                self.closed=true;Ok(Some(Received::End))
            },
        }
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::{authenticate_peer,Profile};
    use super::super::super::{Binding,ProviderFamily,FIXTURE_CAPABILITIES};
    use ring::hmac;
    use std::{net::{TcpListener,TcpStream,Ipv4Addr,SocketAddrV4},thread,time::Duration};
    fn pin(consent:[u8;32],binding:Binding)->Pin{
        let profile_id=consent.iter().map(|b|format!("{b:02x}")).collect::<String>();
        Pin{profile:Profile{provider:ProviderFamily::OpenCode,adapter_version:"2.3.2".into(),profile_id,protocol:1,
            capabilities:FIXTURE_CAPABILITIES.to_vec()},binding,key:hmac::Key::new(hmac::HMAC_SHA256,&[0x42;32])}
    }
    fn bind()->Binding{Binding{provider:ProviderFamily::OpenCode,adapter_id:"synthetic_adapter".into(),connection_id:"synthetic_connection".into(),
        account_id:"synthetic_account".into(),repo_id:"synthetic_repo".into(),worktree_id:"synthetic_worktree".into(),
        generation:"synthetic_generation".into(),session_id:"synthetic_session".into()}}
    fn wire_pair(consent:[u8;32],transport:Uuid,packets:Vec<Packet>)->(AdapterPacketReceiver<TcpStream>,thread::JoinHandle<()>){
        let listener=TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST,0)).unwrap();
        let host=TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (peer,remote)=listener.accept().unwrap();
        assert!(remote.ip().is_loopback());assert_eq!(remote,host.local_addr().unwrap());
        for stream in [&host,&peer]{
            stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            stream.set_write_timeout(Some(Duration::from_secs(3))).unwrap();
        }
        let binding=bind();let peer_pin=pin(consent,binding.clone());
        let handle=thread::spawn(move||{
            let mut wire=authenticate_peer(peer,peer_pin,[0x31;32]).unwrap();
            for packet in packets{if wire.send(&packet).is_err(){break}}
        });
        let input=NativePeerInput{io:host,pin:pin(consent,binding),consent,transport};
        let receiver=AdapterPacketReceiver::authenticate(input,[0x32;32]).unwrap();(receiver,handle)
    }
    #[test]
    fn native_adapter_deadline_rejects_shorter_longer_and_expired_native_bound(){
        let now=std::time::Instant::now();let deadline=now+Duration::from_secs(10);
        assert!(exact_native_deadline(deadline,deadline,now));
        assert!(!exact_native_deadline(deadline,deadline-Duration::from_secs(1),now));
        assert!(!exact_native_deadline(deadline,deadline+Duration::from_secs(1),now));
        assert!(!exact_native_deadline(deadline,deadline,deadline));
    }
    #[test]
    fn native_adapter_deadline_receipt_binds_exact_instance_owner_transport_and_expiry(){
        // Test-only receipt shape: no production generic IO mint exists.
        let consent=[7;32];let transport=Uuid::new_v4();let owner=Uuid::new_v4();
        let expires=std::time::Instant::now()+Duration::from_secs(30);
        let (mut first,task)=wire_pair(consent,transport,vec![]);
        let receipt=NativePeerDeadline{consent,transport,instance:first.instance,transcript:first.wire.t,owner_window:owner,expires};
        assert!(!first.matches_native_deadline(&receipt,owner,expires));first.deadline_issued=true;
        assert!(first.matches_native_deadline(&receipt,owner,expires));
        assert!(!first.matches_native_deadline(&receipt,Uuid::new_v4(),expires));
        assert!(!first.matches_native_deadline(&receipt,owner,expires+Duration::from_secs(1)));
        let (mut foreign,foreign_task)=wire_pair(consent,transport,vec![]);foreign.deadline_issued=true;
        assert!(!foreign.matches_native_deadline(&receipt,owner,expires));
        let expired=NativePeerDeadline{consent,transport,instance:first.instance,transcript:first.wire.t,owner_window:owner,expires:std::time::Instant::now()};
        assert!(!first.matches_native_deadline(&expired,owner,expired.expires));
        first.closed=true;assert!(!first.matches_native_deadline(&receipt,owner,expires));
        drop(first);drop(foreign);task.join().unwrap();foreign_task.join().unwrap();
    }
    #[test]
    fn native_adapter_authenticated_packets_real_loopback_hmac_and_interleaved_reply(){
        let consent=[7;32];let transport=Uuid::new_v4();let run=Uuid::new_v4();let request=Uuid::new_v4();
        let packet=|payload|Packet{consent_sha:consent,transport,run,payload};
        let reply=|offset,bytes|Payload::Reply{request,reply_kind:ReplyKind::Prompt,status:200,total:4,offset,bytes};
        let (mut receiver,peer)=wire_pair(consent,transport,vec![
            packet(reply(0,b"ab".to_vec())),packet(Payload::Stream{bytes:b"event".to_vec()}),packet(reply(2,b"cd".to_vec())),packet(Payload::End{})
        ]);
        let proof=receiver.issue_receipt().unwrap();assert!(receiver.matches_proof(&proof));assert!(receiver.issue_receipt().is_err());receiver.bind_run(run).unwrap();receiver.expect_reply(request,&[ReplyKind::Prompt]).unwrap();
        assert!(receiver.receive().unwrap().is_none());
        let Some(Received::Stream(raw))=receiver.receive().unwrap()else{panic!("wrong stream")};assert_eq!(raw,b"event");
        let Some(Received::Reply{request:actual,kind,status,bytes})=receiver.receive().unwrap()else{panic!("wrong reply")};
        assert_eq!(actual,request);assert!(kind==ReplyKind::Prompt);assert_eq!(status,200);assert_eq!(bytes,b"abcd");
        assert!(matches!(receiver.receive(),Ok(Some(Received::End))));
        assert!(matches!(receiver.receive(),Err(Error::Closed)));peer.join().unwrap();
    }

    #[test]
    fn native_adapter_authenticated_packets_actual_approved_outbound_and_correlated_response(){
        let consent=[9;32];let transport=Uuid::new_v4();let run=Uuid::new_v4();let request=Uuid::new_v4();
        let listener=TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST,0)).unwrap();
        let host=TcpStream::connect(listener.local_addr().unwrap()).unwrap();let (peer,remote)=listener.accept().unwrap();
        assert_eq!(remote,host.local_addr().unwrap());assert!(remote.ip().is_loopback());
        for stream in [&host,&peer]{stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();stream.set_write_timeout(Some(Duration::from_secs(3))).unwrap();}
        let binding=bind();let peer_pin=pin(consent,binding.clone());
        let task=thread::spawn(move||{
            let mut wire=authenticate_peer(peer,peer_pin,[0x33;32]).unwrap();
            let packet:serde_json::Value=wire.receive().unwrap();
            assert_eq!(packet,serde_json::json!({"consent_sha":consent,"transport":transport,"run":run,"request":request,
                "operation":"opencode_prompt","method":"POST","path":"/api/session/ses_fixture/prompt","total":21,"offset":0,
                "bytes":b"synthetic packet body"}));
            wire.send(&Packet{consent_sha:consent,transport,run,payload:Payload::Reply{request,reply_kind:ReplyKind::Prompt,status:200,
                total:2,offset:0,bytes:b"{}".to_vec()}}).unwrap();
        });
        let input=NativePeerInput{io:host,pin:pin(consent,binding),consent,transport};
        let mut receiver=AdapterPacketReceiver::authenticate(input,[0x34;32]).unwrap();
        let proof=receiver.issue_receipt().unwrap();assert!(receiver.matches_proof(&proof));
        receiver.bind_run(run).unwrap();
        receiver.send_approved(ApprovedProviderRequest::synthetic_packet_test(consent,transport,run,request)).unwrap();
        let Some(Received::Reply{request:actual,kind,status,bytes})=receiver.receive().unwrap()else{panic!("wrong reply")};
        assert_eq!(actual,request);assert!(kind==ReplyKind::Prompt);assert_eq!(status,200);assert_eq!(bytes,b"{}");
        task.join().unwrap();
    }

    #[test]
    fn native_adapter_authenticated_packets_foreign_scope_and_truncated_reply_fail_closed(){
        for variant in 0..6{
            let consent=[7;32];let transport=Uuid::new_v4();let run=Uuid::new_v4();let request=Uuid::new_v4();
            let packet=|payload|Packet{consent_sha:consent,transport,run,payload};
            let mut bad=packet(Payload::Reply{request,reply_kind:ReplyKind::Prompt,status:200,total:4,offset:0,bytes:b"ab".to_vec()});
            match variant{
                0=>bad.transport=Uuid::new_v4(),1=>bad.consent_sha=[8;32],2=>bad.run=Uuid::new_v4(),
                3=>bad.payload=Payload::Reply{request:Uuid::new_v4(),reply_kind:ReplyKind::Prompt,status:200,total:4,offset:0,bytes:b"ab".to_vec()},
                4=>bad.payload=Payload::Reply{request,reply_kind:ReplyKind::Prompt,status:200,total:4,offset:1,bytes:b"ab".to_vec()},
                _=>{}
            }
            let (mut receiver,peer)=wire_pair(consent,transport,vec![bad,packet(Payload::End{})]);
            assert!(matches!(receiver.bind_run(run),Err(Error::Denied)));
            let proof=receiver.issue_receipt().unwrap();assert!(receiver.matches_proof(&proof));
            receiver.bind_run(run).unwrap();receiver.expect_reply(request,&[ReplyKind::Prompt]).unwrap();
            if variant==5{assert!(receiver.receive().unwrap().is_none());}
            assert!(receiver.receive().is_err());
            assert!(matches!(receiver.receive(),Err(Error::Closed)));peer.join().unwrap();
        }
    }
}
