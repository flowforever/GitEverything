"""Same-run native Linux build-once shadow only. No baseline admission."""
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import platform
import re
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("renderer_shadow_api",HERE/"e2e-renderer-shadow-artifacts.py")
api=importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)
require=api.require
SCENARIOS=("preferences","profile-restart","clone","diff","agent","diagnostics","global-worktrees","stash-refusal","cross-repo-create","sync-failure")
BUILD_JOB="Native Linux shadow build (not baseline admission)"
BUILD_PREFIX="e2e-native-linux-build-shadow"
SCENARIO_PREFIX="e2e-native-linux-scenario-shadow"
CONFIG=b'{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}\n'
LOCK_PATHS=("pnpm-lock.yaml","src-tauri/Cargo.lock",".node-version","package.json","src-tauri/Cargo.toml","src-tauri/tauri.conf.json","vite.config.ts")
PACKAGES=("libwebkit2gtk-4.1-0","libgtk-3-0t64","libayatana-appindicator3-1","libjavascriptcoregtk-4.1-0","libssl3t64","libglib2.0-0t64","libc6","libstdc++6","libgcc-s1","webkit2gtk-driver")
BUILD_FILES={"manifest.json","test-config.json","gitdesktop","tauri-driver","build.log"}
MAX_BUILD=512*1024*1024
MAX_REPORT=64*1024*1024
HEX64=re.compile(r"[0-9a-f]{64}\Z")
HEX40=re.compile(r"[0-9a-f]{40}\Z")

LOG_LIMIT=32*1024*1024
LOG_RETRY_DELAYS=(2,4,8,16,32,64)
LOG_TRANSIENT_HTTP={404,409,425,429,500,502,503,504}

class NoLogRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        # In particular do not forward the GitHub bearer token to the signed
        # log storage host. The 302 is inspected manually before a fresh GET.
        return None

class RetryLogRead(Exception):
    pass

def _log_http(opener,request,stage):
    try:
        return opener.open(request,timeout=30)
    except urllib.error.HTTPError as error:
        if stage=="GitHub API" and error.code==302:
            return error
        code=error.code
        error.close()
        message=f"{stage} HTTP {code}"
        if code in LOG_TRANSIENT_HTTP or (stage=="signed log download" and code==403):
            raise RetryLogRead(message) from None
        raise ValueError("cannot independently read artifact upload job log: "+message) from None
    except (urllib.error.URLError,TimeoutError,OSError):
        # Neither error text nor Location is emitted: signed URLs may carry
        # credentials. The stage and retryability are sufficient diagnostics.
        raise RetryLogRead(stage+" transport failure") from None

def read_upload_job_log(endpoint,opener=None,sleep=time.sleep,token=None):
    require(re.fullmatch(r"actions/jobs/[1-9][0-9]*/logs",endpoint) is not None,"unexpected job log endpoint")
    token=os.environ.get("GH_TOKEN") if token is None else token
    require(isinstance(token,str) and bool(token),"missing read-only GitHub log API token")
    opener=opener or urllib.request.build_opener(NoLogRedirect())
    reason=""
    for attempt in range(len(LOG_RETRY_DELAYS)+1):
        try:
            url=f"https://api.github.com/repos/{api.REPO}/{endpoint}"
            auth=urllib.request.Request(url,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
            with _log_http(opener,auth,"GitHub API") as response:
                require(response.code==302,"unexpected GitHub job log response")
                location=response.headers.get("Location")
                parsed=urllib.parse.urlsplit(location or "")
                require(parsed.scheme=="https" and parsed.hostname and not parsed.username and not parsed.password and not parsed.fragment,"invalid signed job log redirect")
            # Fresh request; no API Authorization, no implicit redirects. The
            # originating authenticated API alone supplies this ephemeral URL.
            with _log_http(opener,urllib.request.Request(location),"signed log download") as response:
                require(response.code==200,"unexpected signed job log response")
                try:
                    data=response.read(LOG_LIMIT+1)
                except (TimeoutError,OSError):
                    raise RetryLogRead("signed log read interrupted") from None
            require(len(data)<=LOG_LIMIT,"job log exceeds size limit")
            if not data:
                raise RetryLogRead("signed job log not available")
            return data
        except RetryLogRead as error:
            reason=str(error)
            if attempt<len(LOG_RETRY_DELAYS):
                sleep(LOG_RETRY_DELAYS[attempt])
    raise ValueError("cannot independently read artifact upload job log after bounded retries: "+reason)

def github_get(endpoint):
    # Job log provenance binds a raw artifact ID and SHA to the exact job,
    # not merely another successful upload with the same run-level name.
    if re.fullmatch(r"actions/jobs/[1-9][0-9]*/logs",endpoint):
        return read_upload_job_log(endpoint)
    return api.github_get(endpoint)

def verify_upload_job(log,name,info):
    text=log.decode("utf-8")
    # Exact action finalization and digest in the real job log. Reject
    # duplicate or conflicting IDs/digests, not just a substring hit.
    ids=re.findall(r"Artifact "+re.escape(name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",text)
    hashes=re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",text)
    require(ids==[str(info["artifactId"])] and hashes==[info["sha256"]],"actual job upload artifact ID/digest differs")

def filehash(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def digest(b):return hashlib.sha256(b).hexdigest()
def command(*args):return subprocess.check_output(args,text=True,timeout=30).strip()
def jsonwrite(p,data):
    with p.open("x",encoding="utf-8") as f:json.dump(data,f,indent=2,sort_keys=True);f.write("\n")
def artifact_name(prefix,ctx,scenario=None):
    return f"{prefix}-{ctx['run']}-attempt-{ctx['attempt']}"+(f"-{scenario}" if scenario else "")
def shadow_job(s):return f"Native Linux shadow scenario ({s})"
def serial_job(s):return f"native-linux-expanded ({s})"

def context():
    require(os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted","not hosted Linux")
    ctx=api.exact_scope(json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_text()),os.environ)
    tree=command("git","rev-parse","HEAD^{tree}")
    require(command("git","rev-parse","HEAD")==ctx["source"],"wrong checked out source")
    require(command("git","diff","--name-only","HEAD")=="","tracked source changed")
    api.validate_run(json.loads(api.github_get(f"actions/runs/{ctx['run']}")),json.loads(api.github_get(f"git/commits/{ctx['source']}")),ctx,tree)
    return ctx,tree
def local_identity():
    ident=json.loads(command("node","scripts/e2e-source-identity.mjs"))
    require(ident["sourceSha"]==command("git","rev-parse","HEAD") and ident["sourceTree"]==command("git","rev-parse","HEAD^{tree}"),"source identity mismatch")
    return ident
def lock_hashes():
    return {name:filehash(pathlib.Path(name)) for name in LOCK_PATHS}
def runtime_abi():
    require(platform.machine()=="x86_64","wrong native architecture")
    image={k:os.environ.get(k) for k in ("ImageOS","ImageVersion")}
    require(all(isinstance(v,str) and v for v in image.values()),"missing runner image identity")
    rows={p:command("dpkg-query","-W","-f=${Version}",p) for p in PACKAGES}
    require(all(rows.values()),"missing ABI packages")
    return {"image":image,"arch":platform.machine(),"packages":rows,"node":command("node","--version"),"pnpm":command("pnpm","--version")}
def elf_x64(data):
    require(len(data)>=64 and data[:6]==b"\x7fELF\x02\x01" and data[18:20]==b"\x3e\x00","expected regular x86-64 ELF")
def file_record(p):
    require(p.is_file() and not p.is_symlink(),"nonregular build input")
    return {"sha256":filehash(p),"size":p.stat().st_size}
def job_list(ctx,get=api.github_get):
    return api.listed(get,f"actions/runs/{ctx['run']}/attempts/{ctx['attempt']}/jobs","jobs")
def manifest(root,ctx,tree,job,ident,locks,abi,toolchain):
    require(job["name"]==BUILD_JOB and job["run_id"]==ctx["run"] and job["run_attempt"]==ctx["attempt"],"wrong builder job")
    require(job["status"]=="in_progress","builder not current running job")
    require(set(p.name for p in root.iterdir())==BUILD_FILES-{"manifest.json"},"unexpected build output file")
    require((root/"test-config.json").read_bytes()==CONFIG,"wrong isolated build configuration")
    for n in ("gitdesktop","tauri-driver"):
        elf_x64((root/n).read_bytes()[:64])
        require((root/n).stat().st_mode&stat.S_IXUSR,"expected built executable")
    require((root/"build.log").stat().st_size>0,"empty build log")
    return {"schemaVersion":1,"scope":"native Linux shadow only; not baseline admission","context":ctx,"tree":tree,"builderJobId":job["id"],"sourceIdentity":ident,"locks":locks,"abi":abi,"toolchain":toolchain,"configSha256":digest(CONFIG),"files":{n:file_record(root/n) for n in sorted(BUILD_FILES-{"manifest.json"})}}
def create_manifest(root):
    ctx,tree=context()
    job=api.exact_one(job_list(ctx),BUILD_JOB,"builder job")
    require("tauri-driver v2.1.0:" in command("cargo","install","--list").splitlines(),"wrong locked driver")
    toolchain={"rustc":command("rustc","-Vv"),"cargo":command("cargo","--version"),"driver":"tauri-driver 2.1.0","forkStable":"1","analyticsDisabled":True}
    require(os.environ.get("VITE_POSTHOG_KEY")=="" and os.environ.get("VITE_POSTHOG_HOST")=="","analytics env not scrubbed")
    jsonwrite(root/"manifest.json",manifest(root,ctx,tree,job,local_identity(),lock_hashes(),runtime_abi(),toolchain))

def strict_zip(data,digest_expected,limit,exact_files=None):
    require(0<len(data)<=limit and digest(data)==digest_expected,"raw artifact bytes do not match API digest")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries=z.infolist()
        require(0<len(entries)<=4096 and sum(x.file_size for x in entries)<=limit,"archive size limit")
        seen=set();files={}
        for info in entries:
            name=info.filename.rstrip("/")
            require(name and not any(x in ("",".","..") for x in name.split("/")) and "\\" not in name and ":" not in name,"unsafe archive path")
            require(name not in seen,"duplicate archive path");seen.add(name)
            kind=stat.S_IFMT(info.external_attr>>16)
            require(kind in (0,stat.S_IFDIR if info.is_dir() else stat.S_IFREG),"unsafe archive member type")
            if not info.is_dir():files[name]=z.read(info)
        require(all(not any(str(parent) in files for parent in pathlib.PurePosixPath(n).parents) for n in seen),"archive file shadows directory")
        if exact_files is not None:require(seen==set(exact_files) and set(files)==set(exact_files),"unexpected build artifact members")
        return files
def fetch(name,ctx,artifacts,get=github_get,limit=MAX_BUILD,exact_files=None,job=None):
    a=api.validate_artifact(api.exact_one(artifacts,name,"artifact"),name,ctx)
    b=api.validate_artifact(json.loads(get(f"actions/artifacts/{a['artifactId']}")),name,ctx)
    require(a==b,"artifact API list/detail mismatch")
    require(a["metadataSize"]<=limit,"artifact API size exceeds limit")
    require(job is not None,"artifact must be bound to exact successful job")
    verify_upload_job(get(f"actions/jobs/{job['jobId']}/logs"),name,a)
    raw=get(f"actions/artifacts/{a['artifactId']}/zip")
    return a,strict_zip(raw,a["sha256"],limit,exact_files)
def verify_build(files,ctx,tree,job,ident,locks,abi=None):
    require(set(files)==BUILD_FILES,"wrong build file set")
    m=json.loads(files["manifest.json"])
    require(set(m)=={"schemaVersion","scope","context","tree","builderJobId","sourceIdentity","locks","abi","toolchain","configSha256","files"},"unknown build schema")
    require(m["schemaVersion"]==1 and m["scope"]=="native Linux shadow only; not baseline admission","wrong build schema/scope")
    require(m["context"]==ctx and m["tree"]==tree and m["builderJobId"]==job["jobId"],"wrong source/run/attempt/builder identity")
    require(m["sourceIdentity"]==ident and m["locks"]==locks,"wrong checkout identity/lock hashes")
    require(abi is None or m["abi"]==abi,"wrong runner image/ABI")
    require(m["abi"]["arch"]=="x86_64" and set(m["abi"]["packages"])==set(PACKAGES),"invalid builder ABI")
    require(m["toolchain"]["driver"]=="tauri-driver 2.1.0" and m["toolchain"]["forkStable"]=="1" and m["toolchain"]["analyticsDisabled"] is True,"wrong build flags/driver")
    require(files["test-config.json"]==CONFIG and m["configSha256"]==digest(CONFIG),"wrong test-only configuration")
    require(set(m["files"])==BUILD_FILES-{"manifest.json"},"wrong manifest file set")
    for n,b in files.items():
        if n!="manifest.json":require(m["files"][n]=={"sha256":digest(b),"size":len(b)} and len(b)>0,"wrong build member digest/size: "+n)
    for n in ("gitdesktop","tauri-driver"):elf_x64(files[n][:64])
    return m
def get_build(ctx,tree,jobs,artifacts,get=github_get,abi=None):
    job=api.validate_job(api.exact_one(jobs,BUILD_JOB,"builder job"),BUILD_JOB,ctx)
    a,files=fetch(artifact_name(BUILD_PREFIX,ctx),ctx,artifacts,get,exact_files=BUILD_FILES,job=job)
    m=verify_build(files,ctx,tree,job,local_identity(),lock_hashes(),abi)
    return {**job,**a,"binarySha256":m["files"]["gitdesktop"]["sha256"],"driverSha256":m["files"]["tauri-driver"]["sha256"],"configSha256":m["configSha256"],"manifestSha256":digest(files["manifest.json"])},files,m
def download_build(root):
    ctx,tree=context()
    require(not root.exists() and not root.is_symlink(),"build download output must be fresh")
    require(os.environ.get("GE_NATIVE_SCENARIO") in SCENARIOS,"unknown shadow scenario")
    observed_abi=runtime_abi()
    a,files,m=get_build(ctx,tree,job_list(ctx),api.listed(api.github_get,f"actions/runs/{ctx['run']}/artifacts","artifacts"),abi=observed_abi)
    root.mkdir(mode=0o700)
    # No execute permission until metadata, exact ZIP and all byte hashes pass.
    for name,data in files.items():
        p=root/name;p.write_bytes(data);p.chmod(0o500 if name in ("gitdesktop","tauri-driver") else 0o400)
    jsonwrite(root/"provenance.json",{"context":ctx,"tree":tree,"builder":a,"scenario":os.environ["GE_NATIVE_SCENARIO"],"consumerAbi":observed_abi})

def main():
    op=sys.argv[1];root=pathlib.Path(sys.argv[2]).resolve()
    if op=="manifest":create_manifest(root)
    elif op=="fetch":download_build(root)
    elif op in ("aggregate","aggregate-canonical"):
        from_aggregate(op)
    else:raise ValueError("unknown operation")
def from_aggregate(op):
    # Kept separate for review and testability; no test execution in auditor.
    spec=importlib.util.spec_from_file_location("native_shadow_compare",HERE/"e2e-native-build-shadow-compare.py")
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    (module.aggregate_canonical if op=="aggregate-canonical" else module.aggregate)(pathlib.Path(sys.argv[2]).resolve(),sys.modules[__name__])
if __name__=="__main__":main()
