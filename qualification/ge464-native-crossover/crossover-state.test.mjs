import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("./assets/crossover.js",import.meta.url),"utf8");
function fixture(){
  const seen=[];
  class Elem{
    constructor(){this.children=[];this.textContent="";this.value="";this.scrollTop=0;this.hidden=true}
    append(e){if(e.fragment)this.children.push(...e.children);else this.children.push(e)}
    get childElementCount(){return this.children.length}
    get firstElementChild(){return this.children[0]}
    get lastElementChild(){return this.children.at(-1)}
  }
  const nodes=Object.fromEntries(["#title","#draft","#code-scroll","#code","#tabs"].map(x=>[x,new Elem()]));
  const window={__TAURI__:{core:{invoke:(_cmd,args)=>{seen.push(args);return Promise.resolve()}}}};
  const document={querySelector:x=>nodes[x],createElement:()=>new Elem(),createDocumentFragment:()=>Object.assign(new Elem(),{fragment:true})};
  vm.runInNewContext(source,{window,document,requestAnimationFrame:f=>f(),Number,Promise});
  return {window,nodes,seen};
}
test("cold content config builds actual synthetic file rows; warm read does not rewrite state",async()=>{
 const f=fixture();
 await f.window.crossConfigure(11,7,172);
 assert.equal(f.nodes["#code"].childElementCount,2000);
 assert.equal(f.seen.at(-1).checkpointText,"draft-7-v1|file-7.ts@revision-1|doc-7 line-0|doc-7 line-1999");
 assert.equal(f.seen.at(-1).checkpointScroll,172);
 const rows=f.nodes["#code"].children;
 f.nodes["#draft"].value="unexpected";
 f.nodes["#code-scroll"].scrollTop=199;
 await f.window.crossRead(12,"bench_resumed");
 assert.equal(f.nodes["#code"].children,rows);
 assert.equal(f.nodes["#draft"].value,"unexpected");
 assert.equal(f.seen.at(-1).checkpointScroll,199); // host must fail mismatched receipt, not auto-reset.
 await assert.rejects(f.window.crossConfigure(13,7,172),/invalid synthetic fresh doc/);
});
test("logical shell labels not native content; shell pulse without code rendering",async()=>{
 const f=fixture();await f.window.crossShell(1,20);assert.equal(f.nodes["#tabs"].childElementCount,20);
 assert.equal(f.nodes["#code"].childElementCount,0);
 await f.window.crossPulse(2);assert.equal(f.seen.at(-1).kind,"bench_pulse");
 await assert.rejects(f.window.crossConfigure(3,1,130),/invalid synthetic fresh doc/);
});
