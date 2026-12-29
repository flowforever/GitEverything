"""Exact historical signed Mac index/commit admission candidate only.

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
HEAD="f9efdce5bd0d233afee8e83d38e88a782927c955";TREE="06c9ea87f891f34c71b9bea6f706ffa0d121452f"
RUN=52546632072;GATE=162577952467;JOB=162578104265
ART=18156805687;SIZE=909961;DIGEST="27dc06f22337506f20c3b6f411869308dd415111b196f4a3e2be791866890804"
BRANCH="test/e2e-signed-macos-index-auth-recovery"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["macos"]
P_BRANCH="test/e2e-signed-package-pilot"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-macos-core-git-index-commit"
P_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-macos"
POLICY="signed-git-index-commit-macos-historical-v1"
MIXED="signed-git-index-commit-linux-windows-macos-historical-v1"
KEY=("core-git-index-commit","macos")
FILE="test/e2e/catalog/historical-signed-macos-index-proof.json"
PRIOR="docs/quality/baseline/evidence/historical-signature-proof-015110-015111"
SOURCES={HEAD:TREE,s.HEAD:s.TREE,h.B:h.BT}
VERIFIERS={
 "e2e-signed-macos-index-proof.py":"cfc7a065a3db46a331bd75afba7a6d435858b38941c7203bd84513e74f55b215",
 "e2e-signed-winmac-open-restart-proof.py":"6987678518f90bdaa6e79631ece314b81d7c8ceea7f15e552cfc546ec770f646",
 "e2e-signed-macos-core-kernel-proof.py":"a4e108ad00e06cafce521782758dd280334e03c97f4de0c44579bb975b6f4be6",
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
def verify_raw(repo,raw,producer_raw,prior_dir):
    # This source was itself independently scope/ancestry checked. Reuse
    # the exact reviewed read-only semantic verifier, not the driver or app.
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    prior=s.prior_proof(prior_dir)
    pins=(repo/"test/e2e/packaged/releases.json").read_bytes();req(sha(pins)==RELEASE_PINS,"release pin drift")
    with h.open_zip(raw,SIZE,DIGEST) as z,h.open_zip(producer_raw,P_SIZE,P_DIGEST,limit=109379549) as p,tempfile.TemporaryDirectory() as tmp:
        req(len(z.namelist())==63 and len(p.namelist())==12,"wrong exact archive roster")
        base=pathlib.Path(tmp);v=base/"verifiers";v.mkdir()
        for n,digest in VERIFIERS.items():
            b=h.git(repo,"show",HEAD+":scripts/"+n)
            req(sha(b)==digest,"historical verifier source changed")
            (v/n).write_bytes(b)
        oracle=load("exact_macos_index_oracle",v/"e2e-signed-macos-index-proof.py")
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
        req(rep=={"platform":"macos","version":"0.15.111","sourceSha":HEAD,"run":str(RUN),"outcome":"subchecks-passed","baselineAdmission":False,"checks":[{"caseId":"GE-GIT-001","caseAdmitted":False,"result":"observed-passed-subcheck","check":"Actual signed Mac Stage, Unstage, Restage, native Commit exact parent/index/working/tree clean"}]},"wrong native marker scope")
        result=oracle.verify_receipts(candidate)
        req(result==r("signed-macos-index-commit-subcheck.json") and result["indexCommitExact"] is True and result["nativeReceiptsVerified"] is True and result["signedAssetSha256"]==ASSET and result["baselineAdmission"] is False,"missing exact native Git receipt")
        # Public ledger stores only bounded sanitized proof and cryptographic
        # identifiers; never raw local paths, screenshots or profile content.
        checks={"coreId":KEY[0],"platform":KEY[1],"criteria":["stage-unstage-exact-index-working-bytes","commit-exact-parent-tree-message-clean-index"],"nativeReceiptSha256":sha(z.read("signed-macos-index-commit-subcheck.json")),"exactNativeReceipts":True,"normalExitCleanGit":True,"actualSignatureReplay":True}
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Mac core-git-index-commit candidate only","artifact":{"job":JOB,"id":ART,"size":SIZE,"sha256":DIGEST},"producer":{"run":s.RUN,"job":P_JOB,"id":P_ART,"size":P_SIZE,"sha256":P_DIGEST},"eligible":[checks]}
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
    h.exact_job(jobs,GATE,"NON-ADMISSION exact Mac index auth recovery scope",RUN,HEAD,("Exact reviewed single scenario no-build scope","Exact offline auth and index receipt guards"))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (macos / core-git-index-commit)",RUN,HEAD,("Exact reviewed single scenario no-build scope","Authenticate exact prior producer ZIP and current released signatures","Actual released Mac native Stage Unstage Commit on exact copied signed bundle","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ART,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ART)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,P_BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (macos)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,P_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,P_NAME,P_DIGEST,P_ART)
    return verify_raw(repo,get(f"actions/artifacts/{ART}/zip"),get(f"actions/artifacts/{P_ART}/zip"),prior_dir)
PROOF_SHA="b0cb3890aa4c8c5ae2f2f65c3fb33d9124af60a3cde65bf80a4038682fb47f27"
def proof(root):
    b=(root/FILE).read_bytes();req(sha(b)==PROOF_SHA,"exact Mac index proof bytes changed");return parse(b)
def expected(root,case,platform):
    req((case,platform)==KEY,"unreviewed Mac signed index cell");proof(root)
    return {"id":case,"platform":platform,"conclusion":"passed","scope":"signed-production-critical-delivery","baselineSha":h.B,"baselineTree":h.BT,"policy":POLICY,"runId":RUN,"runAttempt":1,"testedSourceSha":HEAD,"testedTree":TREE,"proofFile":FILE,"proofSha256":PROOF_SHA}
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: current-consumer.zip prior-producer.zip (offline candidate only)")
    print(json.dumps(verify_raw(ROOT,pathlib.Path(sys.argv[1]).read_bytes(),pathlib.Path(sys.argv[2]).read_bytes(),ROOT/PRIOR),sort_keys=True,indent=2))
