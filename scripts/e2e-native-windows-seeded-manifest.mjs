// Pure manifest construction, used after the existing hosted-only fixture seed and ACL check.
// No startup, profile mutation, external data or credentials.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {realpathSync,lstatSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {legacyFixture} from './e2e-native-app-global.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const variant='windows-seeded-profile-v1';
export function manifest({root,mode,source,run,attempt,createdMs,files}){
 assert.match(root,/^[A-Za-z]:\\(?:[^\\/:*?"<>|]+\\)*ge-native-e2e-[a-f0-9]{32}$/);
 for(const name of root.slice(3).split('\\')){
  assert.ok(name&&name!=='.'&&name!=='..'&&!/[ .]$/.test(name)&&!/[\x00-\x1f\x7f]/.test(name),'nonlocal/special fixture component');
  const stem=name.split('.')[0];
  assert.ok(!/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i.test(stem),'reserved Win32 fixture component');
 }
 assert.ok(['missing','empty','mixed','damage'].includes(mode));
 assert.match(source,/^[a-f0-9]{40}$/);assert.match(run,/^[1-9][0-9]*$/);assert.match(attempt,/^[1-9][0-9]*$/);
 assert.ok(Number.isSafeInteger(createdMs)&&createdMs>0&&Number.isSafeInteger(createdMs+120000));
 const profile=path.win32.join(root,'profile'),repo=path.win32.join(root,'home','FixtureCheckout'),value=legacyFixture(repo);
 if(mode==='mixed')value['settings.json'].settings.recentRepos.push({path:path.win32.join(root,'home','FixtureSibling'),name:'FixtureSibling',alias:'Legacy Sibling Alias',pinned:false,lastOpenedAt:'2026-01-01T00:00:00Z'});
 const expected=['settings.json','pr-review-drafts.json','mr-chats.json',...(mode==='missing'?[]:['last-checkout.json'])];
 assert.deepEqual(Object.keys(files).sort(),expected.sort());
 for(const [n,b] of Object.entries(files)){assert.ok(Buffer.isBuffer(b)&&b.length<1024*1024);if(n!=='last-checkout.json')assert.deepEqual(b,Buffer.from(JSON.stringify(value[n])));}
 if(mode==='empty')assert.equal(files['last-checkout.json'].length,0);
 if(mode==='damage')assert.deepEqual(files['last-checkout.json'],Buffer.from('{"damaged":'));
 if(mode==='mixed'){
  const main=path.win32.join(root,'home','FixtureSibling'),linked=main+'Linked',key=(main+'\\.git').replaceAll('\\','/');
  const actual=JSON.parse(files['last-checkout.json'].toString()),at=actual[key]?.at;
  assert.ok(Number.isSafeInteger(at)&&at>=createdMs-120000&&at<=createdMs);
  assert.deepEqual(files['last-checkout.json'],Buffer.from(JSON.stringify({[key]:{path:linked,mainPath:main,at},'fixture-malformed-record':{path:42,mainPath:null,at:'invalid',sentinel:'retain byte-equivalent record'}})));
 }
 const result={schemaVersion:1,variant,mode,root,profile,source,run,attempt,createdMs,expiresMs:createdMs+120000,files:Object.fromEntries(expected.map(n=>[n,{size:files[n].length,sha256:sha(files[n])}]))};
 const raw=Buffer.from(JSON.stringify(result)+'\n');
 return {raw,sha256:sha(raw),result};
}

// Actual CLI only from the isolated Windows consumer, immediately after existing
// legacy seed has passed its own real owner/ACL + Git fixture checks.
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const e=process.env;assert.equal(process.platform,'win32');assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(e.RUNNER_OS,'Windows');
 assert.equal(e.GITHUB_REPOSITORY,'flowforever/GitEverything');assert.equal(e.GITHUB_REF,'refs/heads/test/e2e-native-functional-frozen');assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(e.GE_WIN_SEEDED_PROFILE_VARIANT,variant);assert.equal(e.GE_FROZEN_DESKTOP_SCENARIO,'desktop-app-profile-batch');
 const root=realpathSync(e.GE_NATIVE_DIR),profile=path.join(root,'profile'),out=realpathSync(e.GE_E2E_OUTPUT_DIR);
 assert.equal(root.toLowerCase(),e.GE_NATIVE_DIR.toLowerCase());assert.equal(path.dirname(root).toLowerCase(),realpathSync(e.RUNNER_TEMP).toLowerCase());assert.equal(profile.toLowerCase(),e.GE_NATIVE_PROFILE.toLowerCase());
 assert.equal(out.toLowerCase(),path.join(realpathSync(e.RUNNER_TEMP),'ge-native-frozen-windows-desktop-app-profile-batch-evidence',e.GE_APP_PROFILE_MODE).toLowerCase());
 for(const d of [root,profile,out])assert.ok(lstatSync(d).isDirectory()&&!lstatSync(d).isSymbolicLink());
 const files=Object.fromEntries(readdirSync(profile).map(n=>{const p=path.join(profile,n),s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<1024*1024);assert.equal(realpathSync(p).toLowerCase(),p.toLowerCase());return [n,readFileSync(p)];}));
 const proof=manifest({root,mode:e.GE_APP_PROFILE_MODE,source:e.GITHUB_SHA,run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT,createdMs:Date.now(),files});
 writeFileSync(path.join(root,'seed-profile-v1.json'),proof.raw,{flag:'wx',mode:0o600});writeFileSync(path.join(out,'seed-profile-v1.json'),proof.raw,{flag:'wx',mode:0o600});
 console.log(proof.sha256);
}
