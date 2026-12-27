// Exact read-only proof of the native Bash hook's bounded pre-tool snapshot.
// Bash paths are opaque before execution: the shipped status is Uncertain,
// with an actual private before map, not Pending (explicit named edits only).
import assert from 'node:assert/strict';
import { lstatSync } from 'node:fs';
import path from 'node:path';
const norm=(p,platform=process.platform)=>platform==='win32'?p.replaceAll('\\','/').toLowerCase():p;
const words=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&JSON.stringify(Object.keys(v).sort())===JSON.stringify([...keys].sort());
export function parseShellReceipt(raw){
  assert.ok(typeof raw==='string'&&Buffer.byteLength(raw)<262144);
  // Nanosecond timestamps are u64 and cannot be exactly represented by Number.
  return JSON.parse(raw,(key,value,context)=>{
    if(key!=='modified_ns')return value;
    if(value===null)return null;
    assert.equal(typeof value,'number');assert.match(context?.source??'',/^(0|[1-9][0-9]*)$/);
    assert.ok(BigInt(context.source)<=0xffffffffffffffffn);return context.source;
  });
}
export function actualBeforeSnapshot(repo,created){
  assert.ok(Array.isArray(created)&&new Set(created).size===created.length);
  return Object.fromEntries([...created].sort().map(file=>{
    assert.match(file,/^e2e-follow-[a-f]\.txt$/);const st=lstatSync(path.join(repo,file),{bigint:true});
    assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.mtimeNs>0n&&st.size<=65536n);
    return [file,{status:'??',size:Number(st.size),modified_ns:st.mtimeNs.toString()}];
  }));
}
export function exactScopedShellReceipt(entries,{repo,session,call,since,now,before,file,platform=process.platform}){
  if(!Array.isArray(entries)||!Number.isSafeInteger(since)||!Number.isSafeInteger(now)||now<since)return false;
  const matched=entries.filter(x=>x?.event?.provider==='codex'&&x.event.sessionId===session&&x.event.toolUseId===call);
  if(matched.length!==1)return false;
  const item=matched[0],e=item.event;
  if(!words(e,['provider','sessionId','toolUseId','worktreePath','paths','status','timestamp'])||
    typeof item.common!=='string'||typeof e.worktreePath!=='string'||norm(item.common,platform)!==norm(path.join(repo,'.git'),platform)||norm(e.worktreePath,platform)!==norm(repo,platform)||
    !Number.isSafeInteger(e.timestamp)||e.timestamp<since||e.timestamp>now)return false;
  // Manual scope only; registered anchors must remain absent (the product
  // omits empty anchors) and the full envelope shape must be exact.
  if(before!==undefined){
    if(!words(item,['common','event','before'])||e.status!=='uncertain'||!Array.isArray(e.paths)||e.paths.length!==0||!words(item.before,Object.keys(before)))return false;
    return Object.entries(before).every(([p,m])=>words(item.before[p],['status','size','modified_ns'])&&item.before[p].status===m.status&&item.before[p].size===m.size&&item.before[p].modified_ns===m.modified_ns);
  }
  return words(item,['common','event'])&&e.status==='observed'&&typeof file==='string'&&JSON.stringify(e.paths)===JSON.stringify([file]);
}
