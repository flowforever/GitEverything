//! Strict incremental receiver for pinned Pi RPC JSONL and OpenCode V2 SSE.
//! This module owns no process, socket, token, path discovery, or authority.
//! It consumes bytes only inside an already native-authenticated transaction.
//! Bounded supported text/tool observations carry no tool authority;
//! unknown tool/control/queue events retire, never silently skip or grant.
use super::{AdapterError,Result,Protocol,Event,Outcome,PiEnd,Machine,Binding,Envelope,sha,bounded_text,valid_message_id,ToolStatus,ToolCategory};
use serde::{Deserialize,de::{self,Visitor,SeqAccess,MapAccess}};
use serde_json::{Value,Map,Number};
use std::{fmt,collections::{HashSet,BTreeMap}};
use uuid::Uuid;
const MAX_FRAME:usize=64*1024;
const MAX_TOTAL:usize=4*1024*1024;
fn require(v:bool)->Result<()>{if v{Ok(())}else{Err(AdapterError::Protocol)}}
fn exact(v:&Value,keys:&[&str])->bool{v.as_object().is_some_and(|m|m.len()==keys.len()&&keys.iter().all(|k|m.contains_key(*k)))}
fn text<'a>(v:&'a Value,key:&str,max:usize)->Result<&'a str>{v.get(key).and_then(Value::as_str).filter(|s|bounded_text(s,max)).ok_or(AdapterError::Protocol)}
fn count(v:&Value,key:&str)->Result<u64>{v.get(key).and_then(Value::as_u64).ok_or(AdapterError::Protocol)}
fn uuid(v:&Value,key:&str)->Result<Uuid>{let raw=text(v,key,36)?;let id=Uuid::parse_str(raw).map_err(|_|AdapterError::Protocol)?;require(!id.is_nil()&&id.to_string()==raw)?;Ok(id)}
fn bool_value(v:&Value,key:&str)->Result<bool>{v.get(key).and_then(Value::as_bool).ok_or(AdapterError::Protocol)}

/// Deserialize without serde_json::Value's duplicate-key last-wins behavior.
/// Every nested map is unique-key checked, and the serde_json default
/// recursion bound plus record byte limit bounds all temporary values.
struct Unique(Value);
impl<'de> Deserialize<'de> for Unique{
    fn deserialize<D:de::Deserializer<'de>>(input:D)->std::result::Result<Self,D::Error>{
        struct V;
        impl<'de> Visitor<'de> for V{
            type Value=Unique;
            fn expecting(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{f.write_str("unique-key bounded JSON")}
            fn visit_bool<E:de::Error>(self,v:bool)->std::result::Result<Unique,E>{Ok(Unique(Value::Bool(v)))}
            fn visit_i64<E:de::Error>(self,v:i64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(Number::from(v))))}
            fn visit_u64<E:de::Error>(self,v:u64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(Number::from(v))))}
            fn visit_f64<E:de::Error>(self,v:f64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(Number::from_f64(v).ok_or_else(||E::custom("nonfinite"))?)))}
            fn visit_str<E:de::Error>(self,v:&str)->std::result::Result<Unique,E>{Ok(Unique(Value::String(v.to_owned())))}
            fn visit_string<E:de::Error>(self,v:String)->std::result::Result<Unique,E>{Ok(Unique(Value::String(v)))}
            fn visit_unit<E:de::Error>(self)->std::result::Result<Unique,E>{Ok(Unique(Value::Null))}
            fn visit_none<E:de::Error>(self)->std::result::Result<Unique,E>{Ok(Unique(Value::Null))}
            fn visit_seq<A:SeqAccess<'de>>(self,mut a:A)->std::result::Result<Unique,A::Error>{
                let mut out=Vec::new();while let Some(Unique(v))=a.next_element::<Unique>()?{out.push(v);}Ok(Unique(Value::Array(out)))
            }
            fn visit_map<A:MapAccess<'de>>(self,mut a:A)->std::result::Result<Unique,A::Error>{
                let mut out=Map::new();while let Some(k)=a.next_key::<String>()?{
                    if out.contains_key(&k){return Err(de::Error::custom("duplicate JSON key"))}
                    let Unique(v)=a.next_value::<Unique>()?;out.insert(k,v);
                }Ok(Unique(Value::Object(out)))
            }
        }
        input.deserialize_any(V)
    }
}
pub(super) fn parse_session_list_json(raw:&[u8])->Result<Value>{parse(raw)}
fn parse(raw:&[u8])->Result<Value>{
    require(!raw.is_empty()&&raw.len()<=MAX_FRAME)?;
    let Unique(v)=serde_json::from_slice::<Unique>(raw).map_err(|_|AdapterError::Protocol)?;
    require(v.is_object())?;Ok(v)
}
#[derive(Clone,Copy,PartialEq,Eq)]
enum Framing{PiJsonLines,OpenCodeSse}
struct Decoder{framing:Framing,line:Vec<u8>,sse:Vec<u8>,sse_lines:usize,total:usize,closed:bool}
impl Decoder{
    fn new(framing:Framing)->Self{Self{framing,line:Vec::new(),sse:Vec::new(),sse_lines:0,total:0,closed:false}}
    fn push(&mut self,chunk:&[u8])->Result<Vec<Value>>{
        if self.closed{return Err(AdapterError::Closed)}
        let result=self.push_inner(chunk);
        if result.is_err(){self.closed=true;self.line.clear();self.sse.clear();self.sse_lines=0;}
        result
    }
    fn push_inner(&mut self,chunk:&[u8])->Result<Vec<Value>>{
        self.total=self.total.checked_add(chunk.len()).filter(|n|*n<=MAX_TOTAL).ok_or(AdapterError::Limit)?;
        let mut out=Vec::new();
        for byte in chunk{
            if *byte!=b'\n'{
                if self.line.len()>MAX_FRAME{return Err(AdapterError::Limit)}
                self.line.push(*byte);continue
            }
            let mut line=std::mem::take(&mut self.line);
            if line.last()==Some(&b'\r'){line.pop();}
            require(line.len()<=MAX_FRAME&&!line.contains(&b'\r'))?;
            if self.framing==Framing::PiJsonLines{out.push(parse(&line)?);continue}
            if line.is_empty(){
                if self.sse_lines>0{out.push(parse(&self.sse)?);self.sse.clear();self.sse_lines=0;}
            }else if line.starts_with(b":"){
                // Comments are not provider events and never count as proof.
                std::str::from_utf8(&line).map_err(|_|AdapterError::Protocol)?;
            }else if let Some(mut data)=line.strip_prefix(b"data:"){
                if data.first()==Some(&b' '){data=&data[1..];}
                require(self.sse.len().checked_add(data.len()+1).is_some_and(|n|n<=MAX_FRAME))?;
                if self.sse_lines>0{self.sse.push(b'\n');}
                self.sse.extend_from_slice(data);self.sse_lines+=1;
            }else{return Err(AdapterError::Protocol)}
        }
        Ok(out)
    }
    fn finish(&mut self)->Result<()>{
        if self.closed||!self.line.is_empty()||self.sse_lines!=0{self.closed=true;return Err(AdapterError::Protocol)}
        self.closed=true;Ok(())
    }
}
fn canonical_hash(v:&Value)->[u8;32]{
    fn sort(v:&Value)->Value{match v{
        Value::Object(m)=>{let mut keys=m.keys().collect::<Vec<_>>();keys.sort();let mut out=Map::new();
            for k in keys{out.insert((*k).clone(),sort(m.get(k).expect("sorted existing key")));}Value::Object(out)},
        Value::Array(a)=>Value::Array(a.iter().map(sort).collect()),other=>other.clone()
    }}
    sha(&serde_json::to_vec(&sort(v)).expect("parsed JSON value"))
}
fn prompt_matches(message:&Value,digest:[u8;32])->bool{
    if message["role"]!="user"{return false}
    if let Some(s)=message["content"].as_str(){return bounded_text(s,4096)&&sha(s.as_bytes())==digest}
    let Some(a)=message["content"].as_array()else{return false};
    a.len()==1&&exact(&a[0],&["type","text"])&&a[0]["type"]=="text"&&
        a[0]["text"].as_str().is_some_and(|s|bounded_text(s,4096)&&sha(s.as_bytes())==digest)
}
/// Provider-reported metadata only. No API key, endpoint, model config,
/// transcript, or inferred bill. Per-assistant-response units remain distinct:
/// Pi reasoning is a subset of output; OpenCode reasoning is a separate sum.
#[derive(Clone,Debug,PartialEq,Eq)]
pub(super) struct ModelObservation{pub(super) provider:String,pub(super) requested:String,pub(super) response:Option<String>}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) enum ReasoningUnit{IncludedInOutput,Separate}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(super) struct UsageObservation{pub(super) input:u64,pub(super) output:u64,pub(super) cache_read:u64,pub(super) cache_write:u64,
    pub(super) reasoning:Option<u64>,pub(super) reasoning_unit:ReasoningUnit,pub(super) total:u64}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(super) struct AssistantMetadata{pub(super) message:[u8;32],pub(super) model:Option<ModelObservation>,pub(super) usage:Option<UsageObservation>}
fn metadata_id(v:&Value)->Option<String>{
    let s=v.as_str()?;if s.is_empty()||s.len()>256||!s.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b':'|b'/')){return None}
    Some(s.into())
}
fn bounded_count(v:&Value)->Option<u64>{v.as_u64().filter(|n|*n<=1_000_000_000_000)}
fn optional_count(v:&Value,key:&str)->Option<Option<u64>>{
    match v.get(key){Some(v)=>Some(Some(bounded_count(v)?)),None=>Some(None)}
}
fn pi_model(v:&Value)->Option<ModelObservation>{
    let response=match v.get("responseModel"){Some(v)=>Some(metadata_id(v)?),None=>None};
    Some(ModelObservation{provider:metadata_id(&v["provider"])?,requested:metadata_id(&v["model"])?,response})
}
fn pi_usage(v:&Value)->Option<UsageObservation>{
    if !allowed_fields(v,&["input","output","cacheRead","cacheWrite","totalTokens","cost"],&["cacheWrite1h","reasoning","imageOutput"]){return None}
    let input=bounded_count(&v["input"])?;let output=bounded_count(&v["output"])?;
    let cache_read=bounded_count(&v["cacheRead"])?;let cache_write=bounded_count(&v["cacheWrite"])?;
    let reasoning=optional_count(v,"reasoning")?;let cache1h=optional_count(v,"cacheWrite1h")?;let image=optional_count(v,"imageOutput")?;
    if reasoning.is_some_and(|n|n>output)||image.is_some_and(|n|n>output)||cache1h.is_some_and(|n|n>cache_write){return None}
    // totalTokens is the actual provider/Pi field. Do not recompute it from
    // stream updates or assume cache counters are disjoint across providers.
    Some(UsageObservation{input,output,cache_read,cache_write,reasoning,reasoning_unit:ReasoningUnit::IncludedInOutput,total:bounded_count(&v["totalTokens"])?})
}
fn opencode_model(v:&Value)->Option<ModelObservation>{
    if !allowed_fields(v,&["id","providerID"],&["variant"]){return None}
    if let Some(variant)=v.get("variant"){metadata_id(variant)?;}
    Some(ModelObservation{provider:metadata_id(&v["providerID"])?,requested:metadata_id(&v["id"])?,response:None})
}
fn opencode_usage(v:&Value)->Option<UsageObservation>{
    if !exact(v,&["input","output","reasoning","cache"])||!exact(&v["cache"],&["read","write"]){return None}
    let input=bounded_count(&v["input"])?;let output=bounded_count(&v["output"])?;let reasoning=bounded_count(&v["reasoning"])?;
    let cache_read=bounded_count(&v["cache"]["read"])?;let cache_write=bounded_count(&v["cache"]["write"])?;
    // Pinned TokenUsage.total explicitly sums these five separate fields.
    let total=input.checked_add(output)?.checked_add(reasoning)?.checked_add(cache_read)?.checked_add(cache_write)?;
    Some(UsageObservation{input,output,cache_read,cache_write,reasoning:Some(reasoning),reasoning_unit:ReasoningUnit::Separate,total})
}
fn pi_metadata(v:&Value)->AssistantMetadata{
    AssistantMetadata{message:canonical_hash(v),model:pi_model(v),usage:pi_usage(&v["usage"])}
}
fn opencode_metadata(v:&Value)->AssistantMetadata{
    AssistantMetadata{message:canonical_hash(v),model:opencode_model(&v["model"]),usage:opencode_usage(&v["tokens"])}
}
// Pi raw records lack run/session IDs. The exclusive authenticated pipe,
// exact prompt and before/after get_state bind the complete bounded run.
#[derive(Clone,Copy,PartialEq,Eq)]
enum CallPhase{Declaring,Declared,Running,Ended}
struct PiCall{id:String,name:String,raw:Vec<u8>,args:Option<[u8;32]>,phase:CallPhase,result:Option<[u8;32]>,result_message:Option<([u8;32],bool)>}
enum PiBlock{Text{data:Vec<u8>,closed:bool},Tool(PiCall)}
fn tool_id(s:&str)->bool{!s.is_empty()&&s.len()<=128&&s.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b':'))}
fn tool_event(id:&str,name:&str,status:ToolStatus)->Event{
    Event::Tool{id:sha(id.as_bytes()),category:ToolCategory::from_name(name),status,assistant_message_id:None}
}
fn pi_system_message(m:&Value)->bool{
    exact(m,&["role","content","sections","timestamp","toolsAdded"])&&m["role"]=="system"&&
        m["content"].as_str().is_some_and(|s|bounded_text(s,32768))&&
        m["sections"].as_object().is_some_and(|o|o.len()<=32&&o.values().all(|v|v.as_str().is_some_and(|s|bounded_text(s,32768))))&&
        m["timestamp"].as_u64().is_some()&&m["toolsAdded"].as_array().is_some_and(|a|a.len()<=64&&
            a.iter().all(|t|t.is_object()&&t["name"].as_str().is_some_and(tool_id)))
}
fn tool_result(v:&Value,error:bool)->[u8;32]{
    canonical_hash(&serde_json::json!({"content":v.get("content").filter(|v|!v.is_null()).cloned().unwrap_or_else(||serde_json::json!([])),
        "details":v.get("details").cloned().unwrap_or(Value::Null),"isError":error}))
}
struct PiIngress{
    prompt:Uuid,prompt_digest:[u8;32],session:String,
    abort:Option<Uuid>,get_state:Option<Uuid>,initial_count:u64,
    agent_started:bool,turn:bool,user:Option<[u8;32]>,user_ended:bool,
    system:Option<[u8;32]>,system_ended:bool,
    assistant_started:bool,assistant:Option<[u8;32]>,
    stream:Vec<u8>,end:Option<PiEnd>,turn_ended:bool,agent_ended:bool,settled:bool,
    turn_count:u8,tool_turn:bool,blocks:Vec<PiBlock>,seen_tools:HashSet<String>,messages:Vec<[u8;32]>,metadata:Vec<AssistantMetadata>,
}
impl PiIngress{
    fn new(prompt:Uuid,prompt_digest:[u8;32],session:String,initial_count:u64)->Result<Self>{
        require(!prompt.is_nil()&&prompt_digest!=[0;32]&&initial_count<=1_000_000)?;
        Ok(Self{prompt,prompt_digest,session,abort:None,get_state:None,initial_count,agent_started:false,turn:false,user:None,user_ended:false,
            system:None,system_ended:false,assistant_started:false,assistant:None,stream:Vec::new(),
            end:None,turn_ended:false,agent_ended:false,settled:false,turn_count:0,tool_turn:false,blocks:vec![],seen_tools:HashSet::new(),messages:vec![],metadata:vec![]})
    }
    fn response(&mut self,v:&Value)->Result<Option<Event>>{
        let command=text(v,"command",16)?;let request=uuid(v,"id")?;
        require(v["success"]==true)?;
        let e=match command{
            "prompt"=>{require(request==self.prompt&&exact(v,&["id","type","command","success","data"])&&exact(&v["data"],&["disposition"])&&v["data"]["disposition"]=="started")?;Event::PromptAck{request}},
            "abort"=>{require(self.abort==Some(request)&&exact(v,&["id","type","command","success"]))?;Event::AbortAck{request}},
            "get_state"=>{
                require(self.get_state==Some(request)&&self.settled&&exact(v,&["id","type","command","success","data"]))?;
                let d=&v["data"];
                let expected_count=self.initial_count.checked_add(self.messages.len() as u64).ok_or(AdapterError::Limit)?;
                require(d["sessionId"]==self.session&&d["isStreaming"]==false&&d["isCompacting"]==false&&
                    count(d,"pendingMessageCount")?==0&&count(d,"messageCount")?==expected_count)?;
                Event::PiIdle{request,is_streaming:false,is_compacting:false,pending:0}
            },_=>return Err(AdapterError::Unsupported)
        };Ok(Some(e))
    }
    fn call_mut(&mut self,id:&str)->Result<&mut PiCall>{
        self.blocks.iter_mut().find_map(|b|match b{PiBlock::Tool(c) if c.id==id=>Some(c),_=>None}).ok_or(AdapterError::Protocol)
    }
    fn record(&mut self,v:&Value)->Result<Option<Event>>{
        let kind=text(v,"type",64)?;
        if kind=="response"{return self.response(v)}
        require(!self.settled&&(kind=="agent_start"||self.agent_started)&&(!self.agent_ended||kind=="agent_settled"))?;
        let e=match kind{
            "agent_start"=>{require(exact(v,&["type"])&&!self.agent_started)?;self.agent_started=true;Some(Event::Started{})},
            "turn_start"=>{require(exact(v,&["type"])&&(!self.turn||(self.turn_ended&&self.tool_turn&&self.abort.is_none()))&&self.turn_count<8)?;
                self.turn_count+=1;self.turn=true;self.turn_ended=false;self.tool_turn=false;self.assistant_started=false;self.assistant=None;self.blocks.clear();None},
            "message_start"=>{
                require(exact(v,&["type","message"])&&self.turn&&!self.turn_ended)?;
                let m=&v["message"];let d=canonical_hash(m);
                match m["role"].as_str().ok_or(AdapterError::Protocol)?{
                    "system"=>{require(self.turn_count==1&&self.system.is_none()&&self.user.is_none()&&!self.assistant_started&&pi_system_message(m))?;self.system=Some(d);},
                    "user"=>{require(self.turn_count==1&&self.user.is_none()&&!self.assistant_started&&self.system.is_none_or(|_|self.system_ended)&&prompt_matches(m,self.prompt_digest))?;self.user=Some(d);},
                    "assistant"=>{require(self.user_ended&&!self.assistant_started)?;self.assistant_started=true;},
                    "toolResult"=>{
                        require(self.tool_turn&&self.assistant.is_some())?;
                        let c=self.call_mut(text(m,"toolCallId",128)?)?;
                        require(c.phase==CallPhase::Ended&&m["toolName"]==c.name&&c.result_message.is_none()&&c.result==Some(tool_result(m,bool_value(m,"isError")?)))?;
                        c.result_message=Some((d,false));
                    },_=>return Err(AdapterError::Unsupported)
                };None
            },
            "message_update"=>{
                require(exact(v,&["type","usage","assistantMessageEvent"])&&self.assistant_started&&self.assistant.is_none())?;
                let d=&v["assistantMessageEvent"];let i=usize::try_from(count(d,"contentIndex")?).map_err(|_|AdapterError::Limit)?;
                require(i<64)?;
                match text(d,"type",32)?{
                    "text_start"=>{require(exact(d,&["type","contentIndex"])&&i==self.blocks.len())?;self.blocks.push(PiBlock::Text{data:vec![],closed:false});None},
                    "text_delta"=>{
                        require(exact(d,&["type","contentIndex","delta"]))?;let delta=text(d,"delta",32768)?;
                        let Some(PiBlock::Text{data,closed:false})=self.blocks.get_mut(i)else{return Err(AdapterError::Protocol)};
                        require(self.stream.len().checked_add(delta.len()).is_some_and(|n|n<=64*1024))?;
                        data.extend_from_slice(delta.as_bytes());self.stream.extend_from_slice(delta.as_bytes());
                        Some(Event::Delta{assistant_message_id:None,text:delta.into()})
                    },
                    "text_end"=>{
                        require(exact(d,&["type","contentIndex","content"]))?;
                        let Some(PiBlock::Text{data,closed})=self.blocks.get_mut(i)else{return Err(AdapterError::Protocol)};
                        require(!*closed&&d["content"].as_str().is_some_and(|s|s.as_bytes()==data.as_slice()))?;*closed=true;None
                    },
                    "toolcall_start"=>{
                        let id=text(d,"id",128)?;let name=text(d,"toolName",128)?;
                        require(exact(d,&["type","contentIndex","id","toolName"])&&i==self.blocks.len()&&tool_id(id)&&tool_id(name)&&self.seen_tools.len()<64&&self.seen_tools.insert(id.into()))?;
                        self.blocks.push(PiBlock::Tool(PiCall{id:id.into(),name:name.into(),raw:vec![],args:None,phase:CallPhase::Declaring,result:None,result_message:None}));
                        Some(tool_event(id,name,ToolStatus::Declared))
                    },
                    "toolcall_delta"=>{
                        require(exact(d,&["type","contentIndex","delta"]))?;let delta=text(d,"delta",16384)?;
                        let Some(PiBlock::Tool(c))=self.blocks.get_mut(i)else{return Err(AdapterError::Protocol)};
                        require(c.phase==CallPhase::Declaring&&c.raw.len().checked_add(delta.len()).is_some_and(|n|n<=16384))?;
                        c.raw.extend_from_slice(delta.as_bytes());None
                    },
                    "toolcall_end"=>{
                        require(exact(d,&["type","contentIndex","toolCall"]))?;let t=&d["toolCall"];
                        let Some(PiBlock::Tool(c))=self.blocks.get_mut(i)else{return Err(AdapterError::Protocol)};
                        require(c.phase==CallPhase::Declaring&&t["type"]=="toolCall"&&t["id"]==c.id&&t["name"]==c.name&&t["arguments"].is_object()&&t.get("argumentsError").is_none())?;
                        let args=parse(&c.raw)?;require(canonical_hash(&args)==canonical_hash(&t["arguments"]))?;c.args=Some(canonical_hash(&args));c.raw.clear();c.phase=CallPhase::Declared;None
                    },_=>return Err(AdapterError::Unsupported)
                }
            },
            "message_end"=>{
                require(exact(v,&["type","message"])&&self.turn&&!self.turn_ended)?;
                let m=&v["message"];let d=canonical_hash(m);
                match m["role"].as_str().ok_or(AdapterError::Protocol)?{
                    "system"=>{require(self.system==Some(d)&&!self.system_ended&&self.user.is_none()&&pi_system_message(m))?;self.system_ended=true;},
                    "user"=>{require(self.user==Some(d)&&!self.user_ended&&!self.assistant_started&&prompt_matches(m,self.prompt_digest))?;self.user_ended=true;},
                    "toolResult"=>{
                        require(self.tool_turn&&self.assistant.is_some())?;
                        let c=self.call_mut(text(m,"toolCallId",128)?)?;
                        require(c.result_message==Some((d,false)))?;c.result_message=Some((d,true));
                    },
                    "assistant"=>{
                        require(self.assistant_started&&self.user_ended&&self.assistant.is_none())?;
                        let parts=m["content"].as_array().ok_or(AdapterError::Protocol)?;
                        require(!parts.is_empty()&&parts.len()==self.blocks.len())?;
                        let mut calls=0;
                        for (b,p) in self.blocks.iter().zip(parts){
                            match b{
                                PiBlock::Text{data,closed}=>require(*closed&&p["type"]=="text"&&p["text"].as_str().is_some_and(|s|s.as_bytes()==data.as_slice()))?,
                                PiBlock::Tool(c)=>{calls+=1;require(c.phase==CallPhase::Declared&&p["type"]=="toolCall"&&p["id"]==c.id&&p["name"]==c.name&&p["arguments"].is_object()&&c.args==Some(canonical_hash(&p["arguments"])))?;}
                            }
                        }
                        let reason=m["stopReason"].as_str().ok_or(AdapterError::Protocol)?;
                        self.tool_turn=reason=="toolUse";require(self.tool_turn==(calls>0))?;
                        self.end=match reason{"stop"=>Some(PiEnd::Stop),"error"=>Some(PiEnd::Error),"aborted"=>Some(PiEnd::Aborted),"toolUse"=>None,_=>return Err(AdapterError::Unsupported)};
                        self.assistant=Some(d);self.metadata.push(pi_metadata(m));
                    },_=>return Err(AdapterError::Unsupported)
                };self.messages.push(d);None
            },
            "tool_execution_start"|"tool_execution_update"|"tool_execution_end"=>{
                require(self.tool_turn&&self.assistant.is_some()&&!self.turn_ended)?;
                let c=self.call_mut(text(v,"toolCallId",128)?)?;require(v["toolName"]==c.name)?;
                let status=match kind{
                    "tool_execution_start"=>{require(exact(v,&["type","toolCallId","toolName","args"])&&c.phase==CallPhase::Declared&&v["args"].is_object()&&c.args==Some(canonical_hash(&v["args"])))?;c.phase=CallPhase::Running;ToolStatus::Running},
                    "tool_execution_update"=>{require(exact(v,&["type","toolCallId","toolName","args","partialResult"])&&c.phase==CallPhase::Running&&v["args"].is_object()&&c.args==Some(canonical_hash(&v["args"]))&&v["partialResult"].is_object())?;ToolStatus::Progress},
                    _=>{require((exact(v,&["type","toolCallId","toolName","result","isError"])||exact(v,&["type","toolCallId","toolName","result","isError","durationMs"]))&&c.phase==CallPhase::Running&&v["result"].is_object()&&v.get("durationMs").is_none_or(|v|v.as_f64().is_some_and(|n|n.is_finite()&&n>=0.0)))?;
                        let error=bool_value(v,"isError")?;c.result=Some(tool_result(&v["result"],error));c.phase=CallPhase::Ended;
                        if error{ToolStatus::Failed}else{ToolStatus::Completed}}
                };Some(tool_event(&c.id,&c.name,status))
            },
            "turn_end"=>{
                require(exact(v,&["type","message","toolResults"])&&!self.turn_ended&&self.assistant==Some(canonical_hash(&v["message"])))?;
                let results=v["toolResults"].as_array().ok_or(AdapterError::Protocol)?;
                let expected=self.blocks.iter().filter_map(|b|match b{PiBlock::Tool(c)=>Some(c),_=>None}).collect::<Vec<_>>();
                require(results.len()==expected.len())?;let mut seen=HashSet::new();
                for m in results{let id=text(m,"toolCallId",128)?;let c=expected.iter().find(|c|c.id==id).ok_or(AdapterError::Protocol)?;
                    require(seen.insert(id)&&c.phase==CallPhase::Ended&&c.result_message==Some((canonical_hash(m),true)))?;}
                self.turn_ended=true;None
            },
            "queue_update"=>{require(exact(v,&["type","steering","followUp"]))?;
                if v["steering"].as_array().is_some_and(Vec::is_empty)&&v["followUp"].as_array().is_some_and(Vec::is_empty){None}else{Some(Event::QueueUnknownOrNonempty{})}},
            "agent_end"=>{
                require(exact(v,&["type","messages","willRetry"])&&v["willRetry"]==false&&self.turn_ended&&!self.agent_ended&&!self.tool_turn)?;
                let observed=v["messages"].as_array().ok_or(AdapterError::Protocol)?.iter().map(canonical_hash).collect::<Vec<_>>();
                require(observed==self.messages)?;self.agent_ended=true;
                Some(Event::PiAssistantEnd{reason:self.end.ok_or(AdapterError::Protocol)?})
            },
            "agent_settled"=>{require(exact(v,&["type","aborted"])&&self.agent_ended)?;let aborted=bool_value(v,"aborted")?;
                require(aborted==self.abort.is_some()&&aborted==(self.end==Some(PiEnd::Aborted)))?;self.settled=true;Some(Event::PiSettled{aborted})},
            _=>return Err(AdapterError::Unsupported)
        };Ok(e)
    }
}

fn event_id(v:&str)->bool{v.starts_with("evt_")&&v.len()<=128&&v.len()>4&&v.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))}
fn outcome(value:&Value)->Result<Outcome>{match value.as_str(){
    Some("succeeded")=>Ok(Outcome::Completed),Some("failed")=>Ok(Outcome::Failed),
    Some("interrupted")=>Ok(Outcome::Cancelled),_=>Err(AdapterError::Protocol)
}}
fn version(kind:&str)->Option<u64>{match kind{
    "session.inbox.enqueued"|"session.inbox.delivered"|"session.execution.started"|
    "session.execution.succeeded"|"session.execution.failed"|"session.execution.interrupted"|
    "session.text.started"|"session.text.ended"|"session.tool.input.started"|"session.tool.called"=>Some(1),
    "session.tool.success"|"session.tool.failed"=>Some(2),_=>None
}}
/// Native OpenCode provider HTTP reply correlation. The separately owned
/// transport supplies request kind/id and response status; no caller method
/// or URL is accepted. Success requires actual session, assistant message,
/// active list and empty inbox readback after the matching terminal SSE.
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) enum ReplyKind{Prompt,Abort,Session,Assistant,Active,Inbox}
fn open_code_tool_event(id:&str,name:&str,status:ToolStatus,assistant:&str)->Event{
    Event::Tool{id:sha(id.as_bytes()),category:ToolCategory::from_name(name),status,assistant_message_id:Some(assistant.into())}
}
struct OpenCodeCall{name:String,status:ToolStatus,local_repo_ready:bool,local_repo_consumed:bool}
fn allowed_fields(v:&Value,required:&[&str],optional:&[&str])->bool{
    v.as_object().is_some_and(|m|required.iter().all(|k|m.contains_key(*k))&&m.keys().all(|k|required.contains(&k.as_str())||optional.contains(&k.as_str())))
}
struct OpenCodeIngress{
    prompt:Uuid,message_id:String,prompt_digest:[u8;32],session:String,directory:String,project:String,
    seen:HashSet<String>,cursor:Option<u64>,busy_at:Option<u64>,terminal:Option<Outcome>,
    assistant:Option<String>,stream:Vec<u8>,text_started:bool,text_ended:bool,abort:Option<Uuid>,
    readback:Option<(Uuid,ReplyKind)>,idle_checked:bool,prompt_ack:bool,abort_ack:bool,calls:BTreeMap<String,OpenCodeCall>,metadata:Option<AssistantMetadata>,
    user_local_repo_only:bool,
}
impl OpenCodeIngress{
    fn new(prompt:Uuid,message_id:String,prompt_digest:[u8;32],session:String,directory:String,project:String)->Result<Self>{
        require(!prompt.is_nil()&&valid_message_id(&message_id)&&prompt_digest!=[0;32]&&bounded_text(&directory,4096)&&
            bounded_text(&project,128)&&project.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-')))?;
        Ok(Self{prompt,message_id,prompt_digest,session,directory,project,seen:HashSet::new(),cursor:None,busy_at:None,
            terminal:None,assistant:None,stream:Vec::new(),text_started:false,text_ended:false,abort:None,readback:None,idle_checked:false,prompt_ack:false,abort_ack:false,calls:BTreeMap::new(),metadata:None,user_local_repo_only:false})
    }
    fn record(&mut self,r:&Value)->Result<Option<Event>>{
        let kind=text(r,"type",64)?;let id=text(r,"id",128)?;let created=count(r,"created")?;
        require(self.terminal.is_none()&&event_id(id)&&self.seen.len()<512&&self.seen.insert(id.into()))?;
        let d=&r["data"];require(d.is_object()&&d["sessionID"]==self.session&&exact(&r["location"],&["directory"])&&r["location"]["directory"]==self.directory)?;
        if let Some(v)=version(kind){
            let cursor=&r["durable"];let seq=count(cursor,"seq")?;
            require(exact(r,&["id","created","type","data","location","durable"])&&exact(cursor,&["aggregateID","seq","version"])&&
                cursor["aggregateID"]==self.session&&count(cursor,"version")?==v&&self.cursor.is_none_or(|old|seq>old))?;
            self.cursor=Some(seq);
        }else{
            require(kind=="session.text.delta"&&exact(r,&["id","created","type","data","location"]))?;
        }
        let e=match kind{
            "session.inbox.enqueued"=>{
                let item=&d["item"];let payload=&item["payload"];
                require(exact(d,&["sessionID","inboxID","item"])&&d["inboxID"]==self.message_id&&
                    exact(item,&["type","payload","delivery"])&&item["type"]=="user"&&item["delivery"]=="steer"&&
                    exact(payload,&["text"])&&sha(text(payload,"text",32768)?.as_bytes())==self.prompt_digest)?;
                Event::OpenCodeEnqueued{message_id:self.message_id.clone()}
            },
            "session.inbox.delivered"=>{
                require(exact(d,&["sessionID","inboxID"])&&d["inboxID"]==self.message_id)?;
                Event::OpenCodeDelivered{message_id:self.message_id.clone()}
            },
            "session.execution.started"=>{
                require(exact(d,&["sessionID"])&&self.busy_at.is_none())?;self.busy_at=Some(created);Event::Started{}
            },
            "session.text.started"=>{
                require(exact(d,&["sessionID","assistantMessageID","ordinal"])&&count(d,"ordinal")?==0&&!self.text_started)?;
                let id=text(d,"assistantMessageID",128)?;
                require(valid_message_id(id)&&id!=self.message_id&&self.assistant.as_deref().is_none_or(|old|old==id))?;self.assistant=Some(id.into());self.text_started=true;
                Event::OpenCodeTextStart{assistant_message_id:id.into()}
            },
            "session.text.delta"=>{
                require(exact(d,&["sessionID","assistantMessageID","ordinal","delta"])&&count(d,"ordinal")?==0&&self.text_started&&!self.text_ended)?;
                let id=text(d,"assistantMessageID",128)?;
                require(self.assistant.as_deref()==Some(id))?;let delta=text(d,"delta",32768)?;
                require(self.stream.len().checked_add(delta.len()).is_some_and(|n|n<=64*1024))?;
                self.stream.extend_from_slice(delta.as_bytes());
                Event::Delta{assistant_message_id:Some(id.into()),text:delta.into()}
            },
            "session.text.ended"=>{
                require(exact(d,&["sessionID","assistantMessageID","ordinal","text"])&&count(d,"ordinal")?==0&&self.text_started&&!self.text_ended)?;
                let id=text(d,"assistantMessageID",128)?;
                require(self.assistant.as_deref()==Some(id)&&d["text"].as_str().is_some_and(|s|s.as_bytes()==self.stream.as_slice()))?;
                self.text_ended=true;Event::OpenCodeTextEnd{assistant_message_id:id.into(),assistant_sha256:sha(&self.stream)}
            },
            "session.tool.input.started"|"session.tool.called"|"session.tool.success"|"session.tool.failed"=>{
                // First valid tool declaration OR text start binds the
                // same distinct assistant. Later IDs never replace it.
                let assistant=text(d,"assistantMessageID",128)?;
                require(self.busy_at.is_some()&&valid_message_id(assistant)&&assistant!=self.message_id&&self.assistant.as_deref().is_none_or(|old|old==assistant))?;
                let id=text(d,"id",128)?;require(tool_id(id))?;
                match kind{
                    "session.tool.input.started"=>{
                        let name=text(d,"name",128)?;
                        require(exact(d,&["sessionID","assistantMessageID","id","name"])&&tool_id(name)&&self.calls.len()<64&&!self.calls.contains_key(id))?;
                        if self.user_local_repo_only{require(name=="giteverything_repo_context")?;}
                        self.calls.insert(id.into(),OpenCodeCall{name:name.into(),status:ToolStatus::Declared,local_repo_ready:false,local_repo_consumed:false});
                        self.assistant=Some(assistant.into());open_code_tool_event(id,name,ToolStatus::Declared,assistant)
                    },
                    _=>{
                        let c=self.calls.get_mut(id).ok_or(AdapterError::Protocol)?;
                        let status=match kind{
                            "session.tool.called"=>{require(allowed_fields(d,&["sessionID","assistantMessageID","id","input","executed"],&["native"])&&c.status==ToolStatus::Declared&&d["input"].is_object()&&d["executed"].is_boolean())?;
                                if self.user_local_repo_only{require(c.name=="giteverything_repo_context"&&exact(&d["input"],&[])&&d["executed"]==false)?;c.local_repo_ready=true;}
                                ToolStatus::Running},
                            "session.tool.success"=>{require(allowed_fields(d,&["sessionID","assistantMessageID","id","content","executed"],&["metadata","native"])&&c.status==ToolStatus::Running&&d["content"].as_array().is_some_and(|v|!v.is_empty())&&d["executed"].is_boolean())?;ToolStatus::Completed},
                            _=>{require(allowed_fields(d,&["sessionID","assistantMessageID","id","error","executed"],&["content","metadata","native"])&&c.status==ToolStatus::Running&&d["error"].is_object()&&d["executed"].is_boolean())?;ToolStatus::Failed}
                        };c.status=status;open_code_tool_event(id,&c.name,status,assistant)
                    }
                }
            },
            "session.execution.succeeded"|"session.execution.failed"|"session.execution.interrupted"=>{
                let status=match kind{
                    "session.execution.succeeded"=>{require(exact(d,&["sessionID"])&&self.text_ended&&self.calls.values().all(|c|matches!(c.status,ToolStatus::Completed|ToolStatus::Failed)))?;Outcome::Completed},
                    "session.execution.failed"=>{require(exact(d,&["sessionID","error"])&&d["error"].is_object())?;Outcome::Failed},
                    _=>{require(exact(d,&["sessionID","reason"])&&d["reason"]=="user"&&self.abort.is_some())?;Outcome::Cancelled},
                };
                self.terminal=Some(status);Event::OpenCodeExecutionEnd{outcome:status}
            },
            // Unknown/control events fail closed, no fake terminal.
            _=>return Err(AdapterError::Unsupported),
        };
        Ok(Some(e))
    }
    fn reply(&mut self,kind:ReplyKind,request:Uuid,status:u16,raw:&[u8])->Result<Option<Event>>{
        require(status==200)?;let v=parse(raw)?;let d=&v["data"];
        match kind{
            ReplyKind::Prompt=>{
                require(request==self.prompt&&!self.prompt_ack&&exact(&v,&["data"])&&
                    exact(d,&["id","sessionID","time","type","payload","delivery"])&&d["id"]==self.message_id&&d["sessionID"]==self.session&&
                    d["type"]=="user"&&d["delivery"]=="steer"&&exact(&d["payload"],&["text"])&&
                    sha(text(&d["payload"],"text",32768)?.as_bytes())==self.prompt_digest&&exact(&d["time"],&["created"]))?;
                count(&d["time"],"created")?;self.prompt_ack=true;return Ok(Some(Event::PromptAck{request}))
            },
            ReplyKind::Abort=>{
                require(self.abort==Some(request)&&!self.abort_ack&&exact(&v,&["interrupted"])&&v["interrupted"]==true)?;
                self.abort_ack=true;return Ok(Some(Event::AbortAck{request}))
            },
            _=>{}
        }
        require(self.readback==Some((request,kind)))?;
        let terminal=self.terminal.ok_or(AdapterError::Protocol)?;
        match kind{
            ReplyKind::Session=>{
                require(exact(&v,&["data"])&&d.is_object()&&d["id"]==self.session&&d["projectID"]==self.project&&
                    exact(&d["location"],&["directory"])&&d["location"]["directory"]==self.directory&&d.get("parentID").is_none()&&
                    outcome(&d["outcome"])?==terminal&&self.busy_at==Some(count(&d["time"],"busy")?)&&
                    count(&d["time"],"idle")?>=count(&d["time"],"busy")?)?;
                self.readback=Some((request,if terminal==Outcome::Completed{ReplyKind::Assistant}else{ReplyKind::Active}));Ok(None)
            },
            ReplyKind::Assistant=>{
                let assistant=self.assistant.as_deref().ok_or(AdapterError::Protocol)?;
                require(terminal==Outcome::Completed&&exact(&v,&["data"])&&d["id"]==assistant&&d["type"]=="assistant"&&d.get("error").is_none())?;
                count(&d["time"],"completed")?;
                let content=d["content"].as_array().ok_or(AdapterError::Protocol)?;
                require(content.len()==self.calls.len()+1)?;
                let mut text_seen=false;let mut calls=HashSet::new();
                for part in content{
                    match part["type"].as_str(){
                        Some("text")=>{require(!text_seen&&part["text"].as_str().is_some_and(|s|s.as_bytes()==self.stream.as_slice()))?;text_seen=true;},
                        Some("tool")=>{
                            let id=text(part,"id",128)?;let c=self.calls.get(id).ok_or(AdapterError::Protocol)?;
                            let expected=match c.status{ToolStatus::Completed=>"completed",ToolStatus::Failed=>"error",_=>return Err(AdapterError::Protocol)};
                            require(calls.insert(id)&&part["name"]==c.name&&part["state"].is_object()&&part["state"]["status"]==expected)?;
                        },_=>return Err(AdapterError::Unsupported)
                    }
                }
                require(text_seen&&calls.len()==self.calls.len())?;
                self.metadata=Some(opencode_metadata(d));
                self.readback=Some((request,ReplyKind::Active));Ok(None)
            },
            ReplyKind::Active=>{
                require(exact(&v,&["data"])&&d.is_object()&&d.get(self.session.as_str()).is_none())?;
                self.idle_checked=true;self.readback=Some((request,ReplyKind::Inbox));Ok(None)
            },
            ReplyKind::Inbox=>{
                require(self.idle_checked&&exact(&v,&["data"])&&d.as_array().is_some_and(Vec::is_empty))?;
                self.readback=None;Ok(Some(Event::OpenCodeReadback{request,outcome:terminal,active:false,inbox_count:0,
                    assistant_message_id:if terminal==Outcome::Completed{self.assistant.clone()}else{None},assistant_sha256:sha(&self.stream)}))
            },
            _=>Err(AdapterError::Protocol)
        }
    }
}

enum Receiver{Pi(PiIngress),OpenCode(OpenCodeIngress)}
pub(super) struct ProviderIngress{binding:Binding,run:Uuid,decoder:Decoder,receiver:Receiver}
impl ProviderIngress{
    pub(super) fn new(binding:Binding,initial:&super::InitialState,run:Uuid,prompt:&super::Command)->Result<Self>{
        let (decoder,receiver)=match (binding.protocol,initial,prompt){
            (Protocol::Pi1120,super::InitialState::PiIdleEmpty{message_count},super::Command::PiPrompt{request,text})=>
                (Decoder::new(Framing::PiJsonLines),Receiver::Pi(PiIngress::new(*request,sha(text.as_bytes()),binding.provider_session.clone(),*message_count)?)),
            (Protocol::OpenCode232V2,super::InitialState::OpenCodeSubscribedIdleEmpty{directory,project},super::Command::OpenCodePrompt{request,session,message_id,text})
                if session==&binding.provider_session=>
                (Decoder::new(Framing::OpenCodeSse),Receiver::OpenCode(OpenCodeIngress::new(*request,message_id.clone(),sha(text.as_bytes()),
                    session.clone(),directory.clone(),project.clone())?)),
            _=>return Err(AdapterError::Denied)
        };Ok(Self{binding,run,decoder,receiver})
    }
    pub(super) fn completed_metadata(&self,m:&Machine,run:Uuid)->Result<Vec<AssistantMetadata>>{
        if self.binding!=m.binding||self.run!=run{return Err(AdapterError::Stale)}
        let super::Phase::Running(r)=&m.phase else{return Err(AdapterError::Closed)};
        if r.id!=run||r.verified!=Some(Outcome::Completed)||!self.quiescent(){return Err(AdapterError::State)}
        Ok(match &self.receiver{Receiver::Pi(p)=>p.metadata.clone(),Receiver::OpenCode(o)=>o.metadata.iter().cloned().collect()})
    }
    pub(super) fn register(&mut self,command:&super::Command)->Result<()>{
        match (&mut self.receiver,command){
            (Receiver::Pi(p),super::Command::PiAbort{request})=>{require(p.abort.is_none())?;p.abort=Some(*request);},
            (Receiver::Pi(p),super::Command::PiState{request})=>{require(p.get_state.is_none()&&p.settled)?;p.get_state=Some(*request);},
            (Receiver::OpenCode(o),super::Command::OpenCodeInterrupt{request,session})=>{
                require(o.abort.is_none()&&session==&o.session)?;o.abort=Some(*request);},
            (Receiver::OpenCode(o),super::Command::OpenCodeReadback{request,session,assistant_message_id})=>{
                require(o.readback.is_none()&&session==&o.session&&o.terminal.is_some()&&
                    (if o.terminal==Some(Outcome::Completed){assistant_message_id==&o.assistant&&assistant_message_id.is_some()}else{assistant_message_id.is_none()}))?;
                o.readback=Some((*request,ReplyKind::Session));},
            _=>return Err(AdapterError::Protocol)
        };Ok(())
    }
    fn emit(&self,m:&mut Machine,event:Option<Event>)->Result<()>{
        if self.binding!=m.binding{return Err(AdapterError::Stale)}
        if let Some(event)=event{
            let sequence=m.sequence.checked_add(1).ok_or(AdapterError::Limit)?;
            m.observe(Envelope{transport:self.binding.transport,provider_session:self.binding.provider_session.clone(),
                protocol:self.binding.protocol,run:self.run,sequence,event})?;
        }Ok(())
    }
    pub(super) fn push(&mut self,m:&mut Machine,chunk:&[u8])->Result<()>{
        let records=self.decoder.push(chunk)?;
        for r in records{
            let event=match &mut self.receiver{Receiver::Pi(p)=>p.record(&r)?,Receiver::OpenCode(o)=>o.record(&r)?};
            self.emit(m,event)?;
        }Ok(())
    }
    pub(super) fn reply(&mut self,m:&mut Machine,kind:ReplyKind,request:Uuid,status:u16,raw:&[u8])->Result<()>{
        let Receiver::OpenCode(receiver)=&mut self.receiver else{return Err(AdapterError::Unsupported)};
        let event=receiver.reply(kind,request,status,raw)?;self.emit(m,event)
    }
    // Readback immediately before user-local session-scoped interrupt.
    // The provider does not offer atomic run-targeted interruption; require
    // this exact host-owned session, directory/project, observed busy stamp
    // and no other active session rather than treating a caller run ID as
    // provider authority.
    pub(super) fn user_local_active_readback(&self,m:&Machine,run:Uuid,session_raw:&[u8],active_raw:&[u8])->Result<()>{
        require(self.binding==m.binding&&self.run==run)?;
        let super::Phase::Running(r)=&m.phase else{return Err(AdapterError::Closed)};
        require(r.id==run&&r.prompt_ack&&r.started&&r.abort.is_none()&&r.execution.is_none())?;
        let Receiver::OpenCode(o)=&self.receiver else{return Err(AdapterError::Unsupported)};
        require(o.prompt_ack&&o.abort.is_none()&&o.terminal.is_none())?;
        let session=parse(session_raw)?;let d=&session["data"];
        let busy=count(&d["time"],"busy")?;
        require(exact(&session,&["data"])&&d["id"]==o.session&&d["projectID"]==o.project&&
            exact(&d["location"],&["directory"])&&d["location"]["directory"]==o.directory&&d.get("parentID").is_none()&&
            o.busy_at==Some(busy)&&d["time"].get("idle").is_none_or(|x|x.as_u64().is_some_and(|idle|idle<busy)))?;
        let active=parse(active_raw)?;let rows=active["data"].as_object().ok_or(AdapterError::Protocol)?;
        require(exact(&active,&["data"])&&rows.len()==1&&rows.get(o.session.as_str()).is_some_and(|row|exact(row,&["type"])&&row["type"]=="running"))
    }
    /// Private opt-in read-only bridge only. Existing signed and ordinary
    /// OpenCode streams keep their prior acceptance rules.
    pub(super) fn enable_user_local_repo_bridge(&mut self)->Result<()>{
        let Receiver::OpenCode(o)=&mut self.receiver else{return Err(AdapterError::Unsupported)};
        require(!o.user_local_repo_only&&o.busy_at.is_none()&&o.calls.is_empty())?;
        o.user_local_repo_only=true;Ok(())
    }
    /// This is an additional witness, never an authorization principal.
    /// The caller must separately authenticate the actual owned process IPC
    /// and current native owner/run/registry lease. A callback can arrive
    /// before the already-published SSE is delivered; false means wait for
    /// bounded matching state, not grant. Once consumed, never replay.
    pub(super) fn user_local_repo_call_witness(&mut self,m:&Machine,run:Uuid,session:&str,message:&str,call:&str,consume:bool)->Result<bool>{
        require(self.binding==m.binding&&self.run==run&&valid_message_id(message)&&tool_id(call))?;
        let super::Phase::Running(r)=&m.phase else{return Err(AdapterError::Closed)};
        require(r.id==run&&r.prompt_ack&&r.execution.is_none()&&r.abort.is_none())?;
        let Receiver::OpenCode(o)=&mut self.receiver else{return Err(AdapterError::Unsupported)};
        require(o.user_local_repo_only&&o.session==session&&o.terminal.is_none()&&o.abort.is_none())?;
        if !r.started||o.busy_at.is_none()||o.assistant.is_none(){return Ok(false)}
        require(o.assistant.as_deref()==Some(message))?;
        let Some(c)=o.calls.get_mut(call)else{return Ok(false)};
        require(c.name=="giteverything_repo_context"&&!c.local_repo_consumed)?;
        if c.status==ToolStatus::Declared{return Ok(false)}
        require(c.status==ToolStatus::Running&&c.local_repo_ready)?;
        if consume{c.local_repo_consumed=true;}
        Ok(true)
    }
    pub(super) fn quiescent(&self)->bool{!self.decoder.closed&&self.decoder.line.is_empty()&&self.decoder.sse_lines==0}
    pub(super) fn finish(&mut self)->Result<()>{self.decoder.finish()}
}


/// Provider initial idle ownership is derived only from raw bytes returned by
/// the already authenticated native transport. No caller-provided idle flag.
/// The host drives fixed read-only requests; stream comments may interleave,
/// but any other pre-prompt event is rejected.
pub(super) struct BootstrapVerifier{
    protocol:Protocol,session:String,directory:String,decoder:Decoder,
    connected:bool,project:Option<String>,active_checked:bool,complete:bool,pi_count:Option<u64>,
    // Only the separate host-owned user-local adapter consumes the pinned
    // actual server handler's three-key connection event. Signed transport
    // validation is deliberately unchanged.
    user_local_connected:bool,user_local_resume:Option<[u8;32]>,
}
impl BootstrapVerifier{
    pub(super) fn new(protocol:Protocol,session:String,directory:String)->Result<Self>{
        require(super::safe_session(&session,protocol)&&bounded_text(&directory,4096))?;
        Ok(Self{protocol,session,directory,decoder:Decoder::new(match protocol{Protocol::Pi1120=>Framing::PiJsonLines,Protocol::OpenCode232V2=>Framing::OpenCodeSse}),
            connected:false,project:None,active_checked:false,complete:false,pi_count:None,user_local_connected:false,user_local_resume:None})
    }
    /// Exact OpenCode 2.3.2 server handler creates {id,type,data}; EventFeed
    /// serializes it without adding created. This is not a generic relaxed
    /// decoder or a signed-transport identity. Resume is same live process
    /// only and requires the exact previously verified completed GET bytes.
    pub(super) fn new_user_local_opencode(session:String,directory:String,resume:Option<[u8;32]>)->Result<Self>{
        let mut value=Self::new(Protocol::OpenCode232V2,session,directory)?;
        require(resume.is_none_or(|digest|digest!=[0;32]))?;
        value.user_local_connected=true;value.user_local_resume=resume;Ok(value)
    }
    pub(super) fn stream(&mut self,raw:&[u8],pi_request:Option<Uuid>)->Result<()>{
        for event in self.decoder.push(raw)?{
            match self.protocol{
                Protocol::Pi1120=>{
                    let expected=pi_request.ok_or(AdapterError::Protocol)?;
                    require(!self.complete&&exact(&event,&["type","command","id","success","data"])&&event["type"]=="response"&&
                        event["command"]=="get_state"&&event["success"]==true&&uuid(&event,"id")?==expected)?;
                    let d=&event["data"];let n=count(d,"messageCount")?;
                    require(d["sessionId"]==self.session&&d["isStreaming"]==false&&d["isCompacting"]==false&&count(d,"pendingMessageCount")?==0&&n<=1_000_000)?;
                    self.pi_count=Some(n);self.complete=true;
                },
                Protocol::OpenCode232V2=>{
                    let shape=if self.user_local_connected{exact(&event,&["id","type","data"])}else{exact(&event,&["id","created","type","data"])};
                    require(!self.connected&&shape&&event["type"]=="server.connected"&&
                        exact(&event["data"],&[])&&event_id(text(&event,"id",128)?))?;
                    if !self.user_local_connected{count(&event,"created")?;}self.connected=true;
                }
            }
        }Ok(())
    }
    pub(super) fn connected(&self)->bool{self.connected}
    pub(super) fn reply(&mut self,kind:ReplyKind,status:u16,raw:&[u8])->Result<()>{
        require(self.protocol==Protocol::OpenCode232V2&&self.connected&&!self.complete&&status==200)?;
        let v=parse(raw)?;require(exact(&v,&["data"]))?;let d=&v["data"];
        match kind{
            ReplyKind::Session=>{
                require(self.project.is_none()&&d["id"]==self.session&&exact(&d["location"],&["directory"])&&d["location"]["directory"]==self.directory&&d.get("parentID").is_none()&&
                    count(&d["time"],"updated")?>=count(&d["time"],"created")?)?;
                if let Some(previous)=self.user_local_resume{
                    require(self.user_local_connected&&sha(raw)==previous&&outcome(&d["outcome"])?==Outcome::Completed&&count(&d["time"],"idle")?>=count(&d["time"],"busy")?)?;
                }else{
                    require(d.get("outcome").is_none()&&d["time"].get("busy").is_none()&&d["time"].get("idle").is_none())?;
                }
                let project=text(d,"projectID",128)?;require(project.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-')))?;
                self.project=Some(project.into());
            },
            ReplyKind::Active=>{require(self.project.is_some()&&!self.active_checked&&d.is_object()&&d.get(self.session.as_str()).is_none()&&(!self.user_local_connected||d.as_object().is_some_and(Map::is_empty)))?;self.active_checked=true;},
            ReplyKind::Inbox=>{require(self.active_checked&&d.as_array().is_some_and(Vec::is_empty))?;self.complete=true;},
            _=>return Err(AdapterError::Protocol)
        }Ok(())
    }
    pub(super) fn complete(&self)->bool{self.complete}
    pub(super) fn finish(self)->Result<super::InitialState>{
        require(self.complete&&!self.decoder.closed&&self.decoder.line.is_empty()&&self.decoder.sse_lines==0)?;
        match self.protocol{
            Protocol::Pi1120=>Ok(super::InitialState::PiIdleEmpty{message_count:self.pi_count.ok_or(AdapterError::Protocol)?}),
            Protocol::OpenCode232V2=>Ok(super::InitialState::OpenCodeSubscribedIdleEmpty{directory:self.directory,project:self.project.ok_or(AdapterError::Protocol)?}),
        }
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::{Action,ActionPermit,Capabilities,Command,InitialState};
    use std::time::{Instant,Duration};
    use serde_json::json;
    fn new(protocol:Protocol,session:&str,initial:InitialState)->(Machine,ProviderIngress,Uuid,Command){
        let binding=Binding{protocol,consent:[7;32],transport:Uuid::new_v4(),provider_session:session.into()};
        let mut machine=Machine::bind(binding.clone(),Capabilities{subscribe:true,send:true,cancel:true}).unwrap();
        let now=Instant::now();let text="synthetic exact prompt".to_string();
        let permit=ActionPermit{binding:binding.clone(),action:Action::Prompt(sha(text.as_bytes())),expires:now+Duration::from_secs(30)};
        let (run,command)=machine.begin(permit,text,now).unwrap();
        let ingress=ProviderIngress::new(binding,&initial,run,&command).unwrap();(machine,ingress,run,command)
    }
    fn line(ingress:&mut ProviderIngress,machine:&mut Machine,v:Value)->Result<()>{
        let mut raw=serde_json::to_vec(&v).unwrap();raw.push(b'\n');ingress.push(machine,&raw)
    }
    fn sse(ingress:&mut ProviderIngress,machine:&mut Machine,v:Value)->Result<()>{
        let raw=format!("data: {}\r\n\r\n",v);
        let bytes=raw.as_bytes();let split=bytes.len()/2;
        ingress.push(machine,&bytes[..split])?;ingress.push(machine,&bytes[split..])
    }
    fn oc_event(kind:&str,seq:u64,data:Value)->Value{
        let mut v=json!({"id":format!("evt_fixture_{seq}"),"created":seq+100,"type":kind,"data":data,"location":{"directory":"/fixture/repo"}});
        if let Some(version)=version(kind){v["durable"]=json!({"aggregateID":"ses_fixture","seq":seq,"version":version});}v
    }

    #[test]
    fn provider_ingress_bootstrap_requires_actual_exact_idle_state_and_session(){
        let sid=Uuid::new_v4().to_string();let request=Uuid::new_v4();
        for variant in 0..5{
            let mut bootstrap=BootstrapVerifier::new(Protocol::Pi1120,sid.clone(),"/fixture/repo".into()).unwrap();
            let mut raw=json!({"type":"response","command":"get_state","id":request,"success":true,"data":{"sessionId":sid,
                "isStreaming":false,"isCompacting":false,"pendingMessageCount":0,"messageCount":4}});
            match variant{1=>raw["data"]["sessionId"]=json!("foreign"),2=>raw["data"]["pendingMessageCount"]=json!(1),
                3=>raw["id"]=json!(Uuid::new_v4()),4=>raw["data"]["isStreaming"]=json!(true),_=>{}}
            let line=format!("{raw}\n");
            let actual=bootstrap.stream(line.as_bytes(),Some(request));
            if variant==0{
                actual.unwrap();assert!(matches!(bootstrap.finish(),Ok(InitialState::PiIdleEmpty{message_count:4})));
            }else{assert!(actual.is_err());}
        }
        for variant in 0..5{
            let mut bootstrap=BootstrapVerifier::new(Protocol::OpenCode232V2,"ses_fixture".into(),"/fixture/repo".into()).unwrap();
            bootstrap.stream(b"data: {\"id\":\"evt_bootstrap\",\"created\":1,\"type\":\"server.connected\",\"data\":{}}\n\n",None).unwrap();
            let mut session=json!({"data":{"id":"ses_fixture","projectID":"project_fixture","location":{"directory":"/fixture/repo"},"time":{"created":1,"updated":1}}});
            if variant==1{session["data"]["location"]["directory"]=json!("/foreign")}
            if variant==2{session["data"]["outcome"]=json!("succeeded")}
            let got=bootstrap.reply(ReplyKind::Session,200,&serde_json::to_vec(&session).unwrap());
            if variant==1||variant==2{assert!(got.is_err());continue}got.unwrap();
            let active=if variant==3{json!({"data":{"ses_fixture":{"status":"busy"}}})}else{json!({"data":{}})};
            let got=bootstrap.reply(ReplyKind::Active,200,&serde_json::to_vec(&active).unwrap());
            if variant==3{assert!(got.is_err());continue}got.unwrap();
            let inbox=if variant==4{json!({"data":[{"foreign":true}]})}else{json!({"data":[]})};
            let got=bootstrap.reply(ReplyKind::Inbox,200,&serde_json::to_vec(&inbox).unwrap());
            if variant==4{assert!(got.is_err());continue}got.unwrap();
            assert!(matches!(bootstrap.finish(),Ok(InitialState::OpenCodeSubscribedIdleEmpty{directory,project})
                if directory=="/fixture/repo"&&project=="project_fixture"));
        }
    }

    #[test]
    fn user_local_opencode_actual_connected_shape_and_exact_owned_resume(){
        let v=json!({"data":{"id":"ses_fixture","projectID":"project_fixture","location":{"directory":"/fixture/repo"},"time":{"created":1,"updated":5,"busy":2,"idle":5},"outcome":"succeeded"}});
        let raw=serde_json::to_vec(&v).unwrap();
        let connected=b"data: {\"id\":\"evt_bootstrap\",\"type\":\"server.connected\",\"data\":{}}\n\n";
        let mut signed=BootstrapVerifier::new(Protocol::OpenCode232V2,"ses_fixture".into(),"/fixture/repo".into()).unwrap();
        assert!(signed.stream(connected,None).is_err());
        for variant in 0..6{
            let resume=if variant==1{None}else{Some(sha(&raw))};
            let mut b=BootstrapVerifier::new_user_local_opencode("ses_fixture".into(),"/fixture/repo".into(),resume).unwrap();
            if variant==2{assert!(b.stream(b"data: {\"id\":\"evt_bootstrap\",\"created\":1,\"type\":\"server.connected\",\"data\":{}}\n\n",None).is_err());continue}
            b.stream(connected,None).unwrap();
            let mut reply=raw.clone();if variant==3{reply.push(b' ')}
            let result=b.reply(ReplyKind::Session,200,&reply);
            if variant==1||variant==3{assert!(result.is_err());continue}result.unwrap();
            let active=if variant==4{b"{\"data\":{\"ses_other\":{}}}".as_slice()}else{b"{\"data\":{}}".as_slice()};
            let got=b.reply(ReplyKind::Active,200,active);if variant==4{assert!(got.is_err());continue}got.unwrap();
            let inbox=if variant==5{b"{\"data\":[{}]}".as_slice()}else{b"{\"data\":[]}".as_slice()};
            let got=b.reply(ReplyKind::Inbox,200,inbox);if variant==5{assert!(got.is_err());continue}got.unwrap();
            assert!(matches!(b.finish(),Ok(InitialState::OpenCodeSubscribedIdleEmpty{directory,project}) if directory=="/fixture/repo"&&project=="project_fixture"));
        }
        let mut fresh=BootstrapVerifier::new_user_local_opencode("ses_fixture".into(),"/fixture/repo".into(),None).unwrap();fresh.stream(connected,None).unwrap();
        let raw=br#"{"data":{"id":"ses_fixture","projectID":"project_fixture","location":{"directory":"/fixture/repo"},"time":{"created":1,"updated":1}}}"#;
        fresh.reply(ReplyKind::Session,200,raw).unwrap();fresh.reply(ReplyKind::Active,200,br#"{"data":{}}"#).unwrap();fresh.reply(ReplyKind::Inbox,200,br#"{"data":[]}"#).unwrap();assert!(fresh.finish().is_ok());
    }

    #[test]
    fn user_local_interrupt_readback_demands_exact_observed_busy_session(){
        let (mut m,mut ingress,run,_)=new(Protocol::OpenCode232V2,"ses_fixture",InitialState::OpenCodeSubscribedIdleEmpty{directory:"/fixture/repo".into(),project:"project_fixture".into()});
        let super::super::Phase::Running(r)=&mut m.phase else{panic!("fixture run")};r.prompt_ack=true;r.started=true;
        let Receiver::OpenCode(o)=&mut ingress.receiver else{panic!("fixture protocol")};o.prompt_ack=true;o.busy_at=Some(3);
        let d=json!({"data":{"id":"ses_fixture","projectID":"project_fixture","location":{"directory":"/fixture/repo"},"time":{"busy":3}}});
        let a=json!({"data":{"ses_fixture":{"type":"running"}}});
        let read=|d:&Value,a:&Value|ingress.user_local_active_readback(&m,run,&serde_json::to_vec(d).unwrap(),&serde_json::to_vec(a).unwrap());
        assert!(read(&d,&a).is_ok());
        for (key,value) in [("id",json!("ses_foreign")),("projectID",json!("foreign")),("location",json!({"directory":"/other"})),("time",json!({"busy":4})),("time",json!({"busy":3,"idle":3})),("parentID",json!("ses_parent"))]{
            let mut bad=d.clone();bad["data"][key]=value;assert!(read(&bad,&a).is_err());
        }
        for bad in [json!({"data":{}}),json!({"data":{"ses_fixture":{"type":"running"},"ses_other":{"type":"running"}}}),json!({"data":{"ses_fixture":{"type":"idle"}}})]{assert!(read(&d,&bad).is_err());}
    }

    #[test]
    fn provider_ingress_strict_frames_duplicate_and_partial(){
        let mut d=Decoder::new(Framing::PiJsonLines);
        let input="{\"outer\":{\"text\":\"テスト\"}}\r\n".as_bytes();
        let split=input.iter().position(|b|*b>=128).unwrap()+1;
        assert!(d.push(&input[..split]).unwrap().is_empty());
        assert_eq!(d.push(&input[split..]).unwrap()[0]["outer"]["text"],"テスト");d.finish().unwrap();
        for raw in [b"{\"a\":{\"x\":1,\"x\":2}}\n".as_slice(),b"{\"a\":1}\r\r\n",b"[]\n",b"\n"]{
            let mut d=Decoder::new(Framing::PiJsonLines);assert!(d.push(raw).is_err());assert_eq!(d.push(b"{}\n"),Err(AdapterError::Closed));
        }
        let mut d=Decoder::new(Framing::OpenCodeSse);
        assert!(d.push(b": ping\n").unwrap().is_empty());
        assert!(d.push(b"data: {\n").unwrap().is_empty());
        assert_eq!(d.push(b"data: \"a\":1}\n\n").unwrap(),vec![json!({"a":1})]);
        for raw in [b"data:\n\n".as_slice(),b"id: cursor\n",b"data: {\"a\":1,\"a\":2}\n\n"]{
            let mut d=Decoder::new(Framing::OpenCodeSse);assert!(d.push(raw).is_err());
        }
        let mut d=Decoder::new(Framing::OpenCodeSse);d.push(b"data: {}\n").unwrap();assert_eq!(d.finish(),Err(AdapterError::Protocol));
        let mut d=Decoder::new(Framing::PiJsonLines);assert_eq!(d.push(&vec![b'x';MAX_FRAME+2]),Err(AdapterError::Limit));
    }
    #[test]
    fn provider_ingress_pi_text_only_actual_wire_and_idle_readback(){
        let session=Uuid::new_v4().to_string();
        let (mut m,mut i,run,cmd)=new(Protocol::Pi1120,&session,InitialState::PiIdleEmpty{message_count:0});
        let Command::PiPrompt{request,..}=cmd else{panic!("wrong command")};
        let user=json!({"role":"user","content":[{"type":"text","text":"synthetic exact prompt"}],"timestamp":1});
        let assistant=json!({"role":"assistant","content":[{"type":"text","text":"synthetic answer"}],"stopReason":"stop","timestamp":2,"provider":"fixture","model":"model","usage":{"input":10,"output":20,"cacheRead":0,"cacheWrite":0,"totalTokens":30,"cost":{}}});
        for v in [
            json!({"type":"agent_start"}),
            json!({"type":"response","id":request,"command":"prompt","success":true,"data":{"disposition":"started"}}),
            json!({"type":"turn_start"}),
            json!({"type":"message_start","message":user}),
            json!({"type":"message_end","message":user}),
            json!({"type":"message_start","message":{"role":"assistant","content":[]}}),
            json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"text_start","contentIndex":0}}),
            json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"synthetic answer"}}),
            json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"text_end","contentIndex":0,"content":"synthetic answer"}}),
            json!({"type":"message_end","message":assistant}),
            json!({"type":"turn_end","message":assistant,"toolResults":[]}),
            json!({"type":"agent_end","messages":[user,assistant],"willRetry":false}),
            json!({"type":"agent_settled","aborted":false})
        ]{line(&mut i,&mut m,v).unwrap()}
        assert_eq!(m.terminal(run),Err(AdapterError::State));
        assert!(i.completed_metadata(&m,run).is_err());
        let cmd=m.readback(run).unwrap();let Command::PiState{request}=cmd else{panic!("wrong readback")};
        i.register(&Command::PiState{request}).unwrap();
        line(&mut i,&mut m,json!({"type":"response","command":"get_state","id":request,"success":true,
            "data":{"sessionId":session,"isStreaming":false,"isCompacting":false,"pendingMessageCount":0,"messageCount":2}})).unwrap();
        let metadata=i.completed_metadata(&m,run).unwrap();assert_eq!(metadata.len(),1);
        assert_eq!(metadata[0].model.as_ref().unwrap().requested,"model");assert_eq!(metadata[0].usage.as_ref().unwrap().total,30);
        assert!(i.completed_metadata(&m,Uuid::new_v4()).is_err());
        assert!(i.quiescent());assert_eq!(m.terminal(run),Ok(Outcome::Completed));assert!(i.completed_metadata(&m,run).is_err());
    }
    #[test]
    fn provider_ingress_pi_foreign_prompt_unknown_queue_and_tool_refuse(){
        for variant in 0..3{
            let (mut m,mut i,_,_)=new(Protocol::Pi1120,&Uuid::new_v4().to_string(),InitialState::PiIdleEmpty{message_count:0});
            line(&mut i,&mut m,json!({"type":"agent_start"})).unwrap();
            line(&mut i,&mut m,json!({"type":"turn_start"})).unwrap();
            let bad=match variant{
                0=>json!({"type":"message_start","message":{"role":"user","content":"foreign prompt"}}),
                1=>json!({"type":"queue_update","steering":["foreign"],"followUp":[]}),
                _=>json!({"type":"tool_execution_start","toolCallId":"foreign","toolName":"write","args":{}})
            };
            assert!(line(&mut i,&mut m,bad).is_err());
        }
    }
    fn open_start()->(Machine,ProviderIngress,Uuid,Uuid,String){open_start_mode(false)}
    fn open_start_mode(bridge:bool)->(Machine,ProviderIngress,Uuid,Uuid,String){
        let (mut m,mut i,run,cmd)=new(Protocol::OpenCode232V2,"ses_fixture",
            InitialState::OpenCodeSubscribedIdleEmpty{directory:"/fixture/repo".into(),project:"project_fixture".into()});
        if bridge{i.enable_user_local_repo_bridge().unwrap();}
        let Command::OpenCodePrompt{request,message_id,..}=cmd else{panic!("wrong command")};
        let raw=serde_json::to_vec(&json!({"data":{"id":message_id,"sessionID":"ses_fixture","time":{"created":100},
            "type":"user","payload":{"text":"synthetic exact prompt"},"delivery":"steer"}})).unwrap();
        i.reply(&mut m,ReplyKind::Prompt,request,200,&raw).unwrap();
        sse(&mut i,&mut m,oc_event("session.inbox.enqueued",1,json!({"sessionID":"ses_fixture","inboxID":message_id,
            "item":{"type":"user","payload":{"text":"synthetic exact prompt"},"delivery":"steer"}}))).unwrap();
        sse(&mut i,&mut m,oc_event("session.execution.started",2,json!({"sessionID":"ses_fixture"}))).unwrap();
        sse(&mut i,&mut m,oc_event("session.inbox.delivered",3,json!({"sessionID":"ses_fixture","inboxID":message_id}))).unwrap();
        (m,i,run,request,message_id)
    }
    #[test]
    fn user_local_repo_bridge_requires_actual_published_call_and_consumes_once(){
        let (mut m,mut ingress,run,_,_)=open_start_mode(true);
        let (session,message,call)=("ses_fixture","msg_assistant","call_fixture");
        assert!(!ingress.user_local_repo_call_witness(&m,run,session,message,call,false).unwrap());
        assert!(ingress.user_local_repo_call_witness(&m,Uuid::new_v4(),session,message,call,false).is_err());
        assert!(ingress.user_local_repo_call_witness(&m,run,"ses_other",message,call,false).is_err());
        sse(&mut ingress,&mut m,oc_event("session.tool.input.started",4,json!({"sessionID":session,"assistantMessageID":message,"id":call,"name":"giteverything_repo_context"}))).unwrap();
        assert!(!ingress.user_local_repo_call_witness(&m,run,session,message,call,false).unwrap());
        assert!(ingress.user_local_repo_call_witness(&m,run,session,"msg_foreign",call,false).is_err());
        sse(&mut ingress,&mut m,oc_event("session.tool.called",5,json!({"sessionID":session,"assistantMessageID":message,"id":call,"input":{},"executed":false}))).unwrap();
        assert!(ingress.user_local_repo_call_witness(&m,run,session,message,call,false).unwrap());
        assert!(ingress.user_local_repo_call_witness(&m,run,session,message,call,true).unwrap());
        assert!(ingress.user_local_repo_call_witness(&m,run,session,message,call,true).is_err());
    }
    #[test]
    fn user_local_repo_bridge_denies_generic_tools_hosted_calls_and_nonempty_args(){
        for variation in 0..3{
            let (mut m,mut ingress,_,_,_)=open_start_mode(true);
            let name=if variation==0{"bash"}else{"giteverything_repo_context"};
            let first=sse(&mut ingress,&mut m,oc_event("session.tool.input.started",4,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","id":"call_fixture","name":name})));
            if variation==0{assert!(first.is_err());continue}first.unwrap();
            let args=if variation==1{json!({"path":"foreign"})}else{json!({})};
            assert!(sse(&mut ingress,&mut m,oc_event("session.tool.called",5,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","id":"call_fixture","input":args,"executed":variation==2}))).is_err());
        }
        let (m,mut ordinary,run,_,_)=open_start();
        assert!(ordinary.user_local_repo_call_witness(&m,run,"ses_fixture","msg_assistant","call_fixture",true).is_err());
    }
    #[test]
    fn provider_ingress_opencode_exact_raw_sse_and_readback_order(){
        let (mut m,mut i,run,_,_)=open_start();
        for (kind,seq,d) in [
            ("session.text.started",4,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0})),
            ("session.text.delta",5,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0,"delta":"synthetic answer"})),
            ("session.text.ended",6,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0,"text":"synthetic answer"})),
            ("session.execution.succeeded",7,json!({"sessionID":"ses_fixture"}))
        ]{sse(&mut i,&mut m,oc_event(kind,seq,d)).unwrap()}
        let cmd=m.readback(run).unwrap();let Command::OpenCodeReadback{request,..}=&cmd else{panic!("wrong readback")};let request=*request;
        i.register(&cmd).unwrap();
        for (kind,body) in [
            (ReplyKind::Session,json!({"data":{"id":"ses_fixture","projectID":"project_fixture","location":{"directory":"/fixture/repo"},"time":{"busy":102,"idle":108},"outcome":"succeeded"}})),
            (ReplyKind::Assistant,json!({"data":{"id":"msg_assistant","type":"assistant","time":{"completed":107},"content":[{"type":"text","text":"synthetic answer"}]}})),
            (ReplyKind::Active,json!({"data":{}})),(ReplyKind::Inbox,json!({"data":[]}))
        ]{
            let raw=serde_json::to_vec(&body).unwrap();i.reply(&mut m,kind,request,200,&raw).unwrap();
            if kind!=ReplyKind::Inbox{assert_eq!(m.terminal(run),Err(AdapterError::State))}
        }
        assert!(i.quiescent());assert_eq!(m.terminal(run),Ok(Outcome::Completed));
    }
    #[test]
    fn provider_ingress_opencode_foreign_scope_duplicate_cursor_unknown_tool(){
        for variant in 0..6{
            let (mut m,mut i,_,_,message_id)=open_start();
            let mut v=oc_event("session.text.started",4,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0}));
            match variant{
                0=>v["location"]["directory"]=json!("/foreign"),
                1=>v["data"]["sessionID"]=json!("ses_foreign"),
                2=>v["durable"]["seq"]=json!(3),
                3=>v["id"]=json!("evt_fixture_3"),
                4=>v["data"]["assistantMessageID"]=json!(message_id),
                _=>v["type"]=json!("session.tool.called")
            }
            assert!(sse(&mut i,&mut m,v).is_err());
        }
    }
    #[test]
    fn provider_ingress_pi_tool_turn_exact_reconciliation_then_final_text(){
        for variation in 0..5{
            let session=Uuid::new_v4().to_string();
            let (mut m,mut i,run,cmd)=new(Protocol::Pi1120,&session,InitialState::PiIdleEmpty{message_count:0});
            let Command::PiPrompt{request,..}=cmd else{panic!("wrong command")};
            let user=json!({"role":"user","content":"synthetic exact prompt"});
            let call=json!({"type":"toolCall","id":"call_fixture","name":"read","arguments":{"path":"fixture.txt"}});
            let assistant=json!({"role":"assistant","content":[call],"stopReason":"toolUse"});
            let result=json!({"content":[{"type":"text","text":"private synthetic result"}]});
            let tool_result=json!({"role":"toolResult","toolCallId":"call_fixture","toolName":"read","content":result["content"],"isError":false});
            let final_message=json!({"role":"assistant","content":[{"type":"text","text":"done"}],"stopReason":"stop"});
            let mut records=vec![
                json!({"type":"agent_start"}),json!({"type":"response","id":request,"command":"prompt","success":true,"data":{"disposition":"started"}}),
                json!({"type":"turn_start"}),json!({"type":"message_start","message":user}),json!({"type":"message_end","message":user}),
                json!({"type":"message_start","message":{"role":"assistant"}}),
                json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"toolcall_start","contentIndex":0,"id":"call_fixture","toolName":"read"}}),
                json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"toolcall_delta","contentIndex":0,"delta":"{\"path\":\"fixture.txt\"}"}}),
                json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"toolcall_end","contentIndex":0,"toolCall":call}}),
                json!({"type":"message_end","message":assistant}),json!({"type":"tool_execution_start","toolCallId":"call_fixture","toolName":"read","args":{"path":"fixture.txt"}}),
                json!({"type":"tool_execution_update","toolCallId":"call_fixture","toolName":"read","args":{"path":"fixture.txt"},"partialResult":{}}),
                json!({"type":"tool_execution_end","toolCallId":"call_fixture","toolName":"read","result":result,"isError":false}),
                json!({"type":"message_start","message":tool_result}),json!({"type":"message_end","message":tool_result}),
                json!({"type":"turn_end","message":assistant,"toolResults":[tool_result]}),json!({"type":"turn_start"}),
                json!({"type":"message_start","message":{"role":"assistant"}}),
                json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"text_start","contentIndex":0}}),
                json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"done"}}),
                json!({"type":"message_update","usage":{},"assistantMessageEvent":{"type":"text_end","contentIndex":0,"content":"done"}}),
                json!({"type":"message_end","message":final_message}),json!({"type":"turn_end","message":final_message,"toolResults":[]}),
                json!({"type":"agent_end","messages":[user,assistant,tool_result,final_message],"willRetry":false}),
                json!({"type":"agent_settled","aborted":false})
            ];
            match variation{
                1=>records[8]["assistantMessageEvent"]["toolCall"]["arguments"]["path"]=json!("foreign"),
                2=>records[10]["toolCallId"]=json!("foreign"),
                3=>records[13]["message"]["content"][0]["text"]=json!("forged"),
                4=>records[15]["toolResults"]=json!([]),
                _=>{}
            }
            let got=records.into_iter().try_for_each(|v|line(&mut i,&mut m,v));
            if variation!=0{assert!(got.is_err());continue}got.unwrap();
            let super::super::Phase::Running(r)=&m.phase else{panic!("wrong phase")};
            assert_eq!(r.tools.iter().map(|o|o.status).collect::<Vec<_>>(),vec![ToolStatus::Declared,ToolStatus::Running,ToolStatus::Progress,ToolStatus::Completed]);
            assert!(r.tools.iter().all(|o|o.id==sha(b"call_fixture")&&o.category==ToolCategory::Read));
            let cmd=m.readback(run).unwrap();let Command::PiState{request}=cmd else{panic!("readback")};i.register(&Command::PiState{request}).unwrap();
            line(&mut i,&mut m,json!({"type":"response","command":"get_state","id":request,"success":true,"data":{"sessionId":session,"isStreaming":false,"isCompacting":false,"pendingMessageCount":0,"messageCount":4}})).unwrap();
            assert_eq!(m.terminal(run),Ok(Outcome::Completed));
        }
    }
    #[test]
    fn provider_ingress_opencode_tool_exact_durable_and_persisted_state(){
        for variation in 0..6{
            let (mut m,mut i,run,_,_)=open_start();
            let mut records=vec![
                oc_event("session.tool.input.started",4,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","id":"call_fixture","name":"edit"})),
                oc_event("session.tool.called",5,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","id":"call_fixture","input":{},"executed":true})),
                oc_event("session.tool.success",6,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","id":"call_fixture","content":[{}],"executed":true})),
                oc_event("session.text.started",7,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0})),
                oc_event("session.text.delta",8,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0,"delta":"done"})),
                oc_event("session.text.ended",9,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0,"text":"done"})),
                oc_event("session.execution.succeeded",10,json!({"sessionID":"ses_fixture"}))
            ];
            match variation{1=>records[1]["data"]["assistantMessageID"]=json!("msg_foreign"),2=>records[2]["durable"]["version"]=json!(1),4=>records[3]["data"]["assistantMessageID"]=json!("msg_foreign"),5=>records[4]=oc_event("session.text.started",8,json!({"sessionID":"ses_fixture","assistantMessageID":"msg_assistant","ordinal":0})),_=>{}}
            let got=records.into_iter().try_for_each(|v|sse(&mut i,&mut m,v));
            if matches!(variation,1|2|4|5){assert!(got.is_err());continue}got.unwrap();
            let cmd=m.readback(run).unwrap();let Command::OpenCodeReadback{request,..}=&cmd else{panic!("readback")};let request=*request;i.register(&cmd).unwrap();
            let session=json!({"data":{"id":"ses_fixture","projectID":"project_fixture","location":{"directory":"/fixture/repo"},"time":{"busy":102,"idle":111},"outcome":"succeeded"}});
            i.reply(&mut m,ReplyKind::Session,request,200,&serde_json::to_vec(&session).unwrap()).unwrap();
            let body=json!({"data":{"id":"msg_assistant","type":"assistant","time":{"completed":110},"content":[{"type":"text","text":"done"},{"type":"tool","id":"call_fixture","name":"edit","state":{"status":if variation==3{"error"}else{"completed"}}}]}});
            let got=i.reply(&mut m,ReplyKind::Assistant,request,200,&serde_json::to_vec(&body).unwrap());
            if variation==3{assert!(got.is_err());continue}got.unwrap();
            i.reply(&mut m,ReplyKind::Active,request,200,b"{\"data\":{}}").unwrap();
            i.reply(&mut m,ReplyKind::Inbox,request,200,b"{\"data\":[]}").unwrap();
            assert_eq!(m.terminal(run),Ok(Outcome::Completed));
        }
    }

    #[test]
    fn provider_metadata_pinned_units_no_stream_double_count_or_untrusted_fields(){
        let pi=json!({"provider":"fixture","model":"model","responseModel":"model-v2","usage":{"input":10,"output":20,"cacheRead":30,"cacheWrite":40,"reasoning":5,"totalTokens":100,"cost":{}}});
        let m=pi_metadata(&pi);let u=m.usage.unwrap();assert_eq!(u.total,100);assert_eq!(u.reasoning,Some(5));assert_eq!(u.reasoning_unit,ReasoningUnit::IncludedInOutput);
        assert_eq!(m.model.unwrap().response.as_deref(),Some("model-v2"));
        let oc=json!({"model":{"providerID":"fixture","id":"model","variant":"high"},"tokens":{"input":10,"output":20,"reasoning":5,"cache":{"read":30,"write":40}}});
        let m=opencode_metadata(&oc);let u=m.usage.unwrap();assert_eq!(u.total,105);assert_eq!(u.reasoning_unit,ReasoningUnit::Separate);
        assert_eq!(m.model.unwrap().requested,"model");
        for bad in [json!(-1),json!(1.5),json!(1_000_000_000_001u64),json!("10")]{let mut v=pi.clone();v["usage"]["input"]=bad;assert!(pi_metadata(&v).usage.is_none());}
        let mut v=pi.clone();v["usage"]["reasoning"]=json!(21);assert!(pi_metadata(&v).usage.is_none());
        let mut v=pi.clone();v["model"]=json!("malicious\nmodel");assert!(pi_metadata(&v).model.is_none());
        let mut v=oc.clone();v["tokens"]["cache"]["extra"]=json!(0);assert!(opencode_metadata(&v).usage.is_none());
        assert!(pi_metadata(&json!({})).usage.is_none());assert!(opencode_metadata(&json!({})).model.is_none());
    }

    #[test]
    fn provider_ingress_pi_strict_system_prelude_metadata_is_not_arbitrary(){
        let good=json!({"role":"system","content":"fixture system","sections":{},"timestamp":1,"toolsAdded":[{"name":"read"}]});
        assert!(pi_system_message(&good));
        for mutation in 0..4{let mut bad=good.clone();match mutation{
            0=>bad["unknown"]=json!("foreign"),1=>bad["sections"]=json!([]),2=>bad["timestamp"]=json!(-1),_=>bad["toolsAdded"][0]["name"]=json!("foreign\nname")}
            assert!(!pi_system_message(&bad));
        }
    }

}
