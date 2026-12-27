"""Last read-only exact published package/runtime input guard before launch.
Existing consumer independently verified payload signatures. Re-read the exact
release pin bytes and transferred asset immediately before external UI launch.
No network, installer execution, or admission in this helper.
"""
import importlib.util
import json
import os
from pathlib import Path
import sys

spec=importlib.util.spec_from_file_location("pkg",Path(__file__).with_name("e2e-packaged-pilot-artifacts.py"))
pkg=importlib.util.module_from_spec(spec);spec.loader.exec_module(pkg)

def validate_records(platform,ctx,tree,proof,provenance,manifest,manifest_digest,proof_digest=None):
    pkg.validate_proof(platform,proof,ctx,tree)
    pkg.require(provenance["scope"]==pkg.SCOPE and provenance["platform"]==platform and provenance["context"]==ctx and provenance["tree"]==tree,"wrong exact authenticated producer transfer")
    job=provenance["producer"]
    producer_ctx,producer_tree=ctx,tree
    if "reusePolicy" in provenance:
        pkg.require(provenance["reusePolicy"]==pkg.REUSE_POLICY and provenance["producerContext"]==pkg.PRIOR_CONTEXT and provenance["producerTree"]==pkg.PRIOR_TREE and provenance["caseResultsReused"] is False and provenance["consumerSignatureReverified"] is True and proof_digest is not None and provenance["consumerSignatureProofSha256"]==proof_digest,"wrong prior producer reuse or missing new signature proof")
        pkg.require(ctx["run"]!=pkg.PRIOR_CONTEXT["run"],"historical proof cannot be current UI proof")
        pkg.require(provenance["producerSourceIdentitySha256"]==manifest["files"]["source-identity.json"]["sha256"] and provenance["producerSignatureProofSha256"]==manifest["files"]["updater-signature-verification.json"]["sha256"],"historical source/signature proofs were changed")
        producer_ctx,producer_tree=pkg.PRIOR_CONTEXT,pkg.PRIOR_TREE
    # Preserve distinct identities: the actual API artifact record's name
    # overwrote the merged job dict's name in schema1. New evidence explicitly
    # records both names, never infers one from the other.
    pkg.require(job["jobName"]==pkg.job_name(platform) and job["artifactName"]==pkg.artifact_name(platform,producer_ctx) and job["name"]==job["artifactName"] and job["conclusion"]=="success" and type(job["jobId"]) is int and job["jobId"]>0 and type(job["artifactId"]) is int and job["artifactId"]>0,"missing exact successful producer job or artifact identity")
    if "reusePolicy" in provenance:
        pkg.verify_prior_pin(platform,{"jobId":job["jobId"],"name":job["jobName"],"conclusion":job["conclusion"]},{"artifactId":job["artifactId"],"name":job["artifactName"],"sha256":job["sha256"],"metadataSize":job["metadataSize"]})
    pkg.require(provenance["manifestSha256"]==manifest_digest and manifest["context"]==producer_ctx and manifest["tree"]==producer_tree and manifest["platform"]==platform and manifest["producerJobId"]==job["jobId"],"producer manifest differs")

def verify(platform,env):
    pkg.require(platform in ("windows","macos") and env.get("RUNNER_OS")==pkg.PLATFORMS[platform],"wrong signed native OS")
    ctx=pkg.dispatch.exact_dispatch(json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8")),env)
    tree=pkg.shared.command("git","rev-parse","HEAD^{tree}")
    pkg.require(pkg.shared.command("git","rev-parse","HEAD")==ctx["source"] and not pkg.shared.command("git","diff","--name-only","HEAD"),"wrong exact tested checkout")
    root,out=pkg.safe_paths(platform)
    def read(name):return json.loads((out/name).read_bytes())
    proof=read("updater-signature-verification.json")
    manifest_path=out/"transfer-manifest.json"
    manifest=read("transfer-manifest.json")
    provenance=read("producer-artifact-provenance.json")
    validate_records(platform,ctx,tree,proof,provenance,manifest,pkg.shared.filehash(manifest_path),pkg.shared.filehash(out/"updater-signature-verification.json"))
    if "reusePolicy" in provenance:
        pkg.require(pkg.shared.filehash(out/"producer-source-identity.json")==provenance["producerSourceIdentitySha256"] and pkg.shared.filehash(out/"producer-signature-verification.json")==provenance["producerSignatureProofSha256"],"staged historical proof files differ")
    raw,_=pkg.signature.canonical_checkout_pin(pkg.signature.ROOT,"test/e2e/packaged/releases.json",pkg.signature.offline.RELEASE_PINS_SHA256,platform,1024*1024)
    pins=json.loads(raw)
    release=pins["baseline"]; pkg.require(release["version"]=="0.15.111","wrong released baseline")
    artifact=pkg.signature.offline.SLOTS[platform][0]
    asset=next(a for a in release["assets"] if a["name"]==artifact)
    payload=root/"0.15.111"/artifact
    pkg.require(payload.is_file() and not payload.is_symlink() and payload.resolve()==payload.absolute(),"package input aliased or missing")
    record=pkg.shared.file_record(payload)
    pkg.require(record==manifest["files"]["0.15.111/"+artifact] and record["sha256"]==asset["digest"][7:] and record["size"]==asset["bytes"],"released payload changed after consumer signature verification")
    result={"scope":"actual published 0.15.111 package input; no UI evidence yet","platform":platform,"context":ctx,"sourceTree":tree,"version":release["version"],"releaseCommit":release["commit"],"asset":asset,"assetPath":str(payload),"signatureProofSha256":pkg.shared.filehash(out/"updater-signature-verification.json"),"producer":read("producer-artifact-provenance.json")["producer"]}
    with (out/"native-ui-package-proof.json").open("x",encoding="utf-8") as f:json.dump(result,f,indent=2)

if __name__=="__main__":verify(sys.argv[1],os.environ)
