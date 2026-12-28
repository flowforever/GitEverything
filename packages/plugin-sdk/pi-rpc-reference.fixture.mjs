// Fixed offline subprocess, shaped after Pi v1.12.0's documented RPC records.
// It is NOT Pi or a provider. No filesystem, network, tool, credential access.
const scenario=process.argv[2];
if(!["cancel","complete","error","foreign-session","queued","retry","late","bad-abort","foreign-queue"].includes(scenario)||process.argv.length!==3)process.exit(2);
let state="initial",pending=Buffer.alloc(0),total=0;
const user={role:"user",content:"Synthetic reference prompt",timestamp:1767225600000};
const delta="Synthetic 你好 \u2028second line";
const assistant=stopReason=>({role:"assistant",content:[{type:"text",text:delta}],stopReason,timestamp:1767225600001});
const write=x=>process.stdout.write(JSON.stringify(x)+"\n");
const response=(q,data)=>write({id:q.id,type:"response",command:q.type,success:true,...(data===undefined?{}:{data})});
function fail(){process.stderr.write("synthetic-pi-rpc-fixture-rejected\n");process.exit(2);}
function done(reason){
  const m=assistant(reason);
  write({type:"message_end",message:m});
  write({type:"turn_end",message:m,toolResults:[]});
  write({type:"agent_end",messages:[user,m],willRetry:scenario==="retry"});
  write({type:"agent_settled",aborted:reason==="aborted"});
  state="settled";
}
function receive(q){
  if(!q||typeof q!=="object"||typeof q.id!=="string")return fail();
  if(q.type==="get_state"&&(state==="initial"||state==="settled")){
    if(Object.keys(q).length!==2)return fail();
    response(q,{sessionId:scenario==="foreign-session"&&state==="settled"?"foreign-session":"synthetic-pi-session",isStreaming:false,isCompacting:false,pendingMessageCount:0,thinkingLevel:"off",steeringMode:"all",followUpMode:"one-at-a-time",autoCompactionEnabled:false,messageCount:state==="initial"?0:2});
    if(state==="initial")state="ready";else{state="verified";if(scenario==="late")write({type:"agent_start"});}
    return;
  }
  if(q.type==="prompt"&&state==="ready"&&q.message===user.content&&Object.keys(q).length===3){
    // First run event is intentionally before command response. A client
    // must subscribe before prompt and correlate by request ID.
    write({type:"agent_start"});response(q,{disposition:scenario==="queued"?"queued":"started"});
    write({type:"turn_start"});
    write({type:"message_start",message:user});write({type:"message_end",message:user});
    write({type:"message_start",message:{role:"assistant",content:[],stopReason:"pending",timestamp:1767225600001}});
    const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
    for(const assistantMessageEvent of [{type:"text_start",contentIndex:0},{type:"text_delta",contentIndex:0,delta},{type:"text_end",contentIndex:0,content:delta}])write({type:"message_update",usage,assistantMessageEvent});
    state="working";
    if(["complete","error","foreign-session","retry","late"].includes(scenario))done(scenario==="error"?"error":"stop");
    return;
  }
  if(q.type==="clear_queue"&&state==="working"&&Object.keys(q).length===2){response(q,{steering:scenario==="foreign-queue"?["foreign"]:[],followUp:[]});state="queue-cleared";return;}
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
