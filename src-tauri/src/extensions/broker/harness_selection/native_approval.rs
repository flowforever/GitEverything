//! Host-owned native companion consent transaction. No IPC command, peer
//! endpoint, launch, secret, grant serialization or data publication. The
//! locked v2 metadata resolver exists; signed package-binding authority is
//! deliberately unavailable in this build.
use super::{BoundProfile,ExactScope,LaunchReadiness,Provider};
// Distinct V2 consent: V1 curated profile/approval is not reused as authority.
pub(in crate::extensions::broker) mod external_slot;
use crate::extensions::registry::{DescriptorQuery,Store};
use std::{sync::{Arc,Mutex},time::{Duration,Instant,SystemTime,UNIX_EPOCH}};
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

const PROMPT_TTL:Duration=Duration::from_secs(120);
const CAPABILITIES:[&str;3]=["subscribe_events","send_message","cancel_run"];
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum Error{RegistryUnavailable,ProfileBindingUnavailable,Denied,WrongScope,Expired,Closed,Conflict,IdentityChanged,Internal}
type Result<T>=std::result::Result<T,Error>;

/// Complete immutable host identity, never decoded from a renderer/plugin.
#[derive(Clone,PartialEq,Eq)]
struct Binding{
    scope:ExactScope,instance:Uuid,connection:Uuid,account:Uuid,session:Uuid,
    window_generation:Uuid,registry_epoch:[u8;16],
    contribution:String,app_release:String,descriptor_sha:[u8;32],
    profile_sha:[u8;32],catalog_epoch:u64,requested:Vec<String>,
    checkout_display:String,account_display:String,
}
impl Binding{
    fn valid(&self)->bool{
        self.scope.provider==Provider::OpenCode&&self.scope.package.id()=="giteverything.opencode"&&
        self.scope.context.worktree().is_some()&&self.registry_epoch!=[0;16]&&self.catalog_epoch>0&&
        self.descriptor_sha!=[0;32]&&self.profile_sha!=[0;32]&&
        [self.instance,self.connection,self.account,self.session,self.window_generation].iter().all(|id|!id.is_nil())&&
        label(&self.contribution,128)&&label(&self.app_release,128)&&
        label(&self.checkout_display,512)&&label(&self.account_display,128)&&
        !self.requested.is_empty()&&self.requested.len()<=CAPABILITIES.len()&&
        CAPABILITIES.iter().filter(|c|self.requested.iter().any(|v|v.as_str()==**c)).copied()
            .eq(self.requested.iter().map(String::as_str))
    }
}
fn label(text:&str,max:usize)->bool{
    // Exact conservative display: do not allow newlines, escapes/controls,
    // bidi controls or an ambiguous non-UTF8 path in a security prompt.
    !text.is_empty()&&text.len()<=max&&text.bytes().all(|b|(0x20..=0x7e).contains(&b))
}
fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}

/// A fresh authoritative receipt, not a caller-provided boolean or a v1
/// registry summary. Future v2 registry resolution must hold ordinary→
/// descriptor lock, validate current enabled Developer Mode, exact immutable
/// installed descriptor/contribution digest, account/target/window generation,
/// trusted catalog epoch and revocation, then invoke the host transaction
/// directly under the same lock. It must never expose a mint command or cache
/// this receipt. Production construction is deliberately impossible until
/// the acyclic signed profile/package binding and native context authority exist. No lock is held while the user sees a prompt.
struct RegistryReceipt{
    binding:Binding,
    #[cfg(not(test))]
    _unavailable:std::convert::Infallible,
}
impl RegistryReceipt{
    fn current(store:&Store,query:&DescriptorQuery<'_>)->Result<Self>{
        // Real immutable v2 registry resolution, under both correct locks.
        // Signed V1 curated profile cannot authenticate a V2 package: its
        // raw body includes whole package digest, and the V2 manifest
        // references the raw profile digest. A matching pair would be a
        // circular SHA dependency. The reserved V1 curated identity also
        // cannot be substituted by an installed external descriptor.
        store.with_current_harness_descriptor(query,|_|Ok(()))
            .map_err(|_|Error::RegistryUnavailable)?;
        Err(Error::ProfileBindingUnavailable)
    }
}
/// Host-only closed production status. Not registered as IPC; a verified
/// installed descriptor still cannot mint a native consent receipt.
pub(in crate::extensions) fn require_current_descriptor_authority(store:&Store,query:&DescriptorQuery<'_>)->std::result::Result<(),&'static str>{
    match RegistryReceipt::current(store,query){
        Err(Error::RegistryUnavailable)=>Err("registry-unavailable"),
        Err(Error::ProfileBindingUnavailable)=>Err("profile-binding-unavailable"),
        _=>Err("authority-unavailable"),
    }
}
/// External V2 native preparation resolves real retained selection and
/// installed descriptor, then the separately trusted two-artifact verifier.
/// Even authenticated metadata cannot issue consent or open a prompt until
/// the native current account/target/window and user-started authenticated
/// companion transport are independently admitted. This returns only denial;
/// no caller-supplied flag, root, endpoint or secret can make it a grant.
pub(super) fn require_external_consent_authority(lease:&mut LaunchReadiness,store:&Store,query:&DescriptorQuery<'_>,
    scope:&ExactScope,now:Instant,artifacts:&super::external_trust::Artifacts<'_>)
    ->std::result::Result<(),&'static str>{
    match lease.authenticate_external_artifacts(store,query,scope,now,artifacts){
        Err(super::external_trust::Error::RegistryUnavailable)=>Err("registry-unavailable"),
        Err(super::external_trust::Error::CatalogUnavailable)=>Err("catalog-unavailable"),
        Err(_)=>Err("profile-binding-invalid"),
        Ok(_metadata)=>Err("native-context-peer-authority-unavailable"),
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) struct PromptId{slot:Uuid,sequence:u64,nonce:Uuid}
struct Prepared{
    id:PromptId,binding:Binding,lease:LaunchReadiness,profile:BoundProfile,
    deadline:Instant,approved:bool,
}
#[derive(Default)]
struct State{sequence:u64,pending:Option<Prepared>}
struct ApprovalSlot{namespace:Uuid,state:Mutex<State>}
/// A native consent receipt conveys a decision only; no endpoint, secret,
/// actual connection authority, or capability grant is returned. Future
/// connection execution must atomically revalidate and consume directly
/// under authoritative registry/target lock with authenticated transport.
struct ConsentReceipt{_id:PromptId,_binding:Binding,_lease:LaunchReadiness,_profile:BoundProfile}

impl ApprovalSlot{
    fn new()->Self{Self{namespace:Uuid::new_v4(),state:Mutex::new(State::default())}}
    fn reserve(&self,authority:RegistryReceipt,lease:LaunchReadiness,profile:BoundProfile,
        now:Instant,wall:SystemTime)->Result<(PromptId,String)>{
        self.reserve_with_nonce(authority,lease,profile,now,wall,Uuid::new_v4())
    }
    fn reserve_with_nonce(&self,authority:RegistryReceipt,mut lease:LaunchReadiness,profile:BoundProfile,
        now:Instant,wall:SystemTime,nonce:Uuid)->Result<(PromptId,String)>{
        let b=authority.binding;
        if !b.valid()||nonce.is_nil()||b.scope!=lease.selected.scope||profile.selection!=lease.selected.id||
            b.profile_sha!=profile.verified.digest()||b.catalog_epoch!=profile.verified.epoch(){
            return Err(Error::WrongScope);
        }
        validate_lease(&mut lease,&profile,&b,now,wall)?;
        let deadline=now.checked_add(PROMPT_TTL).ok_or(Error::Expired)?.min(lease.expires);
        let path=lease.selected.parent.path().join(&lease.selected.name);
        let path=path.to_str().filter(|p|label(p,1024)).ok_or(Error::Denied)?;
        let text=format!("Allow this exact local companion once?\n\nProvider: OpenCode\nContribution: {}\nAccount: {} ({})\nCheckout: {}\nRepository: {}\nWorktree: {}\nRevision: {}\nGeneration: {}\nSession: {}\nInstance: {}\nApp release: {}\nExecutable: {}\nExecutable SHA-256: {}\nInstalled package digest: {}\nInstalled descriptor SHA-256: {}\nSigned profile SHA-256: {}\nCatalog epoch: {}\nRequested capabilities: {}\n\nExpires within 2 minutes. This is only a local connection consent, not permission to launch an executable or grant data access.",
            b.contribution,b.account_display,b.account,b.checkout_display,b.scope.context.repository(),
            b.scope.context.worktree().ok_or(Error::WrongScope)?,b.scope.context.head(),b.scope.context.generation(),
            b.session,b.instance,b.app_release,path,hex(&lease.selected.sha),b.scope.package.digest(),hex(&b.descriptor_sha),
            hex(&b.profile_sha),b.catalog_epoch,b.requested.join(", "));
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_some_and(|p|p.deadline<=now){state.pending=None;}
        if state.pending.is_some(){return Err(Error::Conflict);}
        state.sequence=state.sequence.checked_add(1).ok_or(Error::Internal)?;
        let id=PromptId{slot:self.namespace,sequence:state.sequence,nonce};
        state.pending=Some(Prepared{id,binding:b,lease,profile,deadline,approved:false});
        Ok((id,text))
    }
    /// Native-only initiation. No public command or boolean supplied by a
    /// caller. The currently uninhabited registry receipt prevents opening
    /// even a consent prompt until the verified v2 profile/package authority is wired.
    /// The owning native window controller must revoke on destruction before
    /// recreating a window; label equality alone is not window identity.
    fn request_native(self:&Arc<Self>,window:&WebviewWindow,authority:RegistryReceipt,
        lease:LaunchReadiness,profile:BoundProfile)->Result<PromptId>{
        if window.label()!="main"||!window.is_visible().unwrap_or(false)||!window.is_focused().unwrap_or(false){
            return Err(Error::Denied);
        }
        let (id,text)=self.reserve(authority,lease,profile,Instant::now(),SystemTime::now())?;
        let weak=Arc::downgrade(self);
        window.dialog().message(text).title("Connect local companion")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Allow once".into(),"Cancel".into()))
            .parent(window).show(move|accepted|{
                // The native callback only records a decision; no disk/hash,
                // registry lock, network, process or user-data operation.
                if let Some(slot)=weak.upgrade(){let _=slot.record_native_decision(id,accepted,Instant::now());}
            });
        Ok(id)
    }
    fn record_native_decision(&self,id:PromptId,accepted:bool,now:Instant)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        let pending=state.pending.as_mut().filter(|p|p.id==id).ok_or(Error::Closed)?;
        if pending.approved{return Err(Error::Closed);}
        if !accepted||pending.deadline<=now{
            state.pending=None;
            return Err(if accepted{Error::Expired}else{Error::Denied});
        }
        pending.approved=true;Ok(())
    }
    /// Exact current authority must be obtained anew under v2 registry lock.
    /// A mismatched owner cannot consume/revoke a different prompt. The
    /// owned prompt is removed before validation; failure cannot replay it.
    fn consume(&self,id:PromptId,fresh:RegistryReceipt,now:Instant,wall:SystemTime)->Result<ConsentReceipt>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        let p=state.pending.as_ref().filter(|p|p.id==id).ok_or(Error::Closed)?;
        if !p.approved{return Err(Error::Denied);}
        if p.binding.instance!=fresh.binding.instance||p.binding.window_generation!=fresh.binding.window_generation{
            return Err(Error::WrongScope);
        }
        let mut p=state.pending.take().ok_or(Error::Closed)?;
        if p.deadline<=now{return Err(Error::Expired);}
        if !fresh.binding.valid()||p.binding!=fresh.binding{return Err(Error::IdentityChanged);}
        validate_lease(&mut p.lease,&p.profile,&p.binding,now,wall)?;
        Ok(ConsentReceipt{_id:id,_binding:p.binding,_lease:p.lease,_profile:p.profile})
    }
    fn revoke(&self,id:PromptId)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_none_or(|p|p.id!=id){return Err(Error::Closed);}
        state.pending=None;Ok(())
    }
    /// A host-owned lifecycle observer calls this on exact window generation
    /// teardown, registry change or target replacement. Never match just a
    /// reused window label; unrelated generations cannot revoke a successor.
    fn revoke_window(&self,window:Uuid)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_some_and(|p|p.binding.window_generation==window){state.pending=None;}
        Ok(())
    }
}
fn validate_lease(lease:&mut LaunchReadiness,profile:&BoundProfile,b:&Binding,now:Instant,wall:SystemTime)->Result<()>{
    let wall=wall.duration_since(UNIX_EPOCH).map_err(|_|Error::Expired)?.as_secs();
    if wall<profile.verified.valid_from()||wall>=profile.verified.valid_until(){
        return Err(Error::Expired);
    }
    if profile.selection!=lease.selected.id||profile.verified.digest()!=b.profile_sha||
        profile.verified.epoch()!=b.catalog_epoch||profile.verified.app_release()!=b.app_release{return Err(Error::WrongScope);}
    lease.check(&b.scope,now).map_err(|_|Error::IdentityChanged)?;
    Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::signed_profile::tests::{current_vector,make_lease,clock};
    fn setup()->(tempfile::TempDir,LaunchReadiness,BoundProfile,Binding,Instant,std::path::PathBuf){
        let (temp,mut lease,scope,path,now)=make_lease();
        let (catalog,raw,sig)=current_vector();
        let profile=lease.verify_profile_with_catalog(&scope,now,&catalog,&raw,&sig,clock()).unwrap();
        let binding=Binding{scope,instance:Uuid::new_v4(),connection:Uuid::new_v4(),account:Uuid::new_v4(),session:Uuid::new_v4(),
            window_generation:Uuid::new_v4(),registry_epoch:[7;16],contribution:"opencode".into(),app_release:"0.14.0".into(),
            descriptor_sha:[5;32],profile_sha:profile.verified.digest(),catalog_epoch:profile.verified.epoch(),
            requested:vec!["subscribe_events".into(),"send_message".into()],checkout_display:"fixture/checkout".into(),account_display:"fixture account".into()};
        (temp,lease,profile,binding,now,path)
    }
    fn authority(binding:&Binding)->RegistryReceipt{RegistryReceipt{binding:binding.clone()}}
    fn reserve(slot:&ApprovalSlot)->(tempfile::TempDir,PromptId,Binding,Instant,std::path::PathBuf){
        let (temp,lease,profile,b,now,path)=setup();
        let (id,text)=slot.reserve(authority(&b),lease,profile,now,clock()).unwrap();
        for part in [hex(&b.profile_sha),hex(&b.descriptor_sha),b.account_display.clone(),b.requested.join(", ")]{assert!(text.contains(&part));}
        (temp,id,b,now,path)
    }
    #[test]
    fn native_approval_current_registry_unavailable_never_prompts_or_grants(){
        let temp=tempfile::tempdir().unwrap();
        let store=Store::new(temp.path().join("missing"),"0.14.0".into(),"0.14.0".into());
        let caps=vec!["subscribe_events".into()];
        let query=DescriptorQuery{id:"example.descriptor",publisher:"example",version:"1.0.0",
            package_digest:&"a".repeat(64),contribution:"adapter",provider:"opencode",provider_version:"1.2.3",
            declared_profile_sha:&"a".repeat(64),app_release:"0.14.0",requested:&caps};
        assert!(matches!(RegistryReceipt::current(&store,&query),Err(Error::RegistryUnavailable)));
        let slot=ApprovalSlot::new();assert!(slot.state.lock().unwrap().pending.is_none());
        assert!(matches!(slot.consume(PromptId{slot:Uuid::new_v4(),sequence:1,nonce:Uuid::new_v4()},
            authority(&setup().3),Instant::now(),clock()),Err(Error::Closed)));
    }
    #[test]
    fn native_approval_requires_native_decision_and_fresh_exact_receipt_once(){
        let slot=ApprovalSlot::new();let (_temp,id,b,now,_)=reserve(&slot);
        assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::Denied)));
        slot.record_native_decision(id,true,now).unwrap();
        assert_eq!(slot.record_native_decision(id,true,now),Err(Error::Closed));
        assert!(slot.consume(id,authority(&b),now,clock()).is_ok());
        assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::Closed)));
    }
    #[test]
    fn native_approval_deny_and_expiry_clear_pending_no_late_callback(){
        for mode in 0..3{
            let slot=ApprovalSlot::new();let (_temp,id,b,now,_)=reserve(&slot);
            if mode==0{assert_eq!(slot.record_native_decision(id,false,now),Err(Error::Denied));}
            else if mode==1{assert_eq!(slot.record_native_decision(id,true,now+Duration::from_secs(31)),Err(Error::Expired));}
            else{slot.record_native_decision(id,true,now).unwrap();
                assert!(matches!(slot.consume(id,authority(&b),now+Duration::from_secs(31),clock()),Err(Error::Expired)));}
            assert_eq!(slot.record_native_decision(id,true,now),Err(Error::Closed));
            assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::Closed)));
        }
    }
    #[test]
    fn native_approval_foreign_instance_stale_registry_and_scope_fail_closed(){
        for mode in 0..6{
            let slot=ApprovalSlot::new();let (_temp,id,b,now,_)=reserve(&slot);
            slot.record_native_decision(id,true,now).unwrap();let mut other=b.clone();
            match mode{0=>other.instance=Uuid::new_v4(),1=>other.window_generation=Uuid::new_v4(),
                2=>other.registry_epoch=[8;16],3=>other.profile_sha=[1;32],4=>other.descriptor_sha=[9;32],_=>other.requested=vec!["cancel_run".into()]}
            assert!(matches!(slot.consume(id,authority(&other),now,clock()),Err(Error::WrongScope|Error::IdentityChanged)));
            if mode<2{assert!(slot.consume(id,authority(&b),now,clock()).is_ok());}
            else{assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::Closed)));}
        }
    }
    #[test]
    fn native_approval_rotated_file_and_signed_profile_selection_binding_deny(){
        let slot=ApprovalSlot::new();let (_temp,id,b,now,path)=reserve(&slot);
        slot.record_native_decision(id,true,now).unwrap();
        std::fs::rename(&path,path.with_file_name("old")).unwrap();
        super::super::tests::write_fixture(&path,b"synthetic opaque executable bytes");
        assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::IdentityChanged)));
        let (_temp,lease,_,b,now,_)=setup();let (_other,_,other_profile,_,_,_)=setup();
        assert!(matches!(slot.reserve(authority(&b),lease,other_profile,now,clock()),Err(Error::WrongScope)));
    }
    #[test]
    fn native_approval_revocation_and_nonce_collision_cannot_affect_successor(){
        let slot=ApprovalSlot::new();let nonce=Uuid::new_v4();
        let (_temp,lease,profile,b,now,_)=setup();let (old,_)=slot.reserve_with_nonce(authority(&b),lease,profile,now,clock(),nonce).unwrap();
        let (_other,lease,profile,foreign,_,_)=setup();
        assert!(matches!(slot.reserve_with_nonce(authority(&foreign),lease,profile,now,clock(),nonce),Err(Error::Conflict)));
        slot.revoke_window(b.window_generation).unwrap();
        let (_temp,lease,profile,fresh,now,_)=setup();let (new,_)=slot.reserve_with_nonce(authority(&fresh),lease,profile,now,clock(),nonce).unwrap();
        assert_ne!(old,new);assert_eq!(slot.record_native_decision(old,true,now),Err(Error::Closed));
        assert_eq!(slot.revoke(old),Err(Error::Closed));slot.revoke_window(b.window_generation).unwrap();
        slot.record_native_decision(new,true,now).unwrap();
        assert!(slot.consume(new,authority(&fresh),now,clock()).is_ok());
    }
    #[test]
    fn native_approval_approved_revocation_and_concurrent_consumption_are_single_use(){
        let slot=ApprovalSlot::new();let (_temp,id,b,now,_)=reserve(&slot);
        slot.record_native_decision(id,true,now).unwrap();slot.revoke(id).unwrap();
        assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::Closed)));
        let (_temp,id,b,now,_)=reserve(&slot);slot.record_native_decision(id,true,now).unwrap();
        let successes=std::thread::scope(|s|{
            let a=s.spawn(||slot.consume(id,authority(&b),now,clock()).is_ok());
            let c=s.spawn(||slot.consume(id,authority(&b),now,clock()).is_ok());
            a.join().unwrap() as usize+c.join().unwrap() as usize
        });
        assert_eq!(successes,1);
    }
    #[test]
    fn native_approval_signed_wall_expiry_and_rollback_never_consume(){
        for wall in [UNIX_EPOCH+Duration::from_secs(1_799_999_999),UNIX_EPOCH+Duration::from_secs(1_800_000_200)]{
            let slot=ApprovalSlot::new();let (_temp,id,b,now,_)=reserve(&slot);
            slot.record_native_decision(id,true,now).unwrap();
            assert!(matches!(slot.consume(id,authority(&b),now,wall),Err(Error::Expired)));
            assert!(matches!(slot.consume(id,authority(&b),now,clock()),Err(Error::Closed)));
        }
    }
    #[test]
    fn native_approval_rejects_capability_expansion_duplicate_or_prompt_injection(){
        for mode in 0..5{
            let slot=ApprovalSlot::new();let (_temp,lease,profile,mut b,now,_)=setup();
            match mode{0=>b.requested.push("host_command".into()),1=>b.requested.push("send_message".into()),
                2=>b.account_display="fake\nAllow".into(),3=>b.checkout_display="bad\u{202e}".into(),_=>b.app_release="9.9.9".into()}
            assert!(matches!(slot.reserve(authority(&b),lease,profile,now,clock()),Err(Error::WrongScope)));
            assert!(slot.state.lock().unwrap().pending.is_none());
        }
    }
}
