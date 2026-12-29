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
COMPILE_PARENT="2c76e6b93e88879a1fd74660e8c289919e4897de"
COMPILE_TREE="c2021a5c8e20af816981b315d72f326028e5c62f"
EFFECTIVE_PARENT="0d2360ff96283d8ecd0f3c48ade1285ae4ffcc2e"
EFFECTIVE_TREE="5dfbdb0ccc49da3337a5ba629e8b50405645bfbe"
REF="refs/heads/test/e2e-windows-wfp-synthetic-diagnostic"
SELF="scripts/e2e-windows-wfp-diagnostic-scope.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
PINS={'.github/workflows/e2e-regression.yml': '8e693c5f8f6a594a082b7a2c21f80260f434a42b182c44642f0764835b8bccaf', 'scripts/e2e-windows-wfp-diagnostic.py': 'a54d33ca66253a992dcb305e2ed5dd7d6f4755c1434c07b4397496cf843f4e59', 'scripts/e2e-windows-wfp-diagnostic.test.py': '0467dc4fda5e2803f8882b127971fc58923ee2c3706e96317084856132e104e5', 'test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp': '6da5d568624ee6bc22bcc15bb46b140c9e745ce05c4756816c5bc96d292f3775'}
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
    need(text("show","-s","--format=%P","HEAD")==EFFECTIVE_PARENT and text("rev-parse",EFFECTIVE_PARENT+"^{tree}")==EFFECTIVE_TREE and text("show","-s","--format=%P",EFFECTIVE_PARENT)==COMPILE_PARENT and text("rev-parse",COMPILE_PARENT+"^{tree}")==COMPILE_TREE and text("show","-s","--format=%P",COMPILE_PARENT)==READBACK_PARENT and text("rev-parse",READBACK_PARENT+"^{tree}")==READBACK_TREE and text("show","-s","--format=%P",READBACK_PARENT)==RECOVERY_PARENT and text("rev-parse",RECOVERY_PARENT+"^{tree}")==RECOVERY_TREE and text("show","-s","--format=%P",RECOVERY_PARENT)==PARENT and text("rev-parse",PARENT+"^{tree}")==PARENT_TREE and text("show","-s","--format=%P",PARENT)==BASE and text("rev-parse",BASE+"^{tree}")==TREE and not text("status","--porcelain","--untracked-files=all"),"wrong exact parent or dirty source")
    files=text("diff","--name-only","--no-renames",BASE,"HEAD").splitlines();need(len(files)==len(set(files)) and set(files)==set(PINS)|{SELF},"wrong exact synthetic source cohort")
    need(set(text("diff","--name-only","--no-renames",PARENT,RECOVERY_PARENT).splitlines())=={WORKFLOW,SELF,"scripts/e2e-windows-wfp-diagnostic.test.py"} and set(text("diff","--name-only","--no-renames",RECOVERY_PARENT,READBACK_PARENT).splitlines())=={WORKFLOW,SELF,"scripts/e2e-windows-wfp-diagnostic.test.py","scripts/e2e-windows-wfp-diagnostic.py"} and set(text("diff","--name-only","--no-renames",READBACK_PARENT,COMPILE_PARENT).splitlines())==set(PINS)|{SELF} and set(text("diff","--name-only","--no-renames",COMPILE_PARENT,EFFECTIVE_PARENT).splitlines())=={WORKFLOW,SELF,"scripts/e2e-windows-wfp-diagnostic.test.py","test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp"} and set(text("diff","--name-only","--no-renames",EFFECTIVE_PARENT,"HEAD").splitlines())==set(PINS)|{SELF},"unexpected recovery correction scope")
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
