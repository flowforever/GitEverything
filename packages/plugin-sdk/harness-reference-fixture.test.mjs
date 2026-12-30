import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {fixtureTranscript} from "./harness-reference-fixture.mjs";
const script=fileURLToPath(new URL("./harness-reference-fixture.mjs",import.meta.url));
const launch=(mode,input)=>execFileSync(process.execPath,[script,mode],{input,timeout:5000,maxBuffer:4*1024*1024});
test("actual fixed generic reference process preserves exact protocol vector and distinct cancellation terminal",()=>{
  const output=launch("--emit-fixture"),expected=fixtureTranscript();
  assert.deepEqual(output,expected);
  assert.equal(createHash("sha256").update(output).digest("hex"),"ac79eb7a59b0233c14754ba2ee396b2ad71097b2577b149ba62aff493ef2bf2a");
  const lines=output.toString("utf8").trimEnd().split("\n").map(JSON.parse);
  assert.equal(lines.length,8);
  assert.equal(lines.find(f=>f.kind==="message.delta").payload.text,"Synthetic 你好 🧪\nSecond line");
  assert.equal(lines.at(-2).type,"receipt");assert.equal(lines.at(-2).state,"handled");
  assert.deepEqual(lines.at(-1).payload,{state:"cancelled"});
});
test("fixed reference verifier rejects foreign stale malformed duplicate truncated extra and oversized bytes",()=>{
  const js=fixtureTranscript(),text=js.toString("utf8");
  assert.equal(launch("--verify-fixture",js).toString().trim(),"synthetic-fixture-verified");
  for(const input of [
    Buffer.from(text.replace('"generation":"gen-A"','"generation":"foreign"')),
    Buffer.from(text.replace('"seq":2','"seq":1')),
    Buffer.from(text.replace('"protocolVersion":1','"protocolVersion":true')),
    Buffer.from(text.replace('"type":"hello"','"type":"hello","type":"hello"')),
    Buffer.from(text.replace('"type":"hello"','"type":"hello","constructor":{}')),
    Buffer.from(text.replace('"state":"cancelled"','"state":"completed"')),
    Buffer.from(text.replace('"payload":{"text":','"payload":{"extra":null,"text":')),
    Buffer.from(text.replaceAll("\n","\r\n")),js.subarray(0,-1),Buffer.concat([js,Buffer.from("{}\n")]),
    Buffer.concat([Buffer.from([0xc3,0x28]),js]),Buffer.from('{"x":"'+ "a".repeat(65536)+'"}\n'),
  ]){
    const r=spawnSync(process.execPath,[script,"--verify-fixture"],{input,timeout:5000,maxBuffer:4*1024*1024});
    assert.equal(r.error,undefined);assert.notEqual(r.status,0);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/synthetic-fixture-rejected/);
  }
});
