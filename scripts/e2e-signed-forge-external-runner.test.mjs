import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validProcessTrace,verifyAccountsProof,verifyForgeExternalObservations} from './e2e-signed-forge-external-runner.mjs';
test('rejects ambiguous actual process or synthetic no-op and requires real signed fixture observations',()=>{
 const expect={app:{pid:5,exe:'/fixture/release/app'},tool:'/fixture/bin/glab',net:'net:[1]',mount:'mnt:[2]',uid:1000};
 const row={pid:7,ppid:5,exe:expect.tool,parentExe:expect.app.exe,net:expect.net,mount:expect.mount,uid:expect.uid};
 assert.equal(validProcessTrace(row,expect),true);
 for(const bad of [{ppid:6},{exe:'/other/glab'},{parentExe:'/other/app'},{net:'net:[3]'},{uid:0}])assert.equal(validProcessTrace({...row,...bad},expect),false);
 assert.throws(()=>verifyForgeExternalObservations('watch',[],[],[],[],[]),/missing actual signed UI observations/);
 assert.throws(()=>verifyForgeExternalObservations('mywork',[],[],[1],[2],[{result:'observed-passed-subcheck',scope:'actual published package external UI; non-admission'}]),/changed exact Git/);
 assert.throws(()=>verifyForgeExternalObservations('mywork',[],[],[],[],[{result:'observed-passed-subcheck',scope:'actual published package external UI; non-admission'}]),/attributed/);
});

test('Accounts proof requires two distinct actual visible synthetic account boxes and raw screenshot/OCR digests',()=>{
 const proof={scope:'actual signed Accounts UI positive synthetic account observations',syntheticLogin:'fixture-user',gitlabHost:'gitlab.e2e.test',actualVisibleAccountBoxes:[[1,2,3,4],[1,20,3,24]],observation:{sha256:'a'.repeat(64),ocrSha256:'b'.repeat(64)}};
 assert.doesNotThrow(()=>verifyAccountsProof(proof));
 assert.throws(()=>verifyAccountsProof({...proof,actualVisibleAccountBoxes:[[1,2,3,4],[1,2,3,4]]}));
 assert.throws(()=>verifyAccountsProof({...proof,syntheticLogin:'actual-user'}));
});
