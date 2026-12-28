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
#[derive(Clone,Copy,PartialEq,Eq)]
enum Event{
    PromptAck{run:RunKey},AgentStart{run:RunKey},AgentEnd{run:RunKey},Settled{run:RunKey},
    AbortAck{abort:AbortKey},
    // Actual same-session idle + independently observed empty queue, not
    // absence of queue_update, no cached status or caller boolean.
    IdleEmpty{run:RunKey},QueueUnknownOrNonempty{run:RunKey},
}
struct Receipt<'a>{binding:&'a Binding,sequence:u64,event:Event}
struct Run{
    key:RunKey,prompt_ack:bool,started:bool,ended:bool,settled:bool,idle_empty:bool,
    abort:Option<(AbortKey,bool)>,
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Terminal{Completed,Cancelled}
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
        self.state=State::Running(Run{key,prompt_ack:false,started:false,ended:false,settled:false,
            idle_empty:false,abort:None});Ok(key)
    }
    // Local abort intent is not terminal. No clear_queue or unconditional
    // queue mutation: Pi has no exact expected-revision conditional clear.
    fn begin_abort(&mut self,permit:AbortPermit)->Result<AbortKey>{
        self.require(&permit.binding)?;
        let State::Running(r)=&mut self.state else{return Err(Error::State)};
        if r.key!=permit.run{return Err(Error::Stale)}
        if !r.prompt_ack||!r.started||r.ended||r.abort.is_some(){return Err(Error::State)}
        let abort=AbortKey{run:r.key,command:Uuid::new_v4()};r.abort=Some((abort,false));Ok(abort)
    }
    fn observe(&mut self,receipt:Receipt<'_>)->Result<()>{
        self.require(receipt.binding)?;
        let State::Running(r)=&mut self.state else{return Err(Error::State)};
        let key=match receipt.event{
            Event::PromptAck{run}|Event::AgentStart{run}|Event::AgentEnd{run}|Event::Settled{run}|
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
            Event::AgentEnd{..} if r.started&&!r.ended=>{r.ended=true;true},
            Event::Settled{..} if r.ended&&!r.settled=>{r.settled=true;true},
            Event::IdleEmpty{..} if r.ended&&r.settled&&!r.idle_empty=>{r.idle_empty=true;true},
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
        if !(r.prompt_ack&&r.started&&r.ended&&r.settled&&r.idle_empty){return Err(Error::State)}
        let outcome=match r.abort{None=>Terminal::Completed,Some((_,true))=>Terminal::Cancelled,
            Some((_,false))=>return Err(Error::State)};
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
        event(s,b,Event::AgentEnd{run:key}).unwrap();event(s,b,Event::Settled{run:key}).unwrap();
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
        for field in 0..7{
            let mut foreign=b.clone();match field{
                0=>foreign.provider_account=Uuid::new_v4(),1=>foreign.session=Uuid::new_v4(),
                2=>foreign.transport=Uuid::new_v4(),3=>foreign.connection=Uuid::new_v4(),
                4=>foreign.window=Uuid::new_v4(),5=>foreign.instance=Uuid::new_v4(),
                _=>foreign.context=VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"a".repeat(40),2).unwrap()}
            assert_eq!(event(&mut s,&foreign,Event::AbortAck{abort}),Err(Error::Denied));
        }
        let mut other=abort;other.command=Uuid::new_v4();
        assert_eq!(event(&mut s,&b,Event::AbortAck{abort:other}),Err(Error::Stale));
        let mut old=run;old.run=Uuid::new_v4();
        assert_eq!(event(&mut s,&b,Event::AgentEnd{run:old}),Err(Error::Stale));
        event(&mut s,&b,Event::AbortAck{abort}).unwrap();
        let sequence=s.sequence;assert_eq!(s.observe(Receipt{binding:&b,sequence,event:Event::AbortAck{abort}}),Err(Error::InvalidSequence));
        settled(&mut s,&b,run);assert_eq!(s.take_terminal(&b,run),Ok(Terminal::Cancelled));
    }
    #[test]
    fn pi_receipt_natural_terminal_requires_started_ack_settled_and_idle(){
        let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);
        event(&mut s,&b,Event::AgentEnd{run}).unwrap();assert_eq!(s.take_terminal(&b,run),Err(Error::State));
        event(&mut s,&b,Event::Settled{run}).unwrap();assert_eq!(s.take_terminal(&b,run),Err(Error::State));
        event(&mut s,&b,Event::IdleEmpty{run}).unwrap();assert_eq!(s.take_terminal(&b,run),Ok(Terminal::Completed));
        assert_eq!(s.begin_prompt(prompt(&b)).err(),Some(Error::Conflict));
    }
    #[test]
    fn pi_receipt_unknown_queue_gap_and_revocation_retire_without_terminal(){
        for mode in 0..3{
            let (_tmp,b,mut s)=fixture();let run=started(&mut s,&b);
            if mode==0{assert_eq!(event(&mut s,&b,Event::QueueUnknownOrNonempty{run}),Err(Error::QueueUncertain));}
            else if mode==1{let seq=s.sequence+2;assert_eq!(s.observe(Receipt{binding:&b,sequence:seq,event:Event::AgentEnd{run}}),Err(Error::InvalidSequence));}
            else{s.retire();}
            assert_eq!(s.begin_abort(abort(&b,run)).err(),Some(Error::Closed));
            assert_eq!(s.take_terminal(&b,run),Err(Error::Closed));
        }
    }
}
