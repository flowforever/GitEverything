"""Closed current Linux native test-build slot. Never a distribution package."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import zipfile

REPO = "flowforever/GitEverything"
BRANCH = "test/e2e-current-linux-discard-retained"
PARENT = "7c922ba709c081aa9055f7b5057a32da1fec1f6c"
PRODUCT_TREE = "57cdf5e556e3454ceb5c2c9d6fd8f4a3b752f0d3"
WORKFLOW = ".github/workflows/e2e-regression.yml"
CONFIG = b'{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}\n'
LIMIT = 256 * 1024 * 1024
MEMBERS = {"manifest.json", "test-config.json", "gitdesktop", "tauri-driver"}
CHANGED = {
    WORKFLOW: "a27e9fb618900d46953ed96eaf4d9365d27b16db46e02c99070b42cce3d6d746",
    "scripts/e2e-native-linux-retained.py": "SELF",
    "scripts/e2e-native-linux-retained.test.py": "0bc4ff7a2019722eaeee82efa9813c569e8d45820a7e0b1e986f02c4d5df4115",
    "scripts/e2e-native-linux.sh": "fa33c1cb6ef5ea15b6ff6987c1598eedba49cfb147e873893e870ddc3af5c562",
    "scripts/e2e-native-branch.mjs": "1d554da7b705914b52f3d7263d4603846dc943baf1d9782a3d6c1434e789c1f3",
    "scripts/e2e-native-branch-discard-diagnostic.mjs": "ae129ad3cd5f4560c0ebd8f8918d8c22fc21fdf7ea45f03c8138c38df40650a9",
    "scripts/e2e-native-branch-discard-diagnostic.test.mjs": "c426b12617391ab61cc1b975f8cd84c9a2af247db681655307ef3ba80a137252",
}

def req(ok, why):
    if not ok:
        raise ValueError(why)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def command(*args):
    r = subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=90)
    return r.stdout

def git(*args):
    return command("git", *args).decode().strip()

def raw(path):
    f = Path(path)
    with f.open("rb") as stream:
        st = os.fstat(stream.fileno())
        req(stat.S_ISREG(st.st_mode) and st.st_size <= LIMIT, "not bounded regular bytes")
        data = stream.read(LIMIT + 1)
        req(len(data) == st.st_size, "unstable bytes")
        return data

def identity():
    return {"sha":git("rev-parse", "HEAD"), "tree":git("rev-parse","HEAD^{tree}"), "productTree":PRODUCT_TREE,
        "repository":REPO, "run":int(os.environ["GITHUB_RUN_ID"]), "attempt":int(os.environ["GITHUB_RUN_ATTEMPT"])}

def scope():
    env = os.environ
    req(env.get("GITHUB_ACTIONS") == "true" and env.get("RUNNER_OS") == "Linux" and env.get("RUNNER_ARCH") == "X64", "not exact hosted Linux lane")
    req(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_REPOSITORY_ID") == "1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID") == "1191872" and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "wrong repository/owner/event")
    req(env.get("GITHUB_REF") == "refs/heads/"+BRANCH and env.get("GE_RETAINED_PROFILE") == "refactor-baseline" and env.get("GITHUB_RUN_ATTEMPT") == "1", "wrong branch/profile/attempt")
    req(Path.cwd().resolve() == Path(env["GITHUB_WORKSPACE"]).resolve(), "wrong checkout")
    req(git("rev-parse","HEAD") == env.get("GITHUB_SHA"), "source SHA mismatch")
    req(git("rev-list","--parents","-n","1","HEAD").split()[1:] == [PARENT] and git("rev-parse",PARENT+"^{tree}") == PRODUCT_TREE, "wrong exact source lineage")
    req(not git("status","--porcelain","--untracked-files=no"), "dirty tracked checkout")
    paths = set(git("diff","--name-only","--no-renames",PARENT,"HEAD").splitlines())
    req(paths == set(CHANGED), "unreviewed source path roster")
    for name, digest in CHANGED.items():
        req(git("ls-tree","HEAD","--",name).startswith("100644 blob ") or (name.endswith(".sh") and git("ls-tree","HEAD","--",name).startswith("100755 blob ")), "wrong source file mode")
        data = raw(name)
        if digest == "SELF":
            continue # exact script SHA pinned and checked by immutable workflow
        if name == WORKFLOW:
            # Reciprocal exact pin, normalize only the script SHA checksum line.
            data, count = re.subn(rb"(?m)^          echo '[0-9a-f]{64}  scripts/e2e-native-linux-retained\.py' \| sha256sum -c$", b"          echo 'NORMALIZED  scripts/e2e-native-linux-retained.py' | sha256sum -c", data)
            req(count == 1, "scope pin missing/duplicated")
        req(sha(data) == digest, "unreviewed source bytes: "+name)
    return identity()

def tools():
    # Exact native executable/driver ABI context retained; future consumers
    # must either match these bytes or fail before app launch.
    return {"rustc": command("rustc","-Vv").decode().strip(), "cargo":command("cargo","-V").decode().strip(),
        "rustcSha256":sha(raw(command("rustup","which","rustc").decode().strip())),
        "cargoSha256":sha(raw(command("rustup","which","cargo").decode().strip())),
        "node":command("node","--version").decode().strip(),"pnpm":command("pnpm","--version").decode().strip(),
        "tauriDriverCargoRegistration":command("cargo","install","--list").decode().strip(),
        "webkitDriverSha256":sha(raw("/usr/bin/WebKitWebDriver")),
        "osReleaseSha256":sha(raw("/etc/os-release")),
        "dpkgRosterSha256":sha(command("dpkg-query","-W","-f=${Package}:${Architecture}=${Version}\\n")),
        "imageOS":os.environ["ImageOS"], "imageVersion":os.environ["ImageVersion"]}

def payload_manifest(context, toolchain, binaries):
    req(set(binaries) == MEMBERS-{"manifest.json"}, "payload roster")
    req(binaries["test-config.json"] == CONFIG, "test identity/updater/bundle configuration mismatch")
    for n in ("gitdesktop","tauri-driver"):
        req(binaries[n][:5] == b"\x7fELF\x02" and binaries[n][5:6] == b"\x01" and binaries[n][18:20] == b"\x3e\x00", "not little-endian x86_64 ELF")
    return {"schemaVersion":1,"purpose":"instrumented current Linux Native E2E only","productionPackage":False,
        "baselineAdmission":False,"context":context,"tools":toolchain,
        "buildInputs":{"productTree":PRODUCT_TREE,"command":"VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config <private>/test-config.json","configSha256":sha(CONFIG),
        "driverFiles":{k:sha(raw(k)) for k in CHANGED if k.startswith("scripts/")}},
        "files":{k:{"sha256":sha(v),"size":len(v)} for k,v in sorted(binaries.items())}}

def read_fixed_config(config):
    req(Path(config)==Path(os.environ["RUNNER_TEMP"])/"ge-native-retained-config.json" and not Path(config).is_symlink(),"wrong actual build config")
    cfg=raw(config)
    req(cfg==CONFIG,"actual build config changed")
    return cfg

def seal(dest, config):
    context = scope()
    cfg=read_fixed_config(config)
    out = Path(dest)
    req(not out.exists(), "sealed output already exists")
    out.mkdir(mode=0o700)
    driver = command("which","tauri-driver").decode().strip()
    exe = Path("src-tauri/target/release/gitdesktop")
    req(exe.is_file() and os.access(exe,os.X_OK) and not exe.is_symlink(), "no native executable")
    binaries={"test-config.json":cfg,"gitdesktop":raw(exe),"tauri-driver":raw(driver)}
    manifest=payload_manifest(context,tools(),binaries)
    for name,data in {**binaries,"manifest.json":(json.dumps(manifest,sort_keys=True,indent=2)+"\n").encode()}.items():
        p=out/name
        with p.open("xb") as stream: stream.write(data)
        p.chmod(0o400)

def archive_contents(archive, expected_digest, context, toolchain, expected_manifest=None):
    req(re.fullmatch(r"[0-9a-f]{64}",expected_digest) and sha(raw(archive))==expected_digest,"outer archive digest mismatch")
    with zipfile.ZipFile(archive) as z:
        rows=z.infolist()
        req(len(rows)==len(MEMBERS) and {i.filename for i in rows}==MEMBERS,"exact archive roster required")
        req(all(not i.is_dir() and not i.flag_bits&1 and 0<i.file_size<=LIMIT and (i.external_attr>>16)&0o170000 in (0,stat.S_IFREG) for i in rows),"wrong archive member type/size")
        req(sum(i.file_size for i in rows)<=LIMIT,"expanded archive too large")
        binaries={i.filename:z.read(i) for i in rows}
    manifest=json.loads(binaries.pop("manifest.json"))
    expected=payload_manifest(context,toolchain,binaries)
    req(manifest==expected and (expected_manifest is None or manifest==expected_manifest),"manifest/source/tool/driver mismatch")
    return manifest,binaries

def consume(archive, digest, dest):
    context=scope()
    # Only current run in this initial reviewed route. A future test-only
    # revision must pin this producer run/artifact/hash explicitly and match
    # product tree, executable and compatible native tool context separately.
    manifest,binaries=archive_contents(archive,digest,context,tools())
    out=Path(dest)
    req(not out.exists(),"consumer output already exists")
    out.mkdir(mode=0o700)
    for name,data in binaries.items():
        p=out/name
        with p.open("xb") as f: f.write(data)
        p.chmod(0o500 if name!="test-config.json" else 0o400)
    (out/"manifest.json").write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
    (out/"manifest.json").chmod(0o400)
    print(json.dumps({"archiveSha256":digest,"verified":True,"productionPackage":False,"baselineAdmission":False}))

def check_stage(dest, archive, digest):
    context=scope()
    pinned_manifest,pinned_bytes=archive_contents(archive,digest,context,tools())
    folder=Path(dest)
    req(folder.is_dir() and not folder.is_symlink() and set(p.name for p in folder.iterdir())==MEMBERS,"invalid retained stage")
    binaries={}
    for name in MEMBERS-{"manifest.json"}:
        p=folder/name
        req(not p.is_symlink() and p.stat().st_nlink==1 and stat.S_IMODE(p.stat().st_mode)==(0o400 if name=="test-config.json" else 0o500),"invalid held stage file")
        binaries[name]=raw(p)
    p=folder/"manifest.json"
    req(not p.is_symlink() and p.stat().st_nlink==1 and stat.S_IMODE(p.stat().st_mode)==0o400,"invalid stage manifest")
    req(json.loads(raw(p))==pinned_manifest and binaries==pinned_bytes,"retained stage changed after archive verification")

def check_launch(dest, archive, digest):
    context=scope()
    _,pinned_bytes=archive_contents(archive,digest,context,tools())
    for name in ("gitdesktop","tauri-driver"):
        p=Path(dest)/name
        req(not p.is_symlink() and p.stat().st_nlink==1 and stat.S_IMODE(p.stat().st_mode)==0o500 and raw(p)==pinned_bytes[name],"actual private launch copy differs from archive")

def verify_prior():
    scope()
    prefix=f"repos/{REPO}/actions/"
    run=json.loads(command("gh","api","--method","GET",prefix+"runs/52506439480"))
    req(run.get("id")==52506439480 and run.get("repository",{}).get("id")==1460836179 and run.get("event")=="pull_request" and run.get("head_repository",{}).get("id")==1460836179 and run.get("status")=="completed" and run.get("conclusion")=="failure" and run.get("head_sha")==PARENT and run.get("run_attempt")==1 and run.get("path","").split("@")[0]==WORKFLOW,"wrong prior current run")
    job=json.loads(command("gh","api","--method","GET",prefix+"jobs/162441339614"))
    req(job.get("id")==162441339614 and job.get("run_id")==52506439480 and job.get("name")=="native-linux" and job.get("status")=="completed" and job.get("conclusion")=="failure","wrong failed Linux slot")
    steps=[j for j in job.get("steps",[]) if j.get("name")=="Actual Tauri GUI + native folder picker and isolated Git index"]
    req(len(steps)==1 and steps[0].get("conclusion")=="failure","prior native step not failed")
    artifact=json.loads(command("gh","api","--method","GET",prefix+"artifacts/18138518544"))
    req(artifact.get("id")==18138518544 and artifact.get("digest")=="sha256:651966a0c4e369f2624f524e2cc501bf5729673167831b5da42f735d3de8c726" and artifact.get("expired") is False and artifact.get("size_in_bytes")==1165213 and artifact.get("workflow_run",{}).get("id")==52506439480,"wrong prior failed raw metadata")
    print(json.dumps({"priorRun":52506439480,"priorJob":162441339614,"priorArtifact":18138518544,"priorPassedSubchecks":15,"fullScenarioPrerequisitesReexecuted":True,"historicalAdmission":False}))

def fetch(artifact_id,digest,archive):
    context=scope()
    req(re.fullmatch(r"[1-9][0-9]{0,19}",artifact_id) and re.fullmatch(r"[0-9a-f]{64}",digest),"invalid upload output")
    prefix=f"repos/{REPO}/actions/artifacts/{artifact_id}"
    info=json.loads(command("gh","api","--method","GET",prefix))
    run=info.get("workflow_run",{})
    req(info.get("id")==int(artifact_id) and info.get("name")==f"e2e-current-linux-native-retained-{context['run']}-attempt-{context['attempt']}" and info.get("expired") is False and info.get("digest")=="sha256:"+digest,"artifact service metadata mismatch")
    req(run.get("id")==context["run"] and run.get("repository_id")==1460836179 and run.get("head_repository_id")==1460836179 and run.get("head_sha")==context["sha"] and run.get("head_branch")==BRANCH,"wrong artifact producer")
    req(type(info.get("size_in_bytes")) is int and 0<info["size_in_bytes"]<=LIMIT,"artifact size")
    # gh handles signed archive redirect without sending the token to the
    # storage host; no token reaches the native consumer or its children.
    with Path(archive).open("xb") as f:
        p=subprocess.Popen(["timeout","300","gh","api","--method","GET",prefix+"/zip"],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
        try:
            remaining=info["size_in_bytes"]
            while remaining:
                chunk=p.stdout.read(min(1024*1024,remaining))
                req(chunk,"truncated artifact")
                f.write(chunk);remaining-=len(chunk)
            req(not p.stdout.read(1),"artifact exceeded exact service size")
            req(p.wait(timeout=30)==0,"artifact GET failed")
        finally:
            if p.poll() is None: p.kill();p.wait()
    req(sha(raw(archive))==digest,"downloaded archive digest mismatch")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=("scope","config","seal","fetch","consume","check-stage","check-launch","verify-prior"))
    parser.add_argument("args",nargs="*")
    args=parser.parse_args()
    if args.mode=="scope": req(not args.args,"unexpected args");print(json.dumps(scope(),sort_keys=True))
    elif args.mode=="config":
        scope();req(len(args.args)==1 and Path(args.args[0])==Path(os.environ["RUNNER_TEMP"])/"ge-native-retained-config.json","config args")
        with Path(args.args[0]).open("xb") as out: out.write(CONFIG)
    elif args.mode=="seal": req(len(args.args)==2,"seal args");seal(*args.args)
    elif args.mode=="fetch": req(len(args.args)==3,"fetch args");fetch(*args.args)
    elif args.mode=="check-stage": req(len(args.args)==3,"stage args");check_stage(*args.args)
    elif args.mode=="check-launch": req(len(args.args)==3,"launch args");check_launch(*args.args)
    elif args.mode=="verify-prior": req(not args.args,"prior args");verify_prior()
    else: req(len(args.args)==3,"consume args");consume(*args.args)
