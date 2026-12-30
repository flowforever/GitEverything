#!/usr/bin/env python3
"""Private exact source-only validation. No credentials, package build, release or provider."""
import hashlib, json, os, pathlib, re, shutil, stat, subprocess, sys, tempfile

ROOT=pathlib.Path.cwd()
REPO="flowforever/GitEverything"; REPO_ID="1460836179"; OWNER_ID="1191872"
BRANCH="test/refactor-agent-worker-source-validation-20261230"
BASE="8e3137cca61d83d4ca5650894bded3ffc3b6ee0d"
BASE_TREE="d606fd732fa670cec91b96e828cc583202bb709c"
SOURCE_TREE="8df6c75dad8c258687936e69259062a8527e04fe"
GUARD="scripts/pr382-agent-worker-source-validation.py"
WINDOWS="scripts/pr382-agent-worker-windows-libtest-seal-run.py"
MANIFEST="test/e2e/pr382-agent-worker-source-validation.json"
WORKFLOW=".github/workflows/pr382-agent-worker-source-validation.yml"
CONTROLS={GUARD,WINDOWS,MANIFEST,WORKFLOW}
MANIFEST_SHA="4ede40996e95ae85a8f140a50b5b6207c54d8edcfaf52115312f8da176d12303"
NORMAL_WORKFLOW_SHA="098a7962e42b7091ed17b4dc1a87d9e408f762e7a1376f778901a3456a3dc265"
OID=re.compile(r"[0-9a-f]{40}\Z")
SHA=re.compile(r"[0-9a-f]{64}\Z")
MAX_EXE=256*1024*1024
DENIED_ENV=("GH_TOKEN","GITHUB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","GITLAB_TOKEN","GLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD","GE_INTERNAL_CONFINEMENT_FIXTURE_MODE","GE_INTERNAL_CONFINEMENT_FIXTURE_ROOT","GE_INTERNAL_CONFINEMENT_FIXTURE_ID","GE_NATIVE_HARNESS_SYNTHETIC_CHILD","GITDESKTOP_FORK_STABLE","NODE_OPTIONS","NODE_AUTH_TOKEN","NPM_TOKEN")

def need(ok,why):
    if not ok:raise ValueError(why)
def digest(raw):return hashlib.sha256(raw).hexdigest()
def file_sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def git(*args):
    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_") and k not in DENIED_ENV}
    # No external Git transport, config-based fsmonitor or implicit fetch.
    env.update({"GIT_NO_LAZY_FETCH":"1","GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0"})
    return subprocess.check_output(["git","-c","core.fsmonitor=false",*args],env=env,timeout=90)
def oid(x):return isinstance(x,str) and OID.fullmatch(x) is not None
def git_commit(ref):
    need(oid(ref),"nonexact Git commit ID")
    raw=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    trees=[x[5:].decode("ascii") for x in raw if x.startswith(b"tree ")]
    parents=[x[7:].decode("ascii") for x in raw if x.startswith(b"parent ")]
    need(git("cat-file","-t",ref).strip()==b"commit" and len(trees)==1 and all(oid(x) for x in trees+parents),"invalid commit headers")
    return trees[0],parents
def leaf(ref):
    out={}
    for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,p=row.split(b"\t",1); mode,kind,sha=meta.decode("ascii").split();path=p.decode("utf8")
        need(mode in ("100644","100755","120000","160000") and kind in ("blob","commit") and oid(sha) and path not in out,"invalid/duplicate tree row")
        out[path]=(mode,sha)
    return out
def exact_delta(old,new,rows):
    changed={p for p in old.keys()|new.keys() if old.get(p)!=new.get(p)}
    need(changed=={r["path"] for r in rows} and len(rows)==len(changed),"wrong exact source delta")
    for r in rows:
        p=r["path"]; before=None if r["old"] is None else ("100644",r["old"])
        need(old.get(p)==before and new.get(p)==("100644",r["new"]),"wrong exact source mode/blob "+p)
    return changed
def clean():need(not git("status","--porcelain","--untracked-files=all").strip(),"unexpected checkout changes")
def raw_path(p):
    f=ROOT/p;need(f.is_file() and not f.is_symlink() and f.resolve(strict=True)==f,"unexpected file "+p)
    return f.read_bytes()
def event_scope(e,event):
    expected={"GITHUB_ACTIONS":"true","GITHUB_EVENT_NAME":"push","GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":REPO_ID,"GITHUB_REPOSITORY_OWNER_ID":OWNER_ID,"GITHUB_REF":"refs/heads/"+BRANCH,"GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/heads/"+BRANCH,"GITHUB_RUN_ATTEMPT":"1","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_JOB":"scope"}
    need(all(e.get(k)==v for k,v in expected.items()),"wrong exact hosted branch/job")
    s=e.get("GITHUB_SHA");need(oid(s) and s!="0"*40 and e.get("GITHUB_WORKFLOW_SHA")==s and re.fullmatch(r"[1-9][0-9]*",e.get("GITHUB_RUN_ID","")),"wrong actual workflow SHA/run")
    r=event["repository"]
    need(event.get("ref")==expected["GITHUB_REF"] and event.get("created") is True and event.get("deleted") is False and event.get("forced") is False and event.get("before")=="0"*40 and event.get("after")==s and event.get("head_commit",{}).get("id")==s and str(r["id"])==REPO_ID and r["full_name"]==REPO and str(r["owner"]["id"])==OWNER_ID,"wrong exact one-shot created event")
    need(not any(k in e for k in DENIED_ENV),"ambient authority or fixture mode present")
    return s
def normalized_workflow(raw,own):
    need(raw.count(own)==1,"wrong reciprocal single guard pin")
    return digest(raw.replace(own,b"__GUARD_SHA__"))
def manifest(raw):
    need(digest(raw)==MANIFEST_SHA,"wrong reviewed manifest bytes")
    m=json.loads(raw);need(m["base"]==BASE and m["baseTree"]==BASE_TREE and m["sourceTree"]==SOURCE_TREE,"wrong exact manifest base/source")
    return m
def scope():
    e=os.environ; s=event_scope(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes()))
    need(git("rev-parse","HEAD").decode().strip()==s,"unexpected validator checkout")
    clean()
    vt,parents=git_commit(s);need(len(parents)==1,"validator not sole source child")
    src=parents[0];need(git_commit(src)==(SOURCE_TREE,[BASE]) and git_commit(BASE)[0]==BASE_TREE,"wrong exact source ancestry")
    m=manifest(raw_path(MANIFEST));need(git("show",s+":"+MANIFEST)==raw_path(MANIFEST),"manifest checkout drift")
    old,new,actual=leaf(BASE),leaf(src),leaf(s)
    need(len(old)==m["baseLeaves"]==4278 and len(new)==m["sourceLeaves"] and len(actual)==len(new)+len(CONTROLS),"wrong full source/validator leaf count")
    changed=exact_delta(old,new,m["sourceDelta"])
    need({p for p in new.keys()|actual.keys() if new.get(p)!=actual.get(p)}==CONTROLS and all(p not in new and actual[p][0]=="100644" for p in CONTROLS),"wrong validator control scope")
    need({p:v for p,v in new.items() if p.startswith(".github/workflows/")}=={p:tuple(v) for p,v in m["oldWorkflows"].items()},"wrong existing complete workflow graph")
    for row in m["sourceDelta"]:
        p=row["path"];raw=raw_path(p);need(raw==git("show",src+":"+p) and len(raw)==row["bytes"] and digest(raw)==row["sha256"],"wrong reviewed source bytes "+p)
    for p in CONTROLS:need(raw_path(p)==git("show",s+":"+p),"wrong validator checkout bytes "+p)
    need(digest(raw_path(WINDOWS))==m["windowsHelperSha256"],"wrong exact Windows helper")
    need(normalized_workflow(raw_path(WORKFLOW),digest(raw_path(GUARD)).encode())==NORMAL_WORKFLOW_SHA,"wrong reciprocal workflow")
    clean()
    proof={"source":src,"sourceTree":SOURCE_TREE,"validator":s,"validatorTree":vt,"base":BASE,"baseTree":BASE_TREE,"sourceDelta":sorted(changed),"controlDelta":sorted(CONTROLS),"oldWorkflowCount":22,"currentE2EReuse":False,"productionAuthority":False,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False}
    with pathlib.Path(e["GITHUB_OUTPUT"]).open("a") as f:f.write("source="+src+"\ntree="+SOURCE_TREE+"\n")
    print(json.dumps(proof,sort_keys=True))

def verify_job(platform):
    e=os.environ;need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_REPOSITORY_ID")==REPO_ID and e.get("GITHUB_REPOSITORY_OWNER_ID")==OWNER_ID and e.get("GITHUB_REF")=="refs/heads/"+BRANCH and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact native job")
    need(not any(k in e for k in DENIED_ENV),"ambient authority or fixture mode present")
    src=e["EXPECTED_SHA"];need(oid(src) and e["EXPECTED_TREE"]==SOURCE_TREE and git_commit(src)==(SOURCE_TREE,[BASE]) and git("rev-parse","HEAD").decode().strip()==src,"wrong exact native source")
    need({"linux":"Linux","macos":"macOS","windows":"Windows"}[platform]==e.get("RUNNER_OS") and e.get("RUNNER_ARCH")=="X64","wrong exact runner OS/arch")
    need(not git("diff","--name-only","HEAD","--").strip(),"native tracked source drift")
    return src
def write(p,o):
    with p.open("x",encoding="utf8",newline="\n") as f:json.dump(o,f,indent=2,sort_keys=True);f.write("\n")
def unix_environment(root):
    env={k:v for k,v in os.environ.items() if k in ("LANG","LC_ALL","TZ")}
    env["PATH"]="/usr/bin:/bin:/usr/sbin:/sbin"
    need(pathlib.Path("/usr/bin/git").is_file(),"fixed hosted Git absent")
    for d in ("home","config","data","cache","runtime","tmp"):(root/d).mkdir(mode=0o700)
    (root/"gitconfig").write_bytes(b"")
    env.update({"HOME":str(root/"home"),"XDG_CONFIG_HOME":str(root/"config"),"XDG_DATA_HOME":str(root/"data"),"XDG_CACHE_HOME":str(root/"cache"),"XDG_RUNTIME_DIR":str(root/"runtime"),"TMPDIR":str(root/"tmp"),"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":str(root/"gitconfig"),"GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0","GITDESKTOP_REFACTOR_PREVIEW":"1","RUST_BACKTRACE":"0","NO_COLOR":"1"})
    return env
def run_native(exe,args,out,err,env,timeout):
    with out.open("xb") as a,err.open("xb") as b:
        p=subprocess.run([str(exe),*args],cwd=exe.parent,env=env,stdout=a,stderr=b,timeout=timeout,check=False)
    need(out.stat().st_size<=120000000 and err.stat().st_size<=120000000,"excessive test logs")
    return p.returncode
def unix_run(platform,cargo_path,proof,mpath):
    need(platform in ("linux","macos") and os.environ.get("GITHUB_JOB")=="native","wrong Unix fixture job")
    src=verify_job(platform);m=manifest(mpath.read_bytes())
    rows=[json.loads(l) for l in cargo_path.read_text(encoding="utf8").splitlines() if l.strip()]
    need([r["success"] for r in rows if r.get("reason")=="build-finished"]==[True],"failed compiler")
    units=[r for r in rows if r.get("reason")=="compiler-artifact" and r.get("target",{}).get("name")=="gitdesktop_lib" and r.get("profile",{}).get("test") is True and r.get("executable")]
    need(len(units)==1 and units[0].get("fresh") is False,"unique fresh native unit required")
    original=pathlib.Path(units[0]["executable"]);f=original.resolve(strict=True)
    need(original==f and f.parent==(ROOT/"src-tauri/target/debug/deps").resolve(strict=True) and re.fullmatch(r"gitdesktop_lib-[a-f0-9]+",f.name) and stat.S_ISREG(f.stat().st_mode) and 0<f.stat().st_size<=MAX_EXE,"foreign unit image")
    proof.mkdir(mode=0o700,exist_ok=False);image=proof/"image";image.mkdir(mode=0o700)
    exe=image/"exact-libtest";h=file_sha(f)
    with f.open("rb") as a,exe.open("xb") as b:shutil.copyfileobj(a,b)
    exe.chmod(0o500);need(file_sha(exe)==file_sha(f)==h and exe.stat().st_size==f.stat().st_size,"sealed copy mismatch")
    write(proof/"image.json",{"source":src,"sourceTree":SOURCE_TREE,"run":os.environ["GITHUB_RUN_ID"],"attempt":1,"platform":platform,"compiledName":f.name,"sha256":h,"size":exe.stat().st_size,"cargoJsonSha256":file_sha(cargo_path),"freshCompile":True,"applicationPackage":False})
    def unchanged():need(set(image.iterdir())=={exe} and not exe.is_symlink() and file_sha(exe)==h and file_sha(f)==h,"sealed image changed")
    private=proof/"private";private.mkdir(mode=0o700);env=unix_environment(private)
    a,b=proof/"list.txt",proof/"list.stderr";unchanged()
    status=run_native(exe,["--list","--format","terse"],a,b,env,60);unchanged()
    need(status==0,"actual native list failed")
    names=[]
    for l in a.read_text(encoding="utf8").splitlines():
        if not l.strip():continue
        r=re.fullmatch(r"([A-Za-z0-9_]+(?:::[A-Za-z0-9_]+)*): test",l)
        if r:names.append(r[1]);continue
        need(re.fullmatch(r"\d+ tests?, \d+ benchmarks?",l) or l.endswith(": benchmark"),"unknown compiled roster syntax")
    selected=m["nativeTestsByPlatform"][platform]
    need(len(names)==len(set(names)) and len(selected)==len(set(selected))==m["nativeCounts"][platform]==32 and set(selected)<=set(names),"exact native names absent")
    write(proof/"roster.json",{"compiled":len(names),"selected":selected})
    a,b=proof/"tests.txt",proof/"tests.stderr";unchanged()
    status=run_native(exe,["--exact","--test-threads=1",*selected],a,b,env,1000);unchanged()
    text=a.read_text(encoding="utf8")
    result=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)(?:,.*)?$",text)
    summary=re.findall(r"(?m)^test result: ok\. (\d+) passed; 0 failed; 0 ignored; 0 measured; (\d+) filtered out(?:;.*)?$",text)
    need(status==0 and len(result)==len(selected) and {n for n,v in result}==set(selected) and all(v=="ok" for n,v in result) and len(summary)==1 and int(summary[0][0])==len(selected) and int(summary[0][0])+int(summary[0][1])==len(names),"actual exact native tests/summary failed")
    write(proof/"result.json",{"source":src,"sourceTree":SOURCE_TREE,"platform":platform,"passed":len(selected),"failed":0,"ignored":0,"selected":selected,"imageSha256":h,"stdoutSha256":file_sha(a),"stderrSha256":file_sha(b),"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False})
    verify_job(platform)

def node_run(platform,mpath,proof):
    need(os.environ.get("GITHUB_JOB")=="node","wrong Node fixture job")
    src=verify_job(platform);m=manifest(mpath.read_bytes())
    proof.mkdir(mode=0o700,exist_ok=False)
    private=proof/"private";private.mkdir(mode=0o700)
    n=shutil.which("node");need(n is not None,"pinned Node executable missing");exe=pathlib.Path(n).resolve(strict=True)
    wanted=(ROOT/".node-version").read_text(encoding="utf8").strip()
    version=subprocess.check_output([str(exe),"--version"],text=True,timeout=15).strip()
    need(wanted=="24" and version=="v24.24.0","wrong exact Node major/version")
    env={k:v for k,v in os.environ.items() if k in ("SystemRoot","SYSTEMROOT","WINDIR","ComSpec","COMSPEC","PATHEXT","OS","LANG","LC_ALL","TZ")}
    env["PATH"]=str(exe.parent)
    for d in ("home","tmp","config","data","cache"):(private/d).mkdir(mode=0o700)
    # Hosted Unix test temp roots under the canonical sticky system temp,
    # not potentially shared-writable workspace ancestors. Test code owns
    # only new mkdtemp fixture roots and must clean them; no recursive cleanup.
    stage_tmp=private/"tmp" if platform=="windows" else pathlib.Path(tempfile.mkdtemp(prefix="ge-worker-custody-",dir=str(pathlib.Path("/tmp").resolve(strict=True))))
    env.update({"HOME":str(private/"home"),"USERPROFILE":str(private/"home"),"TMPDIR":str(stage_tmp),"TMP":str(stage_tmp),"TEMP":str(stage_tmp),"XDG_CONFIG_HOME":str(private/"config"),"XDG_DATA_HOME":str(private/"data"),"XDG_CACHE_HOME":str(private/"cache"),"APPDATA":str(private/"data"),"LOCALAPPDATA":str(private/"cache"),"NO_COLOR":"1"})
    results=[]
    for i,row in enumerate(m["nodeTests"]):
        path=row["path"];need(path.startswith("scripts/") and path.endswith(".test.mjs") and path in {p["path"] for p in m["sourceDelta"]},"foreign Node test path")
        raw=raw_path(path);needed=next(p for p in m["sourceDelta"] if p["path"]==path)
        need(len(raw)==needed["bytes"] and digest(raw)==needed["sha256"],"Node fixture source drift")
        a,b=proof/f"node-{i}.tap",proof/f"node-{i}.stderr"
        with a.open("xb") as out,b.open("xb") as err:
            status=subprocess.run([str(exe),"--test","--test-reporter=tap",str(ROOT/path)],cwd=ROOT,env=env,stdout=out,stderr=err,timeout=120,check=False).returncode
        need(a.stat().st_size<=16*1024*1024 and b.stat().st_size<=16*1024*1024,"excessive Node output")
        tap=a.read_text(encoding="utf8")
        matches=re.findall(r"(?m)^(ok|not ok) (\d+) - ([^\r\n]+)$",tap)
        observed={}
        for state,_,s in matches:
            parts=s.split(" # SKIP",1);name=parts[0]
            need(state=="ok" and name not in observed,"Node test failed or repeated")
            observed[name]=len(parts)==2
        names=row["names"];skip=set(row["skipByPlatform"].get(platform,[]))
        summary={k:int(v) for k,v in re.findall(r"(?m)^# (tests|pass|fail|skipped|cancelled|todo) (\d+)$",tap)}
        need(status==0 and len(names)==len(set(names))==len(observed) and set(names)==set(observed) and {n for n,v in observed.items() if v}==skip and summary=={"tests":len(names),"pass":len(names)-len(skip),"fail":0,"skipped":len(skip),"cancelled":0,"todo":0},"wrong exact Node roster, result or expected skip")
        results.append({"path":path,"tests":len(names),"passed":len(names)-len(skip),"skipped":sorted(skip),"tapSha256":file_sha(a),"stderrSha256":file_sha(b)})
    if platform!="windows":stage_tmp.rmdir()
    write(proof/"node-result.json",{"source":src,"sourceTree":SOURCE_TREE,"platform":platform,"node":version,"results":results,"applicationPackage":False,"productionAuthority":False})
    verify_job(platform)

def self_test():
    repo={"id":int(REPO_ID),"full_name":REPO,"owner":{"id":int(OWNER_ID)}}
    sha="8"*40
    e={"GITHUB_ACTIONS":"true","GITHUB_EVENT_NAME":"push","GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":REPO_ID,"GITHUB_REPOSITORY_OWNER_ID":OWNER_ID,"GITHUB_REF":"refs/heads/"+BRANCH,"GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/heads/"+BRANCH,"GITHUB_RUN_ATTEMPT":"1","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_JOB":"scope","GITHUB_SHA":sha,"GITHUB_WORKFLOW_SHA":sha,"GITHUB_RUN_ID":"123"}
    event={"repository":repo,"ref":e["GITHUB_REF"],"created":True,"forced":False,"deleted":False,"before":"0"*40,"after":sha,"head_commit":{"id":sha}}
    def denied(f):
        try:f()
        except (ValueError,KeyError,TypeError):return
        raise AssertionError("unexpected proof acceptance")
    need(event_scope(e,event)==sha,"positive exact event")
    for key,val in (("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REPOSITORY_ID","1"),("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_WORKFLOW_SHA","9"*40),("OPENAI_API_KEY","")):
        denied(lambda: event_scope({**e,key:val},event))
    for key,val in (("created",False),("before","1"*40),("forced",True),("deleted",True),("after","2"*40)):
        denied(lambda:event_scope(e,{**event,key:val}))
    a,b="a"*40,"b"*40;rows=[{"path":"changed","old":a,"new":b},{"path":"new","old":None,"new":a}]
    old={"changed":("100644",a),"unchanged":("100644",b)}
    new={"changed":("100644",b),"unchanged":("100644",b),"new":("100644",a)}
    need(exact_delta(old,new,rows)=={"changed","new"},"positive exact delta")
    for bad in ({**new,"unchecked":("100644",a)},{**new,"changed":("100755",b)},{**new,"unchanged":("100644",a)}):
        denied(lambda:exact_delta(old,bad,rows))
    own=b"1"*64
    need(normalized_workflow(b"prefix"+own+b"suffix",own)==digest(b"prefix__GUARD_SHA__suffix"),"positive reciprocal scope")
    for raw in (b"absent",own+own):denied(lambda:normalized_workflow(raw,own))
    print("Exact scope self-test PASS (created event, owner/repo/attempt/credential negatives; direct mode/blob/out-of-scope negatives; reciprocal workflow negatives)")

if __name__=="__main__":
    args=sys.argv[1:]
    if args==["scope"]:scope()
    elif args==["self-test"]:self_test()
    elif len(args)==5 and args[0]=="unix-run":unix_run(args[1],*(pathlib.Path(p).resolve(strict=False) for p in args[2:]))
    elif len(args)==4 and args[0]=="node-run":node_run(args[1],pathlib.Path(args[2]).resolve(),pathlib.Path(args[3]).resolve())
    elif len(args)==2 and args[0]=="verify-job":print(verify_job(args[1]))
    else:raise SystemExit("expected scope, exact Unix source-only run or job verification")
