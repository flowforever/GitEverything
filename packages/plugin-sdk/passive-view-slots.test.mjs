import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {validateManifestText} from "./index.mjs";
const example=JSON.parse(readFileSync(new URL("../../examples/plugins/passive-workflow-guide/manifest.json",import.meta.url),"utf8"));
const slots=["repo.changes","repo.history","repo.worktrees","mr.conversation","mr.diff","mr.review","myWork.issues"];
const validate=m=>validateManifestText(JSON.stringify(m),{appVersion:"0.15.111"});
test("all seven declared passive slots validate the exact example and static text form",()=>{
  assert.deepEqual(example.contributes.views.map(v=>v.location),slots);
  assert.equal(validate(example).ok,true);
  assert.equal(validate(example).enableEligible,true);
  const m=structuredClone(example);
  for(const v of m.contributes.views){delete v.nodes;v.kind="dashboard";v.sections=[{title:"Info",items:[{label:"Scope",value:"Static"}]}];}
  assert.equal(validate(m).ok,true);
});
test("passive slots never accept host command buttons or arbitrary slot names",()=>{
  for(const slot of slots){
    for(const commandId of ["repo.changes","myWork.mine","myWork.issues"]){
      const m=structuredClone(example);m.contributes.views=[{id:"guide",title:"Guide",kind:"structured",location:slot,nodes:[{id:"action",type:"button",label:"Action",enabled:false,commandId}]}];
      assert.equal(validate(m).ok,false,slot+" "+commandId);
    }
  }
  const bad=structuredClone(example);bad.contributes.views[0].location="arbitrary.slot";assert.equal(validate(bad).ok,false);
});
