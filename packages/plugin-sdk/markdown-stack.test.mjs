import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateManifestText } from "./index.mjs";
const sample=JSON.parse(readFileSync(new URL("../../examples/plugins/markdown-stack-guide/manifest.json",import.meta.url),"utf8"));
const check=m=>validateManifestText(JSON.stringify(m),{appVersion:"0.15.111"});
const progress=id=>({type:"progress",id,label:"Progress",value:50});
const stack=(id,children)=>({type:"stack",id,label:"Group",children});
const markdown=(id,content)=>({type:"markdown",id,label:"Notes",content});
test("read-only Markdown and stack example validates all three supported surfaces; old example still valid",()=>{
  const valid=check(sample);assert.ok(valid.ok);assert.equal(valid.enableEligible,true);
  const original=JSON.parse(readFileSync(new URL("../../examples/plugins/structured-dashboard/manifest.json",import.meta.url),"utf8"));
  assert.ok(check(original).ok);
  const m=structuredClone(sample);
  m.contributes.views[0].nodes=[markdown("literal","<script src=x></script> [link](https://example.invalid) ![img](https://example.invalid/x)")];
  assert.ok(check(m).ok); // literal string only, not a URL, HTML or event channel
});
test("strict Markdown bytes/lines/control and stack depth/children/unique total-node budget",()=>{
  const button={type:"button",id:"action",label:"Open",commandId:"repo.history",enabled:true};
  const bad=[
    [markdown("bad","")],[markdown("bad"," \n ")],[markdown("bad","a\u0000b")],
    [markdown("bad","a\tb")],[markdown("bad","a\rb")],[markdown("bad","a\u202eb")],[markdown("bad","a\ufeffb")],[markdown("bad","a\u061cb")],[markdown("bad","a\u200eb")],[markdown("bad","a\u200fb")],[markdown("bad","a\u2028b")],[markdown("bad","a\u2029b")],[markdown("bad","\ud800")],
    [markdown("bad","é".repeat(257))],[markdown("bad",Array(65).fill("x").join("\n"))],
    [markdown("bad",Array(10).fill("x".repeat(512)).join("\n"))],
    [{...markdown("bad","x"),url:"https://example.invalid"}],
    [stack("group",[])],[stack("group",[button])],[stack("group",[stack("nested",[progress("p")])])],
    [stack("group",Array.from({length:9},(_,i)=>progress("p"+i)))],
    [stack("same",[progress("same")])],[stack("g",[progress("p")]),progress("p")],
    [stack("g1",Array.from({length:8},(_,i)=>progress("a"+i))),stack("g2",Array.from({length:8},(_,i)=>progress("b"+i)))],
  ];
  for(const nodes of bad){const m=structuredClone(sample);m.contributes.views[0].nodes=nodes;assert.equal(check(m).ok,false,JSON.stringify(nodes).slice(0,160));}
  const m=structuredClone(sample);m.contributes.views[2].nodes=[stack("g",[button])];assert.equal(check(m).ok,false);
});

test("old structured labels and table cells retain internal FEFF",()=>{
  const m=structuredClone(sample);const legacy={...progress("p"),label:"a\ufeffb"};
  m.contributes.views[0].nodes=[legacy,{type:"table",id:"t",label:"a\ufeffb",columns:[{id:"c",label:"a\ufeffb"}],rows:[{id:"r",cells:["a\ufeffb"]}]}];
  assert.ok(check(m).ok);
});
