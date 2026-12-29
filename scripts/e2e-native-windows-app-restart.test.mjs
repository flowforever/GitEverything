import assert from 'node:assert/strict';
import test from 'node:test';
import {durableSettings,restoredSurface,exactOpened} from './e2e-native-windows-app-restart.mjs';
const p='C:\\Temp\\FreshLifecycleRepo', key=JSON.stringify(['repository','c:/temp/freshlifecyclerepo']);
test('exact registered private repository and actual close preference',()=>{
 const s={recentRepos:[{path:p}],closeToTray:false};assert.ok(durableSettings(s,p,true));
 for(const v of [{...s,closeToTray:true},{...s,recentRepos:[]},{...s,recentRepos:[{path:p},{path:p}]},{...s,recentRepos:[{path:'C:\\Other'}]},{...s,recentRepos:[{path:'\\\\host\\share'}]}])assert.equal(durableSettings(v,p,true),false);
});
test('exact restored singleton before open, no foreign or seeded extra tab',()=>{
 const s={active:['repositories'],rows:[p],options:1,repoTabCount:0};assert.ok(restoredSurface(s,p));
 for(const v of [{...s,rows:[p,p]},{...s,options:2},{...s,repoTabCount:1},{...s,active:['settings']},{...s,rows:['C:\\Other']}])assert.equal(restoredSurface(v,p),false);
});
test('exact active repo tab and unchanged local checkout',()=>{
 const s={active:[key],repoTabs:1,cleaned:true};assert.ok(exactOpened(s,p));
 for(const v of [{...s,repoTabs:2},{...s,cleaned:false},{...s,active:['repositories']},{...s,active:[JSON.stringify(['repository','c:/other'])]}])assert.equal(exactOpened(v,p),false);
});
