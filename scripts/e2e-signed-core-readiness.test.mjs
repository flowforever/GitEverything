import test from "node:test";
import assert from "node:assert/strict";
import {blankCatalog,validate} from "./e2e-signed-core-readiness.mjs";
test("separate pending signed core, all 27 cells remain unverified",()=>{
  const d=validate(blankCatalog());assert.equal(d.required,27);assert.equal(d.verified,0);assert.equal(d.complete,false);
});
test("reject unsupported signed evidence and missing core scopes",()=>{
  for(const mutate of [
    x=>x.release.version="0.15.110",x=>x.cells.pop(),x=>x.cells[0].platforms.pop(),
    x=>x.cells[1].verifiedResults.push({platform:"linux",result:"passed"}),
    x=>x.cells[2].admissionPolicy="passed",x=>x.pilotEvidenceAdmissible=true,x=>x.functionalCoverageSeparate=false,
    x=>x.cells[2].id=x.cells[1].id,x=>x.cells[3].requiredEvidence.pop()
  ]){const y=blankCatalog();mutate(y);assert.throws(()=>validate(y));}
});
