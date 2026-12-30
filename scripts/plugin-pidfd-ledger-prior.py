"""Authenticate the exact historical #235 official Pi archive. No Pi launch.
The only network operations are fixed read-only GitHub artifact/run metadata
and a token-free signed archive GET through the existing reviewed transport.
"""
import copy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import zipfile

SPEC = importlib.util.spec_from_file_location("consumer", Path(__file__).with_name("plugin-worktree-reference-consumer.py"))
consumer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(consumer)
PIN = {
    "artifactId": 18053232717, "artifactName": "plugin-pi-lifecycle-52304280396-attempt-1",
    "archiveBytes": 18491, "archiveSha256": "0460692906dad84f56a3253dc07e323699f58d93521e0336ab3bb82fb35a5b76",
    "runId": 52304280396, "runAttempt": 1, "jobId": 161758814976,
    "jobName": "plugin-platform-forward-pi-lifecycle", "runConclusion": "success",
    "sourceSha": "acf09d68ab5bf6a18d0f9a520816b15288d5c25f",
    "sourceTree": "50f7f4c21f3cfafb97bc460e155d22208e859f4c",
    "requiredStep": "Actual official Pi isolated session switch, resume and nonempty queue only",
}
MEMBERS = frozenset(("SHA256SUMS", "lifecycle-replayed.json", "host-os.log", "namespace-preflight.log", "queue.json", "queue.log", "raw-negatives.log", "receipt.json", "scope-guards.log", "session.json", "session.log", "source-scope-after.json", "source-scope.json", "source.txt"))
def need(condition, message):
    if not condition:
        raise ValueError(message)
def digest(raw):
    return hashlib.sha256(raw).hexdigest()
def verify_archive(path):
    need(path.is_file() and not path.is_symlink() and path.stat().st_size == PIN["archiveBytes"], "wrong prior archive size")
    raw = path.read_bytes()
    need(digest(raw) == PIN["archiveSha256"], "wrong prior archive digest")
    with zipfile.ZipFile(path) as z:
        info = z.infolist()
        need(len(info) == len(MEMBERS) and {x.filename for x in info} == MEMBERS, "wrong member roster")
        need(all(not x.is_dir() and x.file_size < 1048576 and not x.flag_bits & 1 for x in info), "wrong member type/size")
        need(z.testzip() is None, "prior archive CRC failed")
        files = {name: z.read(name) for name in MEMBERS}
    sums = [row.split("  ") for row in files["SHA256SUMS"].decode("ascii").splitlines()]
    need(len(sums) == len(MEMBERS)-1 and all(len(x) == 2 for x in sums), "wrong hash roster")
    need({name for _, name in sums} == MEMBERS-{"SHA256SUMS"}, "wrong hash member roster")
    need(all(digest(files[name]) == sha for sha, name in sums), "wrong member digest")
    need(files["source.txt"] == (PIN["sourceSha"]+"\n"+PIN["sourceTree"]+"\n").encode(), "wrong prior source")
    need(files["source-scope.json"] == files["source-scope-after.json"], "prior source changed")
    scope = consumer.strict(files["source-scope.json"])
    need(scope["sourceSha"] == PIN["sourceSha"] and scope["sourceTree"] == PIN["sourceTree"] and scope["scope"] == "sealed-image-pi-lifecycle" and scope["expectedPiLifecycleCases"] == 2 and scope["productionAuthority"] is False, "wrong prior scope")
    q = consumer.strict(files["queue.json"])
    need(q["rawStdoutSha256"] == "c3efa13890142de5d599b4a3cc4f0d153bbdc51a11a1c29c5c5db297e61367b1", "wrong actual wire digest")
    return files
def verify_metadata(artifact, run, jobs):
    identity = consumer.verify_metadata(PIN, artifact, run, jobs)
    need(jobs["total_count"] == len(jobs["jobs"]) == 50, "wrong prior job roster")
    expected = {161758597439,161758814965,161758814976,161766561204}
    need({j["id"] for j in jobs["jobs"] if j["conclusion"] == "success"} == expected, "wrong prior success roster")
    need(all(j["status"] == "completed" and j["conclusion"] == ("success" if j["id"] in expected else "skipped") for j in jobs["jobs"]), "wrong prior completion")
    return identity
def main():
    need(len(sys.argv) in (2,4), "expected proof directory or --local archive directory")
    local = len(sys.argv) == 4
    need(not local or sys.argv[1] == "--local", "wrong local mode")
    out = Path(sys.argv[-1]).resolve()
    need(out.is_dir() and not any(out.iterdir()), "empty dedicated proof directory required")
    if local:
        path = Path(sys.argv[2]).resolve()
        files = verify_archive(path)
    else:
        need(os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("GITHUB_REPOSITORY") == consumer.REPO and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch" and os.environ.get("GITHUB_REF") == "refs/heads/test/plugin-platform-v1.1-compile", "wrong hosted authority")
        token = os.environ["GH_TOKEN"]
        with tempfile.TemporaryDirectory(prefix="prior-pi-",dir=out) as td:
            p=Path(td)
            root="/repos/"+consumer.REPO+"/actions/"
            consumer.request(root+"artifacts/18053232717", p/"artifact.json", token, 131072)
            consumer.request(root+"runs/52304280396", p/"run.json", token, 262144)
            consumer.request(root+"runs/52304280396/jobs?per_page=100", p/"jobs.json", token, 4194304)
            metadata=[consumer.strict((p/name).read_bytes()) for name in ("artifact.json","run.json","jobs.json")]
            identity=verify_metadata(*metadata)
            for mutate in (
                lambda x:x[0].update(digest="sha256:"+"0"*64),
                lambda x:x[1].update(run_attempt=2),
                lambda x:x[2]["jobs"].pop(),
                lambda x:x[2]["jobs"][0].update(conclusion="failure"),
            ):
                altered=copy.deepcopy(metadata)
                mutate(altered)
                try:
                    verify_metadata(*altered)
                except (ValueError, AssertionError):
                    pass
                else:
                    raise ValueError("altered prior metadata accepted")
            (out/"prior-metadata-negatives.log").write_text("Four actual metadata tamper negatives: PASS\n")
            consumer.request(root+"artifacts/18053232717/zip", p/"prior.zip", token, 1048576, redirect=True)
            files=verify_archive(p/"prior.zip")
            (out/"prior.zip").write_bytes((p/"prior.zip").read_bytes())
            (out/"prior-identity.json").write_text(json.dumps(identity,sort_keys=True)+"\n")
    for name in MEMBERS:
        (out/name).write_bytes(files[name])
if __name__ == "__main__":
    main()
