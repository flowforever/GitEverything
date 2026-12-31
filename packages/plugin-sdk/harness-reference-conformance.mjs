// The single existing Core Harness Protocol v1 encoder remains the contract.
// This fixed test helper does not register or launch any actual provider.
import {fixtureBinding,runPiRpcReferenceConformanceFixture} from "./pi-rpc-reference-demo.mjs";
import {runOpenCodeV2ReferenceFixture} from "./opencode-v2-reference-demo.mjs";
import {pathToFileURL} from "node:url";
import {HARNESS_CAPABILITIES} from "./harness-reference.mjs";

const FIXTURE_PROVIDERS=Object.freeze(["pi","opencode"]);
const SCENARIOS=Object.freeze({completed:"tool-complete",cancelled:"tool-cancel",failed:"tool-run-failure"});
const OPEN_SCENARIOS=Object.freeze({completed:"success",cancelled:"cancel",failed:"failure"});
const CAPS=["startSession","subscribeEvents","sendMessage","cancelRun"];
function need(v,reason){if(!v)throw Error("harness-reference-conformance:"+reason);}
export function referenceFixtureRegistration(provider){
  need(FIXTURE_PROVIDERS.includes(provider),"provider-unsupported");
  return Object.freeze({
    provider,protocolVersion:1,registration:"fresh-host-launched-fixture",
    capabilities:Object.freeze(Object.fromEntries(HARNESS_CAPABILITIES.map(c=>[c,CAPS.includes(c)?"synthetic-reference-only":"unsupported"]))),
    nativeAuthority:false,providerInteropVerified:false,releaseEligible:false,
  });
}
/** Fixed built-in fixtures, not a generic plugin registry or execution broker.
 * Only fixed OpenCode and Pi Agent references can register here. */
export async function runHarnessReferenceConformance(provider,outcome){
  const registration=referenceFixtureRegistration(provider);
  need(Object.hasOwn(SCENARIOS,outcome),"outcome-unsupported");
  let binding,frames,result,draft,requestId,cancelId;
  if(provider==="pi"){
    binding=fixtureBinding();result=await runPiRpcReferenceConformanceFixture(SCENARIOS[outcome]);frames=result.frames;
    draft="Synthetic reference prompt";requestId="pi-fixture-2";cancelId="cancel-pi-fixture-2";
    need(result.syntheticSubprocess===true&&result.childExit===0,"pi-fixture-not-owned");
  }else{
    result=await runOpenCodeV2ReferenceFixture(OPEN_SCENARIOS[outcome]);binding=result.binding;frames=result.frames;
    draft="Synthetic text 🧪";requestId="msg_prompt";cancelId="cancel-fixture";
    need(result.syntheticLoopback===true,"opencode-fixture-not-owned");
  }
  need(result.terminal===outcome&&result.providerInteropVerified===false&&result.nativeAuthority===false&&result.releaseEligible===false,"fixture-boundary");
  need(JSON.stringify(result.capabilities)===JSON.stringify(registration.capabilities),"capability-drift");
  return {registration,binding,frames,draft,requestId,cancelId,terminal:outcome};
}

// Exact developer CLI for invoking from test runtimes that rewrite import.meta.url.
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{need(process.argv.length===4,"cli-arguments");process.stdout.write(JSON.stringify(await runHarnessReferenceConformance(process.argv[2],process.argv[3]))+"\n");}
  catch{process.stderr.write("synthetic-harness-conformance-rejected\n");process.exitCode=1;}
}
