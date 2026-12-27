import assert from 'node:assert/strict';
import https from 'node:https';
import {test} from 'node:test';
import {GL,GH,startForgeFixture} from './e2e-native-forge-fixture.mjs';
import {createFixtureTls} from './e2e-native-forge-tls.mjs';
function get(f,authority,{ca,servername=authority}={}){
 return new Promise((resolve,reject)=>{
  const req=https.get({host:'127.0.0.1',port:f.port,servername,ca,path:authority===GL?'/api/v4/user':'/api/v3/user',headers:{Host:authority,Authorization:'Bearer synthetic-e2e-token'},timeout:5000},res=>{
    const authorized=res.socket?.authorized;let body='';res.on('data',d=>body+=d);res.on('end',()=>resolve({status:res.statusCode,authorized,body:JSON.parse(body)}));
  });req.on('timeout',()=>req.destroy(new Error('TLS fixture timeout')));req.on('error',reject);
 });
}
test('ephemeral private CA trust with real TLS handshake and both exact SANs; rejects wrong or missing trust',async()=>{
 const cert=createFixtureTls(),other=createFixtureTls();
 let f;
 try{
  f=await startForgeFixture({tls:cert.tls});
  for(const authority of [GL,GH]){
   const result=await get(f,authority,{ca:cert.ca});
   assert.equal(result.status,200);assert.equal(result.authorized,true);
   assert.equal(result.body.login,'fixture-user');
  }
  await assert.rejects(get(f,GL),err=>['UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN'].includes(err.code));
  await assert.rejects(get(f,GL,{ca:other.ca}),err=>['UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN'].includes(err.code));
  await assert.rejects(get(f,GL,{ca:cert.ca,servername:'unknown.e2e.test'}),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
  assert.equal(f.journal().length,2,'Failed TLS handshakes never reach application');
 }finally{if(f)await f.close();cert.close();other.close();}
});
