import {createHarnessReference, referenceReviewContext, type ReferenceBinding, type ReferenceFrame} from "./harness-reference.mjs";
const target: ReferenceBinding = {ref:{adapterId:"a",connectionId:"b",accountId:"c",repoId:"d",worktreeId:"e",generation:"f",sessionId:"g"},transportId:"t",runId:"r"};
const adapter=createHarnessReference(target,["startSession","subscribeEvents","cancelRun"]);
const frame: ReferenceFrame=adapter.event(target,{kind:"run.started",payload:{},observedAt:"2026-01-01T00:00:00.000Z"});
void frame;
const review=referenceReviewContext({...target,comparison:{baseOid:"a".repeat(40),headOid:"b".repeat(40)}});
void review;
// @ts-expect-error this reference cannot emit a finding
adapter.event(target,{kind:"review.finding",payload:{},observedAt:"2026-01-01T00:00:00.000Z"});
// @ts-expect-error cancellation receipt is not a terminal event
adapter.event(target,{kind:"run.ended",payload:{state:"handled"},observedAt:"2026-01-01T00:00:00.000Z"});
// @ts-expect-error declare real review only after a separate adapter contract
createHarnessReference(target,["review"]);
// @ts-expect-error cancel must not carry a draft
adapter.registerRequest(target,{operation:"cancelRun",requestId:"c",draftSha256:"a".repeat(64)});
// @ts-expect-error exact context fields cannot be omitted
createHarnessReference({ref:target.ref,runId:target.runId},["subscribeEvents"]);
