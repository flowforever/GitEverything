"""Read-only exact tree-equivalence prototype. No fetch, build, stage, run, admission or authorization."""
import hashlib,json,os,subprocess,sys
from pathlib import Path
PLAN=json.loads(Path(__file__).with_name("plan.json").read_text())
MARKER=b"#[cfg(test)]\nmod tests {"
def require(ok,reason):
    if not ok: raise ValueError(reason)
def tree_delta(old,new):
    return {path:[old.get(path),new.get(path)] for path in sorted(old.keys()|new.keys()) if old.get(path)!=new.get(path)}
def validate(old,producer,current,old_sessions,new_sessions,context,plan=PLAN):
    require(context=={"base":plan["base"],"baseTree":plan["baseTree"],"producer":plan["producer"],"producerTree":plan["producerTree"],"producerParent":plan["base"],"current":plan["current"],"currentTree":plan["currentTree"],"currentParent":plan["currentParent"]},"exact source context refused")
    require(len(plan["producerDelta"])==7 and len(plan["currentDelta"])==15,"unexpected exact delta pin cardinality")
    require(tree_delta(old,producer)==plan["producerDelta"],"unreviewed producer path/blob/mode")
    require(tree_delta(old,current)==plan["currentDelta"],"unreviewed current path/blob/mode")
    require(old_sessions.count(MARKER)==new_sessions.count(MARKER)==1,"missing exact Rust test boundary")
    before=old_sessions.split(MARKER)[0];after=new_sessions.split(MARKER)[0]
    require(before==after and hashlib.sha256(before).hexdigest()==plan["runtimePrefixSha256"],"native runtime prefix changed")
    return {"sourceEquivalentOnly":True,"binaryEqualityClaim":False,"artifactAuthorization":False,"nativeLaunch":False,"caseAdmission":False,"producerControlDelta":7,"currentTestControlDelta":15}
def commit(git,sha):
    raw=git("cat-file","-p",sha).split(b"\n\n",1)[0].splitlines()
    trees=[row[5:].decode("ascii") for row in raw if row.startswith(b"tree ")]
    parents=[row[7:].decode("ascii") for row in raw if row.startswith(b"parent ")]
    require(git("cat-file","-t",sha).strip()==b"commit" and len(trees)==len(parents)==1,"wrong exact commit")
    return trees[0],parents[0]
def tree(git,sha):
    out={}
    raw=git("ls-tree","-rz",sha)
    for row in raw.split(b"\0"):
        if not row: continue
        meta,path=row.split(b"\t",1);mode,kind,oid=meta.decode("ascii").split(" ")
        require(kind in ("blob","commit"),"unexpected tree object");path=path.decode("utf-8","strict")
        require(path not in out,"duplicate path");out[path]=[mode,oid]
    return out
def replay(git,plan=PLAN):
    b,p,c=[plan[k] for k in ("base","producer","current")]
    bt,_=commit(git,b);pt,pp=commit(git,p);ct,cp=commit(git,c)
    context={"base":b,"baseTree":bt,"producer":p,"producerTree":pt,"producerParent":pp,"current":c,"currentTree":ct,"currentParent":cp}
    return validate(tree(git,b),tree(git,p),tree(git,c),git("show",b+":src-tauri/src/sessions.rs"),git("show",c+":src-tauri/src/sessions.rs"),context,plan)
if __name__=="__main__":
    require(len(sys.argv)==2,"exact local git dir only")
    env={**os.environ,"GIT_NO_LAZY_FETCH":"1","GIT_OPTIONAL_LOCKS":"0"}
    git=lambda *args:subprocess.check_output(["git","--git-dir="+sys.argv[1],*args],env=env,timeout=60)
    print(json.dumps(replay(git),sort_keys=True))
