import test from 'node:test';import assert from 'node:assert/strict';
import {durableSettings,restoredSurface,exactOpened,exactDuplicate,exactQuitReady,validQuitViewport} from './e2e-native-macos-app-restart.mjs';
const repo='/runner/ge-native-mac.abcdef/home/FreshLifecycleRepo',id=JSON.stringify(['repository',repo]);
test('exact one durable registration and real close preference',()=>{const s={recentRepos:[{path:repo}],closeToTray:false};assert.ok(durableSettings(s,repo,true));assert.ok(!durableSettings({...s,closeToTray:true},repo,true));assert.ok(!durableSettings({...s,recentRepos:s.recentRepos.concat(s.recentRepos)},repo));assert.ok(!durableSettings(s,repo+'/foreign'))});
test('exact restored row and opened unique tab, reject stale or duplicate',()=>{const s={active:['repositories'],rows:[repo],options:1,repoTabCount:0};assert.ok(restoredSurface(s,repo));for(const bad of [{rows:[repo,repo]},{options:2},{repoTabCount:1},{active:[id]}])assert.ok(!restoredSurface({...s,...bad},repo));const open={active:[id],repoTabs:1,cleaned:true};assert.ok(exactOpened(open,repo));assert.ok(!exactOpened({...open,repoTabs:2},repo));assert.ok(!exactOpened({...open,active:['repositories']},repo));assert.ok(!exactOpened({...open,cleaned:false},repo))});
test('duplicate process actual zero clean exit plus sole original listener',()=>{const p={exit:0,primary:20,child:21,listener:'127.0.0.1:4444',onlyPrimary:true};assert.ok(exactDuplicate(p,20));for(const bad of [{exit:1},{child:20},{onlyPrimary:false},{listener:'0.0.0.0:4444'}])assert.ok(!exactDuplicate({...p,...bad},20))});

test('pre-Quit exact active horizontal Repositories and one registered repo/tab, focused document',()=>{const s={layout:'horizontal',active:['repositories'],rows:[repo],repoTabs:1,documentFocused:true};assert.ok(exactQuitReady(s,repo));for(const bad of [{layout:'vertical'},{active:['settings']},{rows:[repo,repo]},{repoTabs:0},{documentFocused:false}])assert.ok(!exactQuitReady({...s,...bad},repo));});

test('actual Tauri native viewport identity and geometry, reject missing/wrong/occluded bounds',()=>{
 const n={label:'main',scale:1,innerX:320,innerY:100,innerWidth:1280,innerHeight:768,outerX:320,outerY:68,outerWidth:1280,outerHeight:800};
 const v={pid:123,cssWidth:1280,cssHeight:768,devicePixelRatio:1,nativeWindow:n};assert.ok(validQuitViewport(v,123));for(const bad of [{pid:99},{cssHeight:800},{devicePixelRatio:2},{nativeWindow:{...n,innerY:67}},{nativeWindow:{...n,outerWidth:1279}},{nativeWindow:{...n,label:'other'}}])assert.ok(!validQuitViewport({...v,...bad},123));
});
