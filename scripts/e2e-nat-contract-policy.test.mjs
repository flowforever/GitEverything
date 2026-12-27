import assert from "node:assert/strict";
import { test } from "node:test";
import {createHash} from "node:crypto";
import {verifyWatchedMrBackendProof} from "./e2e-case-admission.mjs";
import {BACKEND_CHECKS} from "./e2e-backend-contract.mjs";
import {
  verifyNat007ContractCase,
  NAT007_CONTRACT_POLICY,
  NAT007_BACKEND_NAMES,
  nat007ContractPolicy,
} from "./e2e-nat-contract-policy.mjs";

const packet = () => ({
  platform: "linux",
  profile: "all-contract",
  outcome: "passed",
  exitCode: 0,
  reportSha256: "a".repeat(64),
  actualTests: { total: 11, passed: 11, failed: 0, pending: 0 },
  cases: [
    {
      id: "GE-NAT-007",
      level: "contract",
      platform: "linux",
      result: "subchecks-passed",
      assertions: NAT007_CONTRACT_POLICY.map(([path, title]) => ({
        path,
        title,
        fullName: "suite " + title,
        status: "passed",
      })),
    },
  ],
});
test("exact Linux contract scope and fixed actual named assertions", () => {
  assert.equal(
    nat007ContractPolicy({
      caseId: "GE-NAT-007",
      level: "contract",
      platform: "linux",
    }),
    NAT007_CONTRACT_POLICY,
  NAT007_BACKEND_NAMES,
  );
  for (const env of [
    { caseId: "GE-NAT-007", level: "native", platform: "linux" },
    { caseId: "GE-NAT-007", level: "contract", platform: "windows" },
    { caseId: "GE-WT-002", level: "contract", platform: "linux" },
  ])
    assert.equal(nat007ContractPolicy(env), null);
  verifyNat007ContractCase(packet(), "linux", "GE-NAT-007");
});
test("refuses failed, missing, duplicate, wrong path, partial and pending assertions", () => {
  for (const mutate of [
    (r) => (r.outcome = "failed"),
    (r) => r.cases[0].assertions.pop(),
    (r) => (r.cases[0].assertions[0] = r.cases[0].assertions[1]),
    (r) => (r.cases[0].assertions[0].path = "src/test/fake.test.ts"),
    (r) => (r.cases[0].assertions[0].status = "pending"),
    (r) => (r.actualTests.failed = 1),
    (r) => (r.actualTests.pending = 1),
    (r) => r.cases.push(r.cases[0]),
  ]) {
    const r = packet();
    mutate(r);
    assert.throws(() => verifyNat007ContractCase(r, "linux", "GE-NAT-007"));
  }
});

test("diagnostics contract requires exact backend case, same attempt and source, no implicit renderer credit",()=>{
  assert.deepEqual(BACKEND_CHECKS["GE-NAT-007"], NAT007_BACKEND_NAMES);
  assert.equal(NAT007_BACKEND_NAMES.length,12);
  const parent={caseId:"GE-NAT-007",level:"contract",platform:"linux",runId:10,attempt:2,jobId:11,artifactId:12,testedSourceSha:"a".repeat(40),testedTree:"b".repeat(40),baselineSha:"c".repeat(40),baselineTree:"d".repeat(40)};
  const report={schemaVersion:1,layer:"backend-contract",platform:"linux",outcome:"subchecks-passed",exitCode:0,githubRunId:"10",sourceSha:parent.testedSourceSha,sourceTree:parent.testedTree,
      sourceIdentity:{sourceSha:parent.testedSourceSha,sourceTree:parent.testedTree,baselineSha:parent.baselineSha,baselineTree:parent.baselineTree,checkedBase:parent.baselineSha,productEquivalent:true,sourceRelation:"exact-product-test-only-delta",nonTestChanges:[]},
      logSha256:"a".repeat(64),summaries:[{outcome:"ok",passed:12,failed:0,ignored:0,measured:0,filtered:0}],
      cases:[{id:"GE-NAT-007",assertions:NAT007_BACKEND_NAMES.map(name=>({name,result:"passed"}))}]};
  const bind=(r)=>{const reportText=JSON.stringify(r);return {...parent,backendProof:{runId:10,attempt:2,jobId:14,artifactId:15,jobConclusion:"success",artifactSha256:"1".repeat(64),reportText,reportSha256:createHash("sha256").update(reportText).digest("hex")}};};
  verifyWatchedMrBackendProof(bind(report));
  assert.throws(()=>verifyWatchedMrBackendProof(parent));
  const old=bind(report);old.backendProof.attempt=1;
  assert.throws(()=>verifyWatchedMrBackendProof(old));
  assert.throws(()=>verifyWatchedMrBackendProof({...bind(report),level:"renderer-e2e"}));
  for(const mutate of [r=>r.cases[0].assertions.pop(),r=>r.cases[0].assertions.push(r.cases[0].assertions[0]),r=>r.cases[0].assertions[0].result="failed",r=>r.sourceTree="f".repeat(40),r=>r.cases=[]]){
    const bad=structuredClone(report);mutate(bad);assert.throws(()=>verifyWatchedMrBackendProof(bind(bad)));
  }
});
