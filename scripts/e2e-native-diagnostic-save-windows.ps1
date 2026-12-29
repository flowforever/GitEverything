# Actual owned Windows Save As dialog: no global keyboard or arbitrary path.
param([Parameter(Mandatory=$true)][ValidateSet('cancel','save')][string]$Mode)
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GE_NATIVE_DESKTOP_GIT_SCENARIO -cne 'desktop-diagnostics-export') {throw 'Exact disposable Windows diagnostic export lane required'}
$root=[IO.Path]::GetFullPath($env:GE_NATIVE_DIR)
if ([IO.Path]::GetDirectoryName($root) -ine [IO.Path]::GetFullPath($env:RUNNER_TEMP) -or [IO.Path]::GetFileName($root) -cnotmatch '^ge-native-e2e-[A-Za-z0-9-]+$') {throw 'Wrong private fixture root'}
$parent=Join-Path $root 'diagnostic-export'
$target=Join-Path $parent 'fixture-report.txt'
foreach($p in @($root,$parent)){
 $item=Get-Item -LiteralPath $p -Force
 if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Not an exact private directory'}
}
if(Test-Path -LiteralPath $target){throw 'Existing export target refused'}
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class FixtureDiagnosticSaveWindows {
    private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder title, int max);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern IntPtr SendText(IntPtr hwnd,uint msg,UIntPtr wParam,string lParam,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern IntPtr ReadText(IntPtr hwnd,uint msg,UIntPtr wParam,StringBuilder lParam,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll", EntryPoint="PostMessageW", SetLastError=true)]
    private static extern bool PostMessage(IntPtr hwnd,uint msg,IntPtr wParam,IntPtr lParam);
    public static uint ProcessId(IntPtr hwnd) { uint pid; GetWindowThreadProcessId(hwnd,out pid); return pid; }
    public static bool IsOwnedChild(IntPtr dialog, IntPtr child, uint pid, string className) {
        return IsWindow(dialog) && IsWindow(child) && ProcessId(dialog)==pid && ProcessId(child)==pid &&
            IsChild(dialog,child) && IsWindowVisible(dialog) && IsWindowVisible(child) &&
            IsWindowEnabled(dialog) && IsWindowEnabled(child) &&
            ClassName(dialog)=="#32770" && Title(dialog)=="Save As" &&
            ClassName(child)==className;
    }
    public static bool IsExactChild(IntPtr dialog, IntPtr child, uint pid, int id, string className, string title) {
        return IsOwnedChild(dialog,child,pid,className) && GetDlgCtrlID(child)==id &&
            (title==null || Title(child)==title);
    }
    public static IntPtr ExactChild(IntPtr dialog, uint pid, int id, string className, string title) {
        var matches = new List<IntPtr>();
        EnumChildWindows(dialog,(hwnd,param) => {
            if(IsExactChild(dialog,hwnd,pid,id,className,title)) matches.Add(hwnd);
            return true;
        },IntPtr.Zero);
        if(matches.Count>1) throw new InvalidOperationException("Ambiguous fixture child control");
        return matches.Count==1 ? matches[0] : IntPtr.Zero;
    }
    // #129 actual Save As existed, but the folder picker's Edit ID 1152
    // was not exposed. The exact filename supplied by the application is the
    // stable discriminator; do not guess another numeric child ID or click
    // an arbitrary Edit. Only a unique owned visible enabled Edit whose
    // actual readback exactly matches the supplied filename is eligible.
    public static IntPtr ExactFilenameEdit(IntPtr dialog, uint pid, string expected) {
        var matches = new List<IntPtr>(); var candidates = new List<IntPtr>();
        EnumChildWindows(dialog,(hwnd,param) => {
            if(IsOwnedChild(dialog,hwnd,pid,"Edit")) candidates.Add(hwnd);
            return true;
        },IntPtr.Zero);
        if(candidates.Count>32) throw new InvalidOperationException("Too many owned Save Edit controls");
        foreach(var entry in candidates) {
            if(ReadFileText(dialog,entry,pid)==expected) matches.Add(entry);
        }
        if(matches.Count>1) throw new InvalidOperationException("Ambiguous exact default filename Edit");
        return matches.Count==1 ? matches[0] : IntPtr.Zero;
    }
    public static void SetFileText(IntPtr dialog, IntPtr entry, uint pid, string before, string value) {
        if(before!="GitEverything-diagnostics.txt" &&
           (before!="GitEverything-diagnostics" || GetDlgCtrlID(entry)!=1001))
            throw new InvalidOperationException("Unsupported filename qualification");
        if(entry==IntPtr.Zero || ExactFilenameEdit(dialog,pid,before)!=entry)
            throw new InvalidOperationException("Not the unique verified default filename Edit");
        UIntPtr result;
        if(SendText(entry,0x000C,UIntPtr.Zero,value,2,5000,out result)==IntPtr.Zero || result==UIntPtr.Zero)
            throw new InvalidOperationException("Native WM_SETTEXT failed");
    }
    public static string ReadFileText(IntPtr dialog, IntPtr entry, uint pid) {
        if(!IsOwnedChild(dialog,entry,pid,"Edit")) throw new InvalidOperationException("Not the verified owned Save Edit");
        var b = new StringBuilder(32768); UIntPtr result;
        if(ReadText(entry,0x000D,new UIntPtr((uint)b.Capacity),b,2,5000,out result)==IntPtr.Zero)
            throw new InvalidOperationException("Native WM_GETTEXT failed");
        return b.ToString();
    }
    // Never dump arbitrary control text. Record only bounded owned native
    // class/ID and whether the Edit matches the known synthetic filename.
    public static string[] DescribeOwnedChildren(IntPtr dialog,uint pid) {
        var rows=new List<string>();
        EnumChildWindows(dialog,(hwnd,param)=>{
            if(rows.Count>=64)return false;
            string cls=ClassName(hwnd);
            if(!IsOwnedChild(dialog,hwnd,pid,cls))return true;
            string marker="";
            if(cls=="Edit"){
                try {string value=ReadFileText(dialog,hwnd,pid);
                    marker=value=="GitEverything-diagnostics.txt"?" defaultKind=full":
                           value=="GitEverything-diagnostics"?" defaultKind=stem":
                           value.Length==0?" defaultKind=empty":" defaultKind=other";}
                catch {marker=" readbackUnavailable=true";}
            }
            rows.Add("class="+cls+" id="+GetDlgCtrlID(hwnd)+marker);return true;
        },IntPtr.Zero);
        return rows.ToArray();
    }
    public static void AcceptFile(IntPtr dialog, IntPtr button, uint pid) {
        if(!IsExactChild(dialog,button,pid,1,"Button","Save"))
            throw new InvalidOperationException("Not the verified Save button");
        // Asynchronous BM_CLICK creates the actual native button notification;
        // the dialog may destroy the button HWND during its normal response.
        if(!PostMessage(button,0x00F5,IntPtr.Zero,IntPtr.Zero)) throw new InvalidOperationException("Native button click failed");
    }
    public static void CancelFile(IntPtr dialog, IntPtr button, uint pid) {
        if(!IsExactChild(dialog,button,pid,2,"Button","Cancel"))
            throw new InvalidOperationException("Not the verified Cancel button");
        if(!PostMessage(button,0x00F5,IntPtr.Zero,IntPtr.Zero)) throw new InvalidOperationException("Native Cancel click failed");
    }
    public static string Title(IntPtr hwnd) { var b = new StringBuilder(1024); GetWindowText(hwnd,b,b.Capacity); return b.ToString(); }
    public static string ClassName(IntPtr hwnd) { var b = new StringBuilder(256); GetClassName(hwnd,b,b.Capacity); return b.ToString(); }
    public static IntPtr[] VisibleOwnedWindows(uint pid) {
        var result = new HashSet<IntPtr>();
        EnumProc save=(hwnd, param) => {
            uint current; GetWindowThreadProcessId(hwnd,out current);
            if(current==pid && IsWindowVisible(hwnd)) result.Add(hwnd);
            return true;
        };
        EnumWindows((hwnd,param) => {
            uint current; GetWindowThreadProcessId(hwnd,out current);
            if(current==pid) { save(hwnd,param); EnumChildWindows(hwnd,save,IntPtr.Zero); }
            return true;
        },IntPtr.Zero);
        var list = new IntPtr[result.Count]; result.CopyTo(list); return list;
    }
}
'@

$fixturePid=0
if(![int]::TryParse($env:GE_NATIVE_PID,[ref]$fixturePid) -or $fixturePid -le 0){throw 'Missing exact app PID'}
$initialProcess=Get-Process -Id $fixturePid -ErrorAction Stop
$initialStart=$initialProcess.StartTime.ToUniversalTime().Ticks
$null=$initialProcess.Handle # keep the actual kernel process object through the dialog
function Verify-App {
 $p=Get-Process -Id $fixturePid -ErrorAction Stop
 if($initialProcess.HasExited -or $p.StartTime.ToUniversalTime().Ticks -ne $initialStart -or
    [IO.Path]::GetFullPath($p.Path) -ine [IO.Path]::GetFullPath($env:GE_NATIVE_BIN)){throw 'App process identity differs'}
}
function Wait-For([scriptblock]$probe,[string]$label){
 $deadline=[DateTime]::UtcNow.AddSeconds(20)
 do{$v=& $probe;if($null -ne $v){return $v};Start-Sleep -Milliseconds 150}while([DateTime]::UtcNow -lt $deadline)
 throw "Timed out: $label"
}
Verify-App
$dialog=Wait-For {
 $matches=@([FixtureDiagnosticSaveWindows]::VisibleOwnedWindows([uint32]$fixturePid)|Where-Object{
  [FixtureDiagnosticSaveWindows]::Title($_) -ceq 'Save As' -and [FixtureDiagnosticSaveWindows]::ClassName($_) -ceq '#32770' -and [FixtureDiagnosticSaveWindows]::IsWindowEnabled($_)
 })
 if($matches.Count -gt 1){throw 'Ambiguous owned Save As dialog'}
 if($matches.Count -eq 1){return $matches[0]}
} 'exact owned Save As dialog'
function Get-Exact([int]$id,[string]$class,[AllowNull()][string]$title){
 $t=if($class -eq 'Edit'){$null}else{$title}
 $h=[FixtureDiagnosticSaveWindows]::ExactChild($dialog,[uint32]$fixturePid,$id,$class,$t)
 if($h -ne [IntPtr]::Zero){return $h}
}
# Actual #52449166787 Save As exposed one owned native Edit ID1001
# but its value did not equal the full default filename. Do not infer what
# it was. The only additional allowed spelling is the exact stem of the
# source-declared default, independently bound to the visible native
# File name UI Automation label and matching ValuePattern readback.
function Test-ExactFilenameLabel([IntPtr]$entry,[string]$expected) {
 if(![FixtureDiagnosticSaveWindows]::IsExactChild($dialog,$entry,[uint32]$fixturePid,1001,'Edit',$null)){return $false}
 try {
  $a=[System.Windows.Automation.AutomationElement]::FromHandle($entry)
  if($a.Current.ProcessId -ne $fixturePid -or [IntPtr]$a.Current.NativeWindowHandle -ne $entry -or
     $a.Current.ControlType -ne [System.Windows.Automation.ControlType]::Edit -or
     $a.Current.IsOffscreen -or !$a.Current.IsEnabled){return $false}
  # The raw name is used only in memory and never exported. Refuse generic
  # unnamed Edit, search box, other field, or ambiguity rather than guess.
  $label=$a.Current.Name
  if($label -cne 'File name:' -and $label -cne 'File name'){return $false}
  $pattern=$null
  if(!$a.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){return $false}
  if($pattern.Current.IsReadOnly -or $pattern.Current.Value -cne $expected){return $false}
  $native=[FixtureDiagnosticSaveWindows]::ReadFileText($dialog,$entry,[uint32]$fixturePid)
  return ($native -ceq $expected)
 } catch [System.Windows.Automation.ElementNotAvailableException] {return $false}
}
function Get-QualifiedFilename {
 Verify-App
 $full=[FixtureDiagnosticSaveWindows]::ExactFilenameEdit($dialog,[uint32]$fixturePid,'GitEverything-diagnostics.txt')
 $stem=[FixtureDiagnosticSaveWindows]::ExactFilenameEdit($dialog,[uint32]$fixturePid,'GitEverything-diagnostics')
 if($full -ne [IntPtr]::Zero -and $stem -ne [IntPtr]::Zero){throw 'Ambiguous exact filename spellings'}
 if($full -ne [IntPtr]::Zero){return [pscustomobject]@{Handle=$full;Before='GitEverything-diagnostics.txt';Kind='full'}}
 if($stem -ne [IntPtr]::Zero -and (Test-ExactFilenameLabel $stem 'GitEverything-diagnostics')){
  return [pscustomobject]@{Handle=$stem;Before='GitEverything-diagnostics';Kind='stem-labelled'}
 }
}
try {
 $cancel=Wait-For {Get-Exact 2 'Button' 'Cancel'} 'exact Cancel button'
 Verify-App
 if($Mode -ceq 'save'){
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $qualified=Wait-For {Get-QualifiedFilename} 'unique qualified default filename Edit'
  $edit=$qualified.Handle
  $save=Wait-For {Get-Exact 1 'Button' 'Save'} 'exact Save button'
  $recheck=Get-QualifiedFilename
  if($null -eq $recheck -or $recheck.Handle -ne $edit -or $recheck.Kind -cne $qualified.Kind){throw 'Filename qualification changed before write'}
  Write-Output ('ACTUAL_SAVE_FILENAME_QUALIFIED kind='+$qualified.Kind)
  [FixtureDiagnosticSaveWindows]::SetFileText($dialog,$edit,[uint32]$fixturePid,$qualified.Before,$target)
  if([FixtureDiagnosticSaveWindows]::ReadFileText($dialog,$edit,[uint32]$fixturePid) -cne $target){throw 'Exact target did not read back'}
  Verify-App
  if(Test-Path -LiteralPath $target){throw 'Target appeared before save'}
  if([FixtureDiagnosticSaveWindows]::ExactFilenameEdit($dialog,[uint32]$fixturePid,$target) -ne $edit){throw 'Exact unique target changed before Save'}
  if($qualified.Kind -ceq 'stem-labelled' -and !(Test-ExactFilenameLabel $edit $target)){throw 'Labelled filename target changed before Save'}
  [FixtureDiagnosticSaveWindows]::AcceptFile($dialog,$save,[uint32]$fixturePid)
 }else{
  # Cancel acts only on the authenticated owned Save As dialog; it never
  # changes a filename or writes anything. The caller proves absence of file.
  [FixtureDiagnosticSaveWindows]::CancelFile($dialog,$cancel,[uint32]$fixturePid)
 }
} catch {
 Verify-App
 [FixtureDiagnosticSaveWindows]::DescribeOwnedChildren($dialog,[uint32]$fixturePid) | ForEach-Object { [Console]::Error.WriteLine($_) }
 if($Mode -ceq 'save'){
  try {
   $s=[FixtureDiagnosticSaveWindows]::ExactFilenameEdit($dialog,[uint32]$fixturePid,'GitEverything-diagnostics')
   $hasStem=$s -ne [IntPtr]::Zero
   $labelAndValue=$hasStem -and (Test-ExactFilenameLabel $s 'GitEverything-diagnostics')
   [Console]::Error.WriteLine(('SAVE_FILENAME_CENSUS stemObserved='+$hasStem+' labelAndValueExact='+$labelAndValue))
  } catch {[Console]::Error.WriteLine('SAVE_FILENAME_CENSUS unavailable=true')}
 }
 throw
}
[void](Wait-For {if(![FixtureDiagnosticSaveWindows]::IsWindow($dialog) -or ![FixtureDiagnosticSaveWindows]::IsWindowVisible($dialog)){return $true}} 'exact native dialog closed')
Write-Output ('ACTUAL_OWNED_SAVE_DIALOG_'+$Mode.ToUpperInvariant())
