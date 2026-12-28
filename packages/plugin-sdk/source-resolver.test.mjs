import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync,deflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { acquirePluginPreview,parsePluginSource,readTgz,readGepluginZip,verifyPreviewConsent,createCredentialFreeTransport } from "./source-resolver.mjs";
const manifest=readFileSync(new URL("../../examples/plugins/review-skill-pack/manifest.json",import.meta.url));
const appVersion="0.14.0";
const sha=(algo,body)=>createHash(algo).update(body).digest("hex");
const gitBlob=body=>sha("sha1",Buffer.concat([Buffer.from("blob "+body.length+"\0"),body]));
const commit="a".repeat(40),root="b".repeat(40),blobSha=gitBlob(manifest),subtree="c".repeat(40);
function fixture(routes){
  const calls=[];
  return {calls,transport:async request=>{
    calls.push(request);
    assert.ok(Object.hasOwn(routes,request.url),"Unexpected URL "+request.url);
    const response=routes[request.url];
    return Buffer.isBuffer(response)?response:Buffer.from(JSON.stringify(response));
  }};
}
function githubRoutes(){
  const base="https://api.github.com/repos/example/demo";
  return {
    [base]:{full_name:"example/demo",default_branch:"main"},
    [base+"/commits/main"]:{sha:commit,commit:{tree:{sha:root}}},
    [base+"/commits/"+commit]:{sha:commit,commit:{tree:{sha:root}}},
    [base+"/git/trees/"+root]:{sha:root,truncated:false,tree:[{path:"manifest.json",mode:"100644",type:"blob",sha:blobSha,size:manifest.length}]},
    [base+"/git/blobs/"+blobSha]:{sha:blobSha,size:manifest.length,encoding:"base64",content:manifest.toString("base64")},
  };
}
function tar(entries) {
  const blocks=[];
  for(const e of entries){
    const h=Buffer.alloc(512);h.write(e.name,0,"utf8");h.write((e.mode??0o644).toString(8).padStart(7,"0")+"\0",100);
    h.write("0000000\0",108);h.write("0000000\0",116);
    const data=Buffer.from(e.data??"");
    h.write(data.length.toString(8).padStart(11,"0")+"\0",124);h.write("00000000000\0",136);
    h.fill(32,148,156);h.write(e.type??"0",156);h.write("ustar\0",257);h.write("00",263);
    const sum=h.reduce((a,b)=>a+b,0);h.write(sum.toString(8).padStart(6,"0")+"\0 ",148);
    blocks.push(h,data,Buffer.alloc((512-data.length%512)%512));
  }
  blocks.push(Buffer.alloc(1024));return gzipSync(Buffer.concat(blocks));
}
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function zip(entries){
  const locals=[],central=[];let offset=0;
  for(const e of entries){
    const name=Buffer.from(e.name),data=Buffer.from(e.data??""),compressed=e.deflate?deflateRawSync(data):data,method=e.deflate?8:0;
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(method,8);local.writeUInt32LE(crc32(data),14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
    const row=Buffer.alloc(46);row.writeUInt32LE(0x02014b50,0);row.writeUInt16LE(0x314,4);row.writeUInt16LE(20,6);row.writeUInt16LE(method,10);
    row.writeUInt32LE(crc32(data),16);row.writeUInt32LE(compressed.length,20);row.writeUInt32LE(data.length,24);row.writeUInt16LE(name.length,28);row.writeUInt32LE(((e.mode??0o100644)<<16)>>>0,38);row.writeUInt32LE(offset,42);
    locals.push(local,name,compressed);central.push(row,name);offset+=30+name.length+compressed.length;
  }
  const c=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(c.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...locals,c,end]);
}
function npmRoutes(archive,override={}){
  const name="@example/review",url="https://registry.npmjs.org/@example/review/-/review-1.0.0.tgz";
  const meta={name,version:"1.0.0",dist:{tarball:url,integrity:"sha512-"+createHash("sha512").update(archive).digest("base64")},...override};
  return {"https://registry.npmjs.org/%40example%2Freview/latest":meta,"https://registry.npmjs.org/%40example%2Freview/1.0.0":meta,[url]:archive};
}
const npmEntries=()=>[{name:"package/package.json",data:JSON.stringify({name:"@example/review",version:"1.0.0",scripts:{postinstall:"DO NOT EXECUTE"},gitEverything:{manifest:"manifest.json"}})},{name:"package/manifest.json",data:manifest}];
test("source grammar rejects host, userinfo, traversal, range/slash ambiguity, arbitrary URLs",()=>{
  assert.deepEqual(parsePluginSource("https://github.com/Example/Demo/tree/"+commit+"/plugins/review"),{kind:"github-directory",owner:"example",repo:"demo",ref:commit,directory:"plugins/review"});
  assert.deepEqual(parsePluginSource("@example/review@1.0.0"),{kind:"npm",name:"@example/review",selector:"1.0.0"});
  for(const source of ["http://github.com/x/y","https://github.com.evil.test/x/y","https://evil@github.com/x/y","https://github.com/x/y/tree/main/../z","https://github.com/x/y/tree/main/%2e%2e","https://github.com/x/y?token=x","https://github.com/x\n/y","@example/review@^1.0.0","foo@../../evil","https://registry.npmjs.org/a/-/a.tgz"])
    assert.throws(()=>parsePluginSource(source),source);
});
test("GitHub default branch and pinned directory yield identical exact SHA256 package lock",async()=>{
  const f=fixture(githubRoutes());
  const a=await acquirePluginPreview("https://github.com/example/demo",{appVersion,transport:f.transport});
  const b=await acquirePluginPreview("https://github.com/example/demo/tree/"+commit,{appVersion,transport:f.transport});
  assert.equal(a.sourceLock.resolvedCommit,commit);assert.equal(a.lockDigest,b.lockDigest);
  assert.deepEqual(a.files["manifest.json"],manifest);
  assert.equal(a.sourceLock.signatureState,"unverified");
  assert.equal(a.sourceLock.pluginId,"example.review-skill-pack");
  const approved=verifyPreviewConsent(a,{approved:true,expectedLockDigest:a.lockDigest,expectedPackageDigest:a.sourceLock.packageDigest});
  const reordered={...a,sourceLock:Object.fromEntries(Object.entries(a.sourceLock).reverse())};
  assert.ok(verifyPreviewConsent(reordered,{approved:true,expectedLockDigest:a.lockDigest,expectedPackageDigest:a.sourceLock.packageDigest}));
  approved.files["manifest.json"][0]=0;
  assert.deepEqual(a.files["manifest.json"],manifest);
  assert.throws(()=>verifyPreviewConsent(a,{approved:false,expectedLockDigest:a.lockDigest,expectedPackageDigest:a.sourceLock.packageDigest}));
  a.files["manifest.json"][0]=0;
  assert.throws(()=>verifyPreviewConsent(a,{approved:true,expectedLockDigest:a.lockDigest,expectedPackageDigest:a.sourceLock.packageDigest}),/source-preview-changed/);
});
test("GitHub exact tree modes, path and blobs, no metadata-supplied URI followed",async()=>{
  const base="https://api.github.com/repos/example/demo";
  const routes=githubRoutes(),entry=routes[base+"/git/trees/"+root].tree[0];
  routes[base+"/git/trees/"+root].tree=[{path:"plugins",type:"tree",mode:"040000",sha:subtree}];
  routes[base+"/git/trees/"+subtree]={sha:subtree,truncated:false,tree:[entry]};
  const f=fixture(routes);
  const preview=await acquirePluginPreview("https://github.com/example/demo/tree/"+commit+"/plugins",{appVersion,transport:f.transport});
  assert.equal(preview.sourceLock.resolvedCommit,commit);
  for(const mode of ["120000","100755","160000"]){
    routes[base+"/git/trees/"+subtree].tree=[{...entry,mode}];
    await assert.rejects(()=>acquirePluginPreview("https://github.com/example/demo/tree/"+commit+"/plugins",{appVersion,transport:f.transport}),/invalid-github-file/);
  }
  routes[base+"/git/trees/"+subtree].tree=[entry];
  routes[base+"/git/blobs/"+blobSha].content=Buffer.alloc(manifest.length,1).toString("base64");
  await assert.rejects(()=>acquirePluginPreview("https://github.com/example/demo/tree/"+commit+"/plugins",{appVersion,transport:f.transport}),/github-blob-integrity/);
});
test("npm exact dist-tag pin, SHA512, same Core-compatible digest; scripts remain inert",async()=>{
  const archive=tar(npmEntries()),f=fixture(npmRoutes(archive));
  const a=await acquirePluginPreview("npm:@example/review",{appVersion,transport:f.transport});
  const b=await acquirePluginPreview("@example/review@1.0.0",{appVersion,transport:f.transport});
  assert.equal(a.lockDigest,b.lockDigest);
  assert.equal(a.sourceLock.resolvedVersion,"1.0.0");
  assert.equal(a.sourceLock.archiveSha256,sha("sha256",archive));
  assert.ok(a.sourceLock.integrity.startsWith("sha512-"));
  const g=fixture(githubRoutes());
  const c=await acquirePluginPreview("https://github.com/example/demo",{appVersion,transport:g.transport});
  assert.equal(a.sourceLock.packageDigest,c.sourceLock.packageDigest);
  const length=Buffer.alloc(8),name=Buffer.from("manifest.json"),hash=createHash("sha256");
  length.writeBigUInt64BE(BigInt(name.length));hash.update(length).update(name);
  length.writeBigUInt64BE(BigInt(manifest.length));hash.update(length).update(manifest);
  assert.equal(a.sourceLock.packageDigest,hash.digest("hex"));
});
test("npm integrity mismatch, registry host confusion and manifest mismatch fail closed",async()=>{
  const archive=tar(npmEntries()),routes=npmRoutes(archive);
  const meta=routes["https://registry.npmjs.org/%40example%2Freview/latest"];
  const f=fixture(routes);
  const original=meta.dist.integrity;meta.dist.integrity="sha512-"+Buffer.alloc(64).toString("base64");
  await assert.rejects(()=>acquirePluginPreview("@example/review",{appVersion,transport:f.transport}),/npm-tarball-integrity/);
  meta.dist.integrity=original;meta.dist.tarball="https://evil.test/anything";
  await assert.rejects(()=>acquirePluginPreview("@example/review",{appVersion,transport:f.transport}),/invalid-npm-integrity/);
  const entries=npmEntries();entries[0].data=JSON.stringify({name:"wrong",version:"1.0.0"});
  const other=fixture(npmRoutes(tar(entries)));
  await assert.rejects(()=>acquirePluginPreview("@example/review",{appVersion,transport:other.transport}),/npm-package-identity/);
});
test("tar rejects links, traversal, duplicate case-folded, exec, invalid checksum and excess data",()=>{
  for(const entries of [[{name:"package/../x",data:"x"}],[{name:"package/x",type:"2"}],[{name:"package/x",type:"1"}],[{name:"package/x",mode:0o755,data:"x"}],[{name:"package/x",data:"x"},{name:"package/X",data:"y"}],[{name:"/absolute",data:"x"}]])
    assert.throws(()=>readTgz(tar(entries)));
  assert.throws(()=>readTgz(Buffer.from("not gzip")));
  assert.throws(()=>readTgz(tar([{name:"package/x",data:Buffer.alloc(9*1024*1024)}])));
});
test("strict ZIP validates stored and deflate, rejects links, scripts, traversal, duplicate paths and byte tampering",()=>{
  const file=zip([{name:"manifest.json",data:manifest,deflate:true}]);
  assert.deepEqual(readGepluginZip(file)[0].data,manifest);
  for(const entries of [[{name:"../manifest.json",data:manifest}],[{name:"manifest.json",mode:0o120777,data:manifest}],[{name:"manifest.json",mode:0o100755,data:manifest}],[{name:"manifest.json",data:manifest},{name:"Manifest.json",data:manifest}]])
    assert.throws(()=>readGepluginZip(zip(entries)));
  const changed=zip([{name:"manifest.json",data:manifest}]);changed[50]^=1;
  assert.throws(()=>readGepluginZip(changed),/zip-entry-integrity/);
});
test("GitHub release immutable asset ID plus SHA256, not unverified tag or guessed signature",async()=>{
  const base="https://api.github.com/repos/example/demo",archive=zip([{name:"manifest.json",data:manifest}]);
  const routes={
    [base+"/releases/tags/v1"]:{id:77,tag_name:"v1",assets:[{id:99,name:"review.geplugin",state:"uploaded",size:archive.length,digest:"sha256:"+sha("sha256",archive)}]},
    [base+"/commits/v1"]:{sha:commit,commit:{tree:{sha:root}}},
    [base+"/releases/assets/99"]:archive
  };
  const f=fixture(routes),src="https://github.com/example/demo/releases/download/v1/review.geplugin";
  const p=await acquirePluginPreview(src,{appVersion,transport:f.transport});
  assert.equal(p.sourceLock.assetId,99);assert.equal(p.sourceLock.observedTagCommit,commit);
  assert.equal(p.sourceLock.signatureState,"unverified");
  assert.deepEqual(f.calls.at(-1).redirectHosts,["release-assets.githubusercontent.com"]);
  routes[base+"/releases/tags/v1"].assets[0].digest="sha256:"+"0".repeat(64);
  await assert.rejects(()=>acquirePluginPreview(src,{appVersion,transport:f.transport}),/github-asset-integrity/);
});
test("credential-free bounded transport rejects redirects except exact allowlisted asset host",async()=>{
  const calls=[],fetchFn=async(url,options)=>{
    calls.push({url,options});
    return calls.length===1?new Response(null,{status:302,headers:{location:"https://release-assets.githubusercontent.com/path?opaque=one"}}):new Response("ok");
  };
  const transport=createCredentialFreeTransport(fetchFn);
  const result=await transport({url:"https://api.github.com/repos/x/y/releases/assets/1",accept:"application/octet-stream",maxBytes:2,redirectHosts:["release-assets.githubusercontent.com"]});
  assert.equal(result.toString(),"ok");
  assert.ok(calls.every(x=>x.options.credentials==="omit"&&x.options.redirect==="manual"&&!Object.hasOwn(x.options.headers,"Authorization")));
  const bad=createCredentialFreeTransport(async()=>new Response(null,{status:302,headers:{location:"https://evil.test/x"}}));
  await assert.rejects(()=>bad({url:"https://api.github.com/repos/x/y/releases/assets/1",accept:"application/octet-stream",maxBytes:2,redirectHosts:["release-assets.githubusercontent.com"]}),/disallowed-source-url/);
  const large=createCredentialFreeTransport(async()=>new Response("abc"));
  await assert.rejects(()=>large({url:"https://registry.npmjs.org/x",accept:"application/json",maxBytes:2}),/source-response-too-large/);
});

test("duplicate metadata keys and arbitrary redirect allowlists fail closed",async()=>{
  const routes=githubRoutes();
  routes["https://api.github.com/repos/example/demo"]=Buffer.from('{"full_name":"example/demo","default_branch":"main","default_branch":"other"}');
  const f=fixture(routes);
  await assert.rejects(()=>acquirePluginPreview("https://github.com/example/demo",{appVersion,transport:f.transport}),/invalid-source-metadata/);
  const noFetch=createCredentialFreeTransport(async()=>{throw new Error("must not fetch");});
  await assert.rejects(()=>noFetch({url:"https://api.github.com/x",accept:"application/json",maxBytes:100,redirectHosts:["evil.test"]}),/disallowed-source-redirect-host/);
});

test("real source resolver accepts exact inert v2 descriptor across GitHub/npm, never enables it",async()=>{
  const bytes=readFileSync(new URL("../../examples/plugins/harness-descriptor/manifest.json",import.meta.url));
  const routes=githubRoutes(),base="https://api.github.com/repos/example/demo",blob=gitBlob(bytes);
  routes[base+"/git/trees/"+root].tree=[{path:"manifest.json",mode:"100644",type:"blob",sha:blob,size:bytes.length}];
  routes[base+"/git/blobs/"+blob]={sha:blob,size:bytes.length,encoding:"base64",content:bytes.toString("base64")};
  const gh=await acquirePluginPreview("https://github.com/example/demo",{appVersion,transport:fixture(routes).transport});
  const entries=npmEntries();entries[1].data=bytes;
  const np=await acquirePluginPreview("npm:@example/review",{appVersion,transport:fixture(npmRoutes(tar(entries))).transport});
  for(const result of [gh,np]){
    assert.equal(result.manifest.schemaVersion,2);
    assert.equal(result.enableEligible,false);
    assert.equal(result.sourceLock.signatureState,"unverified");
    assert.equal(result.sourceLock.packageDigest,"c70282ed8dfedca4559551830b3f6109454ea9e91c4f49cfd9c6f5297a1387ff");
    assert.deepEqual(result.files["manifest.json"],bytes);
    assert.throws(()=>verifyPreviewConsent(result,{approved:false,expectedLockDigest:result.lockDigest,expectedPackageDigest:result.sourceLock.packageDigest}));
    assert.deepEqual(verifyPreviewConsent(result,{approved:true,expectedLockDigest:result.lockDigest,expectedPackageDigest:result.sourceLock.packageDigest}).files["manifest.json"],bytes);
  }
});
