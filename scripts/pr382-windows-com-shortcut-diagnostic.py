"""Exact Windows COM shortcut diagnosis only. No App/ordinary Rust run."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import queue
import re
import subprocess
import sys
import threading
import time

BASE="b7221abe1ff64eafc452f18c4acce1e8a843d638"
BRANCH="refs/heads/test/pr382-windows-com-shortcut-diagnostic-v1"
WORKFLOW=".github/workflows/pr382-windows-com-shortcut-diagnostic.yml"
SELF="scripts/pr382-windows-com-shortcut-diagnostic.py"
TEST="scripts/pr382-windows-com-shortcut-diagnostic.test.py"
LOADER="scripts/pr382-windows-ordinary-nextest-loader.py"
LOADER_GIT="e67c907825c05e1704e004ff29a04d9d7011e7b8"
LOADER_SHA="34bb990617c0f16f00a5bc255d9a9eb86757cdce7160dddb9d738cc2a3dcc79b"
PS_SHA="c604343dbc68f6c3816cb9595ef86cb39fdfbf5ee60342ca5349c9324767497e"
IMAGE="20261213.340.1"
STAGES=("startup","signature_begin","signature_ok","com_create_begin","com_create_ok",
        "shortcut_create_begin","shortcut_create_ok","target_set_begin","target_set_ok",
        "save_begin","save_ok","reopen_begin","reopen_ok","readback_begin","readback_ok","done")
TOTAL_SECONDS=120
STAGE_SECONDS=30
STARTUP_SECONDS=15
MAX_LINE=256
PS_COMMAND=r"""$ErrorActionPreference='Stop'
$clock=[Diagnostics.Stopwatch]::StartNew()
function Mark([string]$stage) {
  [Console]::Out.WriteLine('GE_COM_STAGE '+$stage+' '+$clock.ElapsedMilliseconds.ToString([Globalization.CultureInfo]::InvariantCulture))
  [Console]::Out.Flush()
}
Mark 'startup'
Mark 'signature_begin'
$signature=Get-AuthenticodeSignature -LiteralPath $env:GE_DIAGNOSTIC_POWERSHELL
if ($signature.Status.ToString() -ne 'Valid' -or $null -eq $signature.SignerCertificate) { throw 'fixed system signature invalid' }
$signer=$signature.SignerCertificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)
if ($signer -notin @('Microsoft Windows','Microsoft Windows Publisher','Microsoft Corporation') -or $signature.SignerCertificate.Subject -notmatch '(?:^|,\s*)O=Microsoft Corporation(?:,|$)') { throw 'fixed system signer invalid' }
Mark 'signature_ok'
Mark 'com_create_begin'
$s=New-Object -ComObject WScript.Shell
Mark 'com_create_ok'
Mark 'shortcut_create_begin'
$l=$s.CreateShortcut($env:GE_FIXTURE_LNK)
Mark 'shortcut_create_ok'
Mark 'target_set_begin'
$l.TargetPath=$env:GE_FIXTURE_TARGET
Mark 'target_set_ok'
Mark 'save_begin'
$l.Save()
Mark 'save_ok'
Mark 'reopen_begin'
$r=$s.CreateShortcut($env:GE_FIXTURE_LNK)
Mark 'reopen_ok'
Mark 'readback_begin'
if ($r.TargetPath -ne $env:GE_FIXTURE_TARGET) { throw 'wrong target' }
Mark 'readback_ok'
Mark 'done'
"""
def need(ok,message):
    if not ok:raise ValueError(message)
def digest(raw):return hashlib.sha256(raw).hexdigest()
def scope():
    e=os.environ
    required={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Windows","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"push","GITHUB_REF":BRANCH,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+WORKFLOW+"@"+BRANCH}
    need(all(e.get(k)==v for k,v in required.items()),"wrong exact hosted diagnostic scope")
    event=json.loads(Path(e["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    head=e["GITHUB_SHA"]
    need(event.get("before")==BASE and event.get("after")==head and event.get("ref")==BRANCH and event.get("created") is False and event.get("deleted") is False and event.get("forced") is False,"wrong exact push")
    need(e.get("GITHUB_WORKFLOW_SHA")==head and e.get("ImageVersion")==IMAGE,"wrong workflow or fixed image")
    git=lambda *a:subprocess.check_output(["git",*a],text=True).strip()
    need(git("rev-parse","HEAD")==head and git("show","-s","--format=%P","HEAD")==BASE and not git("status","--porcelain","--untracked-files=all"),"wrong exact clean direct source")
    need(set(git("diff-tree","--no-commit-id","--name-only","-r",BASE,head).splitlines())=={SELF,TEST,WORKFLOW},"wrong exact diagnostic paths")
    need(git("rev-parse","HEAD:"+LOADER)==LOADER_GIT,"wrong retained V7 loader")
def load_loader():
    p=Path(__file__).resolve().parent.parent/LOADER
    need(p.is_file() and not p.is_symlink() and p.resolve()==p,"wrong retained loader path")
    raw=p.read_bytes()
    # Git checkout of Python may use CRLF on Windows; accept exact LF bytes or
    # precisely their CRLF working-tree form, not arbitrary normalization.
    normalized=raw.replace(b"\r\n",b"\n")
    need(digest(normalized)==LOADER_SHA and raw in (normalized,normalized.replace(b"\n",b"\r\n")),"wrong retained loader bytes")
    spec=importlib.util.spec_from_file_location("exact_v7_loader",p)
    loader=importlib.util.module_from_spec(spec);spec.loader.exec_module(loader)
    return loader
def marker(line,index,last_ms):
    if type(line) is not bytes or len(line)>MAX_LINE or not 0<=index<len(STAGES):return None
    m=re.fullmatch(rb"GE_COM_STAGE ([a-z_]+) ([0-9]{1,8})\r?\n",line)
    if not m:return None
    name=m[1].decode("ascii");ms=int(m[2])
    if name!=STAGES[index] or ms<last_ms or ms>TOTAL_SECONDS*1000:return None
    return {"stage":name,"elapsedMs":ms}
def read_pipe(pipe,out):
    try:
        while True:
            line=pipe.readline(MAX_LINE+1)
            if not line:
                out.put(("eof",None));return
            out.put(("line",line))
            if len(line)>MAX_LINE:return
    except Exception:out.put(("pipe_error",None))
def stop_owned(proc):
    # Popen owns the one exact direct process HANDLE. No PID lookup, tree
    # search, taskkill, retry, or other process authority.
    killed=False
    try:
        if proc.poll() is None:
            proc.kill();killed=True
        rc=proc.wait(timeout=5)
        return {"directReaped":True,"directExit":rc,"directKilledOnFailure":killed}
    except (OSError,subprocess.TimeoutExpired):
        return {"directReaped":False,"directExit":None,"directKilledOnFailure":killed}
def supervise(command,env,cwd):
    start=time.monotonic();last_ms=-1;stages=[];unexpected=None;reason=None;eof=False
    proc=subprocess.Popen(command,env=env,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,bufsize=0)
    reader=None;reader_started=False;owned=None;pipe_drained=False
    deadline=start+STARTUP_SECONDS
    try:
        out=queue.Queue(maxsize=len(STAGES)+2)
        reader=threading.Thread(target=read_pipe,args=(proc.stdout,out),daemon=True)
        reader.start();reader_started=True
        while True:
            remaining=min(start+TOTAL_SECONDS,deadline)-time.monotonic()
            if remaining<=0:reason="overall or stage timeout";break
            try:kind,line=out.get(timeout=remaining)
            except queue.Empty:reason="overall or stage timeout";break
            if kind=="eof":
                eof=True
                if len(stages)!=len(STAGES):reason="premature child exit"
                break
            if kind!="line":reason="output pipe error";break
            observed=marker(line,len(stages),last_ms)
            if observed is None:
                # Never return arbitrary child text or profile paths.
                unexpected={"bytes":len(line),"sha256":digest(line)}
                reason="unexpected or out-of-order stage marker";break
            stages.append(observed);last_ms=observed["elapsedMs"]
            print("COM diagnostic stage "+observed["stage"]+" "+str(last_ms)+"ms",flush=True)
            deadline=time.monotonic()+(5 if len(stages)==len(STAGES) else STAGE_SECONDS)
        if reason is None:
            remaining=start+TOTAL_SECONDS-time.monotonic()
            if remaining<=0:
                reason="overall timeout before exact child exit";owned=stop_owned(proc)
            else:
                try:
                    rc=proc.wait(timeout=min(5,remaining))
                    owned={"directReaped":True,"directExit":rc,"directKilledOnFailure":False}
                    if rc!=0:reason="nonzero exact child exit"
                    elif time.monotonic()>start+TOTAL_SECONDS:reason="overall deadline exceeded at exact exit"
                except subprocess.TimeoutExpired:
                    reason="child did not exit after final marker";owned=stop_owned(proc)
        else:owned=stop_owned(proc)
    except Exception as error:
        reason="supervision failure: "+type(error).__name__;owned=stop_owned(proc)
    finally:
        # Reader creation/start shares the owned process guard. A failed
        # startup cannot leave the direct process running. Never join an
        # unstarted thread, or wait indefinitely on inherited output handles.
        if reader_started:
            reader.join(timeout=1)
            pipe_drained=not reader.is_alive()
            if pipe_drained:proc.stdout.close()
        elif reader is None or not reader.is_alive():
            proc.stdout.close()
    if reason is None and time.monotonic()>start+TOTAL_SECONDS:reason="overall deadline exceeded during output cleanup"
    if not pipe_drained and reason is None:reason="owned output pipe did not close"
    passed=(reason is None and eof and len(stages)==len(STAGES) and owned["directReaped"] is True
            and type(owned["directExit"]) is int and owned["directExit"]==0 and owned["directKilledOnFailure"] is False and pipe_drained)
    return {"passed":passed,"stages":stages,"reason":reason,"nextExpected":STAGES[len(stages)] if len(stages)<len(STAGES) else None,"unexpectedOutput":unexpected,"owned":owned,"pipeDrained":pipe_drained}
def main():
    scope();m=load_loader();workspace,source=m.source_host()
    root=m.checked_path(os.environ["RUNNER_TEMP"],directory=True)/("ge-ordinary-nextest-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"])
    root.mkdir(exist_ok=False);probe=root/"fixture-env-probe";probe.mkdir(exist_ok=False)
    record={"source":source,"phase":"prepare exact V7 private fixture","actualComProof":False,"applicationPackage":False,"ordinaryRustCompiled":False}
    try:
        record["prepareStage"]="fixed OS and exact tools";system,git=m.system_paths();tools=m.fixed_fixture_tools(system)
        need(tools["powershellSha"]==PS_SHA,"fixed previously observed PowerShell bytes changed")
        env=m.child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},tools,m.WINDOWS_COMPILER_TEST,probe_only=True)
        record["prepareStage"]="actual private known folders";known=m.verify_private_known_folders(env,probe,system)
        record["privateKnownFoldersExact"]=bool(known)
        script=probe/"fixture.rs";script.write_text('fn main(){println!("ge-private-fixture");}\n',encoding="utf-8")
        executable=probe/"fixture.exe";rustc=m.check_fixture_tool(tools,"rustc")
        record["prepareStage"]="tiny exact fixture compiler only";built=subprocess.run([str(rustc),str(script),"-o",str(executable)],env=env,cwd=probe,capture_output=True,text=True,timeout=90,check=False)
        need(built.returncode==0,"tiny fixture compile failed")
        m.checked_path(executable,probe,regular=True)
        record["prepareStage"]="tiny fixture execution";need(subprocess.check_output([str(executable)],env=env,cwd=probe,text=True,timeout=15).strip()=="ge-private-fixture","tiny fixture execution failed")
        record["tinyRustFixtureOnly"]=True
        powershell=m.check_fixture_tool(tools,"powershell")
        record["prepareStage"]="fixed CMD PATH resolution"
        cmd=m.checked_path(system/"cmd.exe",system);where=m.checked_path(system/"where.exe",system)
        located=subprocess.check_output([str(cmd),"/d","/c",str(where),"powershell.exe"],env=env,cwd=probe,text=True,timeout=15).splitlines()
        need(len(located)==1 and m.checked_path(located[0],system)==powershell,"private CMD PATH PowerShell differs")
        shortcut=probe/"fixture.lnk"
        fixture_env=dict(env,GE_FIXTURE_LNK=str(shortcut),GE_FIXTURE_TARGET=str(executable),GE_DIAGNOSTIC_POWERSHELL=str(powershell))
        record["phase"]="exact fixed COM child";record["powershellSha256"]=PS_SHA
        result=supervise([str(powershell),"-NoLogo","-NoProfile","-NonInteractive","-Command",PS_COMMAND],fixture_env,probe)
        record["native"]=result
        m.check_fixture_tool(tools,"powershell")
        if result["passed"]:
            m.checked_path(shortcut,probe,regular=True)
            record["actualComProof"]=True
    except Exception as error:
        record["failureType"]=type(error).__name__
    finally:
        record["cleanup"]=m.cleanup_ordinary_profile(probe)
    need(m.source_host()[1]==source,"diagnostic source changed")
    m.write(root/"com-shortcut-diagnostic-result.json",record)
    need(record.get("actualComProof") is True and m.ordinary_cleanup_passed(record["cleanup"]),"diagnostic did not prove complete exact COM and cleanup")
if __name__=="__main__":main()
