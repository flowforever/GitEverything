// Credential-free, explicitly invoked acquisition reference for immutable
// declarative package data. This code never installs, executes, or loads a
// plugin. Core must independently validate the same package and grant consent.
import { createHash, timingSafeEqual } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { validateManifestText, assertUniqueKeys } from "./index.mjs";
import { MANIFEST_LIMIT_BYTES, PLUGIN_API_VERSION, parseVersion } from "../plugin-api/index.mjs";

const LIMITS=Object.freeze({metadata:2*1024*1024,archive:4*1024*1024,expanded:8*1024*1024,entries:512,documentation:64*1024});
const FILES=new Set(["manifest.json","README.md","LICENSE","LICENSE.txt"]);
const OWNER=/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPO=/^[A-Za-z0-9._-]{1,100}$/;
const SEGMENT=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA1=/^[0-9a-f]{40}$/;
const SHA256=/^[0-9a-f]{64}$/;
const NPM_NAME=/^(?:@[a-z0-9][a-z0-9._-]{0,62}\/)?[a-z0-9][a-z0-9._-]{0,62}$/;
const utf8=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
const fail=code=>{throw new Error(code);};
const require=(condition,code)=>{if(!condition)fail(code);};
const sha=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest("hex");
const bytes=value=>Buffer.isBuffer(value)?value:Buffer.from(value);
const allowedSegment=value=>typeof value==="string"&&!/\s|[\u0000-\u001f\u007f]/u.test(value)&&SEGMENT.test(value)&&value!=="."&&value!==".."&&!value.endsWith(".");
const allowedPath=path=>typeof path==="string"&&path.length<=512&&path.split("/").every(allowedSegment);
const exactHash=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const json=body=>{try{const text=utf8.decode(body);assertUniqueKeys(text);return JSON.parse(text);}catch{fail("invalid-source-metadata");}};

export function parsePluginSource(input) {
  require(typeof input==="string"&&input.length<=1024&&input.trim()===input&&!/[\u0000-\u0020\u007f]/u.test(input),"invalid-source");
  if(input.startsWith("https://github.com/")){
    // Reject normalization tricks, percent escapes, userinfo, queries, refs
    // with ambiguous slash boundaries, or arbitrary HTTPS providers.
    const parts=input.slice("https://github.com/".length).split("/");
    require(parts.length>=2&&OWNER.test(parts[0])&&REPO.test(parts[1])&&allowedSegment(parts[1]),"invalid-github-source");
    const owner=parts[0].toLowerCase(),repo=parts[1].toLowerCase(),tail=parts.slice(2);
    if(tail.length===0)return {kind:"github-directory",owner,repo,ref:null,directory:""};
    if(tail[0]==="tree"&&tail.length>=2&&allowedSegment(tail[1])){
      const directory=tail.slice(2).join("/");
      require(!directory||allowedPath(directory),"invalid-github-directory");
      return {kind:"github-directory",owner,repo,ref:tail[1],directory};
    }
    if(tail[0]==="releases"&&tail[1]==="download"&&tail.length===4&&
        allowedSegment(tail[2])&&allowedSegment(tail[3])&&tail[3].endsWith(".geplugin"))
      return {kind:"github-asset",owner,repo,tag:tail[2],asset:tail[3]};
    if(tail[0]==="releases"&&tail[1]==="tag"&&tail.length===3&&allowedSegment(tail[2]))
      return {kind:"github-directory",owner,repo,ref:tail[2],directory:""};
    if(tail[0]==="commit"&&tail.length===2&&SHA1.test(tail[1]))
      return {kind:"github-directory",owner,repo,ref:tail[1],directory:""};
    fail("unsupported-github-source");
  }
  const spec=input.startsWith("npm:")?input.slice(4):input;
  const index=spec.lastIndexOf("@");
  const [name,selector]=index>0?[spec.slice(0,index),spec.slice(index+1)]:[spec,"latest"];
  require(NPM_NAME.test(name)&&allowedSegment(selector)&&
    (parseVersion(selector)!==null||/^[a-z][a-z0-9._-]{0,31}$/.test(selector)),"invalid-npm-source");
  return {kind:"npm",name,selector};
}

function safeHttps(url,hosts) {
  let parsed;try{parsed=new URL(url);}catch{fail("invalid-source-url");}
  require(parsed.protocol==="https:"&&hosts.includes(parsed.hostname)&&!parsed.username&&!parsed.password&&
    !parsed.port&&!parsed.hash,"disallowed-source-url");
  return parsed.href;
}
export function createCredentialFreeTransport(fetchFn=globalThis.fetch) {
  require(typeof fetchFn==="function","network-transport-unavailable");
  return async ({url,accept,maxBytes,redirectHosts=[]})=>{
    require(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=LIMITS.archive,"invalid-source-limit");
    require(Array.isArray(redirectHosts)&&redirectHosts.every(h=>h==="release-assets.githubusercontent.com"),"disallowed-source-redirect-host");
    let current=safeHttps(url,["api.github.com","registry.npmjs.org"]);
    for(let hops=0;hops<=2;hops++){
      const response=await fetchFn(current,{method:"GET",redirect:"manual",credentials:"omit",
        headers:{Accept:accept,"User-Agent":"GitEverything-Plugin-Preview",...(new URL(current).hostname==="api.github.com"?{"X-GitHub-Api-Version":"2026-03-10"}:{})},signal:AbortSignal.timeout(15000)});
      if([301,302,303,307,308].includes(response.status)){
        const location=response.headers.get("location");
        await response.body?.cancel();
        require(hops<2&&location&&redirectHosts.length,"source-redirect-refused");
        current=safeHttps(new URL(location,current).href,redirectHosts);
        continue;
      }
      require(response.ok&&response.status===200,"source-http-failure");
      const declared=response.headers.get("content-length");
      require(declared===null||(/^\d+$/.test(declared)&&Number(declared)<=maxBytes),"source-response-too-large");
      require(response.body,"empty-source-response");
      const reader=response.body.getReader(),chunks=[];let total=0;
      try{
        while(true){const {done,value}=await reader.read();if(done)break;
          total+=value.byteLength;require(total<=maxBytes,"source-response-too-large");chunks.push(Buffer.from(value));}
      }finally{await reader.cancel().catch(()=>{});}
      return Buffer.concat(chunks,total);
    }
    fail("source-redirect-refused");
  };
}
async function get(transport,url,accept,maxBytes=LIMITS.metadata,redirectHosts=[]){
  const value=await transport({url,accept,maxBytes,redirectHosts});
  require(value instanceof Uint8Array&&value.byteLength<=maxBytes,"source-response-too-large");
  return bytes(value);
}
const metadata=(transport,url)=>get(transport,url,url.startsWith("https://api.github.com/")?"application/vnd.github+json":"application/json").then(json);
const githubBase=src=>"https://api.github.com/repos/"+src.owner+"/"+src.repo;
function strictBase64(value){
  require(typeof value==="string"&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value),"invalid-source-base64");
  const result=Buffer.from(value,"base64");
  require(result.toString("base64")===value,"invalid-source-base64");return result;
}
async function resolveCommit(src,transport){
  let ref=src.ref;
  if(ref===null){
    const r=await metadata(transport,githubBase(src));
    require(typeof r.full_name==="string"&&r.full_name.toLowerCase()===(src.owner+"/"+src.repo).toLowerCase()&&
      typeof r.default_branch==="string"&&r.default_branch.length<=128&&allowedPath(r.default_branch),"invalid-github-metadata");
    ref=r.default_branch;
  }
  const r=await metadata(transport,githubBase(src)+"/commits/"+encodeURIComponent(ref));
  require(typeof r.sha==="string"&&SHA1.test(r.sha)&&(!SHA1.test(ref)||r.sha===ref),"invalid-github-commit");
  require(typeof r.commit?.tree?.sha==="string"&&SHA1.test(r.commit.tree.sha),"invalid-github-tree");
  return {commit:r.sha,tree:r.commit.tree.sha};
}
function packageDigest(files){
  const hash=createHash("sha256");
  for(const name of ["manifest.json",...Object.keys(files).filter(n=>n!=="manifest.json").sort()]){
    const key=Buffer.from(name),data=files[name],length=Buffer.alloc(8);
    length.writeBigUInt64BE(BigInt(key.length));hash.update(length);hash.update(key);
    length.writeBigUInt64BE(BigInt(data.length));hash.update(length);hash.update(data);
  }
  return hash.digest("hex");
}
function validateFiles(files,appVersion) {
  const names=Object.keys(files);
  require(names.every(x=>FILES.has(x))&&names.includes("manifest.json")&&
    !(names.includes("LICENSE")&&names.includes("LICENSE.txt")),"invalid-package-layout");
  for(const name of names){
    const data=files[name],limit=name==="manifest.json"?MANIFEST_LIMIT_BYTES:LIMITS.documentation;
    require(Buffer.isBuffer(data)&&data.length<=limit,"package-file-size");
    let text;try{text=utf8.decode(data);}catch{fail("invalid-package-utf8");}
    require(!text.includes("\0"),"invalid-package-text");
  }
  const valid=validateManifestText(utf8.decode(files["manifest.json"]),{appVersion});
  require(valid.ok,"invalid-or-incompatible-manifest");
  return {manifest:valid.manifest,digest:packageDigest(files),enableEligible:valid.enableEligible};
}
// Pure publisher-side metadata inspection. Neither a registry write nor host
// approval: the exact same validated byte digest used by source previews.
export function inspectLocalHarnessPackage(files,{appVersion}={}) {
  const checked=validateFiles(files,appVersion);
  require(checked.manifest.schemaVersion===2&&!checked.enableEligible,"not-inert-harness-descriptor");
  return {manifest:checked.manifest,packageDigest:checked.digest,enableEligible:false,authority:false};
}
// Mirror the native raw Git tree object reconstruction, including Git's
// bytewise directory-name sort. A JSON sha echo is not tree identity.
function verifyGitTree(tree,expected) {
  require(tree&&typeof tree==="object"&&tree.sha===expected&&tree.truncated===false&&Array.isArray(tree.tree)&&tree.tree.length<=10000,"invalid-github-tree");
  const entries=[],seen=new Set();
  for(const row of tree.tree){
    require(row&&typeof row.path==="string"&&typeof row.mode==="string"&&typeof row.type==="string"&&typeof row.sha==="string","invalid-github-tree");
    const name=Buffer.from(row.path,"utf8");
    require(name.length>0&&name.length<=4096&&utf8.decode(name)===row.path&&row.path!=="."&&row.path!==".."&&!row.path.includes("/")&&!row.path.includes("\0")&&!seen.has(row.path),"invalid-github-tree");
    require(((row.type==="tree"&&row.mode==="040000")||(row.type==="blob"&&["100644","100755","120000"].includes(row.mode))||(row.type==="commit"&&row.mode==="160000"))&&SHA1.test(row.sha),"invalid-github-tree");
    seen.add(row.path);
    entries.push({name,key:row.type==="tree"?Buffer.concat([name,Buffer.from("/")]):name,row});
  }
  entries.sort((a,b)=>Buffer.compare(a.key,b.key));
  const raw=Buffer.concat(entries.map(({name,row})=>Buffer.concat([Buffer.from(row.mode.replace(/^0+/,"")+" "),name,Buffer.from([0]),Buffer.from(row.sha,"hex")])));
  require(sha("sha1",Buffer.concat([Buffer.from("tree "+raw.length+"\0"),raw]))===expected,"github-tree-integrity");
}
async function acquireGithubDirectory(src,transport,appVersion){
  const resolved=await resolveCommit(src,transport), commit=resolved.commit;
  let treeSha=resolved.tree, tree;
  for(const part of ["",...(src.directory?src.directory.split("/"):[])]){
    if(part){
      const matching=tree.tree.filter(item=>item.path===part);
      require(matching.length===1&&matching[0].type==="tree"&&matching[0].mode==="040000"&&SHA1.test(matching[0].sha),"invalid-github-directory");
      treeSha=matching[0].sha;
    }
    tree=await metadata(transport,githubBase(src)+"/git/trees/"+treeSha);
    verifyGitTree(tree,treeSha);
  }
  require(tree.tree.length>=1&&tree.tree.length<=FILES.size,"invalid-package-layout");
  const files=Object.create(null);
  for(const entry of tree.tree){
    const name=entry.path;
    require(FILES.has(name)&&!Object.hasOwn(files,name)&&entry.type==="blob"&&entry.mode==="100644"&&SHA1.test(entry.sha)&&
      Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=(name==="manifest.json"?MANIFEST_LIMIT_BYTES:LIMITS.documentation),
      "invalid-github-file");
    // Never follow metadata-provided download_url/git_url; request exact blob
    // endpoint from the original trusted repository and verify Git blob hash.
    const blob=await metadata(transport,githubBase(src)+"/git/blobs/"+entry.sha);
    require(blob.encoding==="base64"&&blob.sha===entry.sha&&blob.size===entry.size&&typeof blob.content==="string","invalid-github-blob");
    const data=strictBase64(blob.content.replace(/\n/g,""));
    require(data.length===entry.size&&sha("sha1",Buffer.concat([Buffer.from("blob "+data.length+"\0"),data]))===entry.sha,"github-blob-integrity");
    files[name]=data;
  }
  const valid=validateFiles(files,appVersion);
  return finish(src,valid,files,{canonicalURL:"https://github.com/"+src.owner+"/"+src.repo+"/tree/"+commit+(src.directory?"/"+src.directory:""),
    resolvedCommit:commit,integrity:valid.digest,integrityAlgorithm:"sha256-package",signatureState:"unverified"});
}

// Read archives only into capped memory. No extraction, links, special files,
// duplicated case-folded names, absolute/parent paths or executable entries.
function archiveName(raw,isDir) {
  require(typeof raw==="string"&&raw.length<=513,"archive-path");
  const name=isDir&&raw.endsWith("/")?raw.slice(0,-1):raw;
  require(allowedPath(name)&&name.split("/").every(part=>/^[A-Za-z0-9]/.test(part)),"archive-path");return name;
}
function archiveEntry(entries,seen,name,isDir,mode,data) {
  const folded=name.toLowerCase();
  require(!seen.has(folded)&&entries.length<LIMITS.entries,"archive-duplicate-or-limit");
  seen.add(folded);
  require(isDir||!(mode&0o111),"archive-executable-file");
  entries.push({name,isDir,data});
}
function tarString(buffer){
  const end=buffer.indexOf(0);
  require(end<0||buffer.subarray(end).every(n=>n===0),"invalid-tar-text-padding");
  return utf8.decode(end<0?buffer:buffer.subarray(0,end));
}
function tarNumber(buffer){
  const field=utf8.decode(buffer).replace(/^[ \0]+|[ \0]+$/g,"");
  require(/^[0-7]+$/.test(field),"archive-tar-number");
  const n=Number.parseInt(field,8);require(Number.isSafeInteger(n),"archive-tar-number");return n;
}
// One exact gzip member, matching the native bounded GzDecoder. Node's
// gunzip accepts concatenated members and trailing zero bytes. Parse the
// RFC1952 header, then require exact raw deflate consumption/CRC/ISIZE.
function singleGzip(input){
  require(input.length>=18&&input[0]===0x1f&&input[1]===0x8b&&input[2]===8&&(input[3]&0xe0)===0,"invalid-tgz");
  const flags=input[3],end=input.length-8;let at=10;
  const available=n=>require(at+n<=end,"invalid-tgz-header");
  if(flags&4){available(2);const n=input.readUInt16LE(at);at+=2;available(n);at+=n;}
  for(const flag of [8,16])if(flags&flag){const zero=input.indexOf(0,at);require(zero>=at&&zero<end,"invalid-tgz-header");at=zero+1;}
  if(flags&2){available(2);require((crc32(input.subarray(0,at))&0xffff)===input.readUInt16LE(at),"invalid-tgz-header");at+=2;}
  require(at<end,"invalid-tgz");
  const body=input.subarray(at,end);
  let result;try{result=inflateRawSync(body,{maxOutputLength:LIMITS.expanded,info:true});}catch{fail("invalid-tgz");}
  require(result.engine.bytesWritten===body.length&&crc32(result.buffer)===input.readUInt32LE(end)&&result.buffer.length===input.readUInt32LE(end+4),"invalid-tgz-integrity");
  return result.buffer;
}
export function readTgz(input) {
  require(input instanceof Uint8Array&&input.byteLength<=LIMITS.archive,"archive-size");
  input=bytes(input);
  const tar=singleGzip(input);
  require(tar.length%512===0,"invalid-tar-blocks");
  const entries=[],seen=new Set();let offset=0,terminated=false;
  while(offset+512<=tar.length){
    const header=tar.subarray(offset,offset+512);offset+=512;
    if(header.every(n=>n===0)){
      require(offset+512<=tar.length&&tar.subarray(offset).every(n=>n===0),"invalid-tar-terminator");terminated=true;break;
    }
    require(header.subarray(257,263).equals(Buffer.from([117,115,116,97,114,0]))||header.subarray(257,263).equals(Buffer.from("ustar ")),"unsupported-tar-format");
    const stored=tarNumber(header.subarray(148,156));
    const checksum=header.reduce((sum,n,i)=>sum+(i>=148&&i<156?32:n),0);
    require(stored===checksum,"archive-tar-checksum");
    const kind=header[156],isDir=kind===53;
    require((isDir||kind===48||kind===0)&&header.subarray(157,257).every(n=>n===0),"archive-special-file");
    const prefix=tarString(header.subarray(345,500));
    const name=archiveName((prefix?prefix+"/":"")+tarString(header.subarray(0,100)),isDir);
    const size=tarNumber(header.subarray(124,136)),mode=tarNumber(header.subarray(100,108));
    const padded=offset+Math.ceil(size/512)*512;
    require(Number.isSafeInteger(size)&&size>=0&&size<=LIMITS.expanded&&mode<=0o7777&&(!isDir||size===0)&&padded<=tar.length,"archive-entry-size");
    require(tar.subarray(offset+size,padded).every(n=>n===0),"invalid-tar-data-padding");
    archiveEntry(entries,seen,name,isDir,mode,Buffer.from(tar.subarray(offset,offset+size)));
    offset=padded;
  }
  require(terminated,"invalid-tar-terminator");return entries;
}
function crc32(data) {
  let crc=0xffffffff;
  for(const octet of data){crc^=octet;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
export function readGepluginZip(input) {
  require(input instanceof Uint8Array&&input.byteLength>=22&&input.byteLength<=LIMITS.archive,"archive-size");
  input=bytes(input);
  // Strict conventional EOCD, no comment, split archive, ZIP64 or other
  // trailing metadata. Central directory must cover all exact local entries.
  const e=input.length-22;
  require(input.readUInt32LE(e)===0x06054b50&&input.readUInt16LE(e+4)===0&&input.readUInt16LE(e+6)===0&&input.readUInt16LE(e+20)===0,"invalid-zip-directory");
  const total=input.readUInt16LE(e+10),centralSize=input.readUInt32LE(e+12),start=input.readUInt32LE(e+16);
  require(total>0&&total<=LIMITS.entries&&input.readUInt16LE(e+8)===total&&start+centralSize===e,"invalid-zip-directory");
  let offset=start,expanded=0;
  const entries=[],seen=new Set(),ranges=[];
  for(let i=0;i<total;i++){
    require(offset+46<=e&&input.readUInt32LE(offset)===0x02014b50,"invalid-zip-central");
    const made=input.readUInt16LE(offset+4),flags=input.readUInt16LE(offset+8),method=input.readUInt16LE(offset+10);
    const crc=input.readUInt32LE(offset+16),compressed=input.readUInt32LE(offset+20),size=input.readUInt32LE(offset+24);
    const len=input.readUInt16LE(offset+28),extra=input.readUInt16LE(offset+30),comment=input.readUInt16LE(offset+32);
    const disk=input.readUInt16LE(offset+34),attrs=input.readUInt32LE(offset+38),local=input.readUInt32LE(offset+42);
    require((flags===0||flags===0x800)&&(method===0||method===8)&&disk===0&&extra===0&&comment===0&&
      offset+46+len<=e&&len>0&&local+30<=start,"unsupported-zip-entry");
    const nameBytes=input.subarray(offset+46,offset+46+len),raw=utf8.decode(nameBytes);
    const isDir=raw.endsWith("/"),name=archiveName(raw,isDir);
    const mode=(attrs>>>16)&0xffff,type=mode&0xf000;
    require((attrs&0x408)===0&&(type===0||(isDir?type===0x4000:type===0x8000)),"archive-special-file");
    require((made>>>8)===3||(made>>>8)===0,"unsupported-zip-platform");
    require(input.readUInt32LE(local)===0x04034b50&&input.readUInt16LE(local+6)===flags&&
      input.readUInt16LE(local+8)===method&&input.readUInt32LE(local+14)===crc&&
      input.readUInt32LE(local+18)===compressed&&input.readUInt32LE(local+22)===size&&
      input.readUInt16LE(local+26)===len&&input.readUInt16LE(local+28)===0&&
      input.subarray(local+30,local+30+len).equals(nameBytes),"zip-header-mismatch");
    const dataStart=local+30+len,end=dataStart+compressed;
    require(end<=start&&size<=LIMITS.expanded-expanded&&(!isDir||size===0),"archive-entry-size");
    ranges.push([local,end]);expanded+=size;
    const body=input.subarray(dataStart,end);
    let data;
    if(method===0){require(compressed===size,"zip-entry-integrity");data=Buffer.from(body);}
    else{
      let result;try{result=inflateRawSync(body,{maxOutputLength:Math.max(1,size),info:true});}catch{fail("zip-inflate-failure");}
      require(result.engine.bytesWritten===body.length,"zip-entry-integrity");
      data=result.buffer;
    }
    require(data.length===size&&crc32(data)===crc,"zip-entry-integrity");
    archiveEntry(entries,seen,name,isDir,mode,data);
    offset+=46+len;
  }
  require(offset===e,"invalid-zip-central");
  ranges.sort((a,b)=>a[0]-b[0]);let at=0;
  for(const [lo,hi] of ranges){require(lo===at&&hi>lo,"zip-overlap-or-hidden-content");at=hi;}
  require(at===start,"zip-hidden-content");return entries;
}
function selectedFiles(entries,root,allowedOutside=new Set()){
  const files=Object.create(null);
  const prefix=root?root+"/":"";
  for(const entry of entries){
    if(entry.isDir){
      // Directory records are allowed only for parent path to the selected
      // package. Arbitrary directories inside inert package are not supported.
      require(root&&(root===entry.name||root.startsWith(entry.name+"/")),"invalid-package-layout");continue;
    }
    if(allowedOutside.has(entry.name))continue;
    require(entry.name.startsWith(prefix),"invalid-package-layout");
    const name=entry.name.slice(prefix.length);
    require(FILES.has(name)&&!Object.hasOwn(files,name),"invalid-package-layout");
    files[name]=entry.data;
  }
  return files;
}
async function acquireNpm(src,transport,appVersion){
  const encoded=encodeURIComponent(src.name);
  const registry="https://registry.npmjs.org/";
  // Version/tag lookup returns one exact immutable version, not arbitrary
  // lifecycle scripts or npm install. No .npmrc/environment credentials.
  const meta=await metadata(transport,registry+encoded+"/"+encodeURIComponent(src.selector));
  require(meta.name===src.name&&parseVersion(meta.version)!==null&&
    (!parseVersion(src.selector)||meta.version===src.selector),"invalid-npm-version");
  const bare=src.name.split("/").at(-1),url=registry+src.name+"/-/"+bare+"-"+meta.version+".tgz";
  require(meta.dist?.tarball===url&&typeof meta.dist.integrity==="string"&&meta.dist.integrity.startsWith("sha512-"),"invalid-npm-integrity");
  const expected=strictBase64(meta.dist.integrity.slice(7));
  require(expected.length===64,"invalid-npm-integrity");
  const archive=await get(transport,url,"application/octet-stream",LIMITS.archive);
  require(timingSafeEqual(createHash("sha512").update(archive).digest(),expected),"npm-tarball-integrity");
  const entries=readTgz(archive);
  const packageJson=entries.find(entry=>entry.name==="package/package.json"&&!entry.isDir);
  require(packageJson&&packageJson.data.length<=LIMITS.documentation,"invalid-npm-package-json");
  const pkg=json(packageJson.data);
  require(pkg.name===src.name&&pkg.version===meta.version,"npm-package-identity");
  const relative=pkg.gitEverything?.manifest??"manifest.json";
  require(allowedPath(relative)&&relative.split("/").at(-1)==="manifest.json","invalid-npm-manifest-path");
  const dir=relative.split("/").slice(0,-1).join("/");
  const files=selectedFiles(entries,"package"+(dir?"/"+dir:""),new Set(["package/package.json"]));
  const valid=validateFiles(files,appVersion);
  require(valid.manifest.version===meta.version,"npm-manifest-version-mismatch");
  return finish(src,valid,files,{canonicalURL:url,packageName:src.name,resolvedVersion:meta.version,
    integrity:meta.dist.integrity,integrityAlgorithm:"sha512-tarball",archiveSha256:sha("sha256",archive),signatureState:"unverified"});
}
async function acquireGithubAsset(src,transport,appVersion){
  const tag=await metadata(transport,githubBase(src)+"/releases/tags/"+encodeURIComponent(src.tag));
  require(tag.tag_name===src.tag&&Number.isSafeInteger(tag.id)&&tag.id>0&&Array.isArray(tag.assets)&&tag.assets.length<=512,"invalid-github-release");
  const assets=tag.assets.filter(asset=>asset.name===src.asset);
  require(assets.length===1,"github-release-asset-ambiguous");
  const asset=assets[0];
  require(Number.isSafeInteger(asset.id)&&asset.id>0&&asset.state==="uploaded"&&
    Number.isSafeInteger(asset.size)&&asset.size>0&&asset.size<=LIMITS.archive&&
    typeof asset.digest==="string"&&asset.digest.startsWith("sha256:")&&SHA256.test(asset.digest.slice(7)),"invalid-github-asset-integrity");
  const resolved=await resolveCommit({...src,ref:src.tag},transport);
  // Fetch exact asset ID, not tag URL, only accepted signed-location redirect
  // host. A missing GitHub content digest fails closed.
  const url=githubBase(src)+"/releases/assets/"+asset.id;
  const archive=await get(transport,url,"application/octet-stream",LIMITS.archive,["release-assets.githubusercontent.com"]);
  require(archive.length===asset.size&&exactHash(sha("sha256",archive),asset.digest.slice(7)),"github-asset-integrity");
  const files=selectedFiles(readGepluginZip(archive),"");
  const valid=validateFiles(files,appVersion);
  return finish(src,valid,files,{canonicalURL:url,observedTagCommit:resolved.commit,releaseId:tag.id,assetId:asset.id,
    integrity:asset.digest,integrityAlgorithm:"sha256-asset",archiveSha256:sha("sha256",archive),signatureState:"unverified"});
}
function lockHash(lock) {
  return sha("sha256",Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(lock).sort().map(key=>[key,lock[key]])))));
}
function finish(src,valid,files,provenance) {
  const sourceLock={schemaVersion:1,kind:src.kind,...provenance,pluginId:valid.manifest.id,publisher:valid.manifest.publisher,
    pluginVersion:valid.manifest.version,pluginApiVersion:PLUGIN_API_VERSION,packageDigest:valid.digest};
  const lockDigest=lockHash(sourceLock);
  return {sourceLock,lockDigest,manifest:valid.manifest,enableEligible:valid.enableEligible,files};
}
export async function acquirePluginPreview(input,{appVersion,transport=createCredentialFreeTransport()}={}){
  const src=parsePluginSource(input);
  require(typeof appVersion==="string"&&typeof transport==="function","invalid-source-options");
  if(src.kind==="npm")return acquireNpm(src,transport,appVersion);
  if(src.kind==="github-directory")return acquireGithubDirectory(src,transport,appVersion);
  return acquireGithubAsset(src,transport,appVersion);
}
export function verifyPreviewConsent(preview,{expectedLockDigest,expectedPackageDigest,approved}={}){
  require(approved===true&&typeof expectedLockDigest==="string"&&SHA256.test(expectedLockDigest)&&
    typeof expectedPackageDigest==="string"&&SHA256.test(expectedPackageDigest),"source-consent-required");
  require(exactHash(lockHash(preview.sourceLock),expectedLockDigest)&&
    exactHash(preview.lockDigest,expectedLockDigest)&&exactHash(packageDigest(preview.files),expectedPackageDigest)&&
    exactHash(preview.sourceLock.packageDigest,expectedPackageDigest),"source-preview-changed");
  // Return data copies, not a grant or an installation path. Rust must
  // independently validate actual package bytes and authorization.
  return {sourceLock:structuredClone(preview.sourceLock),files:Object.fromEntries(
    Object.entries(preview.files).map(([name,data])=>[name,Buffer.from(data)]))};
}
