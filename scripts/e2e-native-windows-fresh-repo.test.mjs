import test from "node:test";
import assert from "node:assert/strict";
import {exactFreshWindowsRepository,exactFreshWindowsRegistration} from "./e2e-native-windows-fresh-repo.mjs";
const repo="D:\\a\\_temp\\fixture\\FixtureCheckout";
test("native picker proof requires exactly selected checkout and exact unstaged row, and exactly one registered path",()=>{
 const tab=JSON.stringify(["repository","d:/a/_temp/fixture/fixturecheckout"]);
 const valid={active:[tab],repoTabs:1,rows:["unstaged:e2e-file.txt"]};
 assert.ok(exactFreshWindowsRepository(valid,repo));
 for(const bad of [{...valid,active:[tab,tab]},{...valid,active:["repositories"]},{...valid,repoTabs:2},{...valid,rows:["unstaged:other.txt"]}])assert.equal(exactFreshWindowsRepository(bad,repo),false);
 assert.ok(exactFreshWindowsRegistration([{path:"d:/a/_temp/fixture/FixtureCheckout"}],repo));
 for(const wrong of [[],[{path:"other"}],[{path:repo},{path:repo}],[{path:repo+"2"}]])assert.equal(exactFreshWindowsRegistration(wrong,repo),false);
});
