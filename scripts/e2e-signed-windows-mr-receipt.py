#!/usr/bin/env python3
"""Validate exact independent signed MR subcheck receipts; never admission."""
import datetime,hashlib,ipaddress,importlib.util,json,ntpath,pathlib,re,sys,urllib.parse
P=pathlib.Path
def need(q,m):
    if not q:raise ValueError(m)
def deny_roster():
    return [str(x) for x in sorted(ipaddress.ip_network("0.0.0.0/0").address_exclude(ipaddress.ip_network("127.0.0.1/32")),key=lambda x:int(x.network_address))]+["::/1","8000::/1"]
def validate_deny_roster(addresses):
    # Native NetSecurity may normalize CIDR to equivalent ranges/masks.
    # Validate exact disjoint interval union; no keywords, overlaps or gaps.
    need(isinstance(addresses,list) and 1<=len(addresses)<=64 and len(set(addresses))==len(addresses),"wrong bounded native deny roster")
    actual={4:[],6:[]}
    for value in addresses:
        need(isinstance(value,str) and len(value)<=100 and re.fullmatch(r"[0-9a-fA-F.:/-]+",value),"unknown native address filter")
        if "-" in value:
            left,right=map(ipaddress.ip_address,value.split("-"));need(left.version==right.version and int(left)<=int(right),"wrong address range")
        else:
            network=ipaddress.ip_network(value,strict=True);left,right=network.network_address,network.broadcast_address
        actual[left.version].append((int(left),int(right)))
    def merged(rows):
        out=[]
        for l,r in sorted(rows):
            if out and l<=out[-1][1]:raise ValueError("overlapping native deny filter")
            if out and l==out[-1][1]+1:out[-1]=(out[-1][0],r)
            else:out.append((l,r))
        return out
    hole=int(ipaddress.ip_address("127.0.0.1"))
    need(merged(actual[4])==[(0,hole-1),(hole+1,2**32-1)] and merged(actual[6])==[(0,2**128-1)],"native filter differs from exact loopback-only complement")
    return True
def pairs(rows):
    out={}
    for k,v in rows:need(k not in out,"duplicate receipt key");out[k]=v
    return out
def read(path):
    need(path.is_file() and not path.is_symlink() and path.stat().st_size<=16*1024*1024,"invalid bounded receipt file")
    return json.loads(path.read_text(encoding="utf-8-sig"),object_pairs_hook=pairs)
def sha(b):return hashlib.sha256(b).hexdigest()
def norm(p):return ntpath.normcase(ntpath.normpath(p))
def filetime(s):
    m=re.fullmatch(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.(\d{7})Z",s)
    need(m,"wrong process time")
    dt=datetime.datetime.fromisoformat(m[1]).replace(tzinfo=datetime.timezone.utc)-datetime.datetime(1601,1,1,tzinfo=datetime.timezone.utc)
    return (dt.days*86400+dt.seconds)*10000000+int(m[2])
def control(c,r,role=None):
    need(c["pid"]==r["pid"] and c["window"]==r["window"] and c["uiaPid"] in [r["pid"],*r["webviewDescendantIds"]] and isinstance(c["runtimeId"],list) and 0<len(c["runtimeId"])<=32 and all(type(x) is int for x in c["runtimeId"]),"wrong native owner")
    if role:need(c["role"]==role,"wrong native role")
    b=c["bounds"];need(len(b)==4 and all(type(x) in (int,float) and abs(x)<100000 for x in b) and b[0]<b[2] and b[1]<b[3],"wrong native bounds")
    frame=r["_frame"];need(frame[0]<=b[0]<b[2]<=frame[2] and frame[1]<=b[1]<b[3]<=frame[3],"native control outside actual owned frame")
    if "windowBounds" in c:need(c["windowBounds"]==frame,"native frame witness changed")
def screenshot(out,n,d):
    need(re.fullmatch(r"mr-[A-Za-z0-9_-]+\.png",n) and re.fullmatch("[0-9a-f]{64}",d),"wrong screenshot ref")
    p=out/n;need(p.is_file() and not p.is_symlink() and p.stat().st_size<=16*1024*1024,"missing bounded screenshot")
    b=p.read_bytes();need(b[:8]==bytes((137,80,78,71,13,10,26,10)) and sha(b)==d,"wrong screenshot bytes")
def protocol():
    spec=importlib.util.spec_from_file_location("protocol",P(__file__).with_name("e2e-packaged-linux-mr-fixture.py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);m.HOST="127.0.0.1";return m
def verify(out):
    get=lambda n:read(out/n)
    seed=get("mr-seed.json");r=get("mr-runtime.json");p=get("native-ui-package-proof.json")
    base,head,g=seed["base"],seed["head"],seed["git"]
    need(re.fullmatch("[0-9a-f]{40}",base) and re.fullmatch("[0-9a-f]{40}",head) and base!=head and g["head"]==base and g["status"]=="" and g["indexFlags"]=="H fixture-mr.txt","wrong Git baseline")
    old=b"FIXTURE_MR_OLD_LINE\n";new=b"FIXTURE_MR_NEW_HEAD_LINE\n";blob=hashlib.sha1(b"blob "+str(len(old)).encode()+b"\0"+old).hexdigest()
    tree=b"100644 fixture-mr.txt\0"+bytes.fromhex(blob);treeid=hashlib.sha1(b"tree "+str(len(tree)).encode()+b"\0"+tree).hexdigest()
    need(g["tree"]==treeid and g["index"]=="100644 "+blob+" 0\tfixture-mr.txt" and g["workingFileSha256"]==sha(old)==seed["oldSha256"] and seed["newSha256"]==sha(new) and seed["hunk"]=="@@ -1 +1 @@\n-FIXTURE_MR_OLD_LINE\n+FIXTURE_MR_NEW_HEAD_LINE\n","wrong exact Git object/index/hunk")
    need(dict(tuple(x.split(" ",1)) for x in g["refs"].splitlines())=={"refs/heads/main":base,"refs/heads/fixture/change-4":head,"refs/remotes/origin/main":base,"refs/remotes/origin/fixture/change-4":head},"wrong fixture refs")
    need(g["remotes"]=="origin\thttps://127.0.0.1/team/project.git (fetch)\norigin\thttps://127.0.0.1/team/project.git (push)","wrong private remote")
    need(r["platform"]=="windows" and r["version"]=="0.15.111" and r["packageUnchanged"] is True and p["asset"]["digest"]=="sha256:"+r["sourceAssetSha256"] and re.fullmatch("[0-9a-f]{64}",r["exeSha256"]),"wrong signed package runtime")
    frame=get("first-window-frame-after.json");need(frame["pid"]==r["pid"] and frame["hwnd"]==r["window"],"wrong actual native frame owner")
    bounds=frame["afterVisible"];r["_frame"]=[bounds[k] for k in ("left","top","right","bottom")];b=r["_frame"]
    need(all(type(x) in (int,float) and abs(x)<100000 for x in b) and b[0]<b[2] and b[1]<b[3],"wrong actual native frame")
    root=ntpath.dirname(ntpath.dirname(r["exe"]));repo=ntpath.join(root,"FixtureRepo");glab=ntpath.join(root,"fixture-bin","glab.exe")
    need(re.fullmatch(r"ge-signed-win-ui-[0-9a-f]{32}",ntpath.basename(root)) and norm(r["exe"])==norm(ntpath.join(root,"installed","gitdesktop-flowforever.exe")) and norm(g["common"])==norm(ntpath.join(repo,".git")) and r["profile"].endswith("\\io.github.flowforever.gitdesktop"),"wrong runtime root")
    gate=get("mr-network-gate.json")
    need(gate["profiles"]==["Domain","Private","Public"] and gate["systemDefaultPolicyChanged"] is False and gate["otherHostAccountsUsed"] is False and len(gate["rules"])==2 and {norm(x["path"]) for x in gate["rules"]}=={norm(r["exe"]),norm(glab)} and len({x["name"] for x in gate["rules"]})==2,"wrong active firewall scope")
    for rule in gate["rules"]:
        need(re.fullmatch(r"GE-MR-[0-9a-f]{32}",rule["name"]) and validate_deny_roster(rule["remoteAddresses"]) and rule["action"]=="Block" and rule["direction"]=="Outbound" and rule["enabled"] is True and rule["profile"]=="Any" and rule["localAddress"]==rule["protocol"]==rule["service"]=="Any","wrong exact firewall filter")
    for key,mode,n in (("localPositive","allow",1),("localNegative","deny",0)):
        x=gate[key];need(x["mode"]==mode and x["localInterfaceOnly"] is True and x["noExternalEndpoint"] is True and x["port"]==18444 and x["accepted"]==x["exactUser"]==n and (x["actualCliExit"]==0)==bool(n) and x["glabSha256"]=="419f3484420f7c0ac09923f17912f6bf817bc89149d3bc880fc95e983fbed189","wrong actual local-interface control")
    pre=get("mr-preflight.json");native=get("mr-core-native.json")
    need(pre["privateTls"] is True and pre["realCli"] is True and pre["actualAuthStatus"] is True and pre["noRealAccount"] is True and pre["requestCount"]>=3,"missing actual preflight")
    need(native["exactGit"]==g and native["head"]==head and native["base"]==base and native["hunk"]==seed["hunk"] and native["noRealAccount"] is True and native["noProviderWrite"] is True and native["baselineAdmission"] is False,"wrong Git/Forge receipt")
    journal_path=out/"mr-requests.jsonl";need(journal_path.is_file() and not journal_path.is_symlink() and journal_path.stat().st_size<16*1024*1024,"missing bounded Forge journal")
    journal=[json.loads(x,object_pairs_hook=pairs) for x in journal_path.read_text(encoding="utf-8-sig").splitlines()]
    need(journal[pre["requestCount"]:]==native["actualRequests"] and all(x["socketOwner"]["kind"]=="preflight" and x["status"]==200 for x in journal[:pre["requestCount"]]),"wrong actual journal split")
    m=protocol();path="/api/v4/projects/team%2Fproject/merge_requests/4/changes";status,response=m.respond(seed,m.HOST,"GET",path,True)
    need(status==200,"wrong exact fixture protocol");digest=sha(json.dumps(response,separators=(",",":")).encode())
    user=target=False
    for entry in native["actualRequests"]:
        ow=entry["socketOwner"];par=ow["parent"];c=ow["client"]
        need(ow["kind"]=="signed-app" and par["pid"]==r["pid"]==c["ppid"] and par["start"]==filetime(r["start"]) and c["start"]>par["start"] and c["pid"]!=par["pid"] and norm(par["exe"])==norm(r["exe"]) and norm(c["exe"])==norm(glab) and ow["server"]==["127.0.0.1",18443] and ow["peer"][0]=="127.0.0.1" and 0<ow["peer"][1]<65536,"wrong exact kernel owner")
        need(entry["host"]=="127.0.0.1" and entry["method"] in ("GET","POST") and (entry["method"]!="POST" or entry["path"]=="/api/graphql") and "/team%2fother/" not in entry["path"].lower() and "/projects/2/" not in entry["path"],"foreign or mutation Forge route")
        if entry["status"]==200 and entry["path"]=="/api/v4/user":user=True
        if entry["status"]==200 and entry["path"] in (path,"/api/v4/projects/1/merge_requests/4/changes"):need(entry["replySha256"]==digest,"wrong comparison response bytes");target=True
    need(user and target,"missing exact genuine app comparison")
    tid=lambda z:"work-tab-"+urllib.parse.quote(json.dumps(z,separators=(",",":")),safe="")
    mr=tid(["127.0.0.1","team/project",4]);repoid=tid(["repository",repo.replace("\\","/").lower()])
    for phase,expected in (("repository",repoid),("repository-mrs",repoid),("opened",mr),("changes",mr),("review",mr)):
        x=get("mr-"+phase+"-selected.json");control(x,r,"ControlType.TabItem");need(x["id"]==expected and x["selected"] is True and x["foregroundOwned"] is True and x["nativeAccessibility"] is True,"wrong selected native tab")
        screenshot(out,x["screenshot"],x["screenshotSha256"])
    phases=(("repository-mrs","Merge Requests","ControlType.TabItem","FixtureRepo"),("open",None,"ControlType.Button","FixtureRepo"),("changes","Changes (1)","ControlType.Button","Review sections"),("file","fixture-mr.txt","ControlType.TreeItem","Changed files"),("review","Review","ControlType.Button","Review sections"))
    for phase,name,role,ancestor in phases:
        loc=get("mr-"+phase+"-locator.json");act=get("mr-"+phase+"-action.json")
        need(act["witness"]==loc and act["once"] is True and act["noFallback"] is True and act["operation"]==("InvokePattern" if role=="ControlType.Button" else "SelectionItemPattern"),"wrong one-shot action")
        c=loc["control"];control(c,r,role);control(loc["ancestor"],r)
        need(c["enabled"] is True and (name is None or c["name"]==name) and loc["ancestor"]["name"]==ancestor,"wrong exact target/ancestor")
        if phase=="open":
            need(loc["mode"] in ("aggregate","distinct-leaves"),"wrong exact row mode")
            if loc["mode"]=="distinct-leaves":
                control(loc["title"],r,"ControlType.Text");control(loc["iid"],r,"ControlType.Text");need(loc["title"]["name"]=="Fixture signed MR scope" and loc["iid"]["name"] in ("!4","! 4") and loc["title"]["runtimeId"]!=loc["iid"]["runtimeId"],"wrong row leaves")
            else:need(re.fullmatch(r"Fixture signed MR scope ! ?4(?: (?:Pipeline: ?)?(?:Not available|—))?(?: (?:Author: ?)?@fixture-user Open(?: (?:Pipeline: ?)?(?:Not available|—))? 1 year ago (?:Target branch: ?)?main)?"," ".join(c["name"].split())),"wrong aggregate row")
    diff=[]
    for token in ("FIXTURE_MR_OLD_LINE","FIXTURE_MR_NEW_HEAD_LINE"):
        x=get("mr-diff-"+token+".json");control(x["witness"]["control"],r,"ControlType.Text");control(x["witness"]["ancestor"],r)
        need(x["witness"]["control"]["name"]==token and x["witness"]["ancestor"]["name"]=="Diff of fixture-mr.txt" and x["readonlyTextRole"] is True and x["noFallback"] is True,"wrong exact readonly source token")
        need(x["witness"]["control"].get("windowBounds")==r["_frame"] and x["witness"]["ancestor"].get("windowBounds")==r["_frame"],"missing exact line/group native frame witness")
        diff.append(x["witness"]);screenshot(out,x["screenshot"]["file"],x["screenshot"]["sha256"])
    need(diff[0]["control"]["runtimeId"]!=diff[1]["control"]["runtimeId"] and diff[0]["control"]["bounds"]!=diff[1]["control"]["bounds"] and diff[0]["ancestor"]==diff[1]["ancestor"],"source tokens not distinct in same exact native group")
    x=get("mr-review-head.json");control(x["witness"]["control"],r,"ControlType.Text");control(x["witness"]["ancestor"],r)
    need(x["witness"]["control"]["name"]=="Review 4 · 1 Changed files · HEAD "+head[:8] and x["noFallback"] is True,"wrong Review comparison")
    screenshot(out,x["screenshot"]["file"],x["screenshot"]["sha256"])
    exit=get("mr-exit.json");need(exit["pid"]==r["pid"] and exit["window"]==r["window"] and exit["normalRequest"]=="CloseMainWindow" and exit["exitCode"]==0 and exit["forcedTermination"] is False and exit["exactPidAbsent"] is True and exit["exactWindowAbsent"] is True and exit["ownedInstanceAbsent"] is True,"wrong normal retirement")
    cleanup=get("mr-cleanup.json");need(all(cleanup[k] is True for k in ("fixtureRemoved","profileRemoved","bundleOrInstallRemoved","noFixtureAppRunning")) and cleanup["forcedAppCleanup"] is cleanup["baselineAdmission"] is False and get("mr-network-cleanup.json")=={"ownedRulesRemoved":True,"serverExited":True,"baselineAdmission":False},"wrong owned cleanup")
    return {"scope":"actual signed Windows synthetic MR subchecks","caseAdmitted":False,"appRebuilt":False,"exactMr":True,"exactDiff":True,"exactReviewHead":True}
if __name__=="__main__":
    if sys.argv[1:]==["deny-roster"]:print(json.dumps(deny_roster()))
    elif len(sys.argv)==3 and sys.argv[1]=="verify-deny-roster":print(json.dumps(validate_deny_roster(json.loads(sys.argv[2]))))
    elif len(sys.argv)==2:print(json.dumps(verify(P(sys.argv[1])),sort_keys=True))
    else:raise ValueError("wrong exact receipt args")
