"""Fixed #156 signed Linux portable delivery candidate, not admission.

Exact historical consumer and prior signed producer authenticated by the
separate protected read-only PR audit. No portable proof is an OS installer,
FUSE, physical, or generic pilot success claim.
"""
import importlib.util,json,re,struct,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
spec=importlib.util.spec_from_file_location("historical",HERE/"e2e-historical-scope-audit.py")
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
s=h.signed
req=h.req;sha=h.sha;parse=h.parse
HEAD="8ea4d7bfbbf4f38ef1d106ebaae4dcde44c4a079"
TREE="3407a32c214802de4619c8fa01d12e28ce7920e1"
RUN=52182979874;JOB=161364735245;SCOPE_JOB=161364580211;SKIPPED={161364737671,161364737826}
ARTIFACT=18004717694;SIZE=195967;DIGEST="141943eb46c4957a2ea066b6f117f6b492e5b822f1a38023e4c0133b24c39af7"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-linux-portable-delivery"
POLICY="signed-portable-linux-delivery-historical-v1"
CORE_ID="delivery-install-launch-remove"
PAYLOAD="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
EXE_SHA="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9"
PRODUCER_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-linux"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["linux"]
BRANCH="test/e2e-signed-package-pilot"
MEMBERS={
"0001-core-ax-observation.png","0002-core-ax-observation.png","0003-core-ax-observation.png","0004-core-ax-observation.png","0005-core-ax-observation.png","0006-core-ax-observation.png","0007-portable-before-close.png",
"actual-app.log","actual-window-identity.json","container-image.txt","download.json","executed-package.json","external-checks.jsonl","external-ui-report.json","extract-ui.log","portable-before.json","portable-close-request.json","portable-normal-exit.json","portable-removal.json","producer-artifact-provenance.json","producer-signature-verification.json","producer-source-identity.json","source-identity.json","startup/0001-core-ax-observation.png","startup/ready.json","transfer-manifest.json","updater-signature-verification.json","web-process-ui.txt","window-manager.log"}
CHECKS=(
"actual signed 0.15.111 extracted portable AppImage launches real owned WebKit window",
"actual signed Linux portable AppImage exits normally from owned foreground native window",
"actual private portable AppImage and extraction removed after clean exit; no registration present")
REG={"data/applications":[],"home/.local/share/applications":[],"config/autostart":[],"home/.config/autostart":[]}
ASSET={"name":"GitDesktop-Flowforever-linux-x86_64.AppImage","bytes":106289656,"digest":"sha256:"+PAYLOAD}
PACKAGE={"version":"0.15.111","sha256":PAYLOAD,"signatureVerified":True,"source":h.B,"tree":h.BT}
def context(run,head):
    return {"attempt":1,"dispatchScope":"dedicated-signed-package-nonadmission","head":head,"profile":"daily","ref":"refs/heads/"+BRANCH,"run":run,"source":head}
def verify_cryptography(z,prior):
    prev=parse(z.read("producer-signature-verification.json"));cur=parse(z.read("updater-signature-verification.json"))
    p=parse(z.read("producer-artifact-provenance.json"));t=parse(z.read("transfer-manifest.json"))
    req(p["context"]==context(RUN,HEAD) and p["tree"]==TREE and p["platform"]=="linux" and p["producerContext"]==context(s.RUN,s.HEAD) and p["producerTree"]==s.TREE,"wrong exact current/producer")
    req(p["reusePolicy"]=="immutable-published-release-prior-producer-v1" and p["consumerSignatureReverified"] is True and p["caseResultsReused"] is False,"cached result/unsigned package")
    pp=p["producer"];req((pp["jobId"],pp["artifactId"],pp["metadataSize"],pp["sha256"],pp["conclusion"],pp["name"])==(P_JOB,P_ART,P_SIZE,P_DIGEST,"success",PRODUCER_NAME),"wrong immutable producer")
    req(sha(z.read("transfer-manifest.json"))==p["manifestSha256"]=="3c8d3e97787a33aa7d809311e8c3fff9f618caa8c6f60e7ea996d10cd45e7933" and t["context"]==p["producerContext"] and t["tree"]==s.TREE and t["producerJobId"]==P_JOB,"transfer pin")
    for file,key,expected in (("producer-signature-verification.json","producerSignatureProofSha256","39a0a9f22962a871e9c769dd30d06ce62ca5f054326d17d90c28e1377b7ebf61"),("producer-source-identity.json","producerSourceIdentitySha256","6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e"),("updater-signature-verification.json","consumerSignatureProofSha256","e6ef34fd76b9f7d2cce7d7d9ec313be4d202c1a727a9be45ce2bd35b01c9b42a")):
        req(sha(z.read(file))==p[key]==expected,"nested proof digest")
    for proof,run,head,tree in ((prev,s.RUN,s.HEAD,s.TREE),(cur,RUN,HEAD,TREE)):
        req(proof["sourceIdentity"]==h.ident(head,tree) and proof["githubRunId"]==str(run) and proof["githubRunAttempt"]==1 and proof["sourceSha"]==head and proof["sourceTree"]==tree,"signature source")
        req(proof["platformsVerified"]==["linux"] and proof["platform"]=="linux" and proof["outcome"]=="subchecks-passed" and all(proof[k] is False for k in ("caseAdmitted","osCodeSigningVerified","updaterInstallVerified","physicalVerified","installExecuted")),"signature scope")
        for k in ("keyId","keySha256","keyProvenance"):req(proof[k]==prior[k],"key provenance")
        req(len(proof["releases"])==len(prior["releases"])==2,"signature release count")
        for g,past in zip(proof["releases"],prior["releases"]):
            req(g=={**past,"assets":[f for f in past["assets"] if f["platform"]=="linux"]},"independent cryptographic prior differs")
    req(parse(z.read("producer-source-identity.json"))==h.ident(s.HEAD,s.TREE),"wrong retained producer source")
    d=parse(z.read("download.json"));req(d["platform"]=="linux" and len(d["releases"])==2,"download scope")
    assets=[a for r in d["releases"] if r["version"]=="0.15.111" and r["commit"]==h.B and r["buildIdentityVerified"] is True for a in r["assets"] if a["name"]==ASSET["name"]]
    req(assets==[ASSET],"wrong exact downloaded signed AppImage")
    req(parse(z.read("executed-package.json"))=={"version":"0.15.111","asset":ASSET,"scope":"actual extracted signed release, no FUSE or install claim"},"wrong exact executed signed portable payload")
def shot(z,name,digest,width=1280,height=800):
    b=z.read(name);req(len(b)>100 and b[:8]==b"\x89PNG\r\n\x1a\n" and b[12:16]==b"IHDR" and struct.unpack(">II",b[16:24])==(width,height) and sha(b)==digest,"wrong actual screenshot")
def verify_semantics(z):
    r=lambda name:parse(z.read(name))
    before=r("portable-before.json");root=before["root"]
    req(re.fullmatch(r"/tmp/ge-packaged-ui\.[A-Za-z0-9]{6}",root) is not None and before["profile"]==root+"/data/io.github.flowforever.gitdesktop" and before["registration"]==REG,"wrong isolated profile/registration")
    git=before["git"];head=git["head"]
    req(re.fullmatch(r"[0-9a-f]{40}\n",head) and git=={"head":head,"branch":"main\n","refs":"refs/heads/main "+head,"status":"","index":"","remote":"","stash":""},"wrong synthetic Git before")
    ident=r("actual-window-identity.json");closing=r("portable-close-request.json");normal=r("portable-normal-exit.json");remove=r("portable-removal.json")
    pid=closing["pid"];window=closing["window"];exe=root+"/release/squashfs-root/usr/bin/gitdesktop-flowforever"
    req(type(pid) is int and pid>1 and closing["pgid"]==pid and type(window) is int and window>0 and closing["exe"]==exe and closing["exeSha256"]==EXE_SHA and re.fullmatch("[1-9][0-9]*",closing["processStart"]),"wrong actual exact wait process")
    req(ident=={"pid":pid,"window":window,"exe":exe,"exeSha256":EXE_SHA,"profile":before["profile"],"scope":"actual release AppRun window"},"window runtime identity")
    req(closing["nativeClose"]=="Alt+F4" and closing["forcedTermination"] is False and closing["package"]==PACKAGE,"not genuine normal close from exact signed payload")
    req(normal=={"closing":closing,"waitStatus":0,"pidAbsent":True,"processGroupAbsent":True,"windowAbsent":True,"displayGeometryAfter":"1440 900","gitUnchanged":True,"registrationUnchanged":True} and type(normal["waitStatus"]) is int and all(normal[k] is True for k in ("pidAbsent","processGroupAbsent","windowAbsent","gitUnchanged","registrationUnchanged")),"normal exit/owned process/X11/Git proof")
    expected_removal={"privatePackageRemoved":True,"privateExtractionRemoved":True,"originalReadOnlyAssetUnchanged":True,"registrationBefore":REG,"registrationAfter":REG,"noPrivateRegistrationPresent":True,"portableRuntimeOnly":True,"gitUnchanged":True}
    req(remove==expected_removal and all(remove[k] is True for k in expected_removal if type(expected_removal[k]) is bool),"private portable removal/registration/Git proof")
    web=closing["webProcesses"];req(len(web)==1 and type(web[0]["pid"]) is int and web[0]["pid"]>1 and web[0]["pid"]!=pid and web[0]["exe"]==root+"/release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess" and z.read("web-process-ui.txt").decode().strip()==str(web[0]["pid"]),"owned WebKit subprocess")
    req(closing["observation"]=={"screenshot":"0007-portable-before-close.png","sha256":"16b42e58688d7294de6aef005f3d3f6a4a66621a5c3c491dffd615744409a80c","width":1280,"height":800},"exact foreground before close screenshot")
    shot(z,closing["observation"]["screenshot"],closing["observation"]["sha256"])
    ax=closing["AXObservations"];targets=["work-tab-repositories"]*3+["Open repository","All worktrees","Local repositories"]
    req([a["semanticTarget"] for a in ax]==targets and len(ax)==6,"exact AX readiness/click/destination count")
    for i,a in enumerate(ax):
        n=a["node"];req(a["ocrFallback"] is False and n["pid"]==web[0]["pid"] and n["executable"]==web[0]["exe"] and n["attrs"]["toolkit"]=="WebKitGTK","wrong owned AX/OCR fallback")
        req(all(n["states"][k] is True for k in ("SHOWING","VISIBLE","ENABLED","SENSITIVE")) and n["states"]["DEFUNCT"] is False and ["frame","GitEverything"] in n["ancestry"],"not actual visible app control")
        x,y,w,hh=n["rect"];req(all(type(v) is int for v in n["rect"]) and w>0 and hh>0 and 0<=x<x+w<=1280 and 0<=y<y+hh<=800,"wrong owned control geometry")
        if i<3:req(n["name"]=="Repositories" and n["role"]=="page tab" and n["attrs"]["id"]=="work-tab-repositories" and n["attrs"]["computed-role"]=="tab" and ["page tab list","Work documents"] in n["ancestry"],"wrong exact repositories tab")
        else:req(n["name"]==targets[i] and n["role"]==("button" if i==3 else "heading") and ["scroll pane","Repositories"] in n["ancestry"],"wrong rendered repository destination")
        if i==2:req(a["nativeClick"]==[x+w//2,y+hh//2],"wrong actual native tab click")
        else:req("nativeClick" not in a,"unexpected additional click")
        name=f"{i+1:04d}-core-ax-observation.png";req(a["screenshot"]==name,"wrong AX screenshot association");shot(z,name,a["screenshotSha256"])
    report=r("external-ui-report.json");rows=report["checks"];journal=[parse(line) for line in z.read("external-checks.jsonl").splitlines()]
    req({k:v for k,v in report.items() if k!="checks"}=={"schemaVersion":1,"platform":"linux","version":"0.15.111","caseLane":"portable-delivery","sourceSha":HEAD,"run":str(RUN),"attempt":"1","scope":"actual signed package external UI subchecks; no admission","outcome":"subchecks-passed","baselineAdmission":False},"wrong raw report scope")
    req(rows==journal and [a["check"] for a in rows]==list(CHECKS),"missing/duplicate exact signed markers")
    for a in rows:
        req(a["caseId"]=="GE-NAT-004" and a["result"]=="observed-passed-subcheck" and a["pid"]==pid and a["window"]==window and a["binaryPath"]==exe and a["observation"]==closing["observation"],"wrong actual marker identity")
    req(rows[0]["details"]=={"AXObservations":ax,"package":PACKAGE,"portableRuntimeOnly":True} and rows[1]["details"]=={"normalExit":"portable-normal-exit.json"} and rows[2]["details"]==expected_removal,"wrong marker semantic linkage")
    return {"coreId":CORE_ID,"platform":"linux","markers":list(CHECKS),"axObservations":len(ax),"normalWaitStatus":0,"processGroupRetired":True,"privatePortableRemoved":True,"noPrivateRegistrationPresent":True,"gitUnchanged":True}
def verify_raw(raw,prior):
    with h.open_zip(raw,SIZE,DIGEST) as z:
        req(set(z.namelist())==MEMBERS and len(z.namelist())==29 and parse(z.read("source-identity.json"))==h.ident(HEAD,TREE),"wrong raw membership/source")
        verify_cryptography(z,prior);eligible=verify_semantics(z)
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Linux portable delivery candidate; no OS installation/FUSE/physical claim","eligible":[eligible]}
def audit(repo,prior_dir,get=h.old.github_get):
    r=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(r["status"]=="completed" and r["conclusion"]=="success","wrong full run")
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    jobs=h.jobs_of(get,RUN);scope=h.api.exact_one(jobs,"NON-ADMISSION exact signed-package pilot scope","scope job")
    h.exact_job(jobs,SCOPE_JOB,scope["name"],RUN,HEAD,("Refuse any wrong branch event or readiness profile","Local portable runtime guard (UT only)"))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (linux / portable-delivery)",RUN,HEAD,("Authenticate pinned prior producer raw ZIP and independently verify signed payloads again","Actual released Linux GUI with owned external AT-SPI and real pointer","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    req(len(jobs)==4 and {j["id"] for j in jobs if j["conclusion"]=="success"}=={SCOPE_JOB,JOB} and {j["id"] for j in jobs if j["conclusion"]=="skipped"}==SKIPPED and all(j["status"]=="completed" for j in jobs),"wrong exact scoped job roster")
    arts=h.arts_of(get,RUN);req({a["id"] for a in arts}=={ARTIFACT},"wrong sole raw artifact roster")
    h.exact_artifact(get,arts,RUN,HEAD,ARTIFACT,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ARTIFACT)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (linux)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,PRODUCER_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,PRODUCER_NAME,P_DIGEST,P_ART)
    return verify_raw(get(f"actions/artifacts/{ARTIFACT}/zip"),s.prior_proof(prior_dir))
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: audit RAW_ZIP PRIOR_PROOF_DIR (offline candidate only)")
    print(json.dumps(verify_raw(Path(sys.argv[1]).read_bytes(),s.prior_proof(Path(sys.argv[2]))),sort_keys=True,indent=2))
