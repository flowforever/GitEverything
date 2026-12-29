import assert from "node:assert/strict";
import test from "node:test";
import {decodeWorkerInvocationAvailability as decode,workerInvocationContract as contract,
  workerInvocationAvailabilityCommand as command} from "./worker-invocation.mjs";
const make = () => ({...contract, kind:"unavailable", blockers:[
  "signed-deployment-unavailable","native-owner-issuer-unavailable","installed-executable-unavailable",
  "os-enforcement-unavailable","hard-resource-limits-unavailable","output-publication-unavailable"]});
test("Worker SDK status exact unavailable report is defensively immutable",()=>{
  const raw=make(),value=decode(raw);
  assert.deepEqual(value,raw);assert.ok(Object.isFrozen(value)&&Object.isFrozen(value.blockers));
  raw.blockers[0]="changed";assert.notEqual(value.blockers[0],raw.blockers[0]);
  assert.equal(command,"preview_worker_invocation_availability");
});
test("Worker SDK rejects successful, forged, missing, unknown, reordered and over-limit status",()=>{
  for(const change of [
    v=>v.kind="ready",v=>v.kind="success",v=>v.schemaVersion=2,v=>v.abi="2.0.0",
    v=>v.maxWallMillis++,v=>v.maxOutputBytes=1,v=>delete v.maxInputBytes,
    v=>v.blockers.pop(),v=>v.blockers.push("extra"),v=>v.blockers.reverse(),
    v=>v.blockers[0]="unknown",v=>v.token="fake",v=>v[Symbol("x")]=true,
    v=>delete v.blockers[2],v=>v.blockers.extra=true,
    v=>Object.defineProperty(v,"kind",{get(){throw new Error("must not call accessor")}}),
    v=>Object.defineProperty(v.blockers,0,{get(){throw new Error("must not call accessor")}}),
  ]){const raw=make();change(raw);assert.equal(decode(raw),undefined);}
  for(const raw of [null,[],{},Object.create(null),new class {}()])assert.equal(decode(raw),undefined);
});
