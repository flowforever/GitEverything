"""One-time #378 current-product successor reuse, not historical admission.
Only actual old completed successful jobs, immutable raw, exact reviewed
test-only successor. No build, launch, stable signature or fresh credit.
"""
import hashlib,importlib.util,io,json,os,pathlib,re,stat,subprocess,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
WORKFLOW=".github/workflows/e2e-regression.yml"
PREVIEW_WORKFLOW=".github/workflows/push-preview.yml"
SCRIPT="scripts/e2e-pr378-successor-retention.py"
TEST="scripts/e2e-pr378-successor-retention.test.py"
OID=re.compile(r"[0-9a-f]{40}\Z")
MODE={"100644","100755"}
REPO="flowforever/GitEverything"
REPO_ID=1460836179
OWNER_ID=1191872
PR=378
BRANCH="fix/agent-history-safe-recovery-static-docs"
BASE="20c054cec1e8104ff07066819bd16c46a04b01de"
OLD_HEAD="7c922ba709c081aa9055f7b5057a32da1fec1f6c"
OLD_PARENT="19404bb3400069f3f89c957f697cabe0c9fc9a33"
OLD_PARENT_TREE="51f5b4e27d4422849e26972bd24cc0c77e00ca4a"
OLD_SOURCE="cd3ae93a26c510472045267756ae965e0c006905"
OLD_TREE="57cdf5e556e3454ceb5c2c9d6fd8f4a3b752f0d3"
FAILED_SUCCESSOR="77ea3e262ccec0384352b8b284aacdf7c6a230b0"
FAILED_SUCCESSOR_TREE="ec5f347a7cfe7367460098d32f798f609532c449"
def require(ok,reason):
    if not ok:raise ValueError(reason)
def exact_checkout(event, env, old_source, old_head, current, current_head):
    """Pure predicate using already read exact git object data; recheck actual
    source Git objects before use. No action, no permission or grant."""
    require(env.get("GITHUB_EVENT_NAME")=="pull_request" and
            env.get("GITHUB_REPOSITORY")==REPO and
            env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and
            env.get("GITHUB_HEAD_REF")==BRANCH and
            env.get("GITHUB_BASE_REF")=="master" and
            env.get("GITHUB_REF")==f"refs/pull/{PR}/merge" and
            env.get("GITHUB_RUN_ATTEMPT")=="1" and
            env.get("GITHUB_ACTIONS")=="true" and
            env.get("RUNNER_ENVIRONMENT")=="github-hosted","wrong exact workflow identity")
    p=event["pull_request"]
    require(event["number"]==p["number"]==PR and event["repository"]["id"]==REPO_ID and
            event["repository"]["owner"]["id"]==OWNER_ID and
            p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and
            p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER_ID and
            p["head"]["ref"]==BRANCH and p["base"]["ref"]=="master" and
            p["base"]["sha"]==BASE,"wrong exact PR event")
    require(old_source=={"sha":OLD_SOURCE,"tree":OLD_TREE,"parents":[BASE,OLD_HEAD]} and
            old_head["sha"]==OLD_HEAD and old_head["tree"]==OLD_TREE and old_head["parents"]==[OLD_PARENT],
            "wrong immutable prior source")
    require(OID.fullmatch(current_head["sha"]) and OID.fullmatch(current_head["tree"]) and
            OID.fullmatch(current["sha"]) and p["head"]["sha"]==current_head["sha"] and
            current_head["sha"]!=OLD_HEAD and current_head["parents"]==[FAILED_SUCCESSOR] and
            current["parents"]==[BASE,current_head["sha"]] and current["tree"]==current_head["tree"] and
            current["sha"]==env.get("GITHUB_SHA"),"wrong exact one-child checkout")

def exact_delta(old, new, approved):
    """old/new: complete ls-tree path->(mode,blob). Approved is a literal
    independently reviewed map of old/new entries, never input from a user,
    an event or a package. Empty unprovisioned set always refuses."""
    require(approved and type(approved) is dict,"no exact reviewed correction pins")
    changed={p for p in old.keys()|new.keys() if old.get(p)!=new.get(p)}
    require(changed==set(approved),"mixed or incomplete correction paths")
    for path,(before,after) in approved.items():
        require(type(path) is str and path and not path.startswith("/") and ".." not in path.split("/") and
                old.get(path)==before and new.get(path)==after,"wrong exact correction blob")
        for value in (before,after):
            if value is not None:
                require(type(value) is tuple and len(value)==2 and value[0] in MODE and
                        OID.fullmatch(value[1]),"wrong exact correction type")

def exact_both_deltas(old_head, new_head, old_tested, new_tested, approved):
    # Even a correct allowlist cannot waive a divergent synthetic merge.
    require(old_head==old_tested and new_head==new_tested,"different tested and head source trees")
    exact_delta(old_head,new_head,approved)

RUN=52506439480
NATIVE={"windows":(162441339630,(18139119970,1199815,"0442101feb2a72c9cd1262a0f120e9d86a28e51b6be2581d24a4ce3bbd6ab49c",43),{"native-case-evidence.json":("9edd6a63706111c7185f17d5770a9ccb7e1e5f0738fcbed908b119b92393ea6d",19)}),
 "macos":(162441339652,(18141660860,1878397,"c5fba90d8c9a198a4f3a356d71444b9f49a64f20a6ce3899c49ab84b58fc93b6",45),{"native-fresh-case-evidence.json":("1e0f1b1f165ceaaf22bd9d666e5c416f4a771a404a2ffdc9d69811575c9eb2d1",1),"native-seeded-case-evidence.json":("4b07c727132b27e3bed28f31d746e39a25395f9949854ae506c3699030233dcb",18)})}
ROWS={
 "linux":(162441104700,"GitDesktop-Flowforever-linux-x86_64.AppImage",3,
          (18138699110,105650630,"07ca4f68dd532365cab3056ed61330b3c59e8f970d8528848b971aeecfaf8538",6),
          (18140115565,905710,"78f874ceb2103032a068b348549b31b9e0997d9f5fffb0986deb7b84ff916185",42)),
 "windows":(162441104683,"GitDesktop-Flowforever-windows-x86_64.exe",5,
          (18140435056,20704420,"b8dc4aaaab398cb43a739757edd8e10d448cdc951d988aa7b97a8b7bb1a004f6",6),
          (18140320755,132044,"ea40ae64bf39211dd9d1134e2bd19e694e39d3416e1ec5508886f2ec6ecef372",19)),
 "macos":(162441104560,"GitDesktop-Flowforever-macos-universal.dmg",3,
          (18141877934,54483379,"eefc7cbb5323b2e0b2f2ebee0b5c369d693e4eba05155d4461db04870d5fed5e",6),
          (18141487543,346287,"20432b88b6b5460956e88363d525b219a08ae2b08caf9f62ccbbaaf208a2f5ee",30))}
def sha(b):return hashlib.sha256(b).hexdigest()
def hash_file(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def archive(raw,pin):
    aid,size,digest,count=pin
    require(len(raw)==size and sha(raw)==digest,"exact archive digest mismatch")
    z=zipfile.ZipFile(io.BytesIO(raw)); rows=z.infolist()
    require(len(rows)==len(set(z.namelist()))==count and sum(x.file_size for x in rows)<=512*1024*1024 and
            all(not x.is_dir() and not stat.S_ISLNK(x.external_attr>>16) and
                not pathlib.PurePosixPath(x.filename).is_absolute() and
                ".." not in pathlib.PurePosixPath(x.filename).parts and "\\" not in x.filename for x in rows) and
            z.testzip() is None,"unsafe archive/CRC")
    return z
def load(z,n):return json.loads(z.read(n))
def payload(z,n):
    with z.open(n) as f:return hashlib.file_digest(f,"sha256").hexdigest()
def replay(raw,slot):
    job,name,count,sealed,consumer=ROWS[slot]
    with archive(raw(sealed),sealed) as a,archive(raw(consumer),consumer) as b:
        require(set(a.namelist())=={name,name+".sig","source.json","config.json","pr-candidate-pair.json","candidate.key.pub"},"wrong exact sealed roster")
        pair=load(a,"pr-candidate-pair.json");source=load(a,"source.json");e=load(b,f"packaged-{slot}-evidence.json")
        common={"sourceSha":OLD_SOURCE,"sourceTree":OLD_TREE,"headSha":OLD_HEAD,"baseSha":BASE,"prNumber":378,
                "runId":str(RUN),"attempt":"1","job":"packaged-"+slot,"platform":slot,
                "releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
        require(all(pair[k]==source[k]==v for k,v in common.items()) and
                pair==load(b,"pr-candidate-pair.json")==e["packagePair"]["pair"],"wrong old sealed/consumer source and pair")
        require(pair["candidateAsset"]=={"name":name,"bytes":a.getinfo(name).file_size,
                "sha256":payload(a,name),"signatureSha256":payload(a,name+".sig")},"wrong package payload digest")
        require(pair["signing"]=={"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,
                "candidatePublicKeySha256":payload(a,"candidate.key.pub"),"candidateConfigSha256":payload(a,"config.json")} and
                source["configDigest"]==payload(a,"config.json"),"wrong prior actual verified signature/config receipt")
        require(e["sourceSha"]==OLD_SOURCE and e["githubRunId"]==str(RUN) and e["platform"]==slot and
                e["packagePair"]["candidate"] is True and len(e["checks"])==count and
                all(x["result"]=="passed" for x in e["checks"]),"wrong old actual package checks")
        profiles=[load(b,"profile-preservation-"+x+".json") for x in ("old","upgrade","rollback")]
        require(all(sum(v is True for v in p.values())==7 for p in profiles) and
                len({p["sessionSha256"] for p in profiles})==1,"wrong actual profile checks")
    return {"slot":slot,"oldJob":job,"sealedArtifact":sealed[0],"consumerArtifact":consumer[0],
            "checks":count,"freshPackageBuild":False,"freshConsumer":False,"caseAdmitted":False}
def native_replay(raw,slot):
    job,pin,reports=NATIVE[slot]
    with archive(raw(pin),pin) as z:
        require({n for n in z.namelist() if n.endswith("case-evidence.json")}==set(reports),"wrong exact old native report roster")
        total=0
        for n,(digest,count) in reports.items():
            data=z.read(n); require(sha(data)==digest,"old native report digest mismatch");r=json.loads(data)
            require(r["schemaVersion"]==1 and r["platform"]==slot and r["layer"]=="native" and
                    r["githubRunId"]==str(RUN) and r["sourceSha"]==OLD_SOURCE and r["sourceTree"]==OLD_TREE and
                    r["outcome"]=="subchecks-passed","wrong exact old native source/result")
            identity=r["sourceIdentity"]
            require(identity["sourceSha"]==OLD_SOURCE and identity["sourceTree"]==OLD_TREE and
                    identity["productEquivalent"] is False and identity["releaseVerified"] is False,
                    "wrong old exact native source scope")
            require(len(r["checks"])==count and all(x["result"]=="passed" and isinstance(x["details"],dict) for x in r["checks"]),
                    "wrong old actual native check roster")
            if slot=="macos":
                require(r["phase"]==("fresh" if "fresh" in n else "seeded") and r["runtimeMacDataStoreIdentityApplied"] is True and
                        r["instrumentation"]==load(z,"test-instrumentation.json") and
                        r["instrumentation"]["sourceSha"]==OLD_SOURCE and r["instrumentation"]["existingPackageIdentitiesUnchanged"] is True,
                        "wrong old Mac native instrumentation")
            total+=count
        require(total==19,"old prior complete native roster missing")
    return {"slot":"native-"+slot,"oldJob":job,"nativeArtifact":pin[0],"checks":total,"freshExecution":False,"caseAdmitted":False}

# Exact independently reviewed V2 corrections. Both full Rust blobs and the
# single cfg(test) prefix are explicitly checked; not generic test stripping.
CORRECTIONS={
 "src-tauri/src/sessions.rs":("f08d6d5d4cff1f766d08bf58bbaf255eec08cecc","11e412c3aba533a627c7a5ba55683c6590842c4d"),
 "src/test/session-defaults.test.tsx":("ce764805d8a9a61b3f2b6a3a9870fd51a0ffdbd7","63cd65bb6cb84e4957a1e601ec347c658c64c133"),
 "test/apple-repo-browser/agent-remaining-semantic-check.mjs":("265a8febf8c21496791f4bad21054306466a97b1","b88db52f39e67b646b080ea89672fec6d0a44d5a"),
 "test/apple-repo-browser/agent-remaining-semantic.tsx":("51f0484c0279363083da0e486a8e7dc58d36ed79","46247ab42109a891bb180c75947cf70907f846e6"),
 "test/apple-review-browser/check-preferences.mjs":("96a1c02f71374a9cfbf672a5472d890ed6cdafe8","7ae7794bdc3701d274e54a8c0d6ebbf0a49ba51b"),
 "test/e2e/catalog/cases.json":("86874d19764bbd56fa33feeb2026be2f0806d13c","a285c8641811859276d3b2496a2cd0fb0ca510f4"),
 "test/e2e/changes/agent-history-damaged-load.json":("8f96176c47ff8a795b80fb7502ff699268fa3366","6f04f7ce9271f75dd33a65443ac0efe52360af56"),
 "scripts/e2e-native-branch.mjs":("7c5428c96a6c04d6137f9a95e5d5a30206c04abe","37024dc17e00499c8179857bd5bb81ec3f23ec1e"),
 "scripts/e2e-native-branch-discard-diagnostic.mjs":(None,"90f849acad5a3d8658a2705ed5f125d67586cb3a"),
 "scripts/e2e-native-branch-discard-diagnostic.test.mjs":(None,"1bb36949ed5ff2bbf72c3f1b0fe267f9f013ff42"),
 "scripts/e2e-historical-proof-scope.test.py":("3b13b81571dd9d76e64660145a190ff6ce932d82","93096d1774d10c766231c0cfda06e6a1ccc450d4")}
WORKFLOW_NORMALIZED_SHA="0ac203159848342b0ec0999005c5f484842ec820896eb7ed6bf6ed76cabd8189"
PREVIEW_NORMALIZED_SHA="45f300eba8e416fa4a8ecb339512aedbdec82b6bdce191e7848226db0c990f76"
TEST_SHA="d41ddcc8b8f4f843547f3065b4635871448dd4aa64922036a84254c60a381368"
PREFIX_SHA="7cdf570bc46cf57be440ecbca758cd0778d1a8cb5ddcf8f04cd475063533f5eb"
def git(*a):
    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_")}
    return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*a],env=env,timeout=60)
def commit(ref):
    require(OID.fullmatch(ref) is not None,"wrong source ref")
    # Raw commit headers retain ordered parents even on shallow checkout.
    raw=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    trees=[x[5:].decode("ascii") for x in raw if x.startswith(b"tree ")]
    parents=[x[7:].decode("ascii") for x in raw if x.startswith(b"parent ")]
    require(git("cat-file","-t",ref).strip()==b"commit" and len(trees)==1 and
            OID.fullmatch(trees[0]) and all(OID.fullmatch(x) for x in parents),"wrong exact commit headers")
    return {"sha":ref,"tree":trees[0],"parents":parents}
def ensure_old_synthetic():
    # Pull refs/378/merge can move. The original exact tested Git object
    # is recoverable by its immutable SHA from the canonical public repo.
    try:git("cat-file","-e",OLD_SOURCE+"^{commit}")
    except subprocess.CalledProcessError:
        git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",OLD_SOURCE)
    require(commit(OLD_SOURCE)=={"sha":OLD_SOURCE,"tree":OLD_TREE,"parents":[BASE,OLD_HEAD]},
            "wrong original tested synthetic merge object")
def tree(ref):
    result={}
    for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,path=row.split(b"\t",1);mode,kind,blob=meta.decode().split()
        p=path.decode("utf-8","strict")
        require(p not in result and OID.fullmatch(blob) and kind in ("blob","commit"),"wrong exact tree entry")
        result[p]=(mode,blob)
    return result
def blob(ref,path):return git("show",ref+":"+path)
def sha_path(path):return sha(path.read_bytes())
def check_source(event,env):
    ensure_old_synthetic()
    old=commit(OLD_HEAD);old_tested=commit(OLD_SOURCE)
    require(commit(FAILED_SUCCESSOR)=={"sha":FAILED_SUCCESSOR,"tree":FAILED_SUCCESSOR_TREE,"parents":[OLD_HEAD]},"wrong exact failed source-only successor")
    require(commit(OLD_PARENT)=={"sha":OLD_PARENT,"tree":OLD_PARENT_TREE,"parents":[BASE]},"wrong original two-commit product parent")
    head=event["pull_request"]["head"]["sha"];current=env["GITHUB_SHA"]
    exact_checkout(event,env,old_tested,old,commit(current),commit(head))
    require(git("rev-parse","HEAD").decode().strip()==current,"wrong actual checked out source")
    before=tree(OLD_HEAD);after=tree(head)
    pins={p:(("100644",a) if a else None,("100644",b)) for p,(a,b) in CORRECTIONS.items()}
    # Script/test exact working bytes; normalized workflow pin avoids circular
    # digest: exactly one checksum literal is substituted, nowhere else.
    for p in (SCRIPT,TEST,WORKFLOW,PREVIEW_WORKFLOW):
        require(after[p][0]=="100644" and blob(head,p)==(ROOT/p).read_bytes(),"wrong checked out guard bytes")
        pins[p]=(before.get(p),after[p])
    sc=sha_path(ROOT/SCRIPT)
    for workflow,expected in ((WORKFLOW,WORKFLOW_NORMALIZED_SHA),(PREVIEW_WORKFLOW,PREVIEW_NORMALIZED_SHA)):
        w=blob(head,workflow)
        require(w.count(sc.encode())==1 and sha(w.replace(sc.encode(),b"__GUARD_SHA__"))==expected,"wrong exact normalized workflow gate")
    require(sha_path(ROOT/TEST)==TEST_SHA,"wrong exact guard test pin")
    exact_both_deltas(before,after,tree(OLD_SOURCE),tree(current),pins)
    prior=tree(FAILED_SUCCESSOR)
    require({n for n in prior.keys()|after.keys() if prior.get(n)!=after.get(n)}==
            {SCRIPT,TEST,WORKFLOW,PREVIEW_WORKFLOW,"scripts/e2e-historical-proof-scope.test.py"},
            "wrong exact five-path preflight correction")

    path="src-tauri/src/sessions.rs";a=blob(OLD_HEAD,path);b=blob(head,path);marker=b"#[cfg(test)]\nmod tests {"
    require(a.count(marker)==b.count(marker)==1 and a.split(marker)[0]==b.split(marker)[0] and
            sha(a.split(marker)[0])==PREFIX_SHA and
            sha(a)=="0b278ed10b9d28273c19bc477f5a1db6acd5a63adeadab836079ff029cbb8816" and
            sha(b)=="46baa0f78c63440839c33195fc241b05f812b9756bd7f4870117476e7f89fe10","wrong exact cfg(test) correction")
    require(not git("status","--porcelain","--untracked-files=no").strip(),"dirty checked out source")
# Exact upload log checks use original authenticated API GET only.
spec=importlib.util.spec_from_file_location("api",ROOT/"scripts/e2e-historical-proof-primitives.py");api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
CONTEXT={"run":RUN,"attempt":1,"head":OLD_HEAD,"source":OLD_SOURCE}
CONSUMER={"linux":"Launch both actual pinned AppImages offline","windows":"Actual NSIS install, in-place upgrade, launch and uninstall","macos":"Actual DMG copy, replacement and visible bundle window"}
NATIVE_STEP={"windows":"Actual WebView2 GUI plus isolated Git index","macos":"Actual WKWebView GUI with isolated fixture and Git index"}
def step(job,name):
    row=api.exact_one(job["steps"],name,"old actual step")
    require(row["status"]=="completed" and row["conclusion"]=="success","old step not successful")
def old_context(get):
    r=json.loads(get(f"actions/runs/{RUN}"))
    require(r["id"]==RUN and r["run_attempt"]==1 and r["head_sha"]==OLD_HEAD and
            r["head_branch"]==BRANCH and r["event"]=="pull_request" and r["path"].split("@")[0]==WORKFLOW and
            r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID and r["status"]=="completed" and
            r["conclusion"]=="failure","wrong old actual terminal run")
    return api.listed(get,f"actions/runs/{RUN}/attempts/1/jobs","jobs"),api.listed(get,f"actions/runs/{RUN}/artifacts","artifacts")
def checkout_log(log,head):
    # workflow_dispatch checkout emits ref rev-parse before actual HEAD log;
    # pin the unique checkout HEAD command and its immediate result, not count
    # all occurrences of the SHA in the job output.
    lines=log.decode("utf-8","strict").splitlines()
    command=re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z \[command\](?:/usr/bin/git|/usr/local/bin/git|"C:\\Program Files\\Git\\bin\\git\.exe") log -1 --format=%H$')
    found=[i for i,line in enumerate(lines) if command.fullmatch(line)]
    require(len(found)==1 and found[0]+1<len(lines) and
            re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z "+head,lines[found[0]+1]) is not None,
            "wrong exact actual checkout HEAD")
def upload(log,name,aid,size,digest):
    s=log.decode("utf-8","strict");start=list(re.finditer(r"Uploading artifact: "+re.escape(name)+r"\.zip(?:\r?\n|$)",s))
    end=list(re.finditer(r"Artifact "+re.escape(name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",s))
    require(len(start)==len(end)==1 and start[0].end()<end[0].start() and end[0][1]==str(aid),"wrong exact old upload")
    mid=s[start[0].end():end[0].start()]
    require("Uploading artifact:" not in mid and re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",mid)==[digest] and
            s.count(f"Final size is {size} bytes. Artifact ID is {aid}")==1,"wrong exact old upload digest/size")
def fetch_raw(get,log,artifacts,pin,name,context=CONTEXT):
    aid,size,digest,_=pin;info={"artifactId":aid,"metadataSize":size,"sha256":digest,"name":name}
    a=api.exact_one(artifacts,name,"old exact artifact");b=json.loads(get(f"actions/artifacts/{aid}"))
    require(api.validate_artifact(a,name,context)==api.validate_artifact(b,name,context)==info and
            a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong exact old artifact metadata")
    upload(log,name,aid,size,digest)
    return get(f"actions/artifacts/{aid}/zip")
def verify_slot(kind,slot,jobs,artifacts,get,logs):
    if kind=="native" and slot=="linux":return verify_retained_linux(get,logs)
    if kind=="packaged":
        row=ROWS[slot];jid=row[0];jobname="packaged-"+slot;pins={row[3]:f"unpublished-pr-candidate-{slot}-{RUN}-attempt-1",row[4]:f"e2e-packaged-{slot}-{RUN}-attempt-1"}
        steps=(f"Build and verify one disposable candidate installer ({slot})",CONSUMER[slot])
    else:
        row=NATIVE[slot];jid=row[0];jobname="native-"+slot;pins={row[1]:f"e2e-native-{slot}-{RUN}-attempt-1"}
        steps=(NATIVE_STEP[slot],)
    j=api.exact_one(jobs,jobname,"old exact job")
    require(j["id"]==jid,"wrong exact old job")
    api.validate_job(j,jobname,CONTEXT)
    for name in steps:step(j,name)
    log=logs(f"actions/jobs/{jid}/logs")
    checkout_log(log,OLD_SOURCE)
    raw=lambda pin:fetch_raw(get,log,artifacts,pin,pins[pin])
    return replay(raw,slot) if kind=="packaged" else native_replay(raw,slot)
# Exact separately executed retained Linux producer and consumer, not a
# green claim for the original failed #378 native job.
LINUX_PRODUCER="8856ae5f375749a76775d15ea72058feaffacd13"
LINUX_PRODUCER_TREE="89b8026fa2e4fcdc0fb242adf8d544dc78532b1d"
LINUX_PARENT="614fe0da0133c4d7786b3caa787723bd896cdd55"
LINUX_PARENT_TREE="1ad8ebd6d5480aeef0332dd6f1715048b7d3adb6"
LINUX_SOURCE="b86bfd924a711e1ad1b0328faf204e4e31cdcaac"
LINUX_TREE="2e6299f61eb3da4de761dcac28b453a5a176f17f"
LINUX_PRODUCER_RUN=52519335445
LINUX_RUN=52525687415
LINUX_PRODUCER_JOB=162484496130
LINUX_JOB=162506115962
LINUX_PRODUCER_PIN=(18145295730,103321687,"46cdbd5c1d090933e7f529b719f88f2b597d6ed9984a938baa41a85ff63750b3",4)
LINUX_PIN=(18145573271,1407089,"bee74a800a23c4108744bc60133e2921e177e40b5cc5d5d4509ef7ee4de3cf65",48)
LINUX_MANIFEST_SHA="7466e8495babe8bed7223444edeb0c09bee0766cbe2e19e6348c1f84b26797bd"
LINUX_FILES={"gitdesktop":{"size":100938544,"sha256":"063d86fc4a8807434fde221840bb45d9f69944cf84d83695b5122cd33cc189e2"},
 "tauri-driver":{"size":2379664,"sha256":"1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5"},
 "test-config.json":{"size":193,"sha256":"051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c"}}
LINUX_PRODUCER_CONTEXT={"attempt":1,"productTree":OLD_TREE,"repository":REPO,"run":LINUX_PRODUCER_RUN,"sha":LINUX_PRODUCER,"tree":LINUX_PRODUCER_TREE}
LINUX_DIAGNOSTIC_PATHS={"scripts/e2e-native-branch.mjs","scripts/e2e-native-branch-discard-diagnostic.mjs","scripts/e2e-native-branch-discard-diagnostic.test.mjs"}
LINUX_DRIVER_FILES={
 "scripts/e2e-native-branch-discard-diagnostic.mjs":"ae129ad3cd5f4560c0ebd8f8918d8c22fc21fdf7ea45f03c8138c38df40650a9",
 "scripts/e2e-native-branch-discard-diagnostic.test.mjs":"c426b12617391ab61cc1b975f8cd84c9a2af247db681655307ef3ba80a137252",
 "scripts/e2e-native-branch.mjs":"1d554da7b705914b52f3d7263d4603846dc943baf1d9782a3d6c1434e789c1f3",
 "scripts/e2e-native-linux-retained.py":"8555ab6fb27b8884fa2aa773d4106f19635afffa18f8a6fc755cc6ff15c28a45",
 "scripts/e2e-native-linux-retained.test.py":"0bc4ff7a2019722eaeee82efa9813c569e8d45820a7e0b1e986f02c4d5df4115",
 "scripts/e2e-native-linux.sh":"fa33c1cb6ef5ea15b6ff6987c1598eedba49cfb147e873893e870ddc3af5c562"}
LINUX_SCOPE_CONTEXT={"sourceSha":LINUX_SOURCE,"sourceTree":LINUX_TREE,"producerSha":LINUX_PRODUCER,"producerTree":LINUX_PRODUCER_TREE,"baselineAdmission":False}
def linux_source_check():
    # Fetch only exact known public commits if not present in hosted full history.
    for ref in (LINUX_PRODUCER,LINUX_PARENT,LINUX_SOURCE):
        try:git("cat-file","-e",ref+"^{commit}")
        except subprocess.CalledProcessError:git("fetch","--no-tags","https://github.com/"+REPO+".git",ref)
    require(commit(LINUX_PRODUCER)=={"sha":LINUX_PRODUCER,"tree":LINUX_PRODUCER_TREE,"parents":[OLD_HEAD]} and
            commit(LINUX_PARENT)=={"sha":LINUX_PARENT,"tree":LINUX_PARENT_TREE,"parents":[LINUX_PRODUCER]} and
            commit(LINUX_SOURCE)=={"sha":LINUX_SOURCE,"tree":LINUX_TREE,"parents":[LINUX_PARENT]},"wrong exact retained Linux ancestry")
    def diff(a,b):
        x,y=tree(a),tree(b);return {n for n in x.keys()|y.keys() if x.get(n)!=y.get(n)}
    producer_controls={WORKFLOW,"scripts/e2e-native-linux.sh","scripts/e2e-native-linux-retained.py","scripts/e2e-native-linux-retained.test.py"}
    consumer_controls={WORKFLOW,"scripts/e2e-native-linux.sh","scripts/e2e-native-linux-consumer.py","scripts/e2e-native-linux-consumer.test.py"}
    require(diff(OLD_HEAD,LINUX_PRODUCER)==LINUX_DIAGNOSTIC_PATHS|producer_controls and
            diff(LINUX_PRODUCER,LINUX_PARENT)==consumer_controls and
            diff(LINUX_PARENT,LINUX_SOURCE)==consumer_controls and
            diff(OLD_HEAD,LINUX_SOURCE)==LINUX_DIAGNOSTIC_PATHS|producer_controls|consumer_controls,
            "wrong retained Linux test-only delta")
    require({p:sha(blob(LINUX_PRODUCER,p)) for p in LINUX_DRIVER_FILES}==LINUX_DRIVER_FILES,"wrong original producer driver inputs")
    for path in LINUX_DIAGNOSTIC_PATHS:
        require(tree(LINUX_SOURCE)[path]==tree(LINUX_PRODUCER)[path]==tree("HEAD")[path]==("100644",CORRECTIONS[path][1]),
                "successor diagnostic differs from actually executed source")
def pinned_json(z,name,digest):
    raw=z.read(name);require(sha(raw)==digest,"wrong exact retained Linux report digest")
    return json.loads(raw)
def retained_linux_replay(producer_raw,consumer_raw):
    with archive(producer_raw,LINUX_PRODUCER_PIN) as a:
        require(set(a.namelist())==set(LINUX_FILES)|{"manifest.json"} and
                all(stat.S_IFMT(i.external_attr>>16)==stat.S_IFREG and (i.external_attr>>16)&0o777==0o400 and not i.flag_bits&1 for i in a.infolist()),
                "wrong original sealed developer producer roster/type")
        manifest=pinned_json(a,"manifest.json",LINUX_MANIFEST_SHA)
        require(manifest["context"]==LINUX_PRODUCER_CONTEXT and manifest["files"]==LINUX_FILES and
                manifest["productionPackage"] is False and manifest["baselineAdmission"] is False,"wrong exact original producer manifest")
        bi=manifest["buildInputs"]
        require(bi["productTree"]==OLD_TREE and bi["configSha256"]==LINUX_FILES["test-config.json"]["sha256"] and
                bi["command"]=="VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config <private>/test-config.json" and
                bi["driverFiles"]==LINUX_DRIVER_FILES,
                "wrong original instrumented build input")
        for n,pin in LINUX_FILES.items():
            require(a.getinfo(n).file_size==pin["size"] and payload(a,n)==pin["sha256"],"wrong producer member bytes")
            if n!="test-config.json":
                with a.open(n) as f:header=f.read(20)
                require(header[:6]==b"\x7fELF\x02\x01" and header[18:20]==b"\x3e\x00","wrong producer executable architecture")
        expected_runtime={k:v for k,v in manifest["tools"].items() if k!="tauriDriverCargoRegistration"}
        require(len(expected_runtime)==11,"wrong original exact runtime roster")
    with archive(consumer_raw,LINUX_PIN) as z:
        receipt=pinned_json(z,"retained-consumer.json","8b0b4ed9c9561d976ff4d46dcc14ac1661e2e89b442ec1d2b6818efc103884da")
        require(receipt=={"current":LINUX_SCOPE_CONTEXT,"producer":LINUX_PRODUCER_CONTEXT,"artifactId":LINUX_PRODUCER_PIN[0],
             "archiveSha256":LINUX_PRODUCER_PIN[2],"manifestSha256":LINUX_MANIFEST_SHA,"runtime":expected_runtime,
             "retainedDriverSha256":LINUX_FILES["tauri-driver"]["sha256"],"producerBuildReexecuted":False,"driverCompiled":False,
             "nativeConsumerNotYetExecuted":True,"baselineAdmission":False},"wrong exact pre-consumption receipt")
        contexts={"consume":"96a55877654a01e8a19a45ddfeec066eea311e6f96f0a0e899b959239c4e9746",
                  "stage":"04b2b99e52c2365127fb6d2cdd80f217a737475a3e12150c6dda29e496e61391",
                  "launch":"e5606f1fe1e5ca9bccc4e8ec1934b7e1702c1e59533572969a363a7232ea41ab"}
        for phase,digest in contexts.items():
            c=pinned_json(z,f"runtime-context-{phase}.json",digest)
            require(c=={"schemaVersion":1,"phase":phase,"producer":LINUX_PRODUCER_CONTEXT,"artifactId":LINUX_PRODUCER_PIN[0],
                 "qualified":True,"nativeLaunchAuthorizedByThisReceipt":False,
                 "fields":{k:{"actual":v,"expected":v,"matches":True} for k,v in expected_runtime.items()},
                 "mismatchedFields":[],"producerBuildReexecuted":False,"driverCompiled":False,"baselineAdmission":False},
                 "wrong exact retained runtime qualification")
        require(sha(z.read("runtime-dpkg-roster.txt"))==expected_runtime["dpkgRosterSha256"],"wrong actual retained dpkg roster")
        r=pinned_json(z,"native-case-evidence.json","1c2ed1ced9ec7faa4fcd50f9e01991a47d2d74e2e4508024325d6b2554cb4582")
        identity=r["sourceIdentity"];checks=r["checks"]
        require(r["schemaVersion"]==1 and r["platform"]=="linux" and r["layer"]=="native" and
                r["githubRunId"]==str(LINUX_RUN) and r["sourceSha"]==LINUX_SOURCE and r["sourceTree"]==LINUX_TREE and
                r["outcome"]=="subchecks-passed" and len(checks)==19 and
                all(c["result"]=="passed" and isinstance(c["details"],dict) for c in checks) and
                [c["id"] for c in checks[-4:]]==["GE-GIT-002"]*4 and
                identity["sourceSha"]==LINUX_SOURCE and identity["sourceTree"]==LINUX_TREE and
                identity["productEquivalent"] is False and identity["releaseVerified"] is False,"wrong actual retained Linux result")
        d=pinned_json(z,"native-branch-final-discard-diagnostic.json","7a1ca11bc09508fd32d9f958db68d9819ca5bd76b3b4c20801a356ebee5f30d6")
        states=[x["state"] for x in d["snapshots"]];first,last=states[0],states[-1]
        require(d["schemaVersion"]==1 and d["scope"]=="exact isolated synthetic branch cleanup only" and d["actionRequested"] is True and
                len(states)==4 and first["phase"]=="before-confirm" and last["phase"]=="complete" and
                first["status"]=="M e2e-file.txt" and first["bytes"]==d["expectedDirtyBytesSha256"] and
                last["status"]=="" and last["bytes"]==d["expectedCleanBytesSha256"] and
                first["bytes"]!=last["bytes"] and first["head"]==last["head"] and
                first["indexEntriesSha256"]==last["indexEntriesSha256"] and
                all(t["branch"]=="main" and t["stashUnchanged"] is True and not t["ui"]["errors"] and not t["ui"]["overflow"] for t in states) and
                first["ui"]["dirtyRow"] is True and last["ui"]["dirtyRow"] is False and
                last["ui"]["clicks"]==[{"title":"Discard all changes?","label":"Discard all","trusted":True,"sameNode":True}] and
                last["ui"]["toasts"]==[{"type":"success","refuseIfSwitched":False,"text":"All changes discarded"}] and not last["ui"]["titles"],
                "wrong actual retained exact discard end state")
    return {"slot":"native-linux","oldJob":LINUX_JOB,"nativeArtifact":LINUX_PIN[0],"producerArtifact":LINUX_PRODUCER_PIN[0],
            "checks":19,"freshExecution":False,"priorRetainedConsumer":True,"caseAdmitted":False}
def verify_retained_linux(get,logs):
    linux_source_check()
    def context(run,head,branch,result):
        r=json.loads(get(f"actions/runs/{run}"))
        require(r["id"]==run and r["run_attempt"]==1 and r["head_sha"]==head and r["head_branch"]==branch and
                r["event"]=="workflow_dispatch" and r["path"].split("@")[0]==WORKFLOW and
                r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID and r["status"]=="completed" and r["conclusion"]==result,
                "wrong dedicated retained Linux run identity")
        return api.listed(get,f"actions/runs/{run}/attempts/1/jobs","jobs"),api.listed(get,f"actions/runs/{run}/artifacts","artifacts")
    pj,pa=context(LINUX_PRODUCER_RUN,LINUX_PRODUCER,"test/e2e-current-linux-discard-retained","failure")
    cj,ca=context(LINUX_RUN,LINUX_SOURCE,"test/e2e-current-linux-discard-retained-context-qualified","success")
    pc={"run":LINUX_PRODUCER_RUN,"attempt":1,"head":LINUX_PRODUCER,"source":LINUX_PRODUCER}
    cc={"run":LINUX_RUN,"attempt":1,"head":LINUX_SOURCE,"source":LINUX_SOURCE}
    p=api.exact_one(pj,"Current Linux Native failed-slot retained producer and consumer","exact producer job")
    c=api.exact_one(cj,"Current Linux Native retained context qualification and consumer","exact retained consumer job")
    require(p["id"]==LINUX_PRODUCER_JOB and p["conclusion"]=="failure" and c["id"]==LINUX_JOB and
            len(cj)==13 and all(j["status"]=="completed" and j["conclusion"]=="skipped" for j in cj if j["id"]!=LINUX_JOB),
            "wrong isolated retained Linux job roster")
    require({x["id"] for x in pa}=={LINUX_PRODUCER_PIN[0]} and {x["id"] for x in ca}=={LINUX_PIN[0]},"wrong isolated Linux artifact roster")
    api.validate_job(p,p["name"],pc,success=False);api.validate_job(c,c["name"],cc)
    for name in ("Build one instrumented nonproduction Linux test executable","Upload immutable native test executable BEFORE the consumer"):step(p,name)
    for name in ("Verify exact reviewed consumer scope and original runner image","Authenticate original retained producer and download exact immutable archive",
                 "Install exact previous native runtime dependency roster (no compilation)","Verify unchanged native fixture guards",
                 "Qualify exact runtime fields and only then run retained Linux Native","Upload current retained-only native evidence"):step(c,name)
    plog=logs(f"actions/jobs/{LINUX_PRODUCER_JOB}/logs");clog=logs(f"actions/jobs/{LINUX_JOB}/logs")
    for log,head in ((plog,LINUX_PRODUCER),(clog,LINUX_SOURCE)):
        checkout_log(log,head)
    original=fetch_raw(get,plog,pa,LINUX_PRODUCER_PIN,f"e2e-current-linux-native-retained-{LINUX_PRODUCER_RUN}-attempt-1",pc)
    actual=fetch_raw(get,clog,ca,LINUX_PIN,f"e2e-current-linux-retained-context-qualified-{LINUX_RUN}-attempt-1",cc)
    return retained_linux_replay(original,actual)

PREVIEW_RUN=52506439504
PREVIEW_CONTEXT={"run":PREVIEW_RUN,"attempt":1,"head":OLD_HEAD,"source":OLD_SOURCE}
PREVIEW_ROWS={
 "linux":(162441520936,"GitDesktop-3.91.1-ubuntu-24.04","Linux",
   (18138877009,105672023,"70358817a73d6ebb85edaaf4397ef427da1621b516f09182822212006d735ae9",2),
   "GitEverything/GitEverything/src-tauri/target/release/bundle/appimage/GitDesktop Preview_3.91.1_amd64.AppImage",106347000,"c2732934f421b1c7b803ad8092bd0b9af3cfb7fb05d92a2bfc11c169a4a60773"),
 "windows":(162441520854,"GitDesktop-3.91.1-windows-2025","Windows",
   (18138873202,20644597,"3bbcf55df7781de06f560640f3b2feae14a904c01f8c4e7b03635204e0f64340",2),
   "GitEverything/GitEverything/src-tauri/target/release/bundle/nsis/GitDesktop Preview_3.91.1_x64-setup.exe",20656989,"562ae3cfc670e5890a43fe2ff5a032c21f6701fae43406202034da009b1c8569")}
def preview_replay(raw,slot):
    jid,name,platform,pin,installer,size,digest=PREVIEW_ROWS[slot]
    with archive(raw,pin) as z:
        info="_temp/gitdesktop-preview-build.json"
        require(set(z.namelist())=={installer,info} and z.getinfo(installer).file_size==size and
                payload(z,installer)==digest,"wrong old unsigned preview installer")
        require(load(z,info)=={"version":"3.91.1","baseVersion":"0.14.0","runNumber":292,
                "runAttempt":1,"commit":OLD_SOURCE,"platform":platform},"wrong old unsigned preview manifest")
    return {"slot":slot,"oldJob":jid,"oldArtifact":pin[0],"oldVersion":"3.91.1",
            "oldSource":OLD_SOURCE,"freshPreviewBuild":False,"signedReleaseCredit":False}
def verify_preview(get,logs):
    r=json.loads(get(f"actions/runs/{PREVIEW_RUN}"))
    require(r["id"]==PREVIEW_RUN and r["run_attempt"]==1 and r["run_number"]==292 and
            r["head_sha"]==OLD_HEAD and r["head_branch"]==BRANCH and r["event"]=="pull_request" and
            r["path"].split("@")[0]==PREVIEW_WORKFLOW and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID and
            r["status"]=="completed" and r["conclusion"]=="failure","wrong exact old preview run")
    jobs=api.listed(get,f"actions/runs/{PREVIEW_RUN}/attempts/1/jobs","jobs")
    artifacts=api.listed(get,f"actions/runs/{PREVIEW_RUN}/artifacts","artifacts")
    require({a["id"] for a in artifacts}=={r[3][0] for r in PREVIEW_ROWS.values()},"wrong old exact preview artifact roster")
    mac=api.exact_one(jobs,"Preview installer (macos-26)","old cancelled Mac preview job")
    require(mac["id"]==162441520835 and mac["run_id"]==PREVIEW_RUN and mac["run_attempt"]==1 and
            mac["head_sha"] in (OLD_HEAD,OLD_SOURCE) and mac["status"]=="completed" and mac["conclusion"]=="cancelled" and
            not mac["steps"],"old Mac preview did not cancel before steps")
    receipts=[]
    for slot,(jid,name,platform,pin,_,_,_) in PREVIEW_ROWS.items():
        jobname=f"Preview installer ({'ubuntu-24.04' if slot=='linux' else 'windows-2025'})"
        j=api.exact_one(jobs,jobname,"old exact preview job")
        require(j["id"]==jid,"wrong exact old preview job ID")
        api.validate_job(j,jobname,PREVIEW_CONTEXT)
        for k in ("Prepare isolated preview version","Build preview installer","Verify installer output","Upload preview"):step(j,k)
        log=logs(f"actions/jobs/{jid}/logs")
        checkout_log(log,OLD_SOURCE)
        a=api.exact_one(artifacts,name,"old unsigned preview");direct=json.loads(get(f"actions/artifacts/{pin[0]}"))
        info={"artifactId":pin[0],"metadataSize":pin[1],"sha256":pin[2],"name":name}
        require(api.validate_artifact(a,name,PREVIEW_CONTEXT)==api.validate_artifact(direct,name,PREVIEW_CONTEXT)==info and
                a["workflow_run"]["head_repository_id"]==direct["workflow_run"]["head_repository_id"]==REPO_ID,"wrong old preview artifact metadata")
        upload(log,name,*pin[:3])
        receipts.append(preview_replay(get(f"actions/artifacts/{pin[0]}/zip"),slot))
    return receipts
def main():
    import sys
    env=os.environ;require(len(sys.argv)==2 and sys.argv[1] in ("regression","preview"),"wrong exact gate mode")
    preview=sys.argv[1]=="preview";workflow=PREVIEW_WORKFLOW if preview else WORKFLOW
    event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes())
    require(env.get("GITHUB_JOB")==("proof_scope" if preview else "successor_retention") and env.get("RUNNER_OS")=="Linux" and
            env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+workflow+"@refs/pull/378/merge" and
            env.get("GITHUB_WORKFLOW_SHA") in (env.get("GITHUB_SHA"),event["pull_request"]["head"]["sha"]),"wrong exact retention job")
    # Current synthetic merge and PR head must have the same exact tree; either
    # workflow SHA representation refers to identical pinned workflow bytes.
    check_source(event,env)
    if preview:
        # Both prior unsigned artifacts must pass as a pair; otherwise ordinary full matrix.
        for receipt in verify_preview(api.metadata_get,api.read_upload_job_log):print(json.dumps(receipt,sort_keys=True))
        with open(env["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:f.write("exact_preview_mac_only=true\n")
        return
    jobs,artifacts=old_context(api.metadata_get)
    receipts=[]
    for kind,rows in (("packaged",ROWS),("native",{"linux":None,**NATIVE})):
        require(set(rows)=={"linux","windows","macos"},"incomplete exact six-slot reuse roster")
        for slot in rows:
            receipt=verify_slot(kind,slot,jobs,artifacts,api.metadata_get,api.read_upload_job_log)
            receipts.append((f"{kind}_{slot}",receipt))
    # Exact reviewed PR378 successor may not fall back to duplicate packages
    # or native builds. Any proof failure above leaves a red gate, no outputs.
    require(len(receipts)==6,"incomplete exact retained six-slot proof")
    for name,receipt in receipts:print(json.dumps(receipt,sort_keys=True))
    with open(env["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
        for name,_ in receipts:f.write(f"{name}=true\n")
if __name__=="__main__":main()
