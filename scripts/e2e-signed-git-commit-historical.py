"""Exact #70 signed Linux core-git-index-commit candidate.
No ledger mutation or generic pilot admission. The actual protected PR audit
must authenticate run/job/upload/producer/source and regenerate this proof.
"""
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
HEAD="8a01b3cc47e1ea9939a5ce00bca1386716981f93"
TREE="2c8973c5471bb6357319dffaa8c854462fe22e6a"
RUN=52118247195;JOB=161156972778;SCOPE_JOB=161156815970;FAILED={161156972685,161156972687,161156972703,161156972765}
ARTIFACT=17979273645;SIZE=1061927;DIGEST="d699b38fa69049103c7518308cfc5f6364e05975b46017c8eedfd5fcfec0f51a"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-linux-GE-GIT-001"
POLICY="signed-git-index-commit-linux-historical-v1"
PAYLOAD="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
PRODUCER_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-linux"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["linux"]
BRANCH="test/e2e-signed-package-pilot"
CHECKS=(
"actual released GUI Stage all with one exact modified file updates index only",
"actual released GUI Unstage restores exact original index and preserves dirty file/HEAD",
"actual released GUI Commit exact parent, message, staged object, sole path, clean index and working bytes")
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
    for file,key,expected in (("producer-signature-verification.json","producerSignatureProofSha256","39a0a9f22962a871e9c769dd30d06ce62ca5f054326d17d90c28e1377b7ebf61"),("producer-source-identity.json","producerSourceIdentitySha256","6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e"),("updater-signature-verification.json","consumerSignatureProofSha256","9c34ac4bf4383bafdec86c6e11d451cb4f14dbfe904d45b29637ddac3523c204")):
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
def verify_semantics(z):
    r=parse(z.read("external-ui-report.json"));rows=r["checks"]
    req({k:v for k,v in r.items() if k!="checks"}=={"schemaVersion":1,"platform":"linux","version":"0.15.111","caseLane":"GE-GIT-001","sourceSha":HEAD,"run":str(RUN),"attempt":"1","scope":"actual signed package external UI subchecks; no admission","outcome":"subchecks-passed","baselineAdmission":False},"wrong report scope")
    req(len(rows)==3 and tuple(x["check"] for x in rows)==CHECKS and all(x["caseId"]=="GE-GIT-001" and x["result"]=="observed-passed-subcheck" for x in rows),"missing/duplicate report markers")
    win=parse(z.read("actual-window-identity.json"));root=Path(win["profile"]).parents[1]
    req(re.fullmatch(r"/tmp/ge-packaged-ui\.[A-Za-z0-9]{6}",str(root)) is not None and win["exe"]==str(root/"release/squashfs-root/usr/bin/gitdesktop-flowforever") and win["exeSha256"]=="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9" and win["profile"]==str(root/"data/io.github.flowforever.gitdesktop") and win["scope"]=="actual release AppRun window","wrong actual signed process identity")
    req(type(win["pid"]) is int and win["pid"]>0 and type(win["window"]) is int and win["window"]>0,"missing actual app window")
    webpid=int(z.read("web-process-ui.txt").decode().strip());req(webpid>0 and webpid!=win["pid"],"missing actual WebKit PID")
    raw=parse(z.read("core-ax-raw-controls.json"));req(len(raw)==32,"unexpected raw AX roster")
    for obs in raw:
        n=obs["node"];req(obs["ocrFallback"] is False and n["pid"]==webpid and n["executable"]==str(root/"release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess"),"foreign/OCR AX evidence")
        shot=obs["screenshot"];req(sha(z.read(shot))==obs["screenshotSha256"],"raw screenshot mismatch");s.q.png(z,shot)
        if "nativeClick" in obs:
            x,y=obs["nativeClick"];a,b,w,hh=n["rect"];req(all(type(t) is int for t in (x,y,a,b,w,hh)) and a<=x<a+w and b<=y<b+hh,"click outside exact control")
    oldblob=git_object_id("blob",b"base\n");newblob=git_object_id("blob",b"base\nchanged\n")
    oldindex="100644 "+oldblob+" 0\te2e-file.txt";newindex="100644 "+newblob+" 0\te2e-file.txt"
    tree=git_object_id("tree",b"100644 e2e-file.txt\0"+bytes.fromhex(newblob))
    stage,unstage,commit=[x["details"] for x in rows]
    old=stage["head"];new=commit["newHead"]
    req(all(re.fullmatch("[0-9a-f]{40}",v) for v in (old,new)) and old!=new,"wrong old/new commits")
    req(stage["index"]==newindex and stage["refsUnchanged"] is True and stage["workingBytesUnchanged"] is True,"wrong Stage Git oracle")
    req(unstage["head"]==old and unstage["index"]==oldindex and unstage["workingBytesUnchanged"] is True,"wrong Unstage Git oracle")
    req(commit["oldHead"]==old and commit["tree"]==tree and commit["stagedIndex"]==newindex and commit["commitMessage"]=="Released GUI commit fixture" and commit["singleCommit"] is True and commit["workingBytesUnchanged"] is True,"wrong Commit Git oracle")
    checkpoint,=[parse(x) for x in z.read("core-ax-post-action-git.jsonl").splitlines()]
    q=checkpoint["proof"]
    req(checkpoint["kind"]=="commit" and q=={"oldHead":old,"newHead":new,"tree":"100644 blob "+newblob+"\te2e-file.txt","index":newindex,"status":"","commitMessage":"Released GUI commit fixture","state":{"head":new,"branch":"main","index":newindex,"refs":"refs/heads/main "+new+"\n","status":"","file":b"base\nchanged\n".hex(),"stashes":[]}},"wrong independent post-commit checkpoint")
    req(sha(z.read(checkpoint["screenshot"]))==checkpoint["screenshotSha256"],"wrong checkpoint screenshot");s.q.png(z,checkpoint["screenshot"])
    for i,row in enumerate(rows):
        req(row["binaryPath"]==win["exe"] and row["pid"]==win["pid"] and row["window"]==win["window"] and row["details"]["interaction"]=="AX-targeted native X11; no OCR","wrong report process")
        req(row["details"]["AXObservations"]==raw[:(15,18,32)[i]],"marker missing exact AX prefix")
    key=tab_id(str(root/"FixtureRepo"))
    req(raw[7]["semanticTarget"]=="repo-grid-"+quote(str(root/"FixtureRepo"),safe="~!*'()") and "nativeClick" in raw[7],"wrong exact repo card interaction")
    for i in (8,9,12,15,18,20,26,28,30):
        n=raw[i]["node"];req(raw[i]["semanticTarget"]==key and n["attrs"]["id"]==key and n["states"]["SELECTED"] is True,"wrong selected exact repository")
    req(raw[10]["semanticTarget"]=="Changes" and raw[10]["node"]["states"]["SELECTED"] is True,"wrong actual Changes")
    for ix,name in ((13,"Stage all"),(16,"Unstage all"),(19,"Stage all"),(27,"Commit (1) to main")):
        o=raw[ix];n=o["node"];req(o["semanticTarget"]==name and n["name"]==name and n["attrs"]["computed-role"]=="button" and n["states"]["ENABLED"] is True and "nativeClick" in o and ["scroll pane","FixtureRepo"] in n["ancestry"],"wrong actual Stage/Unstage/Commit action")
    title=raw[24]["node"];req(raw[24]["semanticTarget"]=="Commit title" and title["text"]==commit["commitMessage"] and title["states"]["FOCUSED"] is True and title["states"]["EDITABLE"] is True and ["landmark","Commit form"] in title["ancestry"],"wrong actual commit title")
    for ix,label in ((29,"No local changes"),(31,"Your working tree is clean.")):
        n=raw[ix]["node"];req(raw[ix]["semanticTarget"]==label and label in (n["name"],n["text"]) and ["scroll pane","FixtureRepo"] in n["ancestry"] and n["states"]["EDITABLE"] is False,"wrong clean working tree")
    return {"markers":list(CHECKS),"axObservations":len(raw),"actualStageUnstageCommitClicks":4,"gitCheckpoints":1,"coreId":"core-git-index-commit","platform":"linux"}
def verify_raw(raw,prior):
    with h.open_zip(raw,SIZE,DIGEST) as z:
        req(parse(z.read("source-identity.json"))==h.ident(HEAD,TREE),"wrong reviewed source")
        verify_cryptography(z,prior)
        checks=verify_semantics(z)
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Linux core-git-index-commit candidate only","eligible":[checks]}
def audit(repo,prior_dir,get=h.old.github_get):
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(run["status"]=="completed" and run["conclusion"]=="failure","unexpected historical multi-lane result")
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    jobs=h.jobs_of(get,RUN)
    scope=h.api.exact_one(jobs,"NON-ADMISSION exact signed-package pilot scope","scope job")
    h.exact_job(jobs,SCOPE_JOB,scope["name"],RUN,HEAD,("Refuse any wrong branch event or readiness profile",))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (linux / GE-GIT-001)",RUN,HEAD,("Authenticate pinned prior producer raw ZIP and independently verify signed payloads again","Actual released Linux GUI with owned external AT-SPI and real pointer","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    req(len(jobs)==6 and {j["id"] for j in jobs if j["conclusion"]=="success"}=={SCOPE_JOB,JOB} and {j["id"] for j in jobs if j["conclusion"]=="failure"}==FAILED and all(j["status"]=="completed" for j in jobs),"unreviewed run jobs")
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ARTIFACT,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ARTIFACT)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (linux)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,PRODUCER_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,PRODUCER_NAME,P_DIGEST,P_ART)
    return verify_raw(get(f"actions/artifacts/{ARTIFACT}/zip"),s.prior_proof(prior_dir))
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: audit RAW_ZIP PRIOR_PROOF_DIR (offline candidate only)")
    print(json.dumps(verify_raw(Path(sys.argv[1]).read_bytes(),s.prior_proof(Path(sys.argv[2]))),sort_keys=True,indent=2))
