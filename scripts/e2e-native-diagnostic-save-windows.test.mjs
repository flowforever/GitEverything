import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./e2e-native-diagnostic-save-windows.ps1',import.meta.url),'utf8');
test('native save selector requires exact owned filename not folder-specific edit ID',()=>{
 assert.ok(!source.includes('1152,"Edit"')&&!source.includes("Get-Exact 1152 'Edit'"));
 for(const clause of ['ProcessId(dialog)==pid && ProcessId(child)==pid','IsChild(dialog,child)','IsWindowVisible(dialog) && IsWindowVisible(child)','IsWindowEnabled(dialog) && IsWindowEnabled(child)','ClassName(dialog)=="#32770" && Title(dialog)=="Save As"','IsOwnedChild(dialog,hwnd,pid,"Edit")','ReadFileText(dialog,entry,pid)==expected','matches.Count>1','ExactFilenameEdit(dialog,pid,"GitEverything-diagnostics.txt")!=entry','ExactFilenameEdit($dialog,[uint32]$fixturePid,$target) -ne $edit','ReadFileText($dialog,$edit,[uint32]$fixturePid) -cne $target','Get-Exact 2 \'Button\' \'Cancel\'','Get-Exact 1 \'Button\' \'Save\'','Test-Path -LiteralPath $target','DescribeOwnedChildren'])assert.ok(source.includes(clause),clause);
});
test('diagnostic scope records only bounded owned class/id/default match, not raw text',()=>{
 assert.ok(source.includes('rows.Count>=64'));
 assert.ok(source.includes('defaultExact=true')&&source.includes('defaultExact=false'));
 assert.ok(source.includes('rows.Add("class="+cls+" id="+GetDlgCtrlID(hwnd)+marker)'));
 assert.ok(!source.includes('rows.Add(value)')&&!source.includes('Write-Output $target'));
});
