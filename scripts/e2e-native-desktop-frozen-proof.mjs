// Consumer evidence keeps original instrumented build identity separate from
// the exact current Case source. Ordinary same-run canonical assertions remain.
import assert from 'node:assert/strict';import path from 'node:path';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {sourceIdentity} from './e2e-source-identity.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
export function validateFrozenDesktopProof(proof,manifest,rawManifest,instrumentation,identity,binaryHash,env=process.env){
 assert.equal(proof.schemaVersion,2);assert.equal(proof.scope,'immutable-frozen-desktop-webdriver-functional-only');assert.equal(proof.caseResultsReused,false);assert.equal(proof.signedReleaseClaim,false);assert.equal(proof.currentBuildByteEquivalenceClaim,false);
 assert.equal(proof.currentTest.source,env.GITHUB_SHA);assert.equal(proof.currentTest.tree,identity.sourceTree);assert.equal(String(proof.currentTest.run),env.GITHUB_RUN_ID);assert.equal(String(proof.currentTest.attempt),env.GITHUB_RUN_ATTEMPT);assert.deepEqual(proof.currentTest.sourceIdentity,identity);assert.equal(identity.productEquivalent,true);assert.equal(identity.releaseVerified,false);
 const h=proof.historicalBuild;assert.equal(hash(rawManifest),h.manifestSha256);assert.equal(manifest.platform,proof.platform);assert.equal(manifest.builderJobId,h.job.jobId);assert.equal(manifest.producer.source,h.producer.source);assert.equal(manifest.producer.tree,h.producer.tree);assert.deepEqual(manifest.producer.sourceIdentity,h.sourceIdentity);assert.equal(h.sourceIdentity.baselineSha,identity.baselineSha);assert.equal(h.sourceIdentity.baselineTree,identity.baselineTree);assert.equal(h.sourceIdentity.productEquivalent,true);
 assert.equal(instrumentation.sourceSha,h.producer.source);assert.equal(instrumentation.sourceTree,h.producer.tree);assert.equal(binaryHash,h.binarySha256);assert.equal(h.binarySha256,manifest.files[proof.platform==='windows'?'gitdesktop.exe':'gitdesktop'].sha256);return h.sourceIdentity;
}
export function verifyDesktopInstrumentation(out,instrumentation){
 if(process.env.GE_FROZEN_DESKTOP_RUNTIME!=='1'){assert.equal(instrumentation.sourceSha,process.env.GITHUB_SHA);return null;}
 assert.equal(process.env.GITHUB_REF,process.platform==='darwin'?'refs/heads/test/e2e-native-functional-frozen-macos-diagnostics-retry':'refs/heads/test/e2e-native-functional-frozen');const raw=readFileSync(path.join(out,'frozen-desktop-manifest.json'));const p=JSON.parse(readFileSync(path.join(out,'frozen-desktop-provenance.json'),'utf8'));
 return validateFrozenDesktopProof(p,JSON.parse(raw),raw,instrumentation,sourceIdentity(),hash(readFileSync(process.env.GE_NATIVE_BIN)));
}
