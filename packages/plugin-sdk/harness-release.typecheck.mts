import type {HarnessReleaseBuildInputs} from "@giteverything/plugin-sdk/harness-release";
import {harnessReleaseCapabilityStatus,inspectHarnessReferenceReleaseTrace,prepareHarnessReleaseBuild,inspectHarnessReleaseBuild} from "@giteverything/plugin-sdk/harness-release";
declare const args:HarnessReleaseBuildInputs;
const draft=prepareHarnessReleaseBuild(args);
const proof=inspectHarnessReleaseBuild({...args,body:draft.body,signature:"untrusted detached signature"});
const neverEligible:false=proof.releaseEligible;
const noProvider:false=harnessReleaseCapabilityStatus("opencode","1.2.3").providerInteropVerified;
const noTransport:false=inspectHarnessReferenceReleaseTrace(args.referenceTrace).nativeTransportVerified;
void [neverEligible,noProvider,noTransport];
// @ts-expect-error built-ins are not external release providers
harnessReleaseCapabilityStatus("codex","1.2.3");
