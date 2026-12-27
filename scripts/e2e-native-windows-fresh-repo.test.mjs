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
import {canonicalLocalWindowsPath,exactWindowsProfileMarker} from "./e2e-native-windows-fresh-repo.mjs";
test("actual #129 Rust canonical local drive profile spelling is same path; reject sibling, duplicate, UNC, device and traversal",()=>{
 const expected=String.raw`D:\a\_temp\ge-native-e2e-61f35ba477eb407380a96b97e5033ff6\profile`;
 const emitted=String.raw`\\?\D:\a\_temp\ge-native-e2e-61f35ba477eb407380a96b97e5033ff6\profile`;
 const line="GE_NATIVE_RUNTIME_PROFILE_APPLIED="+emitted;
 const proof=exactWindowsProfileMarker(line+"\r\n",expected);
 assert.ok(proof);assert.equal(proof.canonicalPath,canonicalLocalWindowsPath(expected));assert.equal(proof.emitted,emitted);
 assert.equal(exactWindowsProfileMarker(line+"\n"+line,expected),null);
 assert.equal(exactWindowsProfileMarker(line,expected+"-other"),null);
 for(const p of [String.raw`\\?\UNC\server\share\profile`,String.raw`\\?\GLOBALROOT\Device\profile`,String.raw`\\.\D:\profile`,String.raw`D:\a\..\profile`,"D:relative","\\server\\share","D:/a/./profile"])assert.equal(canonicalLocalWindowsPath(p),null,p);
});
