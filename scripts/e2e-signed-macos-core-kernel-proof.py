"""Exact Mac kernel/readiness receipt linkage; non-admitting external proof."""
import json,math,re,urllib.parse
from pathlib import Path

KEYS={"pid","parentPid","uid","euid","startSeconds","startMicroseconds","binary"}
def require(condition,why):
    if not condition:raise ValueError(why)
def number(s):
    require(isinstance(s,str) and s.isascii() and s.isdecimal() and 1<=len(s)<=20 and str(int(s))==s,"noncanonical kernel number")
    return int(s)
def kernel(k,pid,binary):
    require(isinstance(k,dict) and set(k)==KEYS and k["pid"]==str(pid) and k["binary"]==binary,"wrong kernel tuple shape/owner")
    require(number(k["pid"])>1 and number(k["parentPid"])>1 and k["pid"]!=k["parentPid"] and 0<=number(k["uid"])<2**32 and 0<=number(k["euid"])<2**32,"wrong kernel owner")
    require(0<number(k["startSeconds"])<2**64 and 0<=number(k["startMicroseconds"])<1000000,"wrong exact process start")
    return k
def geometry(box):
    return isinstance(box,list) and len(box)==4 and all(type(x) in (int,float) for x in box) and box[0]<box[2] and box[1]<box[3]
def traversal(t):
    require(set(t)=={"visited","ownedNodes","windowRect","prunedNativeChrome","foreignContentTraversed"} and
            type(t["visited"]) is int and type(t["ownedNodes"]) is int and 0<t["ownedNodes"]<=t["visited"]<5000 and
            t["foreignContentTraversed"] is False and geometry(t["windowRect"]),"wrong exact bounded AX traversal")
    chrome=t["prunedNativeChrome"];require(isinstance(chrome,list) and len(chrome)<=4 and t["visited"]==t["ownedNodes"]+len(chrome),"incomplete owned AX traversal")
    allowed={"AXCloseButton","AXMinimizeButton","AXFullScreenButton","AXZoomButton"};seen=set();rect=t["windowRect"]
    for row in chrome:
        require(set(row)=={"references","subrole","bounds","ownerStatus","observedPid"} and isinstance(row["references"],list) and
                (len(row["references"])==1 or row["references"]==["AXFullScreenButton","AXZoomButton"]) and
                set(row["references"])<=allowed and row["subrole"] in row["references"] and not seen.intersection(row["references"]) and
                type(row["ownerStatus"]) is int and type(row["observedPid"]) is int and row["observedPid"]>=0 and geometry(row["bounds"]),"unproven pruned native chrome")
        box=row["bounds"];require(rect[0]<=box[0]<box[2]<=min(rect[2],rect[0]+96) and rect[1]<=box[1]<box[3]<=min(rect[3],rect[1]+48) and box[2]-box[0]<=32 and box[3]-box[1]<=32,"native chrome geometry outside exact titlebar")
        seen.update(row["references"])
    return t
def grid_diagnostic(row,repo,window,identity,*,require_assessment=False):
    """Bounded native census only; no outcome or selector admission."""
    fields={"pid","window","operation","locatorOnly","readOnly","globalInputPosted","expectedGridId","expectedListId","expectedTabId","windowRect","visited","ownedNodes","prunedNativeChrome","listboxDescendants","candidates","foreignContentTraversed","kernelIdentity"}
    require(isinstance(row,dict) and (set(row)==fields|{"staticGridAssessments"} or not require_assessment and set(row)==fields),"unexpected grid census fields")
    encode=lambda x:urllib.parse.quote(x,safe="~!*'()")
    require(row["pid"]==int(identity["pid"]) and row["window"]==window and row["kernelIdentity"]==identity and
            row["operation"]=="restart-grid-diagnostic" and row["locatorOnly"] is True and row["readOnly"] is True and row["globalInputPosted"] is False and
            row["expectedGridId"]=="repo-grid-"+encode(repo) and row["expectedListId"]=="repo-list-"+re.sub(r"[^A-Za-z0-9_-]","_",repo) and
            row["expectedTabId"]=="work-tab-"+encode(json.dumps(["repository",repo],ensure_ascii=False,separators=(",",":"))),"wrong exact native grid census identity or scope")
    traversal({key:row[key] for key in ("visited","ownedNodes","windowRect","prunedNativeChrome","foreignContentTraversed")})
    require(type(row["listboxDescendants"]) is int and 0<=row["listboxDescendants"]<=row["ownedNodes"] and isinstance(row["candidates"],list) and len(row["candidates"])<=64,"unbounded grid census")
    keys={"role","identifiers","labels","enabled","selected","listboxAncestorCount","pressAvailable","actionStatus","insideWindow"}
    identifiers={"repositoriesTab","fixtureTab","repositoriesPanel","repositoryPanel","listbox","gridOption","listOption","gridOptionAlternateEncoding","unavailable","other"}
    names={"Repositories","Repository layout","Grid","List","FixtureRepo","No repositories yet.","No repositories match."}
    for item in row["candidates"]:
        require(isinstance(item,dict) and keys<=set(item)<=keys|{"bounds","binaryAXValue"} and
                isinstance(item["role"],str) and (re.fullmatch(r"AX[A-Za-z0-9]{1,62}",item["role"]) is not None or item["role"]=="unavailable-or-other") and
                isinstance(item["identifiers"],dict) and set(item["identifiers"])=={"dom","identifier"} and set(item["identifiers"].values())<=identifiers and
                isinstance(item["labels"],list) and set(item["labels"])<=names and len(item["labels"])==len(set(item["labels"])) and
                item["enabled"] in ("true","false","unavailable") and item["selected"] in ("true","false","unavailable") and
                type(item["listboxAncestorCount"]) is int and 0<=item["listboxAncestorCount"]<=100 and
                type(item["pressAvailable"]) is bool and type(item["actionStatus"]) is int and type(item["insideWindow"]) is bool and
                ("bounds" not in item or geometry(item["bounds"])) and ("binaryAXValue" not in item or type(item["binaryAXValue"]) is int and item["binaryAXValue"] in (0,1)),
                "unproven or foreign grid census candidate")
    if "staticGridAssessments" in row:
        assessments=row["staticGridAssessments"]
        require(isinstance(assessments,list) and len(assessments)<=8 and len(assessments)==sum("gridOption" in item["identifiers"].values() for item in row["candidates"]),"wrong bounded exact grid assessments")
        for assessment in assessments:static_grid_assessment(assessment)
    return row
GRID_CHECKS={"targetRole","targetDom","targetIds","targetName","targetEnabled","targetInside","uniqueGrid","uniqueList","listRole","listDom","listIds","listName","listEnabled","listInside","listContainsTarget","oneListAncestor","oneExactCFAncestor","uniqueTab","tabRole","tabDom","tabIds","tabTitle","tabEnabled","tabInside","tabGroup","tabRepositoryControl","tabSelected","pressAvailable"}
def static_grid_assessment(r):
    fields={"titleClass","descriptionClass","checks","gridMatches","listMatches","listAncestorCount","cfAncestorCount","tabMatches","tabGroupCount","actionStatus","accepted"}
    categories={"fixed-name","frozen-tooltip","frozen-visible-main","aggregate-path-main","aggregate-path","aggregate-main","aggregate-other","other","unavailable"}
    require(isinstance(r,dict) and set(r)==fields and r["titleClass"] in categories and r["descriptionClass"] in categories,"unproven categorical grid name")
    checks=r["checks"]
    require(isinstance(checks,dict) and set(checks)==GRID_CHECKS and all(type(v) is bool for v in checks.values()),"wrong exact grid predicate roster")
    for name,predicate in (("gridMatches","uniqueGrid"),("listMatches","uniqueList"),("listAncestorCount","oneListAncestor"),("cfAncestorCount","oneExactCFAncestor"),("tabMatches","uniqueTab"),("tabGroupCount","tabGroup")):
        require(type(r[name]) is int and 0<=r[name]<=5000 and checks[predicate] is (r[name]==1),"wrong exact grid predicate count")
    require(type(r["actionStatus"]) is int and (not checks["pressAvailable"] or r["actionStatus"]==0),"wrong exact grid native action status")
    require(checks["targetName"] is bool({r["titleClass"],r["descriptionClass"]}&{"fixed-name","frozen-tooltip","frozen-visible-main"}) and type(r["accepted"]) is bool and r["accepted"] is all(checks.values()),"wrong exact grid predicate result")
    return r
def contained(outer,inner):
    return geometry(outer) and geometry(inner) and all(math.isfinite(x) for x in outer+inner) and outer[0]<=inner[0]<inner[2]<=outer[2] and outer[1]<=inner[1]<inner[3]<=outer[3]
def static_grid_locator(row,repo,window,identity,window_rect):
    """Only the exact #263 observed native role exception; no generic role widening."""
    grid="repo-grid-"+urllib.parse.quote(repo,safe="~!*'()")
    require(row["pid"]==int(identity["pid"]) and row["window"]==window and row["kernelIdentity"]==identity and row["operation"]=="restart-grid" and row["role"]=="AXStaticText" and row["locatorOnly"] is True,"wrong owned AXStaticText locator")
    w=row["staticGrid"]
    expected={"gridId":grid,"name":"FixtureRepo","role":"AXStaticText","listboxId":"repo-list-listbox","listboxName":"Repositories","listboxRole":"AXList","repositoryTabId":"work-tab-repositories","repositoryTabSelected":True,"ownedGridMatches":1,"ownedListboxMatches":1,"listboxAncestorCount":1,"enabled":True,"pressAvailable":True,"actionStatus":0}
    require(set(w)==set(expected)|{"targetBounds","listboxBounds","repositoryTabBounds","nameClass"} and w["nameClass"] in ("fixed-name","frozen-tooltip","frozen-visible-main") and all(type(w[k]) is type(v) and w[k]==v for k,v in expected.items()),"wrong exact AXStaticText identity, ownership or action availability")
    require(w["targetBounds"]==row["bounds"] and contained(window_rect,w["listboxBounds"]) and contained(w["listboxBounds"],w["targetBounds"]) and contained(window_rect,w["repositoryTabBounds"]),"wrong exact AXStaticText listbox geometry")
    return w
def grid_action_pair(locator,action,repo,window,identity,window_rect):
    grid="repo-grid-"+urllib.parse.quote(repo,safe="~!*'()")
    for row in (locator,action):
        require(row["pid"]==int(identity["pid"]) and row["window"]==window and row["kernelIdentity"]==identity and row["operation"]=="restart-grid","wrong exact owned grid action identity")
    require(locator["locatorOnly"] is True and contained(window_rect,locator["bounds"]) and action["globalInputPosted"] is False and action["id"]==grid and action["role"]==locator["role"],"wrong exact grid action/locator")
    if locator["role"]=="AXStaticText":
        w=static_grid_locator(locator,repo,window,identity,window_rect)
        require(json.dumps(action.get("staticGrid"),sort_keys=True,separators=(",",":"))==json.dumps(w,sort_keys=True,separators=(",",":")),"AXStaticText witness changed between locator and one-shot action")
        return w
    require(locator["role"] in ("AXRow","AXRadioButton","AXButton","AXListBoxOption","AXOption") and "staticGrid" not in locator and "staticGrid" not in action,"unexpected generic grid role or AXStaticText exception")
    return None
def _verify(root,*,grid_only):
    root=Path(root)
    def read(file):return json.loads((root/file).read_bytes())
    initial=read("restart-initial.json")
    profile=Path(initial["profile"]);home=Path(initial["syntheticHome"]);real=Path(initial["protectedRealProfile"]);repo=Path(initial["repo"])
    require(home.is_absolute() and home.name=="home" and repo==home.parent/"FixtureRepo" and
            profile==home/"Library/Application Support/io.github.flowforever.gitdesktop" and
            real.is_absolute() and real.name==profile.name and real.parent.name=="Application Support" and
            real.parent.parent.name=="Library" and home.parent not in real.parents and str(real)!=str(profile) and
            initial["profileResolver"]=="locked-tauri-AppData-HOME" and initial["realProfileAbsent"] is True and initial["profileAbsentBefore"] is True,
            "split or unproved private AppData HOME")
    registration=read("first-registration-observed.json")
    require(registration["profile"]==str(profile) and registration["repo"]==str(repo) and
            registration["exactOneRegistration"] is True and registration["realProfileAbsent"] is True and
            type(registration["settingsSha256"]) is str and len(registration["settingsSha256"])==64 and all(c in "0123456789abcdef" for c in registration["settingsSha256"]) and
            read("restart-cleanup.json")["realProfileAbsent"] is True,"missing actual private durable registration")
    tuples=[]
    for phase in ("first","restored"):
        r=read("restart-"+phase+".json");w=r["runtime"];p=w["pid"];binary=w["exe"];k=kernel(w["kernelIdentity"],p,binary)
        require(w["platform"]=="macos" and w["start"]==k["startSeconds"]+":"+k["startMicroseconds"] and w["profile"]==str(profile),"wrong runtime start or profile")
        ready=read(phase+"-kernel-readiness.json");win=ready["window"];rid=ready["identity"];control=win["ready"]
        require(ready["kernelIdentity"]==win["kernelIdentity"]==rid["kernelIdentity"]==k and win["window"]==rid["window"]==w["window"] and win["pid"]==rid["pid"]==p and win["binary"]==rid["binary"]==binary and win["foregroundVerified"] is True and rid["start"]==w["start"],"wrong readiness identity")
        require(control["label"]=="Repositories" and control["role"]=="AXRadioButton" and control["domId"]=="work-tab-repositories" and control["group"]=="Work documents" and control["enabled"] is True and control["existingGrant"] is True and geometry(control["bounds"]),"wrong exact visible readiness")
        scan=traversal(control["axTraversal"])
        if phase=="restored":
            witness=grid_action_pair(read(str(p)+"-restart-grid-locator.json"),read(str(p)+"-restart-grid-action.json"),str(repo),w["window"],k,scan["windowRect"])
            if grid_only or witness is not None and witness.get("nameClass")=="frozen-visible-main" or (root/"restored-grid-precondition.json").exists():
                pre=read("restored-grid-precondition.json")
                require(set(pre)=={"schema","repo","registered","git","pid","window","kernelIdentity","baselineAdmission"} and pre["schema"]=="macos-grid-synthetic-precondition-v1" and pre["repo"]==pre["registered"]==str(repo) and pre["pid"]==p and pre["window"]==w["window"] and pre["kernelIdentity"]==k and pre["baselineAdmission"] is False,"wrong exact grid synthetic precondition identity")
                require(pre["git"]==read("restart-first.json")["git"]==r["git"] and pre["git"]["root"]==str(repo) and pre["git"]["branch"]=="main" and pre["git"]["status"]==pre["git"]["remotes"]=="","wrong exact unchanged synthetic Git precondition")
        attempts=[json.loads(line) for line in (root/(phase+"-readiness-attempts.jsonl")).read_text().splitlines()]
        require(0<len(attempts)<=180 and all(row.get("attempt")==i and row.get("pid")==p and row.get("window")==w["window"] for i,row in enumerate(attempts,1)) and
                all(row.get("kind")=="read-only-rejected" for row in attempts[:-1]) and attempts[-1].get("kind")=="read-only-ready" and attempts[-1].get("traversal")==scan,"missing exact read-only readiness attempt trail")
        require(r["selected"]["kernelIdentity"]==k and r["selected"]["pid"]==p and r["selected"]["window"]==w["window"],"wrong selected identity")
        ex=read(phase+"-kernel-exit.json");quit=ex["request"];retired=ex["retired"]
        require(ex["kernelIdentity"]==quit["kernelIdentity"]==k and ex["exitCode"]==0 and quit["pid"]==retired["pid"]==p and quit["window"]==retired["window"]==w["window"] and quit["binary"]==retired["binary"]==binary,"wrong native Quit retirement identity")
        require(quit["operation"]=="targeted native Cmd+Q" and quit["permissionsChanged"] is False and quit["globalInputPosted"] is False and quit["signalSent"] is False and all(retired.get(x) is True for x in ("pidAbsent","runningApplicationAbsent","exactBundleNotRunning","windowAbsent","windowServerAvailable")),"not a normal exact retirement")
        tuples.append(k)
    a,b=tuples
    require(a["pid"]!=b["pid"] and (a["startSeconds"],a["startMicroseconds"])!=(b["startSeconds"],b["startMicroseconds"]) and all(a[x]==b[x] for x in ("parentPid","uid","euid","binary")),"restart process start or owner unchanged")
    if grid_only:
        # Separate subcheck proof cannot be used by the integrated verifier.
        expected={"mode":"macos-persisted-grid-only","duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False}
        require(json.dumps(read("grid-only-scope.json"),sort_keys=True)==json.dumps(expected,sort_keys=True) and not any(root.glob("duplicate-*")) and not (root/"restart-duplicate.json").exists() and not (root/"signed-core-open-restart.json").exists() and not (root/"macos-kernel-proof.json").exists(),"mixed duplicate or integrated proof in grid-only route")
        return {"schema":"macos-persisted-grid-kernel-subcheck-v1","primary":a,"restored":b,"normalBothExits":True,"exactReadiness":True,"duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False}
    require(not (root/"grid-only-scope.json").exists(),"grid-only artifact cannot satisfy integrated kernel proof")
    d=read("restart-duplicate.json");dup=kernel(d["duplicateKernelIdentity"],d["duplicatePid"],a["binary"])
    require(d["primaryKernelIdentity"]==a and d["primaryPid"]==int(a["pid"]) and dup["pid"] not in (a["pid"],b["pid"]) and all(dup[x]==a[x] for x in ("parentPid","uid","euid","binary")) and d["exitCode"]==0 and type(d["observations"]) is int and d["observations"]>0 and all(d[x] is True for x in ("onlyPrimaryWindow","primaryIdentityUnchanged","duplicateAbsent","sameProfile")),"duplicate direct child kernel or live roster not proved")
    first_roster=read("duplicate-first-kernel-roster.json")
    require(first_roster["kernelIdentity"]==a and first_roster["duplicateKernelIdentity"]==dup and first_roster["pid"]==int(a["pid"]) and first_roster["duplicatePid"]==int(dup["pid"]) and first_roster["onlyPrimaryWindow"] is True and first_roster["duplicateRetired"] is False,"exact first live duplicate roster absent")
    final_roster=read("duplicate-final-kernel-roster.json")
    absent=read("duplicate-final-pid-absence.json")
    first_window=read("restart-first.json")["runtime"]["window"]
    require(final_roster["kernelIdentity"]==a and final_roster["pid"]==int(a["pid"]) and final_roster["window"]==first_window and final_roster["duplicatePid"]==int(dup["pid"]) and final_roster["primaryLaunch"]==a["startSeconds"]+":"+a["startMicroseconds"] and final_roster["onlyPrimaryWindow"] is True and final_roster["duplicateRetired"] is True and final_roster["bundlePids"]==[int(a["pid"])] and "duplicateKernelIdentity" not in final_roster,"exact final retired duplicate roster absent")
    require(absent["pid"]==int(dup["pid"]) and type(absent["returnCode"]) is int and absent["returnCode"]==1 and absent["stdoutEmpty"] is True and absent["stderrEmpty"] is True,"exact duplicate PID absence not proved")
    return {"schema":"macos-core-kernel-proof-v1","primary":a,"duplicate":dup,"restored":b,"normalBothExits":True,"exactReadiness":True,"actualDuplicateObservations":d["observations"],"baselineAdmission":False}

def verify(root):return _verify(root,grid_only=False)
def verify_grid_only(root):return _verify(root,grid_only=True)
