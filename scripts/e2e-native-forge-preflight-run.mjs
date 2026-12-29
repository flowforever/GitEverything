// Actual CLI protocol preflight ONLY. Never claims app/GUI, native Case,
// real account, or baseline admission. Requires the real kernel namespace.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,lstatSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareNativeForgePreflight,VERSIONS} from './e2e-native-forge-preflight.mjs';
import {sourceIdentity} from './e2e-source-identity.mjs';

export const PIN_SHA256='d642b6139f2d2e380b328ec95cb72034aae8513b464b0ec65cf667b8f224a4fc';
const pinPath=new URL('../test/e2e/forge/cli-pins.json',import.meta.url);
export function reviewedPins(raw) {
 assert.equal(createHash('sha256').update(raw).digest('hex'),PIN_SHA256,'reviewed exact CLI pins differ');
 const p=JSON.parse(raw);
 assert.equal(p.schemaVersion,1);assert.equal(p.platform,'linux-amd64');
 for(const tool of ['gh','glab']){
  assert.equal(p[tool].version,VERSIONS[tool]);assert.equal(p[tool].path,'/opt/ge-e2e-forge-bin/'+tool);
  assert.match(p[tool].sha256,/^[a-f0-9]{64}$/);assert.match(p[tool].packageSha256,/^[a-f0-9]{64}$/);
 }
 return p;
}
async function main(){
 assert.equal(process.arch,'x64');assert.equal(process.platform,'linux');
 assert.equal(process.env.GE_NATIVE_SCENARIO,'forge');
 const pins=reviewedPins(readFileSync(pinPath));
 const out=realpathSync(process.env.GE_E2E_OUTPUT_DIR);
 assert.equal(path.dirname(out),realpathSync(process.env.RUNNER_TEMP));
 assert.equal(out,process.env.GE_E2E_OUTPUT_DIR);
 assert.ok(lstatSync(out).isDirectory()&&lstatSync(out).uid===process.getuid());
 const identity=sourceIdentity();assert.equal(identity.sourceSha,process.env.GITHUB_SHA);
 const fixture=await prepareNativeForgePreflight({pins});
 try{
  const checks=fixture.checks,journal=fixture.journal();
  assert.equal(checks.length,7);
  writeFileSync(path.join(out,'forge-protocol-preflight.json'),JSON.stringify({
    schemaVersion:1,layer:'forge-cli-protocol-preflight',platform:'linux',scenario:'forge',
    outcome:'subchecks-passed',scope:'Genuine pinned gh/glab CLI over private standard-port TLS synthetic Forge only',
    sourceSha:identity.sourceSha,sourceTree:identity.sourceTree,sourceIdentity:identity,
    githubRunId:process.env.GITHUB_RUN_ID,pinsSha256:PIN_SHA256,
    verifiedTools:Object.fromEntries(['gh','glab'].map(t=>[t,{version:pins[t].version,sha256:pins[t].sha256,packageSha256:pins[t].packageSha256}])),
    checks,journal,guiExecuted:false,realAccountUsed:false,caseAdmitted:false
  },null,2)+'\n',{flag:'wx',mode:0o600});
 }finally{await fixture.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) await main();
