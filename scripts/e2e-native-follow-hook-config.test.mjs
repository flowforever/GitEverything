import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,realpathSync,writeFileSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {decodeWindowsFollowHook,assertFollowHookDocument,assertFollowHookConfig} from './e2e-native-follow-hook-config.mjs';
const prefix='powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ';
const code=String.raw`$ErrorActionPreference='Stop';try{$info=New-Object System.Diagnostics.ProcessStartInfo;$info.FileName='D:\a\_temp\Judd''s & Tools\gitdesktop.exe';$info.Arguments='agent-progress codex giteverything-agent-progress-v1';$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardInput=$true;$child=[System.Diagnostics.Process]::Start($info);try{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}finally{$child.StandardInput.Close()};$child.WaitForExit()}catch{}`;
const encode=s=>prefix+Buffer.from(s,'utf16le').toString('base64');
const document=command=>({hooks:{PreToolUse:[{matcher:'^apply_patch$|^Bash$',hooks:[{type:'command',command,timeout:3}]}],PostToolUse:[{matcher:'^apply_patch$|^Bash$',hooks:[{type:'command',command,timeout:3}]}],SessionEnd:[{hooks:[{type:'command',command,timeout:3}]}]}});
test('exact Windows source launcher is decoded, marker in encoded payload only',()=>{
 const command=encode(code);assert.equal(command.includes('giteverything-agent-progress-v1'),false);assert.equal(decodeWindowsFollowHook(command),String.raw`D:\a\_temp\Judd's & Tools\gitdesktop.exe`);
 for(const s of [code+';Write-Output 1',code.replace('codex','claude'),code.replace('$false','$true'),code.replace('WaitForExit','Kill'),code.replace(String.raw`D:\a\_temp\Judd''s & Tools\gitdesktop.exe`,'relative.exe')])assert.throws(()=>decodeWindowsFollowHook(encode(s)));
 assert.throws(()=>decodeWindowsFollowHook(command+'!'));assert.throws(()=>decodeWindowsFollowHook('powershell.exe '+command));assertFollowHookDocument(document(command),command);
});
test('exact subscriptions and owned executable are required, no foreign handler or command',()=>{
 const root=mkdtempSync(path.join(realpathSync.native(os.tmpdir()),'ge-follow-hook-proof-'));
 try{
  const binary=path.join(root,"Judd's tools");writeFileSync(binary,'synthetic fixture');
  const command="'"+binary.replaceAll("'","'\"'\"'")+"' agent-progress codex giteverything-agent-progress-v1";const doc=document(command);
  assertFollowHookConfig({doc,command,binary,platform:'linux'});
  assert.throws(()=>assertFollowHookConfig({doc:document(command+'; evil'),command:command+'; evil',binary,platform:'linux'}));
  for(const mutate of [d=>delete d.hooks.SessionEnd,d=>d.hooks.PreToolUse[0].hooks.push({type:'command',command:'foreign',timeout:3}),d=>d.hooks.PostToolUse[0].hooks[0].timeout=4,d=>d.hooks.PostToolUse[0].matcher='Bash',d=>d.hooks.PostToolUse[0].hooks[0].command='other']){
   const altered=structuredClone(doc);mutate(altered);assert.throws(()=>assertFollowHookDocument(altered,command));
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});
