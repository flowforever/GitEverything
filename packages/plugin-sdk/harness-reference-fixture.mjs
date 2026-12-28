// Fixed generic protocol vector only. No provider or user inputs can select
// an executable, account, repository, prompt, or capability.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createHarnessReference,referenceReviewContext} from "./harness-reference.mjs";
const FIXTURE=new URL("./harness-reference.fixture.json",import.meta.url);
export function fixtureTranscript(){
  const {binding,available,steps,comparison}=JSON.parse(readFileSync(FIXTURE,"utf8"));
  const adapter=createHarnessReference(binding,available);
  if(adapter.capabilitySupport.review.status!=="unsupported"||referenceReviewContext({...binding,comparison}).availability!=="unsupported-by-v1-reference")throw Error("unsupported-review-vector");
  const frames=[adapter.hello()];
  for(const step of steps){
    if(step.kind==="request")adapter.registerRequest(binding,step.request);
    else if(step.kind==="event")frames.push(adapter.event(binding,step.observation));
    else if(step.kind==="receipt"){
      frames.push(adapter.receipt(binding,step.report));
      if(adapter.state()!=="working")throw Error("nonterminal-receipt");
    }else throw Error("unknown-fixture-step");
  }
  if(adapter.state()!=="cancelled")throw Error("missing-fixture-terminal");
  return Buffer.from(frames.map(frame=>JSON.stringify(frame)+"\n").join(""),"utf8");
}
export function verifyFixtureTranscript(raw){
  if(!Buffer.isBuffer(raw)||!raw.equals(fixtureTranscript()))throw Error("synthetic-fixture-rejected");
  return true;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.length!==3)throw Error("unexpected-fixture-command");
    if(process.argv[2]==="--emit-fixture")process.stdout.write(fixtureTranscript());
    else if(process.argv[2]==="--verify-fixture"){
      const chunks=[];let size=0;
      for await(const chunk of process.stdin){size+=chunk.length;if(size>4*1024*1024)throw Error("fixture-limit");chunks.push(chunk);}
      verifyFixtureTranscript(Buffer.concat(chunks));console.log("synthetic-fixture-verified");
    }else throw Error("unexpected-fixture-command");
  }catch{console.error("synthetic-fixture-rejected");process.exitCode=1;}
}
