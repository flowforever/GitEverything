# Native wheel only, scoped to one already-foreground exact fixture HWND.
# No focus activation, desktop permission change, arbitrary path/action or JS event.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GE_FROZEN_DESKTOP_SCENARIO -cne 'desktop-repo-edge-native') { throw 'Exact hosted edge scenario only' }
$root=(Get-Item -LiteralPath $env:GE_NATIVE_DIR -Force).FullName
if ((Split-Path -Parent $root) -ine (Get-Item -LiteralPath $env:RUNNER_TEMP).FullName -or (Split-Path -Leaf $root) -cnotmatch '^ge-native-e2e-[a-f0-9]{32}$') {throw 'Exact private root required'}
$binary=Join-Path $root 'gitdesktop.exe'
if ($env:GE_NATIVE_BIN -ine $binary -or $env:GE_NATIVE_REPO -ine (Join-Path $root 'home\FixtureCheckout')) {throw 'Exact private executable and repo required'}
foreach($p in @($root,$binary,$env:GE_NATIVE_REPO)){if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Reparse path refused'}}
$ownerId=[int]$env:GE_NATIVE_PID
$app=Get-Process -Id $ownerId
if($app.Path -ine $binary -or $app.MainWindowHandle -eq [IntPtr]::Zero){throw 'Owned exact application unavailable'}
$v=$env:GE_OWNED_EDGE_VIEWPORT_JSON | ConvertFrom-Json
. (Join-Path $PSScriptRoot 'e2e-native-owned-edge-windows-plan.ps1')
$coast=$env:GE_OWNED_EDGE_PHASE -ceq "boundary-coast"
if ($coast) {
 if ($env:GE_OWNED_EDGE_COAST_ONLY -cne "1") {throw "Exact Windows only coast scenario required"}
 $plan=Read-OwnedEdgeCoastPlan $env:GE_OWNED_EDGE_PLAN_JSON
} else { $plan=Read-OwnedEdgePlan $env:GE_OWNED_EDGE_PLAN_JSON }
if($v.nativeWindow.label -cne 'main' -or $v.nativeWindow.scale -ne 1 -or $v.devicePixelRatio -ne 1 -or $v.innerWidth -ne $v.nativeWindow.innerWidth -or $v.innerHeight -ne $v.nativeWindow.innerHeight -or $v.innerWidth -lt 320 -or $v.innerHeight -lt 240 -or $v.innerWidth -gt 4096 -or $v.innerHeight -gt 4096 -or $v.x -lt 0 -or $v.y -lt 0 -or $v.x -ge $v.innerWidth -or $v.y -ge $v.innerHeight){throw 'Exact native viewport refused'}
Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OwnedNativeWheel {
 [StructLayout(LayoutKind.Sequential)] public struct POINT {public int X,Y;}
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int L,T,R,B;}
 [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {public int dx,dy;public uint data,flags,time;public UIntPtr extra;}
 [StructLayout(LayoutKind.Sequential)] public struct INPUT {public uint type;public MOUSEINPUT mi;}
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
 [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint f);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref POINT p);
 [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
 [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] static extern UInt32 SendInput(uint n,INPUT[] input,int size);
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 public static void Init(){if(SetThreadDpiAwarenessContext(new IntPtr(-4))==IntPtr.Zero)throw new Exception("Cannot select exact physical DPI context");}
 public static POINT Verify(IntPtr hwnd,uint pid,int ox,int oy,int w,int h,int x,int y){
   RECT r;POINT o=new POINT();uint p;
   if(GetForegroundWindow()!=hwnd||GetWindowThreadProcessId(hwnd,out p)==0||p!=pid||!GetClientRect(hwnd,out r)||!ClientToScreen(hwnd,ref o)||o.X!=ox||o.Y!=oy||r.R-r.L!=w||r.B-r.T!=h||x<0||x>=w||y<0||y>=h)throw new Exception("Native owner/geometry changed");
   POINT t=new POINT{X=ox+x,Y=oy+y};if(GetAncestor(WindowFromPoint(t),2)!=hwnd)throw new Exception("Native point occluded or not owned");return t;
 }
 public static void Move(POINT t){if(!SetCursorPos(t.X,t.Y))throw new Exception("Native pointer move failed");}
 public static void Pulse(POINT t,int sign,int magnitude){POINT p;if(!GetCursorPos(out p)||p.X!=t.X||p.Y!=t.Y)throw new Exception("Native pointer moved");if((sign!=1&&sign!=-1)||(magnitude!=120&&magnitude!=240&&magnitude!=360&&magnitude!=480))throw new Exception("Invalid pulse");var i=new INPUT{type=0,mi=new MOUSEINPUT{data=unchecked((uint)(-magnitude*sign)),flags=0x0800}};if(SendInput(1,new[]{i},Marshal.SizeOf(typeof(INPUT)))!=1)throw new Exception("SendInput failed");}
}
'@
[OwnedNativeWheel]::Init()
$h=$app.MainWindowHandle
function Confirm-Target {
 $p=Get-Process -Id $ownerId
 if($p.Path -ine $binary -or $p.MainWindowHandle -ne $h){throw 'Exact owning process changed'}
 [OwnedNativeWheel]::Verify($h,[uint32]$ownerId,[int]$v.nativeWindow.innerX,[int]$v.nativeWindow.innerY,[int]$v.innerWidth,[int]$v.innerHeight,[int]$v.x,[int]$v.y)
}
$point=Confirm-Target
[OwnedNativeWheel]::Move($point)
$clock=[Diagnostics.Stopwatch]::StartNew()
for($i=0;$i -lt $plan.Count;$i++){
 $now=Confirm-Target
 if($now.X -ne $point.X -or $now.Y -ne $point.Y){throw 'Target changed'}
 $magnitude=120
 if ($coast) {$magnitude=[int]$plan[$i].wheelData}
 [OwnedNativeWheel]::Pulse($now,[int]$plan[$i].sign,$magnitude)
 $receipt=@{index=$i;sign=[int]$plan[$i].sign;pause=[int]$plan[$i].pause;pid=$ownerId;windowID=$h.ToInt64().ToString();x=$now.X;y=$now.Y;uptime=$clock.Elapsed.TotalSeconds;existingGrant=$true;permissionsChanged=$false;globalInputPosted=$true}
 if ($coast) {$receipt.wheelData=$magnitude}
 $receipt|ConvertTo-Json -Compress
 if($i+1 -lt $plan.Count){Start-Sleep -Milliseconds ([int]$plan[$i].pause)}
}
