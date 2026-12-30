"""One-time #380 current-product successor reuse, not historical admission.
Only actual old completed successful jobs, immutable raw, exact reviewed
test-only successor. No build, launch, stable signature or fresh credit.
"""
import hashlib,importlib.util,io,json,os,pathlib,re,stat,subprocess,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
WORKFLOW=".github/workflows/e2e-regression.yml"
SCRIPT="scripts/e2e-pr380-successor-retention.py"
TEST="scripts/e2e-pr380-successor-retention.test.py"
OID=re.compile(r"[0-9a-f]{40}\Z")
MODE={"100644","100755"}
REPO="flowforever/GitEverything"
REPO_ID=1460836179
OWNER_ID=1191872
PR=380
BRANCH="fix/mr-close-reopen-selection-retention"
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c"
OLD_HEAD="2eaabcea9a5b0858d8efe780b51f58125843c559"
OLD_SOURCE="f9af61a0c3d1b73111dc5689aa0fc90c3f85d65d"
OLD_TREE="6f334eefff91f72c1805d9e54117fc199cb8db30"
V3_HEAD="d2d0d68be456631d250685e11452eb766ed50514"
V3_TREE="9968884724389424cd420a24e2c6fdb33e6177c3"
V3_SOURCE="976542ffa98e5e2ba34a4781a8e0bb8673e8c2d6"
V3_DAILY_BLOB="82404d73bdecf50b47a73d4f1cc2c1009faa2b70"
V3_SHARED_SHA="b73af0e74fe818ce5458b41e59d2d1e3fbc189d98c36f937a3ec5fc175922581"
V3_PRODUCER_SHA="e2b3a9c9dee59c62badc9e19bea9b537b38e9d14d9ef4c0062cb3909a42332d0"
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
    require(event["number"]==p["number"]==PR and event["repository"]["id"]==REPO_ID and event["repository"]["full_name"]==REPO and
            event["repository"]["owner"]["id"]==OWNER_ID and
            p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and p["head"]["repo"]["full_name"]==p["base"]["repo"]["full_name"]==REPO and
            p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER_ID and
            p["head"]["ref"]==BRANCH and p["base"]["ref"]=="master" and
            p["base"]["sha"]==BASE,"wrong exact PR event")
    require(old_source=={"sha":OLD_SOURCE,"tree":OLD_TREE,"parents":[BASE,OLD_HEAD]} and
            old_head["sha"]==OLD_HEAD and old_head["tree"]==OLD_TREE and old_head["parents"]==[BASE],
            "wrong immutable prior source")
    require(OID.fullmatch(current_head["sha"]) and OID.fullmatch(current_head["tree"]) and
            OID.fullmatch(current["sha"]) and p["head"]["sha"]==current_head["sha"] and
            current_head["sha"]!=OLD_HEAD and current_head["parents"]==[V5_HEAD] and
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

RUN=52570670919
# Exact actual old terminal authenticated Native/package artifacts.
NATIVE={"macos":(162661805834,(18170361393,1818157,"6d25336c9b6c1812c9572322b2e8ee256664d8afbcf2c762dcc05009ee39ce75",45),{"native-fresh-case-evidence.json":("92a869c890e0311e2233e6e26551d96d99fa2927d657c26fdbae702701a79ada",1),"native-seeded-case-evidence.json":("e481ad73f76b1279e61383dba06f1614717fdab8bf5d05a99f0701908a13b4a3",18)}),"windows":(162661805871,(18166327704,1229176,"53d3de48783b7bbe25b6acb985ddc7eb97bb81fc479a1a8f0d696cba22147f1e",43),{"native-case-evidence.json":("fed6afd684e33f5df1c7288f07774649d1b2ef82f9eb4746f61e1dbc20941c6f",19)})}
ROWS={
 "macos":(162661618873,"GitDesktop-Flowforever-macos-universal.dmg",3,
          (18170291659,54484663,"522423bfc53ba6f9803403d4c2944bfb11db493485576881f250fdc0d7781627",6),
          (18170835895,346350,"505c6ea52a742b978f805deb38f5cf31ca3c655d1d7186107480d315b05815ab",30)),
 "linux":(162661619027,"GitDesktop-Flowforever-linux-x86_64.AppImage",3,
          (18167160594,105652251,"8c46a87abb3e3166e97409df478bcaf2b7fc64e00bb0832aa04a1d3a36b10970",6),
          (18166776584,905795,"319dce9a135d5e3050e92a0267d096497055f60a0e57090c8f4830185ef77b65",42)),
 "windows":(162661618960,"GitDesktop-Flowforever-windows-x86_64.exe",5,
          (18167026312,20702981,"b5a398e6fce8c136f903cb9b81117d79273f008d958c97b560930200348d233c",6),
          (18167751185,131952,"8611a6da9f5b936bf58aa9303856175eed2811832e8640a8edb598cea102e407",19))}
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
        common={"sourceSha":OLD_SOURCE,"sourceTree":OLD_TREE,"headSha":OLD_HEAD,"baseSha":BASE,"prNumber":380,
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
    # The PR merge ref can move. Recover only these two immutable tested
    # object IDs from the canonical public repository if missing locally.
    expected=((OLD_SOURCE,OLD_TREE,OLD_HEAD),(V3_SOURCE,V3_TREE,V3_HEAD),(V4_SOURCE,V4_TREE,V4_HEAD),(V5_SOURCE,V5_TREE,V5_HEAD))
    for source,tree_id,head in expected:
        try:git("cat-file","-e",source+"^{commit}")
        except subprocess.CalledProcessError:
            git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",source)
        require(commit(source)=={"sha":source,"tree":tree_id,"parents":[BASE,head]},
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
# Exact reviewed pins; SHA normalization excludes only named reciprocal digest literals.
FRONTEND=".github/workflows/frontend.yml"
FRONT_GUARD="scripts/e2e-pr380-frontend-retention.py"
FRONT_TEST="scripts/e2e-pr380-frontend-retention.test.py"
PRODUCER="scripts/e2e-native-linux-product-retention.py"
PRODUCER_TEST="scripts/e2e-native-linux-product-retention.test.py"
NOTE="test/e2e/changes/mr-close-reopen-selection-retention.json"
QUIET={
 "scripts/e2e-paired-renderer-performance.sh":("b472ab6724c082069a748b2a0a92d7bb607de08b","9c52fc003bbade366ad06173d0d2799508d9841e"),
 "test/apple-review-browser/check-preferences.mjs":("7ae7794bdc3701d274e54a8c0d6ebbf0a49ba51b","4d717a546adf32953b4491a831e28280bf8f22c2"),
 "test/apple-review-browser/markdown-quiet.mjs":(None,"3fd6c075184f87ff5bbea05e27af24a3b7a30780"),
 "test/apple-review-browser/markdown-quiet.test.mjs":(None,"79e1edceeebb6ed83148c13abe5cb913768fe724")}
PINS={NOTE:"8fe2fc1e99df0623bab148bfffdd9b983084dd3a1141f2caca661c9bd8550084",FRONT_TEST:"3e3dd5fb8bd6d00471a29daf6bb7b0a8d7775d74a16c6fa8977f947778952252",TEST:"68b837aa7495489eeefbc1213948f00b51bb5686ad91412871a25397ed74e4c0",PRODUCER_TEST:"1e1d4c3f135fc677acdac58146201c21db9a5032852010cbbdaeff84d0599573"}
FRONT_NORMALIZED="9f97adc3414c3f1e587fbeff92bbb26bf7bc2ca48a1d9e597a65dcf3343d961a"
FRONT_GUARD_NORMALIZED="ccbc5522d3fddcda6e76b094e1c3cbf61be15296b1ae16da4169c866615d42a6"
DAILY_NORMALIZED="42bc14decddff3945a8f3ef8e73158e756641afad067adfaa30b0914b91d6678"
PRODUCER_NORMALIZED="a4ae2fecc133f06f372e9b4da81c95ee240a129e15f0ad5980364b14c367463c"
PATHS=set(QUIET)|set(PINS)|{WORKFLOW,SCRIPT,FRONTEND,FRONT_GUARD,PRODUCER}
def normalized(raw, substitutions):
    for value,marker in substitutions:
        require(re.fullmatch(rb"[0-9a-f]{64}",value) and raw.count(value)==1,"wrong exact normalized checksum occurrence")
        raw=raw.replace(value,marker)
    return sha(raw)
# V3 public source only; no daily workflow registered. Its exact syntax
# correction changes four condition wrappers and restores two original lines.
def repair_daily(raw):
    lines=raw.splitlines(keepends=True);out=[];corrections=[]
    for i,line in enumerate(lines):
        if line.startswith(b"    if: !("):
            require(lines[i-1] in (b"  contract:\n",b"  renderer:\n"),"wrong prior conditional location")
            line=b"    if: ${{ "+line[len(b"    if: "):].rstrip(b"\n")+b" }}\n"
            corrections.append(i)
        elif line.startswith(b"    if: ${{") and not line.rstrip().endswith(b"}}"):
            require(lines[i-2] in (b"  packaged-windows:\n",b"  packaged-macos:\n"),"wrong prior wrapper location")
            line=line.rstrip(b"\n")+b" }}\n";corrections.append(i)
        elif line in (b"      pull-requests: read }}\n",b"    # Match verified release runner after the hosted ARM64 pre-start cancellations. }}\n"):
            line=line.replace(b" }}",b"");corrections.append(i)
        out.append(line)
    require(len(corrections)==6,"wrong exact six prior wrapper/permission repairs")
    return b"".join(out)
# Will be sealed after the independently reviewed frontend receipt-only delta.
V4_CONTROL_DELTA={WORKFLOW,PRODUCER,SCRIPT,TEST,FRONTEND,FRONT_GUARD,FRONT_TEST}
# V5 changes only the exact independent target and proof controls. No native producer.
NORMAL_RETAINED="scripts/e2e-current-native-normal-retained.py"
NORMAL_RETAINED_TEST="scripts/e2e-current-native-normal-retained.test.py"
DOWNLOAD="scripts/e2e-pr380-retained-native-download.py"
DOWNLOAD_TEST="scripts/e2e-pr380-retained-native-download.test.py"
RUNTIME_SETUP="scripts/e2e-current-native-normal-runtime-setup.py"
RUNTIME_SETUP_TEST="scripts/e2e-current-native-normal-runtime-setup.test.py"
RUNTIME_ROSTER="test/e2e/current-native-normal-runtime-dpkg-roster.txt"
V5_NEW={NORMAL_RETAINED,NORMAL_RETAINED_TEST,DOWNLOAD,DOWNLOAD_TEST,RUNTIME_SETUP,RUNTIME_SETUP_TEST,RUNTIME_ROSTER}
V5_CONTROL_DELTA={WORKFLOW,SCRIPT,TEST,FRONTEND,FRONT_GUARD,FRONT_TEST}|V5_NEW
V6_CONTROL_DELTA={WORKFLOW,SCRIPT,TEST,FRONTEND,FRONT_GUARD,FRONT_TEST,RUNTIME_SETUP,RUNTIME_SETUP_TEST,DOWNLOAD,DOWNLOAD_TEST}
V5_PINS={
 TEST:"04706300b92052f501c839a76e0fcdd826f03b7fe973399e0d8cfce927bbbc11",FRONT_TEST:"36386baee6270f2f222abe0718934699d7fdbce35ca18ab3336affd9013937b0",
 NORMAL_RETAINED:"66df61daed492009a14f5421894f03261bec1bb84e87124b862230c4f0fd4ebe",
 NORMAL_RETAINED_TEST:"3672050aaf8e5ed4e79f3294fdfec757c468146efa7846440a06e86775a819a8",
 DOWNLOAD:"92b95714badaaa0022caec8cffe0077bde9d6e0898d8f55fbf4e42ee4424e5bf",DOWNLOAD_TEST:"3f6ecd51bec6bf8ce0ca3f0af252b3e2bcf8a59614db9b1ea6bf84a2dae4df76",
 RUNTIME_SETUP:"9ebb81346fe27b4a7cfad14f233a5bb6390109186630330f3dd49186258b5c4a",RUNTIME_SETUP_TEST:"8e4317c2713fa8a4848f6513d134408be0753d7dbab9d6a9770c9b7a490400f5",RUNTIME_ROSTER:"b4454d8ed901b6a3da413fd32f9ea2cc780cc497d94851a2a1ccfc8cbd12a98c"}
V5_FRONT_NORMALIZED="5d5dcf72fa02f82bf701d190c5e48405af1bf17762e9fa822b3996d78bbc7cc7"
V5_FRONT_GUARD_NORMALIZED="aee1eef7d88e7c75cce0a60a3d20e55cea4157b5325282615a2703929e70ad9c"
V5_DAILY_NORMALIZED="dbe67f8dc2fbbe5d80811c12b9ec5678e4f32cdcac66dfecc1b7bb5df9797d5e"
def check_source(event,env):
    ensure_old_synthetic()
    old=commit(OLD_HEAD); tested=commit(OLD_SOURCE)
    h=event["pull_request"]["head"]["sha"]; current=env["GITHUB_SHA"]
    exact_checkout(event,env,tested,old,commit(current),commit(h))
    require(git("rev-parse","HEAD").decode().strip()==current,"wrong actual checked-out source")
    require(commit(V3_HEAD)=={"sha":V3_HEAD,"tree":V3_TREE,"parents":[OLD_HEAD]} and commit(V4_HEAD)=={"sha":V4_HEAD,"tree":V4_TREE,"parents":[V3_HEAD]} and commit(V5_HEAD)=={"sha":V5_HEAD,"tree":V5_TREE,"parents":[V4_HEAD]},"wrong exact prior source lineage")
    before=tree(OLD_HEAD);after=tree(h);v3=tree(V3_HEAD);v4=tree(V4_HEAD);v5=tree(V5_HEAD)
    require(tree(V3_SOURCE)==v3 and tree(V4_SOURCE)==v4 and tree(V5_SOURCE)==v5 and tree(OLD_SOURCE)==before and tree(current)==after,"wrong exact tested trees")
    require({n for n in before.keys()|v3.keys() if before.get(n)!=v3.get(n)}==PATHS and {n for n in v3.keys()|v4.keys() if v3.get(n)!=v4.get(n)}==V4_CONTROL_DELTA,"wrong exact prior source rosters")
    require({n for n in v4.keys()|v5.keys() if v4.get(n)!=v5.get(n)}==V5_CONTROL_DELTA,"wrong exact V5 direct target-only control delta")
    require({n for n in v5.keys()|after.keys() if v5.get(n)!=after.get(n)}==V6_CONTROL_DELTA,"wrong exact V6 direct runtime/target-only control delta")
    changed={n for n in before.keys()|after.keys() if before.get(n)!=after.get(n)}
    require(changed==PATHS|V5_NEW and len(changed)==20,"wrong exact cumulative successor roster")
    require(not git("status","--porcelain","--untracked-files=all").strip() and not git("status","--porcelain","--ignored","--untracked-files=normal").strip(),"dirty/untracked/ignored successor source")
    for name in changed:
        require(after[name][0]=="100644" and (ROOT/name).resolve(strict=True)==ROOT/name and blob(h,name)==(ROOT/name).read_bytes(),"wrong actual successor control path")
    for n,d in V5_PINS.items():require(re.fullmatch(r"[0-9a-f]{64}",d) is not None and sha_path(ROOT/n)==d,"wrong exact V5 control digest")
    own=sha_path(ROOT/SCRIPT).encode();front=sha_path(ROOT/FRONT_GUARD).encode();prod=sha_path(ROOT/PRODUCER).encode()
    require(normalized((ROOT/FRONT_GUARD).read_bytes(),[(own,b"__SHARED_GUARD_SHA__")])==V5_FRONT_GUARD_NORMALIZED,"wrong exact frontend control")
    require(normalized((ROOT/FRONTEND).read_bytes(),[(front,b"__GUARD_SHA__"),(own,b"__SHARED_GUARD_SHA__")])==V5_FRONT_NORMALIZED,"wrong exact frontend workflow")
    require(normalized((ROOT/WORKFLOW).read_bytes(),[(own,b"__PR380_GUARD_SHA__")])==V5_DAILY_NORMALIZED,"wrong exact daily workflow")
    # All unchanged original product, normalized predecessor controls and producer bytes are pinned by the V4 raw tree.
    return {"head":h,"source":current,"tree":commit(h)["tree"],"exactChangedPaths":sorted(changed)}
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
CR={
 "contract":(162661615885,(18165183282,276141,"06fdd7411a69879e0b132f21821fa1e4ecc0eb14fb9f47fd8c201dacbb088a07",3),"Full Vitest run with explicit named contract subchecks"),
 "renderer":(162661616049,(18164244394,15459373,"8cee64e670c5a1be46e0ed87b1de019820ba62f71c1bc223db3821b55e086767",120),"Run all existing renderer suites on production components")}
def cr_replay(raw,name,pin):
    with archive(raw,pin) as z:
        if name=="contract":
            r=load(z,"contract-case-evidence.json");v=load(z,"vitest-report.json")
            require(sha(z.read("contract-case-evidence.json"))=="6a0cc75582db03a91079956a8a55d0207d204957dd01cb3915509960c4abed31" and payload(z,"vitest-report.json")==r["reportSha256"]=="4dccf192be2e7a3c39c8f63f2d8939c87dbc1f18b2b7bd98f249ebeb5b59589a" and r["sourceSha"]==OLD_SOURCE and r["sourceTree"]==OLD_TREE and r["githubRunId"]==str(RUN) and r["outcome"]=="passed" and r["exitCode"]==0 and v["success"] is True and v["numTotalTests"]==v["numPassedTests"]==5772 and v["numFailedTests"]==0,"wrong actual retained contract")
            return {"slot":name,"tests":5772,"freshExecution":False}
        r=load(z,"browser-suite-result.json");v=load(z,"renderer-case-evidence.json")
        require(sha(z.read("browser-suite-result.json"))=="4458eee14cc08a93b429e4513b633356ccc8e1155dd545c83589f1d93f693887" and sha(z.read("renderer-case-evidence.json"))=="526e879b29779e2bca205c3b578cea2efc84c493d0946592eaa60e4eca6cb04c" and r["sourceSha"]==v["sourceSha"]==OLD_SOURCE and r["sourceTree"]==v["sourceTree"]==OLD_TREE and r["sourceRun"]==v["githubRunId"]==str(RUN) and r["conclusion"]=="passed" and v["outcome"]=="subchecks-passed" and len(r["steps"])==23 and len(v["checks"])==188 and not v["errors"],"wrong actual retained renderer")
        return {"slot":name,"suites":23,"partialChecks":188,"freshExecution":False,"modifiedPreferencesProofRequiredSeparately":True}
def verify_cr(name,jobs,artifacts,get,logs):
    jid,pin,stepname=CR[name];j=api.exact_one(jobs,name,"old exact C/R job")
    require(j["id"]==jid,"wrong exact C/R job");api.validate_job(j,name,CONTEXT);step(j,stepname)
    log=logs(f"actions/jobs/{jid}/logs");checkout_log(log,OLD_SOURCE)
    raw=fetch_raw(get,log,artifacts,pin,f"e2e-{name}-{RUN}-attempt-1")
    return cr_replay(raw,name,pin)
def verify_failed_linux(jobs,artifacts,logs):
    name="native-linux";jid=162661805870
    j=api.exact_one(jobs,name,"old failed native job");api.validate_job(j,name,CONTEXT,success=False)
    require(j["id"]==jid and j["conclusion"]=="failure","wrong exact failed old native job")
    expected={
       "Build once exact current Native product fix and seal app plus existing driver":"failure",
       "Upload exact Native app and driver BEFORE any consumer":"skipped",
       "Bind actual early upload outputs to same-host sealed manifest":"skipped",
       "Actual Tauri GUI plus native folder picker from exact same retained producer":"skipped",
       "Actual Tauri GUI + native folder picker and isolated Git index":"skipped",
       "Actual current MR affirmative close then reopen from same sealed Native producer":"skipped",
       "Upload separate current MR-close native evidence":"skipped"}
    for name,result in expected.items():
        s=api.exact_one(j["steps"],name,"old exact failed producer step")
        require(s["status"]=="completed" and s["conclusion"]==result,"wrong exact prior failure boundary")
    require(not any(a["name"].startswith(("e2e-native-linux-","e2e-current-linux-native-")) for a in artifacts),"old native artifact exists: no rebuild")
    log=logs(f"actions/jobs/{jid}/logs");checkout_log(log,OLD_SOURCE)
    raw=log.decode("utf-8","strict")
    require("Built application at:" in raw and "ValueError: unexpected ignored product path" in raw and "No files were found" in raw,"wrong exact failure evidence")
    return {"slot":"native-linux","oldJob":jid,"oldAppCompiled":True,"oldSealFailed":True,"oldArtifact":False,"oldConsumerRan":False,"oneNecessaryReplacementBuild":True}
OLD_JOBS={
 162661615448:("proof_scope","success"),162661615885:("contract","success"),
 162661616049:("renderer","success"),162661618605:("successor_retention","skipped"),
 162661618873:("packaged-macos","success"),162661618960:("packaged-windows","success"),
 162661619027:("packaged-linux","success"),162661805834:("native-macos","success"),
 162661805870:("native-linux","failure"),162661805871:("native-windows","success"),
 162700911824:("baseline-readiness","skipped")}
def verify_old_roster(jobs):
    require(len(jobs)==11 and {j["id"] for j in jobs}==set(OLD_JOBS),"wrong exact old terminal roster")
    for j in jobs:
        require((j["name"],j["conclusion"])==OLD_JOBS[j["id"]] and j["status"]=="completed" and j["run_id"]==RUN and j["run_attempt"]==1,"wrong exact old job status/context")
        if j["conclusion"]=="skipped":require(not j["steps"],"skipped old job unexpectedly attempted")
# Fixed read-only route only, never create a workflow or branch. No prior
# daily run may have appeared between the failed syntax revision and retry.
V3_RUNS={52584621624:".github/workflows/changelog.yml",52584621736:".github/workflows/e2e-schedule-audit.yml",
 52584621799:".github/workflows/quality.yml",52584621580:".github/workflows/e2e-catalog.yml",52584621587:".github/workflows/frontend.yml"}
V3_DAILY_ROUTE="actions/workflows/e2e-regression.yml/runs?head_sha="+V3_HEAD+"&event=pull_request&per_page=100"
def v3_daily_get():
    env={k:v for k,v in os.environ.items() if k not in ("DEBUG","GH_DEBUG")}
    env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
    result=subprocess.run(["gh","api","--method","GET","repos/"+REPO+"/"+V3_DAILY_ROUTE],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60,env=env)
    require(result.returncode==0 and len(result.stdout)<=4*1024*1024,"failed exact previous daily run GET")
    return result.stdout
def verify_v3_terminal(get,prior_daily):
    for run,path in V3_RUNS.items():
        r=json.loads(get("actions/runs/"+str(run)))
        require(r["id"]==run and r["head_sha"]==V3_HEAD and r["head_branch"]==BRANCH and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID and r["event"]=="pull_request" and r["run_attempt"]==1 and r["path"].split("@")[0]==path and r["status"]=="completed" and r["conclusion"]=="success","wrong previous exact terminal workflow")
    rows=json.loads(prior_daily())
    require(rows["total_count"]==0 and rows["workflow_runs"]==[],"prior V3 daily exists or could not be proven absent")

# Exact terminal V4 source: one necessary Linux no-bundle producer succeeded.
# Its sole failure was the MR target harness before native launch. Never build again.
V4_HEAD="e532c429af8a1e6adc6c31216496d31a6fec4046"
V4_SOURCE="9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab"
V4_TREE="849e465a610ec48d012249b3393ef8ae3f9ee1bb"
V4_RUN=52630338797
V4_NATIVE_JOB=162867143116
V4_CONTEXT={"run":V4_RUN,"attempt":1,"head":V4_HEAD,"source":V4_SOURCE}
V4_RUNS={
 52630338809:(".github/workflows/frontend.yml","success"),
 52630339004:(".github/workflows/e2e-catalog.yml","success"),
 52630338780:(".github/workflows/changelog.yml","success"),
 52630338777:(".github/workflows/e2e-schedule-audit.yml","success"),
 52630338924:(".github/workflows/quality.yml","success"),
 V4_RUN:(WORKFLOW,"failure")}
V4_JOBS={
 162866771734:("successor_retention","success"),162866775913:("proof_scope","success"),
 162866773225:("renderer","skipped"),162866777684:("contract","skipped"),
 V4_NATIVE_JOB:("native-linux","failure"),162867145660:("packaged-windows","skipped"),
 162867146142:("packaged-macos","skipped"),162867146160:("native-macos","skipped"),
 162867146500:("native-windows","skipped"),162867146649:("packaged-linux","skipped"),
 162873570270:("baseline-readiness","skipped")}
NORMAL_PIN=(18191057934,31398730,"69f1fadca561780cab1ab5e73a96c97dc61b98c7eec86af71aa71abbcecba9fb",4)
NORMAL_NAME="e2e-current-linux-native-product-retained-52630338797-attempt-1"
ORDINARY_PIN=(18191319434,1401989,"90b68ced5a1a6f172342792d75c1e7f90a1d4a5890aee557fe9df261fedc84e5",43)
ORDINARY_NAME="e2e-native-linux-52630338797-attempt-1"
TARGET_PIN=(18192810062,886,"abb0eed1e55aabe022e8e8ceccca448c40afeff8fec7fadb7ed918d0894c2d6b",1)
TARGET_NAME="e2e-current-linux-native-mr-close-52630338797-attempt-1"
AUDIT_PIN=(18192301610,1043,"30f7f7b0b26c1fdfe907bc2b7e1f70f5bf7b43d2855e1fca7245a400a1eb09de",2)
AUDIT_NAME="e2e-current-linux-native-generated-audit-52630338797-attempt-1"
NORMAL_MANIFEST_SHA="baed3480d38ada39c3a687de653a543e6181e9fdbbe0ac5272da4d3b32b1f0dd"
NORMAL_LOG_SHA="3f8ad86463f59d67cba8ed4cc6f310fdb5d12f6370cc5bff5758ec3c70f38d5a"
NORMAL_SOURCE={"attempt":1,"base":BASE,"prHead":V4_HEAD,"prNumber":380,
 "productFixTree":"46b3c3ebb5f1fdb95e622a9094381d381559bffe","repository":REPO,
 "run":V4_RUN,"sourceSha":V4_SOURCE,"sourceTree":V4_TREE}
NORMAL_UPLOAD={"artifactDigest":NORMAL_PIN[2],"artifactId":NORMAL_PIN[0],"artifactName":NORMAL_NAME,
 "manifestSha256":NORMAL_MANIFEST_SHA,"source":NORMAL_SOURCE}
NORMAL_RECEIPT={k:v for k,v in NORMAL_UPLOAD.items() if k!="artifactName"}|{"producerJobId":V4_NATIVE_JOB,"producerRunId":V4_RUN,"producerLogSha256":NORMAL_LOG_SHA}
def v4_roster(jobs):
    require(len(jobs)==len(V4_JOBS) and {j["id"] for j in jobs}==set(V4_JOBS),"wrong exact V4 terminal job roster")
    for j in jobs:
        require((j["name"],j["conclusion"])==V4_JOBS[j["id"]] and j["status"]=="completed" and j["run_id"]==V4_RUN and j["run_attempt"]==1,"wrong V4 exact job/context")
        if j["conclusion"]=="skipped":require(not j["steps"],"unexpected formerly skipped job")
        else:api.validate_job(j,j["name"],V4_CONTEXT,success=j["conclusion"]=="success")
def v4_runs(get):
    for run,(path,result) in V4_RUNS.items():
        r=json.loads(get("actions/runs/"+str(run)))
        require((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==
            (run,1,V4_HEAD,BRANCH,"pull_request",path,"completed",result) and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact V4 terminal run")
def v4_step(j,name,result):
    s=api.exact_one(j["steps"],name,"actual V4 step")
    require(s["status"]=="completed" and s["conclusion"]==result,"wrong V4 step failure boundary")
def check_v4_native_log(raw):
    # GitHub connector can normalize CRLF; use exact canonical LF digest.
    log=raw.replace(b"\r\n",b"\n")
    require(len(log)==447875 and sha(log)==NORMAL_LOG_SHA,"wrong exact original normal producer/upload/consumer log")
    checkout_log(log,V4_SOURCE)
    rows=log.decode("utf-8","strict").splitlines()
    plain=[re.sub(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z ","",r) for r in rows]
    require(plain.count("manifest_sha256="+NORMAL_MANIFEST_SHA)==1,"wrong exact manifest production")
    binds=[json.loads(x) for x in plain if x.startswith('{"artifactDigest": ')]
    require(binds==[NORMAL_UPLOAD],"wrong exact prior bind receipt")
    require(plain.count("AttributeError: 'list' object has no attribute 'path_entry'")==1,"wrong exact prior target prelaunch failure")
    return log
def check_v4_artifact(get,artifacts,log,pin,name):
    aid,size,digest,_=pin;info={"artifactId":aid,"metadataSize":size,"sha256":digest,"name":name}
    a=api.exact_one(artifacts,name,"V4 exact artifact");b=json.loads(get(f"actions/artifacts/{aid}"))
    require(api.validate_artifact(a,name,V4_CONTEXT)==api.validate_artifact(b,name,V4_CONTEXT)==info and a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong exact V4 artifact metadata")
    upload(log,name,aid,size,digest)
def verify_v4_normal_custody(get,logs):
    """Only metadata and exact actual upload/producer/source binding; no normal ZIP download."""
    v4_runs(get)
    jobs=api.listed(get,f"actions/runs/{V4_RUN}/attempts/1/jobs","jobs")
    v4_roster(jobs)
    j=api.exact_one(jobs,"native-linux","V4 native job")
    require(j["id"]==V4_NATIVE_JOB and j["conclusion"]=="failure","wrong exact V4 native job")
    for name in ("Build once exact current Native product fix and seal app plus existing driver",
      "Upload bounded current Native generated-path diagnostic","Upload exact Native app and driver BEFORE any consumer",
      "Bind actual early upload outputs to same-host sealed manifest","Actual Tauri GUI plus native folder picker from exact same retained producer",
      "Upload separate current MR-close native evidence","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"):
        v4_step(j,name,"success")
    for name in ("Upload inert exact generated-parent-collapse quarantine (never consumer)","Actual Tauri GUI + native folder picker and isolated Git index"):
        v4_step(j,name,"skipped")
    v4_step(j,"Actual current MR affirmative close then reopen from same sealed Native producer","failure")
    log=check_v4_native_log(logs(f"actions/jobs/{V4_NATIVE_JOB}/logs"))
    artifacts=api.listed(get,f"actions/runs/{V4_RUN}/artifacts","artifacts")
    rows=((NORMAL_PIN,NORMAL_NAME),(ORDINARY_PIN,ORDINARY_NAME),(TARGET_PIN,TARGET_NAME),(AUDIT_PIN,AUDIT_NAME))
    require(len(artifacts)==4 and {a["id"] for a in artifacts}=={pin[0] for pin,_ in rows},"wrong exact V4 artifact roster")
    for pin,name in rows:check_v4_artifact(get,artifacts,log,pin,name)
    return dict(NORMAL_RECEIPT)
def verify_v4_native_boundary(get,logs):
    receipt=verify_v4_normal_custody(get,logs)
    with archive(get(f"actions/artifacts/{ORDINARY_PIN[0]}/zip"),ORDINARY_PIN) as z:
        require({n for n in z.namelist() if n.endswith("case-evidence.json")}=={"native-case-evidence.json"},"wrong actual ordinary V4 report roster")
        raw=z.read("native-case-evidence.json");r=json.loads(raw)
        require(sha(raw)=="2376bffaa77d12669dc2bf4f37f9e76ddc9757752f0680f52b531aa50fd5b209" and r["sourceSha"]==V4_SOURCE and r["sourceTree"]==V4_TREE and r["outcome"]=="subchecks-passed" and len(r["checks"])==19 and all(x["result"]=="passed" for x in r["checks"]),"wrong actual V4 ordinary Native 19")
    with archive(get(f"actions/artifacts/{TARGET_PIN[0]}/zip"),TARGET_PIN) as z:
        require(z.namelist()==["current-forward-source-identity.json"],"unexpected actual V4 target launch/evidence roster")
        raw=z.read("current-forward-source-identity.json");r=json.loads(raw)
        require(sha(raw)=="793249a6b0e84ab549aed4d678368369ab9c9a27d7de2b5e3f9b74a22367e0c3" and r["nativeLaunch"] is False and r["sourceSha"]==V4_SOURCE and r["sourceTree"]==V4_TREE and r["producerSource"]==NORMAL_SOURCE and r["uploadReceipt"]==NORMAL_UPLOAD and r["row"]=="mr-close" and r["historicalAdmission"] is False,"target prelaunch receipt differs")
    return {"slot":"native-linux","oldOrdinaryChecks":19,"ordinaryArtifact":ORDINARY_PIN[0],"targetPrelaunchArtifact":TARGET_PIN[0],
            "targetNativeLaunch":False,"freshExecution":False,"freshBuild":False,"normalRetained":receipt}


# Exact V5 retained-only attempt. Runtime parser rejected before any apt apply or app launch.
V5_HEAD="d17e257d801f962f744980d93ff6f7e3594ac07d"
V5_SOURCE="b77632494e736b63f59313acc92584b911e6a69c"
V5_TREE="a501190e146f54d42102190120a142b6d1eb3cf0"
V5_RUN=52636656237
V5_NATIVE_JOB=162888349170
V5_AGGREGATE_JOB=162888733909
V5_CONTEXT={"run":V5_RUN,"attempt":1,"head":V5_HEAD,"source":V5_SOURCE}
V5_RUNS={
 52636656275:(".github/workflows/frontend.yml","success"),52636656233:(".github/workflows/e2e-catalog.yml","success"),
 52636656162:(".github/workflows/changelog.yml","success"),52636656198:(".github/workflows/e2e-schedule-audit.yml","success"),
 52636656192:(".github/workflows/quality.yml","success"),V5_RUN:(WORKFLOW,"failure")}
V5_JOBS={
 162887974319:("successor_retention","success"),162887974475:("proof_scope","success"),
 162887976720:("renderer","skipped"),162887977017:("contract","skipped"),
 V5_NATIVE_JOB:("native-linux","failure"),162888351621:("packaged-macos","skipped"),
 162888351778:("native-windows","skipped"),162888351952:("packaged-linux","skipped"),
 162888353102:("native-macos","skipped"),162888353441:("packaged-windows","skipped"),
 V5_AGGREGATE_JOB:("retained-mr-readiness","failure"),162888736375:("baseline-readiness","skipped")}
V5_NATIVE_LOG_SHA="8c6e60035130bdb01fa62eb56123f4c1b73efb637ab84fbb74b47b653cde92e3"
V5_AGGREGATE_LOG_SHA="1b6dc68035dd64a400fd5ce93760e15ca4cf06f0ad7d7c834334d0610faa7936"
V5_SUCCESS_GATE_LOGS={162887974319:(96831,"64a2968d026d1e3748f253cf7271f42169021c791bcc1c7b1215d57863556d43"),162887974475:(93077,"6b7e69d44c0e4a068f58d48dc0f3050e1ef2010f9c4be4f5df90dd04c07ab6d1")}
def v5_roster(jobs):
    require(len(jobs)==len(V5_JOBS) and {j["id"] for j in jobs}==set(V5_JOBS),"wrong exact V5 terminal job roster")
    for j in jobs:
        require((j["name"],j["conclusion"])==V5_JOBS[j["id"]] and j["status"]=="completed" and j["run_id"]==V5_RUN and j["run_attempt"]==1,"wrong V5 exact job/context")
        if j["conclusion"]=="skipped": require(not j["steps"],"unexpected formerly skipped job")
        else:api.validate_job(j,j["name"],V5_CONTEXT,success=j["conclusion"]=="success")
def v5_runs(get):
    for run,(path,result) in V5_RUNS.items():
        r=json.loads(get("actions/runs/"+str(run)))
        require((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==
            (run,1,V5_HEAD,BRANCH,"pull_request",path,"completed",result) and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact V5 terminal run")
def check_v5_logs(native_raw,aggregate_raw):
    native=native_raw.replace(b"\r\n",b"\n");aggregate=aggregate_raw.replace(b"\r\n",b"\n")
    require(len(native)==120176 and sha(native)==V5_NATIVE_LOG_SHA and sha(aggregate)==V5_AGGREGATE_LOG_SHA,"wrong exact V5 parser/aggregate logs")
    checkout_log(native,V5_SOURCE)
    strip=lambda data:[re.sub(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z ","",x) for x in data.decode("utf-8","strict").splitlines()]
    n=strip(native);a=strip(aggregate)
    expected_normal={"artifactId":NORMAL_PIN[0],"caseAdmission":False,"crcMembers":4,"historicalAdmission":False,"manifestSha256":NORMAL_MANIFEST_SHA,"nativeLaunch":False,"outerSha256":NORMAL_PIN[2],"productionPackage":False}
    require([json.loads(x) for x in n if x.startswith('{"artifactId": 18191057934,')]==[expected_normal],"wrong actual V5 downloaded raw normal receipt")
    require(n.count("ValueError: unrecognized package simulation row")==1 and n.count("    proof=decode_simulation(simulated,plan)")==1,"wrong exact V5 preapply parser failure")
    must=["  SCOPE_RESULT: success","  RETENTION_RESULT: success","  TARGET_RESULT: failure","  MR_CLOSE_VERIFIED: ","  RETAINED: true","  PACKAGE_LINUX: true","  PACKAGE_WINDOWS: true","  PACKAGE_MACOS: true","  NATIVE_WINDOWS: true","  NATIVE_MACOS: true","  CONTRACT: true","  RENDERER: true"]
    require(all(a.count(x)==1 for x in must),"wrong fail-closed V5 aggregate")
def verify_v5_failed_boundary(get,logs):
    v5_runs(get)
    jobs=api.listed(get,f"actions/runs/{V5_RUN}/attempts/1/jobs","jobs");v5_roster(jobs)
    j=api.exact_one(jobs,"native-linux","V5 native job");a=api.exact_one(jobs,"retained-mr-readiness","V5 aggregate")
    require(j["id"]==V5_NATIVE_JOB and a["id"]==V5_AGGREGATE_JOB,"wrong exact V5 native/aggregate")
    for name in ("Checkout exact source for retained-only MR target","Verify and download prior exact normal artifact without app build","Setup exact prior pnpm tool (no product install)","Setup exact prior Node runtime (no product cache)","Setup exact prior Rust metadata toolchain (no compilation)"):v4_step(j,name,"success")
    v4_step(j,"Exact bounded prerequisite runtime setup, never app or driver install","failure")
    for name in ("Build once exact current Native product fix and seal app plus existing driver","Install WebKit and isolated native-driver dependencies","Run pnpm install --frozen-lockfile","Upload exact Native app and driver BEFORE any consumer","Actual Tauri GUI plus native folder picker from exact same retained producer","Actual Tauri GUI + native folder picker and isolated Git index","Actual current MR affirmative close then reopen from same sealed Native producer","Actual retained normal Native product MR affirmative close then reopen (no compile)","Require actual exact MR close/reopen complete native proof then mark target verified","Upload independent retained-only MR target evidence"):v4_step(j,name,"skipped")
    v4_step(a,"Require all authenticated prior evidence plus the actual retained target","failure")
    for job_name,name in (("successor_retention","Require all eight exact PR380 outputs before retained-only MR target"),("proof_scope","Verify exact reviewed test-only batch before skipping native recompilation")):
        v4_step(api.exact_one(jobs,job_name,"V5 success gate"),name,"success")
    for jid,(size,digest) in V5_SUCCESS_GATE_LOGS.items():
        raw=logs(f"actions/jobs/{jid}/logs").replace(b"\r\n",b"\n")
        require(len(raw)==size and sha(raw)==digest,"wrong exact V5 successful scope/retention gate log")
        checkout_log(raw,V5_SOURCE)
    require(api.listed(get,f"actions/runs/{V5_RUN}/artifacts","artifacts")==[],"unexpected V5 artifact or target evidence")
    check_v5_logs(logs(f"actions/jobs/{V5_NATIVE_JOB}/logs"),logs(f"actions/jobs/{V5_AGGREGATE_JOB}/logs"))
    return {"priorRun":V5_RUN,"priorNativeJob":V5_NATIVE_JOB,"priorAggregateJob":V5_AGGREGATE_JOB,
            "normalArtifactDownloaded":True,"runtimeSimulationRejected":True,"freshBuild":False,"targetNativeLaunch":False}

def main():
    import sys
    require(sys.argv[1:]==["regression"],"wrong gate mode")
    env=os.environ; event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes())
    require(env.get("GITHUB_JOB")=="successor_retention" and env.get("RUNNER_OS")=="Linux" and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@refs/pull/380/merge" and env.get("GITHUB_WORKFLOW_SHA") in (env.get("GITHUB_SHA"),event["pull_request"]["head"]["sha"]),"wrong exact retention job")
    src=check_source(event,env)
    verify_v3_terminal(api.metadata_get,v3_daily_get)
    require(set(ROWS)=={"linux","windows","macos"} and set(NATIVE)=={"windows","macos"},"unprovisioned exact Mac terminal pins; no rerun")
    jobs,artifacts=old_context(api.metadata_get);logs=api.read_upload_job_log
    verify_old_roster(jobs)
    expected_artifacts={a[0] for row in ROWS.values() for a in row[3:]}|{r[1][0] for r in NATIVE.values()}|{r[1][0] for r in CR.values()}
    require({a["id"] for a in artifacts}==expected_artifacts and len(artifacts)==len(expected_artifacts),"wrong exact old artifact roster")
    # Original failed Linux boundary is preserved, but the V4 normal seal resolved it.
    verify_failed_linux(jobs,artifacts,logs)
    receipts=[verify_v4_native_boundary(api.metadata_get,logs)]
    print(json.dumps(verify_v5_failed_boundary(api.metadata_get,logs),sort_keys=True))
    for kind,rows in (("packaged",ROWS),("native",NATIVE)):
        for slot in rows:receipts.append(verify_slot(kind,slot,jobs,artifacts,api.metadata_get,logs))
    for name in CR:receipts.append(verify_cr(name,jobs,artifacts,api.metadata_get,logs))
    require(len(receipts)==8,"wrong complete retained roster")
    for r in receipts:print(json.dumps(r,sort_keys=True))
    with open(env["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
        for name in ("packaged_linux","packaged_windows","packaged_macos","native_windows","native_macos","contract","renderer","normal_retained"):f.write(name+"=true\n")
        for key,value in (("head",src["head"]),("base",BASE),("sourceSha",src["source"]),("sourceTree",src["tree"])):f.write(key+"="+value+"\n")
if __name__=="__main__":main()
