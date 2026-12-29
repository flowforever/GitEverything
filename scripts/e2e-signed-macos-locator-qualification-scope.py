"""Exact failed-before-app signed Mac index-only recovery, no package build."""
import hashlib,importlib.util,json,os,pathlib,re,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
PARENT="d48e02ff8e13e823db1aaa42ace522635b052aad";PARENT_TREE="fb18daff93b662f1cf79f8add3557a23b546bb5f"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
SELF="scripts/e2e-signed-macos-locator-qualification-scope.py";WORKFLOW=".github/workflows/e2e-regression.yml"
PINS={'scripts/e2e-signed-macos-git-sync-fixture.py': 'bbca525503ed1bbd92b8aacb96abb69b7992414d710613bf1aa373334b531e3e', 'scripts/e2e-packaged-macos-local-sync.py': 'b2b931d5330d9da8516e2634463f2e805bde5ef640ca7cd8b983fb88c4f8f203', 'scripts/e2e-signed-macos-locator-qualification-scope.test.py': '62393087e8bf88fc68f9525fc303c63ec810d17123eeacd7ce18b1168b6f5738', 'scripts/e2e-signed-macos-worktree-fixture.py': '9c4ebc1ca629f255926d1aa93184311e7a00cd54f629a33ce96a5af7de3fc9bc', 'scripts/e2e-packaged-macos-worktree.py': '48239f4d2c92d0e87abe52da08e8c11b8b3f24e6ad7c4d56623f926f3a0b8ab2', 'scripts/e2e-packaged-macos-portable-delivery.py': 'f7f88e0c62979a0a36a659a5f2d949e940cf5a34a0866916456237f258f9d98b', 'scripts/e2e-packaged-pilot-dispatch.py': 'df1e9fc1a8a3b6a8c676c30cfe2d999e210657248a165ef7354ffce4b168a9ef', '.github/workflows/e2e-regression.yml': '1f69a16c118199af317f2b8b49512fe66b3885babfa2b46b2e4aa50afea8c37a', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'e4dad2e5899c7786193368491099e257b77ef7a0cf7ea3a0189b2add78858262'}
# Exact prior diagnostic inputs, authenticated locally; no historical case credit.
PRIOR_DIAGNOSTICS={
 "core-git-local-sync":(52455330269,162271283496,18117995718,133402,"6ebf3a2d66c5e744bfb38f531927e89108aa854a4d5d143c753217d266bda871",35),
 "core-worktree-repo":(52455330269,162271283580,18118165626,14756,"9755ac57cb19c9d20700f6be620639fa4558f823e5e6191990ae205365707e06",22),
}

ACTUAL_QUALIFICATIONS={
 "core-git-local-sync":(52566689979,162647944090,18164356309,144512,"b2d241563632018936225b9e1cb4d73f07a98ea5dff70115bf7b95abd262aae1",28),
 "core-worktree-repo":(52566689979,162647944185,18165270513,28821,"1e6285a68956bc8a28f2bf2e0829f01b3f9ae2b01b3e40a2d593cc3a1d2a45a1",26)
}
ACTUAL_BETA_PHASE=(52573329035,162671053670,18164614786,190587,"21baf2c645146204442fa05b7e01c1e2f279593b750e6574074bcd26288dd4fa",33)
ACTUAL_DIRTY_DIALOG=(52573329035,162671053678,18166632914,159291,"5746175bc9ca57d2d686a4f082fb869cd27c13fa30bef05043a047bbd1623da2",48)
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
    labels={"repository-tools","tools-visible","push-in-progress","sync-group","fixture-alpha","fixture-beta","all-worktrees","open-worktree","remove-forbidden","fixture-branch","linked","current-linked","current-prefix-exact","current-prefix-trimmed","worktrees-tab","fixture-root","linked-alpha-full","linked-beta-full","linked-alpha-tail","linked-beta-tail","empty","other","absent-or-nonstring"}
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

def match_census_action(census,control,operation,root):
    paths=[c["path"] for c in census["candidates"]]
    if operation=="sync-tools":
        found=[p for p in paths if p[-1]["role"]=="AXPopUpButton" and p[-1]["labels"]["AXTitle"]==p[-1]["labels"]["AXDescription"]=="repository-tools"]
        need(len(found)==1,"exact qualified Tools census singleton missing")
        path=found[0];node=path[-1];q=control["qualifiedProjection"]
        need(node["enabled"]=="yes" and node["expanded"]=="no" and node["pressAvailable"] is True and node["actionStatus"]==0 and node["contained"] and node["ownerContained"] and node["bounds"]==control["bounds"] and control["role"]=="AXPopUpButton" and control["ancestorBounds"]==census["owner"]["bounds"],"qualified Tools census/action geometry differs")
        need(len(path)>=3 and path[-3]["role"]=="AXGroup" and path[-3]["subrole"]=="AXLandmarkBanner" and path[-3]["bounds"]==q["bannerBounds"] and path[-2]["role"]=="AXGroup" and path[-2]["bounds"]==q["groupBounds"],"qualified Tools census/action ancestry differs")
        return
    need(operation in ("wt-open-alpha","wt-open-beta"),"foreign continuation target")
    desired="FixtureLinkedAlpha" if operation=="wt-open-alpha" else "FixtureLinkedBeta"
    need(control["operation"]==operation and control["target"]==desired and {(r["owner"],r["linked"]) for r in control["rows"]}=={("FixtureRepo","FixtureLinkedAlpha"),("FixtureBeta","FixtureLinkedBeta")},"wrong exact target and independent owner roster")
    buttons=[p for p in paths if p[-1]["role"]=="AXButton" and p[-1]["labels"]["AXTitle"]=="open-worktree"]
    need(len(buttons)==2 and len(control["rows"])==2 and control["projection"]=="qualified-direct-groups-v1","qualified two-row census differs")
    need(len({p[-2]["slot"] for p in buttons})==2 and len({p[-3]["slot"] for p in buttons})==1 and all(p[-4]==census["owner"] for p in buttons),"qualified direct row census ancestry differs")
    for row in control["rows"]:
        found=[p for p in buttons if p[-1]["bounds"]==row["controlBounds"] and p[-2]["bounds"]==row["rowBounds"] and p[-3]["bounds"]==row["containerBounds"]]
        need(len(found)==1,"qualified exact row census geometry differs")
        path=found[0];node=path[-1]
        need(path[-2]["role"]=="AXGroup" and path[-2]["subrole"]=="" and path[-3]["role"]=="AXGroup" and row["sectionBounds"]==census["owner"]["bounds"] and node["contained"] and node["ownerContained"] and (node["enabled"]=="yes")==row["enabled"] and node["pressAvailable"]==row["pressAvailable"],"qualified row census/action state differs")
        if row["enabled"]:need(node["actionStatus"]==0 and node["pressAvailable"],"qualified actionable row status absent")
        owner="fixture-alpha" if row["owner"]=="FixtureRepo" else "fixture-beta"
        tail="linked-alpha-tail" if row["linked"]=="FixtureLinkedAlpha" else "linked-beta-tail"
        need(row["kind"]=="Linked","wrong exact separate Linked leaf")
        current=operation=="wt-open-beta" and row["linked"]=="FixtureLinkedAlpha"
        need(row["nonTargetDisabledAfterAlpha"] is current and row["enabled"] is (not current) and row["pressAvailable"] is (not current) and row["actionStatus"]==node["actionStatus"]==0,"wrong exact non-target versus action state")
        kind="linked"
        expected={row["owner"]:owner,"FixtureWorktree":"fixture-branch",row["kind"]:kind,root:"fixture-root","/"+row["linked"]:tail}
        row_slot=path[-2]["slot"]
        children=[p for p in paths if row_slot in [n["slot"] for n in p[:-1]]]
        for leaf in row["leaves"]:
            need(leaf["label"] in expected and len([p for p in children if p[-1]["role"]=="AXStaticText" and p[-1]["labels"]["AXValue"]==expected[leaf["label"]] and p[-1]["bounds"]==leaf["bounds"]])==1,"qualified exact split text census differs")
        need(len([p for p in children if p[-1]["role"]=="AXGroup" and p[-1]["labels"]["AXHelp"]==owner and p[-1]["bounds"]==row["ownerGroupBounds"]])==1,"qualified exact owner group census differs")
        prefixes=[{"category":p[-1]["labels"]["AXValue"],"bounds":p[-1]["bounds"],"role":"AXStaticText"} for p in children if p[-1]["role"]=="AXStaticText" and p[-1]["labels"]["AXValue"] in ("current-prefix-exact","current-prefix-trimmed")]
        need(row["currentPrefixWitness"]==prefixes and len(prefixes)<=1 and (current or not prefixes),"current prefix category not actually observed")
        if current:
            removes=[p[-1] for p in children if p[-1]["role"]=="AXButton" and p[-1]["labels"]["AXTitle"]=="remove-forbidden"]
            need(len(removes)==1 and removes[0]["enabled"]=="no" and not removes[0]["pressAvailable"] and removes[0]["actionStatus"]==row["removeActionStatus"]==0 and row["removeDisabled"] is True and row["removePressAvailable"] is False,"actual non-target disabled Remove witness differs")
            need(row["alphaTab"]["selected"] is False and row["alphaTab"]["role"] in ("AXRadioButton","AXTab","AXTabButton"),"wrong exact non-target Alpha tab")
        else:need(not {"alphaTab","removeDisabled","removePressAvailable","removeActionStatus"}.intersection(row),"unexpected current state")

def popup_paths(census,control,operation,identity):
    import math
    need(operation in ("qual-sync-menu","qual-sync-dialog") and census["operation"]==operation and census["kernelIdentity"]==identity and census["noAction"] is True and census["locatorOnly"] is True and census["foreignContentTraversed"] is False and census["baselineAdmission"] is False and census["pid"]==control["pid"] and census["window"]==control["window"] and census["windowBounds"]==control["windowBounds"],"wrong exact popup census lifetime")
    frame=census["windowBounds"]
    def box(x):return type(x) is list and len(x)==4 and all(type(v) in (int,float) and math.isfinite(v) for v in x) and x[0]<x[2] and x[1]<x[3]
    def contained(x):return box(x) and x[0]>=frame[0] and x[1]>=frame[1] and x[2]<=frame[2] and x[3]<=frame[3]
    need(box(frame),"wrong popup frame")
    labels={"Repository tools","Sync","Push","Push — 1 commit to push to origin/main","Stash your changes and pull?","Stash and reapply","Cancel"}
    roles={"AXGroup","AXMenu","AXMenuItem","AXButton","AXPopUpButton","AXDialog","AXStaticText","AXHeading","AXWindow","AXTabPanel","other"}
    candidates=census["candidates"];need(type(candidates) is list and len(candidates)<=64,"unbounded popup candidates")
    paths=[];slots={};leaves=set()
    for candidate in candidates:
        path=candidate["path"];need(type(path) is list and 1<=len(path)<=32,"unbounded popup path")
        for node in path:
            need(type(node["slot"]) is int and 0<=node["slot"]<5000 and node["pid"]==census["pid"] and node["role"] in roles and node["subrole"] in ("","AXDialog","other"),"foreign popup node")
            need(type(node["labels"]) is list and len(node["labels"])==len(set(node["labels"])) and set(node["labels"])<=labels,"foreign popup label")
            need((node["bounds"]==[] or box(node["bounds"])) and type(node["contained"]) is bool and node["contained"]==contained(node["bounds"]),"wrong popup geometry")
            need(type(node["enabled"]) is bool and type(node["pressAvailable"]) is bool and type(node["actionStatus"]) is int and (not node["pressAvailable"] or node["actionStatus"]==0),"wrong popup action state")
            slot=node["slot"];need(slot not in slots or slots[slot]==node,"inconsistent popup slot");slots[slot]=node
        need(len({n["slot"] for n in path})==len(path) and path[-1]["slot"] not in leaves,"ambiguous popup node");leaves.add(path[-1]["slot"]);paths.append(path)
    return paths

def protected_dialog_ready(census,identity,window):
    frame=window["ready"]["axTraversal"]["windowRect"]
    proof={"pid":window["pid"],"window":window["window"],"windowBounds":frame}
    paths=popup_paths(census,proof,"qual-sync-dialog",identity)
    label="Stash your changes and pull?"
    owners=[p for p in paths if p[-1]["role"]=="AXGroup" and label in p[-1]["labels"]]
    if not owners:return False
    need(len(owners)==1,"ambiguous exact dirty dialog")
    owner=owners[0][-1]
    need(owner["contained"] is True and owner["enabled"] is True,"wrong exact owned dirty dialog")
    def child(role,name):
        return [p[-1] for p in paths if len(p)>1 and p[-2]==owner and p[-1]["role"]==role and name in p[-1]["labels"]]
    heading=child("AXHeading",label);cancel=child("AXButton","Cancel");forbidden=child("AXButton","Stash and reapply")
    need(len(heading)<=1 and len(cancel)<=1 and len(forbidden)<=1,"ambiguous exact dirty dialog controls")
    if not heading or not cancel or not forbidden:return False
    h,c,f=heading[0],cancel[0],forbidden[0]
    def within(b,o):return len(b)==len(o)==4 and b[0]>=o[0] and b[1]>=o[1] and b[2]<=o[2] and b[3]<=o[3]
    need(len({h["slot"],c["slot"],f["slot"]})==3 and c["bounds"]!=f["bounds"] and all(x["contained"] and within(x["bounds"],owner["bounds"]) for x in (h,c,f)) and c["enabled"] is c["pressAvailable"] is True and c["actionStatus"]==0,"wrong exact dirty dialog geometry/Cancel state")
    return {"owner":owner,"heading":h,"cancel":c,"forbidden":f}

def protected_dialog_absent(census,identity,window):
    proof={"pid":window["pid"],"window":window["window"],"windowBounds":window["ready"]["axTraversal"]["windowRect"]}
    paths=popup_paths(census,proof,"qual-sync-dialog",identity)
    labels={"Stash your changes and pull?","Stash and reapply","Cancel"}
    return all(not labels.intersection(node["labels"]) for path in paths for node in path)

def match_popup(census,control,operation,identity):
    paths=popup_paths(census,control,operation,identity)
    found=[p for p in paths if p[-1]["role"]==control["role"] and control["label"] in p[-1]["labels"] and p[-1]["bounds"]==control["bounds"]]
    need(len(found)==1 and found[0][-1]["enabled"] is found[0][-1]["pressAvailable"] is found[0][-1]["contained"] is True and found[0][-1]["actionStatus"]==0,"wrong exact popup native candidate")
    path=found[0]
    need(len([n for n in path[:-1] if n["role"]==control["ancestorRole"] and control["ancestorLabel"] in n["labels"] and n["bounds"]==control["ancestorBounds"] and n["contained"] is True])==1,"wrong exact popup owner path")
    if operation=="qual-sync-menu":need(control["operation"]=="sync-push" and len([n for n in path[:-1] if n["role"]=="AXGroup" and "Sync" in n["labels"]])==1,"wrong exact Sync group")
    else:
        need(control["operation"] in ("sync-offer","sync-cancel"),"wrong exact protected dialog action")
        ready=protected_dialog_ready(census,identity,{"pid":control["pid"],"window":control["window"],"ready":{"axTraversal":{"windowRect":control["windowBounds"]}}})
        need(ready and ready["owner"]["bounds"]==control["ancestorBounds"] and path[-2]==ready["owner"],"wrong exact direct dialog target")
        d=control["protectedDialog"]
        need(d=={"headingRole":"AXHeading","headingLabel":"Stash your changes and pull?","headingBounds":ready["heading"]["bounds"],"cancelRole":"AXButton","cancelLabel":"Cancel","cancelBounds":ready["cancel"]["bounds"],"cancelEnabled":True,"cancelPressAvailable":True,"forbiddenRole":"AXButton","forbiddenLabel":"Stash and reapply","forbiddenBounds":ready["forbidden"]["bounds"]},"wrong exact observed protected dialog structure")

def verify_env(env,dispatch,event):
    ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and ctx["attempt"]==1,"foreign repo/owner/attempt")
    lane=env.get("GE_MAC_MATRIX_SCENARIO")
    need((env.get("RUNNER_OS")=="Linux" and lane is None) or (env.get("RUNNER_OS")=="macOS" and lane in ("core-git-local-sync","core-worktree-repo")),"wrong exact qualification scope")
    flags=("GE_MAC_INDEX_ONLY","GE_MAC_INDEX_ACTION_ONLY","GE_MAC_INDEX_CENSUS_ONLY","GE_MAC_SYNC_ONLY","GE_MAC_WORKTREE_ONLY","GE_MAC_MR_ONLY","GE_MAC_AGENT_ONLY","GE_MAC_LOCATOR_CONTINUATION")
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
    return {"sourceSha":head,"sourceTree":tree,"parent":PARENT,"case":"beta-and-cancel-recovery-only","productBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),sort_keys=True))
