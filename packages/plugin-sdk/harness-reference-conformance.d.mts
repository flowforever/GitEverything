import type {HarnessCapability,ReferenceBinding,ReferenceFrame,ReferenceHandshake,ReferenceReceipt,TerminalState} from "./harness-reference.mjs";
export type FixtureHarnessProvider="pi"|"opencode";
export interface FixtureHarnessRegistration {
  readonly provider:FixtureHarnessProvider;
  readonly protocolVersion:1;
  readonly registration:"fresh-host-launched-fixture";
  readonly capabilities:Readonly<Record<HarnessCapability,"synthetic-reference-only"|"unsupported">>;
  readonly nativeAuthority:false;
  readonly providerInteropVerified:false;
  readonly releaseEligible:false;
}
export function referenceFixtureRegistration(provider:FixtureHarnessProvider):FixtureHarnessRegistration;
export function runHarnessReferenceConformance(provider:FixtureHarnessProvider,outcome:TerminalState):Promise<{
  registration:FixtureHarnessRegistration;binding:ReferenceBinding;
  frames:(ReferenceFrame|ReferenceHandshake|ReferenceReceipt)[];
  draft:string;requestId:string;cancelId:string;terminal:TerminalState;
}>;
