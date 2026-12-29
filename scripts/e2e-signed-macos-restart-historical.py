"""Exact historical signed Mac integrated restart admission candidate only.

Reads immutable authenticated raw evidence, never starts/installs an app,
never admits the pilot globally or changes the frozen functional denominator.
"""
import re,hashlib,importlib.util,json,pathlib,subprocess,sys,tempfile
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load("historical",HERE/"e2e-historical-scope-audit.py");s=h.signed
req=h.req;sha=h.sha;parse=h.parse
HEAD="c78d0e2efc04c535dfd4d0971d403781d44a13f3";TREE="14cdfa459401c23fa1ac7ca22c94753ab7463d5b"
RUN=52432702611;GATE=162195981051;JOB=162196167804
ART=18106698724;SIZE=273435;DIGEST="e322cee49932063607b3cc71aca52f84b2b6f86d14513c128284ed6d64475281"
BRANCH="test/e2e-signed-macos-integrated-restart"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["macos"]
P_BRANCH="test/e2e-signed-package-pilot"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-macos-core-open-restart-identity"
P_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-macos"
POLICY="signed-open-restart-macos-historical-v1"
MIXED="signed-open-restart-linux-macos-historical-v1"
KEY=("core-open-restart-identity","macos")
FILE="test/e2e/catalog/historical-signed-macos-restart-proof.json"
PRIOR="docs/quality/baseline/evidence/historical-signature-proof-015110-015111"
SOURCES={HEAD:TREE,s.HEAD:s.TREE,h.B:h.BT}
VERIFIERS={
 "e2e-signed-macos-core-kernel-proof.py":"a4e108ad00e06cafce521782758dd280334e03c97f4de0c44579bb975b6f4be6",
 "e2e-signed-winmac-open-restart-proof.py":"6987678518f90bdaa6e79631ece314b81d7c8ceea7f15e552cfc546ec770f646",
 "e2e-offline-updater-signatures.py":"4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88",
}
RELEASE_PINS="7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7"
ASSET="5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"
def context(run,head,branch):
    return {"attempt":1,"dispatchScope":"dedicated-signed-package-nonadmission","head":head,"profile":"daily","ref":"refs/heads/"+branch,"run":run,"source":head}
def write_safe(z,dest):
    dest.mkdir()
    for name in z.namelist():
        p=dest/name;p.parent.mkdir(parents=True,exist_ok=True)
        req(p.resolve().is_relative_to(dest.resolve()),"foreign archive path")
        with p.open("xb") as f:f.write(z.read(name))
def validate_native(root,kernel,result):
    read=lambda n:parse((root/n).read_bytes())
    first,restored=result["runtime"];repo=pathlib.Path(result["repo"]);temp=repo.parent
    req(repo.name=="FixtureRepo" and re.fullmatch(r"ge-signed-mac-delivery\.[A-Za-z0-9_]{8}",temp.name) and str(temp.parent)=="/Users/runner/work/_temp","wrong exact hosted synthetic checkout")
    initial=read("restart-initial.json");req(initial["repoAbsent"] is True and initial["nativeEntry"]=="create-repo-dialog","native ingress not fresh")
    copied=read("restart-copied-package.json");bundle=temp/"install/GitEverything.app"
    req(copied["bundle"]==str(bundle) and copied["mount"]==str(temp/"mount") and copied["actualMountReadOnly"] is copied["readOnlyAttach"] is copied["nativeCodeSignVerified"] is True and copied["version"]=="0.15.111","wrong exact signed copied bundle")
    req(all(w["exe"]==str(bundle/"Contents/MacOS/gitdesktop-flowforever") and w["exeSha256"]==copied["exactExecutableSha256"] and w["sourceAssetSha256"]==ASSET for w in (first,restored)),"copy/runtime identity differs")
    ops=((first,("restart-repositories","restart-create","restart-field-name","restart-field-path","restart-confirm-create")),(restored,("restart-repositories","restart-grid")))
    files=set()
    for w,actions in ops:
        phase="first" if w==first else "restored"
        frame=read(phase+"-kernel-readiness.json")["window"]["ready"]["axTraversal"]["windowRect"]
        for op in actions:
            leaf=f"{w['pid']}-{op}";files.update((leaf+"-locator.json",leaf+"-action.json"))
            loc=read(leaf+"-locator.json");act=read(leaf+"-action.json")
            req(all(row["pid"]==w["pid"] and row["window"]==w["window"] and row["kernelIdentity"]==w["kernelIdentity"] and row["operation"]==op for row in (loc,act)) and loc["locatorOnly"] is True and act["globalInputPosted"] is False and kernel.geometry(loc["bounds"]) and kernel.contained(frame,loc["bounds"]),"wrong native one-shot owner/geometry")
            if op=="restart-grid":kernel.grid_action_pair(loc,act,str(repo),w["window"],w["kernelIdentity"],frame)
            elif op in ("restart-field-name","restart-field-path"):
                req(loc["role"]=="AXTextField" and act["nativeValue"]==("FixtureRepo" if op=="restart-field-name" else str(temp)),"wrong native Create input")
            else:req(act["role"]==loc["role"] and act["role"]==("AXRadioButton" if op=="restart-repositories" else "AXButton"),"wrong native Create action")
    req({p.name for p in root.glob("*-restart-*.json") if p.name.endswith(("-action.json","-locator.json"))}==files,"wrong exact native action roster")
def verify_raw(repo,raw,producer_raw,prior_dir):
    # This source was itself independently scope/ancestry checked. Reuse
    # the exact reviewed read-only semantic verifier, not the driver or app.
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    prior=s.prior_proof(prior_dir)
    pins=(repo/"test/e2e/packaged/releases.json").read_bytes();req(sha(pins)==RELEASE_PINS,"release pin drift")
    pin=parse(pins)
    with h.open_zip(raw,SIZE,DIGEST) as z,h.open_zip(producer_raw,P_SIZE,P_DIGEST,limit=109379549) as p,tempfile.TemporaryDirectory() as tmp:
        req(len(z.namelist())==51 and len(p.namelist())==12,"wrong exact archive roster")
        base=pathlib.Path(tmp);v=base/"verifiers";v.mkdir()
        for n,digest in VERIFIERS.items():
            b=h.git(repo,"show",HEAD+":scripts/"+n)
            req(sha(b)==digest,"historical verifier source changed")
            (v/n).write_bytes(b)
        oracle=load("exact_mac_restart_oracle",v/"e2e-signed-winmac-open-restart-proof.py")
        kernel=load("exact_mac_kernel_oracle",v/"e2e-signed-macos-core-kernel-proof.py")
        crypto=load("exact_updater_signature_verifier",v/"e2e-offline-updater-signatures.py")
        candidate=base/"consumer";production=base/"producer";write_safe(z,candidate);write_safe(p,production)
        r=lambda n:parse(z.read(n));q=lambda n:parse(p.read(n))
        req(r("source-identity.json")==h.ident(HEAD,TREE) and q("source-identity.json")==h.ident(s.HEAD,s.TREE),"source-equivalence proof mismatch")
        prov=r("producer-artifact-provenance.json");t=r("transfer-manifest.json")
        req(prov["context"]==context(RUN,HEAD,BRANCH) and prov["tree"]==TREE and prov["platform"]=="macos" and prov["producerContext"]==context(s.RUN,s.HEAD,P_BRANCH) and prov["producerTree"]==s.TREE,"current/producer scope")
        req(prov["reusePolicy"]=="immutable-published-release-prior-producer-v1" and prov["consumerSignatureReverified"] is True and prov["caseResultsReused"] is False,"cached case/unsigned input")
        meta=prov["producer"];req((meta["jobId"],meta["artifactId"],meta["metadataSize"],meta["sha256"],meta["conclusion"],meta["name"])==(P_JOB,P_ART,P_SIZE,P_DIGEST,"success",P_NAME),"wrong prior producer")
        req(z.read("transfer-manifest.json")==p.read("transfer-manifest.json") and sha(z.read("transfer-manifest.json"))==prov["manifestSha256"] and t["context"]==prov["producerContext"] and t["tree"]==s.TREE and t["producerJobId"]==P_JOB and t["platform"]=="macos","producer manifest identity")
        req(set(p.namelist())==set(t["files"])|{"transfer-manifest.json"},"producer transfer member roster")
        for n,vv in t["files"].items():
            b=p.read(n);req(vv=={"sha256":sha(b),"size":len(b)},"producer file mismatch")
        req(z.read("download.json")==p.read("download.json") and z.read("producer-signature-verification.json")==p.read("updater-signature-verification.json") and z.read("producer-source-identity.json")==p.read("source-identity.json"),"consumer prior bytes changed")
        for n,k in (("producer-signature-verification.json","producerSignatureProofSha256"),("producer-source-identity.json","producerSourceIdentitySha256"),("updater-signature-verification.json","consumerSignatureProofSha256")):
            req(sha(z.read(n))==prov[k],"linked proof digest mismatch")
        # Replay actual cryptography from exact authenticated producer ZIP
        # bytes; do not execute the signed package or rely on JSON booleans.
        actual=crypto.verify_pair_bytes(production,(prior_dir/"fork-public-key.b64").read_bytes(),pins,repo/"docs/quality/baseline/manifest.json",["macos"])
        req(actual=={**prior,"platformsVerified":["macos"],"releases":[{**x,"assets":[a for a in x["assets"] if a["platform"]=="macos"]} for x in prior["releases"]]},"independent crypto differs from frozen prior")
        for n,run,head,tree in (("producer-signature-verification.json",s.RUN,s.HEAD,s.TREE),("updater-signature-verification.json",RUN,HEAD,TREE)):
            x=r(n)
            req(x["sourceIdentity"]==h.ident(head,tree) and x["githubRunId"]==str(run) and x["githubRunAttempt"]==1 and x["sourceSha"]==head and x["sourceTree"]==tree and x["platform"]=="macos" and x["outcome"]=="subchecks-passed","signature proof source")
            req(all(x[k]==actual[k] for k in actual),"signature receipt differs from independently verified bytes")
        pkg=r("native-ui-package-proof.json")
        req(pkg["context"]==prov["context"] and pkg["sourceTree"]==TREE and pkg["signatureProofSha256"]==prov["consumerSignatureProofSha256"] and pkg["producer"]==meta,"native executed package not linked")
        rep=r("external-ui-report.json")
        req(rep=={"baselineAdmission":False,"checks":[{"caseId":"GE-APP-001","check":"actual signed native create and clean restart exact persisted checkout","result":"observed-passed-subcheck"}],"outcome":"subchecks-passed","platform":"macos","run":str(RUN),"sourceSha":HEAD,"version":"0.15.111"},"wrong native marker scope")
        result=oracle.verify(candidate);k=kernel.verify(candidate)
        req(result==r("signed-core-open-restart.json") and k==r("macos-kernel-proof.json") and result["baselineAdmission"] is False and k["baselineAdmission"] is False and result["caseAdmitted"] is False and result["automaticTabRestoreClaim"] is False and result["physicalClaim"] is False,"wrong integrated native proof")
        validate_native(candidate,kernel,result)
        checks={"coreId":KEY[0],"platform":KEY[1],"criteria":["real-user-entry-exact-checkout","restart-restores-exact-checkout-no-duplicate-instance"],"nativeReceiptSha256":sha(z.read("signed-core-open-restart.json")),"kernelReceiptSha256":sha(z.read("macos-kernel-proof.json")),"actualSignatureReplay":True,"nativeCreateAndPersistedGrid":True,"sameLifecycleDuplicateRetired":True,"normalBothExits":True,"automaticTabRestoreClaim":False}
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Mac integrated restart candidate only","artifact":{"job":JOB,"id":ART,"size":SIZE,"sha256":DIGEST},"producer":{"run":s.RUN,"job":P_JOB,"id":P_ART,"size":P_SIZE,"sha256":P_DIGEST},"eligible":[checks]}
def prepare(repo):
    url=h.git(repo,"remote","get-url","origin").decode().strip()
    req(url in ("https://github.com/flowforever/GitEverything","https://github.com/flowforever/GitEverything.git"),"unexpected historical source origin")
    for source,tree in SOURCES.items():
        p=subprocess.run(["git","-C",str(repo),"rev-parse",source+"^{tree}"],capture_output=True,text=True)
        if p.returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","--no-write-fetch-head","origin",source],check=True,timeout=120)
        req(h.git(repo,"rev-parse",source+"^{tree}").decode().strip()==tree,"wrong exact source tree")
def audit(repo,prior_dir,get=h.old.github_get):
    prepare(repo)
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(run["status"]=="completed" and run["conclusion"]=="success","wrong current workflow outcome")
    jobs=h.jobs_of(get,RUN);req(len(jobs)==2 and {j["id"] for j in jobs}=={GATE,JOB},"wrong exact job roster")
    h.exact_job(jobs,GATE,"NON-ADMISSION exact signed Mac integrated actual open/restart identity scope",RUN,HEAD,("Exact reviewed source and Mac integrated actual open/restart identity non-build scope","Local offline receipt validation only"))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (macos / core-open-restart-identity)",RUN,HEAD,("Exact reviewed source and Mac integrated actual open/restart identity non-build scope","Authenticate exact prior producer ZIP and current released signatures","Actual released Mac native Create, duplicate, and persisted-grid restart on exact copied signed bundle","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ART,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ART)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,P_BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (macos)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,P_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,P_NAME,P_DIGEST,P_ART)
    return verify_raw(repo,get(f"actions/artifacts/{ART}/zip"),get(f"actions/artifacts/{P_ART}/zip"),prior_dir)
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: current-consumer.zip prior-producer.zip (offline candidate only)")
    print(json.dumps(verify_raw(ROOT,pathlib.Path(sys.argv[1]).read_bytes(),pathlib.Path(sys.argv[2]).read_bytes(),ROOT/PRIOR),sort_keys=True,indent=2))
