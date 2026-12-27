"""Exact #133 signed Linux core-worktree-repo candidate.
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
HEAD="bc1bf4936f4a839020cc98cd8823a6d8a0d6452a"
TREE="8c3d2a7ac142d8974cccb9c7d380ea7d7b35e7d2"
RUN=52162751001;JOB=161299409158;SCOPE_JOB=161299281800;SKIPPED={161299411518,161299411625}
ARTIFACT=17997052020;SIZE=3703396;DIGEST="09da070179bbe04e71cfa795a2f444ab692945d2ff08ab905dc1dff707d9d033"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-linux-GE-WT-001"
POLICY="signed-worktree-linux-historical-v1"
PAYLOAD="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
PRODUCER_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-linux"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["linux"]
BRANCH="test/e2e-signed-package-pilot"
CHECKS=(
"actual released GUI creates and opens exact linked Changes: FixtureLinkedAlpha",
"actual released GUI creates and opens exact linked Changes: FixtureLinkedBeta",
"actual released GUI switches exact same-name linked Changes across independent repositories")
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
    for file,key,expected in (("producer-signature-verification.json","producerSignatureProofSha256","39a0a9f22962a871e9c769dd30d06ce62ca5f054326d17d90c28e1377b7ebf61"),("producer-source-identity.json","producerSourceIdentitySha256","6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e"),("updater-signature-verification.json","consumerSignatureProofSha256","07648277792cb4ea5004b89686220770646700f6de72ac1ec2cad1934dbedd6f")):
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
def state_exact(q,head,branch):
    req(q=={"head":head,"branch":branch,"index":"100644 df967b96a579e45a18b8251732d16804b2e56a55 0\te2e-file.txt","refs":f"refs/heads/FixtureWorktree {head}\nrefs/heads/main {head}\n","status":"","file":"626173650a","stashes":[]},"wrong exact Git state")
def verify_semantics(z):
    r=parse(z.read("external-ui-report.json"));rows=r["checks"]
    req({k:v for k,v in r.items() if k!="checks"}=={"schemaVersion":1,"platform":"linux","version":"0.15.111","caseLane":"GE-WT-001","sourceSha":HEAD,"run":str(RUN),"attempt":"1","scope":"actual signed package external UI subchecks; no admission","outcome":"subchecks-passed","baselineAdmission":False},"wrong report scope")
    req(len(rows)==3 and tuple(x["check"] for x in rows)==CHECKS and all(x["caseId"]=="GE-WT-001" and x["result"]=="observed-passed-subcheck" for x in rows),"missing/duplicate report markers")
    win=parse(z.read("actual-window-identity.json"))
    # Exact signed fixture path root is also recovered from profile address.
    root=Path(win["profile"]).parents[1]
    req(re.fullmatch(r"/tmp/ge-packaged-ui\.[A-Za-z0-9]{6}",str(root)) is not None and win["exe"]==str(root/"release/squashfs-root/usr/bin/gitdesktop-flowforever") and win["exeSha256"]=="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9" and win["profile"]==str(root/"data/io.github.flowforever.gitdesktop") and win["scope"]=="actual release AppRun window","wrong actual signed process identity")
    req(type(win["pid"]) is int and win["pid"]>0 and type(win["window"]) is int and win["window"]>0,"missing actual app window")
    webpid=int(z.read("web-process-ui.txt").decode().strip());req(webpid>0 and webpid!=win["pid"],"missing actual WebKit PID")
    raw=parse(z.read("core-ax-raw-controls.json"));req(len(raw)==94,"unexpected raw AX roster")
    for obs in raw:
        n=obs["node"];req(obs["ocrFallback"] is False and n["pid"]==webpid and n["executable"]==str(root/"release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess"),"foreign/OCR AX evidence")
        shot=obs["screenshot"];req(sha(z.read(shot))==obs["screenshotSha256"],"raw screenshot mismatch");s.q.png(z,shot)
        if "nativeClick" in obs:
            x,y=obs["nativeClick"];a,b,w,hh=n["rect"];req(all(type(t) is int for t in (x,y,a,b,w,hh)) and a<=x<a+w and b<=y<b+hh,"click outside exact control")
    initial=[parse(x) for x in z.read("core-ax-post-action-git.jsonl").splitlines()]
    req(len(initial)==2,"wrong Git checkpoints")
    paths=[]
    for i,(main,linked) in enumerate((("FixtureRepo","FixtureLinkedAlpha"),("FixtureBeta","FixtureLinkedBeta"))):
        m=rows[i];d=m["details"];g=initial[i]["proof"];a,b=str(root/main),str(root/linked);head=g["expectedPrimaryHead"]
        req(re.fullmatch("[0-9a-f]{40}",head) is not None and initial[i]["kind"]=="worktree-"+linked and g["primary"]==a and g["linked"]==b and g["gitCommonDir"]==a+"/.git","wrong Git checkpoint")
        state_exact(g["primaryState"],head,"main");state_exact(g["linkedState"],head,"FixtureWorktree")
        req(sha(z.read(initial[i]["screenshot"]))==initial[i]["screenshotSha256"],"Git snapshot screenshot")
        req(all(d[k] is True for k in ("selectedExactLinkedTab","gitStateUnchangedOnOpen","cleanChanges","partialCase")) and d["primary"]==a and d["linked"]==b and d["head"]==head and d["branch"]=="FixtureWorktree" and d["gitCommonDir"]==a+"/.git","wrong linked detail")
        paths.append((a,b,head))
    req(paths[0][2]!=paths[1][2],"same HEAD fixture does not distinguish repos")
    final=rows[2]["details"]
    req(final["first"]==paths[0][1] and final["second"]==paths[1][1] and final["sameBranch"]=="FixtureWorktree" and all(final[k] is True for k in ("differentGitDirs","fourGitStatesUnchanged","selectedExactLinkedTabs","cleanChanges","partialCase")),"missing cross-repo selection or Git invariants")
    for i,row in enumerate(rows):
        req(row["binaryPath"]==win["exe"] and row["pid"]==win["pid"] and row["window"]==win["window"] and row["details"]["interaction"]=="AX-targeted native X11; no OCR","wrong report process")
        wanted=raw[:(37,74,94)[i]]
        req(row["details"]["AXObservations"]==wanted,"marker missing exact AX prefix")
    # Actual four linked landings, in order, two via exact modal options and
    # two via selected linked work-document tabs; then real scope, clean text.
    for at,end,main,linked,mode in ((27,37,"FixtureRepo","FixtureLinkedAlpha","modal"),(64,74,"FixtureBeta","FixtureLinkedBeta","modal"),(74,84,"FixtureRepo","FixtureLinkedAlpha","tab"),(84,94,"FixtureBeta","FixtureLinkedBeta","tab")):
        seg=raw[at:end];click=seg[0];target=str(root/linked);key=tab_id(target)
        req("nativeClick" in click,"missing exact native activation")
        if mode=="modal":
            n=click["node"];req(click["semanticTarget"]=="open exact linked option "+linked and n["attrs"]["computed-role"]=="option" and n["name"]=="FixtureWorktree\n"+str(root)+" /"+linked+" Active just now" and ["scroll pane",main] in n["ancestry"] and ["dialog","Worktrees"] in n["ancestry"],"wrong modal checkout")
        else:
            req(click["semanticTarget"]==key and click["node"]["attrs"]["id"]==key,"wrong linked tab click")
        selected=seg[1]["node"];req(seg[1]["semanticTarget"]==key and selected["attrs"]["id"]==key and selected["states"]["SELECTED"] is True,"wrong selected destination")
        req(seg[2]["semanticTarget"]=="Changes" and seg[2]["node"]["states"]["SELECTED"] is True,"wrong selected linked page")
        req(seg[4]["semanticTarget"]=="switch actual All files off" and seg[4]["node"]["states"]["CHECKED"] is True and "nativeClick" in seg[4] and seg[5]["semanticTarget"]=="exact changed-only scope" and seg[5]["node"]["states"]["CHECKED"] is False,"wrong actual changed-only transition")
        for ix,label in ((7,"No local changes"),(9,"Your working tree is clean.")):
            n=seg[ix]["node"];req(seg[ix]["semanticTarget"]==label and label in (n["name"],n["text"]) and ["scroll pane",linked] in n["ancestry"] and n["states"]["EDITABLE"] is False,"wrong clean linked worktree")
    return {"markers":list(CHECKS),"axObservations":len(raw),"actualLinkedSelections":4,"gitCheckpoints":2,"coreId":"core-worktree-repo","platform":"linux"}
def verify_raw(raw,prior):
    with h.open_zip(raw,SIZE,DIGEST) as z:
        req(parse(z.read("source-identity.json"))==h.ident(HEAD,TREE),"wrong reviewed source")
        verify_cryptography(z,prior)
        checks=verify_semantics(z)
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Linux core-worktree-repo candidate only","eligible":[checks]}
def audit(repo,prior_dir,get=h.old.github_get):
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(run["status"]=="completed" and run["conclusion"]=="success","signed run not fully successful")
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    jobs=h.jobs_of(get,RUN)
    scope=h.api.exact_one(jobs,"NON-ADMISSION exact signed-package pilot scope","scope job")
    h.exact_job(jobs,SCOPE_JOB,scope["name"],RUN,HEAD,("Refuse any wrong branch event or readiness profile",))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (linux / GE-WT-001)",RUN,HEAD,("Authenticate pinned prior producer raw ZIP and independently verify signed payloads again","Actual released Linux GUI with owned external AT-SPI and real pointer","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    req(len(jobs)==4 and {j["id"] for j in jobs if j["conclusion"]=="success"}=={SCOPE_JOB,JOB} and {j["id"] for j in jobs if j["conclusion"]=="skipped"}==SKIPPED,"unreviewed run jobs")
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ARTIFACT,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ARTIFACT)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (linux)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,PRODUCER_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,PRODUCER_NAME,P_DIGEST,P_ART)
    return verify_raw(get(f"actions/artifacts/{ARTIFACT}/zip"),s.prior_proof(prior_dir))
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: audit RAW_ZIP PRIOR_PROOF_DIR (offline candidate only)")
    print(json.dumps(verify_raw(Path(sys.argv[1]).read_bytes(),s.prior_proof(Path(sys.argv[2]))),sort_keys=True,indent=2))
