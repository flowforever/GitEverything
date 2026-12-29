"""Exact failed-before-app signed Mac index-only recovery, no package build."""
import hashlib,importlib.util,json,os,pathlib,re,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
PARENT="f9efdce5bd0d233afee8e83d38e88a782927c955";PARENT_TREE="06c9ea87f891f34c71b9bea6f706ffa0d121452f"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
SELF="scripts/e2e-signed-macos-locator-qualification-scope.py";WORKFLOW=".github/workflows/e2e-regression.yml"
PINS={'scripts/e2e-signed-macos-locator-qualification-scope.test.py': '5e7fd44833794f8ba498a0e6ebeac0d33c88eeb5c1ccc5ab5c252eabcb25cfa8', 'scripts/e2e-packaged-macos-worktree.py': 'cec94cae27f306c63339c4f08e7289fe617b6f0b6f9b114a34cf27024c29f35c', 'scripts/e2e-packaged-macos-local-sync.py': '520ca9b96d11ed10ec536aa79ae5ed5e32f587ef4bb0658269d770c0f8464565', 'scripts/e2e-packaged-macos-portable-delivery.py': '35619aafb8d9fe2ac7f93c3aecc2388329069c3fbc2323fcf6319d7b3a00068b', 'scripts/e2e-packaged-pilot-artifacts.py': 'e1ffdc8e6f0b09deb0e1c4f47c6474b8ee27e57edc16cb080ceae0f9b3e95a37', 'scripts/e2e-packaged-pilot-dispatch.py': '851be6fa4ef7d86560190a973fbe555ac59dd06da0fd08dd68358c4830409b1a', '.github/workflows/e2e-regression.yml': '432ebefd237aee1df9162b69373ef503f587b3058384a057dff0230e681176d1', 'test/e2e/packaged/signed-macos-normal-quit.swift': '94ff265150f7e5b58c03b26d9800625be69ab01c77a75ecb6cc80b0bf2ddc602'}
# Exact prior diagnostic inputs, authenticated locally; no historical case credit.
PRIOR_DIAGNOSTICS={
 "core-git-local-sync":(52455330269,162271283496,18117995718,133402,"6ebf3a2d66c5e744bfb38f531927e89108aa854a4d5d143c753217d266bda871",35),
 "core-worktree-repo":(52455330269,162271283580,18118165626,14756,"9755ac57cb19c9d20700f6be620639fa4558f823e5e6191990ae205365707e06",22),
}

def need(ok,msg):
    if not ok:raise ValueError(msg)
def verify_census(row,operation,identity,window,tab):
    import math
    need(type(row) is dict and row.get("schema")=="macos-locator-qualification-v1" and row.get("operation")==operation and row.get("kernelIdentity")==identity and row.get("pid")==window["pid"] and row.get("window")==window["window"],"wrong exact census lifetime")
    need(all(row.get(k) is v for k,v in (("foreignContentTraversed",False),("locatorOnly",True),("noAction",True),("baselineAdmission",False),("caseAdmitted",False))),"qualification authority/result flags invalid")
    def box(x):
        return isinstance(x,list) and len(x)==4 and all(type(y) in (int,float) and math.isfinite(y) for y in x) and x[0]<x[2] and x[1]<x[3]
    frame=row["windowBounds"]
    def within(x,outer):
        return box(x) and box(outer) and x[0]>=outer[0] and x[1]>=outer[1] and x[2]<=outer[2] and x[3]<=outer[3]
    def contained(x):return within(x,frame)
    need(box(frame) and frame==window["ready"]["axTraversal"]["windowRect"],"wrong census frame")
    expected=row["tab"]
    need(expected["id"]==tab and expected["role"] in ("AXRadioButton","AXTab","AXTabButton") and expected["selected"] is True and contained(expected["bounds"]),"wrong exact selected tab")
    labels={"repository-tools","tools-visible","push-in-progress","sync-group","fixture-alpha","fixture-beta","all-worktrees","open-worktree","remove-forbidden","fixture-branch","linked","worktrees-tab","fixture-root","linked-alpha-full","linked-beta-full","linked-alpha-tail","linked-beta-tail","empty","other","absent-or-nonstring"}
    known_roles=set(['', 'other', 'AXUnknown', 'AXWindow', 'AXGroup', 'AXScrollArea', 'AXWebArea', 'AXTabGroup', 'AXRadioButton', 'AXTab', 'AXTabButton', 'AXButton', 'AXMenuButton', 'AXPopUpButton', 'AXMenuItem', 'AXList', 'AXComboBox', 'AXDisclosureTriangle', 'AXStaticText', 'AXHeading', 'AXTextField', 'AXTextArea', 'AXSearchField', 'AXCheckBox', 'AXLink', 'AXImage', 'AXMenu', 'AXMenuBar', 'AXScrollBar', 'AXTable', 'AXRow', 'AXCell', 'AXColumn', 'AXOutline', 'AXToolbar', 'AXSplitter', 'AXSplitGroup', 'AXDialog', 'AXLandmarkRegion', 'AXTabPanel', 'AXListItem', 'AXLandmarkNavigation', 'AXLandmarkMain', 'AXLandmarkComplementary', 'AXLandmarkSearch', 'AXLandmarkBanner', 'AXLandmarkContentInfo', 'AXLandmarkForm', 'AXApplication', 'AXDocument', 'AXLayoutArea', 'AXLayoutItem', 'AXSeparator', 'AXProgressIndicator', 'AXIncrementor', 'AXValueIndicator', 'AXSlider', 'AXDescriptionList', 'AXTerm', 'AXDefinition', 'AXSwitch', 'AXToggle'])
    owner=row["owner"];owner_bounds=owner.get("bounds")
    need(contained(owner_bounds),"wrong exact owner frame")
    observed_slots={}
    def node(n):
        need(type(n) is dict and type(n.get("slot")) is int and 0<=n["slot"]<5000 and n.get("pid")==window["pid"],"foreign census node")
        need(all(type(n.get(k)) is str and n[k] in known_roles for k in ("role","subrole")),"unknown categorical role")
        need(type(n.get("labels")) is dict and set(n["labels"])=={"AXTitle","AXDescription","AXHelp","AXValue"} and set(n["labels"].values())<=labels,"unexpected raw label")
        need(n.get("bounds")==[] or box(n["bounds"]),"wrong geometry")
        need(type(n.get("contained")) is bool and type(n.get("ownerContained")) is bool and n["contained"]==contained(n["bounds"]) and n["ownerContained"]==within(n["bounds"],owner_bounds),"wrong containment")
        need(n.get("enabled") in ("yes","no","unsupported") and n.get("expanded") in ("yes","no","unsupported") and type(n.get("pressAvailable")) is bool and type(n.get("showMenuAvailable")) is bool and type(n.get("actionStatus")) is int,"wrong native state")
        need(not (n["pressAvailable"] or n["showMenuAvailable"]) or n["actionStatus"]==0,"unavailable native action status")
        slot=n["slot"];need(slot not in observed_slots or observed_slots[slot]==n,"inconsistent repeated native slot")
        observed_slots[slot]=n
    node(owner)
    need(owner["role"]=="AXGroup" and owner["subrole"]==("AXTabPanel" if operation=="qual-sync-tools" else "AXLandmarkRegion") and ("fixture-alpha" if operation=="qual-sync-tools" else "all-worktrees") in owner["labels"].values() and owner["contained"],"wrong exact qualification owner")
    n=row.get("ownedDescendants");counts=row.get("roleCounts")
    need(type(n) is int and 0<=n<=768 and type(counts) is dict and set(counts)<=known_roles and all(type(v) is int and v>0 for v in counts.values()) and sum(counts.values())==n,"incomplete bounded role roster")
    candidates=row.get("candidates");seen=set();candidate_counts={}
    need(type(candidates) is list and len(candidates)<=128,"unbounded candidate roster")
    for c in candidates:
        path=c.get("path")
        need(type(path) is list and 2<=len(path)<=32,"wrong candidate path")
        for point in path:node(point)
        slots=[p["slot"] for p in path]
        need(len(set(slots))==len(slots) and slots[-1] not in seen and sum(p==owner for p in path[:-1])==1,"ambiguous or foreign ancestor")
        seen.add(slots[-1])
        leaf_role=path[-1]["role"];candidate_counts[leaf_role]=candidate_counts.get(leaf_role,0)+1
    need(all(counts.get(role,0)>=count for role,count in candidate_counts.items()),"candidate role count exceeds complete roster")
    return row

def verify_env(env,dispatch,event):
    ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and ctx["attempt"]==1,"foreign repo/owner/attempt")
    lane=env.get("GE_MAC_MATRIX_SCENARIO")
    need((env.get("RUNNER_OS")=="Linux" and lane is None) or (env.get("RUNNER_OS")=="macOS" and lane in ("core-git-local-sync","core-worktree-repo")),"wrong exact qualification scope")
    flags=("GE_MAC_INDEX_ONLY","GE_MAC_INDEX_ACTION_ONLY","GE_MAC_INDEX_CENSUS_ONLY","GE_MAC_SYNC_ONLY","GE_MAC_WORKTREE_ONLY","GE_MAC_MR_ONLY","GE_MAC_AGENT_ONLY","GE_MAC_LOCATOR_QUALIFICATION")
    need(all(env.get(f) is None for f in flags),"unexpected native action flag in scope")
    return ctx
def verify(root,env):
    root=P(root).resolve(strict=True)
    def raw(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=30)
    def g(*args):return raw(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py");d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
    ctx=verify_env(env,d,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
    head=g("rev-parse","HEAD");tree=g("rev-parse","HEAD^{tree}")
    need(head==ctx["source"] and g("show","-s","--format=%P",head)==PARENT and g("rev-parse",PARENT+"^{tree}")==PARENT_TREE and g("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE,"wrong exact parent/frozen source")
    need(not g("status","--porcelain","--untracked-files=all"),"dirty exact checkout")
    need(set(g("diff","--no-renames","--name-only",PARENT,head).splitlines())==set(PINS)|{SELF},"wrong exact qualification-only control delta")
    need(g("rev-parse","HEAD:src")==g("rev-parse",PARENT+":src") and all(p.startswith("src/test/") for p in g("diff","--no-renames","--name-only",FROZEN,head,"--","src").splitlines()) and g("rev-parse","HEAD:src-tauri")==g("rev-parse",PARENT+":src-tauri")==g("rev-parse",FROZEN+":src-tauri"),"released product source changed")
    for name,pin in PINS.items():
        p=root/name
        need(not p.is_symlink() and p.resolve(strict=True)==p and p.is_file() and stat.S_ISREG(p.stat().st_mode),"aliased reviewed file")
        data=p.read_bytes();need(data==raw("show","HEAD:"+name) and g("ls-tree","HEAD","--",name).startswith("100644 blob "),"wrong checked out bytes")
        if name==WORKFLOW:
            data,n=re.subn(rb'(?m)^          echo "[0-9a-f]{64}  scripts/e2e-signed-macos-locator-qualification-scope\.py" \| shasum -a 256 -c -$',b'          echo "NORMALIZED  scripts/e2e-signed-macos-locator-qualification-scope.py" | shasum -a 256 -c -',data)
            need(n==2,"missing workflow scope hash pins")
        need(hashlib.sha256(data).hexdigest()==pin,"wrong reviewed bytes "+name)
    # Previous reviewed Mac index action code, fixture, owner readiness,
    # oracle and signature implementation must remain byte-identical.
    for n in ("scripts/e2e-packaged-macos-index-commit.py","scripts/e2e-packaged-macos-open-restart.py","scripts/e2e-signed-macos-index-proof.py","scripts/e2e-packaged-external-native-proof.py","scripts/e2e-packaged-signature-proof.py","scripts/e2e-native-build-shadow-artifacts.py","scripts/e2e-renderer-shadow-artifacts.py"):
        need(raw("show","HEAD:"+n)==raw("show",PARENT+":"+n),"reviewed action/proof changed")
    return {"sourceSha":head,"sourceTree":tree,"parent":PARENT,"case":"locator-qualification-only","productBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),sort_keys=True))
