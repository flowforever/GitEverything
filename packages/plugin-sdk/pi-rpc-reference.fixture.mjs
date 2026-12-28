// Fixed offline subprocess, shaped after Pi v1.12.0's documented RPC records.
// It is NOT Pi or a provider. No filesystem, network, tool, credential access.
const scenario=process.argv[2];
if(!["cancel","complete","error","foreign-session","queued","retry","late","bad-abort","foreign-queue","switch-cancelled","switch-completed","tool-complete","tool-error","tool-run-failure","tool-cancel","tool-foreign","tool-order","tool-args","tool-result","tool-late","dirty-session"].includes(scenario)||process.argv.length!==3)process.exit(2);
let state="initial",pending=Buffer.alloc(0),total=0;
const user={role:"user",content:"Synthetic reference prompt",timestamp:1767225600000};
const delta="Synthetic 你好 \u2028second line";
const assistant=stopReason=>({role:"assistant",content:[{type:"text",text:delta}],stopReason,timestamp:1767225600001});
const toolModes=new Set(["tool-complete","tool-error","tool-run-failure","tool-cancel","tool-foreign","tool-order","tool-args","tool-result","tool-late"]);
const toolCall={type:"toolCall",id:"tool_fixture",name:"read",arguments:{path:"synthetic-private-input"}};
const toolAssistant={role:"assistant",content:[toolCall],stopReason:"toolUse",timestamp:1767225600001};
const toolResult={content:[{type:"text",text:"synthetic-private-output"}],details:{redacted:"synthetic-private-detail"}};
const toolMessage={role:"toolResult",toolCallId:toolCall.id,toolName:toolCall.name,...toolResult,isError:scenario==="tool-error",timestamp:1767225600002};
const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
const write=x=>process.stdout.write(JSON.stringify(x)+"\n");
const response=(q,data)=>write({id:q.id,type:"response",command:q.type,success:true,...(data===undefined?{}:{data})});
function fail(){process.stderr.write("synthetic-pi-rpc-fixture-rejected\n");process.exit(2);}
function done(reason){
  const m=assistant(reason);
  write({type:"message_end",message:m});
  write({type:"turn_end",message:m,toolResults:[]});
  write({type:"agent_end",messages:toolModes.has(scenario)?[user,toolAssistant,toolMessage,m]:[user,m],willRetry:scenario==="retry"});
  write({type:"agent_settled",aborted:reason==="aborted"});
  state="settled";
}
function receive(q){
  if(!q||typeof q!=="object"||typeof q.id!=="string")return fail();
  if(q.type==="get_state"&&(state==="initial"||state==="settled")){
    if(Object.keys(q).length!==2)return fail();
    response(q,{sessionId:scenario==="foreign-session"&&state==="settled"?"foreign-session":"synthetic-pi-session",isStreaming:false,isCompacting:false,pendingMessageCount:0,thinkingLevel:"off",steeringMode:"all",followUpMode:"one-at-a-time",autoCompactionEnabled:false,messageCount:state==="initial"?(scenario==="dirty-session"?1:0):toolModes.has(scenario)?4:2});
    if(state==="initial"){state="ready";if(scenario==="switch-cancelled"||scenario==="switch-completed")write({id:"foreign-switch",type:"response",command:"switch_session",success:true,data:{cancelled:scenario==="switch-cancelled"}});}else{state="verified";if(scenario==="late")write({type:"agent_start"});if(scenario==="tool-late")write({type:"tool_execution_start",toolCallId:toolCall.id,toolName:toolCall.name,args:toolCall.arguments});}
    return;
  }
  if(q.type==="prompt"&&state==="ready"&&q.message===user.content&&Object.keys(q).length===3){
    // First run event is intentionally before command response. A client
    // must subscribe before prompt and correlate by request ID.
    write({type:"agent_start"});response(q,{disposition:scenario==="queued"?"queued":"started"});
    write({type:"turn_start"});
    write({type:"message_start",message:user});write({type:"message_end",message:user});
    if(toolModes.has(scenario)){
      write({type:"message_start",message:{role:"assistant",content:[],stopReason:"pending",timestamp:1767225600001}});
      for(const assistantMessageEvent of [{type:"toolcall_start",contentIndex:0,id:toolCall.id,toolName:toolCall.name},{type:"toolcall_delta",contentIndex:0,delta:JSON.stringify(toolCall.arguments)},{type:"toolcall_end",contentIndex:0,toolCall}])write({type:"message_update",usage,assistantMessageEvent});
      write({type:"message_end",message:toolAssistant});
      const start={type:"tool_execution_start",toolCallId:scenario==="tool-foreign"?"foreign":toolCall.id,toolName:toolCall.name,args:scenario==="tool-args"?{path:"foreign"}:toolCall.arguments};
      const update={type:"tool_execution_update",toolCallId:toolCall.id,toolName:toolCall.name,args:toolCall.arguments,partialResult:toolResult};
      if(scenario==="tool-order")write(update);
      write(start);write(update);
      write({type:"tool_execution_end",toolCallId:toolCall.id,toolName:toolCall.name,result:toolResult,isError:toolMessage.isError,durationMs:7});
      const result=scenario==="tool-result"?{...toolMessage,content:[{type:"text",text:"foreign"}]}:toolMessage;
      write({type:"message_start",message:result});write({type:"message_end",message:result});
      write({type:"turn_end",message:toolAssistant,toolResults:[result]});
      write({type:"turn_start"});
    }
    write({type:"message_start",message:{role:"assistant",content:[],stopReason:"pending",timestamp:1767225600001}});
    for(const assistantMessageEvent of [{type:"text_start",contentIndex:0},{type:"text_delta",contentIndex:0,delta},{type:"text_end",contentIndex:0,content:delta}])write({type:"message_update",usage,assistantMessageEvent});
    state="working";
    if(["complete","error","foreign-session","retry","late","tool-complete","tool-error","tool-run-failure","tool-foreign","tool-order","tool-args","tool-result","tool-late"].includes(scenario))done(scenario==="error"||scenario==="tool-run-failure"?"error":"stop");
    return;
  }
  if(q.type==="clear_queue"&&state==="working"&&Object.keys(q).length===2){response(q,{steering:scenario==="foreign-queue"?["Synthetic unsent steer"]:[],followUp:scenario==="foreign-queue"?["Synthetic unsent follow-up"]:[]});state="queue-cleared";return;}
  if(q.type==="abort"&&state==="queue-cleared"&&Object.keys(q).length===2){
    // Documented abort response follows becoming idle. Send terminal
    // evidence before ack, and require a separate idle-state query.
    done(scenario==="bad-abort"?"stop":"aborted");response(q);return;
  }
  fail();
}
process.stdin.on("data",chunk=>{
  if(!Buffer.isBuffer(chunk)||total+chunk.length>1024*1024)return fail();
  total+=chunk.length;pending=Buffer.concat([pending,chunk]);
  let end;
  while((end=pending.indexOf(10))>=0){
    if(end===0||end>65536)return fail();
    try{receive(JSON.parse(pending.subarray(0,end).toString("utf8")));}catch{return fail();}
    pending=pending.subarray(end+1);
  }
  if(pending.length>65536)fail();
});
process.stdin.on("end",()=>{if(pending.length!==0||state!=="verified")fail();else process.exitCode=0;});
