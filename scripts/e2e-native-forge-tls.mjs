// Generate ephemeral fixture CA and SAN leaf only inside a fresh temp directory.
// No host trust store mutations, shell interpolation, or public network.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { GL, GH } from './e2e-native-forge-fixture.mjs';

export function createFixtureTls(){
  const dir=mkdtempSync(path.join(os.tmpdir(),'ge-forge-test-ca-'));
  const run=(args)=>{
    const result=spawnSync('openssl',args,{cwd:dir,encoding:'utf8',timeout:20000,stdio:['ignore','ignore','pipe']});
    if(result.status!==0)throw new Error('Could not generate private fixture TLS material');
  };
  try {
    run(['req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.pem','-days','1','-subj','/CN=GitEverything Disposable Fixture CA','-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign']);
    run(['req','-newkey','rsa:2048','-nodes','-keyout','leaf.key','-out','leaf.csr','-subj','/CN='+GL]);
    writeFileSync(path.join(dir,'leaf.ext'),'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:'+GL+',DNS:'+GH+'\n',{mode:0o600,flag:'wx'});
    run(['x509','-req','-in','leaf.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-out','leaf.pem','-extfile','leaf.ext']);
    return {tls:{key:readFileSync(path.join(dir,'leaf.key')),cert:readFileSync(path.join(dir,'leaf.pem'))},ca:readFileSync(path.join(dir,'ca.pem')),close:()=>rmSync(dir,{recursive:true,force:true})};
  } catch(error){rmSync(dir,{recursive:true,force:true});throw error;}
}
