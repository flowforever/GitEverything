import {createOpenCodeV2Reference,OPENCODE_REFERENCE_SCOPE,OPENCODE_REFERENCE_VERSION,OPENCODE_REFERENCE_COMMIT} from "./opencode-v2-reference.mjs";
const adapter=createOpenCodeV2Reference({
  scope:OPENCODE_REFERENCE_SCOPE,version:OPENCODE_REFERENCE_VERSION,sourceCommit:OPENCODE_REFERENCE_COMMIT,
  binding:{ref:{adapterId:"A",connectionId:"C",accountId:"U",repoId:"R",worktreeId:"W",generation:"G",sessionId:"ses_fixture"},transportId:"T",runId:"run"},
  location:{directory:"/ge-fixture/worktree"},projectId:"project",requestedCapabilities:["startSession","subscribeEvents","sendMessage","cancelRun"],
});
const noAuthority:false=adapter.nativeAuthority;
const toolStates:("streaming"|"running"|"completed"|"failed")[]=adapter.takeToolObservations().map(x=>x.status);
void [noAuthority,toolStates,adapter.capabilities.review];
// @ts-expect-error no generic provider launch
adapter.launch("arbitrary");
// @ts-expect-error unsupported request
adapter.review();
