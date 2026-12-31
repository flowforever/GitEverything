//! Actual singleton native curated host loop. Bounded typed native commands,
//! owner-generation maintenance and exact projection inbox delivery. No
//! renderer IPC, arbitrary provider callback, credentials or peer issuer.
#![allow(dead_code)]
use super::*;
use super::local_curated_actor::{LocalActorHandle,LocalCuratedHost,LocalLaunchPermit,LocalOwnerMaintenance,MaintenanceWake,OwnedLocalProcess,TrustedLocalLauncher};
use super::local_curated_projection::{NativeInboxAck,NativeInboxDelivery,NativeRendererDelivery,ProjectionBinding,ProjectionHandle,ProjectionSubscriptions,RendererProjectionAcknowledgement};
use super::super::super::super::host_context::HostContexts;
use crate::extensions::broker::{Broker,capability_registry::{AgentCapabilitySession,AgentCapabilityRequest,AgentCapabilityOffer,AgentCapabilityInvocation,AgentCapabilityOutput,AgentCapabilityDeliveryIntent,AgentCapabilityAcceptance,CatalogTool,NativeOperationApproval,NativeParticipantRegistration},harness_process::NativePeerDeadline};
use tokio::sync::{mpsc,oneshot};

const COMMAND_CAPACITY:usize=32;
type Reply<T>=oneshot::Sender<Result<T>>;
/// Only exact native supplied current context and immutable signed descriptor
/// references. Existing controller revalidates them before every operation;
/// none is deserialized or reconstructed from a renderer request.
#[derive(Clone,Copy)]
pub(super) struct NativeInputs<'a>{
    pub(super) window:&'a WebviewWindow,pub(super) current:&'a NativeContext,pub(super) store:&'a Store,
    pub(super) query:&'a DescriptorQuery<'a>,pub(super) artifacts:&'a Artifacts<'a>,
}
/// Private host command channel. Peers/consents/action receipts remain
/// affine and never cross renderer IPC. No generic closure or raw provider
/// command, callback, path, token, endpoint or approval flag.
pub(super) enum NativeCommand<'a,T:Read+Write>{
    LaunchPi{input:NativeInputs<'a>,permit:LocalLaunchPermit,reply:Reply<LocalActorHandle>},
    AttachLaunched{input:NativeInputs<'a>,actor:LocalActorHandle,consent:ExternalConsent,reply:Reply<()>},
    AttachExisting{input:NativeInputs<'a>,consent:ExternalConsent,peer:AdapterPacketReceiver<T>,
        transport:Uuid,provider_session:String,expires:Instant,deadline:NativePeerDeadline,reply:Reply<LocalActorHandle>},
    RequestSend{input:NativeInputs<'a>,actor:LocalActorHandle,message:String,reply:Reply<ActionId>},
    ConfirmSend{input:NativeInputs<'a>,actor:LocalActorHandle,action:ActionId,message:String,reply:Reply<Uuid>},
    RequestCancel{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,reply:Reply<ActionId>},
    ConfirmCancel{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,action:ActionId,reply:Reply<()>},
    Receive{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,reply:Reply<()>},
    OpenCapabilities{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,broker:&'a Broker,
        receipt:Box<NativeParticipantRegistration>,reply:Reply<Box<AgentCapabilitySession<'a>>>},
    CapabilityCatalog{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,session:Box<AgentCapabilitySession<'a>>,
        reply:oneshot::Sender<(Box<AgentCapabilitySession<'a>>,Result<Vec<CatalogTool>>)>},
    PrepareCapability{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,session:Box<AgentCapabilitySession<'a>>,request:Box<AgentCapabilityRequest>,
        reply:oneshot::Sender<(Box<AgentCapabilitySession<'a>>,Result<Box<AgentCapabilityOffer>>)>},
    BeginCapability{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,session:Box<AgentCapabilitySession<'a>>,offer:Box<AgentCapabilityOffer>,approval:Box<NativeOperationApproval>,
        reply:oneshot::Sender<(Box<AgentCapabilitySession<'a>>,Result<Box<AgentCapabilityInvocation<'a>>>)>},
    PollCapability{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,invocation:Box<AgentCapabilityInvocation<'a>>,
        reply:Reply<(Option<Box<AgentCapabilityInvocation<'a>>>,AgentCapabilityOutput<'a>)>},
    AuthorizeCapabilityOutput{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,intent:Box<AgentCapabilityDeliveryIntent>,reply:Reply<AgentCapabilityAcceptance>},
    Subscribe{input:NativeInputs<'a>,actor:LocalActorHandle,run:Uuid,reply:Reply<(ProjectionHandle,ProjectionBinding)>},
    PullNativeInbox{input:NativeInputs<'a>,subscription:ProjectionHandle,reply:Reply<Option<NativeInboxDelivery>>},
    AcknowledgeNativeInbox{input:NativeInputs<'a>,receipt:NativeInboxAck,reply:Reply<()>},
    PullRendererPacket{input:NativeInputs<'a>,subscription:ProjectionHandle,reply:Reply<Option<NativeRendererDelivery>>},
    AcknowledgeRendererPacket{input:NativeInputs<'a>,subscription:ProjectionHandle,receipt:RendererProjectionAcknowledgement,reply:Reply<()>},
    Unsubscribe{input:NativeInputs<'a>,subscription:ProjectionHandle,reply:Reply<()>},
    RequestResume{input:NativeInputs<'a>,actor:LocalActorHandle,reply:Reply<ActionId>},
    ConfirmFreshResume{input:NativeInputs<'a>,fresh:NativeInputs<'a>,actor:LocalActorHandle,action:ActionId,
        consent:ExternalConsent,peer:AdapterPacketReceiver<T>,transport:Uuid,expires:Instant,deadline:NativePeerDeadline,reply:Reply<()>},
    Close{input:NativeInputs<'a>,actor:LocalActorHandle,reply:Reply<()>},
}
pub(super) struct NativeCommandSender<'a,T:Read+Write>{inner:mpsc::Sender<NativeCommand<'a,T>>}
impl<'a,T:Read+Write> NativeCommandSender<'a,T>{
    /// Bounded admission, not a renderer-accessible sender. A refused
    /// command drops its affine inputs; never silently replay a native peer.
    pub(super) fn try_send(&self,command:NativeCommand<'a,T>)->Result<()>{
        match &command{
            NativeCommand::RequestSend{message,..}|NativeCommand::ConfirmSend{message,..} if !bounded_text(message,MAX_PROMPT)=>return Err(AdapterError::Limit),
            NativeCommand::AcknowledgeRendererPacket{receipt,..} if !receipt.is_bounded()=>return Err(AdapterError::Denied),
            NativeCommand::AttachExisting{input,provider_session,..}=>{
                let protocol=match input.current.scope.provider{Provider::Pi=>Protocol::Pi1120,Provider::OpenCode=>Protocol::OpenCode232V2,_=>return Err(AdapterError::Unsupported)};
                if !safe_session(provider_session,protocol){return Err(AdapterError::Denied);}
            }
            _=>{}
        }
        self.inner.try_send(command).map_err(|error|match error{mpsc::error::TrySendError::Full(_)=>AdapterError::Limit,mpsc::error::TrySendError::Closed(_)=>AdapterError::Closed})
    }
}
pub(super) fn native_channel<'a,T:Read+Write>()->(NativeCommandSender<'a,T>,mpsc::Receiver<NativeCommand<'a,T>>){
    let(inner,receiver)=mpsc::channel(COMMAND_CAPACITY);(NativeCommandSender{inner},receiver)
}

enum LoopWake<C>{Maintenance(MaintenanceWake),Command(Option<C>)}
async fn next_wake<C>(maintenance:&mut LocalOwnerMaintenance,commands:&mut mpsc::Receiver<C>,deadline:Option<Instant>)->LoopWake<C>{
    // Owner change/deadline wins over queued work when both are ready. The
    // exact current native generation is reread before each new command.
    tokio::select!{
        biased;
        wake=maintenance.wait(deadline)=>LoopWake::Maintenance(wake),
        command=commands.recv()=>LoopWake::Command(command),
    }
}
/// The only native host loop mints the existing singleton host/session
/// registry and singleton projection subscriptions. Actual production
/// peer/context/launcher issuers stay unavailable; no synthetic substitute.
pub(super) async fn run_native<'a,T:Read+Write,G:OwnedLocalProcess>(
    native_host:&HostContexts,mut commands:mpsc::Receiver<NativeCommand<'a,T>>,
    mut launcher:Option<&mut dyn TrustedLocalLauncher<T,G>>,
)->Result<()>{
    let mut host=LocalCuratedHost::<T,G>::new_native_host_once()?;
    let mut projections=ProjectionSubscriptions::new_native_once()?;
    let mut maintenance=LocalOwnerMaintenance::from_native_host(native_host);
    loop{
        if !maintenance.refresh(&mut host){projections.reconcile(&host,None);return Ok(());}
        projections.reconcile(&host,maintenance.current_generation());
        let deadline=host.next_pending_deadline();
        match next_wake(&mut maintenance,&mut commands,deadline).await{
            LoopWake::Maintenance(wake)=>{
                if !maintenance.apply(&mut host,wake){projections.reconcile(&host,None);return Ok(());}
                projections.reconcile(&host,maintenance.current_generation());
            }
            LoopWake::Command(None)=>{projections.reconcile(&host,None);return Ok(());}
            LoopWake::Command(Some(command))=>{
                // An owner close/reopen may occur between select and dispatch.
                // Actual controller checks owner again within every operation.
                if !maintenance.refresh(&mut host){projections.reconcile(&host,None);return Ok(());}
                projections.reconcile(&host,maintenance.current_generation());
                execute(native_host,&mut host,&mut projections,&mut launcher,command).await;
                // Never cancel an in-flight bounded native operation midway
                // and leave its protocol state ambiguous; its native peer
                // owns the absolute I/O deadline and internal owner checks.
                // At each completion immediately retire stale native owners.
                if !maintenance.refresh(&mut host){projections.reconcile(&host,None);return Ok(());}
                projections.reconcile(&host,maintenance.current_generation());
            }
        }
    }
}
fn orphan<T:Read+Write,G:OwnedLocalProcess,R>(host:&mut LocalCuratedHost<T,G>,input:NativeInputs<'_>,actor:LocalActorHandle,
    reply:Reply<R>,result:Result<R>){
    if let Err(Ok(_))=reply.send(result){host.retire_abandoned_reply(actor,input.current);}
}
async fn execute<T:Read+Write,G:OwnedLocalProcess>(native_host:&HostContexts,host:&mut LocalCuratedHost<T,G>,projections:&mut ProjectionSubscriptions,
    launcher:&mut Option<&mut dyn TrustedLocalLauncher<T,G>>,command:NativeCommand<'_,T>){
    match command{
        NativeCommand::LaunchPi{input,permit,reply}=>{
            let result=match launcher.as_deref_mut(){Some(launcher)=>host.launch_pi(input.window,input.current,permit,launcher),None=>Err(AdapterError::Unsupported)};
            if let Err(Ok(actor))=reply.send(result){host.retire_abandoned_reply(actor,input.current);}
        }
        NativeCommand::AttachLaunched{input,actor,consent,reply}=>{
            let result=host.attach_launched(actor,input.window,input.current,input.store,input.query,input.artifacts,consent);
            orphan(host,input,actor,reply,result);
        }
        NativeCommand::AttachExisting{input,consent,peer,transport,provider_session,expires,deadline,reply}=>{
            let result=host.attach_existing(input.window,input.current,input.store,input.query,input.artifacts,
                consent,peer,transport,provider_session,expires,deadline);
            if let Err(Ok(actor))=reply.send(result){host.retire_abandoned_reply(actor,input.current);}
        }
        NativeCommand::RequestSend{input,actor,message,reply}=>{
            let result=host.request_send(actor,input.window,input.current,input.store,input.query,input.artifacts,&message);
            orphan(host,input,actor,reply,result);
        }
        NativeCommand::ConfirmSend{input,actor,action,message,reply}=>{
            let result=host.send_confirmed(actor,input.window,input.current,input.store,input.query,input.artifacts,action,message).await;
            orphan(host,input,actor,reply,result);
        }
        NativeCommand::RequestCancel{input,actor,run,reply}=>{
            let result=host.request_cancel(actor,run,input.window,input.current,input.store,input.query,input.artifacts);
            orphan(host,input,actor,reply,result);
        }
        NativeCommand::ConfirmCancel{input,actor,run,action,reply}=>{
            let result=host.cancel_confirmed(actor,run,input.window,input.current,input.store,input.query,input.artifacts,action).await;
            orphan(host,input,actor,reply,result);
        }
        NativeCommand::Receive{input,actor,run,reply}=>{
            // A receive is only a native scheduler turn. The normalized
            // mailbox retains results even if the native poller disappears.
            let result=host.receive(actor,run,input.window,input.current,input.store,input.query,input.artifacts).await;
            let _=reply.send(result);
        }
        NativeCommand::OpenCapabilities{input,actor,run,broker,receipt,reply}=>{
            let result=host.open_agent_capabilities(actor,run,input.window,input.current,input.store,input.query,input.artifacts,native_host,broker,*receipt).map(Box::new);
            // A vanished native requester drops the returned session and its
            // grants/calls/subscriptions; it does not retire unrelated peers.
            let _=reply.send(result);
        }
        NativeCommand::CapabilityCatalog{input,actor,run,session,reply}=>{
            let result=host.fresh_capability_owner(actor,run,input.window,input.current,input.store,input.query,input.artifacts,native_host)
                .and_then(|owner|session.catalog(owner).map_err(|_|AdapterError::Denied));
            let _=reply.send((session,result));
        }
        NativeCommand::PrepareCapability{input,actor,run,session,request,reply}=>{
            let result=host.fresh_capability_owner(actor,run,input.window,input.current,input.store,input.query,input.artifacts,native_host)
                .and_then(|owner|session.prepare(owner,*request).map(Box::new).map_err(|_|AdapterError::Denied));
            let _=reply.send((session,result));
        }
        NativeCommand::BeginCapability{input,actor,run,session,offer,approval,reply}=>{
            let result=host.fresh_capability_owner(actor,run,input.window,input.current,input.store,input.query,input.artifacts,native_host)
                .and_then(|owner|session.begin(owner,*offer,*approval).map(Box::new).map_err(|_|AdapterError::Denied));
            let _=reply.send((session,result));
        }
        NativeCommand::PollCapability{input,actor,run,invocation,reply}=>{
            let result=host.fresh_capability_owner(actor,run,input.window,input.current,input.store,input.query,input.artifacts,native_host)
                .and_then(|owner|(*invocation).poll(owner).map(|(next,value)|(next.map(Box::new),value)).map_err(|_|AdapterError::Denied));
            let _=reply.send(result);
        }
        NativeCommand::AuthorizeCapabilityOutput{input,actor,run,intent,reply}=>{
            // Only an affine acceptance token crosses this queue. The actual
            // native recipient must consume its own still-live held value.
            let result=host.fresh_capability_owner(actor,run,input.window,input.current,input.store,input.query,input.artifacts,native_host)
                .and_then(|owner|(*intent).authorize(owner).map_err(|_|AdapterError::Denied));
            let _=reply.send(result);
        }
        NativeCommand::Subscribe{input,actor,run,reply}=>{
            let result=projections.subscribe(host,actor,run,input.window,input.current,input.store,input.query,input.artifacts);
            if let Err(Ok((subscription,_)))=reply.send(result){
                let _=projections.unsubscribe(host,subscription,input.window,input.current,input.store,input.query,input.artifacts);
            }
        }
        NativeCommand::PullNativeInbox{input,subscription,reply}=>{
            // No ack merely because an enqueue succeeded or caller vanished.
            // The selected native receiver accepts its affine delivery under
            // exact owner/window and returns a separate native inbox receipt.
            let result=projections.native_inbox(host,subscription,input.window,input.current,input.store,input.query,input.artifacts);
            let _=reply.send(result);
        }
        NativeCommand::AcknowledgeNativeInbox{input,receipt,reply}=>{
            let result=projections.acknowledge_inbox(host,receipt,input.window,input.current,input.store,input.query,input.artifacts);
            let _=reply.send(result);
        }
        NativeCommand::PullRendererPacket{input,subscription,reply}=>{
            // Affine holder must still be accepted by the exact live native
            // owner before targeted delivery. Sending/queueing is NOT an ack.
            let result=projections.renderer_packet(host,subscription,input.window,input.current,input.store,input.query,input.artifacts);
            let _=reply.send(result);
        }
        NativeCommand::AcknowledgeRendererPacket{input,subscription,receipt,reply}=>{
            // NativeInputs and subscription are host-owned; wire receipt only
            // identifies the exact pending frame, never owner authority.
            let result=projections.acknowledge_renderer(host,subscription,receipt,input.window,input.current,input.store,input.query,input.artifacts);
            let _=reply.send(result);
        }
        NativeCommand::Unsubscribe{input,subscription,reply}=>{
            let result=projections.unsubscribe(host,subscription,input.window,input.current,input.store,input.query,input.artifacts);
            let _=reply.send(result);
        }
        NativeCommand::RequestResume{input,actor,reply}=>{
            let result=host.request_resume(actor,input.window,input.current,input.store,input.query,input.artifacts);
            orphan(host,input,actor,reply,result);
        }
        NativeCommand::ConfirmFreshResume{input,fresh,actor,action,consent,peer,transport,expires,deadline,reply}=>{
            // Existing exact prior-own session and drained terminal are
            // mandatory; no new_session/switch_session, implicit reattach
            // or transport reuse. Fresh peer+consent are independently issued.
            if !std::ptr::eq(input.store,fresh.store)||input.current.window_generation!=fresh.current.window_generation||
                !verify_adapter_operation_window(fresh.window,fresh.current.window_generation,false){
                let _=reply.send(Err(AdapterError::Denied));return;
            }
            let result=host.resume_confirmed(actor,input.window,input.current,fresh.current,input.store,input.query,input.artifacts,
                fresh.query,fresh.artifacts,action,consent,peer,transport,expires,deadline);
            orphan(host,fresh,actor,reply,result);
        }
        NativeCommand::Close{input,actor,reply}=>{
            let result=host.close(actor,input.window,input.current,input.store,input.query,input.artifacts);
            let _=reply.send(result);
        }
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use tokio::sync::watch;
    #[tokio::test]
    async fn curated_native_loop_prioritizes_actual_owner_change_over_queued_command(){
        let first=new_id();let successor=new_id();let(sender,owner)=watch::channel(Some(first));
        let mut maintenance=LocalOwnerMaintenance::fixture_receiver(owner);
        let(tx,mut rx)=mpsc::channel(1);tx.send(1u8).await.unwrap();
        let _=sender.send_replace(None);let _=sender.send_replace(Some(successor));
        assert!(matches!(next_wake(&mut maintenance,&mut rx,None).await,LoopWake::Maintenance(MaintenanceWake::WindowChanged)));
        assert_eq!(maintenance.current_generation(),Some(successor));
        assert!(matches!(next_wake(&mut maintenance,&mut rx,None).await,LoopWake::Command(Some(1))));
    }
    #[tokio::test]
    async fn curated_native_loop_pending_deadline_and_closed_owner_wake_without_ui(){
        let(sender,owner)=watch::channel(Some(new_id()));
        let mut maintenance=LocalOwnerMaintenance::fixture_receiver(owner);
        let(_tx,mut rx)=mpsc::channel::<u8>(1);
        assert!(matches!(next_wake(&mut maintenance,&mut rx,Some(Instant::now())).await,LoopWake::Maintenance(MaintenanceWake::Deadline)));
        drop(sender);
        assert!(matches!(next_wake(&mut maintenance,&mut rx,None).await,LoopWake::Maintenance(MaintenanceWake::OwnerSourceClosed)));
        assert_eq!(maintenance.current_generation(),None);
    }
    #[tokio::test]
    async fn curated_native_loop_bounded_command_queue_and_closed_sender(){
        let(_sender,owner)=watch::channel(Some(new_id()));
        let mut maintenance=LocalOwnerMaintenance::fixture_receiver(owner);
        let(tx,mut rx)=mpsc::channel(COMMAND_CAPACITY);
        for n in 0..COMMAND_CAPACITY{assert!(tx.try_send(n).is_ok());}
        assert!(matches!(tx.try_send(COMMAND_CAPACITY),Err(mpsc::error::TrySendError::Full(_))));
        for n in 0..COMMAND_CAPACITY{assert!(matches!(next_wake(&mut maintenance,&mut rx,None).await,LoopWake::Command(Some(value)) if value==n));}
        drop(tx);assert!(matches!(next_wake(&mut maintenance,&mut rx,None).await,LoopWake::Command(None)));
    }
}
