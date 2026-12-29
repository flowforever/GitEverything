//! Serialized private Pi receipt ledger, not a provider, command dispatcher,
//! JSON parser or native authorization. Production owner/consent seals remain
//! uninhabited until exact provider account, executable and Node dependency
//! closure, exclusive transport and native user permission are established.
use super::{pi_observation::ObservedIdentity,VerifiedContext};
use uuid::Uuid;

#[derive(Clone,PartialEq,Eq)]
struct Binding{
    selection:ObservedIdentity,window:Uuid,instance:Uuid,connection:Uuid,
    provider_account:Uuid,session:Uuid,transport:Uuid,context:VerifiedContext,
}
impl Binding{
    fn valid(&self)->bool{
        self.selection.valid()&&self.context.worktree().is_some()&&self.context.generation()>0&&
            [self.window,self.instance,self.connection,self.provider_account,self.session,self.transport]
            .iter().all(|id|!id.is_nil())
    }
}
enum MissingNativeAuthority{}
enum ExclusiveOwner{
    #[allow(dead_code)] Production(MissingNativeAuthority),
    #[cfg(test)] FixedSynthetic,
}
enum NativeConsent{
    #[allow(dead_code)] Production(MissingNativeAuthority),
    #[cfg(test)] FixedSynthetic,
}
struct IdleOwnerReceipt{binding:Binding,sequence:u64,_owner:ExclusiveOwner}
struct PromptPermit{binding:Binding,prompt_digest:[u8;32],_consent:NativeConsent}
struct AbortPermit{binding:Binding,run:RunKey,_consent:NativeConsent}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Denied,Closed,Conflict,Stale,InvalidSequence,QueueUncertain,State}
type Result<T>=std::result::Result<T,Error>;
#[derive(Clone,Copy,PartialEq,Eq)]
struct RunKey{run:Uuid,command:Uuid,prompt_digest:[u8;32]}
#[derive(Clone,Copy,PartialEq,Eq)]
struct AbortKey{run:RunKey,command:Uuid}
// Actual Pi v1.12.0 final assistant stopReason, reconciled by the
// authenticated adapter with its terminal message and agent_end (no retry).
// Intermediate toolUse is intentionally not a representable terminal reason.
#[derive(Clone,Copy,PartialEq,Eq)]
enum FinalAssistant{Stop,Error,Aborted}
#[derive(Clone,Copy,PartialEq,Eq)]
enum Event{
    PromptAck{run:RunKey},AgentStart{run:RunKey},AgentEnd{run:RunKey,final_assistant:FinalAssistant},Settled{run:RunKey,aborted:bool},
    AbortAck{abort:AbortKey},
    // Actual same-session idle + independently observed empty queue, not
    // absence of queue_update, no cached status or caller boolean.
    IdleEmpty{run:RunKey},QueueUnknownOrNonempty{run:RunKey},
}
struct Receipt<'a>{binding:&'a Binding,sequence:u64,event:Event}
struct Run{
    key:RunKey,prompt_ack:bool,started:bool,ended:Option<FinalAssistant>,settled:Option<bool>,idle_empty:bool,
    abort:Option<(AbortKey,bool)>,
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Terminal{Completed,Failed,Cancelled}
enum State{Ready,Running(Run),Taken,Retired}
struct Session{binding:Binding,sequence:u64,state:State}
impl Session{
    // The future exclusive authenticated owner must mint an actual same-
    // session idle-empty observation. No wire/renderer constructor exists.
    fn bind(receipt:IdleOwnerReceipt)->Result<Self>{
        if !receipt.binding.valid()||receipt.sequence==0{return Err(Error::Denied)}
        Ok(Self{binding:receipt.binding,sequence:receipt.sequence,state:State::Ready})
    }
    fn require(&self,b:&Binding)->Result<()>{
        if b!=&self.binding{return Err(Error::Denied)}
        if matches!(self.state,State::Retired){return Err(Error::Closed)}
        Ok(())
    }
    fn begin_prompt(&mut self,permit:PromptPermit)->Result<RunKey>{
        self.require(&permit.binding)?;
        if permit.prompt_digest==[0;32]{return Err(Error::Denied)}
        if !matches!(self.state,State::Ready){return Err(Error::Conflict)}
        let key=RunKey{run:Uuid::new_v4(),command:Uuid::new_v4(),prompt_digest:permit.prompt_digest};
        self.state=State::Running(Run{key,prompt_ack:false,started:false,ended:None,settled:None,
            idle_empty:false,abort:None});Ok(key)
    }
    // Local abort intent is not terminal. No clear_queue or unconditional
    // queue mutation: Pi has no exact expected-revision conditional clear.
    fn begin_abort(&mut self,permit:AbortPermit)->Result<AbortKey>{
        self.require(&permit.binding)?;
        let State::Running(r)=&mut self.state else{return Err(Error::State)};
        if r.key!=permit.run{return Err(Error::Stale)}
        if !r.prompt_ack||!r.started||r.ended.is_some()||r.abort.is_some(){return Err(Error::State)}
        let abort=AbortKey{run:r.key,command:Uuid::new_v4()};r.abort=Some((abort,false));Ok(abort)
    }
    fn observe(&mut self,receipt:Receipt<'_>)->Result<()>{
        self.require(receipt.binding)?;
        let State::Running(r)=&mut self.state else{return Err(Error::State)};
        let key=match receipt.event{
            Event::PromptAck{run}|Event::AgentStart{run}|Event::AgentEnd{run,..}|Event::Settled{run,..}|
            Event::IdleEmpty{run}|Event::QueueUnknownOrNonempty{run}=>run,
            Event::AbortAck{abort}=>abort.run,
        };
        // A foreign binding, run or abort command never retires a successor.
        if key!=r.key{return Err(Error::Stale)}
        if let Event::AbortAck{abort}=receipt.event{
            if r.abort.is_none_or(|(expected,_)|expected!=abort){return Err(Error::Stale)}
        }
        if receipt.sequence<=self.sequence{return Err(Error::InvalidSequence)}
        if self.sequence.checked_add(1)!=Some(receipt.sequence){
            self.state=State::Retired;return Err(Error::InvalidSequence)
        }
        if matches!(receipt.event,Event::QueueUnknownOrNonempty{..}){
            self.state=State::Retired;return Err(Error::QueueUncertain)
        }
        let valid=match receipt.event{
            Event::PromptAck{..} if !r.prompt_ack=>{r.prompt_ack=true;true},
            Event::AgentStart{..} if !r.started=>{r.started=true;true},
            Event::AgentEnd{final_assistant,..} if r.started&&r.ended.is_none()=>{
                r.ended=Some(final_assistant);true
            },
            Event::Settled{aborted,..} if r.ended.is_some()&&r.settled.is_none()
                &&aborted==r.abort.is_some()
                &&(r.ended==Some(FinalAssistant::Aborted))==aborted=>{
                r.settled=Some(aborted);true
            },
            Event::IdleEmpty{..} if r.ended.is_some()&&r.settled.is_some()&&!r.idle_empty=>{r.idle_empty=true;true},
            Event::AbortAck{..} if r.abort.is_some_and(|(_,ack)|!ack)=>{
                r.abort.as_mut().expect("checked").1=true;true
            },
            _=>false,
        };
        if !valid{self.state=State::Retired;return Err(Error::State)}
        self.sequence=receipt.sequence;Ok(())
    }
    fn take_terminal(&mut self,b:&Binding,key:RunKey)->Result<Terminal>{
        self.require(b)?;
        let State::Running(r)=&self.state else{return Err(Error::State)};
        if r.key!=key{return Err(Error::Stale)}
        if !(r.prompt_ack&&r.started&&r.idle_empty){return Err(Error::State)}
        // Acknowledged abort is not proof of aborted terminal settlement.
        // Failed assistant completion cannot be reported as successful.
        let outcome=match (r.ended,r.settled,r.abort){
            (Some(FinalAssistant::Stop),Some(false),None)=>Terminal::Completed,
            (Some(FinalAssistant::Error),Some(false),None)=>Terminal::Failed,
            (Some(FinalAssistant::Aborted),Some(true),Some((_,true)))=>Terminal::Cancelled,
            _=>return Err(Error::State),
        };
        self.state=State::Taken;Ok(outcome)
    }
    // No successor grant, fake abort, queue-clear or terminal receipt.
    fn retire(&mut self){self.state=State::Retired;}
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::harness_selection::{pi_observation::ObservedExecutable,tests::write_fixture};
    fn fixture()->(tempfile::TempDir,Binding,Session){
        let tmp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(tmp.path()).unwrap();
        let path=root.join("pi-fixture");write_fixture(&path,b"opaque synthetic observation");
        let selected=ObservedExecutable::capture(&path).unwrap();
        let b=Binding{selection:selected.identity(),window:Uuid::new_v4(),instance:Uuid::new_v4(),
            connection:Uuid::new_v4(),provider_account:Uuid::new_v4(),session:Uuid::new_v4(),transport:Uuid::new_v4(),
            context:VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap()};
        let s=Session::bind(IdleOwnerReceipt{binding:b.clone(),sequence:1,_owner:ExclusiveOwner::FixedSynthetic}).unwrap();
        (tmp,b,s)
    }
    fn prompt(b:&Binding)->PromptPermit{PromptPermit{binding:b.clone(),prompt_digest:[1;32],_consent:NativeConsent::FixedSynthetic}}
    fn abort(b:&Binding,run:RunKey)->AbortPermit{AbortPermit{binding:b.clone(),run,_consent:NativeConsent::FixedSynthetic}}
    fn event(s:&mut Session,b:&Binding,e:Event)->Result<()>{
        let sequence=s.sequence+1;s.observe(Receipt{binding:b,sequence,event:e})
    }
    fn started(s:&mut Session,b:&Binding)->RunKey{
        let key=s.begin_prompt(prompt(b)).unwrap();
        event(s,b,Event::AgentStart{run:key}).unwrap();event(s,b,Event::PromptAck{run:key}).unwrap();key
    }
    fn settled(s:&mut Session,b:&Binding,key:RunKey){
        event(s,b,Event::AgentEnd{run:key,final_assistant:FinalAssistant::Aborted}).unwrap();event(s,b,Event::Settled{run:key,aborted:true}).unwrap();
        event(s,b,Event::IdleEmpty{run:key}).unwrap();
    }
    #[test]
    fn pi_receipt_abort_ack_is_not_terminal_both_orders_need_same_session_idle(){
        for ack_first in [true,false]{
            let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);let abort=s.begin_abort(abort(&b,run)).unwrap();
            if ack_first{
                event(&mut s,&b,Event::AbortAck{abort}).unwrap();assert_eq!(s.take_terminal(&b,run),Err(Error::State));
                settled(&mut s,&b,run);
            }else{
                settled(&mut s,&b,run);assert_eq!(s.take_terminal(&b,run),Err(Error::State));
                event(&mut s,&b,Event::AbortAck{abort}).unwrap();
            }
            assert_eq!(s.take_terminal(&b,run),Ok(Terminal::Cancelled));assert_eq!(s.take_terminal(&b,run),Err(Error::State));
        }
    }
    #[test]
    fn pi_receipt_foreign_identity_run_abort_and_duplicate_never_advance(){
        let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);let abort=s.begin_abort(abort(&b,run)).unwrap();
        for field in 0..12{
            let mut foreign=b.clone();match field{
                0=>foreign.provider_account=Uuid::new_v4(),1=>foreign.session=Uuid::new_v4(),
                2=>foreign.transport=Uuid::new_v4(),3=>foreign.connection=Uuid::new_v4(),
                4=>foreign.window=Uuid::new_v4(),5=>foreign.instance=Uuid::new_v4(),
                6=>foreign.context=VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"a".repeat(40),2).unwrap(),
                7=>foreign.context=VerifiedContext::verified("repo".into(),Some("foreign-worktree".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap(),
                8=>foreign.context=VerifiedContext::verified("foreign-repo".into(),Some("worktree".into()),None,"a".repeat(40),"a".repeat(40),1).unwrap(),
                9=>foreign.context=VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"b".repeat(40),"a".repeat(40),1).unwrap(),
                10=>foreign.context=VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap(),
                _=>foreign.context=VerifiedContext::verified("repo".into(),Some("worktree".into()),Some("foreign-mr".into()),"a".repeat(40),"a".repeat(40),1).unwrap()}
            assert_eq!(event(&mut s,&foreign,Event::AbortAck{abort}),Err(Error::Denied));
        }
        let mut other=abort;other.command=Uuid::new_v4();
        assert_eq!(event(&mut s,&b,Event::AbortAck{abort:other}),Err(Error::Stale));
        let mut old=run;old.run=Uuid::new_v4();
        assert_eq!(event(&mut s,&b,Event::AgentEnd{run:old,final_assistant:FinalAssistant::Stop}),Err(Error::Stale));
        event(&mut s,&b,Event::AbortAck{abort}).unwrap();
        let sequence=s.sequence;assert_eq!(s.observe(Receipt{binding:&b,sequence,event:Event::AbortAck{abort}}),Err(Error::InvalidSequence));
        settled(&mut s,&b,run);assert_eq!(s.take_terminal(&b,run),Ok(Terminal::Cancelled));
    }
    #[test]
    fn pi_receipt_natural_terminal_requires_started_ack_settled_and_idle(){
        let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);
        event(&mut s,&b,Event::AgentEnd{run,final_assistant:FinalAssistant::Stop}).unwrap();assert_eq!(s.take_terminal(&b,run),Err(Error::State));
        event(&mut s,&b,Event::Settled{run,aborted:false}).unwrap();assert_eq!(s.take_terminal(&b,run),Err(Error::State));
        event(&mut s,&b,Event::IdleEmpty{run}).unwrap();assert_eq!(s.take_terminal(&b,run),Ok(Terminal::Completed));
        assert_eq!(s.begin_prompt(prompt(&b)).err(),Some(Error::Conflict));
    }
    #[test]
    fn pi_receipt_unknown_queue_gap_and_revocation_retire_without_terminal(){
        for mode in 0..3{
            let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);
            if mode==0{assert_eq!(event(&mut s,&b,Event::QueueUnknownOrNonempty{run}),Err(Error::QueueUncertain));}
            else if mode==1{let seq=s.sequence+2;assert_eq!(s.observe(Receipt{binding:&b,sequence:seq,event:Event::AgentEnd{run,final_assistant:FinalAssistant::Stop}}),Err(Error::InvalidSequence));}
            else{s.retire();}
            assert_eq!(s.begin_abort(abort(&b,run)).err(),Some(Error::Closed));
            assert_eq!(s.take_terminal(&b,run),Err(Error::Closed));
        }
    }
    #[test]
    fn pi_receipt_mismatched_actual_settlement_never_falsely_completes_or_cancels(){
        for (request_abort,final_assistant,observed_aborted) in [
            (false,FinalAssistant::Aborted,true),
            (false,FinalAssistant::Stop,true),
            (false,FinalAssistant::Aborted,false),
            (true,FinalAssistant::Stop,false),
            (true,FinalAssistant::Stop,true),
            (true,FinalAssistant::Error,true),
            (true,FinalAssistant::Aborted,false),
        ]{
            let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);
            if request_abort{
                let abort=s.begin_abort(abort(&b,run)).unwrap();
                event(&mut s,&b,Event::AbortAck{abort}).unwrap();
            }
            event(&mut s,&b,Event::AgentEnd{run,final_assistant}).unwrap();
            assert_eq!(event(&mut s,&b,Event::Settled{run,aborted:observed_aborted}),Err(Error::State));
            assert_eq!(s.take_terminal(&b,run),Err(Error::Closed));
            assert_eq!(event(&mut s,&b,Event::IdleEmpty{run}),Err(Error::Closed));
        }
        let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);
        event(&mut s,&b,Event::AgentEnd{run,final_assistant:FinalAssistant::Error}).unwrap();
        event(&mut s,&b,Event::Settled{run,aborted:false}).unwrap();
        event(&mut s,&b,Event::IdleEmpty{run}).unwrap();
        assert_eq!(s.take_terminal(&b,run),Ok(Terminal::Failed));
    }

    // Hand-authored synthetic Pi RPC field shapes only.
    // This exact test-only projection is not a production parser, a launcher,
    // a source of permission, nor acceptance of arbitrary JSON. These fixtures neither contain nor attest a captured Pi stream.
    fn synthetic_wire(raw:&[u8],expected:&str)->Vec<serde_json::Value>{
        use ring::digest::{digest,SHA256};
        let hash=digest(&SHA256,raw).as_ref().iter().map(|x|format!("{x:02x}")).collect::<String>();
        assert_eq!(hash,expected);assert!(raw.len()<65536&&raw.ends_with(b"\n"));
        std::str::from_utf8(raw).unwrap().split_terminator('\n')
            .map(|line|{assert!(line.len()<65536);serde_json::from_str(line).unwrap()}).collect()
    }
    fn synthetic_idle(row:&serde_json::Value,session:Uuid,count:u64){
        assert_eq!(row["type"],"response");assert_eq!(row["command"],"get_state");
        assert_eq!(row["success"],true);
        let data=&row["data"];
        assert_eq!(data["sessionId"],session.to_string());
        assert_eq!(data["isStreaming"],false);assert_eq!(data["isCompacting"],false);
        assert_eq!(data["pendingMessageCount"],0);assert_eq!(data["messageCount"],count);
    }
    fn synthetic_binding(first:&serde_json::Value)->(tempfile::TempDir,Binding,Session){
        let (tmp,mut b,_)=fixture();
        b.session=Uuid::parse_str(first["data"]["sessionId"].as_str().unwrap()).unwrap();
        synthetic_idle(first,b.session,0);assert!(first["data"].get("sessionFile").is_none());
        let s=Session::bind(IdleOwnerReceipt{binding:b.clone(),sequence:1,_owner:ExclusiveOwner::FixedSynthetic}).unwrap();
        (tmp,b,s)
    }
    #[test]
    fn pi_receipt_synthetic_wire_complete_cancel_denied_projection(){
        let cases=[
            ("complete",include_bytes!("pi_synthetic_wire/complete.jsonl").as_slice(),"438c9f4570abb55c9a9c86c0e4f08c9624762feff16ace73b7d8ac38a357b90b",Terminal::Completed),
            ("cancel",include_bytes!("pi_synthetic_wire/cancel.jsonl").as_slice(),"18fc2315dbe48dbd5d3c500b875d6ae4f8b694ae628f148159da832b5ebf1ad5",Terminal::Cancelled),
            ("denied",include_bytes!("pi_synthetic_wire/denied.jsonl").as_slice(),"defac87d5bb1f3c644508b28c14923601556051dc3247aa6c44eba224a88a4de",Terminal::Completed),
        ];
        for (name,raw,digest,terminal) in cases{
            let rows=synthetic_wire(raw,digest);
            let (_tmp,b,mut s)=synthetic_binding(&rows[0]);synthetic_idle(&rows[1],b.session,0);
            let run=s.begin_prompt(prompt(&b)).unwrap();
            let mut last_assistant=None;let mut abort_key=None;let mut saw_clear=false;let mut saw_empty_update=false;
            let mut denied_tool=false;let mut final_idle=false;
            for row in rows.iter().skip(2){
                let kind=row["type"].as_str().unwrap();
                match kind{
                    "response"=>match row["command"].as_str().unwrap(){
                        "prompt"=>{assert_eq!(row["id"],"synthetic-rpc-2");assert_eq!(row["success"],true);assert_eq!(row["data"]["disposition"],"started");event(&mut s,&b,Event::PromptAck{run}).unwrap();},
                        "clear_queue"=>{assert_eq!(name,"cancel");assert!(saw_empty_update);assert!(abort_key.is_some());assert_eq!(row["id"],"synthetic-rpc-3");assert_eq!(row["success"],true);assert_eq!(row["data"]["steering"],serde_json::json!([]));assert_eq!(row["data"]["followUp"],serde_json::json!([]));saw_clear=true;},
                        "abort"=>{assert_eq!(row["id"],"synthetic-rpc-4");assert_eq!(row["success"],true);assert!(saw_clear);event(&mut s,&b,Event::AbortAck{abort:abort_key.unwrap()}).unwrap();assert_eq!(s.take_terminal(&b,run),Err(Error::State));},
                        "get_state"=>{assert_eq!(row["id"],if name=="cancel"{"synthetic-rpc-5"}else{"synthetic-rpc-3"});synthetic_idle(row,b.session,match name {"cancel"=>2,"denied"=>4,_=>3});assert!(row["data"].get("sessionFile").is_none());event(&mut s,&b,Event::IdleEmpty{run}).unwrap();final_idle=true;},
                        other=>panic!("unexpected synthetic response {other}"),
                    },
                    "agent_start"=>event(&mut s,&b,Event::AgentStart{run}).unwrap(),
                    "message_update" if name=="cancel"&&row["assistantMessageEvent"]["type"]=="text_delta"&&row["assistantMessageEvent"]["delta"]=="synthetic checkpoint"=>{
                        assert!(abort_key.is_none());abort_key=Some(s.begin_abort(abort(&b,run)).unwrap());
                    },
                    "queue_update"=>{assert_eq!(name,"cancel");assert_eq!(row["steering"],serde_json::json!([]));assert_eq!(row["followUp"],serde_json::json!([]));saw_empty_update=true;},
                    "message_end" if row["message"]["role"]=="assistant"=>{
                        last_assistant=Some(row["message"]["stopReason"].as_str().unwrap());
                    },
                    "tool_execution_end" if name=="denied"=>{assert_eq!(row["toolName"],"write");assert_eq!(row["isError"],true);denied_tool=true;},
                    "agent_end"=>{
                        assert_eq!(row["willRetry"],false);
                        let final_assistant=match last_assistant.unwrap(){"stop"=>FinalAssistant::Stop,"error"=>FinalAssistant::Error,"aborted"=>FinalAssistant::Aborted,other=>panic!("nonterminal stop reason {other}")};
                        let messages=row["messages"].as_array().unwrap();
                        assert_eq!(messages.last().unwrap()["role"],"assistant");
                        assert_eq!(messages.last().unwrap()["stopReason"],last_assistant.unwrap());
                        event(&mut s,&b,Event::AgentEnd{run,final_assistant}).unwrap();
                        assert_eq!(s.take_terminal(&b,run),Err(Error::State));
                    },
                    "agent_settled"=>{
                        event(&mut s,&b,Event::Settled{run,aborted:row["aborted"].as_bool().unwrap()}).unwrap();
                        assert_eq!(s.take_terminal(&b,run),Err(Error::State));
                    },
                    _=>{}, // deliberately not a full protocol parser
                }
            }
            assert!(final_idle);assert_eq!(denied_tool,name=="denied");
            assert_eq!(s.take_terminal(&b,run),Ok(terminal));
            assert_eq!(s.take_terminal(&b,run),Err(Error::State));
            assert_eq!(s.begin_prompt(prompt(&b)).err(),Some(Error::Conflict));
        }
    }
    #[test]
    fn pi_receipt_synthetic_idle_abort_cannot_mint_terminal(){
        let rows=synthetic_wire(include_bytes!("pi_synthetic_wire/idle.jsonl"),"514449adbd6ad245f71b9baf9c100ed420c5bbbbb08d411db91abf4e92f94853");
        let (_tmp,b,mut s)=synthetic_binding(&rows[0]);
        assert_eq!(rows.len(),5);
        assert_eq!(rows[1]["type"],"queue_update");
        assert_eq!(rows[1]["steering"],serde_json::json!([]));assert_eq!(rows[1]["followUp"],serde_json::json!([]));
        assert_eq!(rows[2]["command"],"clear_queue");assert_eq!(rows[2]["success"],true);
        assert_eq!(rows[3]["command"],"abort");assert_eq!(rows[3]["success"],true);
        synthetic_idle(&rows[4],b.session,0);
        let fake=RunKey{run:Uuid::new_v4(),command:Uuid::new_v4(),prompt_digest:[1;32]};
        assert_eq!(s.begin_abort(abort(&b,fake)).err(),Some(Error::State));
        assert_eq!(s.take_terminal(&b,fake),Err(Error::State));
        s.retire();assert_eq!(s.begin_prompt(prompt(&b)).err(),Some(Error::Closed));
    }
    #[test]
    fn pi_receipt_synthetic_queue_and_session_switch_cannot_mint_owner(){
        let queue=synthetic_wire(include_bytes!("pi_synthetic_wire/queue.jsonl"),"199c7d4501b2297a68fe6e3fe538264002fc0171853f5bf81e801bd99b60e0bc");
        let (_tmp,b,mut s)=synthetic_binding(&queue[0]);synthetic_idle(&queue[1],b.session,0);
        let run=s.begin_prompt(prompt(&b)).unwrap();let mut denied=false;
        for row in queue.iter().skip(2){
            match row["type"].as_str().unwrap(){
                "response" if row["command"]=="prompt"=>{assert_eq!(row["data"]["disposition"],"started");event(&mut s,&b,Event::PromptAck{run}).unwrap();},
                "agent_start"=>event(&mut s,&b,Event::AgentStart{run}).unwrap(),
                "queue_update" if !row["steering"].as_array().unwrap().is_empty()||!row["followUp"].as_array().unwrap().is_empty()=>{
                    assert_eq!(event(&mut s,&b,Event::QueueUnknownOrNonempty{run}),Err(Error::QueueUncertain));denied=true;break;
                },
                _=>{}
            }
        }
        assert!(denied);
        assert_eq!(s.begin_abort(abort(&b,run)).err(),Some(Error::Closed));
        assert_eq!(s.take_terminal(&b,run),Err(Error::Closed));
        // The synthetic fixture later clears its queue, but that is NOT a
        // new Core grant. Even the later aborted settlement remains retired.
        assert!(queue.iter().any(|r|r["type"]=="agent_settled"&&r["aborted"]==true));
        assert_eq!(event(&mut s,&b,Event::Settled{run,aborted:true}),Err(Error::Closed));
        for (raw,digest) in [
            (include_bytes!("pi_synthetic_wire/session-first.jsonl").as_slice(),"1bd6198757524d4c9b51654f6ae421e912823240403085a1735a67f57ef52c79"),
            (include_bytes!("pi_synthetic_wire/session-second.jsonl").as_slice(),"837c64104b0107421b1f83b051693a66b673c15eb4fbf1afbad3df7765338b68"),
        ]{
            let rows=synthetic_wire(raw,digest);
            let (_tmp,b,mut s)=synthetic_binding(&rows[0]);
            let mut switches=0;let mut retired=false;
            for row in rows.iter().skip(1){
                if row["command"]=="switch_session"{assert_eq!(row["success"],true);assert_eq!(row["data"]["cancelled"],false);switches+=1;}
                if row["command"]=="get_state"{
                    let mut foreign=b.clone();foreign.session=Uuid::parse_str(row["data"]["sessionId"].as_str().unwrap()).unwrap();
                    synthetic_idle(row,foreign.session,1);
                    if foreign.session!=b.session{
                        assert_eq!(s.begin_prompt(prompt(&foreign)).err(),Some(Error::Denied));
                        if !retired{s.retire();retired=true;}
                    }else{
                        assert!(retired);assert_eq!(s.begin_prompt(prompt(&foreign)).err(),Some(Error::Closed));
                    }
                }
            }
            assert!(switches>0&&retired);
            // A reopened session file isn't proof of same transport or
            // account, and a disconnected owner cannot rebind or auto-start.
            assert_eq!(s.begin_prompt(prompt(&b)).err(),Some(Error::Closed));
        }
    }

}
