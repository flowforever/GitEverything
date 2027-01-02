"""Actual platform-native accelerator; no synthetic renderer/host menu event injection."""
import os, sys, subprocess, threading, queue, tempfile, time, json, pathlib, platform
ROOT = pathlib.Path(__file__).resolve().parent
os.chdir(ROOT)
def run(cmd, timeout=4):
    p=subprocess.run(cmd,capture_output=True,text=True,timeout=timeout)
    if p.returncode != 0: raise RuntimeError(f"{cmd[0]} failed: {p.stderr.strip()}")
    return p.stdout
def key(pid):
    if sys.platform=="linux":
        windows=run(["xdotool","search","--all","--onlyvisible","--pid",str(pid),"--name","^GE464 Native Host Fixture$"]).split()
        if len(windows)!=1: raise RuntimeError(f"expected exact fixture window, got {windows}")
        run(["xdotool","windowactivate","--sync",windows[0]])
        if run(["xdotool","getactivewindow"]).strip()!=windows[0] or run(["xdotool","getwindowpid",windows[0]]).strip()!=str(pid):
            raise RuntimeError("foreground is not exact fixture host window and PID")
        run(["xdotool","key","--clearmodifiers","ctrl+alt+j"])
    elif sys.platform=="win32":
        # Activate exact title, then verify title and PID before sending input.
        # only after verifying foreground process ID equals our fixture PID.
        script=f'''
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class GE464NativeInput {{
 [DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder t, int n);
}}
'@
$w=New-Object -ComObject WScript.Shell
if(-not $w.AppActivate("GE464 Native Host Fixture")){{throw 'fixture activation failed'}}
Start-Sleep -Milliseconds 80
[uint32]$p=0
[IntPtr]$h=[GE464NativeInput]::GetForegroundWindow()
[void][GE464NativeInput]::GetWindowThreadProcessId($h,[ref]$p)
$t=New-Object System.Text.StringBuilder 256
[void][GE464NativeInput]::GetWindowText($h,$t,256)
if($t.ToString() -ne "GE464 Native Host Fixture"){{throw "foreground is not exact host window"}}
if($p -ne {pid}){{throw 'foreground is not exact fixture PID'}}
$w.SendKeys('^%j')
'''
        run(["powershell","-NoProfile","-NonInteractive","-Command",script],7)
    elif sys.platform=="darwin":
        # Actual OS event. Runner needs a real active Aqua session and
        # accessibility/automation permission; failure is not bypassed.
        run(["osascript","-e",f'''
tell application "System Events"
 set targetProcess to first application process whose unix id is {pid}
 set frontmost of targetProcess to true
 perform action "AXRaise" of window "GE464 Native Host Fixture" of targetProcess
 if name of front window of targetProcess is not "GE464 Native Host Fixture" then error "Wrong host window"
 if unix id of first application process whose frontmost is true is not {pid} then error "Wrong foreground process"
 keystroke "j" using {{command down, option down}}
end tell
'''],5)
    else: raise RuntimeError("unsupported actual native input platform")
def proc_snapshot(out,name):
    # Whole hosted job contains synthetic process data, no personal desktop.
    # Snapshots corroborate engine process existence only, not per-WebView PID.
    cmd=["powershell","-NoProfile","-Command","Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress"] if sys.platform=="win32" else ["ps","-axo","pid,ppid,comm"]
    try:(out/name).write_text(run(cmd,5),encoding="utf-8")
    except Exception as e:(out/name).write_text("unavailable: "+str(e),encoding="utf-8")
def main():
    out=ROOT/"evidence";out.mkdir(exist_ok=False)
    binary=ROOT/"target"/"debug"/("ge464-native-gui-fixture.exe" if sys.platform=="win32" else "ge464-native-gui-fixture")
    env=os.environ.copy()
    env["GE464_SYNTHETIC_DESTROY"]="yes"
    with tempfile.TemporaryDirectory(prefix="ge464-gui-") as tmp:
        env["GE464_FIXTURE_JOURNAL"]=str(pathlib.Path(tmp)/"fresh-journal")
        p=subprocess.Popen([str(binary)],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,text=True,encoding="utf-8",errors="replace",bufsize=1)
        q=queue.Queue()
        def reader():
            try:
                for line in p.stdout:q.put(line)
            finally:q.put(None)
        threading.Thread(target=reader,daemon=True).start()
        deadline=time.monotonic()+50; seen_key=False;passed=False
        try:
            with (out/"native.log").open("w",encoding="utf-8") as log:
                while time.monotonic()<deadline:
                    try:line=q.get(timeout=.1)
                    except queue.Empty:continue
                    if line is None:break
                    log.write(line);log.flush();print(line,end="",flush=True)
                    if line.startswith("AWAIT_NATIVE_KEY"):
                        if seen_key:raise RuntimeError("duplicate native input request")
                        seen_key=True
                        key(p.pid)
                        # Capture separate observational process tree after key,
                        # do not consume actual response deadline from Rust.
                        threading.Thread(target=proc_snapshot,args=(out,"during-processes.txt"),daemon=True).start()
                    if line.startswith("PASS native_gui_same_app_separate_windows"):passed=True
            ret=p.wait(timeout=max(.1,deadline-time.monotonic()))
            if ret!=0 or not seen_key or not passed:raise RuntimeError(f"actual qualification failed, exit={ret} native_key={seen_key} pass={passed}")
            proc_snapshot(out,"after-processes.txt")
            (out/"result.json").write_text(json.dumps({"platform":platform.platform(),"fixture_pid":p.pid,"native_key_sent":seen_key,"actual_pass":passed,"scope":"same-app separate native windows on synthetic content; not signed product or same-window embedding"},indent=2))
        finally:
            if p.poll() is None:
                # Kill only owned child fixture, not engine-name matches or
                # unrelated processes, after genuine failure/timeout.
                p.kill();p.wait(timeout=5)
if __name__=="__main__":main()
