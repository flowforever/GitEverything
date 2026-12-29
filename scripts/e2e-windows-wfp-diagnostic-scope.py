"""Exactly synthetic WFP diagnostics source; never app/package/business scope."""
import hashlib,json,os,pathlib,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
BASE="5cb85acaaee1ef2204e9c26391fd0bbc492223a4"
TREE="14938a79680577505db71d089ec4a9892b650db1"
REF="refs/heads/test/e2e-windows-wfp-synthetic-diagnostic"
SELF="scripts/e2e-windows-wfp-diagnostic-scope.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
PINS={'.github/workflows/e2e-regression.yml': '764b02ba2f88278b51b567f0ad38b34fad654c703f95aec7192b00e2d6b5ddf2', 'scripts/e2e-windows-wfp-diagnostic.py': '0ca63198d8b54f69cd5f97f2f045ec994c3c626268b8fbb9cb1588a796e14d22', 'scripts/e2e-windows-wfp-diagnostic.test.py': '524bd43b44f9efb0fa80923ad33f70e113000017814a9925a45f9d4e27d8de5f', 'test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp': '3882beff60bca9d7a232de69c59a244669f271c643461370274d01a03ccaf349'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def git(*args):
    return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=20)
def text(*args):return git(*args).decode().strip()
def scope():
    e=os.environ;ev=json.loads(P(e["GITHUB_EVENT_PATH"]).read_bytes());head=text("rev-parse","HEAD")
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REF")==REF and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@"+REF and e.get("GITHUB_SHA")==head==e.get("GITHUB_WORKFLOW_SHA") and e.get("RUNNER_OS") in ("Linux","Windows"),"wrong exact synthetic WFP event")
    need(ev["repository"]["id"]==1460836179 and ev["repository"]["full_name"]=="flowforever/GitEverything" and ev["ref"]==REF.removeprefix("refs/heads/") and ev["inputs"]=={"profile":"daily"},"wrong exact synthetic WFP dispatch")
    need(text("show","-s","--format=%P","HEAD")==BASE and text("rev-parse",BASE+"^{tree}")==TREE and not text("status","--porcelain","--untracked-files=all"),"wrong exact parent or dirty source")
    files=text("diff","--name-only","--no-renames",BASE,"HEAD").splitlines();need(len(files)==len(set(files)) and set(files)==set(PINS)|{SELF},"wrong exact synthetic source cohort")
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
