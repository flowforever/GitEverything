/** Developer smoke example: installed package only; no native/provider authority. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateManifestText } from "@giteverything/plugin-sdk";
import { MANIFEST_LIMIT_BYTES } from "@giteverything/plugin-api";
import { encodeUserModeHostOperation, validateUserModeHostManifest, validateUserModeActionDeclarations, decodeUserModeActionContext, encodeUserModeActionResult } from "@giteverything/plugin-sdk/user-mode-host";
import { createCapabilityClient } from "@giteverything/plugin-sdk/capability-services";
const [appVersion,sdkVersion]=process.argv.slice(2);
assert.ok(appVersion && sdkVersion);
const root=join(process.cwd(),"node_modules","@giteverything");
assert.equal(typeof MANIFEST_LIMIT_BYTES,"number");
const apiSchema=(await import("@giteverything/plugin-api/user-mode-host.schema.json",{with:{type:"json"}})).default;
assert.equal(apiSchema.properties.schemaVersion.const,5);
const pkg=JSON.parse(readFileSync(join(root,"plugin-sdk","package.json"),"utf8"));
assert.equal(pkg.version,sdkVersion);
for(const subpath of Object.keys(pkg.exports)){
  const module=await import("@giteverything/plugin-sdk"+(subpath==="."?"":subpath.slice(1)));
  assert.ok(Object.keys(module).length);
}
for(const name of ["structured-dashboard","harness-descriptor","passive-workflow-guide"]){
  const raw=readFileSync(join(root,"example-"+name,"manifest.json"),"utf8");
  const r=validateManifestText(raw,{appVersion});
  assert.equal(r.ok,true);
  assert.equal(r.manifest.id,"example."+name);
  assert.equal(r.manifest.runtime.kind,"declarative");
  assert.deepEqual(r.manifest.permissions,[]);
  assert.deepEqual(r.manifest.activationEvents,[]);
}
assert.equal(new TextDecoder().decode(encodeUserModeHostOperation({op:"context"})),'{"op":"context"}');
assert.throws(()=>encodeUserModeHostOperation({op:"snapshot",selection:"foreign",side:"head"}));
const component=new Uint8Array([0,97,115,109,13,0,1,0]); // validation fixture only; not executed.
const manifest={schemaVersion:5,id:"example.smoke",publisher:"example",displayName:"SDK smoke",version:"1.0.0",pluginApiVersion:"1.0.0",
  runtime:{kind:"user-mode-wasm",abi:"user-mode-host-v1",world:"giteverything:extension/user-mode-host@1.0.0",entry:"component.wasm",
    componentBytes:component.length,componentSha256:createHash("sha256").update(component).digest("hex"),
    imports:["giteverything:extension/host-operations@1.0.0"],exports:["abi-version","run"]},
  permissions:[{capability:"snapshot.read",scope:"selected-immutable-files"}],activationEvents:[]};
const valid=await validateUserModeHostManifest(JSON.stringify(manifest),component);
assert.equal(valid.ok,true);assert.equal(valid.executionAuthorized,false);
// Installed typed action contract: explicit symbolic shortcut, exact bound context and inert result.
const action={id:"inspect",title:"Inspect",surfaces:["form","palette"],fields:[{id:"count",label:"Count",kind:"integer",minimum:1,maximum:4}],shortcut:"alt+1"};
assert.equal(validateUserModeActionDeclarations([action]),true);
assert.equal(validateUserModeActionDeclarations([{...action,shortcut:"alt+shift+1"}]),false);
const revision="a".repeat(40);
const context={actionId:action.id,revision,input:{count:2}};
const actionBytes=(value)=>new TextEncoder().encode(JSON.stringify(value));
assert.deepEqual(decodeUserModeActionContext(actionBytes(context),action),context);
assert.equal(decodeUserModeActionContext(actionBytes({...context,actionId:"foreign"}),action),null);
assert.equal(decodeUserModeActionContext(actionBytes({...context,input:{count:5}}),action),null);
const view={title:"Result",summary:"Synthetic",tone:"info",rows:[{label:"Count",value:"2"}]};
assert.deepEqual(JSON.parse(new TextDecoder().decode(encodeUserModeActionResult(action,revision,view))),{schemaVersion:1,actionId:action.id,revision,...view});
assert.throws(()=>encodeUserModeActionResult(action,"foreign",view));
const client=createCapabilityClient({
  async discover(){return {status:"unavailable",reason:"inactive"};},
  async invoke(){throw new Error("No native authority");},
  async subscribe(){throw new Error("No native authority");}
},[{capabilityId:"example.read",versionRange:"1.0.0",optional:true,operations:[{name:"read",kind:"request"}]}]);
assert.deepEqual(await client.discover("example.read","1.0.0"),{status:"unavailable",reason:"inactive",optional:true});
process.stdout.write(JSON.stringify({sdkVersion,exports:Object.keys(pkg.exports).length,inertExamples:3,typedHostCodec:true,typedActionCodec:true,apiSchema:true,nativeRuntimeVerified:false})+"\n");
