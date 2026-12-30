"""Only owned fixture launcher; prove the actual exec, not copied file alone."""
import hashlib
import json
import os
import pathlib
import re
import stat
import sys
import time

def require(ok,message):
    if not ok:raise ValueError(message)
def start(pid):
    raw=(pathlib.Path("/proc")/str(pid)/"stat").read_text()
    require(raw.startswith(str(pid)+" ("),"wrong PID stat")
    fields=raw[raw.rfind(")")+2:].split()
    return fields[19],fields[0]
def hash_file(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def write(p,value):
    with p.open("x") as f:json.dump(value,f,sort_keys=True);f.write("\n")
def exact_root():
    root=pathlib.Path(os.environ["GE_NATIVE_DIR"])
    require(root.resolve()==root and root.parent==pathlib.Path(os.environ["RUNNER_TEMP"]).resolve() and re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+",root.name),"wrong fixture root")
    require(root.stat().st_uid==os.getuid() and not root.stat().st_mode&0o077,"fixture not private")
    return root
def actual(pid,expected_start,root,binary,sha,out):
    proc=pathlib.Path("/proc")/str(pid)
    for _ in range(200):
        current,state=start(pid)
        require(current==expected_start and state!="Z","launch process identity disappeared")
        if os.readlink(proc/"exe")==str(binary):
            # Read environment only from our exact owned executable.
            require(proc.stat().st_uid==os.getuid(),"wrong process owner")
            env=dict(x.split(b"=",1) for x in (proc/"environ").read_bytes().split(b"\x00") if b"=" in x)
            for key,sub in ((b"HOME","home"),(b"XDG_CONFIG_HOME","config"),(b"XDG_DATA_HOME","data"),(b"XDG_CACHE_HOME","cache"),(b"XDG_RUNTIME_DIR","runtime")):
                require(env[key]==os.fsencode(root/sub),"wrong actual process profile")
            require(hash_file(proc/"exe")==sha and start(pid)[0]==expected_start,"wrong actual executable digest/start")
            write(out/f"shadow-exec-{pid}-{expected_start}.json",{"pid":pid,"start":expected_start,"binary":str(binary),"sha256":sha,"fixtureRoot":str(root),"actualProcExe":True,"exactProfile":True,"uid":os.getuid()})
            return
        time.sleep(.05)
    raise ValueError("failed to observe actual native ELF exec")
def launch():
    root=exact_root()
    require(os.environ.get("GE_NATIVE_NETWORK_ISOLATED")=="1" and os.environ.get("GITHUB_ACTIONS")=="true","not isolated hosted fixture")
    binary=pathlib.Path(os.environ["GE_NATIVE_BIN"])
    require(binary==root/"gitdesktop" and binary.resolve()==binary and binary.is_file(),"wrong owned binary")
    sha=(root/"shadow-binary.sha256").read_text().strip()
    require(re.fullmatch(r"[a-f0-9]{64}",sha) and hash_file(binary)==sha,"binary changed before launch")
    out=pathlib.Path(os.environ["GE_E2E_OUTPUT_DIR"])
    require(out.resolve()==out and out.parent==root.parent and out!=root and re.fullmatch(r"ge-native-[A-Za-z0-9._-]+",out.name),"wrong private evidence path")
    pid=os.getpid();st=start(pid)[0]
    write(out/f"shadow-launch-{pid}-{st}.json",{"pid":pid,"start":st,"binary":str(binary),"sha256":sha,"fixtureRoot":str(root)})
    if os.fork()==0:
        try:actual(pid,st,root,binary,sha,out)
        except Exception as exc:
            write(out/f"shadow-exec-error-{pid}-{st}.json",{"failure":str(exc)})
            os._exit(1)
        os._exit(0)
    # Same launched PID now owns the exact executable; no proxy browser/mock.
    os.execve(binary,[str(binary),*sys.argv[1:]],os.environ)

def live_executables(binary):
    matches=[]
    for entry in pathlib.Path("/proc").iterdir():
        if not entry.name.isdecimal():continue
        try:
            target=os.readlink(entry/"exe")
            if target in (str(binary),str(binary)+" (deleted)"):
                matches.append(int(entry.name))
        except (FileNotFoundError,ProcessLookupError,PermissionError):continue
    return matches
def validate_observations(out,root,sha,scenario):
    launches=sorted(out.glob("shadow-launch-*.json"))
    execs=sorted(out.glob("shadow-exec-*.json"))
    require(not list(out.glob("shadow-exec-error-*.json")),"actual process observation failed")
    expected_count=2 if scenario in ("profile-restart","repo-layout-restart") else 1
    require(len(launches)==expected_count and len(execs)==expected_count,"missing/extra actual native launch evidence")
    roots=[]
    for p in launches:
        row=json.loads(p.read_text())
        require(set(row)=={"pid","start","binary","sha256","fixtureRoot"},"wrong launch schema")
        require(type(row["pid"]) is int and row["pid"]>1 and re.fullmatch(r"\d+",row["start"]),"invalid launch process identity")
        require(p.name==f"shadow-launch-{row['pid']}-{row['start']}.json","wrong launch file identity")
        require(row["fixtureRoot"]==str(root) and row["binary"]==str(root/"gitdesktop") and row["sha256"]==sha,"wrong launch identity")
        q=out/f"shadow-exec-{row['pid']}-{row['start']}.json"
        observed=json.loads(q.read_text())
        require(set(observed)==set(row)|{"actualProcExe","exactProfile","uid"},"wrong exec schema")
        require(all(observed[k]==v for k,v in row.items()) and observed["actualProcExe"] is True and observed["exactProfile"] is True and type(observed["uid"]) is int and observed["uid"]>0,"actual process identity mismatch")
        roots.append({"pid":row["pid"],"start":row["start"]})
    require(len({(r["pid"],r["start"]) for r in roots})==len(roots),"duplicate launch identity")
    return roots
def conclude():
    root=exact_root();out=pathlib.Path(os.environ["GE_E2E_OUTPUT_DIR"]);binary=root/"gitdesktop"
    sha=(root/"shadow-binary.sha256").read_text().strip()
    require(hash_file(binary)==sha,"binary changed after scenario")
    roots=validate_observations(out,root,sha,os.environ["GE_NATIVE_SCENARIO"])
    # No process may remain executing the owned binary. Never signal other PIDs.
    for _ in range(200):
        if not live_executables(binary):break
        time.sleep(.05)
    require(not live_executables(binary),"owned native process still running")
    for r in roots:
        try:st,state=start(r["pid"])
        except (FileNotFoundError,ProcessLookupError):continue
        require(st!=r["start"] or state in ("Z","X"),"recorded app process still live")
    write(out/"shadow-process-summary.json",{"fixtureRoot":str(root),"sha256":sha,"launches":roots,"allExited":True,"binaryUnchanged":True})
def main():
    if len(sys.argv)>1 and sys.argv[1]=="--conclude":conclude()
    elif len(sys.argv)>1 and sys.argv[1]=="--live":
        require(not live_executables(exact_root()/"gitdesktop"),"refuse cleanup while owned native binary is live")
    else:launch()
if __name__=="__main__":main()
