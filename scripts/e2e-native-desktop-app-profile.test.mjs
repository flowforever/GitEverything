import assert from 'node:assert/strict';
import test from 'node:test';
import {MODES,verifyMemory} from './e2e-native-desktop-app-profile.mjs';
import {normalizeFixturePath} from './e2e-native-app-preferences-winmac.mjs';
test('four explicit independent modes, exact Windows native path normalization rather than false Linux equivalence',()=>{
 assert.deepEqual(MODES,['missing','empty','mixed','damage']);
 const norm=p=>normalizeFixturePath(p,'win32');
 const s={identity:'C:/fixture/main/.git',repo:'C:\\Fixture\\Main',start:100,sibling:null};
 const row={path:'c:/fixture/main',mainPath:'C:/Fixture/Main',at:101},raw={[s.identity]:row};
 assert.ok(verifyMemory(raw,s,false,102,norm));
 for(const v of [{},{'C:/wrong/.git':row},{...raw,[s.identity]:{...row,path:'C:/other/main'}},{...raw,[s.identity]:{...row,at:99}},{...raw,other:{}}])assert.throws(()=>verifyMemory(v,s,false,102,norm));
});
test('mixed old fixture exact valid sibling and malformed record retained, no wrong checkout accepted',()=>{
 const norm=p=>normalizeFixturePath(p,'darwin'),seed={identity:'/fixture/main/.git',repo:'/fixture/main',start:100,sibling:{id:'/fixture/sibling/.git',main:'/fixture/sibling',linked:'/fixture/linked',entry:{path:'/fixture/linked',mainPath:'/fixture/sibling',at:70}}};
 const malformed={path:42,mainPath:null,at:'invalid',sentinel:'retain byte-equivalent record'};
 const data={[seed.identity]:{path:seed.repo,mainPath:seed.repo,at:101},[seed.sibling.id]:seed.sibling.entry,'fixture-malformed-record':malformed};
 assert.ok(verifyMemory(data,seed,false,102,norm));const final={...data,[seed.sibling.id]:{...seed.sibling.entry,at:101}};
 assert.ok(verifyMemory(final,seed,true,102,norm));
 for(const v of [data,{...final,'fixture-malformed-record':{}},{...final,[seed.sibling.id]:{...seed.sibling.entry,path:seed.sibling.main,at:101}}])assert.throws(()=>verifyMemory(v,seed,true,102,norm));
});
