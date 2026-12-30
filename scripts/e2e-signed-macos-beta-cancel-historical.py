"""Composite signed Mac evidence: exact retained Fetch/Pull/Push and fresh Beta/Cancel.

Only read authenticated fixed artifacts. Prior failed jobs remain failed; no
App launch/build, no frozen functional native or physical-device admission.
"""
import hashlib,importlib.util,json,pathlib,re,subprocess,sys,tempfile
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load("historical",HERE/"e2e-historical-scope-audit.py");s=h.signed
req=h.req;sha=h.sha;parse=h.parse
HEAD="74808fa009c32e5ecac8e388aea5297ccade3694";TREE="425fb253ca947056cd72d7bd202492274548efc5";BRANCH="test/e2e-signed-macos-beta-cancel-recovery";RUN=52628785902
OLD_HEAD="d48e02ff8e13e823db1aaa42ace522635b052aad";OLD_TREE="fb18daff93b662f1cf79f8add3557a23b546bb5f";OLD_BRANCH="test/e2e-signed-macos-locator-continuation";OLD_RUN=52573329035
FETCH_HEAD="e9acb9cc80383bc6b50c6528767ca629dcaf719d";FETCH_TREE="54dc46c1261dc2d340d71aa620ca68043e23189a";FETCH_BRANCH="test/e2e-signed-macos-core-matrix";FETCH_RUN=52455330269
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P["macos"];P_BRANCH="test/e2e-signed-package-pilot"
P_NAME=f"nonadmission-signed-package-input-{s.RUN}-attempt-1-macos"
PRIOR="docs/quality/baseline/evidence/historical-signature-proof-015110-015111"
RELEASE_PINS="7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7"
ASSET="5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"
FILE="test/e2e/catalog/historical-signed-macos-beta-cancel-proof.json"
POLICY="signed-macos-beta-cancel-composite-historical-v1"
KEYS={("core-git-local-sync","macos"),("core-worktree-repo","macos")}
MIXED={"core-git-local-sync":"signed-git-local-sync-linux-windows-macos-historical-v1","core-worktree-repo":"signed-worktree-linux-macos-historical-v1"}
# exact prior failure / current successful subcheck archive pins
ROWS={
"fetch-pull":(FETCH_RUN,FETCH_HEAD,FETCH_TREE,FETCH_BRANCH,162271283496,"NON-ADMISSION released package (macos / core-git-local-sync)","failure","Actual released Mac native file-only Fetch Pull Push and dirty Cancel",18117995718,133402,"6ebf3a2d66c5e744bfb38f531927e89108aa854a4d5d143c753217d266bda871",35,"nonadmission-signed-package-ui-52455330269-attempt-1-macos-core-git-local-sync"),
"push":(OLD_RUN,OLD_HEAD,OLD_TREE,OLD_BRANCH,162671053678,"NON-ADMISSION released Mac missing native continuation (core-git-local-sync)","failure","Actual released Mac Sync qualified Tools, Push and dirty Cancel",18166632914,159291,"5746175bc9ca57d2d686a4f082fb869cd27c13fa30bef05043a047bbd1623da2",48,"nonadmission-signed-package-ui-52573329035-attempt-1-macos-continuation-core-git-local-sync"),
"alpha":(OLD_RUN,OLD_HEAD,OLD_TREE,OLD_BRANCH,162671053670,"NON-ADMISSION released Mac missing native continuation (core-worktree-repo)","failure","Actual released Mac Worktree qualified direct linked Worktree opens",18164614786,190587,"21baf2c645146204442fa05b7e01c1e2f279593b750e6574074bcd26288dd4fa",33,"nonadmission-signed-package-ui-52573329035-attempt-1-macos-continuation-core-worktree-repo"),
"cancel":(RUN,HEAD,TREE,BRANCH,162861709554,"NON-ADMISSION released Mac exact Beta and Cancel recovery (core-git-local-sync)","success","Actual released Mac dirty Pull and exact Cancel only",18190042498,260515,"6b2c9914c202f77b92f43bf6836f3246d5328516351bb83643144a7346aceed9",54,"nonadmission-signed-package-ui-52628785902-attempt-1-macos-beta-cancel-recovery-core-git-local-sync"),
"beta":(RUN,HEAD,TREE,BRANCH,162861709648,"NON-ADMISSION released Mac exact Beta and Cancel recovery (core-worktree-repo)","success","Actual released Mac Worktree Alpha setup and exact Beta open",18189739552,342539,"ff9d11d693a70f68d41a55299f52019edb782a545c196ae82a48a4c91413bcf9",40,"nonadmission-signed-package-ui-52628785902-attempt-1-macos-beta-cancel-recovery-core-worktree-repo")}
PARENTS={HEAD:OLD_HEAD,OLD_HEAD:"188a129509feaed087df177ef2e0ced715551d03",FETCH_HEAD:"270abf1cb8b3bd14adf97f8d8746b29f73efc206"}
SOURCES={HEAD:TREE,OLD_HEAD:OLD_TREE,FETCH_HEAD:FETCH_TREE,s.HEAD:s.TREE,h.B:h.BT}
VERIFIERS={
 "e2e-signed-macos-worktree-fixture.py":"9c4ebc1ca629f255926d1aa93184311e7a00cd54f629a33ce96a5af7de3fc9bc",
 "e2e-signed-macos-git-sync-fixture.py":"bbca525503ed1bbd92b8aacb96abb69b7992414d710613bf1aa373334b531e3e",
 "e2e-packaged-macos-portable-delivery.py":"f7f88e0c62979a0a36a659a5f2d949e940cf5a34a0866916456237f258f9d98b",
 "e2e-signed-macos-core-kernel-proof.py":"a4e108ad00e06cafce521782758dd280334e03c97f4de0c44579bb975b6f4be6",
 "e2e-signed-winmac-open-restart-proof.py":"6987678518f90bdaa6e79631ece314b81d7c8ceea7f15e552cfc546ec770f646",
 "e2e-signed-macos-locator-qualification-scope.py":"82f53c133eeed10e2cb49f4ee33467c868cf95847a8b59a0cf8f002be82b7657",
 "e2e-offline-updater-signatures.py":"4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88"}
def context(run,head,branch):
    return {"attempt":1,"dispatchScope":"dedicated-signed-package-nonadmission","head":head,"profile":"daily","ref":"refs/heads/"+branch,"run":run,"source":head}
def write_safe(z,dest):
    dest.mkdir()
    for name in z.namelist():
        p=dest/name;p.parent.mkdir(parents=True,exist_ok=True)
        req(p.resolve().is_relative_to(dest.resolve()),"foreign archive path")
        with p.open("xb") as f:f.write(z.read(name))
def prepare(repo):
    req(h.git(repo,"remote","get-url","origin").decode().strip() in ("https://github.com/flowforever/GitEverything","https://github.com/flowforever/GitEverything.git"),"foreign source origin")
    for source,tree in SOURCES.items():
        q=subprocess.run(["git","-C",str(repo),"rev-parse",source+"^{tree}"],capture_output=True,text=True)
        if q.returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","--no-write-fetch-head","origin",source],check=True,timeout=120)
        req(h.git(repo,"rev-parse",source+"^{tree}").decode().strip()==tree,"wrong exact source")
        if source in PARENTS:req(h.git(repo,"show","-s","--format=%P",source).decode().split()==[PARENTS[source]],"wrong actual native test ancestry")
        if source!=h.B:h.local_source(repo,source,tree,allow_docs=True)
def prior_native(jobs,row):
    run,head,tree,branch,jid,name,outcome,step,*_=row
    matches=[j for j in jobs if j["id"]==jid and j["name"]==name];req(len(matches)==1,"wrong native job identity");j=matches[0]
    req(j["head_sha"]==head and j["run_id"]==run and j["run_attempt"]==1 and j["status"]=="completed" and j["conclusion"]==outcome,"wrong original job outcome")
    req(j["started_at"] and j["completed_at"] and h.api.stamp(j["completed_at"])>=h.api.stamp(j["started_at"]),"wrong job chronology")
    for n,c in (("Authenticate exact prior producer ZIP and current released signatures","success"),(step,outcome),("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")):
        m=[x for x in j["steps"] if x["name"]==n];req(len(m)==1 and m[0]["status"]=="completed" and m[0]["conclusion"]==c,"wrong original native/upload step: "+n)
def producer_link(z,p,row,actual):
    run,head,tree,branch,*_=row
    r=lambda n:parse(z.read(n))
    req(r("source-identity.json")==h.ident(head,tree) and parse(p.read("source-identity.json"))==h.ident(s.HEAD,s.TREE),"source equality differs")
    prov=r("producer-artifact-provenance.json");t=r("transfer-manifest.json")
    req(prov["context"]==context(run,head,branch) and prov["tree"]==tree and prov["platform"]=="macos" and prov["producerContext"]==context(s.RUN,s.HEAD,P_BRANCH) and prov["producerTree"]==s.TREE,"current/prior scope")
    req(prov["reusePolicy"]=="immutable-published-release-prior-producer-v1" and prov["consumerSignatureReverified"] is True and prov["caseResultsReused"] is False,"cached/unsigned")
    meta=prov["producer"];req(tuple(meta[k] for k in ("jobId","artifactId","metadataSize","sha256","conclusion","name"))==(P_JOB,P_ART,P_SIZE,P_DIGEST,"success",P_NAME),"wrong producer pin")
    req(z.read("transfer-manifest.json")==p.read("transfer-manifest.json") and sha(z.read("transfer-manifest.json"))==prov["manifestSha256"] and t["context"]==prov["producerContext"] and t["tree"]==s.TREE and t["producerJobId"]==P_JOB and t["platform"]=="macos","producer manifest")
    req(set(p.namelist())==set(t["files"])|{"transfer-manifest.json"} and all(v=={"sha256":sha(p.read(n)),"size":len(p.read(n))} for n,v in t["files"].items()),"actual producer payload changed")
    req(z.read("download.json")==p.read("download.json") and z.read("producer-signature-verification.json")==p.read("updater-signature-verification.json") and z.read("producer-source-identity.json")==p.read("source-identity.json"),"prior bytes changed")
    for n,d in (("producer-signature-verification.json","producerSignatureProofSha256"),("producer-source-identity.json","producerSourceIdentitySha256"),("updater-signature-verification.json","consumerSignatureProofSha256")):req(sha(z.read(n))==prov[d],"linked signature/source digest differs")
    for n,rn,hd,tr in (("producer-signature-verification.json",s.RUN,s.HEAD,s.TREE),("updater-signature-verification.json",run,head,tree)):
        x=r(n);req(x["sourceIdentity"]==h.ident(hd,tr) and x["githubRunId"]==str(rn) and x["githubRunAttempt"]==1 and x["sourceSha"]==hd and x["sourceTree"]==tr and x["platform"]=="macos" and x["outcome"]=="subchecks-passed","signature receipt context")
        req(all(x[k]==actual[k] for k in actual),"signature receipt differs from independently verified payload")
    pkg=r("native-ui-package-proof.json");req(pkg["context"]==prov["context"] and pkg["sourceTree"]==tree and pkg["signatureProofSha256"]==prov["consumerSignatureProofSha256"] and pkg["producer"]==meta and pkg["asset"]["digest"]=="sha256:"+ASSET,"wrong actual signed package link")
def prior_sync(z,out,oracle,mac,rp,phase):
    r=lambda n:parse(z.read(n))
    phases=("baseline","incoming","fetched","pulled","outgoing")+(("pushed",) if phase=="push" else ())
    states={p:r("sync-"+p+".json") for p in phases};oracle.baseline(states["baseline"])
    for a,b in zip(phases,phases[1:]):oracle.phase_verify(b,states[a],states[b])
    i=r("sync-ingress.json");t=i["runtime"];repo=i["registered"];root=pathlib.Path(repo).parent;bundle=root/"install/GitEverything.app";exe=str(bundle/"Contents/MacOS/gitdesktop-flowforever")
    req(root.parent==pathlib.Path("/Users/runner/work/_temp") and pathlib.Path(repo)==root/"FixtureRepo" and states["baseline"]["remoteUri"]==(root/"FixtureRemote.git").as_uri(),"wrong isolated file remote")
    k=mac.kernel(t["kernelIdentity"],t["pid"],exe);w=r("sync-kernel-readiness.json");win=w["window"];frame=mac.traversal(win["ready"]["axTraversal"])["windowRect"]
    req(win["kernelIdentity"]==w["kernelIdentity"]==k and win["pid"]==t["pid"] and win["window"]==t["window"] and win["foregroundVerified"] is True,"wrong exact native startup")
    cp=r("sync-copied-package.json");req(t["exe"]==exe and t["sourceAssetSha256"]==ASSET and t["packageUnchanged"] is True and t["exeSha256"]==cp["exactExecutableSha256"] and cp["nativeCodeSignVerified"] is cp["readOnlyAttach"] is cp["actualMountReadOnly"] is True and cp["bundle"]==str(bundle),"wrong exact copied signed image")
    owned=lambda x:x["kernelIdentity"]==k and x["pid"]==t["pid"] and x["window"]==t["window"]
    tab=lambda x:owned(x) and x["selected"] is True and x["id"]==rp.ids(repo,"macos")["tab"] and x["role"] in ("AXRadioButton","AXTab","AXTabButton") and mac.contained(frame,x["bounds"])
    req(tab(i["selected"]) and owned(i["screenshot"]) and rp.png(out/"sync-selected.png")["sha256"]==i["screenshot"]["sha256"],"wrong prior selected fixture screenshot")
    rules=({"pushed":("sync-push","Push","AXMenuItem","Repository tools")} if phase=="push" else {"fetched":("sync-fetch","Fetch","AXButton","Sync actions"),"pulled":("sync-pull","Pull — 1 commit to pull from origin/main","AXButton","Sync actions")})
    result={}
    for p,(op,label,role,ancestor) in rules.items():
        loc=r("sync-"+p+"-locator.json");act=r("sync-"+p+"-action.json");sel=r("sync-"+p+"-selection.json");c=loc["control"]
        req(owned(loc) and owned(act) and loc["operation"]==act["operation"]==op and loc["locatorOnly"] is True and act["once"] is True and act["globalInputPosted"] is False and c==act["control"],"wrong prior exact one-shot")
        req(c["pid"]==t["pid"] and c["window"]==t["window"] and c["operation"]==op and c["label"]==label and c["role"]==role and c["ancestorLabel"]==ancestor and c["enabled"] is c["unique"] is c["pressAvailable"] is True and c["actionStatus"]==0 and c["windowBounds"]==frame and mac.contained(frame,c["ancestorBounds"]) and mac.contained(c["ancestorBounds"],c["bounds"]),"wrong prior native control")
        req(tab(sel["selected"]) and sel["registered"]==repo,"wrong prior selected owner")
        if p=="pushed":
            tools=r("sync-tools-action.json");tl=r("sync-tools-locator.json");ts=r("sync-tools-selection.json")
            req(sel["previousPhase"]=="tools" and c["popup"] is True and c["ancestorRole"]=="AXMenu" and sel["selected"]==ts["selected"] and owned(tools) and owned(tl) and tools["operation"]==tl["operation"]=="sync-tools" and tools["once"] is True and tools["globalInputPosted"] is False and tl["control"]==tools["control"],"wrong prior Push menu owner")
        else:req(sel["previousPhase"] is None and c["popup"] is False and c["ancestorRole"]=="AXGroup" and tab(c["repoTab"]),"wrong prior direct Fetch/Pull owner")
        result[p]=sha(z.read("sync-"+p+"-action.json"))
    req(r("sync-failure.json")["baselineAdmission"] is False and r("external-ui-report.json")["baselineAdmission"] is False,"prior failing job not admitted")
    return result
def prior_alpha(z,out,oracle,mac,rp):
    r=lambda n:parse(z.read(n));b=r("wt-baseline.json");oracle.validate_git(b["git"],b["root"])
    t=r("wt-runtime.json");win=r("wt-kernel-readiness.json")["window"];k=mac.kernel(t["kernelIdentity"],t["pid"],t["exe"])
    req(win["kernelIdentity"]==k and win["window"]==t["window"] and win["foregroundVerified"] is True and t["sourceAssetSha256"]==ASSET and t["packageUnchanged"] is True,"wrong prior Alpha source lifetime")
    sel=r("wt-alpha-selected.json");l=r("wt-alpha-locator.json");a=r("wt-alpha-action.json")
    req(all(x["kernelIdentity"]==k and x["pid"]==t["pid"] and x["window"]==t["window"] for x in (sel["selected"],sel["screenshot"],l,a)) and l["control"]==a["control"] and l["locatorOnly"] is True and a["once"] is True and a["globalInputPosted"] is False and a["operation"]=="wt-open-alpha","wrong prior Alpha action/lifetime")
    x=sel["selected"];req(x["id"]==rp.ids(str(pathlib.Path(b["root"])/"FixtureLinkedAlpha"),"macos")["tab"] and x["selected"] is True and x["otherCount"]==0 and x["otherSelected"] is False and sel["git"]==b["git"] and rp.png(out/"wt-alpha.png")["sha256"]==sel["screenshot"]["sha256"],"wrong exact prior Alpha selection/Git")
    req(r("wt-failure.json")["baselineAdmission"] is False,"prior Alpha failing job not admitted")
    return sha(z.read("wt-alpha-action.json"))
def answer(actions,alpha,beta,cancel):
    def pin(row):
        run,head,tree,branch,jid,_,outcome,_,aid,size,digest,crc,_=row
        return {"run":run,"source":head,"tree":tree,"job":jid,"originalJobConclusion":outcome,"id":aid,"size":size,"sha256":digest,"crcMembers":crc}
    return {"policy":POLICY,"run":RUN,"attempt":1,"source":HEAD,"tree":TREE,"caseAdmitted":False,"signedCoreDenominator":27,"functionalCoverageSeparate":True,"scope":"exact composite signed Mac Worktree and local Sync only; prior partial native successes retained, never count seeded operations","producer":{"run":s.RUN,"job":P_JOB,"id":P_ART,"size":P_SIZE,"sha256":P_DIGEST},"artifacts":{k:pin(row) for k,row in ROWS.items()},"eligible":[{"coreId":"core-git-local-sync","platform":"macos","criteria":["file-remote-fetch-pull-push-exact-refs","cancel-dirty-protection-no-write"],"priorNativeActionSha256":actions,"nativeReceiptSha256":cancel,"exactNativeReceipts":True,"normalExitDirtyGitUnchanged":True,"actualSignatureReplay":True,"nativeFetchPullPushRepeated":False},{"coreId":"core-worktree-repo","platform":"macos","criteria":["actual-linked-checkout-exact-common-git-dir","same-branch-other-repo-no-cross-selection","actual-open-linked-worktree"],"priorAlphaNativeActionSha256":alpha,"nativeReceiptSha256":beta,"exactNativeReceipts":True,"normalExitGitUnchanged":True,"actualSignatureReplay":True,"priorAlphaCreditRepeated":False}]}
def verify_raw(repo,raws,producer_raw,prior_dir):
    for head,tree in SOURCES.items():
        if head!=h.B:h.local_source(repo,head,tree,allow_docs=True)
    prior=s.prior_proof(prior_dir);pins=(repo/"test/e2e/packaged/releases.json").read_bytes();req(sha(pins)==RELEASE_PINS,"release pin drift")
    req(set(raws)==set(ROWS),"wrong composite raw roster")
    with tempfile.TemporaryDirectory() as tmp,h.open_zip(producer_raw,P_SIZE,P_DIGEST,limit=109379549) as p:
        req(len(p.namelist())==12,"wrong producer roster");base=pathlib.Path(tmp);v=base/"verifiers";v.mkdir()
        for name,digest in VERIFIERS.items():
            b=h.git(repo,"show",HEAD+":scripts/"+name);req(sha(b)==digest,"exact reviewed verifier bytes changed");(v/name).write_bytes(b)
        mods={n:load(n,v/(n+".py")) for n in ("e2e-signed-macos-worktree-fixture","e2e-signed-macos-git-sync-fixture","e2e-signed-macos-core-kernel-proof","e2e-signed-winmac-open-restart-proof","e2e-offline-updater-signatures")}
        prod=base/"producer";write_safe(p,prod);actual=mods["e2e-offline-updater-signatures"].verify_pair_bytes(prod,(prior_dir/"fork-public-key.b64").read_bytes(),pins,repo/"docs/quality/baseline/manifest.json",["macos"])
        req(actual=={**prior,"platformsVerified":["macos"],"releases":[{**x,"assets":[a for a in x["assets"] if a["platform"]=="macos"]} for x in prior["releases"]]},"actual crypto differs from frozen prior")
        mac=mods["e2e-signed-macos-core-kernel-proof"];rp=mods["e2e-signed-winmac-open-restart-proof"];wt=mods["e2e-signed-macos-worktree-fixture"];sy=mods["e2e-signed-macos-git-sync-fixture"];actions={}
        for name,row in ROWS.items():
            _,_,_,_,_,_,_,_,_,size,digest,crc,_=row
            with h.open_zip(raws[name],size,digest) as z:
                req(len(z.namelist())==crc,"wrong native CRC member roster");producer_link(z,p,row,actual);out=base/name;write_safe(z,out)
                if name in ("fetch-pull","push"):actions.update(prior_sync(z,out,sy,mac,rp,name))
                elif name=="alpha":alpha=prior_alpha(z,out,wt,mac,rp)
                else:
                    oracle,receipt=(sy,"signed-macos-local-sync-continuation.json") if name=="cancel" else (wt,"signed-macos-worktree-continuation.json")
                    result=oracle.verify_receipts(out);req(result==parse(z.read(receipt)) and result["baselineAdmission"] is result["caseAdmitted"] is False,"missing exact completed receipt")
                    marker=parse(z.read("external-ui-report.json"));req(marker["run"]==str(RUN) and marker["sourceSha"]==HEAD and marker["outcome"]=="missing-subchecks-passed" and marker["baselineAdmission"] is False and len(marker["checks"])==1 and marker["checks"][0]["caseAdmitted"] is False and marker["checks"][0]["caseId"]==("GE-GIT-002" if name=="cancel" else "GE-WT-001"),"wrong exact native result marker")
                    if name=="cancel":cancel=sha(z.read(receipt))
                    else:beta=sha(z.read(receipt))
        req(set(actions)=={"fetched","pulled","pushed"},"missing actual prior action");return answer(actions,alpha,beta,cancel)
def audit(repo,prior_dir,get=h.old.github_get):
    prepare(repo);raw={}
    current_jobs=h.jobs_of(get,RUN);req(len(current_jobs)==3 and {x["id"] for x in current_jobs}=={162861564310,162861709554,162861709648},"wrong exact recovery job roster")
    h.exact_job(current_jobs,162861564310,"NON-ADMISSION exact Mac exact Beta and Cancel recovery scope",RUN,HEAD,("Exact reviewed two failure-only no-build recovery scope","Exact offline Beta and Cancel recovery scope and fixture guards"))
    for name,row in ROWS.items():
        run,head,tree,branch,jid,_,conclusion,_,aid,size,digest,_,artifact=row
        actual=h.exact_run(get,run,head,tree,branch);req(actual["status"]=="completed" and actual["conclusion"]==conclusion,"wrong original run conclusion")
        prior_native(h.jobs_of(get,run),row);h.exact_artifact(get,h.arts_of(get,run),run,head,aid,artifact,size,digest);h.upload_log(get,jid,artifact,digest,aid)
        raw[name]=get(f"actions/artifacts/{aid}/zip")
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,P_BRANCH)
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,"NON-ADMISSION signed package producer (macos)",s.RUN,s.HEAD,("Download and independently verify exact immutable signed release pair (Unix)","Bind transfer manifest to actual current producer job"))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,P_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,P_NAME,P_DIGEST,P_ART)
    return verify_raw(repo,raw,get(f"actions/artifacts/{P_ART}/zip"),prior_dir)

PROOF_SHA="8e8ac69e8c86ed92cd39af471087cdba5b9ca326130d7872811d30e28dfab8d1"
def proof(root):
    b=(root/FILE).read_bytes();req(sha(b)==PROOF_SHA,"exact composite Mac signed proof bytes changed");return parse(b)
def expected(root,case,platform):
    req((case,platform) in KEYS,"unreviewed Mac signed cell");proof(root)
    return {"id":case,"platform":platform,"conclusion":"passed","scope":"signed-production-critical-delivery","baselineSha":h.B,"baselineTree":h.BT,"policy":POLICY,"runId":RUN,"runAttempt":1,"testedSourceSha":HEAD,"testedTree":TREE,"proofFile":FILE,"proofSha256":PROOF_SHA}
if __name__=="__main__":
    req(sys.argv[1:]==["--audit"],"only exact read-only composite audit is supported")
    result=audit(ROOT,ROOT/PRIOR);req(result==proof(ROOT),"actual composite proof differs");print(json.dumps(result,sort_keys=True,indent=2))
