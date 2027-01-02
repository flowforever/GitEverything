"""Actual platform-native keyboard input; no synthetic renderer/host menu event injection."""
import os, sys, subprocess, threading, queue, tempfile, time, json, pathlib, platform
import shutil, plistlib, hashlib
ROOT = pathlib.Path(__file__).resolve().parent
TOTAL_PROCESS_TIMEOUT = 185  # independent from native 7s fault gate
MAC_BUNDLE_ID = "test.giteverything.ge464.embeddedqual"
def file_identity(path):
    info=path.stat()
    return f"{info.st_dev}:{info.st_ino}"
def prepare_mac_bundle(binary, fresh_root):
    # Real isolated .app with the exact existing binary bytes. No App rebuild,
    # signing, LaunchServices search, user installation or process-name lookup.
    bundle=fresh_root/"GE464 Embedded Qualification.app"
    contents=bundle/"Contents"
    executable=contents/"MacOS"/binary.name
    executable.parent.mkdir(parents=True,exist_ok=False)
    with (contents/"Info.plist").open("xb") as plist:
        plistlib.dump({"CFBundleIdentifier":MAC_BUNDLE_ID,
            "CFBundleExecutable":binary.name,
            "CFBundleName":"GE464 Embedded Qualification",
            "CFBundleDisplayName":"GE464 Embedded Qualification",
            "CFBundlePackageType":"APPL",
            "CFBundleVersion":"1",
            "CFBundleShortVersionString":"0.0.1",
            "NSHighResolutionCapable":True,
            "LSUIElement":False,"LSBackgroundOnly":False},plist)
    shutil.copy2(binary,executable)
    if hashlib.sha256(binary.read_bytes()).digest()!=hashlib.sha256(executable.read_bytes()).digest():
        raise RuntimeError("fixture .app executable differs from actual built binary")
    if not os.access(executable,os.X_OK):raise RuntimeError("fixture .app binary is not executable")
    return executable.resolve()
os.chdir(ROOT)
def run(cmd, timeout=4):
    p=subprocess.run(cmd,capture_output=True,text=True,timeout=timeout)
    if p.returncode != 0: raise RuntimeError(f"{cmd[0]} failed: {p.stderr.strip()}")
    return p.stdout
def key(pid, executable=None, mac_script=None, mac_identity=None):
    if sys.platform=="linux":
        windows=run(["xdotool","search","--all","--onlyvisible","--pid",str(pid),"--name","^GE464 Native Host Fixture$"]).split()
        if len(windows)!=1: raise RuntimeError(f"expected exact fixture window, got {windows}")
        run(["xdotool","windowactivate","--sync",windows[0]])
        if run(["xdotool","getactivewindow"]).strip()!=windows[0] or run(["xdotool","getwindowpid",windows[0]]).strip()!=str(pid):
            raise RuntimeError("foreground is not exact fixture host window and PID")
        run(["xdotool","key","--clearmodifiers","ctrl+alt+j"])
    elif sys.platform=="win32":
        from windows_native_input import NativeWindows,native_menu_key
        # Real keyboard navigation of the exact app-owned Win32 menu; this
        # separately qualifies native control, not Ctrl+Alt+J accelerator.
        receipt=native_menu_key(NativeWindows(),pid)
        print(receipt,flush=True)
        return receipt
    elif sys.platform=="darwin":
        # Real Aqua/Accessibility verification, then real OS accelerator.
        # Never synthesize a MenuEvent, bypass TCC or target any other PID.
        if executable is None or mac_script is None or mac_identity is None:raise RuntimeError("exact fixture .app executable, prelaunch identity and compiled input script required")
        expected_path=executable.resolve(strict=True)
        identity=mac_identity
        if file_identity(expected_path)!=identity:raise RuntimeError("fixture executable identity changed after spawn")
        # Keep native script stderr diagnostics (including canonical paths) in
        # the hosted job log on both success and failure.
        cmd=["osascript",str(mac_script),str(pid),MAC_BUNDLE_ID,str(expected_path),identity]
        process=subprocess.run(cmd,capture_output=True,text=True,timeout=3.5)
        if process.stderr.strip():print(process.stderr.strip(),flush=True)
        if process.returncode!=0:raise RuntimeError(f"osascript failed: {process.stderr.strip()}")
        receipt=process.stdout.strip()
        expected=f"GE464_MAC_NATIVE_KEY exact_PID={pid} regular_bundle={MAC_BUNDLE_ID} executable_stat={identity} exact_host_title=verified"
        if receipt!=expected:raise RuntimeError("missing exact macOS native-input verification receipt")
        print(receipt,flush=True)
        return receipt
    else: raise RuntimeError("unsupported actual native input platform")
def mac_preflight(pid,executable,mac_script,mac_identity):
    if sys.platform!="darwin" or executable is None or mac_script is None or mac_identity is None:
        raise RuntimeError("unexpected actual macOS readiness request")
    expected=executable.resolve(strict=True)
    if file_identity(expected)!=mac_identity:raise RuntimeError("preflight executable identity changed")
    cmd=["osascript",str(mac_script),str(pid),MAC_BUNDLE_ID,str(expected),mac_identity,"preflight"]
    p=subprocess.run(cmd,capture_output=True,text=True,timeout=10)
    if p.stderr.strip():print(p.stderr.strip(),flush=True)
    if p.returncode!=0:raise RuntimeError(f"actual Mac readiness failed: {p.stderr}")
    receipt=p.stdout.strip()
    want=f"GE464_MAC_PREFLIGHT exact_PID={pid} exact_host_title=verified"
    if receipt!=want:raise RuntimeError("missing exact Mac readiness receipt")
    return receipt
def peer_key(pid, executable=None, mac_script=None, mac_identity=None):
    # Actual unmodified z key after the native actor's embedded B focus
    # request. Never re-focus the parent/other child: trusted DOM input must
    # land on the exactly armed child, or native qualification fails.
    if sys.platform=="linux":
        windows=run(["xdotool","search","--all","--onlyvisible","--pid",str(pid),"--name","^GE464 Native Host Fixture$"]).split()
        if len(windows)!=1 or run(["xdotool","getactivewindow"]).strip()!=windows[0] or run(["xdotool","getwindowpid",windows[0]]).strip()!=str(pid):
            raise RuntimeError("peer key parent HWND/PID not exact foreground")
        run(["xdotool","key","z"])
        return f"GE464_EMBEDDED_PEER_OS_KEY exact_PID={pid} key=z"
    if sys.platform=="win32":
        from windows_native_input import NativeWindows, GUI_INMENUMODE, GUI_POPUPMENUMODE, GUI_SYSTEMMENUMODE
        api=NativeWindows();hwnd=api.find_host(pid)
        actual_pid,thread=api.owner(hwnd);flags,_,_=api.gui(thread)
        if actual_pid!=pid or api.foreground()!=hwnd or api.title(hwnd)!="GE464 Native Host Fixture" or flags&(GUI_INMENUMODE|GUI_POPUPMENUMODE|GUI_SYSTEMMENUMODE) or not api.modifiers_clear():
            raise RuntimeError("peer key unsafe native HWND/menu/modifiers")
        api.press(0x5a)
        return f"GE464_EMBEDDED_PEER_OS_KEY exact_PID={pid} exact_HWND={hwnd:#x} key=z"
    if sys.platform=="darwin":
        if executable is None or mac_script is None or mac_identity is None:raise RuntimeError("missing exact Mac fixture identity")
        expected=executable.resolve(strict=True)
        if file_identity(expected)!=mac_identity:raise RuntimeError("peer executable identity changed")
        cmd=["osascript",str(mac_script),str(pid),MAC_BUNDLE_ID,str(expected),mac_identity,"peer"]
        p=subprocess.run(cmd,capture_output=True,text=True,timeout=3.5)
        if p.stderr.strip(): print(p.stderr.strip(),flush=True)
        if p.returncode!=0:raise RuntimeError(f"actual macOS peer input failed: {p.stderr}")
        receipt=p.stdout.strip();want=f"GE464_EMBEDDED_PEER_OS_KEY exact_PID={pid} key=z"
        if receipt!=want:raise RuntimeError("missing exact macOS peer input receipt")
        return receipt
    raise RuntimeError("unsupported real peer input platform")
def proc_snapshot(out,name):
    # Whole hosted job contains synthetic process data, no personal desktop.
    # Snapshots corroborate engine process existence only, not per-WebView PID.
    cmd=["powershell","-NoProfile","-Command","Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress"] if sys.platform=="win32" else ["ps","-axo","pid,ppid,comm"]
    try:(out/name).write_text(run(cmd,5),encoding="utf-8")
    except Exception as e:(out/name).write_text("unavailable: "+str(e),encoding="utf-8")
def main():
    out=ROOT/"evidence";out.mkdir(exist_ok=False)
    binary=ROOT/"target"/"debug"/("ge464-native-embedded-fixture.exe" if sys.platform=="win32" else "ge464-native-embedded-fixture")
    env=os.environ.copy()
    env["GE464_EMBEDDED_PROBE"]="yes"
    with tempfile.TemporaryDirectory(prefix="ge464-gui-") as tmp:
        env["GE464_FIXTURE_JOURNAL"]=str(pathlib.Path(tmp)/"fresh-journal")
        mac_script=None
        mac_identity=None
        if sys.platform=="darwin":
            binary=prepare_mac_bundle(binary,pathlib.Path(tmp))
            mac_identity=file_identity(binary)
            # Compile exact AppleScript before the fixture's fault clock starts;
            # this does not send input or alter any OS permission.
            mac_script=pathlib.Path(tmp)/"ge464-native-input.scpt"
            run(["osacompile","-o",str(mac_script),str(ROOT/"mac_native_input.applescript")],10)
        p=subprocess.Popen([str(binary)],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,text=True,encoding="utf-8",errors="replace",bufsize=1)
        q=queue.Queue()
        def reader():
            try:
                for line in p.stdout:q.put(line)
            finally:q.put(None)
        threading.Thread(target=reader,daemon=True).start()
        deadline=time.monotonic()+TOTAL_PROCESS_TIMEOUT; seen_key=False;seen_peer_key=False;seen_preflight=False;passed=False;seen_restored_key=False;replacement_passed=False;mac_blocked=False;native_destroyed=False
        try:
            with (out/"native.log").open("w",encoding="utf-8") as log:
                while time.monotonic()<deadline:
                    try:line=q.get(timeout=.1)
                    except queue.Empty:continue
                    if line is None:break
                    log.write(line);log.flush();print(line,end="",flush=True)
                    if line.startswith("AWAIT_MAC_PREFLIGHT"):
                        if seen_preflight or seen_key:raise RuntimeError("unexpected repeated Mac readiness request")
                        receipt=mac_preflight(p.pid,binary,mac_script,mac_identity)
                        journal=pathlib.Path(env["GE464_FIXTURE_JOURNAL"])
                        scratch=journal/"mac-preflight.tmp"
                        with scratch.open("x",encoding="utf-8") as f:f.write(receipt+"\n")
                        scratch.rename(journal/"mac-preflight")
                        (out/"mac-preflight-receipt.txt").write_text(receipt+"\n",encoding="utf-8")
                        seen_preflight=True
                    if line.startswith("AWAIT_NATIVE_KEY"):
                        if sys.platform=="darwin" and not seen_preflight:raise RuntimeError("fault started without exact Mac readiness")
                        if seen_key:raise RuntimeError("duplicate native input request")
                        seen_key=True
                        input_receipt=key(p.pid,binary,mac_script,mac_identity)
                        if input_receipt:
                            name="windows-input-receipt.txt" if sys.platform=="win32" else "mac-input-receipt.txt"
                            (out/name).write_text(input_receipt+"\n",encoding="utf-8")
                        # Capture separate observational process tree after key,
                        # do not consume actual response deadline from Rust.
                        threading.Thread(target=proc_snapshot,args=(out,"during-processes.txt"),daemon=True).start()
                    if line.startswith("AWAIT_PEER_KEY"):
                        if not seen_key or seen_peer_key:raise RuntimeError("unexpected peer input request")
                        seen_peer_key=True
                        peer_receipt=peer_key(p.pid,binary,mac_script,mac_identity)
                        (out/"peer-input-receipt.txt").write_text(peer_receipt+"\n",encoding="utf-8")
                    if line.startswith("PASS native_gui_same_window_embedded_probe"):passed=True
                    if line.startswith("NATIVE_CHILD_DESTROYED "):
                        if sys.platform=="darwin" or not passed or native_destroyed:raise RuntimeError("unexpected native destruction receipt")
                        native_destroyed=True
                    if line.startswith("AWAIT_RESTORED_KEY"):
                        if sys.platform=="darwin" or not passed or not native_destroyed or seen_restored_key:raise RuntimeError("unexpected replacement key request")
                        seen_restored_key=True
                        restored_receipt=peer_key(p.pid,binary,mac_script,mac_identity)
                        (out/"restored-input-receipt.txt").write_text(restored_receipt+"\n",encoding="utf-8")
                    if line.startswith("PASS native_child_replacement "):
                        if not passed or not seen_restored_key:raise RuntimeError("replacement without actual restored key")
                        replacement_passed=True
                    if line.startswith("NATIVE_CHILD_REPLACEMENT_BLOCKED platform=macos "):mac_blocked=True
            ret=p.wait(timeout=max(.1,deadline-time.monotonic()))
            if ret!=0 or not seen_key or not seen_peer_key or not passed:raise RuntimeError(f"actual qualification failed, exit={ret} native_key={seen_key} peer_key={seen_peer_key} pass={passed}")
            if sys.platform=="darwin":
                if not mac_blocked or replacement_passed or seen_restored_key:raise RuntimeError("Mac must explicitly remain lifecycle-blocked")
            elif not replacement_passed or not seen_restored_key or not native_destroyed:
                raise RuntimeError("native lifecycle qualification failed; no replacement admission")
            proc_snapshot(out,"after-processes.txt")
            (out/"result.json").write_text(json.dumps({"platform":platform.platform(),"fixture_pid":p.pid,"native_key_sent":seen_key,"peer_key_sent":seen_peer_key,"actual_pass":passed,"native_child_replacement_pass":replacement_passed,"native_child_destroyed":native_destroyed,"native_restored_key_sent":seen_restored_key,"mac_lifecycle_blocked":mac_blocked,"scope":"same-window synthetic 5s fault on all platforms; quiescent native child replacement only Linux/Windows; macOS explicitly blocked; no process mapping, memory reclaim or signed product"},indent=2))
        finally:
            if p.poll() is None:
                # Kill only owned child fixture, not engine-name matches or
                # unrelated processes, after genuine failure/timeout.
                p.kill();p.wait(timeout=5)
if __name__=="__main__":main()
