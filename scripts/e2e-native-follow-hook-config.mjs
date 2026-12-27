// Verify only the app-created synthetic Codex handler. Never execute a command
// parsed from configuration, and never read a user's hook directory.
import assert from 'node:assert/strict';
import {lstatSync,realpathSync} from 'node:fs';
import path from 'node:path';
const marker='giteverything-agent-progress-v1';
const prefix='powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ';
const before="$ErrorActionPreference='Stop';try{$info=New-Object System.Diagnostics.ProcessStartInfo;$info.FileName='";
const after="';$info.Arguments='agent-progress codex "+marker+"';$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardInput=$true;$child=[System.Diagnostics.Process]::Start($info);try{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}finally{$child.StandardInput.Close()};$child.WaitForExit()}catch{}";
export function decodeWindowsFollowHook(command) {
  assert.ok(typeof command==='string'&&command.startsWith(prefix));
  const encoded=command.slice(prefix.length);assert.ok(encoded.length<=16384&&/^[A-Za-z0-9+/]+={0,2}$/.test(encoded));
  const bytes=Buffer.from(encoded,'base64');assert.equal(bytes.toString('base64'),encoded);assert.equal(bytes.length%2,0);
  const source=bytes.toString('utf16le');assert.deepEqual(Buffer.from(source,'utf16le'),bytes);
  assert.ok(source.startsWith(before)&&source.endsWith(after),'exact shipped static PowerShell wrapper required');
  const quoted=source.slice(before.length,source.length-after.length);
  assert.match(quoted,/^(?:[^'\r\n\0]|'')+$/);const exe=quoted.replaceAll("''", "'");
  assert.equal(source,before+exe.replaceAll("'","''")+after);
  assert.match(exe,/^(?:\\\\\?\\)?[A-Za-z]:[\\/]/);return exe;
}
export function assertFollowHookDocument(doc,command) {
  assert.ok(typeof command==='string'&&command.length>0);
  const handler={type:'command',command,timeout:3};const group={matcher:'^apply_patch$|^Bash$',hooks:[handler]};
  assert.deepEqual(doc,{hooks:{PreToolUse:[group],PostToolUse:[group],SessionEnd:[{hooks:[handler]}]}});
}
export function assertFollowHookConfig({doc,command,binary,platform=process.platform}) {
  assertFollowHookDocument(doc,command);
  const st=lstatSync(binary);assert.ok(st.isFile()&&!st.isSymbolicLink());
  const canonical=realpathSync.native(binary);
  if(platform==='win32') {
    assert.equal(process.platform,'win32','the real native Windows binary identity is required');
    const exe=decodeWindowsFollowHook(command),n=p=>p.replaceAll('\\','/').toLowerCase();
    assert.equal(n(realpathSync.native(exe)),n(canonical),'exact owned frozen executable required');
    assert.ok(lstatSync(exe).isFile()&&!lstatSync(exe).isSymbolicLink());
  } else {
    assert.ok(path.isAbsolute(binary));
    assert.equal(command,"'"+canonical.replaceAll("'","'\"'\"'")+"' agent-progress codex "+marker);
  }
}
