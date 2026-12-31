"""Authenticate exact split-run first-party producer archives and restore only
reviewed immutable bytes. No compiler, arbitrary executable, provider or app.
The separately pinned runtime runs fixed synthetic children only."""
import hashlib, importlib.util, json, os, pathlib, platform, re, stat, subprocess, sys, tempfile, urllib.parse, zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
REFERENCE=ROOT/"examples/plugins/rust-worktree-status-reference"
PINS_PATH=ROOT/"scripts/plugin-worktree-consumer-pins.json"
SPEC=importlib.util.spec_from_file_location("producer",ROOT/"scripts/plugin-worktree-reference-producer.py")
producer=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(producer)
proof=producer.proof
need=proof.need
sha=proof.sha
REPO="flowforever/GitEverything"
REPO_ID=1460836179
BRANCH="test/plugin-platform-v1.1-compile"
WORKFLOW=".github/workflows/e2e-regression.yml"
UPLOAD="Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"
SOURCE="1b02ea865bf2599a94f2da8892f63db9d7ac1e02"
REPAIR_PARENT="307168c4774b9304ea535fc0f1d8921209e98e77"
REPAIR_TREE="fc4c49a747cdbc6e343c14c2dbc21fd60f80cdfa"

def strict(raw):
    def pairs(items):
        out={}
        for key,value in items:
            need(key not in out,"duplicate JSON key")
            out[key]=value
        return out
    return json.loads(raw,object_pairs_hook=pairs)

def load_pins():
    p=strict(PINS_PATH.read_bytes())
    need(type(p) is dict and p["schemaVersion"]==1 and set(p["producers"])==set(producer.TARGETS),"wrong reviewed producer pins")
    need(p["reviewedProducerParent"]=="74572e4b63f7620c4315b087ec7f85f652f8ab52" and p["reviewedProducerParentTree"]=="9e535389c85af6347d9014e06cd482c79b6eca87","wrong reviewed latest producer")
    return p

def verify_metadata(pin,artifact,run,jobs):
    expected={"id":pin["artifactId"],"name":pin["artifactName"],"size_in_bytes":pin["archiveBytes"],"digest":"sha256:"+pin["archiveSha256"],"expired":False}
    need(all(artifact.get(k)==v for k,v in expected.items()),"artifact metadata mismatch")
    w=artifact["workflow_run"]
    need(w["id"]==pin["runId"] and w["head_sha"]==pin["sourceSha"] and w["head_branch"]==BRANCH and w["repository_id"]==w["head_repository_id"]==REPO_ID,"foreign artifact run")
    need(run["id"]==pin["runId"] and run["run_attempt"]==pin["runAttempt"] and run["head_sha"]==pin["sourceSha"] and run["head_branch"]==BRANCH and run["event"]=="workflow_dispatch" and run["path"]==WORKFLOW and run["status"]=="completed" and run["conclusion"]==pin["runConclusion"] and run["repository"]["id"]==run["head_repository"]["id"]==REPO_ID,"foreign or changed producer run")
    matches=[j for j in jobs["jobs"] if j["id"]==pin["jobId"]]
    need(len(matches)==1,"missing unique producer job")
    j=matches[0]
    need(j["name"]==pin["jobName"] and j["run_id"]==pin["runId"] and j["run_attempt"]==pin["runAttempt"] and j["head_sha"]==pin["sourceSha"] and j["status"]=="completed" and j["conclusion"]=="success","failed/foreign producer job")
    for step in [pin["requiredStep"],UPLOAD]:
        rows=[s for s in j["steps"] if s["name"]==step]
        need(len(rows)==1 and rows[0]["status"]=="completed" and rows[0]["conclusion"]=="success","producer compile/upload step not successful")
    return {"artifactId":pin["artifactId"],"runId":pin["runId"],"runAttempt":pin["runAttempt"],"jobId":pin["jobId"],"sourceSha":pin["sourceSha"],"sourceTree":pin["sourceTree"],"archiveSha256":pin["archiveSha256"],"runConclusion":pin["runConclusion"],"jobConclusion":"success"}

def validate_archive(pin,path):
    need(path.is_file() and not path.is_symlink() and path.stat().st_size==pin["archiveBytes"] and sha(path.read_bytes())==pin["archiveSha256"],"raw archive digest/size mismatch")
    with zipfile.ZipFile(path) as archive:
        info=archive.infolist();names=[x.filename for x in info]
        need(len(names)==len(set(names)) and set(names)==set(pin["members"]),"exact archive members mismatch")
        rows={}
        for item in info:
            n=item.filename;expected=pin["members"][n]
            need(re.fullmatch(r"[A-Za-z0-9_.-]+",n) and n not in (".","..") and not item.is_dir() and not stat.S_ISLNK(item.external_attr>>16) and not item.flag_bits&1 and item.file_size==expected["bytes"],"archive entry shape mismatch")
            raw=archive.read(item)
            need(len(raw)==expected["bytes"] and sha(raw)==expected["sha256"],"member digest mismatch")
            rows[n]=raw
        need(archive.testzip() is None,"producer CRC mismatch")
    checks={}
    for line in rows["SHA256SUMS"].decode("ascii").splitlines():
        m=re.fullmatch(r"([a-f0-9]{64}) [ *]([A-Za-z0-9_.-]+)",line)
        need(m is not None and m[2] not in checks,"duplicate/malformed producer SHA row")
        checks[m[2]]=m[1]
    need(set(checks)==set(rows)-{"SHA256SUMS"} and all(sha(rows[n])==v for n,v in checks.items()),"producer SHA manifest mismatch")
    need(rows["source.txt"].decode().splitlines()==[pin["sourceSha"],pin["sourceTree"]] and rows["source-scope.json"]==rows["source-scope-after.json"],"producer source receipt mismatch")
    r=strict(rows["receipt.json"]);need(r==pin["receipt"] and r["standaloneRustTests"]==producer.exact_tests(rows["reference-tests.log"].decode()),"producer actual test/receipt mismatch")
    need(r["sourceSha"]==pin["sourceSha"] and r["sourceTree"]==pin["sourceTree"] and r["productionAuthority"] is False and r["installedSandboxVerified"] is False and r["actualCrossPlatformComponentSidecarParity"] is False,"producer receipt scope mismatch")
    suffix=".exe" if r["lane"]=="windows" else ""
    for name,b in r["nativeBinaries"].items():
        raw=rows[name+suffix]
        need(len(raw)==b["bytes"] and sha(raw)==b["sha256"] and proof.native_format(raw,b["target"])==b["format"],"native binary proof mismatch")
    if r["lane"]=="linux":
        c=rows["guest.component.wasm"]
        need(c.startswith(b"\0asm\x0d\0\x01\0") and sha(c)==r["sharedGuest"]["component"]["sha256"] and len(c)==r["sharedGuest"]["component"]["bytes"],"shared Component mismatch")
    else:
        need(r["sharedGuest"] is None and "guest.component.wasm" not in rows,"foreign shared Component")
    if r["lane"]=="windows":
        need(producer.verify_windows_acl(rows["windows-acl-before.json"],rows["windows-acl-after.json"])==r["windowsProofAclSha256"],"Windows actual ACL proof mismatch")
    return rows

def verify_locked_source(pin):
    r=pin["receipt"]
    for key,name in [("exampleLockSha256","examples/plugins/rust-worktree-status-reference/Cargo.lock"),("workerLockSha256","plugin-host/Cargo.lock"),("workerWitSha256","plugin-host/wit/isolated-transform.wit")]:
        raw=subprocess.check_output(["git","-C",str(ROOT),"show",pin["sourceSha"]+":"+name],timeout=15)
        current=subprocess.check_output(["git","-C",str(ROOT),"show","HEAD:"+name],timeout=15)
        need(current==raw,"locked source changed")
        if r["lane"]=="windows":
            need(b"\r" not in raw,"unexpected canonical lock newline")
            raw=raw.replace(b"\n",b"\r\n")
        need(sha(raw)==r[key],"producer lock/WIT checkout bytes differ")

def redirect_location(raw):
    # Authenticated GitHub artifact API returns a short-lived signed URL.
    # The next GET carries no Authorization header or token environment.
    need(len(raw)<=16384,"oversized redirect response headers")
    blocks=[b for b in re.split(br"\r?\n\r?\n",raw) if b.startswith(b"HTTP/")]
    need(blocks and re.fullmatch(br"HTTP/[0-9.]+ 302(?: .*)?",blocks[-1].splitlines()[0]),"not exact artifact redirect")
    loc=[line.split(b":",1)[1].strip() for line in blocks[-1].splitlines()[1:] if line.lower().startswith(b"location:")]
    need(len(loc)==1 and re.fullmatch(br"[!-~]+",loc[0]) is not None,"invalid signed artifact redirect")
    url=loc[0].decode("ascii");u=urllib.parse.urlsplit(url);host=u.hostname or ""
    need(u.scheme=="https" and u.username is None and u.password is None and u.port in (None,443) and not u.fragment and
         (host.endswith(".blob.core.windows.net") or host.endswith(".actions.githubusercontent.com") or host.endswith(".githubusercontent.com")),"unreviewed signed artifact download origin")
    return url

def fixed_curl(url,path,limit,headers=None,header_path=None):
    # --disable MUST be first: do not load ambient curl config. Header bytes
    # go only over stdin (not argv); signed redirect is fetched token-free.
    cmd=["curl","--disable","--fail","--silent","--show-error","--proto","=https","--proto-redir","=https",
         "--max-time","120","--max-filesize",str(limit),"--write-out","%{http_code}"]
    if headers is not None:cmd+=["--header","@-"]
    if header_path is not None:cmd+=["--dump-header",str(header_path)]
    env={k:v for k,v in os.environ.items() if k not in ("GH_TOKEN","GITHUB_TOKEN")}
    try:
        result=subprocess.run(cmd+[url,"-o",str(path)],input=headers,env=env,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=130,check=False)
    except (OSError,subprocess.TimeoutExpired):
        raise ValueError("fixed artifact request unavailable") from None
    need(result.returncode==0 and result.stdout in (b"200",b"302"),"fixed artifact request failed")
    return result.stdout

def bearer_headers(token):
    # RFC 6750 §2.1 b64token / RFC 9110 token68 grammar. Strict ASCII and
    # bounded length; no spaces, controls, CRLF, header injection or logging.
    need(type(token) is str and 1<=len(token)<=4096 and re.fullmatch(r"[A-Za-z0-9._~+/-]+=*",token) is not None,"invalid GitHub token shape")
    return ("Authorization: Bearer "+token+"\nAccept: application/vnd.github+json\n").encode("ascii")

def request(endpoint,path,token,limit,redirect=False):
    need(endpoint.startswith("/repos/"+REPO+"/actions/") and not any(x in endpoint for x in ("..","\\","\n","\r")),"foreign endpoint")
    headers=bearer_headers(token)
    if not redirect:
        need(fixed_curl("https://api.github.com"+endpoint,path,limit,headers)==b"200","unexpected metadata redirect")
        return
    header_path=path.with_suffix(".headers")
    code=fixed_curl("https://api.github.com"+endpoint,path,limit,headers,header_path)
    if code==b"302":
        signed=redirect_location(header_path.read_bytes())
        # No Authorization, token environment, curl redirect or provider call.
        need(fixed_curl(signed,path,limit)==b"200","signed artifact download did not return 200")
    header_path.unlink()

def restore(pins,lane,input_root,out_root,token):
    needed=["linux"] if lane=="linux" else ["linux",lane]
    identities=[];restored={}
    with tempfile.TemporaryDirectory(prefix="producer-download-",dir=out_root) as tmp:
        temp=pathlib.Path(tmp)
        for role in needed:
            pin=pins["producers"][role]
            verify_locked_source(pin)
            base="/repos/"+REPO+"/actions/"
            for kind,endpoint in [("artifact",base+f'artifacts/{pin["artifactId"]}'),("run",base+f'runs/{pin["runId"]}'),("jobs",base+f'runs/{pin["runId"]}/attempts/{pin["runAttempt"]}/jobs?per_page=100')]:
                request(endpoint,temp/f"{kind}.json",token,2*1024*1024)
            meta=[strict((temp/f"{kind}.json").read_bytes()) for kind in ("artifact","run","jobs")]
            identities.append(verify_metadata(pin,*meta))
            request(base+f'artifacts/{pin["artifactId"]}/zip',temp/"producer.zip",token,pin["archiveBytes"],True)
            records=validate_archive(pin,temp/"producer.zip")
            if role=="linux":restored["guest.component.wasm"]=records["guest.component.wasm"]
            if role==lane:
                ext=".exe" if lane=="windows" else ""
                for n in ("ge-plugin-host","ge-worktree-status-sidecar","export_fixture"):restored[n+ext]=records[n+ext]
            del records
            (temp/"producer.zip").unlink()
    need(len(restored)==4 and not list(input_root.iterdir()),"unexpected consumer input directory")
    for name,raw in restored.items():
        path=input_root/name
        with path.open("xb") as f:f.write(raw)
        if sys.platform!="win32":path.chmod(0o400 if name.endswith(".wasm") else 0o500)
        need(not path.is_symlink() and sha(path.read_bytes())==sha(raw),"restored bytes differ")
    return {"producerIdentities":identities,"restoredExactBytes":True,"actualParity":False,"productionAuthority":False,"sharedComponentSha256":sha(restored["guest.component.wasm"])}

def main():
    e=os.environ
    need(len(sys.argv)==1 and all(e.get(k)==v for k,v in {"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":str(REPO_ID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":"refs/heads/"+BRANCH,"PROFILE":"refactor-baseline"}.items()),"not exact hosted reference consumer")
    pins=load_pins()
    g=lambda *a:subprocess.check_output(["git","-C",str(ROOT),*a],text=True,timeout=15).strip()
    need(g("rev-parse","HEAD")==e["GITHUB_SHA"]==e["EXPECTED_SHA"] and g("rev-parse","HEAD^{tree}")==e["EXPECTED_TREE"] and g("rev-parse","HEAD^")==REPAIR_PARENT and g("rev-parse","HEAD^^{tree}")==REPAIR_TREE and g("rev-parse","HEAD^^")==pins["reviewedProducerParent"] and g("rev-parse","HEAD^^^{tree}")==pins["reviewedProducerParentTree"] and not g("status","--porcelain","--untracked-files=no"),"foreign consumer source")
    lane=e["PLATFORM"];need(lane=={"linux":"linux","win32":"windows","darwin":"macos-intel"}.get(sys.platform) and platform.machine().lower() in ("amd64","x86_64"),"wrong actual platform")
    base=pathlib.Path(e["RUNNER_TEMP"]).resolve(strict=True);inp=base/"ge-worktree-reference-input";out=base/"ge-worktree-reference-proof"
    for p in (inp,out):need(p.is_dir() and not p.is_symlink() and p.resolve()==p and (sys.platform=="win32" or stat.S_IMODE(p.stat().st_mode)==0o700),"wrong private consumer root")
    token=e.get("GH_TOKEN");need(token is not None and token!="","authenticated artifact download required")
    result=restore(pins,lane,inp,out,token);print(json.dumps(result,sort_keys=True))
if __name__=="__main__":main()
