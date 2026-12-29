"""Exact historical signed Windows integrated restart admission candidate only.

Reads immutable authenticated raw evidence, never starts/installs an app,
never admits the pilot globally or changes the frozen functional denominator.
"""
import ntpath,re,hashlib,importlib.util,json,pathlib,subprocess,sys,tempfile
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load("historical",HERE/"e2e-historical-scope-audit.py");s=h.signed
req=h.req;sha=h.sha;parse=h.parse
HEAD="95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875";TREE="827b484d48aa2bc49f404e97e7f274b44371b7e0"
RUN=52411423725;GATE=162124156105;JOB=162124478480
ART=18098162228;SIZE=69965;DIGEST="8af2ec9571320f29db79b92078826a10201713160460d42458812580cbacce34"
BRANCH="test/e2e-signed-package-pilot"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["windows"]
P_BRANCH="test/e2e-signed-package-pilot"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-windows-core-open-restart"
P_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-windows"
POLICY="signed-open-restart-windows-historical-v1"
MIXED="signed-open-restart-linux-windows-macos-historical-v1"
KEY=("core-open-restart-identity","windows")
FILE="test/e2e/catalog/historical-signed-windows-restart-proof.json"
PRIOR="docs/quality/baseline/evidence/historical-signature-proof-015110-015111"
SOURCES={HEAD:TREE,s.HEAD:s.TREE,h.B:h.BT}
VERIFIERS={
 "e2e-signed-winmac-open-restart-proof.py":"94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e",
 "e2e-offline-updater-signatures.py":"4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88",
}
RELEASE_PINS="7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7"
ASSET="c2a39084d1592c0a514ec2c2b710b895c1e2caebdc625547d8ee2e2bde3325ea"
def context(run,head,branch):
    return {"attempt":1,"dispatchScope":"dedicated-signed-package-nonadmission","head":head,"profile":"daily","ref":"refs/heads/"+branch,"run":run,"source":head}
def write_safe(z,dest):
    dest.mkdir()
    for name in z.namelist():
        p=dest/name;p.parent.mkdir(parents=True,exist_ok=True)
        req(p.resolve().is_relative_to(dest.resolve()),"foreign archive path")
        with p.open("xb") as f:f.write(z.read(name))
def validate_native(root,result):
    read=lambda n:parse((root/n).read_bytes())
    first,restored=result["runtime"];repo=result["repo"];temp=ntpath.dirname(repo)
    req(ntpath.basename(repo)=="FixtureRepo" and re.fullmatch(r"ge-signed-win-ui-[a-f0-9]{32}",ntpath.basename(temp)) and ntpath.dirname(temp).lower()==r"d:\a\_temp","wrong exact hosted synthetic checkout")
    exe=ntpath.join(temp,"installed","gitdesktop-flowforever.exe")
    initial=read("restart-initial.json")
    req(initial["nativeEntry"]=="shell-open-folder" and initial["nativeShellVerb"]=='"'+exe+'" --open-folder "%1\\."' and initial["git"]==result["git"] and initial["profile"]==r"C:\Users\runneradmin\AppData\Roaming\io.github.flowforever.gitdesktop","actual private native shell ingress or initial Git drift")
    payload=b"synthetic signed restart fixture\n";blob=hashlib.sha1(b"blob "+str(len(payload)).encode()+b"\0"+payload).hexdigest()
    tree=b"100644 fixture.txt\0"+bytes.fromhex(blob)
    req(result["git"]["trackedSha256"]==sha(payload) and result["git"]["index"]=="100644 "+blob+" 0\tfixture.txt" and result["git"]["tree"]==hashlib.sha1(b"tree "+str(len(tree)).encode()+b"\0"+tree).hexdigest(),"wrong exact synthetic Git object")
    for w,phase in ((first,"first"),(restored,"restored")):
        req(w["exe"]==exe and w["profile"]==initial["profile"] and w["sourceAssetSha256"]==ASSET,"native runtime exact package/profile identity")
        sel=read("restart-"+phase+".json")["selected"];frame=read(phase+"-window-frame-after.json")
        req(frame["pid"]==w["pid"] and frame["hwnd"]==w["window"] and sel["uiaPid"] in w["webviewDescendantIds"] and isinstance(sel["runtimeId"],list) and 0<len(sel["runtimeId"])<=32 and all(type(n) is int for n in sel["runtimeId"]),"wrong selected native owner")
        f=frame["afterVisible"];bounds=sel["bounds"]
        req(len(bounds)==4 and all(type(n) in (int,float) and -2**31<n<2**31 for n in bounds) and f["left"]<=bounds[0]<bounds[2]<=f["right"] and f["top"]<=bounds[1]<bounds[3]<=f["bottom"],"selected tab outside exact owned visible frame")
    req(result["windowsNativeRoster"]["rows"]==2*result["duplicate"]["observations"]+4 and result["normalBothExits"] is True,"wrong exact duplicate lifetime roster")
def verify_raw(repo,raw,producer_raw,prior_dir):
    # This source was itself independently scope/ancestry checked. Reuse
    # the exact reviewed read-only semantic verifier, not the driver or app.
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    prior=s.prior_proof(prior_dir)
    pins=(repo/"test/e2e/packaged/releases.json").read_bytes();req(sha(pins)==RELEASE_PINS,"release pin drift")
    pin=parse(pins)
    with h.open_zip(raw,SIZE,DIGEST) as z,h.open_zip(producer_raw,P_SIZE,P_DIGEST,limit=41308186) as p,tempfile.TemporaryDirectory() as tmp:
        req(set(z.namelist())=={"download.json","external-ui-report.json","first-selected.png","first-window-frame-after.json","first-window-frame-before.json","native-ui-package-proof.json","producer-artifact-provenance.json","producer-signature-verification.json","producer-source-identity.json","restart-cleanup.json","restart-duplicate.json","restart-first.json","restart-initial.json","restart-restored.json","restart-window-rosters.jsonl","restored-selected.png","restored-window-frame-after.json","restored-window-frame-before.json","signed-core-open-restart.json","source-identity.json","transfer-manifest.json","updater-signature-verification.json"} and len(p.namelist())==12,"wrong exact archive roster")
        base=pathlib.Path(tmp);v=base/"verifiers";v.mkdir()
        for n,digest in VERIFIERS.items():
            b=h.git(repo,"show",HEAD+":scripts/"+n)
            req(sha(b)==digest,"historical verifier source changed")
            (v/n).write_bytes(b)
        oracle=load("exact_mac_restart_oracle",v/"e2e-signed-winmac-open-restart-proof.py")
        crypto=load("exact_updater_signature_verifier",v/"e2e-offline-updater-signatures.py")
        candidate=base/"consumer";production=base/"producer";write_safe(z,candidate);write_safe(p,production)
        r=lambda n:parse(z.read(n));q=lambda n:parse(p.read(n))
        req(r("source-identity.json")==h.ident(HEAD,TREE) and q("source-identity.json")==h.ident(s.HEAD,s.TREE),"source-equivalence proof mismatch")
        prov=r("producer-artifact-provenance.json");t=r("transfer-manifest.json")
        req(prov["context"]==context(RUN,HEAD,BRANCH) and prov["tree"]==TREE and prov["platform"]=="windows" and prov["producerContext"]==context(s.RUN,s.HEAD,P_BRANCH) and prov["producerTree"]==s.TREE,"current/producer scope")
        req(prov["reusePolicy"]=="immutable-published-release-prior-producer-v1" and prov["consumerSignatureReverified"] is True and prov["caseResultsReused"] is False,"cached case/unsigned input")
        meta=prov["producer"];req((meta["jobId"],meta["artifactId"],meta["metadataSize"],meta["sha256"],meta["conclusion"],meta["name"])==(P_JOB,P_ART,P_SIZE,P_DIGEST,"success",P_NAME),"wrong prior producer")
        req(z.read("transfer-manifest.json")==p.read("transfer-manifest.json") and sha(z.read("transfer-manifest.json"))==prov["manifestSha256"] and t["context"]==prov["producerContext"] and t["tree"]==s.TREE and t["producerJobId"]==P_JOB and t["platform"]=="windows","producer manifest identity")
        req(set(p.namelist())==set(t["files"])|{"transfer-manifest.json"},"producer transfer member roster")
        for n,vv in t["files"].items():
            b=p.read(n);req(vv=={"sha256":sha(b),"size":len(b)},"producer file mismatch")
        req(z.read("download.json")==p.read("download.json") and z.read("producer-signature-verification.json")==p.read("updater-signature-verification.json") and z.read("producer-source-identity.json")==p.read("source-identity.json"),"consumer prior bytes changed")
        for n,k in (("producer-signature-verification.json","producerSignatureProofSha256"),("producer-source-identity.json","producerSourceIdentitySha256"),("updater-signature-verification.json","consumerSignatureProofSha256")):
            req(sha(z.read(n))==prov[k],"linked proof digest mismatch")
        # Replay actual cryptography from exact authenticated producer ZIP
        # bytes; do not execute the signed package or rely on JSON booleans.
        actual=crypto.verify_pair_bytes(production,(prior_dir/"fork-public-key.b64").read_bytes(),pins,repo/"docs/quality/baseline/manifest.json",["windows"])
        req(actual=={**prior,"platformsVerified":["windows"],"releases":[{**x,"assets":[a for a in x["assets"] if a["platform"]=="windows"]} for x in prior["releases"]]},"independent crypto differs from frozen prior")
        for n,run,head,tree in (("producer-signature-verification.json",s.RUN,s.HEAD,s.TREE),("updater-signature-verification.json",RUN,HEAD,TREE)):
            x=r(n)
            req(x["sourceIdentity"]==h.ident(head,tree) and x["githubRunId"]==str(run) and x["githubRunAttempt"]==1 and x["sourceSha"]==head and x["sourceTree"]==tree and x["platform"]=="windows" and x["outcome"]=="subchecks-passed","signature proof source")
            req(all(x[k]==actual[k] for k in actual),"signature receipt differs from independently verified bytes")
        pkg=r("native-ui-package-proof.json")
        req(pkg["context"]==prov["context"] and pkg["sourceTree"]==TREE and pkg["signatureProofSha256"]==prov["consumerSignatureProofSha256"] and pkg["producer"]==meta,"native executed package not linked")
        rep=r("external-ui-report.json")
        req(rep=={"baselineAdmission":False,"checks":[{"caseId":"GE-APP-001","check":"actual signed native shell ingress and clean restart exact persisted checkout","result":"observed-passed-subcheck"}],"outcome":"subchecks-passed","platform":"windows","run":str(RUN),"attempt":"1","sourceSha":HEAD,"schemaVersion":1,"scope":"actual released NSIS installed external UIA/focused native input; partial observations, no admission","version":"0.15.111"},"wrong native marker scope")
        result=oracle.verify(candidate)
        req(result==r("signed-core-open-restart.json") and result["baselineAdmission"] is False and result["caseAdmitted"] is False and result["automaticTabRestoreClaim"] is False and result["physicalClaim"] is False,"wrong integrated native proof")
        validate_native(candidate,result)
        checks={"coreId":KEY[0],"platform":KEY[1],"criteria":["real-user-entry-exact-checkout","restart-restores-exact-checkout-no-duplicate-instance"],"nativeReceiptSha256":sha(z.read("signed-core-open-restart.json")),"windowRosterSha256":sha(z.read("restart-window-rosters.jsonl")),"actualSignatureReplay":True,"nativeShellIngressAndPersistedGrid":True,"sameLifecycleDuplicateRetired":True,"normalBothExits":True,"automaticTabRestoreClaim":False}
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Windows integrated restart candidate only","artifact":{"job":JOB,"id":ART,"size":SIZE,"sha256":DIGEST},"producer":{"run":s.RUN,"job":P_JOB,"id":P_ART,"size":P_SIZE,"sha256":P_DIGEST},"workflowOutcome":"failure","scopeJob":GATE,"failedSiblingJob":162124478496,"eligible":[checks]}
def prepare(repo):
    url=h.git(repo,"remote","get-url","origin").decode().strip()
    req(url in ("https://github.com/flowforever/GitEverything","https://github.com/flowforever/GitEverything.git"),"unexpected historical source origin")
    for source,tree in SOURCES.items():
        p=subprocess.run(["git","-C",str(repo),"rev-parse",source+"^{tree}"],capture_output=True,text=True)
        if p.returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","--no-write-fetch-head","origin",source],check=True,timeout=120)
        req(h.git(repo,"rev-parse",source+"^{tree}").decode().strip()==tree,"wrong exact source tree")
def verify_jobs(run,jobs):
    req(run["status"]=="completed" and run["conclusion"]=="failure","wrong current exact workflow outcome")
    req(len(jobs)==3 and {j["id"] for j in jobs}=={GATE,JOB,162124478496},"wrong exact job roster")
    h.exact_job(jobs,GATE,"NON-ADMISSION exact signed Windows and Mac actual core restart scope",RUN,HEAD,("Exact reviewed source and Windows and Mac actual core restart non-build scope","Local offline receipt validation only"))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (windows / core-open-restart)",RUN,HEAD,("Exact reviewed source and Windows and Mac actual core restart non-build scope","Authenticate exact prior producer ZIP and current released signatures","Actual released Windows native shell ingress and restart on exact installed app","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    sibling=next(j for j in jobs if j["id"]==162124478496)
    req(sibling["name"]=="NON-ADMISSION released package (macos / core-open-restart)" and sibling["run_id"]==RUN and sibling["run_attempt"]==1 and sibling["head_sha"]==HEAD and sibling["status"]=="completed" and sibling["conclusion"]=="failure","wrong exact failed Mac sibling")
    failed=[step for step in sibling["steps"] if step["conclusion"]=="failure"]
    req(len(failed)==1 and failed[0]["name"]=="Actual released Mac native shell ingress and restart on exact copied signed bundle","unexpected failed sibling step")
def audit(repo,prior_dir,get=h.old.github_get):
    prepare(repo)
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH)
    verify_jobs(run,h.jobs_of(get,RUN))
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ART,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ART)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,P_BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (windows)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Windows)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,P_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,P_NAME,P_DIGEST,P_ART)
    return verify_raw(repo,get(f"actions/artifacts/{ART}/zip"),get(f"actions/artifacts/{P_ART}/zip"),prior_dir)
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: current-consumer.zip prior-producer.zip (offline candidate only)")
    print(json.dumps(verify_raw(ROOT,pathlib.Path(sys.argv[1]).read_bytes(),pathlib.Path(sys.argv[2]).read_bytes(),ROOT/PRIOR),sort_keys=True,indent=2))
