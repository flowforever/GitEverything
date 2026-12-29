"""Exact historical signed Linux MR read-only core admission candidate only.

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
HEAD="a6a3f7844fed6ca9467e62c1eb3b146bc3798aed";TREE="b87e485cd5e6a63fe960dc31348608d596de60b8"
RUN=52449166661;GATE=162250771349;JOB=162250956609
ART=18114627020;SIZE=1334393;DIGEST="05fbe102d01b6ca5166db431f574cb86e40033812b85f783c9b60d4cf57d8931"
BRANCH="test/e2e-signed-linux-core-mr"
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["linux"]
P_BRANCH="test/e2e-signed-package-pilot"
NAME=f"nonadmission-signed-package-ui-{RUN}-attempt-1-linux-core-mr-review-diff"
P_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-linux"
POLICY="signed-mr-review-diff-linux-historical-v1"
KEY=("core-mr-review-diff","linux")
FILE="test/e2e/catalog/historical-signed-mr-review-diff-proof.json"
PRIOR="docs/quality/baseline/evidence/historical-signature-proof-015110-015111"
SOURCES={HEAD:TREE,s.HEAD:s.TREE,h.B:h.BT}
VERIFIERS={
 "e2e-packaged-linux-mr-core.py":"88438791f9e2e8def109df07dd11b3f0e78dfaa25d88009bb8ef84292c5ee44c",
 "e2e-packaged-linux-mr-fixture.py":"deffa8519a4f3198889bc5733e2d45caff45c5c74203f6e8fb819e99b74f2d69",
 "e2e-packaged-linux-mr-core-scope.py":"f4cc9ea0a3fc5806d06495d7a4273073e2c847bd7bd43ca4803aaae37d759fd3",
 "e2e-packaged-linux-ui.sh":"912f166626047eb7967fe268ea3cd886cdcfcd14a737f6b3f03438ddb7d5110a",
 "e2e-offline-updater-signatures.py":"4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88",
 "e2e-packaged-ax-core.py":"e9ffa93e614c889b9546c5a74b62870bdc178c702fad7cadab68f156657e334d",
}
RELEASE_PINS="7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7"
ASSET="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
def context(run,head,branch):
    return {"attempt":1,"dispatchScope":"dedicated-signed-package-nonadmission","head":head,"profile":"daily","ref":"refs/heads/"+branch,"run":run,"source":head}
def write_safe(z,dest):
    dest.mkdir()
    for name in z.namelist():
        p=dest/name;p.parent.mkdir(parents=True,exist_ok=True)
        req(p.resolve().is_relative_to(dest.resolve()),"foreign archive path")
        with p.open("xb") as f:f.write(z.read(name))
def contained(rect,region):
    x,y,w,h=rect;xx,yy,ww,hh=region
    return all(type(v) is int for v in (*rect,*region)) and w>0 and h>0 and xx<=x and yy<=y and x+w<=xx+ww and y+h<=yy+hh

def validate_native(z):
    r=lambda n:parse(z.read(n))
    m=r("mr-core-native.json");win=r("actual-window-identity.json");pkg=r("mr-package.json");executed=r("executed-package.json")
    root=pathlib.PurePosixPath(win["exe"]).parents[4]
    req(re.fullmatch(r"/tmp/ge-packaged-ui\.[a-zA-Z0-9]{6}",str(root)) and win["exe"]==str(root/"release/squashfs-root/usr/bin/gitdesktop-flowforever") and win["profile"]==str(root/"data/io.github.flowforever.gitdesktop"),"wrong executed signed owner/profile")
    req(pkg=={"sha256":ASSET,"signatureVerified":True,"source":h.B,"tree":h.BT,"version":"0.15.111"} and executed["asset"]=={"name":"GitDesktop-Flowforever-linux-x86_64.AppImage","bytes":106289656,"digest":"sha256:"+ASSET} and executed["version"]=="0.15.111","actual signed asset mismatch")
    req(win["scope"]=="actual release AppRun window" and win["pid"]==161 and win["window"]==4194308 and win["exeSha256"]=="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9","wrong exact real app identity")
    req(m["identity"]==["gitlab.e2e.test","team/project",4] and m["caseAdmitted"] is False and m["noProviderWrite"] is m["noRealAccount"] is True,"wrong MR identity/privacy")
    base,head=m["base"],m["head"];req(base=="c4fa78b9193b8b398ec5ecb23f367beec6882e78" and head=="b1b4dd88aa210115021da602c1aa9bddd603c8bc","wrong immutable comparison")
    old=b"FIXTURE_MR_OLD_LINE\n";new=b"FIXTURE_MR_NEW_HEAD_LINE\n"
    req(m["sourceHunk"]=="@@ -1 +1 @@\n-FIXTURE_MR_OLD_LINE\n+FIXTURE_MR_NEW_HEAD_LINE\n" and m["sourceOldSha256"]==sha(old) and m["sourceNewSha256"]==sha(new),"wrong diff bytes")
    blob=lambda b:hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
    ob=blob(old);tree_bytes=b"100644 fixture-mr.txt\0"+bytes.fromhex(ob);tree=hashlib.sha1(b"tree "+str(len(tree_bytes)).encode()+b"\0"+tree_bytes).hexdigest()
    g=m["gitBefore"];req(g==m["gitAfter"] and g["head"]==base and g["tree"]==tree and g["common"]==str(root/"FixtureRepo/.git") and g["status"]=="" and g["index"]=="100644 "+ob+" 0\tfixture-mr.txt" and g["indexFlags"]=="H fixture-mr.txt" and g["workingFileSha256"]==sha(old) and g["refs"]==f"refs/heads/fixture/change-4 {head}\nrefs/heads/main {base}\nrefs/remotes/origin/fixture/change-4 {head}\nrefs/remotes/origin/main {base}" and g["remotes"]=="origin\thttps://gitlab.e2e.test/team/project.git (fetch)\norigin\thttps://gitlab.e2e.test/team/project.git (push)","exact clean Git before/after")
    pre=r("mr-preflight-proof.json");req(m["preflight"]==pre and all(pre[k] is True for k in ("actualAuthStatus","privateTls","projectListIdentity","realCli")) and pre["requestCount"]==4 and pre["binarySha256"]=="ad3139346a5212d2270ccd16f8ef2a6119407291e29008edefd783a1fb4c31d1","wrong genuine CLI preflight")
    rows=r("mr-forge-journal.json");req(rows==m["actualRequests"] and len(rows)==81 and all(x["host"]=="gitlab.e2e.test" for x in rows),"wrong actual private forge journal")
    for x in rows:
        owner=x["socketOwner"];c,p=owner["client"],owner["parent"]
        req(owner["kind"]=="signed-app" and owner["peer"][0]=="127.0.0.1" and owner["server"]==["127.0.0.1",443] and owner["fds"] and int(owner["inode"])>0 and c["exe"]=="/fixture-bin/glab" and c["ppid"]==p["pid"]==win["pid"] and p["exe"]==win["exe"] and p["start"]=="11594","wrong signed app socket owner")
        req(x["method"]=="GET" or (x["method"]=="POST" and x["path"]=="/api/graphql" and x["status"] in (200,400)),"unapproved provider write")
    req(sum(x["method"]=="POST" for x in rows)==5 and any(x["path"]=="/api/v4/projects/team%2Fproject/merge_requests/4/changes" and x["method"]=="GET" and x["status"]==200 for x in rows),"missing actual exact read-only comparison")
    tab="work-tab-%5B%22gitlab.e2e.test%22%2C%22team%2Fproject%22%2C4%5D"
    review="Review 4 · 1 Changed files · HEAD "+head[:8]
    ev=r("mr-ax-observations.json");req(len(ev)==29 and m["reviewHeadProof"]==review,"wrong whole native navigation roster")
    web=str(root/"release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess")
    def owned(n):
        return n["pid"]==293 and n["executable"]==web and n["states"]["SHOWING"] is True and n["states"]["VISIBLE"] is True and n["states"]["DEFUNCT"] is False and n["ancestry"][0]==["application","gitdesktop-flowforever"]
    for e in ev:
        req(owned(e["node"]) and e["ocrFallback"] is False and sha(z.read(e["screenshot"]))==e["screenshotSha256"],"native navigation owner/screenshot mismatch")
    req(ev[12]["semanticTarget"]=="exact signed repository MR title/IID" and ev[12]["nativeClick"] and "Fixture signed MR scope !4" in ev[12]["node"]["name"] and ev[13]["node"]["attrs"]["id"]==tab and ev[13]["node"]["states"]["SELECTED"] is True,"wrong exact native selected MR")
    req(ev[14]["semanticTarget"]==ev[15]["semanticTarget"]=="Changes (1)" and ev[14]["nativeClick"] and ev[15]["node"]["states"]["PRESSED"] is True and ev[17]["nativeClick"] and ev[17]["semanticTarget"]=="MR Changed files: fixture-mr.txt","wrong exact native Changes")
    req(ev[22]["semanticTarget"]==ev[23]["semanticTarget"]=="Review" and ev[22]["nativeClick"] and ev[23]["node"]["states"]["PRESSED"] is True and ev[27]["node"]["text"]==review and ev[27]["node"]["states"]["EDITABLE"] is False and ev[28]["node"]["attrs"]["id"]==tab and ev[28]["node"]["states"]["SELECTED"] is True,"wrong reviewed MR/head scope")
    diff=m["actualDiff"];req(diff["mode"]=="structural-visual" and diff["ocrFallback"] is True and diff["exactPath"]=="fixture-mr.txt","wrong disclosed mode")
    d=r("mr-diff-locator-diagnostics.json");req(d["groupCount"]==1 and d["oldCount"]==d["newCount"]==0,"wrong exact no-native-token witness")
    groups=[diff["observations"],diff["repeatObservations"]];req(all(len(x)==2 for x in groups),"both independent captures missing")
    for pair,phase in zip(groups,("first","second")):
        a,b=pair;req(a["node"]["ancestry"]==b["node"]["ancestry"] and a["node"]["rect"]!=b["node"]["rect"] and a["node"]["rect"][1]+a["node"]["rect"][3]==b["node"]["rect"][1] and a["selectorWitness"]==b["selectorWitness"],"wrong exact adjacent rows/group")
        for o,side,expected in zip(pair,("old","new"),("- FIXTURE_MR_OLD_LINE","+ FIXTURE_MR_NEW_HEAD_LINE")):
            n=o["node"];group=o["selectorWitness"]["group"];req(owned(n) and owned(group) and group["name"]=="Diff of fixture-mr.txt" and ["panel","Diff of fixture-mr.txt"] in n["ancestry"] and n["states"]["EDITABLE"] is False and contained(n["rect"],group["rect"]),"wrong owned read-only diff rows")
            req(o["side"]==side and o["expected"]==o["observed"]==expected and o["ocrFallback"] is o["readOnlyObservation"] is True and phase in o["screenshot"] and phase in o["crop"] and sha(z.read(o["screenshot"]))==o["screenshotSha256"] and sha(z.read(o["crop"]))==o["cropSha256"],"exact visual text/crop proof differs")
    req(all(groups[0][i]["node"]==groups[1][i]["node"] and groups[0][i]["selectorWitness"]==groups[1][i]["selectorWitness"] and groups[0][i]["screenshot"]!=groups[1][i]["screenshot"] for i in (0,1)),"independent stable native row evidence missing")
    rep=r("external-ui-report.json");req(rep["baselineAdmission"] is False and rep["outcome"]=="subchecks-passed" and rep["caseLane"]==KEY[0] and rep["platform"]=="linux" and rep["sourceSha"]==HEAD and rep["run"]==str(RUN) and rep["attempt"]=="1" and rep["version"]=="0.15.111","wrong actual report scope")
    req(rep["checks"]==[parse(line) for line in z.read("external-checks.jsonl").splitlines()] and {x["caseId"] for x in rep["checks"]}=={"GE-MR-001","GE-MR-008","GE-DIF-001"} and len(rep["checks"])==3 and all(x["result"]=="observed-passed-subcheck" and x["pid"]==win["pid"] and x["window"]==win["window"] and x["binaryPath"]==win["exe"] for x in rep["checks"]),"wrong exact raw subchecks")
    return {"coreId":KEY[0],"platform":KEY[1],"criteria":["actual-private-forge-host-repo-iid","changes-diff-exact-head-line-content","review-entry-retains-mr-scope"],"nativeReceiptSha256":sha(z.read("mr-core-native.json")),"nativeObservationsSha256":sha(z.read("mr-ax-observations.json")),"forgeJournalSha256":sha(z.read("mr-forge-journal.json")),"actualSignatureReplay":True,"visualReadOnlyObservation":True,"pureAxClaim":False,"readOnlySyntheticForge":True,"actualPrivateRequests":81,"wholeFunctionalCaseClaim":False}

def verify_raw(repo,raw,producer_raw,prior_dir):
    # This source was itself independently scope/ancestry checked. Reuse
    # the exact reviewed read-only semantic verifier, not the driver or app.
    h.local_source(repo,HEAD,TREE,allow_docs=True);h.local_source(repo,s.HEAD,s.TREE,allow_docs=True)
    prior=s.prior_proof(prior_dir)
    pins=(repo/"test/e2e/packaged/releases.json").read_bytes();req(sha(pins)==RELEASE_PINS,"release pin drift")
    pin=parse(pins)
    with h.open_zip(raw,SIZE,DIGEST) as z,h.open_zip(producer_raw,P_SIZE,P_DIGEST,limit=212510138) as p,tempfile.TemporaryDirectory() as tmp:
        req(len(z.namelist())==61 and len(p.namelist())==12,"wrong exact archive roster")
        base=pathlib.Path(tmp);v=base/"verifiers";v.mkdir()
        for n,digest in VERIFIERS.items():
            b=h.git(repo,"show",HEAD+":scripts/"+n)
            req(sha(b)==digest,"historical verifier source changed")
            (v/n).write_bytes(b)
        crypto=load("exact_updater_signature_verifier",v/"e2e-offline-updater-signatures.py")
        candidate=base/"consumer";production=base/"producer";write_safe(z,candidate);write_safe(p,production)
        r=lambda n:parse(z.read(n));q=lambda n:parse(p.read(n))
        req(r("source-identity.json")==h.ident(HEAD,TREE) and q("source-identity.json")==h.ident(s.HEAD,s.TREE),"source-equivalence proof mismatch")
        prov=r("producer-artifact-provenance.json");t=r("transfer-manifest.json")
        req(prov["context"]==context(RUN,HEAD,BRANCH) and prov["tree"]==TREE and prov["platform"]=="linux" and prov["producerContext"]==context(s.RUN,s.HEAD,P_BRANCH) and prov["producerTree"]==s.TREE,"current/producer scope")
        req(prov["reusePolicy"]=="immutable-published-release-prior-producer-v1" and prov["consumerSignatureReverified"] is True and prov["caseResultsReused"] is False,"cached case/unsigned input")
        meta=prov["producer"];req((meta["jobId"],meta["artifactId"],meta["metadataSize"],meta["sha256"],meta["conclusion"],meta["name"])==(P_JOB,P_ART,P_SIZE,P_DIGEST,"success",P_NAME),"wrong prior producer")
        req(z.read("transfer-manifest.json")==p.read("transfer-manifest.json") and sha(z.read("transfer-manifest.json"))==prov["manifestSha256"] and t["context"]==prov["producerContext"] and t["tree"]==s.TREE and t["producerJobId"]==P_JOB and t["platform"]=="linux","producer manifest identity")
        req(set(p.namelist())==set(t["files"])|{"transfer-manifest.json"},"producer transfer member roster")
        for n,vv in t["files"].items():
            b=p.read(n);req(vv=={"sha256":sha(b),"size":len(b)},"producer file mismatch")
        req(z.read("download.json")==p.read("download.json") and z.read("producer-signature-verification.json")==p.read("updater-signature-verification.json") and z.read("producer-source-identity.json")==p.read("source-identity.json"),"consumer prior bytes changed")
        for n,k in (("producer-signature-verification.json","producerSignatureProofSha256"),("producer-source-identity.json","producerSourceIdentitySha256"),("updater-signature-verification.json","consumerSignatureProofSha256")):
            req(sha(z.read(n))==prov[k],"linked proof digest mismatch")
        # Replay actual cryptography from exact authenticated producer ZIP
        # bytes; do not execute the signed package or rely on JSON booleans.
        actual=crypto.verify_pair_bytes(production,(prior_dir/"fork-public-key.b64").read_bytes(),pins,repo/"docs/quality/baseline/manifest.json",["linux"])
        req(actual=={**prior,"platformsVerified":["linux"],"releases":[{**x,"assets":[a for a in x["assets"] if a["platform"]=="linux"]} for x in prior["releases"]]},"independent crypto differs from frozen prior")
        for n,run,head,tree in (("producer-signature-verification.json",s.RUN,s.HEAD,s.TREE),("updater-signature-verification.json",RUN,HEAD,TREE)):
            x=r(n)
            req(x["sourceIdentity"]==h.ident(head,tree) and x["githubRunId"]==str(run) and x["githubRunAttempt"]==1 and x["sourceSha"]==head and x["sourceTree"]==tree and x["platform"]=="linux" and x["outcome"]=="subchecks-passed","signature proof source")
            req(all(x[k]==actual[k] for k in actual),"signature receipt differs from independently verified bytes")
        checks=validate_native(z)
    return {"policy":POLICY,"source":HEAD,"tree":TREE,"run":RUN,"attempt":1,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact signed Linux MR read-only core candidate only; structural-native plus exact visual readback","artifact":{"job":JOB,"id":ART,"size":SIZE,"sha256":DIGEST},"producer":{"run":s.RUN,"job":P_JOB,"id":P_ART,"size":P_SIZE,"sha256":P_DIGEST},"eligible":[checks]}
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
    jobs=h.jobs_of(get,RUN);req(len(jobs)==4 and {j["id"] for j in jobs}=={GATE,JOB,162250959499,162250959536} and all(j["conclusion"]=="skipped" for j in jobs if j["id"] not in (GATE,JOB)),"wrong exact job roster")
    h.exact_job(jobs,GATE,"NON-ADMISSION exact signed-package pilot scope",RUN,HEAD,("Exact reviewed Linux MR review diff scenario scope","Local signed Linux MR review diff guard (UT only)"))
    h.exact_job(jobs,JOB,"NON-ADMISSION released package (linux / core-mr-review-diff)",RUN,HEAD,("Recheck exact reviewed Linux MR review diff checkout before consumer","Authenticate pinned prior producer raw ZIP and independently verify signed payloads again","Prepare exact genuine GitLab CLI for isolated synthetic MR (no app build)","Actual released Linux GUI with owned external AT-SPI and real pointer","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"))
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ART,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ART)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,P_BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (linux)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,P_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,P_NAME,P_DIGEST,P_ART)
    return verify_raw(repo,get(f"actions/artifacts/{ART}/zip"),get(f"actions/artifacts/{P_ART}/zip"),prior_dir)
if __name__=="__main__":
    req(len(sys.argv)==3,"usage: current-consumer.zip prior-producer.zip (offline candidate only)")
    print(json.dumps(verify_raw(ROOT,pathlib.Path(sys.argv[1]).read_bytes(),pathlib.Path(sys.argv[2]).read_bytes(),ROOT/PRIOR),sort_keys=True,indent=2))
