//! Explicit fixture feature only: actual independently started fixed peer,
//! kernel-attributed packet channel, awaited native consent, one-use in-channel
//! bootstrap and existing authenticated Core framing. Never production trust,
//! arbitrary external provider, command execution, credentials, IPC or launch.
use super::*;
use crate::extensions::broker::{
    harness_selection::native_approval::external_slot::{ExternalConsent,FixtureBindingIdentity,PeerFixtureIdentity},
    linux_companion_identity::fixture::{self,FixtureChannel,PacketIo},
    native_run::Provider,
};
use ring::rand::{SecureRandom,SystemRandom};
use std::{path::PathBuf,time::{Duration,Instant,SystemTime}};
use zeroize::Zeroizing;
const BINDING_DOMAIN:&[u8]=b"GitEverything Synthetic Companion Fixture Binding V1\0";
const FIXTURE_RUN:&str="fixture-run";
const FIXTURE_MESSAGE:&str="synthetic request";
const FIXTURE_DELTA:&str="synthetic delta from authenticated companion";
type FixtureResult<T>=std::result::Result<T,&'static str>;
fn no(_:Error)->&'static str{"synthetic fixture protocol rejected"}
fn family(p:Provider)->FixtureResult<ProviderFamily>{
    match p{Provider::OpenCode=>Ok(ProviderFamily::OpenCode),Provider::Pi=>Ok(ProviderFamily::Pi),Provider::Python=>Ok(ProviderFamily::Python),_=>Err("unsupported synthetic provider")}
}
fn binding(i:&FixtureBindingIdentity)->FixtureResult<Binding>{
    let b=Binding{provider:family(i.provider)?,adapter_id:i.contribution.clone(),connection_id:i.connection.clone(),account_id:i.account.clone(),
        repo_id:i.repository.clone(),worktree_id:i.worktree.clone(),generation:i.generation.clone(),session_id:i.session.clone()};
    if !b.valid(){return Err("invalid fixture binding")}Ok(b)
}
fn binding_hash(b:&Binding)->FixtureResult<[u8;32]>{
    let mut raw=Vec::new();write_frame(&mut raw,b).map_err(no)?;
    let mut h=digest::Context::new(&digest::SHA256);h.update(BINDING_DOMAIN);h.update(&raw);
    Ok(h.finish().as_ref().try_into().expect("SHA256 length"))
}
pub(in crate::extensions::broker) fn fixture_binding_sha(i:&FixtureBindingIdentity)->FixtureResult<[u8;32]>{binding_hash(&binding(i)?)}
fn consent_binding(i:&PeerFixtureIdentity)->FixtureResult<Binding>{
    binding(&FixtureBindingIdentity{provider:i.provider,contribution:i.contribution.clone(),connection:i.connection.clone(),account:i.account.clone(),
        repository:i.repository.clone(),worktree:i.worktree.clone(),generation:i.generation.clone(),session:i.session.clone()})
}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Ready{plan_sha:[u8;32]}
fn check_ready(ready:Ready,expected:[u8;32])->FixtureResult<()>{if ready.plan_sha!=expected{return Err("fixture peer readiness binding mismatch")}Ok(())}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Bootstrap{profile:Profile,binding:Binding,plan_sha:[u8;32],package_binding_sha:[u8;32]}
fn random()->FixtureResult<[u8;32]>{
    let mut bytes=[0;32];SystemRandom::new().fill(&mut bytes).map_err(|_|"fixture randomness unavailable")?;
    if bytes==[0;32]{return Err("fixture zero random value")}Ok(bytes)
}
fn valid_profile_id(id:&str)->bool{id.len()==64&&id.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn check_bootstrap(plan:&Bootstrap,expected:[u8;32])->FixtureResult<()>{
    if plan.plan_sha!=expected||binding_hash(&plan.binding)?!=expected||plan.package_binding_sha==[0;32]||
        !plan.profile.valid(&plan.binding)||!valid_profile_id(&plan.profile.profile_id){return Err("fixture bootstrap binding mismatch")}
    Ok(())
}
/// Secret-free receipt suitable for the isolated fixture window only.
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(in crate::extensions::broker) struct FixtureSessionReceipt{
    pub authenticated:bool,pub subscribed:bool,pub started:bool,pub received_delta:bool,
    pub cancel_acknowledged:bool,pub cancelled_terminal:bool,pub unsupported_usage:bool,
    pub closed:bool,pub synthetic_fixture_only:bool,pub production_authority:bool,
}
fn send_checked(
    wire:&mut Wire<PacketIo>,message:&Request,consent:&mut ExternalConsent,check:&mut impl FnMut(&mut ExternalConsent)->FixtureResult<()>
)->FixtureResult<()>{
    check(consent)?;wire.send(message).map_err(no)?;check(consent)
}
fn receive_checked(
    wire:&mut Wire<PacketIo>,consent:&mut ExternalConsent,check:&mut impl FnMut(&mut ExternalConsent)->FixtureResult<()>
)->FixtureResult<Response>{
    check(consent)?;let response=wire.receive().map_err(no)?;check(consent)?;Ok(response)
}
/// The caller is the single dedicated fixture host, with actual native
/// decision and a fresh authoritative descriptor/window/target revalidation
/// closure. No caller-supplied consent flag or secret; affine consent consumed.
pub(in crate::extensions::broker) fn fixture_host_exchange(
    mut consent:ExternalConsent,mut channel:FixtureChannel,expected_binding_sha:[u8;32],
    mut revalidate:impl FnMut(&mut ExternalConsent)->FixtureResult<()>
)->FixtureResult<FixtureSessionReceipt>{
    revalidate(&mut consent)?;
    let deadline=consent.fixture_deadline(Instant::now(),SystemTime::now())?;
    let id=consent.fixture_identity()?;
    channel.check_image(id.binary_device,id.binary_inode,id.binary_len,id.binary_sha)?;
    let b=consent_binding(&id)?;
    if binding_hash(&b)?!=expected_binding_sha{return Err("fixture native context differs from plan")}
    let profile=Profile{provider:b.provider,adapter_version:id.version,profile_id:id.profile_id,protocol:PEER_VERSION,capabilities:FIXTURE_CAPABILITIES.to_vec()};
    let bootstrap=Bootstrap{profile:profile.clone(),binding:b.clone(),plan_sha:expected_binding_sha,package_binding_sha:id.binding_sha};
    check_bootstrap(&bootstrap,expected_binding_sha)?;
    let mut io=channel.packet_io(deadline)?;
    // Do not generate or transmit the one-use key until the exact kernel
    // peer and actual native consent have both been freshly revalidated.
    revalidate(&mut consent)?;
    // Peer sends its nonsecret exact plan digest only after verifying the
    // actual host kernel identity and enabling per-message credentials.
    // Never send bootstrap/key before that readiness on this same endpoint.
    let ready=read_frame::<Ready>(&mut io).map_err(no)?.ok_or("fixture peer readiness missing")?;
    check_ready(ready,expected_binding_sha)?;
    revalidate(&mut consent)?;
    write_frame(&mut io,&bootstrap).map_err(no)?;
    revalidate(&mut consent)?;
    let secret=Zeroizing::new(random()?);
    io.write_all(secret.as_ref()).map_err(|_|"fixture bootstrap key transfer rejected")?;
    io.flush().map_err(|_|"fixture bootstrap flush rejected")?;
    revalidate(&mut consent)?;
    let pin=Pin{profile,binding:b.clone(),key:hmac::Key::new(hmac::HMAC_SHA256,secret.as_ref())};
    drop(secret);
    let mut wire=authenticate_host(io,pin,random()?).map_err(no)?;
    revalidate(&mut consent)?;
    let mut session=HostSession::new(b).map_err(no)?;
    send_checked(&mut wire,&session.attach(),&mut consent,&mut revalidate)?;
    session.accept(receive_checked(&mut wire,&mut consent,&mut revalidate)?).map_err(no)?;
    let request=session.begin(FIXTURE_RUN,FIXTURE_MESSAGE).map_err(no)?;
    send_checked(&mut wire,&request,&mut consent,&mut revalidate)?;
    session.accept(receive_checked(&mut wire,&mut consent,&mut revalidate)?).map_err(no)?;
    let delta=receive_checked(&mut wire,&mut consent,&mut revalidate)?;
    if !matches!(&delta,Response::Delta{text,..} if text==FIXTURE_DELTA){return Err("fixture delta missing")}
    session.accept(delta).map_err(no)?;
    let cancel=session.cancel(FIXTURE_RUN).map_err(no)?;
    send_checked(&mut wire,&cancel,&mut consent,&mut revalidate)?;
    session.accept(receive_checked(&mut wire,&mut consent,&mut revalidate)?).map_err(no)?;
    if !session.cancel_ack||session.phase!=Phase::Working{return Err("fixture cancellation acknowledgement was not nonterminal")}
    session.accept(receive_checked(&mut wire,&mut consent,&mut revalidate)?).map_err(no)?;
    if session.phase!=Phase::Terminal(Outcome::Cancelled){return Err("fixture exact cancelled terminal missing")}
    let unsupported=session.probe(Unsupported::Usage).map_err(no)?;
    send_checked(&mut wire,&unsupported,&mut consent,&mut revalidate)?;
    let response=receive_checked(&mut wire,&mut consent,&mut revalidate)?;
    if !matches!(&response,Response::Unsupported{capability:Unsupported::Usage,..}){return Err("fixture usage must explicitly be unsupported")}
    session.accept(response).map_err(no)?;
    let shutdown=session.shutdown().map_err(no)?;
    send_checked(&mut wire,&shutdown,&mut consent,&mut revalidate)?;
    session.accept(receive_checked(&mut wire,&mut consent,&mut revalidate)?).map_err(no)?;
    if session.phase!=Phase::Closed{return Err("fixture peer close missing")}
    // Retain the host process and its private listener path while the
    // peer completes its final live send/flush checks. Then give the old
    // fixed peer EOF without tearing the endpoint down underneath it.
    revalidate(&mut consent)?;
    wire.io.finish_host_after_closed()?;
    revalidate(&mut consent)?;
    drop(wire); // exact peer EOF verified before unlink and receipt
    drop(consent);
    Ok(FixtureSessionReceipt{authenticated:true,subscribed:true,started:true,received_delta:true,cancel_acknowledged:true,cancelled_terminal:true,unsupported_usage:true,closed:true,synthetic_fixture_only:true,production_authority:false})
}
fn exact_hex(raw:&str)->FixtureResult<[u8;32]>{
    if raw.len()!=64||!raw.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){return Err("fixture digest must be lowercase 64 hex")}
    let mut out=[0;32];
    for (i,v) in out.iter_mut().enumerate(){*v=u8::from_str_radix(&raw[i*2..i*2+2],16).map_err(|_|"invalid fixture digest")?;}
    Ok(out)
}
fn fixed_peer(mut wire:Wire<PacketIo>,b:Binding)->FixtureResult<()>{
    if wire.receive::<Request>().map_err(no)?!=(Request::Attach{version:VERSION,binding:b.clone()}){return Err("fixture attach mismatch")}
    wire.send(&Response::Hello{version:VERSION,binding:b.clone(),capabilities:FIXTURE_CAPABILITIES.to_vec()}).map_err(no)?;
    let Request::Begin{binding,run_id,message}=wire.receive::<Request>().map_err(no)? else{return Err("fixture begin required")};
    if binding!=b||run_id!=FIXTURE_RUN||message!=FIXTURE_MESSAGE{return Err("fixture request mismatch")}
    wire.send(&Response::Started{binding:b.clone(),run_id:run_id.clone(),sequence:1}).map_err(no)?;
    wire.send(&Response::Delta{binding:b.clone(),run_id:run_id.clone(),sequence:2,text:FIXTURE_DELTA.into()}).map_err(no)?;
    let Request::Cancel{binding,run_id:requested,request_id}=wire.receive::<Request>().map_err(no)? else{return Err("fixture cancel required")};
    if binding!=b||requested!=run_id||!opaque_label(&request_id){return Err("fixture cancel mismatch")}
    wire.send(&Response::CancelReceived{binding:b.clone(),run_id:run_id.clone(),request_id}).map_err(no)?;
    wire.send(&Response::Terminal{binding:b.clone(),run_id,sequence:3,outcome:Outcome::Cancelled}).map_err(no)?;
    let Request::ProbeUnsupported{binding,capability,request_id}=wire.receive::<Request>().map_err(no)? else{return Err("fixture usage probe required")};
    if binding!=b||capability!=Unsupported::Usage||!opaque_label(&request_id){return Err("fixture usage probe mismatch")}
    wire.send(&Response::Unsupported{binding:b.clone(),capability,request_id}).map_err(no)?;
    if wire.receive::<Request>().map_err(no)?!=(Request::Shutdown{binding:b.clone()}){return Err("fixture shutdown mismatch")}
    wire.send(&Response::Closed{binding:b}).map_err(no)?;
    // Remain alive for the host's post-receive kernel identity recheck;
    // require actual EOF/peer close, not an extra command or timeout.
    wire.io.await_fixture_eof()
}
pub(in crate::extensions::broker) fn run_peer()->FixtureResult<()>{
    // These are fixed nonsecret fixture identity arguments only, never a
    // provider command/path/credential or bearer material; no generic launcher.
    let args=std::env::args_os().collect::<Vec<_>>();
    if args.len()!=7||args[1]!="--fixture-peer"{return Err("invalid dedicated fixture peer invocation")}
    let endpoint=PathBuf::from(&args[2]);let host=PathBuf::from(&args[3]);
    let pid=args[4].to_str().and_then(|s|s.parse::<i32>().ok()).filter(|v|*v>0).ok_or("invalid host PID")?;
    let host_sha=exact_hex(args[5].to_str().ok_or("invalid host digest")?)?;
    let expected=exact_hex(args[6].to_str().ok_or("invalid fixture binding digest")?)?;
    let deadline=Instant::now()+Duration::from_secs(120);
    let channel=fixture::connect(&endpoint,&host,pid,host_sha,deadline)?;
    let mut io=channel.packet_io(deadline)?;
    write_frame(&mut io,&Ready{plan_sha:expected}).map_err(no)?;
    let bootstrap=read_frame::<Bootstrap>(&mut io).map_err(no)?.ok_or("fixture bootstrap missing")?;
    check_bootstrap(&bootstrap,expected)?;
    let mut secret=Zeroizing::new([0u8;32]);
    io.read_exact(secret.as_mut()).map_err(|_|"fixture key missing on authenticated endpoint")?;
    if *secret==[0;32]{return Err("fixture zero key")}
    let b=bootstrap.binding;
    let pin=Pin{profile:bootstrap.profile,binding:b.clone(),key:hmac::Key::new(hmac::HMAC_SHA256,secret.as_ref())};
    drop(secret);
    let wire=authenticate_peer(io,pin,random()?).map_err(no)?;
    fixed_peer(wire,b)?;
    println!("GE_NATIVE_COMPANION_FIXTURE_PEER_COMPLETED kernel-mutual-auth-synthetic-protocol");
    Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    fn identity()->FixtureBindingIdentity{
        FixtureBindingIdentity{provider:Provider::OpenCode,contribution:"adapter".into(),
            connection:"connection".into(),account:"account".into(),repository:"repo".into(),worktree:"checkout".into(),
            generation:"gen-1".into(),session:"session".into()}
    }
    #[test]
    fn fixture_bridge_binding_digest_exact_and_foreign(){
        let i=identity();let expected=fixture_binding_sha(&i).unwrap();
        assert_eq!(expected,exact_hex("569a8266f17a3747d64721f8dcac2793d177a7346a36bf607f90543fa8a37c73").unwrap());
        assert_eq!(expected,binding_hash(&binding(&i).unwrap()).unwrap());
        let mut other=identity();other.generation="gen-2".into();assert_ne!(fixture_binding_sha(&other).unwrap(),expected);
        let mut other=identity();other.worktree="other".into();assert_ne!(fixture_binding_sha(&other).unwrap(),expected);
        let mut other=identity();other.provider=Provider::Codex;assert!(fixture_binding_sha(&other).is_err());
    }
    #[test]
    fn fixture_bridge_bootstrap_rejects_foreign_plan_and_bad_profile(){
        let b=binding(&identity()).unwrap();let expected=binding_hash(&b).unwrap();
        assert!(check_ready(Ready{plan_sha:expected},expected).is_ok());
        assert!(check_ready(Ready{plan_sha:[9;32]},expected).is_err());
        let mut plan=Bootstrap{profile:Profile{provider:b.provider,adapter_version:"1.2.3".into(),profile_id:"a".repeat(64),
            protocol:PEER_VERSION,capabilities:FIXTURE_CAPABILITIES.to_vec()},binding:b,plan_sha:expected,package_binding_sha:[7;32]};
        assert!(check_bootstrap(&plan,expected).is_ok());assert!(check_bootstrap(&plan,[9;32]).is_err());
        plan.binding.generation="foreign".into();assert!(check_bootstrap(&plan,expected).is_err());
        plan.binding.generation="gen-1".into();plan.profile.profile_id="not-a-consent-digest".into();assert!(check_bootstrap(&plan,expected).is_err());
        plan.profile.profile_id="a".repeat(64);plan.profile.capabilities.pop();assert!(check_bootstrap(&plan,expected).is_err());
    }
}
