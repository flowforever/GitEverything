// Offline developer reference for the existing Core Harness Protocol v1.
// No transport, process, persistence, provider credentials, or grants.
export const HARNESS_PROTOCOL_VERSION = 1;
export const HARNESS_CAPABILITIES = Object.freeze([
  "discoverExternalSessions", "startSession", "openExistingSession",
  "readExistingSession", "reconnectSession", "subscribeEvents",
  "editActivity", "sendMessage", "steerActiveRun", "queueFollowUp",
  "cancelRun", "review", "skills", "usage", "subAgentUsage",
]);
const fields = ["adapterId", "connectionId", "accountId", "repoId", "worktreeId", "generation"];
const refFields = [...fields, "sessionId"];
const operations = ["sendMessage", "steerActiveRun", "queueFollowUp", "cancelRun"];
// V1 reference can declare independently verified host session registration
// capabilities, but never performs discovery or starts a session. Reconnect,
// original UI opening, review, skills and usage are not implemented.
export const REFERENCE_CAPABILITIES = Object.freeze(["discoverExternalSessions", "startSession", "readExistingSession", "subscribeEvents", ...operations]);
const ranks = Object.freeze({received:1,queued:2,started:3,handled:4,rejected:4,unsupported:4});
const finish = new Set(["handled","rejected","unsupported"]);
const require = (ok, code) => { if (!ok) throw new Error(code); };
function exact(data, names) {
  require(data !== null && typeof data === "object" && !Array.isArray(data) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(data)) &&
    Reflect.ownKeys(data).length === names.length && names.every(k =>
      Object.hasOwn(data,k) && Object.getOwnPropertyDescriptor(data,k)?.get === undefined &&
      Object.getOwnPropertyDescriptor(data,k)?.set === undefined), "unknown-or-missing-field");
}
function id(value) {
  require(typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(value), "invalid-identity");
  return value;
}
function time(value) {
  require(typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value, "invalid-observed-time");
  return value;
}
function text(value,limit) {
  require(typeof value === "string" && value.length <= limit && value.isWellFormed() &&
    !value.includes("\0"),"invalid-text");
  return value;
}
const identity = (data,names) => {
  exact(data,names);
  return Object.fromEntries(names.map(k => [k,id(data[k])]));
};
const same = (a,b,names) => names.every(k => a[k] === b[k]);
const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const bounded = frame => {
  require(new TextEncoder().encode(JSON.stringify(frame)).length <= 65536,"frame-limit");
  return frame;
};
/** Explicit developer declaration, NOT capability detection or host consent.
 * Every capability is present, including a human-readable unavailable reason. */
export function declareHarnessCapabilities(available) {
  require(Array.isArray(available) && available.length <= REFERENCE_CAPABILITIES.length &&
    available.every(c => REFERENCE_CAPABILITIES.includes(c)) && new Set(available).size === available.length,
    "unsupported-or-duplicate-capability");
  require(available.includes("subscribeEvents") || available.length === 0,"events-required");
  return Object.freeze(Object.fromEntries(HARNESS_CAPABILITIES.map(cap => [cap,Object.freeze(
    available.includes(cap) ? {status:"declared"} :
      {status:"unsupported",reason:REFERENCE_CAPABILITIES.includes(cap) ?
        "not-declared-by-adapter" : "not-implemented-by-v1-reference"}
  )])));
}
/** One bound run; the caller must independently authenticate the input and
 * supply host-minted identity. This encoder is not an authorization layer.
 * It never invokes an operation or asserts provider support. */
export function createHarnessReference(binding, available) {
  exact(binding,["ref","transportId","runId"]);
  const ref = identity(binding.ref,refFields), runId = id(binding.runId), transportId = id(binding.transportId);
  const capabilitySupport = declareHarnessCapabilities(available);
  const supported = HARNESS_CAPABILITIES.filter(c => capabilitySupport[c].status === "declared");
  const scope = Object.fromEntries(fields.map(k=>[k,ref[k]]));
  const requests = new Map(), activeTools = new Map(), seenTools = new Set();
  let seq = 0, eventBytes = 0, phase = "idle", lastTime = "", revoked = false, announced = false;
  function checkedTarget(target) {
    exact(target,["ref","transportId","runId"]);
    const other = identity(target.ref,refFields);
    require(!revoked && announced && same(ref,other,refFields) &&
      id(target.transportId) === transportId && id(target.runId) === runId,"stale-or-foreign-binding");
  }
  function checkActive() { require(phase === "working","run-not-active"); }
  return Object.freeze({
    capabilitySupport,
    hello() {
      require(!revoked && !announced,"handshake-not-available");
      const frame = bounded({type:"hello",protocolVersion:1,transportId,scope:{...scope},capabilities:[...supported]});
      announced = true;
      return frame;
    },
    event(target, observation) {
      checkedTarget(target);
      require(supported.includes("subscribeEvents"),"events-unsupported");
      exact(observation,["kind","observedAt","payload"]);
      const observedAt=time(observation.observedAt);
      require(observedAt >= lastTime,"stale-observation");
      const {kind,payload}=observation;
      let normalized,toolAction=null;
      let nextPhase=phase;
      if (kind === "run.started") {
        exact(payload,[]); require(phase === "idle","run-already-started"); normalized={}; nextPhase="working";
      } else {
        checkActive();
        switch(kind) {
          case "message.delta":
            exact(payload,["text"]); normalized={text:text(payload.text,32768)};break;
          case "error":
            exact(payload,["code"]); normalized={code:id(payload.code)};break;
          case "tool.start":
          case "tool.progress":
          case "tool.end": {
            exact(payload,["toolId","category"]);
            const toolId=id(payload.toolId),category=id(payload.category);
            require(kind==="tool.start" ? !seenTools.has(toolId)&&seenTools.size<256 :
              activeTools.get(toolId)===category,"tool-scope-or-order");
            normalized={toolId,category};toolAction=()=>{if(kind==="tool.start"){seenTools.add(toolId);activeTools.set(toolId,category);}else if(kind==="tool.end"){activeTools.delete(toolId);}};break;
          }
          case "heartbeat":
            exact(payload,[]); normalized={};break;
          case "run.ended":
            exact(payload,["state"]); require(["completed","cancelled","failed"].includes(payload.state),"invalid-terminal-state");
            normalized={state:payload.state};nextPhase=payload.state;break;
          default: throw new Error("unsupported-event");
        }
      }
      require(seq < 4096,"event-limit");
      // Sequence and event IDs are local to the exact session ledger. A new
      // run requires a separately host-bound session encoder; no reconnect.
      const frame=bounded({type:"event",...ref,eventId:"reference-"+(seq+1),runId,
        seq:seq+1,observedAt,kind,payload:normalized});
      const bytes=JSON.stringify(frame).length*2;
      require(eventBytes+bytes<=4*1024*1024,"event-byte-limit");
      if(toolAction)toolAction();
      if(kind==="run.ended")activeTools.clear();
      seq++;eventBytes+=bytes;lastTime=observedAt;phase=nextPhase;
      return frame;
    },
    // The host has already authorized this exact draft/run; this method is
    // a correlation ledger only, not authorization or delivery.
    registerRequest(target, request) {
      checkedTarget(target);checkActive();
      exact(request,["operation","requestId","draftSha256"]);
      const requestId=id(request.requestId), operation=request.operation;
      require(operations.includes(operation) && supported.includes(operation),"operation-unsupported");
      require(operation==="cancelRun" ? request.draftSha256===null : digest(request.draftSha256),"exact-draft-required");
      require(!requests.has(requestId) && requests.size<256,"duplicate-request-or-limit");
      requests.set(requestId,{operation,state:null});
    },
    receipt(target, report) {
      checkedTarget(target);
      exact(report,["requestId","operation","state"]);
      const requestId=id(report.requestId);
      const request=requests.get(requestId);
      require(request && request.operation===report.operation && Object.hasOwn(ranks,report.state),"unknown-request-or-state");
      require(request.state===null || (!finish.has(request.state) && ranks[report.state]>ranks[request.state]),"nonmonotonic-receipt");
      const frame=bounded({type:"receipt",...ref,requestId,runId,operation:request.operation,state:report.state});
      request.state=report.state;
      // Never set phase on a receipt, including cancel handled.
      return frame;
    },
    state() { return revoked?"disconnected":phase; },
    revoke() { revoked=true;requests.clear();activeTools.clear();seenTools.clear(); },
  });
}
/** Immutable comparison reference for future review adapters. This is NOT
 * a v1 frame, proof of Git contents, review execution or finding submission.
 * The trusted host must resolve the base/head OIDs independently. */
export function referenceReviewContext(input) {
  exact(input,["ref","transportId","runId","comparison"]);
  const ref=identity(input.ref,refFields),runId=id(input.runId),transportId=id(input.transportId);
  exact(input.comparison,["baseOid","headOid"]);
  const {baseOid,headOid}=input.comparison;
  const oid = v => typeof v==="string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v) && !/^0+$/.test(v);
  require(oid(baseOid)&&oid(headOid)&&baseOid.length===headOid.length,"invalid-comparison-oid");
  return Object.freeze({ref:Object.freeze(ref),transportId,runId,comparison:Object.freeze({baseOid,headOid}),
    availability:"unsupported-by-v1-reference"});
}
