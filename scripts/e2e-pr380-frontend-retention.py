"""Exact #380 frontend test-only successor: actual prior jobs, no historical admission.

This exact direct successor retains the completed d2d frontend aggregate.
The earlier failed original checks remain explicitly failed; d2d actually
completed the full default preferences sequence and both remaining checks.
"""
import hashlib, importlib.util, io, json, os, pathlib, re, stat, subprocess, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO = "flowforever/GitEverything"
REPO_ID = 1460836179
OWNER = 1191872
PR = 380
BRANCH = "fix/mr-close-reopen-selection-retention"
BASE = "e8bbc5c983421d96f52da8076fc903ea77e4402c"
OLD_HEAD = "2eaabcea9a5b0858d8efe780b51f58125843c559"
OLD_MERGE = "f9af61a0c3d1b73111dc5689aa0fc90c3f85d65d"
OLD_TREE = "6f334eefff91f72c1805d9e54117fc199cb8db30"
V3_HEAD = "d2d0d68be456631d250685e11452eb766ed50514"
V3_MERGE = "976542ffa98e5e2ba34a4781a8e0bb8673e8c2d6"
V3_TREE = "9968884724389424cd420a24e2c6fdb33e6177c3"
V3_RUN = 52584621587
V3_GATE = 162710152738
V3_CHECKS = 162710416438
V3_SHARDS = {1:162710416485,2:162710416727}
V3_AGGREGATE = 162711574829
V3_RETENTION = (18172680258,1051,"5b985c5d2076a839318d30c28c97cff9edf3bea51de80a9f591f898f2894a38d","pr380-frontend-retention-52584621587")
V3_VISUAL = (18171541681,2609490,"86dd66eba871b624e2adf7bcca38570f358137e1b9ec2ce154196e2793f851b5","desktop-visual-checks")
V3_RECEIPT_SHA = "263883b6e1f488330de3b504d2f55d388e566c1b100c396a21c8183b831f7cc9"
V3_LOGS = {
    V3_GATE:"e588a3ff15ec1e2f703a73b6635c9e1e78b0f4a39b381131aecc8786a33ee205",
    V3_CHECKS:"d60c01db0b4ca4e74ff734c718fa59f7f966d0d34c8429b74c90908afc67f8be",
    V3_SHARDS[1]:"d5dda4a0776da30ad5f51442d4116cc2e35c630ce86d3bdc59143857a9aea1b4",
    V3_SHARDS[2]:"1d451f2160a18a30ecaff6a33f9e96b10204c0a39bb69afa9367e7a6a3fe9700",
    V3_AGGREGATE:"d10560a6bd81c7e0610e22e1e08b406670ff8e65b0f223f9f3296c7c71927ef7",
}
DIAG_HEAD = "e71e6994f9185fae208713d227a80c9c42f8042a"
DIAG_TREE = "134c9486b42755c4fe31e65583566c08c943e1aa"
OLD_RUN = 52570670973
OLD_CHECKS = 162661613359
DIAG_RUN = 52577612675
DIAG_JOB = 162685862177
DIAG_BRANCH = "test/e2e-pr380-horizontal-markdown-diagnostic-v2"
VITEST = {1: (162661613992, 169, 2938), 2: (162661613964, 169, 2834)}
VISUAL = (18167170277, 26086007, "0f08e2c42d4fb0813531a297b15909dd79959faf2294b48b24da732ea0e76da8", "desktop-visual-checks")
DIAGNOSTIC = (18168172021, 4227, "e1c98c3baf89bbb4b8f9159a499019e5e013bbe00bef7058d4daf9586a1afd6a", "pr380-horizontal-markdown-diagnostic-52577612675")
LOG_PINS = {
    OLD_CHECKS: "c787a86cf95cfa42bd61312b70d467789c2caafb053cbec3278700e21aa95559",
    VITEST[1][0]: "4c575ddf7a6f2a41818febb1f412ca325e64d26c91269664a9a4b0f95df5fb14",
    VITEST[2][0]: "304af89a692b14dd25fd2af09c84fd3385fd99be47204ab645af5e3fc1e79ee4",
    DIAG_JOB: "7e3d11f946ff707543af657229dadf9fa313abe15503e5f0d7611e054e0cf83c",
}
WORKFLOW = ".github/workflows/frontend.yml"
SCRIPT = "scripts/e2e-pr380-frontend-retention.py"
TEST = "scripts/e2e-pr380-frontend-retention.test.py"
WORKFLOW_NORMALIZED_SHA = "5d5dcf72fa02f82bf701d190c5e48405af1bf17762e9fa822b3996d78bbc7cc7"
SHARED_GUARD_SHA = "440cfd709c0d584a3dbbb59ddb312f7eed57f832ac1d467258832b41a376946e"
SHARED = "scripts/e2e-pr380-successor-retention.py"
TEST_SHA = "36386baee6270f2f222abe0718934699d7fdbce35ca18ab3336affd9013937b0"
# Exact four reviewed quiet/benchmark files. No arbitrary prefix exemption.
QUIET_PINS = {
    "scripts/e2e-paired-renderer-performance.sh": ("b472ab6724c082069a748b2a0a92d7bb607de08b","9c52fc003bbade366ad06173d0d2799508d9841e"),
    "test/apple-review-browser/check-preferences.mjs": ("7ae7794bdc3701d274e54a8c0d6ebbf0a49ba51b","4d717a546adf32953b4491a831e28280bf8f22c2"),
    "test/apple-review-browser/markdown-quiet.mjs": (None,"3fd6c075184f87ff5bbea05e27af24a3b7a30780"),
    "test/apple-review-browser/markdown-quiet.test.mjs": (None,"79e1edceeebb6ed83148c13abe5cb913768fe724"),
}
# Independent frontend ceiling: the shared verifier authenticates the
# exact full old/new blob roster. The frontend consumer also categorically
# rejects any extra path, including modified product/component tests.
SHARED_PATHS = {
    ".github/workflows/e2e-regression.yml",
    "scripts/e2e-native-linux-product-retention.py",
    "scripts/e2e-native-linux-product-retention.test.py",
    SHARED,
    "scripts/e2e-pr380-successor-retention.test.py",
    "test/e2e/changes/mr-close-reopen-selection-retention.json",
}
OID = re.compile(r"[a-f0-9]{40}\Z")
ANSI = re.compile(r"\x1b\[[0-9;]*m")
STAMP = re.compile(r"^\d{4}-\d\d-\d\dT[^ ]+Z (.*)$")

def require(ok, message):
    if not ok: raise ValueError(message)

def sha(data): return hashlib.sha256(data).hexdigest()

def git(*args):
    env = {k:v for k,v in os.environ.items() if not k.startswith("GIT_")}
    return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*args],env=env,timeout=60)

def raw_commit(ref):
    require(OID.fullmatch(ref) is not None,"invalid source ref")
    raw=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    trees=[x[5:].decode("ascii") for x in raw if x.startswith(b"tree ")]
    parents=[x[7:].decode("ascii") for x in raw if x.startswith(b"parent ")]
    require(len(trees)==1 and all(OID.fullmatch(x) for x in trees+parents),"invalid commit header")
    return ref,trees[0],parents

def entries(ref):
    result={}
    for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,path=row.split(b"\t",1); mode,kind,blob=meta.decode("ascii").split(); p=path.decode("utf8")
        require(p not in result and kind in ("blob","commit") and OID.fullmatch(blob),"invalid tree")
        result[p]=(mode,blob)
    return result

def exact_delta(before,after,pins):
    require(set(pins)=={p for p in before.keys()|after.keys() if before.get(p)!=after.get(p)},"wrong full successor delta")
    for p,(a,b) in pins.items():
        require(before.get(p)==a and after.get(p)==b,"wrong reviewed successor blob")

def check_source(env,event):
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and
            env.get("GITHUB_EVENT_NAME")=="pull_request" and env.get("GITHUB_REPOSITORY")==REPO and
            env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and env.get("GITHUB_HEAD_REF")==BRANCH and
            env.get("GITHUB_BASE_REF")=="master" and env.get("GITHUB_REF")=="refs/pull/380/merge" and
            env.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact frontend successor event")
    p=event["pull_request"]; head=p["head"]["sha"]; merge=env["GITHUB_SHA"]
    require(event["number"]==p["number"]==PR and event["repository"]["id"]==REPO_ID and
            event["repository"]["owner"]["id"]==OWNER and p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and
            p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER and
            p["base"]["ref"]=="master" and p["head"]["ref"]==BRANCH and p["base"]["sha"]==BASE,
            "wrong exact PR scope")
    try: git("cat-file","-e",OLD_MERGE+"^{commit}")
    except subprocess.CalledProcessError:
        git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",OLD_MERGE)
    require(raw_commit(OLD_HEAD)==(OLD_HEAD,OLD_TREE,[BASE]) and raw_commit(OLD_MERGE)==(OLD_MERGE,OLD_TREE,[BASE,OLD_HEAD]),"wrong old tested tree")
    try: git("cat-file","-e",V3_MERGE+"^{commit}")
    except subprocess.CalledProcessError:
        git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",V3_MERGE)
    require(raw_commit(V3_HEAD)==(V3_HEAD,V3_TREE,[OLD_HEAD]) and raw_commit(V3_MERGE)==(V3_MERGE,V3_TREE,[BASE,V3_HEAD]),"wrong exact completed frontend source")
    require(entries(V3_HEAD)==entries(V3_MERGE),"different prior frontend tested source")
    try:git("cat-file","-e",V4_MERGE+"^{commit}")
    except subprocess.CalledProcessError:git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",V4_MERGE)
    require(raw_commit(V4_HEAD)==(V4_HEAD,V4_TREE,[V3_HEAD]) and raw_commit(V4_MERGE)==(V4_MERGE,V4_TREE,[BASE,V4_HEAD]) and entries(V4_HEAD)==entries(V4_MERGE),"wrong exact V4 frontend source")
    try:git("cat-file","-e",V5_MERGE+"^{commit}")
    except subprocess.CalledProcessError:git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",V5_MERGE)
    require(raw_commit(V5_HEAD)==(V5_HEAD,V5_TREE,[V4_HEAD]) and raw_commit(V5_MERGE)==(V5_MERGE,V5_TREE,[BASE,V5_HEAD]) and entries(V5_HEAD)==entries(V5_MERGE),"wrong exact V5 frontend source")
    h=raw_commit(head); m=raw_commit(merge)
    require(h[2]==[V5_HEAD] and m==(merge,h[1],[BASE,head]) and git("rev-parse","HEAD").decode().strip()==merge,"wrong exact successor merge")
    before=entries(OLD_HEAD); after=entries(head)
    require(before==entries(OLD_MERGE) and after==entries(merge),"different head and tested trees")
    pins={p:((("100644",a) if a else None),("100644",b)) for p,(a,b) in QUIET_PINS.items()}
    for p in (SCRIPT,TEST,WORKFLOW):
        require(after[p][0]=="100644" and git("show",head+":"+p)==(ROOT/p).read_bytes(),"different checked out guard bytes")
        pins[p]=(before.get(p),after[p])
    self_sha=sha((ROOT/SCRIPT).read_bytes()); workflow=(ROOT/WORKFLOW).read_bytes()
    shared_path=ROOT/SHARED; shared_sha=sha(shared_path.read_bytes())
    require(re.fullmatch(r"[a-f0-9]{64}",SHARED_GUARD_SHA) is not None and shared_sha==SHARED_GUARD_SHA and
            git("show",head+":"+SHARED)==shared_path.read_bytes(),"unprovisioned or wrong shared exact successor guard")
    require(workflow.count(self_sha.encode())==workflow.count(shared_sha.encode())==1 and
            sha(workflow.replace(self_sha.encode(),b"__GUARD_SHA__").replace(shared_sha.encode(),b"__SHARED_GUARD_SHA__"))==WORKFLOW_NORMALIZED_SHA and
            sha((ROOT/TEST).read_bytes())==TEST_SHA,"wrong exact frontend guard control")
    changed={p for p in before.keys()|after.keys() if before.get(p)!=after.get(p)}
    v5=entries(V5_HEAD)
    additional={"scripts/e2e-current-native-normal-retained.py","scripts/e2e-current-native-normal-retained.test.py","scripts/e2e-pr380-retained-native-download.py","scripts/e2e-pr380-retained-native-download.test.py","scripts/e2e-current-native-normal-runtime-setup.py","scripts/e2e-current-native-normal-runtime-setup.test.py","test/e2e/current-native-normal-runtime-dpkg-roster.txt"}
    direct={p for p in v5.keys()|after.keys() if v5.get(p)!=after.get(p)}
    require(direct=={".github/workflows/e2e-regression.yml",WORKFLOW,SHARED,"scripts/e2e-pr380-successor-retention.test.py",SCRIPT,TEST,"scripts/e2e-pr380-retained-native-download.py","scripts/e2e-pr380-retained-native-download.test.py","scripts/e2e-current-native-normal-runtime-setup.py","scripts/e2e-current-native-normal-runtime-setup.test.py"},"wrong exact ten-path direct correction")
    require(changed==set(pins)|SHARED_PATHS|additional,"wrong complete frontend-safe successor paths")
    for p,(a,b) in pins.items():
        require(before.get(p)==a and after.get(p)==b,"wrong exact frontend correction blob")
    # The trusted shared source-only function authenticates every remaining
    # blob and reciprocal normalized controls; no daily archive/runtime prerequisite
    # is invoked by this frontend consumer.
    spec=importlib.util.spec_from_file_location("shared_exact",shared_path)
    shared=importlib.util.module_from_spec(spec); spec.loader.exec_module(shared)
    expected={"head":head,"source":merge,"tree":h[1],"exactChangedPaths":sorted(changed)}
    require(shared.check_source(event,env)==expected,"shared source receipt differs")
    require(not git("status","--porcelain","--untracked-files=all").strip(),"dirty actual successor source")
    return expected

def canonical_log(raw,pin):
    require(len(raw)<32*1024*1024,"job log too large")
    raw=raw.replace(b"\r\n",b"\n")
    require(sha(raw)==pin,"exact old job log differs")
    text=raw.decode("utf-8","strict")
    return [STAMP.fullmatch(line).group(1) for line in ANSI.sub("",text).splitlines() if STAMP.fullmatch(line)]

def marker_rows(lines,kind):
    prefix=kind+" "
    return [json.loads(line[len(prefix):]) for line in lines if line.startswith(prefix)]

def old_checks_log(raw):
    lines=canonical_log(raw,LOG_PINS[OLD_CHECKS]); markers=marker_rows(lines,"GE_RENDERER_CHECK")
    require(len(markers)==len({json.dumps(x,sort_keys=True) for x in markers})==141,"wrong exact partial old marker roster")
    require(all(x in lines for x in ("Modal geometry, scrolling, pinned placement, nested popups, and backdrop interactions passed.",
            "Repository workbench browser geometry passed.","Review and shared diff geometry and pointer reachability passed.")),"missing preceding completed geometry")
    errors=[x for x in lines if x.startswith(("Error:","AssertionError","TypeError","RangeError","ReferenceError","SyntaxError","##[error]"))]
    require(len(errors)==2 and errors[0].startswith("Error: Timed out waiting for actual selected Markdown Markdown Diff ") and
            '"candidateCount":0' in errors[0] and '"stored":"old"' in errors[0] and errors[1]=="##[error]Process completed with exit code 1.","unexpected old geometry failure")
    names={m["variant"] for m in markers if m["id"]=="GE-DIF-009" and m["check"]=="actual-markdown-four-modes-exact-synthetic-sides-and-reload"}
    require(names=={"vertical/light","compact/dark"},"unexpected old failed final geometry marker")
    return {"priorMarkerCount":141,"oldChecksConclusion":"failure","oldPreferencesComplete":False,
            "retained":["fork-stable-both-modes","typecheck-and-bundle","modal","desktop","repository","review"]}

def vitest_log(raw,shard):
    job,files,count=VITEST[shard]; lines=canonical_log(raw,LOG_PINS[job])
    require([x.strip() for x in lines if re.match(r"\s*Test Files\s",x)]==[f"Test Files  {files} passed ({files})"] and
            [x.strip() for x in lines if re.match(r"\s*Tests\s",x)]==[f"Tests  {count} passed ({count})"],"wrong actual Vitest roster")
    return {"shard":shard,"priorJob":job,"files":files,"tests":count,"freshExecution":False}

def archive(raw,pin):
    aid,size,digest,name=pin
    require(len(raw)==size and sha(raw)==digest,"exact artifact digest mismatch")
    z=zipfile.ZipFile(io.BytesIO(raw)); infos=z.infolist()
    require(len(infos)==len({i.filename for i in infos}) and 0<len(infos)<1000 and sum(i.file_size for i in infos)<256*1024*1024 and
            all(not pathlib.PurePosixPath(i.filename).is_absolute() and ".." not in pathlib.PurePosixPath(i.filename).parts and "\\" not in i.filename and not stat.S_ISLNK(i.external_attr>>16) for i in infos) and z.testzip() is None,
            "unsafe artifact roster/CRC")
    return z

def visual_archive(raw):
    with archive(raw,VISUAL) as z:
        names=set(z.namelist())
        required={"docs/desktop/shortcuts-readable.png","docs/repo/repo-changes-tools.png","confirmed-layouts/diff-design-compact.png","review-preferences/markdown-mode-diff-failure-horizontal.png"}
        require(required<=names and len([i for i in z.infolist() if not i.is_dir()])==148,"old preceding geometry or failure screenshot roster differs")
        for n in required:
            require(z.read(n).startswith(b"\x89PNG\r\n\x1a\n"),"invalid old screenshot")
        return {"artifact":VISUAL[0],"sha256":VISUAL[2],"files":148,"crcVerified":True}

def diagnostic_archive(raw):
    with archive(raw,DIAGNOSTIC) as z:
        require(set(z.namelist())=={"diagnostic.log","source-identity.json"},"wrong focused receipt roster")
        s=json.loads(z.read("source-identity.json")); log=z.read("diagnostic.log")
        require(s["diagnosticOnly"] is True and s["formalAdmission"] is False and s["productSourceSha"]==OLD_HEAD and s["productTree"]==OLD_TREE and s["priorMergeSha"]==OLD_MERGE and
                s["actualOverlaySha"]==DIAG_HEAD and s["actualOverlayTree"]==DIAG_TREE and s["priorRun"]==OLD_RUN and s["priorJob"]==OLD_CHECKS and s["originalVisualArtifactId"]==VISUAL[0],"wrong focused raw source")
        require(s["sha256"]=={
            "scripts/e2e-paired-renderer-performance.sh":"e07aa019dcca2df31fbb9052757575052c1c981737d389bc699b10564b1589aa",
            "test/apple-review-browser/check-preferences.mjs":"edff7031d479738e6e18ae290b29c77adda0028d870020b7c2a3c0c5dd3065e1",
            "test/apple-review-browser/markdown-quiet.mjs":"5917320aa8d8b00c3547320a3ac0a0f278e3ef58b479792dda00addcc83511ee",
            "test/apple-review-browser/markdown-quiet.test.mjs":"3a503f5e5175eedddf40a3c5ea0c2dcc4474eea916915f8c14c8cb1905ea75f3"},
            "wrong exact focused payload pins")
        require(sha(log)=="ae82151d80fccacfb17bc6f58223fb3b8d5df15f63ee41f7304ba405bd6aaeea","wrong focused raw log")
        lines=ANSI.sub("",log.decode("utf8")).splitlines()
        markers=marker_rows(lines,"GE_RENDERER_DIAGNOSTIC")
        require(markers==[{"id":"GE-DIF-009","check":"actual-markdown-four-modes-exact-synthetic-sides-and-reload","variant":"horizontal/light","diagnosticOnly":True,"formalAdmission":False}],"wrong focused actual marker")
        q=marker_rows(lines,"Markdown focused quiet receipt")
        require(len(q)==1 and q[0]["quietFrames"]==16 and q[0]["quietMs"]==922 and q[0]["label"]=="Markdown Diff" and q[0]["layout"]=="horizontal" and
                [x["type"] for x in q[0]["pointerEvents"]]==["pointerdown","pointerup"] and all(x["trusted"] is True and x["sameNode"] is True and x["path"]=="README.md" and x["current"]==["README.md"] and x["label"]=="Markdown Diff" for x in q[0]["pointerEvents"]),"wrong actual quiet/click receipt")
        return {"artifact":DIAGNOSTIC[0],"sha256":DIAGNOSTIC[2],"diagnosticOnly":True,"formalAdmission":False,"sharedDefaultProfileEquivalent":False}

def exact_metadata(get,api):
    def j(path):return json.loads(get(path))
    for rid,head,branch,event,path,conclusion in ((OLD_RUN,OLD_HEAD,BRANCH,"pull_request",WORKFLOW,"failure"),(DIAG_RUN,DIAG_HEAD,DIAG_BRANCH,"workflow_dispatch",".github/workflows/e2e-performance-pair.yml","success")):
        r=j(f"actions/runs/{rid}")
        require((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"],r["status"],r["conclusion"])==(rid,1,head,branch,event,path,"completed",conclusion) and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact old run metadata")
    oldctx={"run":OLD_RUN,"attempt":1,"head":OLD_HEAD,"source":OLD_MERGE}
    diagctx={"run":DIAG_RUN,"attempt":1,"head":DIAG_HEAD,"source":DIAG_HEAD}
    jobs=api.listed(get,f"actions/runs/{OLD_RUN}/attempts/1/jobs","jobs")
    require({(x["id"],x["name"],x["conclusion"]) for x in jobs}=={(OLD_CHECKS,"checks","failure"),(VITEST[1][0],"vitest (1)","success"),(VITEST[2][0],"vitest (2)","success"),(162667366525,"build","failure")},"wrong exact old job roster")
    def step(job,n,result):
        row=api.exact_one(job["steps"],n,"actual prerequisite step")
        require(row["status"]=="completed" and row["conclusion"]==result,"wrong exact historical step")
    old=api.exact_one(jobs,"checks","old job"); api.validate_job(old,"checks",oldctx,success=False)
    for n in ("Run actions/checkout@v7","Install pnpm","Install Node","Test fork stable release rules in both dispatch modes","Install dependencies","Typecheck and bundle","Validate modal geometry in Chrome","Retain synthetic visual checks"):step(old,n,"success")
    step(old,"Validate desktop, repository and review geometry in Chrome","failure")
    for n in ("Lint and format check","Node suites needing node_modules (enforced)"):step(old,n,"skipped")
    for shard in VITEST:
        job=api.exact_one(jobs,f"vitest ({shard})","old shard"); api.validate_job(job,f"vitest ({shard})",oldctx)
        step(job,"Component tests (Vitest)","success")
    jobs=api.listed(get,f"actions/runs/{DIAG_RUN}/attempts/1/jobs","jobs")
    require({(x["id"],x["name"],x["conclusion"]) for x in jobs}=={(DIAG_JOB,"pr380-horizontal-markdown-diagnostic","success"),(162685865529,"paired-renderer","skipped")},"wrong exact focused job roster")
    job=api.exact_one(jobs,"pr380-horizontal-markdown-diagnostic","focused job");api.validate_job(job,"pr380-horizontal-markdown-diagnostic",diagctx)
    for n in ("Authenticate exact diagnostic overlay before dependency setup","Install exact fixture dependencies","Unit-check measured quiet and benchmark overlay consistency","One focused real Chromium fixture journey"):step(job,n,"success")
    for pin,ctx in ((VISUAL,oldctx),(DIAGNOSTIC,diagctx)):
        aid,size,digest,name=pin; art=j(f"actions/artifacts/{aid}")
        info=api.validate_artifact(art,name,ctx)
        require(info=={"artifactId":aid,"name":name,"sha256":digest,"metadataSize":size},"artifact metadata differs")

def verify_actual(get,api):
    exact_metadata(get,api)
    logs={i:get(f"actions/jobs/{i}/logs") for i in LOG_PINS}
    result=old_checks_log(logs[OLD_CHECKS])
    shards=[vitest_log(logs[VITEST[i][0]],i) for i in (1,2)]
    canonical_log(logs[DIAG_JOB],LOG_PINS[DIAG_JOB])
    for pin,job in ((VISUAL,OLD_CHECKS),(DIAGNOSTIC,DIAG_JOB)):
        api.verify_upload_job(logs[job],pin[3],{"artifactId":pin[0],"sha256":pin[2]})
    visual=visual_archive(get(f"actions/artifacts/{VISUAL[0]}/zip"))
    diagnostic=diagnostic_archive(get(f"actions/artifacts/{DIAGNOSTIC[0]}/zip"))
    return {"oldRun":OLD_RUN,"oldChecks":result,"retainedVitest":shards,"oldVisual":visual,"focusedDiagnostic":diagnostic,
            "freshRequired":["default-check-preferences-shared-profile","biome-src","enforced-node-16-suites","quiet-helper-4"],"historicalAdmission":False}

def v3_retention_archive(raw):
    with archive(raw,V3_RETENTION) as z:
        require(z.namelist()==["pr380-frontend-retention.json"],"wrong exact completed frontend retention roster")
        b=z.read("pr380-frontend-retention.json")
        require(sha(b)==V3_RECEIPT_SHA,"wrong completed frontend receipt digest")
        r=json.loads(b)
        require(r=={
          "focusedDiagnostic":{"artifact":DIAGNOSTIC[0],"diagnosticOnly":True,"formalAdmission":False,"sha256":DIAGNOSTIC[2],"sharedDefaultProfileEquivalent":False},
          "freshRequired":["default-check-preferences-shared-profile","biome-src","enforced-node-16-suites","quiet-helper-4"],
          "historicalAdmission":False,
          "oldChecks":{"oldChecksConclusion":"failure","oldPreferencesComplete":False,"priorMarkerCount":141,
            "retained":["fork-stable-both-modes","typecheck-and-bundle","modal","desktop","repository","review"]},
          "oldRun":OLD_RUN,
          "oldVisual":{"artifact":VISUAL[0],"crcVerified":True,"files":148,"sha256":VISUAL[2]},
          "retainedVitest":[{"files":169,"freshExecution":False,"priorJob":VITEST[1][0],"shard":1,"tests":2938},
                           {"files":169,"freshExecution":False,"priorJob":VITEST[2][0],"shard":2,"tests":2834}],
          "source":{"head":V3_HEAD,"source":V3_MERGE,"tree":V3_TREE,
            "exactChangedPaths":sorted(set(QUIET_PINS)|SHARED_PATHS|{SCRIPT,TEST,WORKFLOW})}
        },"wrong exact prior frontend receipt semantics")
        return r

def v3_visual_archive(raw):
    with archive(raw,V3_VISUAL) as z:
        names={"review-preferences/"+prefix+"-"+layout+".png" for prefix in
               ("review-full-preference","review-markdown-initial","review-markdown-preference")
               for layout in ("vertical","compact","horizontal")}
        require(set(z.namelist())==names,"wrong exact completed preferences screenshot roster")
        require(all(z.read(n).startswith(b"\x89PNG\r\n\x1a\n") for n in names),"wrong completed preferences PNG")
        return {"artifact":V3_VISUAL[0],"sha256":V3_VISUAL[2],"files":9,"crcVerified":True}

def expected_v3_markers():
    rows=[]
    for v in ("vertical/light","compact/dark","horizontal/light"):
        entries=[("GE-DIF-002","full-file-global-preference-reload-and-restore"),
                 ("GE-DIF-006","distant-real-wheel-hydration-anchor-and-exact-tree-jump"),
                 ("GE-DIF-015","over100-files-bounded-mount-and-comparison-reads"),
                 ("GE-DIF-009","default-markdown-diff-and-slow-tree-anchor"),
                 ("GE-DIF-007","rendered-markdown-space-next-change"),
                 ("GE-DIF-008","rendered-markdown-both-side-caret-and-selection")]
        if v!="compact/dark":entries.append(("GE-DIF-008","full-code-both-side-changed-unchanged-caret-and-selection"))
        entries.append(("GE-DIF-003","exact-tree-target-visible-after-distant-wheel"))
        rows.extend({"id":case,"check":check,"variant":v} for case,check in entries)
    rows.extend({"id":"GE-DIF-009","check":"actual-markdown-four-modes-exact-synthetic-sides-and-reload","variant":v}
                for v in ("vertical/light","compact/dark","horizontal/light"))
    return rows

def checked_v3_log(raw,job):
    lines=canonical_log(raw,V3_LOGS[job])
    require([lines[i+1] for i,x in enumerate(lines[:-1]) if x=="[command]/usr/bin/git log -1 --format=%H"]==[V3_MERGE],"wrong actual completed frontend checkout")
    return lines

def v3_checks_log(raw):
    lines=checked_v3_log(raw,V3_CHECKS); markers=marker_rows(lines,"GE_RENDERER_CHECK")
    require(markers==expected_v3_markers() and len(markers)==26 and not marker_rows(lines,"GE_RENDERER_DIAGNOSTIC"),"wrong actual default shared-profile preferences roster")
    q=marker_rows(lines,"Markdown focused quiet receipt")
    require(len(q)==1 and q[0]["quietFrames"]==17 and q[0]["quietMs"]==927 and q[0]["layout"]=="horizontal" and q[0]["label"]=="Markdown Diff" and
            [x["type"] for x in q[0]["pointerEvents"]]==["pointerdown","pointerup"] and
            all(x["trusted"] is True and x["sameNode"] is True and x["current"]==["README.md"] and x["path"]=="README.md" and x["label"]=="Markdown Diff" for x in q[0]["pointerEvents"]),"wrong actual shared-profile horizontal click")
    require([x for x in lines if x.startswith("ℹ tests ")]==["ℹ tests 4","ℹ tests 477"] and
            [x for x in lines if x.startswith("ℹ pass ")]==["ℹ pass 4","ℹ pass 477"] and
            [x for x in lines if x.startswith("ℹ fail ")]==["ℹ fail 0","ℹ fail 0"] and
            "Checked 1516 files in 1450ms. No fixes applied." in lines and
            not any(x.startswith(("Error:","AssertionError","##[error]")) for x in lines),"wrong actual helper/Biome/enforced Node completion")
    return {"priorJob":V3_CHECKS,"preferencesMarkers":26,"defaultSharedProfileComplete":True,
            "quietHelperTests":4,"biomeFiles":1516,"enforcedNodeTests":477,"freshExecution":False}

def v3_shard_log(raw,shard):
    lines=checked_v3_log(raw,V3_SHARDS[shard]); job,files,count=VITEST[shard]
    rows=[json.loads(x) for x in lines if x.startswith('{"retained":true,')]
    require(rows==[{"retained":True,"freshExecution":False,"priorJob":job,"files":files,"tests":count}] and
            [x for x in lines if x.startswith("Exact verified retention receipt SHA256: ")]==["Exact verified retention receipt SHA256: "+V3_RECEIPT_SHA],"wrong actual retained Vitest receipt")
    return {"shard":shard,"priorRetainedJob":V3_SHARDS[shard],"originalJob":job,"files":files,"tests":count,"freshExecution":False}

def verify_v3_actual(get,api):
    def j(path):return json.loads(get(path))
    r=j(f"actions/runs/{V3_RUN}")
    require((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"],r["status"],r["conclusion"])==
            (V3_RUN,1,V3_HEAD,BRANCH,"pull_request",WORKFLOW,"completed","success") and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,
            "wrong exact completed prior frontend run")
    ctx={"run":V3_RUN,"attempt":1,"head":V3_HEAD,"source":V3_MERGE}
    jobs=api.listed(get,f"actions/runs/{V3_RUN}/attempts/1/jobs","jobs")
    names={V3_GATE:"pr380_frontend_retention",V3_CHECKS:"checks",V3_SHARDS[1]:"vitest (1)",V3_SHARDS[2]:"vitest (2)",V3_AGGREGATE:"build"}
    require({(x["id"],x["name"],x["conclusion"]) for x in jobs}=={(i,n,"success") for i,n in names.items()},"wrong exact completed prior frontend jobs")
    rows={i:api.exact_one(jobs,n,"actual completed frontend job") for i,n in names.items()}
    for i,n in names.items():api.validate_job(rows[i],n,ctx)
    def step(job,name,result):
        v=api.exact_one(rows[job]["steps"],name,"actual completed prerequisite step")
        require(v["status"]=="completed" and v["conclusion"]==result,"wrong actual completed frontend prerequisite")
    step(V3_GATE,"Verify exact immutable frontend prerequisite receipts","success")
    step(V3_GATE,"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")
    for n in ("Install dependencies","Complete only exact PR380 default preferences geometry","Retain synthetic visual checks","Lint and format check","Node suites needing node_modules (enforced)"):step(V3_CHECKS,n,"success")
    for n in ("Test fork stable release rules in both dispatch modes","Typecheck and bundle","Validate modal geometry in Chrome","Validate desktop, repository and review geometry in Chrome"):step(V3_CHECKS,n,"skipped")
    for i in V3_SHARDS.values():
        step(i,"Component tests (Vitest)","skipped")
        step(i,"Record exact retained Vitest shard, not fresh execution","success")
    step(V3_AGGREGATE,"Require every frontend job to succeed","success")
    for pin in (V3_RETENTION,V3_VISUAL):
        aid,size,digest,name=pin; info=api.validate_artifact(j(f"actions/artifacts/{aid}"),name,ctx)
        require(info=={"artifactId":aid,"name":name,"sha256":digest,"metadataSize":size},"completed frontend artifact metadata differs")
    logs={i:get(f"actions/jobs/{i}/logs") for i in V3_LOGS}
    checked_v3_log(logs[V3_GATE],V3_GATE)
    completion=v3_checks_log(logs[V3_CHECKS])
    shards=[v3_shard_log(logs[V3_SHARDS[i]],i) for i in (1,2)]
    aggregate=checked_v3_log(logs[V3_AGGREGATE],V3_AGGREGATE)
    require([x for x in aggregate if x.startswith(("checks=","vitest="))]==["checks=success","vitest=success"],"wrong actual prior required aggregate")
    for pin,job in ((V3_RETENTION,V3_GATE),(V3_VISUAL,V3_CHECKS)):
        api.verify_upload_job(logs[job],pin[3],{"artifactId":pin[0],"sha256":pin[2]})
    prior=v3_retention_archive(get(f"actions/artifacts/{V3_RETENTION[0]}/zip"))
    visual=v3_visual_archive(get(f"actions/artifacts/{V3_VISUAL[0]}/zip"))
    return {"priorRun":V3_RUN,"priorAggregateJob":V3_AGGREGATE,"priorAggregateConclusion":"success","priorSource":prior["source"],
            "priorRetainedProof":prior,"priorCompletion":completion,"priorVitest":shards,"priorCompletedVisual":visual,
            "freshExecution":False,"historicalAdmission":False}


V4_HEAD="e532c429af8a1e6adc6c31216496d31a6fec4046"
V4_MERGE="9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab"
V4_TREE="849e465a610ec48d012249b3393ef8ae3f9ee1bb"
V4_RUN=52630338809
V4_GATE=162866770582
V4_CHECKS=162867001948
V4_SHARDS={1:162867001904,2:162867001903}
V4_AGGREGATE=162867167058
V4_RECEIPT=(18190468643,1473,"28b396e26fd4cf3ba683688b07601dd3bdeade4297c9d728f6efd0d8112e288e","pr380-frontend-retention-52630338809")
V4_RECEIPT_SHA="9b62ea5d7114f26c2f035a1dd6b22665e00077589037464bf1b30d42585d7c1c"
V4_LOGS={V4_GATE:"559cf176e47d47467a1feb28f0e27545195bd069140284636717a6e4a6d04c4e",
 V4_CHECKS:"b3c81930d0015691a1653222ff6b7c91308f067775a5276fdd997c8993c4bdb0",
 V4_SHARDS[1]:"0c47c2b4af1c228cbfa67c5cbaaf4c7fd9595e48d1d0d30d45d8db11345b083d",
 V4_SHARDS[2]:"7ae708d27106b01d803b287794257d23d83a536df5052c5ef21842b14ca3ca2b",
 V4_AGGREGATE:"6059be8c90c31f390cb27f784e8f2b59ca0bf9ec69ad0c406738bc00941f9d25"}
def v4_retention_archive(raw):
    with archive(raw,V4_RECEIPT) as z:
        require(z.namelist()==["pr380-frontend-retention.json"],"wrong exact V4 complete frontend receipt roster")
        b=z.read("pr380-frontend-retention.json")
        require(sha(b)==V4_RECEIPT_SHA,"wrong exact V4 frontend receipt bytes")
        r=json.loads(b)
        require(r["source"]["head"]==V4_HEAD and r["source"]["tree"]==V4_TREE and r["source"]["source"]==V4_MERGE and r["priorRun"]==V3_RUN and r["priorAggregateJob"]==V3_AGGREGATE and r["priorAggregateConclusion"]=="success" and r["priorCompletion"]["defaultSharedProfileComplete"] is True and r["priorCompletion"]["preferencesMarkers"]==26 and r["priorCompletion"]["enforcedNodeTests"]==477 and r["priorCompletion"]["quietHelperTests"]==4 and r["freshExecution"] is False and r["historicalAdmission"] is False,"wrong exact completed V4 frontend receipt semantics")
        return r
def checked_v4_log(raw,job):
    lines=canonical_log(raw,V4_LOGS[job])
    require([lines[i+1] for i,x in enumerate(lines[:-1]) if x=="[command]/usr/bin/git log -1 --format=%H"]==[V4_MERGE],"wrong actual completed V4 frontend checkout")
    return lines
def verify_v4_actual(get,api):
    def j(path):return json.loads(get(path))
    r=j(f"actions/runs/{V4_RUN}")
    require((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"],r["status"],r["conclusion"])==
        (V4_RUN,1,V4_HEAD,BRANCH,"pull_request",WORKFLOW,"completed","success") and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact terminal V4 frontend run")
    ctx={"run":V4_RUN,"attempt":1,"head":V4_HEAD,"source":V4_MERGE}
    jobs=api.listed(get,f"actions/runs/{V4_RUN}/attempts/1/jobs","jobs")
    names={V4_GATE:"pr380_frontend_retention",V4_CHECKS:"checks",V4_SHARDS[1]:"vitest (1)",V4_SHARDS[2]:"vitest (2)",V4_AGGREGATE:"build"}
    require(len(jobs)==len(names) and {(x["id"],x["name"],x["conclusion"]) for x in jobs}=={(i,n,"success") for i,n in names.items()},"wrong exact completed V4 frontend jobs")
    rows={i:api.exact_one(jobs,n,"actual completed V4 frontend job") for i,n in names.items()}
    for i,n in names.items():api.validate_job(rows[i],n,ctx)
    def step(job,name,result):
        v=api.exact_one(rows[job]["steps"],name,"actual completed V4 prerequisite step")
        require(v["status"]=="completed" and v["conclusion"]==result,"wrong actual V4 completed prerequisite")
    step(V4_GATE,"Verify exact immutable frontend prerequisite receipts","success")
    step(V4_GATE,"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")
    for n in ("Install pnpm","Install Node","Test fork stable release rules in both dispatch modes","Install dependencies","Typecheck and bundle","Validate modal geometry in Chrome","Validate desktop, repository and review geometry in Chrome","Retain synthetic visual checks","Lint and format check","Node suites needing node_modules (enforced)"):step(V4_CHECKS,n,"skipped")
    step(V4_CHECKS,"Record exact completed prior frontend checks, not fresh execution","success")
    for i in V4_SHARDS.values():
        for n in ("Install pnpm","Install Node","Install dependencies","Component tests (Vitest)"):step(i,n,"skipped")
        step(i,"Record exact completed prior retained Vitest shard, not fresh execution","success")
    step(V4_AGGREGATE,"Require every frontend job to succeed","success")
    aid,size,digest,name=V4_RECEIPT
    artifacts=api.listed(get,f"actions/runs/{V4_RUN}/artifacts","artifacts")
    require(len(artifacts)==1 and artifacts[0]["id"]==aid,"wrong V4 frontend exact artifact roster")
    want={"artifactId":aid,"name":name,"sha256":digest,"metadataSize":size}
    require(api.validate_artifact(artifacts[0],name,ctx)==api.validate_artifact(j(f"actions/artifacts/{aid}"),name,ctx)==want and artifacts[0]["workflow_run"]["head_repository_id"]==REPO_ID,"wrong actual completed V4 frontend artifact metadata")
    logs={i:get(f"actions/jobs/{i}/logs") for i in names}
    lines={i:checked_v4_log(log,i) for i,log in logs.items()}
    check={"retained":True,"freshExecution":False,"priorRun":V3_RUN,"priorChecksJob":V3_CHECKS,"priorBuildJob":V3_AGGREGATE,"defaultPreferencesComplete":True,"biomeComplete":True,"enforcedNodeTests":477,"quietHelperTests":4}
    require([json.loads(x) for x in lines[V4_CHECKS] if x.startswith('{"retained":true,')]==[check],"wrong actual retained V4 checks")
    for sh,i in V4_SHARDS.items():
        j0,files,count=VITEST[sh]
        expected={"retained":True,"freshExecution":False,"priorRetainedJob":V3_SHARDS[sh],"priorJob":j0,"files":files,"tests":count}
        require([json.loads(x) for x in lines[i] if x.startswith('{"retained":true,')]==[expected],"wrong actual V4 retained shard")
    for i in (V4_CHECKS,*V4_SHARDS.values()):
        require([x for x in lines[i] if x.startswith("Exact verified retention receipt SHA256: ")]==["Exact verified retention receipt SHA256: "+V4_RECEIPT_SHA],"wrong actual V4 retained receipt")
    require([x for x in lines[V4_AGGREGATE] if x.startswith(("checks=","vitest="))]==["checks=success","vitest=success"],"wrong actual V4 required aggregate")
    api.verify_upload_job(logs[V4_GATE],name,want)
    prior=v4_retention_archive(get(f"actions/artifacts/{aid}/zip"))
    return {"priorRun":V4_RUN,"priorAggregateJob":V4_AGGREGATE,"priorAggregateConclusion":"success","priorRetainedProof":prior,"freshExecution":False,"historicalAdmission":False}

V5_HEAD="d17e257d801f962f744980d93ff6f7e3594ac07d"
V5_MERGE="b77632494e736b63f59313acc92584b911e6a69c"
V5_TREE="a501190e146f54d42102190120a142b6d1eb3cf0"
V5_RUN=52636656275
V5_GATE=162887973394
V5_CHECKS=162888145972
V5_SHARDS={1:162888146106,2:162888145991}
V5_AGGREGATE=162888338975
V5_RECEIPT=(18192029010,1730,"712fe055ec98fd238e3ec48d742c46ff15a83b5c47f45e8c84138a6cd2fae30c","pr380-frontend-retention-52636656275")
V5_RECEIPT_SHA="38e2e91c95cdf4596283c776c9a44d911976371ba2e903d0ec7a8d7bc8b29a60"
V5_LOGS={V5_GATE:"3aabba7b7349afa959c1990e86221b5b36779850b35bed7580be900e9badc45a",
 V5_CHECKS:"074010f923faaae61dd739c7b376d4a5669639b0ee176be29c29eb4909d04f57",
 V5_SHARDS[1]:"b28ba1f6561b4b1ce6b0b7a45134747a61973baeec118c74a831db1e153f7d26",
 V5_SHARDS[2]:"5836087c0e5d432879858fb2c16865964c588ec5c9eadf1c8d64793b40f78284",
 V5_AGGREGATE:"42bff1222eded5653dfa56255edca3e3d5ab8cb00c2bb06f8f5bf5ea63a250d4"}
def v5_retention_archive(raw):
    with archive(raw,V5_RECEIPT) as z:
        require(z.namelist()==["pr380-frontend-retention.json"],"wrong exact V5 complete frontend receipt roster")
        b=z.read("pr380-frontend-retention.json")
        require(len(b)==6922 and sha(b)==V5_RECEIPT_SHA,"wrong exact V5 frontend receipt bytes")
        r=json.loads(b)
        require(r["source"]["head"]==V5_HEAD and r["source"]["tree"]==V5_TREE and r["source"]["source"]==V5_MERGE and len(r["source"]["exactChangedPaths"])==20 and r["priorRetainedProof"]["source"]["source"]==V4_MERGE and r["priorRun"]==V4_RUN and r["priorAggregateJob"]==V4_AGGREGATE and r["priorAggregateConclusion"]=="success" and r["priorRetainedProof"]["priorCompletion"]["defaultSharedProfileComplete"] is True and r["priorCompletion"]["preferencesMarkers"]==26 and r["priorCompletion"]["enforcedNodeTests"]==477 and r["priorCompletion"]["quietHelperTests"]==4 and r["freshExecution"] is False and r["historicalAdmission"] is False,"wrong exact completed V5 frontend receipt semantics")
        return r
def checked_v5_log(raw,job):
    lines=canonical_log(raw,V5_LOGS[job])
    require([lines[i+1] for i,x in enumerate(lines[:-1]) if x=="[command]/usr/bin/git log -1 --format=%H"]==[V5_MERGE],"wrong actual completed V5 frontend checkout")
    return lines
def verify_v5_actual(get,api):
    def j(path):return json.loads(get(path))
    r=j(f"actions/runs/{V5_RUN}")
    require((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"],r["status"],r["conclusion"])==
        (V5_RUN,1,V5_HEAD,BRANCH,"pull_request",WORKFLOW,"completed","success") and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact terminal V5 frontend run")
    ctx={"run":V5_RUN,"attempt":1,"head":V5_HEAD,"source":V5_MERGE}
    jobs=api.listed(get,f"actions/runs/{V5_RUN}/attempts/1/jobs","jobs")
    names={V5_GATE:"pr380_frontend_retention",V5_CHECKS:"checks",V5_SHARDS[1]:"vitest (1)",V5_SHARDS[2]:"vitest (2)",V5_AGGREGATE:"build"}
    require(len(jobs)==len(names) and {(x["id"],x["name"],x["conclusion"]) for x in jobs}=={(i,n,"success") for i,n in names.items()},"wrong exact completed V5 frontend jobs")
    rows={i:api.exact_one(jobs,n,"actual completed V5 frontend job") for i,n in names.items()}
    for i,n in names.items():api.validate_job(rows[i],n,ctx)
    def step(job,name,result):
        v=api.exact_one(rows[job]["steps"],name,"actual completed V5 prerequisite step")
        require(v["status"]=="completed" and v["conclusion"]==result,"wrong actual V5 completed prerequisite")
    step(V5_GATE,"Verify exact immutable frontend prerequisite receipts","success")
    step(V5_GATE,"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")
    for n in ("Install pnpm","Install Node","Test fork stable release rules in both dispatch modes","Install dependencies","Typecheck and bundle","Validate modal geometry in Chrome","Validate desktop, repository and review geometry in Chrome","Retain synthetic visual checks","Lint and format check","Node suites needing node_modules (enforced)"):step(V5_CHECKS,n,"skipped")
    step(V5_CHECKS,"Record exact completed prior frontend checks, not fresh execution","success")
    for i in V5_SHARDS.values():
        for n in ("Install pnpm","Install Node","Install dependencies","Component tests (Vitest)"):step(i,n,"skipped")
        step(i,"Record exact completed prior retained Vitest shard, not fresh execution","success")
    step(V5_AGGREGATE,"Require every frontend job to succeed","success")
    aid,size,digest,name=V5_RECEIPT
    artifacts=api.listed(get,f"actions/runs/{V5_RUN}/artifacts","artifacts")
    require(len(artifacts)==1 and artifacts[0]["id"]==aid,"wrong V5 frontend exact artifact roster")
    want={"artifactId":aid,"name":name,"sha256":digest,"metadataSize":size}
    require(api.validate_artifact(artifacts[0],name,ctx)==api.validate_artifact(j(f"actions/artifacts/{aid}"),name,ctx)==want and artifacts[0]["workflow_run"]["head_repository_id"]==REPO_ID,"wrong actual completed V5 frontend artifact metadata")
    logs={i:get(f"actions/jobs/{i}/logs") for i in names}
    lines={i:checked_v5_log(log,i) for i,log in logs.items()}
    check={"retained":True,"freshExecution":False,"priorRun":V4_RUN,"priorChecksJob":V4_CHECKS,"priorBuildJob":V4_AGGREGATE,"defaultPreferencesComplete":True,"biomeComplete":True,"enforcedNodeTests":477,"quietHelperTests":4}
    require([json.loads(x) for x in lines[V5_CHECKS] if x.startswith('{"retained":true,')]==[check],"wrong actual retained V5 checks")
    for sh,i in V5_SHARDS.items():
        j0,files,count=VITEST[sh]
        expected={"retained":True,"freshExecution":False,"priorRetainedJob":V4_SHARDS[sh],"priorJob":j0,"files":files,"tests":count}
        require([json.loads(x) for x in lines[i] if x.startswith('{"retained":true,')]==[expected],"wrong actual V5 retained shard")
    for i in (V5_CHECKS,*V5_SHARDS.values()):
        require([x for x in lines[i] if x.startswith("Exact verified retention receipt SHA256: ")]==["Exact verified retention receipt SHA256: "+V5_RECEIPT_SHA],"wrong actual V5 retained receipt")
    require([x for x in lines[V5_AGGREGATE] if x.startswith(("checks=","vitest="))]==["checks=success","vitest=success"],"wrong actual V5 required aggregate")
    api.verify_upload_job(logs[V5_GATE],name,want)
    prior=v5_retention_archive(get(f"actions/artifacts/{aid}/zip"))
    return {"priorRun":V5_RUN,"priorAggregateJob":V5_AGGREGATE,"priorAggregateConclusion":"success","priorRetainedProof":prior,"freshExecution":False,"historicalAdmission":False}


def main():
    src=check_source(os.environ,json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_text()))
    spec=importlib.util.spec_from_file_location("api",ROOT/"scripts/e2e-historical-proof-primitives.py")
    api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
    result={"source":src,**verify_v5_actual(api.github_get,api)}
    path=pathlib.Path(os.environ["RUNNER_TEMP"])/"pr380-frontend-retention.json"
    data=(json.dumps(result,indent=2,sort_keys=True)+"\n").encode();path.write_bytes(data)
    with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as out:
        out.write("retained=true\nreceipt_sha="+sha(data)+"\n")
if __name__=="__main__":main()
