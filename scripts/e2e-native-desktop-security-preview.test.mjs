import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyDesktopSecureRefusal,exactDesktopRepoTabKey,verifyExactSelectedRepoTabs} from './e2e-native-desktop-security-preview.mjs';
const safe={previewText:'Couldn’t read this file.',bodyText:'Couldn’t read this file.',content:false,retry:false,find:false};
test('requires refusal, no stale or private bytes, no inappropriate actions',()=>{
 verifyDesktopSecureRefusal(safe,'synthetic-private');
 for(const mutation of [{content:true},{retry:true},{find:true},{previewText:'loading'},{previewText:"Couldn’t read this file. Synthetic allowed initial preview"},{bodyText:'synthetic-private'}])assert.throws(()=>verifyDesktopSecureRefusal({...safe,...mutation},'synthetic-private'));
});

test('Windows normalizes actual checkout path before JSON serialization; no duplicate or foreign selected tab',()=>{
 const raw=String.raw`D:\a\_temp\ge-native-e2e-fixture\home\FixtureCheckout`;
 const exact='["repository","d:/a/_temp/ge-native-e2e-fixture/home/fixturecheckout"]';
 assert.equal(exactDesktopRepoTabKey(raw),exact);
 assert.ok(verifyExactSelectedRepoTabs([exact],raw));
 assert.ok(!verifyExactSelectedRepoTabs([JSON.stringify(['repository',raw])],raw));
 assert.ok(!verifyExactSelectedRepoTabs([exact,exact],raw));
 assert.ok(!verifyExactSelectedRepoTabs([exact.replace('fixturecheckout','other')],raw));
 assert.ok(!verifyExactSelectedRepoTabs([exact.replace('"repository"','"repository-source"')],raw));
 assert.ok(!verifyExactSelectedRepoTabs([],raw));
 assert.equal(exactDesktopRepoTabKey('/private/FixtureCheckout'),'["repository","/private/FixtureCheckout"]');
 assert.ok(!verifyExactSelectedRepoTabs(['["repository","/private/fixturecheckout"]'],'/private/FixtureCheckout'));
});
