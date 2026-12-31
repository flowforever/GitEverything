import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {decodeThemeResource} from "../packages/plugin-api/theme-resource.mjs";
import {validateManifestText} from "../packages/plugin-sdk/index.mjs";
const original=JSON.parse(readFileSync(new URL("../examples/plugins/theme-resource/manifest.json",import.meta.url),"utf8"));
const validate=m=>validateManifestText(JSON.stringify(m),{appVersion:"0.15.111"});
const theme=original.contributes.themes[0];
test("theme-only v1 example validates both canonical accessible light/dark resources",()=>{
  const r=validate(original);
  assert.equal(r.ok,true);assert.equal(r.enableEligible,true);
  assert.equal(r.manifest.contributes.themes.length,2);
  assert.ok(original.contributes.themes.every(x=>decodeThemeResource(x)));
  assert.ok(Object.isFrozen(decodeThemeResource(theme).tokens));
});
test("unknown keys, noncanonical colors, low contrast and invalid resource versions are rejected",()=>{
  for(const change of [{resourceVersion:2},{mode:"system"},{title:"\u202ehidden"},{tokens:{...theme.tokens,primary:"url(https://evil.invalid)"}},{tokens:{...theme.tokens,primary:"#24518b"}},{tokens:{...theme.tokens,primary:"#FFFFFF"}},{tokens:{...theme.tokens,primaryForeground:"#24518B"}},{tokens:{...theme.tokens,accent:"#222222"}},{tokens:{...theme.tokens,ring:"#FFFFFF"}},{tokens:{...theme.tokens,ring:"#12345678"}},{tokens:{...theme.tokens,"--background":"#000000"}},{css:"body{display:none}"},{id:"con"}]){
    const bad={...theme,...change},m=structuredClone(original);m.contributes.themes[0]=bad;
    assert.equal(decodeThemeResource(bad),null,JSON.stringify(change));
    assert.equal(validate(m).ok,false,JSON.stringify(change));
  }
});
test("no theme permissions, activation, mixed contributions, duplicate entries or v2 descriptors",()=>{
  for(const mutate of [
    m=>m.permissions=[{capability:"snapshot.read",scope:"activeRepo"}],
    m=>m.activationEvents=["onStartup"],
    m=>m.contributes.views=[{id:"x",kind:"dashboard",title:"X",location:"repo.tab",sections:[{title:"S",items:[{label:"L",value:"V"}]}]}],
    m=>m.contributes.reviewProfiles=[{id:"review",title:"R",prompt:"Read"}],
    m=>m.contributes.themes=null,m=>m.contributes.themes=[],
    m=>m.contributes.themes=[theme,theme],m=>m.contributes.themes=Array.from({length:9},(_,i)=>({...theme,id:"t"+i})),
    m=>m.schemaVersion=2,
  ]){
    const m=structuredClone(original);mutate(m);assert.equal(validate(m).ok,false);
  }
  const raw=JSON.stringify(original).replace('"ring":"#376DA1"','"ring":"#376DA1","ring":"#000000"');
  assert.equal(validateManifestText(raw,{appVersion:"0.15.111"}).ok,false);
});
