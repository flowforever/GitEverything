import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./e2e-native-diagnostic-save-windows.ps1',import.meta.url),'utf8');
test('native save selector requires exact owned filename not folder-specific edit ID',()=>{
 assert.ok(!source.includes('1152,"Edit"')&&!source.includes("Get-Exact 1152 'Edit'"));
 for(const clause of ['ProcessId(dialog)==pid && ProcessId(child)==pid','IsChild(dialog,child)','IsWindowVisible(dialog) && IsWindowVisible(child)','IsWindowEnabled(dialog) && IsWindowEnabled(child)','ClassName(dialog)=="#32770" && Title(dialog)=="Save As"','IsOwnedChild(dialog,hwnd,pid,"Edit")','ReadFileText(dialog,entry,pid)==expected','matches.Count>1','ExactFilenameEdit(dialog,pid,before)!=entry','ExactFilenameEdit($dialog,[uint32]$fixturePid,$target) -ne $edit','ReadFileText($dialog,$edit,[uint32]$fixturePid) -cne $target','Get-Exact 2 \'Button\' \'Cancel\'','Get-Exact 1 \'Button\' \'Save\'','Test-Path -LiteralPath $target','DescribeOwnedChildren'])assert.ok(source.includes(clause),clause);
});
test('diagnostic scope records only bounded owned class/id/default match, not raw text',()=>{
 assert.ok(source.includes('rows.Count>=64'));
 assert.ok(['defaultKind=full','defaultKind=stem','defaultKind=empty','defaultKind=other'].every(x=>source.includes(x)));
 assert.ok(source.includes('rows.Add("class="+cls+" id="+GetDlgCtrlID(hwnd)+marker)'));
 assert.ok(!source.includes('rows.Add(value)')&&!source.includes('Write-Output $target'));
});

const section=(from,to)=>{const a=source.indexOf(from);const b=source.indexOf(to,a+from.length);assert.ok(a>=0&&b>a);return source.slice(a,b);};
test('native only adds exact source-default stem with independent actual filename-label/readback, no generic Edit fallback',()=>{
 const s=section('function Test-ExactFilenameLabel','function Get-QualifiedFilename');
 assert.match(s,/IsExactChild\(\$dialog,\$entry,\[uint32\]\$fixturePid,1001,'Edit',\$null\)/);
 assert.match(s,/Current\.ProcessId -ne \$fixturePid/);
 assert.match(s,/Current\.NativeWindowHandle -ne \$entry/);
 assert.match(s,/Current\.ControlType -ne .*ControlType\]::Edit/);
 assert.match(s,/Current\.IsOffscreen -or !\$a\.Current\.IsEnabled/);
 assert.match(s,/\$label -cne 'File name:' -and \$label -cne 'File name'/);
 assert.match(s,/TryGetCurrentPattern\(\[System\.Windows\.Automation\.ValuePattern\]::Pattern/);
 assert.match(s,/Current\.IsReadOnly -or \$pattern\.Current\.Value -cne \$expected/);
 assert.match(s,/ReadFileText\(\$dialog,\$entry,\[uint32\]\$fixturePid\)/);
 assert.match(s,/return \(\$native -ceq \$expected\)/);
 const q=section('function Get-QualifiedFilename','try {\n $cancel=');
 assert.match(q,/Ambiguous exact filename spellings/);
 assert.match(q,/\$stem -ne \[IntPtr\]::Zero -and \(Test-ExactFilenameLabel \$stem 'GitEverything-diagnostics'\)/);
 assert.doesNotMatch(q,/SetFileText|AcceptFile|PostMessage|SendText/);
});
test('closed source prevalue, process generation and exact destination reverified before one native accept',()=>{
 const native=section('public static void SetFileText','public static string ReadFileText');
 assert.match(native,/before!="GitEverything-diagnostics.txt"\s*&&\s*\(before!="GitEverything-diagnostics" \|\| GetDlgCtrlID\(entry\)!=1001\)/);
 assert.match(native,/ExactFilenameEdit\(dialog,pid,before\)!=entry/);
 assert.equal((native.match(/SendText\(/g)||[]).length,1);
 const process=section('$initialProcess=','function Wait-For');
 assert.match(process,/\$initialProcess\.Handle/);
 assert.match(process,/\$initialProcess\.HasExited -or \$p\.StartTime\.ToUniversalTime\(\)\.Ticks -ne \$initialStart/);
 const branch=section("if($Mode -ceq 'save'){"," }else{");
 const order=['$qualified=Wait-For','$recheck=Get-QualifiedFilename','Filename qualification changed before write','SetFileText(','Exact target did not read back','Verify-App','Target appeared before save','Exact unique target changed before Save','Labelled filename target changed before Save','AcceptFile('];
 let last=-1;for(const m of order){const n=branch.indexOf(m,last+1);assert.ok(n>last,m);last=n;}
 assert.equal((branch.match(/AcceptFile\(/g)||[]).length,1);
 assert.doesNotMatch(branch,/SendKeys|SetValue\(|InvokePattern|Focus\(/);
});
test('failure emits bounded categoricals only, never arbitrary control or path text',()=>{
 const d=section('public static string[] DescribeOwnedChildren','public static void AcceptFile');
 assert.match(d,/defaultKind=full/);assert.match(d,/defaultKind=stem/);assert.match(d,/defaultKind=empty/);assert.match(d,/defaultKind=other/);
 assert.match(d,/rows.Count>=64/);assert.doesNotMatch(d,/\+value\b|\+Title\(/);
 assert.match(source,/SAVE_FILENAME_CENSUS stemObserved=.+labelAndValueExact=/);
 assert.doesNotMatch(source,/Write-Output \$native|Error\.WriteLine\(\$label|Error\.WriteLine\(\$target/);
});
