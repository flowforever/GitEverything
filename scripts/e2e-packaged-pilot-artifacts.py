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

if __name__=="__main__":
    op,platform=sys.argv[1:]
    if op=="manifest":make_manifest(platform)
    elif op=="download":download(platform)
    else:raise ValueError("unsupported operation")
