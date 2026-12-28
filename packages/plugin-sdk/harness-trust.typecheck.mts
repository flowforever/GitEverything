import {inspectHarnessTrustInputs,inspectHarnessTrustArtifactPair,type HarnessTrustPairArgs} from "./harness-trust.mjs";
import {inspectLocalHarnessPackage} from "./source-resolver.mjs";
declare const args:HarnessTrustPairArgs;
const offline=inspectHarnessTrustInputs(args);
const a:false=offline.authority;
const b:false=inspectLocalHarnessPackage(args.files,args).enableEligible;
const c:false=inspectHarnessTrustArtifactPair(args).connectionAuthorized;
// @ts-expect-error metadata-only API cannot pair a companion
inspectHarnessTrustArtifactPair(args).connect();
void [a,b,c];
