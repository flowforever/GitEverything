"""Exact #142 proof candidate: three signed Linux jobs, one core cell, no admission."""
import importlib.util,json,re,sys
from pathlib import Path
from urllib.parse import quote
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load("historical",HERE/"e2e-historical-scope-audit.py")
s=h.signed
req=h.req;sha=h.sha;parse=h.parse
HEAD="5943c875c79b5cbb148dac0e44f90427ba1b88d5"
TREE="a754f103f375cd5bf7d993da2b35cd2f08b3f4ff"
RUN=52169766527;SCOPE_JOB=161321893197;SKIPPED={161322036534,161322037223}
POLICY="signed-git-local-sync-linux-historical-v1"
PAYLOAD="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
PRODUCER_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-linux"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["linux"]
BRANCH="test/e2e-signed-package-pilot"
LANES={
"fetch":("GE-GIT-002",161322034749,18000630536,730101,"b53ba44d60ff847a20a98482dda495008a9236b779674dbadc4247046c68b056",54,24),
"cancel":("GE-GIT-002-conflict",161322034711,18000550542,590161,"e56e2f619cf14b64c0c45b288f2f54a6dae4c5b303b9fc6dbd155fbec5aed2f7",47,19),
"push":("GE-GIT-002-push",161322034704,17999069820,439485,"4d3c67e40d3e743247f32ccd36ccd941bbb643ba18c219d71f7363ed993f2e7b",41,14)}
CHECKS={"fetch":("actual released GUI Fetch advances exact isolated local file remote tracking ref without modifying local HEAD/index/bytes","actual released GUI fast-forward Pull reaches exact isolated remote SHA and incoming bytes"),
"cancel":("actual released GUI overlapping dirty Pull requests stash/reapply and explicit Cancel preserves all exact refs index and dirty bytes",),
"push":("actual released GUI Push advances sole isolated file-only origin/main to exact local SHA and tree without altering local state",)}
def context(run,head):
    return {"attempt":1,"dispatchScope":"dedicated-signed-package-nonadmission",
      "head":head,"profile":"daily","ref":"refs/heads/"+BRANCH,"run":run,"source":head}
def tab_id(path):
    return "work-tab-"+quote(json.dumps(["repository",path],separators=(",",":")),safe="~!*'()")
def verify_cryptography(z,prior):
    prev=parse(z.read("producer-signature-verification.json"));cur=parse(z.read("updater-signature-verification.json"))
    p=parse(z.read("producer-artifact-provenance.json"));t=parse(z.read("transfer-manifest.json"))
    req(p["context"]==context(RUN,HEAD) and p["tree"]==TREE and p["platform"]=="linux" and p["producerContext"]==context(s.RUN,s.HEAD) and p["producerTree"]==s.TREE,"wrong current/producer distinct identity")
    req(p["reusePolicy"]=="immutable-published-release-prior-producer-v1" and p["consumerSignatureReverified"] is True and p["caseResultsReused"] is False,"cached case/unsigned payload")
    pp=p["producer"];req((pp["jobId"],pp["artifactId"],pp["metadataSize"],pp["sha256"],pp["conclusion"],pp["name"])==(P_JOB,P_ART,P_SIZE,P_DIGEST,"success",PRODUCER_NAME),"wrong immutable producer")
    req(sha(z.read("transfer-manifest.json"))==p["manifestSha256"]=="3c8d3e97787a33aa7d809311e8c3fff9f618caa8c6f60e7ea996d10cd45e7933" and t["context"]==p["producerContext"] and t["tree"]==s.TREE and t["producerJobId"]==P_JOB,"transfer pin")
    for file,key,expected in (("producer-signature-verification.json","producerSignatureProofSha256","39a0a9f22962a871e9c769dd30d06ce62ca5f054326d17d90c28e1377b7ebf61"),("producer-source-identity.json","producerSourceIdentitySha256","6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e"),("updater-signature-verification.json","consumerSignatureProofSha256","0dc474835775c839cd7078bfc466433b9d7f64d7a64340c36c98d79ce0c4bfed")):
        req(sha(z.read(file))==p[key]==expected,"exact nested proof digest")
    for proof,run,head,tree in ((prev,s.RUN,s.HEAD,s.TREE),(cur,RUN,HEAD,TREE)):
        req(proof["sourceIdentity"]==h.ident(head,tree) and proof["githubRunId"]==str(run) and proof["githubRunAttempt"]==1 and proof["sourceSha"]==head and proof["sourceTree"]==tree,"signature proof source")
        req(proof["platformsVerified"]==["linux"] and proof["platform"]=="linux" and proof["outcome"]=="subchecks-passed" and proof["caseAdmitted"] is False and proof["osCodeSigningVerified"] is False and proof["updaterInstallVerified"] is False and proof["physicalVerified"] is False,"signature proof scope")
        for k in ("keyId","keySha256","keyProvenance"):req(proof[k]==prior[k],"key provenance mismatch")
        req(len(proof["releases"])==len(prior["releases"])==2,"signature release count")
        for g,past in zip(proof["releases"],prior["releases"]):
            req(g=={**past,"assets":[f for f in past["assets"] if f["platform"]=="linux"]},"independent cryptographic prior differs")
    req(parse(z.read("core-ax-package.json"))=={"version":"0.15.111","sha256":PAYLOAD,"signatureVerified":True,"source":h.B,"tree":h.BT},"executed release binding")
    e=parse(z.read("executed-package.json"));req(e["version"]=="0.15.111" and e["asset"]=={"name":"GitDesktop-Flowforever-linux-x86_64.AppImage","bytes":106289656,"digest":"sha256:"+PAYLOAD},"wrong executed payload")
def git_object_id(kind,payload):
    import hashlib
    return hashlib.sha1(kind.encode()+b" "+str(len(payload)).encode()+b"\0"+payload).hexdigest()
def digest_shot(z,row,key="screenshotSha256"):
    req(sha(z.read(row["screenshot"]))==row[key],"screenshot digest")
    s.q.png(z,row["screenshot"])

def lines(z,name,kinds,scope):
    rows=[parse(x) for x in z.read(name).splitlines()]
    req(tuple(x["kind"] for x in rows)==kinds,"missing or duplicate checkpoints")
    for row in rows:
        req(set(row)=={"kind","proof","screenshot","screenshotSha256","scope"} and row["scope"]==scope,"wrong checkpoint scope")
        digest_shot(z,row)
    return [r["proof"] for r in rows]

def refs(head,tracking,alias=False):
    return f"refs/heads/main {head}\n"+(f"refs/remotes/origin/HEAD {tracking}\n" if alias else "")+f"refs/remotes/origin/main {tracking}\n"

def bare(head):return f"refs/heads/main {head}\n"
def valid_sha(x):return isinstance(x,str) and re.fullmatch("[0-9a-f]{40}",x) is not None
def idx(data,name="e2e-file.txt"):return "100644 "+git_object_id("blob",data)+" 0\t"+name
def state(head,tracking,file,dirty=False,alias=False,extra=""):
    return {"head":head,"branch":"main","index":idx(b"base\n" if dirty else file)+extra,
        "refs":refs(head,tracking,alias),"status":"M e2e-file.txt" if dirty else "",
        "file":file.hex(),"stashes":[]}

def verify_git(z,lane,details,root):
    base=b"base\n";changed=b"base\nchanged\n"
    if lane in ("fetch","cancel"):
        kind="fetch-unverified" if lane=="fetch" else "dirty-fetch-unverified"
        ob,=lines(z,"core-ax-unverified-git.jsonl",(kind,),"bounded synthetic Git observation before oracle; no verdict inferred")
        old,new=ob["oldTracking"],ob["newTracking"]
        req(valid_sha(old) and valid_sha(new) and old!=new,"wrong exact incoming SHA")
        dirty=lane=="cancel";file=changed if dirty else base
        before=state(old,old,file,dirty);after=state(old,new,file,dirty,True)
        req(ob=={"before":before,"after":after,"oldTracking":old,"newTracking":new,"beforeOriginHeadTarget":None,"afterOriginHeadTarget":"refs/remotes/origin/main","bareBefore":bare(new),"bareAfter":bare(new)},"wrong exact Fetch origin/HEAD/local or remote state")
        if dirty:
            ck,=lines(z,"core-ax-post-action-git.jsonl",("dirty-pull-cancel",),"independent Git oracle passed; UI confirmation still required")
            req(ck=={"before":after,"after":after,"bareRefs":bare(new)} and details[0]["local"]==old and details[0]["remote"]==new,"dirty Pull cancelled state differs")
        else:
            ck,pull=lines(z,"core-ax-post-action-git.jsonl",("fetch","pull"),"independent Git oracle passed; UI confirmation still required")
            req(ck=={"before":before,"after":after,"bareRefs":bare(new),"remote":new},"Fetch checkpoint differs")
            want=state(new,new,base,False,True,"\n"+idx(b"synthetic remote incoming\n","incoming.txt"))
            req(pull=={"after":want,"bareRefs":bare(new),"remote":new},"Pull retained wrong SHA/index/blob/refs")
            req(details[0]["old"]==old and details[0]["new"]==new and details[0]["remote"]==(root/"FixtureRemote.git").as_uri() and details[1]["head"]==new,"wrong Fetch/Pull marker identity")
    else:
        req("core-ax-unverified-git.jsonl" not in z.namelist(),"unexpected Push observation")
        ck,=lines(z,"core-ax-post-action-git.jsonl",("push",),"independent Git oracle passed; UI confirmation still required")
        old,new=details[0]["oldRemote"],details[0]["newRemote"]
        req(valid_sha(old) and valid_sha(new) and old!=new,"wrong sole remote target")
        req(ck=={"before":state(new,old,changed),"after":state(new,new,changed),"bareBefore":bare(old),"bareAfter":bare(new)},"wrong exact Push refs/index/local bytes")

def verify_semantics(z,lane):
    case,job,artifact,size,digest,count,ax_count=LANES[lane]
    r=parse(z.read("external-ui-report.json"));rows=r["checks"]
    req({k:v for k,v in r.items() if k!="checks"}=={"schemaVersion":1,"platform":"linux","version":"0.15.111","caseLane":case,"sourceSha":HEAD,"run":str(RUN),"attempt":"1","scope":"actual signed package external UI subchecks; no admission","outcome":"subchecks-passed","baselineAdmission":False},"wrong report scope")
    req(tuple(x["check"] for x in rows)==CHECKS[lane] and all(x["caseId"]=="GE-GIT-002" and x["result"]=="observed-passed-subcheck" for x in rows),"missing/duplicate report markers")
    win=parse(z.read("actual-window-identity.json"));root=Path(win["profile"]).parents[1]
    req(re.fullmatch(r"/tmp/ge-packaged-ui\.[A-Za-z0-9]{6}",str(root)) is not None and win["exe"]==str(root/"release/squashfs-root/usr/bin/gitdesktop-flowforever") and win["exeSha256"]=="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9" and win["profile"]==str(root/"data/io.github.flowforever.gitdesktop") and win["scope"]=="actual release AppRun window","wrong actual signed process")
    req(type(win["pid"]) is int and win["pid"]>0 and type(win["window"]) is int and win["window"]>0,"wrong native window")
    webpid=int(z.read("web-process-ui.txt").decode().strip());req(webpid>0 and webpid!=win["pid"],"wrong WebKit PID")
    raw=parse(z.read("core-ax-raw-controls.json"));req(len(raw)==ax_count,"unexpected AX roster")
    for obs in raw:
        n=obs["node"];req(obs["ocrFallback"] is False and n["pid"]==webpid and n["executable"]==str(root/"release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess"),"wrong native AX process")
        digest_shot(z,obs)
        if "nativeClick" in obs:
            x,y=obs["nativeClick"];a,b,w,hh=n["rect"];req(all(type(t) is int for t in (x,y,a,b,w,hh)) and a<=x<a+w and b<=y<b+hh and all(n["states"][k] is True for k in ("VISIBLE","SHOWING","ENABLED","SENSITIVE")),"wrong actual click")
    key=tab_id(str(root/"FixtureRepo"))
    req(raw[7]["semanticTarget"]=="repo-grid-"+quote(str(root/"FixtureRepo"),safe="~!*'()") and "nativeClick" in raw[7],"wrong owned repo card")
    for i in (8,9,11)+({"fetch":(13,15,20,22),"cancel":(13,),"push":()}[lane]):
        n=raw[i]["node"];req(raw[i]["semanticTarget"]==key and n["attrs"]["id"]==key and n["states"]["SELECTED"] is True,"wrong exact selected repository")
    req(raw[10]["semanticTarget"]=="Changes" and raw[10]["node"]["states"]["SELECTED"] is True,"wrong selected Changes")
    clicks=[i for i,x in enumerate(raw) if "nativeClick" in x]
    req(clicks=={"fetch":[1,7,12,14,18],"cancel":[1,7,12,14,17],"push":[1,7,12,13]}[lane],"wrong click roster")
    if lane=="push":
        a,b=raw[12],raw[13];n=b["node"]
        req(a["semanticTarget"]=="exact signed sync Repository tools" and a["node"]["name"]=="Repository tools" and b["semanticTarget"]=="exact signed sync Push 1" and n["name"]=="Push" and n["role"]=="menu item" and n["description"]=="" and n["attrs"]["computed-role"]=="menuitem" and n["attrs"]["keyshortcuts"]=="Control+P" and n["ancestry"][-2:]==[["menu","Repository tools"],["panel","Sync"]] and ["scroll pane","FixtureRepo"] in n["ancestry"],"wrong actual Push owned menu")
    else:
        for i,target,name in ((12,"Fetch","Fetch"),(14,"Pull 1","Pull — 1 commit to pull from origin/main")):
            n=raw[i]["node"];req(raw[i]["semanticTarget"]=="exact signed sync "+target and n["name"]==name and n["attrs"]["computed-role"]=="button" and ["panel","Sync actions"] in n["ancestry"] and ["scroll pane","FixtureRepo"] in n["ancestry"],"wrong exact sync native action")
        if lane=="cancel":
            for i,name in ((15,"Stash your changes and pull?"),(16,"Stash and reapply"),(17,"Cancel"),(18,"Stage all")):
                req(raw[i]["semanticTarget"]==name and raw[i]["node"]["name"]==name,"wrong dirty cancellation dialog")
            req(raw[15]["node"]["attrs"]["computed-role"]=="dialog" and all(["dialog","Stash your changes and pull?"] in raw[i]["node"]["ancestry"] for i in (16,17)),"wrong owned dirty dialog")
        else:
            for i,checked in ((17,True),(18,True),(19,False)):
                n=raw[i]["node"];req(n["name"]=="All files" and n["attrs"]["computed-role"]=="switch" and n["states"]["CHECKED"] is checked,"wrong changed-only scope")
            for i,label in ((21,"No local changes"),(23,"Your working tree is clean.")):
                n=raw[i]["node"];req(raw[i]["semanticTarget"]==label and label in (n["name"],n["text"]) and ["scroll pane","FixtureRepo"] in n["ancestry"],"wrong actual clean state")
    for i,row in enumerate(rows):
        d=row["details"];req(row["binaryPath"]==win["exe"] and row["pid"]==win["pid"] and row["window"]==win["window"] and d["interaction"]=="AX-targeted native X11; no OCR" and d["partialCase"] is True,"wrong marker process/scope")
        req(d["AXObservations"]==raw[:({"fetch":(13,24),"cancel":(19,),"push":(14,)}[lane][i])],"marker missing actual AX prefix")
    verify_git(z,lane,[x["details"] for x in rows],root)
    return {"lane":case,"job":job,"artifact":artifact,"sha256":digest,"markers":list(CHECKS[lane]),"axObservations":ax_count,"nativeClicks":len(clicks)}

def verify_raw(raws,prior):
    req(set(raws)==set(LANES),"all three exact signed lanes required")
    checks=[]
    for label,(_,_,_,size,digest,count,_) in LANES.items():
        with h.open_zip(raws[label],size,digest) as z:
            req(len(z.namelist())==count and parse(z.read("source-identity.json"))==h.ident(HEAD,TREE),"wrong source or raw membership")
            verify_cryptography(z,prior);checks.append(verify_semantics(z,label))
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Linux core-git-local-sync candidate only; no offline/recovery claim","eligible":[{"coreId":"core-git-local-sync","platform":"linux","lanes":checks}]}

def audit(repo,prior_dir,get=h.old.github_get):
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(run["status"]=="completed" and run["conclusion"]=="success","wrong run completion")
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    jobs=h.jobs_of(get,RUN);scope=h.api.exact_one(jobs,"NON-ADMISSION exact signed-package pilot scope","scope job")
    h.exact_job(jobs,SCOPE_JOB,scope["name"],RUN,HEAD,("Refuse any wrong branch event or readiness profile",))
    req(len(jobs)==6 and {j["id"] for j in jobs if j["conclusion"]=="success"}=={SCOPE_JOB}|{v[1] for v in LANES.values()} and {j["id"] for j in jobs if j["conclusion"]=="skipped"}==SKIPPED and all(j["status"]=="completed" for j in jobs),"wrong exact scoped jobs")
    arts=h.arts_of(get,RUN);req({v["id"] for v in arts}=={v[2] for v in LANES.values()},"wrong exact raw roster")
    for case,job,artifact,size,digest,*_ in LANES.values():
        name=f"nonadmission-signed-package-ui-{RUN}-attempt-1-linux-{case}"
        h.exact_job(jobs,job,f"NON-ADMISSION released package (linux / {case})",RUN,HEAD,("Authenticate pinned prior producer raw ZIP and independently verify signed payloads again","Actual released Linux GUI with owned external AT-SPI and real pointer","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
        h.exact_artifact(get,arts,RUN,HEAD,artifact,name,size,digest);h.upload_log(get,job,name,digest,artifact)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (linux)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,PRODUCER_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,PRODUCER_NAME,P_DIGEST,P_ART)
    return verify_raw({k:get(f"actions/artifacts/{v[2]}/zip") for k,v in LANES.items()},s.prior_proof(prior_dir))

if __name__=="__main__":
    req(len(sys.argv)==5,"usage: audit FETCH_ZIP CANCEL_ZIP PUSH_ZIP PRIOR_PROOF_DIR (offline candidate only)")
    print(json.dumps(verify_raw({k:Path(v).read_bytes() for k,v in zip(LANES,sys.argv[1:4])},s.prior_proof(Path(sys.argv[4]))),sort_keys=True,indent=2))
