import assert from 'node:assert/strict';import test from 'node:test';
import { mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,symlinkSync } from 'node:fs';import os from 'node:os';import path from 'node:path';
import {seedLegacy,readLegacyProfile,assertLegacyPreserved,legacyFixture,exactRepoSurface,uniqueNewHandle,sameProcess,focusRestored,handoffForegroundReady,replaceOwnedSettings,assertOtherLegacyBytes,settingsDamageState} from './e2e-native-app-global.mjs';
test('real isolated legacy files, optional corruption retained, foreign or truncated data fails closed',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));try{const repo=path.join(root,'home','FixtureCheckout');mkdirSync(repo,{recursive:true});mkdirSync(path.join(root,'data'));
 const profile=seedLegacy(root,repo);const before=readLegacyProfile(root,repo,profile);assertLegacyPreserved(before,repo);
 for(const name of ['settings.json','mr-chats.json','pr-review-drafts.json','last-checkout.json'])assert.throws(()=>assertLegacyPreserved({...before,[name]:'{}'},repo));
 const s=JSON.parse(before['settings.json']);s.settings.recentRepos[0].path='/wrong';assert.throws(()=>assertLegacyPreserved({...before,'settings.json':JSON.stringify(s)},repo));
 assert.throws(()=>seedLegacy(root,repo));const f=path.join(profile,'last-checkout.json');rmSync(f);symlinkSync(path.join(profile,'settings.json'),f);assert.throws(()=>readLegacyProfile(root,repo,profile));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('window handoff requires one different unique handle and exact preserved native repo surface',()=>{
 assert.equal(uniqueNewHandle(['main'],['main','detached']),'detached');for(const handles of [[],['main'],['main','main'],['other','detached'],['main','a','b']])assert.equal(uniqueNewHandle(['main'],handles),null);
 const repo='/fixture/repo',base={rows:1,diffs:1,repoName:true,draft:'Native exact private unsubmitted draft',docks:0,active:[JSON.stringify(['repository',repo])]};assert.ok(exactRepoSurface(base,repo,false));
 for(const changed of [{rows:2},{diffs:0},{repoName:false},{draft:'wrong'},{docks:1},{active:[]}])assert.equal(exactRepoSurface({...base,...changed},repo,false),false);
 assert.ok(exactRepoSurface({...base,active:[],docks:1},repo,true));
});
test('actual process and focus oracles reject a PID reuse or keyboard restoration to a different control',()=>{
 const p=[{pid:'101',start:'42'}];assert.ok(sameProcess(p,p));for(const a of [[],[{pid:'101',start:'43'}],[...p,...p]])assert.equal(sameProcess(p,a),false);
 const f={palette:0,documentFocused:true,active:'DIV',row:'unstaged:e2e-file.txt'};assert.ok(focusRestored(f,f));for(const a of [{palette:1},{documentFocused:false},{active:'BODY'},{row:'unstaged:other'}])assert.equal(focusRestored({...f,...a},f),false);
});

test('handoff waits for actual distinct owned native focus; loading or wrong handle never passes',()=>{
 const expected={handle:'detached',pid:'22',mainWindow:'100',detached:true,title:'FixtureCheckout'};
 const s={handle:'detached',sameProcess:true,owner:'22',documentFocused:true,window:'101',title:'FixtureCheckout'};
 assert.ok(handoffForegroundReady(s,expected));for(const bad of [{documentFocused:false},{sameProcess:false},{owner:'33'},{window:'100'},{title:'wrong'},{handle:'main'}])assert.equal(handoffForegroundReady({...s,...bad},expected),false);
 assert.ok(handoffForegroundReady({...s,handle:'main',window:'100'}, {...expected,handle:'main',detached:false}));
});

test('exact settings damage mutation refuses stale bytes and symlinks and preserves independent fixture records',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));try{
 const repo=path.join(root,'home','FixtureCheckout');mkdirSync(repo,{recursive:true});mkdirSync(path.join(root,'data'));
 const profile=seedLegacy(root,repo),before=readLegacyProfile(root,repo,profile);
 const corrupt='{"settings":';assert.throws(()=>replaceOwnedSettings(root,repo,profile,'wrong',corrupt));
 replaceOwnedSettings(root,repo,profile,before['settings.json'],corrupt);
 const failed=readLegacyProfile(root,repo,profile);
 assert.equal(failed['settings.json'],corrupt);assertOtherLegacyBytes(before,failed);
 assert.throws(()=>assertOtherLegacyBytes(before,{...failed,'mr-chats.json':'{}'}));
 replaceOwnedSettings(root,repo,profile,corrupt,before['settings.json']);
 assert.deepEqual(readLegacyProfile(root,repo,profile),before);
 const file=path.join(profile,'settings.json');rmSync(file);symlinkSync(path.join(profile,'mr-chats.json'),file);
 assert.throws(()=>replaceOwnedSettings(root,repo,profile,before['settings.json'],corrupt));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('settings acceptance requires exact active section, checkbox, one save and unsaved state',()=>{
 const s={labels:1,checked:'true',active:'settings',general:true,saveButtons:1,dirty:true};
 assert.ok(settingsDamageState(s,true,true));
 for(const bad of [{labels:2},{checked:'false'},{active:'repositories'},{general:false},{saveButtons:0},{dirty:false}])assert.equal(settingsDamageState({...s,...bad},true,true),false);
 assert.ok(settingsDamageState({...s,saveButtons:0,dirty:false},true,false));
});
