// Fixed non-executing synthetic data example. Writes only fixture JSONL.
import { createHarnessReference } from "./harness-reference.mjs";
const binding = {
  ref: {
    adapterId:"fixture.node",connectionId:"connection-A",accountId:"account-A",
    repoId:"repo-A",worktreeId:"tree-A",generation:"gen-A",sessionId:"session-A",
  },
  transportId:"transport-A",runId:"run-A",
};
const adapter = createHarnessReference(binding,["startSession","subscribeEvents","sendMessage","cancelRun"]);
const emit = frame => console.log(JSON.stringify(frame));
const event = (kind,payload,observedAt) => emit(adapter.event(binding,{kind,payload,observedAt}));
emit(adapter.hello());
event("run.started",{},"2026-01-01T00:00:01.000Z");
const send = {operation:"sendMessage",requestId:"send-A",draftSha256:"a".repeat(64)};
adapter.registerRequest(binding,send);
emit(adapter.receipt(binding,{operation:send.operation,requestId:send.requestId,state:"received"}));
event("message.delta",{text:"Fixed synthetic response"},"2026-01-01T00:00:02.000Z");
emit(adapter.receipt(binding,{operation:send.operation,requestId:send.requestId,state:"handled"}));
const cancel = {operation:"cancelRun",requestId:"cancel-A",draftSha256:null};
adapter.registerRequest(binding,cancel);
emit(adapter.receipt(binding,{operation:cancel.operation,requestId:cancel.requestId,state:"handled"}));
event("run.ended",{state:"cancelled"},"2026-01-01T00:00:03.000Z");
