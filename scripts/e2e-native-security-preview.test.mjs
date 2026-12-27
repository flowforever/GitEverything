import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyRefusal} from './e2e-native-security-preview.mjs';
const canary='GE-SYNTHETIC-PRIVATE-00000000000000000000000000000000';
const valid={previewText:'Couldn’t read this file.',bodyText:'File read failed',content:false,retry:false,find:false};
test('exact refusal without any stale or outside bytes',()=>verifyRefusal(valid,canary));
test('reject unsafe refusal evidence',()=>{
 for(const bad of [{content:true},{retry:true},{find:true},{previewText:'not ready'},{previewText:valid.previewText+' Synthetic allowed initial preview'},{previewText:valid.previewText+' Synthetic allowed recovery preview'},{previewText:valid.previewText+canary},{bodyText:canary}])assert.throws(()=>verifyRefusal({...valid,...bad},canary));
});
