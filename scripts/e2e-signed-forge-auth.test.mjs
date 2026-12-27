import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cliAuthPlan,verifyCliIdentity,exactPinnedBinary,verifyNamespace,classifyCliFailure} from './e2e-signed-forge-auth.mjs';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
test('normal saved login uses fixed only-synthetic hosts, stdin flags and follow-up user request',()=>{
 assert.deepEqual(cliAuthPlan.map(x=>x.login),[
  ['auth','login','--hostname',GH,'--with-token','--git-protocol','https','--insecure-storage'],
  ['auth','login','--hostname',GL,'--stdin','--api-protocol','https','--git-protocol','https','--use-keyring=false']
 ]);
 assert.deepEqual(cliAuthPlan.map(x=>x.identity),[['api','--hostname',GH,'user'],['api','--hostname',GL,'user']]);
 assert.ok(!JSON.stringify(cliAuthPlan).includes('synthetic-e2e-token'));
});
test('account identity and wrong binary/namespace fail closed',()=>{
 verifyCliIdentity('gh',{login:'fixture-user',id:1});
 verifyCliIdentity('glab',{username:'fixture-user',id:1});
 assert.throws(()=>verifyCliIdentity('gh',{login:'fixture-user',id:2}));
 assert.throws(()=>verifyCliIdentity('glab',{username:'real-account',id:1}));
 assert.throws(()=>exactPinnedBinary('gh',{sha256:'0'.repeat(64),bytes:1},'/usr/bin/gh'));
 assert.throws(()=>verifyNamespace({root:'/usr',parentNet:'invalid',parentMount:'invalid'}));
});

test('CLI diagnostic emits only fixed failure category; never raw token, host or error body',()=>{
 assert.equal(classifyCliFailure('error validating token: HTTP 404 : secret token arbitrary URL',{code:1}),'http-404');
 assert.equal(classifyCliFailure('x509: certificate signed by unknown authority',{code:1}),'tls-trust-or-handshake');
 assert.equal(classifyCliFailure('lookup arbitrary-host: no such host',{code:1}),'dns-resolution');
 assert.equal(classifyCliFailure('SECRET arbitrary output',{code:1}),'cli-nonzero');
 assert.equal(classifyCliFailure('SECRET arbitrary output',{killed:true}),'bounded-time-or-output-limit');
});
