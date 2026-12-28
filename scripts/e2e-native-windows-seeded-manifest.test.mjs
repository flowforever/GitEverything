import test from 'node:test';import assert from 'node:assert/strict';
import path from 'node:path';import {legacyFixture} from './e2e-native-app-global.mjs';
import {manifest} from './e2e-native-windows-seeded-manifest.mjs';
const root='D:\\a\\_temp\\ge-native-e2e-'+ 'a'.repeat(32),createdMs=1700000000000,source='b'.repeat(40);
function fixture(mode){
 const repo=path.win32.join(root,'home','FixtureCheckout'),v=legacyFixture(repo),files={};
 if(mode==='mixed'){const main=path.win32.join(root,'home','FixtureSibling');v['settings.json'].settings.recentRepos.push({path:main,name:'FixtureSibling',alias:'Legacy Sibling Alias',pinned:false,lastOpenedAt:'2026-01-01T00:00:00Z'});v['last-checkout.json']=JSON.stringify({[(main+'\\.git').replaceAll('\\','/')]:{path:main+'Linked',mainPath:main,at:createdMs-60000},'fixture-malformed-record':{path:42,mainPath:null,at:'invalid',sentinel:'retain byte-equivalent record'}});}
 for(const n of ['settings.json','pr-review-drafts.json','mr-chats.json'])files[n]=Buffer.from(JSON.stringify(v[n]));
 if(mode!=='missing')files['last-checkout.json']=Buffer.from(mode==='empty'?'':v['last-checkout.json']);
 return {root,mode,createdMs,source,run:'42',attempt:'1',files};
}
for(const mode of ['missing','empty','mixed','damage'])test('closed synthetic bytes '+mode,()=>{const f=fixture(mode),m=manifest(f);assert.match(m.sha256,/^[a-f0-9]{64}$/);assert.equal(m.result.expiresMs,createdMs+120000);assert.equal(Object.keys(m.result.files).length,mode==='missing'?3:4);});
test('reject foreign path/mode/run and extra/modified bytes',()=>{const f=fixture('missing');for(const bad of [{root:'C:\\Users\\real'},{root:'C:\\..\\ge-native-e2e-'+ 'a'.repeat(32)},{mode:'other'},{run:'0'},{attempt:'0'},{source:'x'},{files:{...f.files,secret:Buffer.from('x')}},{files:{...f.files,'settings.json':Buffer.from('{}')}}])assert.throws(()=>manifest({...f,...bad}));});
test('reject synthetic memory timestamp/path or incorrect malformed bytes',()=>{const f=fixture('mixed');assert.throws(()=>manifest({...f,createdMs:createdMs+180000}));const d=fixture('damage');assert.throws(()=>manifest({...d,files:{...d.files,'last-checkout.json':Buffer.from('{}')}}));});

test('reject UNC, extended/device or Win32-special seed path before manifest',()=>{
 const f=fixture('missing'),leaf='ge-native-e2e-'+ 'a'.repeat(32);
 for(const bad of ['\\\\server\\share\\'+leaf,'\\\\?\\D:\\a\\'+leaf,'\\\\.\\D:\\a\\'+leaf,'D:\\a.\\'+leaf,'D:\\a \\'+leaf,'D:\\CON\\'+leaf,'D:\\COM1.txt\\'+leaf,'D:\\LPT²\\'+leaf,'D:\\a:stream\\'+leaf])assert.throws(()=>manifest({...f,root:bad}),bad);
});
