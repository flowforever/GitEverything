import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyDesktopSecureRefusal} from './e2e-native-desktop-security-preview.mjs';
const safe={previewText:'Couldn’t read this file.',bodyText:'Couldn’t read this file.',content:false,retry:false,find:false};
test('requires refusal, no stale or private bytes, no inappropriate actions',()=>{
 verifyDesktopSecureRefusal(safe,'synthetic-private');
 for(const mutation of [{content:true},{retry:true},{find:true},{previewText:'loading'},{previewText:"Couldn’t read this file. Synthetic allowed initial preview"},{bodyText:'synthetic-private'}])assert.throws(()=>verifyDesktopSecureRefusal({...safe,...mutation},'synthetic-private'));
});
