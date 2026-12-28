"""One-time authenticated #355 package reuse; current native consumer must run.
No stable key, release verification, historical/canonical evidence reuse or general cache.
"""
import hashlib, importlib.util, io, json, os, pathlib, re, stat, subprocess, sys, zipfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("transport",HERE/"e2e-historical-proof-primitives.py")
api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
require=api.require
PR=355;RUN=52197058340;ATTEMPT=1;HEAD="e67ab2349170c10a9049424233d9ece4e37f7f87";SOURCE="ba9895a524c25c852cc09047cfa30893b2bad903"
TREE="26db3b2a10e62a2629b239527f8abec7d1bab5ae";BASE="910d21fa1992e80c6c3b5dcaa28d9b84814e8175"
BRANCH="fix/app008-command-palette-focus-return"
WORKFLOW=".github/workflows/e2e-regression.yml"
SLOTS={"linux":(161409889925,"Linux","GitDesktop-Flowforever-linux-x86_64.AppImage"),"macos":(161409890354,"macOS","GitDesktop-Flowforever-macos-universal.dmg")}
PINS="test/e2e/packaged/pr-candidate-reuse.json"
# Exact known CRLF portability + one-time reuse plumbing. No wildcard, no
# source/lock/config/test feature changes outside the specifically reviewed paths.
DELTA={WORKFLOW,PINS,"scripts/e2e-pr-package-candidate.test.mjs","scripts/e2e-pr-package-candidate.mjs","scripts/e2e-pr-package-candidate-reuse.py","scripts/e2e-pr-package-candidate-reuse.test.py","scripts/e2e-packaged-pair.py","scripts/e2e-packaged-pair.test.py","docs/quality/E2E-PRODUCT-PR-PACKAGE.md"}
# Independently reviewed #357 evidence-only tree, not a product delta.
# The actual approved squash base has this exact SHA, tree and prior sole
# parent. Every changed post-blob is pinned in addition to the tree SHA.
NEXT_REVIEWED_HEAD="75bd61556c1bf2026760e052e3c9d289ca9c8c8d"
NEXT_BASE_TREE="2ada9f32fac2a9ab65c331d0fc76e26e1c72db95"
NEXT_MERGED_BASE="768dd76349ed400cb1b118c763726d58927fe814"
NEXT_EVIDENCE_PINS={'.github/workflows/e2e-catalog.yml': '100644 blob 4f4f34820499fc739960345159e999e8525968b0', '.github/workflows/e2e-regression.yml': '100644 blob f9960260c1089c7117ebd619e74208f54f51d1cf', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '100644 blob 56207b314f96ea5ba3aff67a46b24d0151656163', 'docs/quality/E2E-HISTORICAL-DIFF-LAYERS.md': '100644 blob 961ba11b9deaca6f3159c9d0a5188ac82c402677', 'scripts/e2e-historical-admissions.mjs': '100644 blob 9f8ece9f1674078097c182d18de48d2b842099b8', 'scripts/e2e-historical-admissions.test.mjs': '100644 blob dc25f972a4dbff671e4ba88d00ccededb4cd45e6', 'scripts/e2e-historical-diff-layers-audit.py': '100644 blob a0f69536bae799622d01764f3510565653635487', 'scripts/e2e-historical-diff-layers-audit.test.py': '100644 blob 4f0db02034116ae75df2a88c793fda8f5050230d', 'scripts/e2e-historical-git-diff-proof-scope.py': '100644 blob 48167b3648610af0dc248b229d0dcd9e2cafc3b5', 'scripts/e2e-historical-git-diff-proof-scope.test.py': '100644 blob 0d9318165a52e5856dcdd67e3cdca0cc2b1b2c87', 'scripts/e2e-historical-ledger-audit.py': '100644 blob d7f90a014f6436704f6e7720955ca014ac05b67e', 'scripts/e2e-historical-ledger-audit.test.py': '100644 blob 6cdbc232435994181167bc2150dda76300939622', 'scripts/e2e-historical-native-git-worktree-proof.py': '100644 blob f74b2920321467d1ca598527d2a90ad36ea71016', 'scripts/e2e-historical-native-git-worktree-proof.test.py': '100644 blob a2f9a416ba6903b66bfd96fe97cd4e26643e1816', 'scripts/e2e-historical-next-proof-scope.test.py': '100644 blob 9c3911145f69b5451a37e38a3ec5f1c120b4aebe', 'scripts/e2e-historical-proof-scope.py': '100644 blob a4b4bc6139776fdc2230403f8920b171e22dfed3', 'test/e2e/catalog/historical-diff-layers-candidates.json': '100644 blob 05edecd9993d50b8447c5fb18ed294c787500b22', 'test/e2e/catalog/historical-diff-layers-proof.json': '100644 blob c6af81f2d0917e474ba36db781fb0c047bf21c58', 'test/e2e/catalog/historical-native-git-worktree-v3-candidates.json': '100644 blob 986375cb2b0b94855c1dda1541626b2ac20545ab', 'test/e2e/catalog/historical-native-git-worktree-v3-proof.json': '100644 blob 89e42f178ac085424591b64527a1c6816f804067', 'test/e2e/catalog/historical-native.json': '100644 blob dc64caef0241d3b24222f2a34930b1f01f381071'}
NEXT_TEST_MERGE_EXCEPTIONS={WORKFLOW,"scripts/e2e-historical-next-proof-scope.test.py","scripts/e2e-historical-git-diff-proof-scope.test.py"}
LIMIT=300*1024*1024
H40=re.compile(r"[0-9a-f]{40}\Z");H64=re.compile(r"[0-9a-f]{64}\Z")
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):return subprocess.check_output(["git",*args],timeout=30)
def text(*args):return git(*args).decode().strip()
def pin_for(slot,pins):
    require(set(pins)=={"schemaVersion","run","attempt","head","source","tree","entries"} and pins["schemaVersion"]==1,"wrong reuse pin schema")
    require((pins["run"],pins["attempt"],pins["head"],pins["source"],pins["tree"])==(RUN,ATTEMPT,HEAD,SOURCE,TREE),"wrong pinned prior source")
    require(set(pins["entries"])<=set(SLOTS) and slot in pins["entries"],"no reviewed artifact pin")
    row=pins["entries"][slot]
    require(set(row)=={"artifactId","name","sha256","metadataSize"} and type(row["artifactId"]) is int and row["artifactId"]>0 and type(row["metadataSize"]) is int and 0<row["metadataSize"]<=LIMIT and H64.fullmatch(row["sha256"]),"invalid prior artifact pin")
    require(row["name"]==f"unpublished-pr-candidate-{slot}-{RUN}-attempt-{ATTEMPT}","wrong artifact name")
    return row
def fingerprint_rows(rows,excluded=DELTA):
    require(rows.endswith(b"\0"),"invalid tree rows")
    result=[]
    for row in rows[:-1].split(b"\0"):
        meta,path=row.split(b"\t",1)
        require(re.fullmatch(br"(?:100644|100755|120000|160000) (?:blob|commit) [0-9a-f]{40}",meta),"invalid tree entry")
        if path.decode() not in excluded:result.append(row)
    require(result and len(result)==len(set(result)),"invalid fingerprint roster")
    return sha(b"\0".join(result)+b"\0")
def approved_base(base):
    require(H40.fullmatch(base),"invalid actual base SHA")
    if base==BASE:return set(DELTA)
    require(base==NEXT_MERGED_BASE and text("rev-parse",base+"^{tree}")==NEXT_BASE_TREE and text("show","-s","--format=%P",base)==BASE,"not exact reviewed #357 squash base")
    changed=set(git("diff","--name-only","--no-renames","-z",BASE,base).decode().split("\0"))-{""}
    require(changed==set(NEXT_EVIDENCE_PINS),"wrong #357 reviewed evidence path roster")
    for path,pin in NEXT_EVIDENCE_PINS.items():
        require(text("ls-tree",base,"--",path).split("\t")[0]==pin,"#357 reviewed evidence blob mismatch")
    return DELTA|set(NEXT_EVIDENCE_PINS)
def current(slot,env=os.environ):
    job,runner,_=SLOTS[slot]
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")==runner and env.get("GITHUB_JOB")=="packaged-"+slot and env.get("GITHUB_REPOSITORY")==api.REPO and env.get("GITHUB_REPOSITORY_ID")==str(api.REPO_ID),"wrong hosted candidate context")
    require(env.get("GITHUB_EVENT_NAME")=="pull_request" and env.get("GITHUB_REF")=="refs/pull/355/merge" and env.get("GITHUB_WORKFLOW_REF")==api.REPO+"/"+WORKFLOW+"@refs/pull/355/merge","wrong exact candidate workflow")
    e=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes());pr=e["pull_request"]
    require(e["number"]==PR and pr["base"]["ref"]=="master" and H40.fullmatch(pr["base"]["sha"]) and pr["head"]["ref"]==BRANCH and all(pr[k]["repo"]["id"]==api.REPO_ID and pr[k]["repo"]["full_name"]==api.REPO for k in ("base","head")),"wrong PR/base/head")
    source=text("rev-parse","HEAD");head=pr["head"]["sha"];base=pr["base"]["sha"];tree=text("rev-parse","HEAD^{tree}");allowed=approved_base(base)
    require(H40.fullmatch(source) and H40.fullmatch(head) and H40.fullmatch(tree) and source==env["GITHUB_SHA"]==env["GITHUB_WORKFLOW_SHA"],"wrong actual tested source")
    require(text("show","-s","--format=%P","HEAD").split()==[base,head] and text("rev-parse",head+"^{tree}")==tree,"actual merge not exact head plus base")
    require(not text("status","--porcelain","--untracked-files=no"),"dirty current source")
    require(text("rev-parse",HEAD+"^{tree}")==TREE and subprocess.run(["git","merge-base","--is-ancestor",HEAD,head],timeout=15).returncode==0,"previous head not exact ancestor")
    changed=set(git("diff","--name-only","--no-renames","-z",HEAD,source).decode().split("\0"))-{""}
    require(DELTA<=changed<=allowed,"unexpected current reuse source delta")
    if base==BASE:require(changed==DELTA,"wrong exact previous-base delta")
    else:
        # Every new evidence blob is retained exactly, except the original
        # reviewed workflow and two historical tests needing immutable source
        # fixture updates. No edits to ledgers, policies or product source.
        for path,pin in NEXT_EVIDENCE_PINS.items():
            if path not in NEXT_TEST_MERGE_EXCEPTIONS:
                require(text("ls-tree",source,"--",path).split("\t")[0]==pin,"current source modified reviewed #357 evidence")
    prior=fingerprint_rows(git("ls-tree","-rz",HEAD),allowed);now=fingerprint_rows(git("ls-tree","-rz",source),allowed)
    require(prior==now,"build inputs changed")
    run=env["GITHUB_RUN_ID"];attempt=env["GITHUB_RUN_ATTEMPT"]
    require(re.fullmatch(r"[1-9]\d*",run) and int(run)>RUN and re.fullmatch(r"[1-9]\d*",attempt),"wrong new run")
    return {"sourceSha":source,"sourceTree":tree,"headSha":head,"baseSha":base,"prNumber":PR,"job":"packaged-"+slot,"runId":run,"attempt":attempt,"inputFingerprint":now,"priorInputFingerprint":prior}
def upload(log,name,info):
    s=log.decode("utf-8")
    start=list(re.finditer(r"Uploading artifact: "+re.escape(name)+r"\.zip(?:\r?\n|$)",s))
    end=list(re.finditer(r"Artifact "+re.escape(name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",s))
    require(len(start)==len(end)==1 and start[0].end()<end[0].start() and int(end[0].group(1))==info["artifactId"],"wrong exact producer log")
    span=s[start[0].end():end[0].start()]
    require("Uploading artifact:" not in span and re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",span)==[info["sha256"]],"wrong exact producer upload digest")
def verify_metadata(slot,info,get=api.metadata_get,logs=api.read_upload_job_log):
    ctx={"run":RUN,"attempt":ATTEMPT,"head":HEAD,"source":SOURCE}
    run=json.loads(get(f"actions/runs/{RUN}"));commit=json.loads(get("git/commits/"+SOURCE))
    require(run["id"]==RUN and run["run_attempt"]==ATTEMPT and run["head_sha"]==HEAD and run["head_branch"]==BRANCH and run["event"]=="pull_request" and run["path"].split("@")[0]==WORKFLOW and run["repository"]["id"]==api.REPO_ID and run["head_repository"]["id"]==api.REPO_ID and run["status"] in ("in_progress","completed"),"wrong prior workflow")
    require(commit["sha"]==SOURCE and commit["tree"]["sha"]==TREE and [p["sha"] for p in commit["parents"]]==[BASE,HEAD],"wrong prior merge source")
    job=api.exact_one(api.listed(get,f"actions/runs/{RUN}/attempts/{ATTEMPT}/jobs","jobs"),"packaged-"+slot,"candidate producer")
    require(job["id"]==SLOTS[slot][0],"wrong exact prior job")
    api.validate_job(job,"packaged-"+slot,ctx,success=True)
    build=api.exact_one(job["steps"],f"Build and verify one disposable candidate installer ({slot})","candidate build")
    require(build["status"]=="completed" and build["conclusion"]=="success","prior candidate build not actually complete")
    consumer=api.exact_one(job["steps"],"Launch both actual pinned AppImages offline" if slot=="linux" else "Actual DMG copy, replacement and visible bundle window","candidate consumer")
    require(consumer["status"]=="completed" and consumer["conclusion"]=="success","prior candidate job not green")
    item=api.exact_one(api.listed(get,f"actions/runs/{RUN}/artifacts","artifacts"),info["name"],"exact candidate artifact")
    direct=json.loads(get(f"actions/artifacts/{info['artifactId']}"))
    require(api.validate_artifact(item,info["name"],ctx)==api.validate_artifact(direct,info["name"],ctx)==info and item["workflow_run"]["head_repository_id"]==direct["workflow_run"]["head_repository_id"]==api.REPO_ID,"wrong authoritative artifact")
    upload(logs(f"actions/jobs/{job['id']}/logs"),info["name"],info)
def strict_zip(slot,raw,info):
    _,_,name=SLOTS[slot];members={name,name+".sig","candidate.key.pub","config.json","source.json","pr-candidate-pair.json"}
    require(len(raw)==info["metadataSize"]<=LIMIT and sha(raw)==info["sha256"],"prior raw zip digest/size mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        rows=z.infolist();require(len(rows)==len(members) and set(z.namelist())==members and sum(r.file_size for r in rows)<=LIMIT,"unsafe prior archive member roster")
        require(all(not r.is_dir() and not stat.S_ISLNK(r.external_attr>>16) for r in rows) and z.testzip() is None,"prior archive CRC or symlink")
        return {n:z.read(n) for n in members}
def verify_files(slot,files):
    _,_,name=SLOTS[slot];pair=json.loads(files["pr-candidate-pair.json"]);source=json.loads(files["source.json"])
    context={"schemaVersion":1,"sourceSha":SOURCE,"sourceTree":TREE,"baseSha":BASE,"headSha":HEAD,"prNumber":PR,"job":"packaged-"+slot,"runId":str(RUN),"attempt":str(ATTEMPT),"oldVersion":"0.15.111","oldSourceSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","oldReleaseTag":"fork-v0.15.111","candidateVersion":"0.15.112","channel":"unpublished-disposable-pr-candidate","releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
    require(source=={**context,"platform":slot,"configDigest":sha(files["config.json"])},"prior exact source/config receipt")
    require(set(pair)==set(context)|{"platform","oldAsset","candidateAsset","signing"} and all(pair[k]==v for k,v in context.items()) and pair["platform"]==slot,"prior candidate pair identity")
    require(pair["candidateAsset"]=={"name":name,"bytes":len(files[name]),"sha256":sha(files[name]),"signatureSha256":sha(files[name+".sig"])},"prior installer/signature digest")
    require(pair["signing"]=={"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":sha(files["candidate.key.pub"]),"candidateConfigSha256":sha(files["config.json"])},"prior ephemeral signature/config receipt")
    return pair
def stage(slot):
    now=current(slot);pins=json.loads(pathlib.Path(PINS).read_bytes());info=pin_for(slot,pins)
    verify_metadata(slot,info)
    files=strict_zip(slot,api.metadata_get(f"actions/artifacts/{info['artifactId']}/zip"),info)
    pair=verify_files(slot,files)
    root=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve()/"ge-pr-candidate-reuse"
    require(not root.exists() and not root.is_symlink(),"preexisting candidate reuse download")
    root.mkdir(mode=0o700)
    for n,data in files.items():
        with (root/n).open("xb") as f:f.write(data)
    proof={"schemaVersion":1,"policy":"app008-one-time-reviewed-test-only-package-reuse","producerRunId":RUN,"producerAttempt":ATTEMPT,"producerJobId":SLOTS[slot][0],"producerHeadSha":HEAD,"producerSourceSha":SOURCE,"producerSourceTree":TREE,"artifact":info,"priorPairSha256":sha(files["pr-candidate-pair.json"]),"currentSource":now,"priorCandidateAsset":pair["candidateAsset"],"caseResultsReused":False,"releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
    (root/"reuse-provenance.json").write_text(json.dumps(proof,indent=2)+"\n")
    print("Authenticated prior candidate artifact; actual new isolated consumer and signature verification still required.")
if __name__=="__main__":
    require(len(sys.argv)==2 and sys.argv[1] in SLOTS,"invalid candidate reuse slot")
    stage(sys.argv[1])
