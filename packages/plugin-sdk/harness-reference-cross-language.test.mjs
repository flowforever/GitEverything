import assert from "node:assert/strict";
import {execFileSync, spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {createHarnessReference,referenceReviewContext} from "./harness-reference.mjs";
const script=fileURLToPath(new URL("./harness-reference.py",import.meta.url));
const fixture=JSON.parse(readFileSync(new URL("./harness-reference.fixture.json",import.meta.url),"utf8"));
const pythonExecutable=process.platform==="win32"?"python":"python3";
const python=(mode,input)=>execFileSync(pythonExecutable,[script,mode],{input,timeout:5000,maxBuffer:4*1024*1024});
function jsFrames(){
  const {binding,available,steps,comparison}=fixture;
  const adapter=createHarnessReference(binding,available);
  assert.equal(adapter.capabilitySupport.review.status,"unsupported");
  assert.equal(referenceReviewContext({...binding,comparison}).availability,"unsupported-by-v1-reference");
  const frames=[adapter.hello()];
  for(const step of steps){
    if(step.kind==="request") adapter.registerRequest(binding,step.request);
    else if(step.kind==="event") frames.push(adapter.event(binding,step.observation));
    else if(step.kind==="receipt"){
      frames.push(adapter.receipt(binding,step.report));
      assert.equal(adapter.state(),"working");
    }else throw Error("unknown-step");
  }
  assert.equal(adapter.state(),"cancelled");
  return Buffer.from(frames.map(frame=>JSON.stringify(frame)+"\n").join(""),"utf8");
}
test("actual Python and JS SDK independent encoders agree byte-for-byte on the exact shared transcript",()=>{
  const output=python("--emit-fixture");
  const js=jsFrames();
  assert.deepEqual(output,js);
  const lines=output.toString("utf8").trimEnd().split("\n").map(JSON.parse);
  assert.equal(lines.length,8);
  assert.equal(lines.find(f=>f.kind==="message.delta").payload.text,"Synthetic 你好 🧪\nSecond line");
  assert.equal(lines.at(-2).type,"receipt");
  assert.equal(lines.at(-2).state,"handled");
  assert.deepEqual(lines.at(-1).payload,{state:"cancelled"});
});
test("reverse JS-generated exact transcript accepted by actual Python decoder; foreign, stale, malformed, duplicate, truncated, bool, extra rejected",()=>{
  const js=jsFrames();
  assert.equal(python("--verify-fixture",js).toString().trim(),"synthetic-fixture-verified");
  const text=js.toString("utf8");
  const candidates=[
    Buffer.from(text.replace('"generation":"gen-A"','"generation":"foreign"')),
    Buffer.from(text.replace('"seq":2','"seq":1')),
    Buffer.from(text.replace('"protocolVersion":1','"protocolVersion":true')),
    Buffer.from(text.replace('"type":"hello"','"type":"hello","type":"hello"')),
    Buffer.from(text.replace('"type":"hello"','"type":"hello","constructor":{}')),
    Buffer.from(text.replace('"state":"cancelled"','"state":"completed"')),
    Buffer.from(text.replace('"payload":{"text":','"payload":{"extra":null,"text":')),
    Buffer.from(text.replaceAll("\n","\r\n")),
    js.subarray(0,-1),
    Buffer.concat([js,Buffer.from("{}\n")]),
    Buffer.concat([Buffer.from([0xc3,0x28]),js]),
    Buffer.from('{"x":"'+ "a".repeat(65536)+'"}\n'),
  ];
  for(const input of candidates){
    const r=spawnSync(pythonExecutable,[script,"--verify-fixture"],{input,timeout:5000,maxBuffer:4*1024*1024});
    assert.equal(r.error,undefined);
    assert.notEqual(r.status,0);
    assert.equal(r.stdout.length,0);
    assert.match(r.stderr.toString(),/synthetic-fixture-rejected/);
  }
});
