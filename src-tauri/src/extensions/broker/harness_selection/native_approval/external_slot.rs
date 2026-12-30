//! Native V2 consent lifecycle tied to both signed artifacts and fresh
//! installed descriptor/retained file identity. No actual host context
//! authority exists in this build, so a production prompt cannot open.
use super::{Error,Result,PromptId,PROMPT_TTL,label,hex};
use super::super::{ExactScope,LaunchReadiness,external_trust::{Artifacts,TrustedCatalog,VerifiedExternal}};
#[cfg(any(test,feature="native-companion-fixture"))]
use super::super::Provider;
use crate::extensions::registry::{DescriptorQuery,Store};
use std::{sync::{Arc,Mutex},time::{Instant,SystemTime,UNIX_EPOCH}};
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

/// Must be minted by actual native active instance/account/target/session
/// and owned window generation resolver, not a renderer/manifest or
/// package metadata. The production constructor remains uninhabited.
#[derive(PartialEq,Eq)]
pub(in crate::extensions::broker::harness_selection) struct NativeContext{
    scope:ExactScope,instance:Uuid,connection:Uuid,account:Uuid,session:Uuid,window_generation:Uuid,
    checkout_display:String,account_display:String,requested:Vec<String>,
    #[cfg(not(any(test,feature="native-companion-fixture")))]
    _unavailable:std::convert::Infallible,
}
impl NativeContext{
    #[cfg(test)]
    pub(in crate::extensions::broker::harness_selection) fn fixture(scope:ExactScope,requested:Vec<String>)->Self{
        Self{scope,instance:Uuid::new_v4(),connection:Uuid::new_v4(),account:Uuid::new_v4(),
            session:Uuid::new_v4(),window_generation:Uuid::new_v4(),checkout_display:"synthetic checkout".into(),
            account_display:"synthetic account".into(),requested}
    }
    #[cfg(test)]
    pub(in crate::extensions::broker::harness_selection) fn fixture_copy(&self)->Self{
        Self{scope:self.scope.clone(),instance:self.instance,connection:self.connection,account:self.account,
            session:self.session,window_generation:self.window_generation,checkout_display:self.checkout_display.clone(),
            account_display:self.account_display.clone(),requested:self.requested.clone()}
    }
    #[cfg(feature="native-companion-fixture")]
    pub(in crate::extensions::broker::harness_selection) fn native_fixture(scope:ExactScope,instance:Uuid,connection:Uuid,account:Uuid,
        session:Uuid,window_generation:Uuid,requested:Vec<String>)->Self{
        Self{scope,instance,connection,account,session,window_generation,checkout_display:"private synthetic fixture checkout".into(),
            account_display:"synthetic fixture account only".into(),requested}
    }
    #[cfg(feature="native-companion-fixture")]
    pub(in crate::extensions::broker) fn fixture_binding_identity(&self,contribution:&str)->std::result::Result<FixtureBindingIdentity,&'static str>{
        let ctx=&self.scope.context;
        Ok(FixtureBindingIdentity{provider:self.scope.provider,contribution:contribution.into(),
            connection:self.connection.to_string(),account:self.account.to_string(),repository:ctx.repository().into(),
            worktree:ctx.worktree().ok_or("fixture worktree missing")?.into(),generation:format!("gen-{}",ctx.generation()),session:self.session.to_string()})
    }
    fn matches(&self,proof:&VerifiedExternal)->bool{
        self.scope==proof.scope&&self.requested.as_slice()==proof.observation.requested()&&
        self.scope.context.worktree().is_some()&&
        [self.instance,self.connection,self.account,self.session,self.window_generation].iter().all(|id|!id.is_nil())&&
        label(&self.checkout_display,512)&&label(&self.account_display,128)
    }
}
struct Pending{
    id:PromptId,context:NativeContext,lease:LaunchReadiness,proof:VerifiedExternal,
    deadline:Instant,accepted:bool,
}
#[derive(Default)]
struct State{sequence:u64,pending:Option<Pending>}
pub(in crate::extensions::broker::harness_selection) struct ExternalSlot{namespace:Uuid,state:Mutex<State>}
/// Affine consent metadata only, never a transport/launch grant. Future
/// actual admission must consume it together with independently verified
/// user-started native endpoint and runtime context. No serialization.
pub(in crate::extensions::broker) struct ExternalConsent{
    id:PromptId,context:NativeContext,_lease:LaunchReadiness,proof:VerifiedExternal,
}
fn check(lease:&mut LaunchReadiness,context:&NativeContext,proof:&VerifiedExternal,now:Instant,wall:SystemTime)->Result<()>{
    let seconds=wall.duration_since(UNIX_EPOCH).map_err(|_|Error::Expired)?.as_secs();
    if seconds<proof.valid_from||seconds>=proof.valid_until{return Err(Error::Expired);}
    if !context.matches(proof)||proof.selected!=lease.selected.id||proof.binary_sha!=lease.selected.sha||
        !proof.revalidates(proof){return Err(Error::IdentityChanged);}
    lease.check(&context.scope,now).map_err(|_|Error::IdentityChanged)?;
    Ok(())
}
impl ExternalSlot{
    pub(in crate::extensions::broker::harness_selection) fn new()->Self{Self{namespace:Uuid::new_v4(),state:Mutex::new(State::default())}}
    pub(in crate::extensions::broker::harness_selection) fn reserve(&self,context:NativeContext,mut lease:LaunchReadiness,proof:VerifiedExternal,
        now:Instant,wall:SystemTime)->Result<(PromptId,String)>{
        check(&mut lease,&context,&proof,now,wall)?;
        let deadline=now.checked_add(PROMPT_TTL).ok_or(Error::Expired)?.min(lease.expires);
        let path=lease.selected.parent.path().join(&lease.selected.name);
        let path=path.to_str().filter(|p|label(p,1024)).ok_or(Error::Denied)?;
        let text=format!("Connect to the exact already-started local companion once?\n\nAccount: {} ({})\nCheckout: {}\nRepository: {}\nWorktree: {}\nRevision: {}\nGeneration: {}\nInstance: {}\nSession: {}\nPackage: {} {}\nPackage SHA-256: {}\nProvider: {} {}\nExecutable: {}\nExecutable SHA-256: {}\nProvider profile SHA-256: {} (epoch {})\nPackage binding SHA-256: {} (epoch {})\nContribution: {}\nRequested capabilities: {}\n\nExpires within 2 minutes. Approval does not launch a process or establish peer identity.",
            context.account_display,context.account,context.checkout_display,context.scope.context.repository(),
            context.scope.context.worktree().ok_or(Error::WrongScope)?,context.scope.context.head(),context.scope.context.generation(),
            context.instance,context.session,context.scope.package.id(),context.scope.package.version(),context.scope.package.digest(),
            proof.observation.adapter().provider,proof.observation.adapter().provider_version,path,hex(&proof.binary_sha),
            hex(&proof.profile_sha),proof.provider_epoch,hex(&proof.binding_sha),proof.package_epoch,
            proof.observation.adapter().id,context.requested.join(", "));
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_some_and(|p|p.deadline<=now){state.pending=None;}
        if state.pending.is_some(){return Err(Error::Conflict);}
        state.sequence=state.sequence.checked_add(1).ok_or(Error::Internal)?;
        let id=PromptId{slot:self.namespace,sequence:state.sequence,nonce:Uuid::new_v4()};
        state.pending=Some(Pending{id,context,lease,proof,deadline,accepted:false});Ok((id,text))
    }
    pub(in crate::extensions::broker::harness_selection) fn request_native(self:&Arc<Self>,window:&WebviewWindow,context:NativeContext,
        lease:LaunchReadiness,proof:VerifiedExternal)->Result<PromptId>{
        if window.label()!="main"||!window.is_visible().unwrap_or(false)||!window.is_focused().unwrap_or(false){return Err(Error::Denied);}
        let (id,text)=self.reserve(context,lease,proof,Instant::now(),SystemTime::now())?;
        let weak=Arc::downgrade(self);
        window.dialog().message(text).title("Connect local companion").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Allow once".into(),"Cancel".into())).parent(window)
            .show(move|accepted|{if let Some(slot)=weak.upgrade(){let _=slot.decision(id,accepted,Instant::now());}});
        Ok(id)
    }
    #[cfg(feature="native-companion-fixture")]
    pub(in crate::extensions::broker::harness_selection) fn fixture_approved(&self,id:PromptId,now:Instant)->Result<bool>{
        let s=self.state.lock().map_err(|_|Error::Internal)?;
        let p=s.pending.as_ref().filter(|p|p.id==id).ok_or(Error::Closed)?;
        if p.deadline<=now{return Err(Error::Expired)} Ok(p.accepted)
    }
    pub(in crate::extensions::broker::harness_selection) fn decision(&self,id:PromptId,accepted:bool,now:Instant)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        let p=state.pending.as_mut().filter(|p|p.id==id).ok_or(Error::Closed)?;
        if p.accepted{return Err(Error::Closed);}
        if !accepted||now>=p.deadline{state.pending=None;return Err(if accepted{Error::Expired}else{Error::Denied});}
        p.accepted=true;Ok(())
    }
    pub(in crate::extensions::broker::harness_selection) fn revoke(&self,id:PromptId)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_none_or(|p|p.id!=id){return Err(Error::Closed);}
        state.pending=None;Ok(())
    }
    fn revoke_window(&self,generation:Uuid)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::Internal)?;
        if state.pending.as_ref().is_some_and(|p|p.context.window_generation==generation){state.pending=None;}
        Ok(())
    }
    /// Production path is closed until the actual native resolver mints
    /// both contexts and current independent signing roots. No caller-supplied
    /// catalog or decision flag. The async native dialog never holds locks.
    fn consume(&self,id:PromptId,current:NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)
        ->Result<ExternalConsent>{
        let catalog=TrustedCatalog::current_for(current.scope.provider,query.app_release).map_err(|_|Error::ProfileBindingUnavailable)?;
        self.consume_current(id,current,store,query,&catalog,artifacts,Instant::now(),SystemTime::now())
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(in crate::extensions::broker::harness_selection) fn consume_current(&self,id:PromptId,current:NativeContext,store:&Store,query:&DescriptorQuery<'_>,
        catalog:&TrustedCatalog<'_>,artifacts:&Artifacts<'_>,now:Instant,wall:SystemTime)->Result<ExternalConsent>{
        // Global order: ordinary -> descriptor -> existing epoch identities
        // (Store owns these) -> private approval slot. No reverse acquisition.
        let owner=(current.instance,current.window_generation);
        let resolved=store.with_current_harness_descriptor(query,|observation|Ok((||{
            let mut state=self.state.lock().map_err(|_|Error::Internal)?;
            let p=state.pending.as_ref().filter(|p|p.id==id).ok_or(Error::Closed)?;
            if !p.accepted{return Err(Error::Denied);}
            if p.context.instance!=current.instance||p.context.window_generation!=current.window_generation{return Err(Error::WrongScope);}
            let mut p=state.pending.take().ok_or(Error::Closed)?;
            if p.deadline<=now{return Err(Error::Expired);}
            if p.context!=current{return Err(Error::IdentityChanged);}
            check(&mut p.lease,&p.context,&p.proof,now,wall)?;
            let fresh=catalog.verify(p.lease.selected.id,&p.context.scope,p.lease.selected.sha,observation,artifacts,wall)
                .map_err(|_|Error::ProfileBindingUnavailable)?;
            if !p.proof.revalidates(&fresh)||!p.context.matches(&fresh){return Err(Error::IdentityChanged);}
            Ok(ExternalConsent{id,context:p.context,_lease:p.lease,proof:fresh})
        })()));
        match resolved{
            Ok(result)=>result,
            Err(_)=>{
                // If the real registry cannot be revalidated, the exact
                // owning pending prompt is no longer usable. A foreign
                // instance/window cannot revoke another generation.
                let mut state=self.state.lock().map_err(|_|Error::Internal)?;
                if state.pending.as_ref().is_some_and(|p|p.id==id&&
                    (p.context.instance,p.context.window_generation)==owner){state.pending=None;}
                Err(Error::RegistryUnavailable)
            },
        }
    }
}
#[cfg(feature="native-companion-fixture")]
pub(in crate::extensions::broker) struct FixtureBindingIdentity{
    pub provider:Provider,pub contribution:String,pub connection:String,pub account:String,
    pub repository:String,pub worktree:String,pub generation:String,pub session:String,
}
#[cfg(any(test,feature="native-companion-fixture"))]
pub(in crate::extensions::broker) struct PeerFixtureIdentity{
    pub provider:Provider,pub profile_id:String,pub version:String,pub contribution:String,
    pub connection:String,pub account:String,pub repository:String,pub worktree:String,
    pub generation:String,pub session:String,
    #[cfg(feature="native-companion-fixture")] pub binary_sha:[u8;32],
    #[cfg(feature="native-companion-fixture")] pub binary_device:u64,
    #[cfg(feature="native-companion-fixture")] pub binary_inode:u64,
    #[cfg(feature="native-companion-fixture")] pub binary_len:u64,
    #[cfg(feature="native-companion-fixture")] pub binding_sha:[u8;32],
}
#[cfg(any(test,feature="native-companion-fixture"))]
impl ExternalConsent{
    #[cfg(feature="native-companion-fixture")]
    pub(in crate::extensions::broker) fn fixture_deadline(&self,now:Instant,wall:SystemTime)->std::result::Result<Instant,&'static str>{
        let wall=wall.duration_since(UNIX_EPOCH).map_err(|_|"fixture wall time invalid")?;
        if wall.as_secs()<self.proof.valid_from||wall.as_secs()>=self.proof.valid_until{return Err("fixture signed profile expired")}
        let remaining=std::time::Duration::from_secs(self.proof.valid_until).checked_sub(wall).ok_or("fixture signed profile expired")?;
        let limit=now.checked_add(remaining).ok_or("fixture profile deadline invalid")?.min(self._lease.expires)
            .min(now.checked_add(std::time::Duration::from_secs(30)).ok_or("fixture bounded deadline invalid")?);
        if limit<=now{return Err("fixture consent expired")} Ok(limit)
    }
    #[cfg(feature="native-companion-fixture")]
    pub(in crate::extensions::broker::harness_selection) fn fixture_revalidate(&mut self,current:NativeContext,store:&Store,query:&DescriptorQuery<'_>,
        catalog:&TrustedCatalog<'_>,artifacts:&Artifacts<'_>,now:Instant,wall:SystemTime)->std::result::Result<(),&'static str>{
        if self.context!=current{return Err("fixture native context changed")}
        self.fixture_deadline(now,wall)?;
        // Real ordered registry and both epoch sidecars; fresh signature
        // and retained executable check, not proof.revalidates(&proof).
        store.with_current_harness_descriptor(query,|observation|Ok((||{
            check(&mut self._lease,&self.context,&self.proof,now,wall).map_err(|_|"fixture selected lease changed")?;
            let fresh=catalog.verify(self._lease.selected.id,&self.context.scope,self._lease.selected.sha,
                observation,artifacts,wall).map_err(|_|"fixture signed artifacts changed")?;
            if !self.proof.revalidates(&fresh)||!self.context.matches(&fresh){return Err("fixture registry or context changed")}
            Ok(())
        })())).map_err(|_|"fixture authoritative registry unavailable")?
    }
    /// Only the actual test OS peer fixture consumes this. Bind exact
    /// signatures, immutable selected file, host scope/consent generation
    /// and IDs into the HMAC-transcript profile. No production path.
    pub(in crate::extensions::broker) fn fixture_identity(&self)->std::result::Result<PeerFixtureIdentity,&'static str>{
        if !self.context.requested.iter().map(String::as_str).eq(["subscribe_events","send_message","cancel_run"]){
            return Err("fixture capability mismatch");
        }
        let mut h=ring::digest::Context::new(&ring::digest::SHA256);
        h.update(b"GitEverything Synthetic V2 Companion Authorization V1\0");
        h.update(&self.proof.profile_sha);h.update(&self.proof.binding_sha);h.update(&self.proof.binary_sha);
        h.update(self.proof.selected.as_bytes());h.update(self.id.slot.as_bytes());h.update(&self.id.sequence.to_be_bytes());h.update(self.id.nonce.as_bytes());
        for id in [self.context.instance,self.context.connection,self.context.account,self.context.session,self.context.window_generation]{h.update(id.as_bytes());}
        let ctx=&self.context.scope.context;
        for value in [ctx.repository(),ctx.worktree().ok_or("fixture worktree missing")?,ctx.base(),ctx.head(),self.context.scope.package.digest()]{
            h.update(&(value.len() as u64).to_be_bytes());h.update(value.as_bytes());
        }
        h.update(&ctx.generation().to_be_bytes());
        Ok(PeerFixtureIdentity{provider:self.context.scope.provider,profile_id:hex(h.finish().as_ref()),
            version:self.proof.observation.adapter().provider_version.clone(),contribution:self.proof.observation.adapter().id.clone(),
            connection:self.context.connection.to_string(),account:self.context.account.to_string(),repository:ctx.repository().into(),
            worktree:ctx.worktree().ok_or("fixture worktree missing")?.into(),generation:format!("gen-{}",ctx.generation()),session:self.context.session.to_string(),
            #[cfg(feature="native-companion-fixture")] binary_sha:self.proof.binary_sha,
            #[cfg(feature="native-companion-fixture")] binary_device:self._lease.selected.file_stamp.volume,
            #[cfg(feature="native-companion-fixture")] binary_inode:u64::from_be_bytes(self._lease.selected.file_stamp.id[..8].try_into().map_err(|_|"fixture file identity invalid")?),
            #[cfg(feature="native-companion-fixture")] binary_len:self._lease.selected.file_stamp.bytes,
            #[cfg(feature="native-companion-fixture")] binding_sha:self.proof.binding_sha})
    }
}

pub(in crate::extensions::broker) mod adapter_transaction;
