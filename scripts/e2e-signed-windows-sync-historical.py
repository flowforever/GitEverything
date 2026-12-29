"""Exact historical signed Windows local Git sync admission candidate only.

Reads immutable authenticated raw evidence, never starts/installs an app,
never admits the pilot globally or changes the frozen functional denominator.
"""
import hashlib,importlib.util,json,pathlib,subprocess,sys,tempfile
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load("historical",HERE/"e2e-historical-scope-audit.py");s=h.signed
req=h.req;sha=h.sha;parse=h.parse
HEAD="6fae6d34a2cf04ee938ce2e175f67c6b4ef7457f";TREE="c57aadfafe2a95538080028552cfd267adb79ba4"
RUN=52435933172;GATE=162206901764;JOB=162207166444
ART=18108183842;SIZE=344127;DIGEST="f8f9c1567d8dec4523fe336f64efce6ff067cd6f11eeeda5dc168319f008a55f"
BRANCH="test/e2e-signed-windows-git-sync"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["windows"]
P_BRANCH="test/e2e-signed-package-pilot"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-windows-core-git-local-sync"
P_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-windows"
POLICY="signed-git-local-sync-windows-historical-v1"
MIXED="signed-git-local-sync-linux-windows-historical-v1"
KEY=("core-git-local-sync","windows")
FILE="test/e2e/catalog/historical-signed-windows-sync-proof.json"
PRIOR="docs/quality/baseline/evidence/historical-signature-proof-015110-015111"
SOURCES={HEAD:TREE,s.HEAD:s.TREE,h.B:h.BT}
VERIFIERS={
 "e2e-signed-windows-git-sync.py":"69537f10021d3b448d42447abaf5ca98192bb75b27f53c2cf09995941e6eeec4",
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
def verify_raw(repo,raw,producer_raw,prior_dir):
    # This source was itself independently scope/ancestry checked. Reuse
    # the exact reviewed read-only semantic verifier, not the driver or app.
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    prior=s.prior_proof(prior_dir)
    pins=(repo/"test/e2e/packaged/releases.json").read_bytes();req(sha(pins)==RELEASE_PINS,"release pin drift")
    pin=parse(pins)
    with h.open_zip(raw,SIZE,DIGEST) as z,h.open_zip(producer_raw,P_SIZE,P_DIGEST) as p,tempfile.TemporaryDirectory() as tmp:
        req(len(z.namelist())==63 and len(p.namelist())==12,"wrong exact archive roster")
        base=pathlib.Path(tmp);v=base/"verifiers";v.mkdir()
        for n,digest in VERIFIERS.items():
            b=h.git(repo,"show",HEAD+":scripts/"+n)
            req(sha(b)==digest,"historical verifier source changed")
            (v/n).write_bytes(b)
        oracle=load("exact_windows_sync_oracle",v/"e2e-signed-windows-git-sync.py")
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
        req(rep=={"schemaVersion":1,"platform":"windows","version":"0.15.111","sourceSha":HEAD,"run":str(RUN),"attempt":"1","scope":"actual released NSIS installed external UIA/focused native input; partial observations, no admission","outcome":"subchecks-passed","baselineAdmission":False,"checks":[{"caseId":"GE-GIT-002","baselineAdmission":False,"result":"observed-passed-subcheck","check":"actual signed native file-only Fetch Pull Push and dirty Pull Cancel exact isolated fixture"}]},"wrong native marker scope")
        result=oracle.verify_receipts(candidate)
        req(result==r("signed-git-sync-proof.json") and set(result)=={"fileRemoteFetchPullPushExactRefs","cancelDirtyProtectionNoWrite","nativeReceiptsVerified","baselineAdmission","signedAssetSha256","finalLocalHead","finalRemoteHead"} and result["fileRemoteFetchPullPushExactRefs"] is True and result["cancelDirtyProtectionNoWrite"] is True and result["nativeReceiptsVerified"] is True and result["signedAssetSha256"]==ASSET and result["baselineAdmission"] is False,"missing exact native Git receipt")
        req(r("sync-protection-dialog.json")["gitBeforeConsent"]==r("sync-conflict-fetched.json")==r("sync-cancelled.json")==r("sync-exit.json")["actualPostExitGit"],"dirty state changed across cancel or normal exit")
        # Public ledger stores only bounded sanitized proof and cryptographic
        # identifiers; never raw local paths, screenshots or profile content.
        checks={"coreId":KEY[0],"platform":KEY[1],"criteria":["file-remote-fetch-pull-push-exact-refs","cancel-dirty-protection-no-write"],"nativeReceiptSha256":sha(z.read("signed-git-sync-proof.json")),"exactNativeReceipts":True,"normalExitDirtyGitUnchanged":True,"actualSignatureReplay":True}
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Windows core-git-local-sync candidate only","artifact":{"job":JOB,"id":ART,"size":SIZE,"sha256":DIGEST},"producer":{"run":s.RUN,"job":P_JOB,"id":P_ART,"size":P_SIZE,"sha256":P_DIGEST},"eligible":[checks]}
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
    h.exact_job(jobs,GATE,"NON-ADMISSION exact signed Windows actual local Git sync scope",RUN,HEAD,("Exact reviewed source and Windows actual local Git sync non-build scope","Local offline receipt validation only"))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (windows / core-git-local-sync)",RUN,HEAD,("Exact reviewed source and Windows actual local Git sync non-build scope","Authenticate exact prior producer ZIP and current released signatures","Actual released Windows native file-only Fetch Pull Push dirty Cancel on exact installed app","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ART,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ART)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,P_BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (windows)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Windows)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,P_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,P_NAME,P_DIGEST,P_ART)
    return verify_raw(repo,get(f"actions/artifacts/{ART}/zip"),get(f"actions/artifacts/{P_ART}/zip"),prior_dir)
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: current-consumer.zip prior-producer.zip (offline candidate only)")
    print(json.dumps(verify_raw(ROOT,pathlib.Path(sys.argv[1]).read_bytes(),pathlib.Path(sys.argv[2]).read_bytes(),ROOT/PRIOR),sort_keys=True,indent=2))
