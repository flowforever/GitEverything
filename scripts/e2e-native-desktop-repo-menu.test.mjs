import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {exactMenuPaths,exactMenuDefaults,menuFixturePaths} from "./e2e-native-desktop-repo-menu.mjs";
import {normalizeFixturePath as n} from "./e2e-native-app-preferences-winmac.mjs";
import {sameOrigin,otherOrigin} from "./e2e-native-repo-identity.mjs";
test("native exact menu same basename distinct checkout paths never alias siblings",()=>{
 const root=path.resolve("fake-fixture"),[a,b,c]=menuFixturePaths(root);
 assert.ok(exactMenuPaths([a,b,c],[a,b,c]));
 assert.equal(exactMenuPaths([a,b,b],[a,b,c]),false);
 assert.equal(exactMenuPaths([a,b,"relative"],[a,b,c]),false);
 const good=[{path:a},{path:b,reviewDefaultFor:sameOrigin},{path:c,reviewDefaultFor:otherOrigin}];
 assert.ok(exactMenuDefaults(good,[a,b,c],{[n(b)]:sameOrigin,[n(c)]:otherOrigin}));
 for(const wrong of [good.slice(0,2),[...good,good[1]],[{path:a,reviewDefaultFor:sameOrigin},...good.slice(1)], [good[0],good[1],{path:c}]]){
  assert.equal(exactMenuDefaults(wrong,[a,b,c],{[n(b)]:sameOrigin,[n(c)]:otherOrigin}),false);
 }
});
