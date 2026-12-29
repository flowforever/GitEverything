"""Exactly synthetic WFP diagnostics source; never app/package/business scope."""
import hashlib,json,os,pathlib,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
BASE="5cb85acaaee1ef2204e9c26391fd0bbc492223a4"
TREE="14938a79680577505db71d089ec4a9892b650db1"
PARENT="26f5ee409b44336712956c2dc2f67fb354fcf109"
PARENT_TREE="117b5d26d20364f6fea3131ad2fe01d54c203a74"
RECOVERY_PARENT="2505828f85baa5c900eddf86c658ec47f88754be"
RECOVERY_TREE="4a832e41dc2834c7eeae536c8d63ba455180001f"
READBACK_PARENT="2829bb64b6f0666b46bd195bb2b69d1868371378"
READBACK_TREE="6ef826cbb027f6d685a51f76c38134ca71861ac1"
REF="refs/heads/test/e2e-windows-wfp-synthetic-diagnostic"
SELF="scripts/e2e-windows-wfp-diagnostic-scope.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
PINS={'.github/workflows/e2e-regression.yml': 'c7a7178dc0abacd94a27139576701fad5734f16e5439a3df64659d1e9f6adf56', 'scripts/e2e-windows-wfp-diagnostic.py': '79c0dfb9ea8128395d54fd80c72c2045d6fccf1dd579b25f0494788495782aa6', 'scripts/e2e-windows-wfp-diagnostic.test.py': '0779ee5bbd2c5f4b8eecde89b6eb470889a8cc1ec8c768ff2b686f1f7151cd18', 'test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp': 'c5cef8e27c1ba04b74bc92583393031585a0c14ba7c0e3b755dcac3f2cc26934'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def git(*args):
    return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=20)
def text(*args):return git(*args).decode().strip()
def exact_event(ev,e):
    need(ev.get("repository",{}).get("id")==1460836179 and ev.get("repository",{}).get("full_name")=="flowforever/GitEverything","wrong exact synthetic WFP event repository")
    need(e.get("GITHUB_REF")==REF and e.get("GITHUB_REF_NAME")==REF.removeprefix("refs/heads/") and e.get("GITHUB_REF_TYPE")=="branch" and ev.get("ref") in (REF,REF.removeprefix("refs/heads/")),"wrong exact synthetic WFP event branch identity")
    need(ev.get("inputs")=={"profile":"daily"},"wrong exact synthetic WFP profile")
def scope():
    e=os.environ;ev=json.loads(P(e["GITHUB_EVENT_PATH"]).read_bytes());head=text("rev-parse","HEAD")
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REF")==REF and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@"+REF and e.get("GITHUB_SHA")==head==e.get("GITHUB_WORKFLOW_SHA") and e.get("RUNNER_OS") in ("Linux","Windows"),"wrong exact synthetic WFP event")
    exact_event(ev,e)
    need(text("show","-s","--format=%P","HEAD")==READBACK_PARENT and text("rev-parse",READBACK_PARENT+"^{tree}")==READBACK_TREE and text("show","-s","--format=%P",READBACK_PARENT)==RECOVERY_PARENT and text("rev-parse",RECOVERY_PARENT+"^{tree}")==RECOVERY_TREE and text("show","-s","--format=%P",RECOVERY_PARENT)==PARENT and text("rev-parse",PARENT+"^{tree}")==PARENT_TREE and text("show","-s","--format=%P",PARENT)==BASE and text("rev-parse",BASE+"^{tree}")==TREE and not text("status","--porcelain","--untracked-files=all"),"wrong exact parent or dirty source")
    files=text("diff","--name-only","--no-renames",BASE,"HEAD").splitlines();need(len(files)==len(set(files)) and set(files)==set(PINS)|{SELF},"wrong exact synthetic source cohort")
    need(set(text("diff","--name-only","--no-renames",PARENT,RECOVERY_PARENT).splitlines())=={WORKFLOW,SELF,"scripts/e2e-windows-wfp-diagnostic.test.py"} and set(text("diff","--name-only","--no-renames",RECOVERY_PARENT,READBACK_PARENT).splitlines())=={WORKFLOW,SELF,"scripts/e2e-windows-wfp-diagnostic.test.py","scripts/e2e-windows-wfp-diagnostic.py"} and set(text("diff","--name-only","--no-renames",READBACK_PARENT,"HEAD").splitlines())==set(PINS)|{SELF},"unexpected recovery correction scope")
    text("diff","--check",BASE,"HEAD")
    for name in files:
        p=ROOT/name;info=p.lstat()
        need(p.resolve(strict=True)==p and not p.is_symlink() and stat.S_ISREG(info.st_mode) and info.st_nlink==1 and not getattr(info,"st_file_attributes",0)&0x400 and 0<info.st_size<=1024*1024,"wrong exact reviewed file")
        raw=p.read_bytes();after=p.lstat()
        canonical=git("show","HEAD:"+name)
        def key(x):return (x.st_dev,x.st_ino,x.st_size,x.st_mode,x.st_nlink,x.st_mtime_ns,x.st_ctime_ns)
        need(key(info)==key(after) and (raw==canonical or e["RUNNER_OS"]=="Windows" and b"\r" not in canonical and raw==canonical.replace(b"\n",b"\r\n")),"reviewed workspace file changed")
        if name!=SELF:need(hashlib.sha256(canonical).hexdigest()==PINS[name],"reviewed fixed source changed")
    need(text("rev-parse","HEAD:src")==text("rev-parse",BASE+":src") and text("rev-parse","HEAD:src-tauri")==text("rev-parse",BASE+":src-tauri"),"product changed")
    return {"scope":"closed synthetic WFP diagnostic only","sourceSha":head,"sourceTree":text("rev-parse","HEAD^{tree}"),"appBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(scope(),sort_keys=True))
