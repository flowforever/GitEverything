"""Signed-production-package transfer between exact hosted pilot workers.
No Tauri or frontend build. Every consumer independently verifies release
payload signatures again; authenticated raw ZIP provenance is not a substitute.
"""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import re
import time
import urllib.error
import urllib.parse
import urllib.request

HERE=Path(__file__).resolve().parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+".py"))
    obj=importlib.util.module_from_spec(spec); spec.loader.exec_module(obj); return obj
dispatch=load("e2e-packaged-pilot-dispatch")
shared=load("e2e-native-build-shadow-artifacts")
signature=load("e2e-packaged-signature-proof")
api=shared.api
require=api.require
PLATFORMS={"linux":"Linux","windows":"Windows","macos":"macOS"}
VERSIONS=("0.15.110","0.15.111")
METADATA={"download.json","source-identity.json","updater-signature-verification.json"}
PREFIX="nonadmission-signed-package-input"
SCOPE="exact published release payload transfer; non-admission"
REUSE_POLICY="immutable-published-release-prior-producer-v1"
PRIOR_CONTEXT={"run":52100149088,"attempt":1,"head":"65e824068998a0c4ade0506ddbd786241e090520","source":"65e824068998a0c4ade0506ddbd786241e090520","dispatchScope":dispatch.SCOPE,"profile":"daily","ref":dispatch.HISTORICAL_REF}
PRIOR_TREE="26b35425cf22c51585f0449e1569716400f05898"
# Verified actual GitHub API list records from run52100149088. Pin exact
# producer job and upload bytes; never select latest artifact or test result.
PRIOR_PINS={
 "linux":{"jobId":161099105427,"artifactId":17972805481,"sha256":"5f4ba909246a5016228f1709475a6ae87268d5e2069914f487e914eef467471f","metadataSize":212510138},
 "windows":{"jobId":161099105479,"artifactId":17971993640,"sha256":"b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1","metadataSize":41310084},
 "macos":{"jobId":161099105469,"artifactId":17972436745,"sha256":"336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97","metadataSize":109381455},
}


def job_name(platform):
    return f"NON-ADMISSION signed package producer ({platform})"

def artifact_name(platform,ctx):
    return shared.artifact_name(PREFIX,ctx,platform)

def context(platform):
    require(platform in PLATFORMS and os.environ.get("RUNNER_OS")==PLATFORMS[platform],"wrong hosted platform")
    event=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    ctx=dispatch.exact_dispatch(event,os.environ)
    require(ctx["profile"]=="daily","only release capability pilot profile supported")
    tree=shared.command("git","rev-parse","HEAD^{tree}")
    require(shared.command("git","rev-parse","HEAD")==ctx["source"] and not shared.command("git","diff","--name-only","HEAD"),"wrong or modified test checkout")
    dispatch.validate_dispatch_run(json.loads(api.github_get(f"actions/runs/{ctx['run']}")),json.loads(api.github_get(f"git/commits/{ctx['source']}")),ctx,tree)
    return ctx,tree

def expected_names(platform):
    asset=signature.offline.SLOTS[platform][0]
    return {f"{v}/{n}" for v in VERSIONS for n in ("BUILD.json","fork-stable.json",asset,asset+".sig")}|METADATA

def safe_paths(platform):
    temp=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    source=Path(os.environ["GE_PACKAGED_DIR"])
    out=Path(os.environ["GE_E2E_OUTPUT_DIR"])
    require(source.parent.resolve()==temp and source.name=="ge-packaged-input" and not source.is_symlink() and not getattr(source,"is_junction",lambda:False)(),"unexpected package input path")
    require(out.parent.resolve()==temp and out.name==f"ge-packaged-{platform}-evidence" and not out.is_symlink() and not getattr(out,"is_junction",lambda:False)(),"unexpected package output path")
    return source,out

def rows(platform,root):
    files={}
    for n in expected_names(platform):
        p=root/n
        require(p.is_file() and not p.is_symlink() and p.resolve()==p.absolute(),"missing or linked input "+n)
        files[n]=shared.file_record(p)
    return files

def validate_proof(platform,proof,ctx,tree):
    require(proof["platform"]==platform and proof["layer"]=="packaged-updater-signature" and proof["outcome"]=="subchecks-passed" and proof["sourceSha"]==ctx["source"] and proof["sourceTree"]==tree and str(proof["githubRunId"])==str(ctx["run"]) and proof["githubRunAttempt"]==ctx["attempt"],"foreign or failed release signature proof")
    require(proof["sourceIdentity"]["productEquivalent"] is True and proof["platformsVerified"]==[platform],"wrong baseline or platform proof")
    require([r["version"] for r in proof["releases"]]==list(VERSIONS),"wrong signed release versions")
    for r in proof["releases"]:
        require(len(r["assets"])==1 and r["assets"][0]["platform"]==platform and r["assets"][0]["payloadSignatureVerified"] is True and r["assets"][0]["trustedCommentSignatureVerified"] is True,"missing actual updater signature verification")

def make_manifest(platform):
    ctx,tree=context(platform)
    root,out=safe_paths(platform)
    require(root.is_dir() and out.is_dir(),"package verification output missing")
    proof=json.loads((out/"updater-signature-verification.json").read_text(encoding="utf-8"))
    validate_proof(platform,proof,ctx,tree)
    job=api.exact_one(shared.job_list(ctx),job_name(platform),"exact package producer job")
    require(job["status"]=="in_progress" and job["run_id"]==ctx["run"] and job["run_attempt"]==ctx["attempt"],"not actual current producer")
    for n in METADATA:
        require(not (root/n).exists(),"producer output overwritten")
        (root/n).write_bytes((out/n).read_bytes())
    files=rows(platform,root)
    shared.jsonwrite(root/"transfer-manifest.json",{"schemaVersion":1,"scope":SCOPE,"platform":platform,"context":ctx,"tree":tree,"producerJobId":job["id"],"files":files})

def verify_manifest(files,platform,ctx,tree,job):
    require(set(files)==expected_names(platform)|{"transfer-manifest.json"},"unexpected producer file inventory")
    m=json.loads(files["transfer-manifest.json"])
    require(set(m)=={"schemaVersion","scope","platform","context","tree","producerJobId","files"} and m["schemaVersion"]==1 and m["scope"]==SCOPE,"wrong transfer schema")
    require(m["platform"]==platform and m["context"]==ctx and m["tree"]==tree and m["producerJobId"]==job["jobId"],"wrong source/run/attempt/producer platform")
    require(set(m["files"])==expected_names(platform),"wrong manifest membership")
    for n in expected_names(platform):
        require(m["files"][n]=={"sha256":shared.digest(files[n]),"size":len(files[n])} and len(files[n])>0,"package transfer bytes differ "+n)
    validate_proof(platform,json.loads(files["updater-signature-verification.json"]),ctx,tree)
    return m

def download(platform):
    ctx,tree=context(platform)
    root,out=safe_paths(platform)
    require(not root.exists() and out.is_dir() and not list(out.iterdir()),"consumer fixture must be fresh")
    job=api.validate_job(api.exact_one(shared.job_list(ctx),job_name(platform),"exact producer"),job_name(platform),ctx)
    artifacts=api.listed(api.github_get,f"actions/runs/{ctx['run']}/artifacts","artifacts")
    info,files=shared.fetch(artifact_name(platform,ctx),ctx,artifacts,limit=shared.MAX_BUILD,job=job)
    m=verify_manifest(files,platform,ctx,tree,job)
    root.mkdir()
    for n in expected_names(platform)-METADATA:
        p=root/n;p.parent.mkdir(exist_ok=True);p.write_bytes(files[n])
        require(shared.filehash(p)==m["files"][n]["sha256"],"staged payload differs")
    for n in ("download.json","source-identity.json"):(out/n).write_bytes(files[n])
    (out/"producer-signature-verification.json").write_bytes(files["updater-signature-verification.json"])
    (out/"transfer-manifest.json").write_bytes(files["transfer-manifest.json"])
    shared.jsonwrite(out/"producer-artifact-provenance.json",{"scope":SCOPE,"context":ctx,"tree":tree,"platform":platform,"producer":{**job,**info,"jobName":job["name"],"artifactName":info["name"]},"manifestSha256":shared.digest(files["transfer-manifest.json"])})
    # Verify pinned signatures independently in fresh consumer path BEFORE app
    # execution. The producer report remains separately retained and cannot
    # replace the actual second cryptographic check.
    target,result=signature.verify_existing(platform,os.environ)
    signature.write_proof(target,result)
    validate_proof(platform,result,ctx,tree)

def verify_prior_pin(platform,job,info):
    pins=PRIOR_PINS[platform]
    require(job["jobId"]==pins["jobId"] and job["name"]==job_name(platform) and job["conclusion"]=="success","wrong independently successful prior producer job")
    require(info=={"artifactId":pins["artifactId"],"name":artifact_name(platform,PRIOR_CONTEXT),"sha256":pins["sha256"],"metadataSize":pins["metadataSize"]},"wrong immutable prior artifact identity")


def verify_prior_manifest(files,platform,job,info,current_identity):
    verify_prior_pin(platform,job,info)
    m=verify_manifest(files,platform,PRIOR_CONTEXT,PRIOR_TREE,job)
    old_identity=json.loads(files["source-identity.json"])
    old_proof=json.loads(files["updater-signature-verification.json"])
    require(old_identity["sourceSha"]==PRIOR_CONTEXT["source"] and old_identity["sourceTree"]==PRIOR_TREE and old_identity["productEquivalent"] is True and old_proof["sourceIdentity"]==old_identity,"wrong prior source identity")
    require(current_identity["productEquivalent"] is True and current_identity["baselineSha"]==old_identity["baselineSha"] and current_identity["baselineTree"]==old_identity["baselineTree"],"current product baseline differs from immutable prior release")
    require(old_proof["releasePinsSha256"]==signature.offline.RELEASE_PINS_SHA256 and old_proof["publicKeyFileSha256"]==signature.PUBLIC_KEY_FILE_SHA256,"prior release pin or key differs")
    return m


def recovery_get(endpoint,opener=None,sleep=time.sleep,env=None):
    # Scoped read-only origin. This dedicated script only authenticates exact
    # old Mac producer or actual current job source, never a different asset.
    env=os.environ if env is None else env
    require(env.get("GITHUB_REF")==dispatch.REF and env.get("GE_MAC_MATRIX_SCENARIO") in ("core-git-local-sync","core-worktree-repo") and env.get("RUNNER_OS")=="macOS","wrong recovery metadata scope")
    current=env.get("GITHUB_RUN_ID","");head=env.get("GITHUB_SHA","")
    require(re.fullmatch(r"[1-9][0-9]*",current) is not None and re.fullmatch("[0-9a-f]{40}",head) is not None,"wrong current run/source")
    oldrun=PRIOR_CONTEXT["run"];oldhead=PRIOR_CONTEXT["source"];pin=PRIOR_PINS["macos"]
    allowed={f"actions/runs/{current}",f"git/commits/{head}",f"actions/runs/{oldrun}",f"git/commits/{oldhead}",f"actions/artifacts/{pin['artifactId']}",f"actions/artifacts/{pin['artifactId']}/zip"}
    allowed.update(f"actions/runs/{oldrun}/{suffix}?per_page=100&page={p}" for suffix in ("attempts/1/jobs","artifacts") for p in range(1,21))
    require(endpoint in allowed,"unexpected exact Mac recovery API endpoint")
    token=env.get("GH_TOKEN","");require(bool(token),"missing read-only GitHub API token")
    opener=opener or urllib.request.build_opener(shared.NoLogRedirect())
    for delay in (1,2,4,8,0):
        request=urllib.request.Request("https://api.github.com/repos/"+dispatch.REPO+"/"+endpoint,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
        try:
            response=opener.open(request,timeout=30)
        except urllib.error.HTTPError as error:
            if endpoint.endswith("/zip") and error.code==302:
                response=error
            else:
                code=error.code;error.close()
                print("Mac signed package recovery metadata GET HTTP "+str(code),flush=True)
                if delay and (code in {429,500,502,503,504} or (endpoint==f"actions/runs/{current}" and code==404)):
                    sleep(delay);continue
                raise ValueError("Mac signed package metadata GET HTTP "+str(code)) from None
        except (urllib.error.URLError,TimeoutError,OSError):
            raise ValueError("Mac signed package metadata GET transport failed") from None
        with response as r:
            if not endpoint.endswith("/zip"):
                require(r.code==200,"wrong GitHub metadata status")
                data=r.read(4*1024*1024+1);require(0<len(data)<=4*1024*1024,"wrong metadata size");return data
            require(r.code==302,"expected exact GitHub artifact signed redirect")
            location=r.headers.get("Location","");url=urllib.parse.urlsplit(location)
            require(url.scheme=="https" and url.hostname and not url.username and not url.password and not url.fragment and url.port in (None,443),"invalid signed archive redirect")
        # Fresh HTTPS request without token; never log signed URL or body.
        try:
            with opener.open(urllib.request.Request(location),timeout=30) as r:
                require(r.code==200,"wrong signed storage status")
                data=r.read(pin["metadataSize"]+1)
        except (urllib.error.URLError,TimeoutError,OSError):
            raise ValueError("Mac signed package archive download failed (sanitized)") from None
        require(len(data)==pin["metadataSize"] and shared.digest(data)==pin["sha256"],"exact prior Mac archive bytes differ")
        return data
    raise ValueError("bounded read-only metadata retry exhausted")

def download_prior(platform):
    require(platform=="macos" and os.environ.get("GITHUB_REF")==dispatch.REF,"exact Mac index recovery only")
    # The shared verifier still validates every immutable manifest/signature,
    # actual producer upload log and archive. Only its read-only GET transport changes.
    api.github_get=recovery_get
    # Explicit operator-selected route only, never fallback if same-run
    # producer is missing. The historical run failed some GUI cases; that is
    # irrelevant for immutable package bytes, but the three exact producers
    # must be independently successful. Never reuse historical Case results.
    ctx,tree=context(platform)
    require(ctx["run"]!=PRIOR_CONTEXT["run"],"prior reuse requires a distinct current test run")
    root,out=safe_paths(platform)
    require(not root.exists() and out.is_dir() and not list(out.iterdir()),"consumer fixture must be fresh")
    current_identity=json.loads(shared.command("node","scripts/e2e-source-identity.mjs"))
    require(current_identity["sourceSha"]==ctx["source"] and current_identity["sourceTree"]==tree and current_identity["productEquivalent"] is True,"current source is not the exact released product baseline")
    dispatch.validate_prior_dispatch_run(json.loads(api.github_get(f"actions/runs/{PRIOR_CONTEXT['run']}")),json.loads(api.github_get(f"git/commits/{PRIOR_CONTEXT['source']}")),PRIOR_CONTEXT,PRIOR_TREE)
    job=api.validate_job(api.exact_one(shared.job_list(PRIOR_CONTEXT,get=recovery_get),job_name(platform),"pinned prior producer"),job_name(platform),PRIOR_CONTEXT)
    artifacts=api.listed(api.github_get,f"actions/runs/{PRIOR_CONTEXT['run']}/artifacts","artifacts")
    name=artifact_name(platform,PRIOR_CONTEXT)
    listed=api.validate_artifact(api.exact_one(artifacts,name,"pinned prior package artifact"),name,PRIOR_CONTEXT)
    verify_prior_pin(platform,job,listed)
    # Existing shared fetch independently compares detail API, verifies actual
    # producer upload log ID/digest, and hashes exact raw ZIP before parsing.
    info,files=shared.fetch(name,PRIOR_CONTEXT,artifacts,limit=shared.MAX_BUILD,job=job)
    m=verify_prior_manifest(files,platform,job,info,current_identity)
    root.mkdir()
    for n in expected_names(platform)-METADATA:
        p=root/n;p.parent.mkdir(exist_ok=True);p.write_bytes(files[n])
        require(shared.filehash(p)==m["files"][n]["sha256"],"staged released payload differs")
    # Download report is neutral release-byte metadata, not a Case proof.
    # Keep prior source and signature artifacts intact in separately named
    # files. Current source identity is freshly measured, never rewritten.
    (out/"download.json").write_bytes(files["download.json"])
    shared.jsonwrite(out/"source-identity.json",current_identity)
    (out/"producer-source-identity.json").write_bytes(files["source-identity.json"])
    (out/"producer-signature-verification.json").write_bytes(files["updater-signature-verification.json"])
    (out/"transfer-manifest.json").write_bytes(files["transfer-manifest.json"])
    target,result=signature.verify_existing(platform,os.environ)
    signature.write_proof(target,result)
    validate_proof(platform,result,ctx,tree)
    shared.jsonwrite(out/"producer-artifact-provenance.json",{
        "scope":SCOPE,"reusePolicy":REUSE_POLICY,"context":ctx,"tree":tree,"platform":platform,
        "producerContext":PRIOR_CONTEXT,"producerTree":PRIOR_TREE,"producer":{**job,**info,"jobName":job["name"],"artifactName":info["name"]},
        "manifestSha256":shared.digest(files["transfer-manifest.json"]),
        "producerSourceIdentitySha256":shared.digest(files["source-identity.json"]),
        "producerSignatureProofSha256":shared.digest(files["updater-signature-verification.json"]),
        "consumerSignatureProofSha256":shared.filehash(out/"updater-signature-verification.json"),
        "caseResultsReused":False,"consumerSignatureReverified":True,
    })


if __name__=="__main__":
    op,platform=sys.argv[1:]
    if op=="manifest":make_manifest(platform)
    elif op=="download":download(platform)
    elif op=="download-prior":download_prior(platform)
    else:raise ValueError("unsupported operation")
