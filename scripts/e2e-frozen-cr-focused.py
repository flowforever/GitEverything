"""Exact private frozen focused renderer lane; never merge this dedicated workflow."""
import hashlib,json,os,pathlib,stat,subprocess
P=pathlib.Path
BASE="d59db376d1ec5a54693bcd3202a8587c26940a19"
TREE="323c828da5bbdb85afc7d4a601d6889964ad2bee"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520"
FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
REF="refs/heads/test/e2e-frozen-cr-config-recovery"
MANIFEST="test/e2e/catalog/frozen-cr-focused.json"
GUARD="scripts/e2e-frozen-cr-focused.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
RUNNER="scripts/e2e-frozen-cr-focused.mjs"
PINS={MANIFEST:"da497218a9d2d68096bda0ba71b89311970c89c6f0a6c2daff2157f4a669c601",WORKFLOW:"81691c578ff30cdfef9b9e7bd78cc4ada3c119cc9bca61df246babe9969d17f7",RUNNER:"7abc61c794cc701c83edc0f4d32692b49e8574eaeb360afb5e74c91c6b83daa8"}
def need(v,m):
    if not v:raise ValueError(m)
def blob(b):return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def verify(root,env):
    expected={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":REF,"GITHUB_REF_TYPE":"branch","GITHUB_REF_NAME":REF.removeprefix("refs/heads/"),"GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+WORKFLOW+"@"+REF}
    need(all(env.get(k)==v for k,v in expected.items()) and env.get("GITHUB_WORKFLOW_SHA")==env.get("GITHUB_SHA"),"wrong exact dedicated workflow route")
    event=json.loads(P(env["GITHUB_EVENT_PATH"]).read_text())
    need(event.get("inputs")=={"profile":"daily"} and event.get("ref") in (REF,REF.removeprefix("refs/heads/")),"wrong exact manual profile/ref")
    def raw(*a):return subprocess.check_output(["git","-C",str(root),*a],timeout=45)
    def git(*a):return raw(*a).decode().strip()
    need(git("rev-parse","HEAD")==env["GITHUB_SHA"] and git("show","-s","--format=%P","HEAD")==BASE and git("rev-parse",BASE+"^{tree}")==TREE and git("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE,"wrong exact frozen test parent/tree")
    need(not git("status","--porcelain","--untracked-files=all"),"changed tracked checkout")
    def file(name):
        p=root/name
        need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink(),"redirected checked file "+name)
        data=p.read_bytes();st=p.lstat()
        need(stat.S_ISREG(st.st_mode) and st.st_uid==os.geteuid() and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o644 and 0<len(data)<=2*1024*1024,"wrong regular checked file "+name)
        need(git("ls-tree","HEAD","--",name)=="100644 blob "+blob(data)+"\t"+name,"checkout differs from Git object "+name)
        return data
    for p,h in PINS.items():need(hashlib.sha256(file(p)).hexdigest()==h,"changed focused route "+p)
    m=json.loads(file(MANIFEST))
    need(m["priorFrozenTestSource"]==BASE and m["priorFrozenTestTree"]==TREE and m["frozen"]==FROZEN and m["frozenTree"]==FROZEN_TREE and m["caseAdmitted"] is False and m["sourceKind"]=="frozen","wrong manifest source/scope")
    need(m["branch"]==REF.removeprefix("refs/heads/"),"wrong exact manifest branch")
    need(m["selectedSuites"]==["config-handoff"] and m["fixtureEntries"]==["configHandoff"] and len(m["renderer"])==1 and m["renderer"][0]["id"]=="GE-NAT-006" and m["renderer"][0]["suite"]=="config-handoff","unexpected successful-suite replay")
    inventory=m["caseInventory"];need(len(inventory)==len({r["key"] for r in inventory})==31 and sum(r["level"]=="contract" for r in inventory)==16 and sum(r["level"]=="renderer-e2e" for r in inventory)==15 and all(r["caseAdmitted"] is False for r in inventory),"wrong complete remaining C/R inventory")
    delta=git("diff","--name-only","--no-renames",BASE,"HEAD").splitlines()
    need(len(delta)==21 and len(set(delta))==21 and set(delta)==set(m["files"]),"foreign focused overlay path")
    git("diff","--check",BASE,"HEAD")
    for row in m["roster"]:
        p=row["path"];need(blob(file(p))==row["expectedBlob"],"wrong reviewed test source "+p)
        old=git("ls-tree",BASE,"--",p)
        need(old==("100644 blob "+row["parent"]+"\t"+p if row["parent"] else ""),"wrong exact prior source "+p)
    file(GUARD)
    # Complete product tree bytes must match the actual frozen source, not
    # merely an application version or a current master result.
    prod=git("diff","--name-only","--no-renames",FROZEN,"HEAD","--","src","src-tauri","Cargo.toml","Cargo.lock","pnpm-lock.yaml","pnpm-workspace.yaml","vite.config.ts","index.html").splitlines()
    need(all(p.startswith("src/test/") for p in prod),"non-test product changed relative to frozen release")
    source=json.loads(subprocess.check_output(["node",str(root/"scripts/e2e-source-identity.mjs")],cwd=root,timeout=45))
    need(source["sourceSha"]==env["GITHUB_SHA"] and source["sourceTree"]==git("rev-parse","HEAD^{tree}") and source["checkedBase"]==FROZEN and source["baselineTree"]==FROZEN_TREE and source["productEquivalent"] is True and source["nonTestChanges"]==[],"unproven frozen product-equivalence")
    return {"sourceSha":source["sourceSha"],"sourceTree":source["sourceTree"],"frozen":FROZEN,"frozenTree":FROZEN_TREE,"parent":BASE,"parentTree":TREE,"scope":"dedicated synthetic frozen renderer only","caseAdmitted":False,"productBuild":False,"signedCredit":False}
if __name__=="__main__":print(json.dumps(verify(P.cwd().resolve(),os.environ),sort_keys=True))
