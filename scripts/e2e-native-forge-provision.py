"""Install only independently pinned official CLI bytes in an isolated hosted
runner's dedicated /opt directory. Never run package maintainer scripts, never
overwrite /usr/bin/gh or change host credentials. No downloads in this helper.
"""
import hashlib
import json
import os
import pathlib
import platform
import stat
import subprocess
import sys
import tarfile
import tempfile

ROOT=pathlib.Path(__file__).resolve().parent.parent
PIN_PATH=ROOT/"test/e2e/forge/cli-pins.json"
PIN_HASH="d642b6139f2d2e380b328ec95cb72034aae8513b464b0ec65cf667b8f224a4fc"
DEST=pathlib.Path("/opt/ge-e2e-forge-bin")
ENV={"PATH":"/usr/bin:/bin","LANG":"C.UTF-8","LC_ALL":"C.UTF-8"}

def require(ok,msg):
    if not ok:raise ValueError(msg)

def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        while chunk:=f.read(1024*1024):h.update(chunk)
    return h.hexdigest()

def read_pins():
    raw=PIN_PATH.read_bytes()
    require(hashlib.sha256(raw).hexdigest()==PIN_HASH,"reviewed exact CLI pins differ")
    pins=json.loads(raw)
    require(pins["schemaVersion"]==1 and pins["platform"]=="linux-amd64","wrong pin platform")
    return pins

def regular(p,n,h):
    require(p.is_file() and not p.is_symlink() and p.stat().st_size==n and sha(p)==h,"exact pinned bytes differ: "+p.name)

def extract_tool(tool,pin,archive,target):
    require(tool in ("gh","glab") and pin["path"]==str(DEST/tool),"unsupported tool path")
    regular(archive,pin["packageBytes"],pin["packageSha256"])
    for field,wanted in (("Package",tool),("Version",pin["version"]),("Architecture","amd64")):
        actual=subprocess.check_output(["/usr/bin/dpkg-deb","-f",str(archive),field],env=ENV,text=True).strip()
        require(actual==wanted,"package identity mismatch: "+field)
    # Stream only the reviewed exact regular file, not a tar extraction,
    # no path creation or package maintainer script. Refuse duplicate member.
    proc=subprocess.Popen(["/usr/bin/dpkg-deb","--fsys-tarfile",str(archive)],env=ENV,stdout=subprocess.PIPE)
    count=0
    try:
        with tarfile.open(fileobj=proc.stdout,mode="r|*") as tar:
            for row in tar:
                if row.name not in ("./usr/bin/"+tool,"usr/bin/"+tool):continue
                count+=1
                require(count==1 and row.isfile() and row.size==pin["bytes"],"wrong/duplicate binary archive member")
                with target.open("xb") as f, tar.extractfile(row) as source:
                    while chunk:=source.read(1024*1024):f.write(chunk)
        proc.stdout.close()
        require(proc.wait(timeout=60)==0 and count==1,"binary extraction failure")
    finally:
        if proc.poll() is None:
            proc.kill();proc.wait()
    regular(target,pin["bytes"],pin["sha256"])
    return target

def hosted_guard(env):
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted"
            and env.get("RUNNER_OS")=="Linux" and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything"
            and env.get("GE_NATIVE_SCENARIO") in ("forge","forge-gui","forge-gui-watch","forge-gui-mr","forge-gui-clipboard","forge-gui-security-clipboard","forge-gui-edge","forge-gui-mr-chat","forge-gui-mr-detach","forge-gui-queues","forge-gui-issues","forge-gui-mr-local","forge-gui-mr-local-missing","forge-gui-mr-local-ambiguous","forge-gui-mr-ai-review","forge-gui-review-default-account"),"not exact disposable hosted Forge job")
    require(env.get("GITHUB_REF")=="refs/heads/test/e2e-current-app006-app008-retained" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch"
            and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872"
            and env.get("GE_NATIVE_SCENARIO")=="forge-gui-mr-detach" and env.get("GE_CURRENT_FORWARD_ROW") in ("mr-close","mr-dock")
            and (env.get("GE_CURRENT_FORWARD_ROW"),env.get("GE_CURRENT_NATIVE_RETURN_MODE")) in (("mr-close","close"),("mr-dock","dock"))
            and not any(env.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN")),"wrong exact current MR fixture-only provisioning")
    require(platform.machine()=="x86_64" and os.getuid()>0,"only unprivileged amd64 hosted caller")
    require(pathlib.Path(env["GITHUB_WORKSPACE"]).resolve(strict=True)==ROOT,"wrong checkout")
    return pathlib.Path(env["RUNNER_TEMP"]).resolve(strict=True)

def provision(env):
    root=hosted_guard(env)
    folder=root/"ge-forge-cli-archives"
    require(folder.is_dir() and folder.resolve(strict=True)==folder,"wrong archive input directory")
    require(not DEST.exists() and not DEST.is_symlink(),"dedicated tool path already exists; refuse overwrite")
    pins=read_pins()
    with tempfile.TemporaryDirectory(prefix="ge-forge-extract-",dir=root) as temp:
        results={}
        for tool in ("gh","glab"):
            p=pins[tool]
            results[tool]=extract_tool(tool,p,folder/p["packageName"],pathlib.Path(temp)/tool)
        # Actual official archive+binary proof precedes elevation. Dedicated
        # fixed destination only; never package install scripts or /usr/bin.
        subprocess.run(["/usr/bin/sudo","-n","/usr/bin/install","-d","-o","root","-g","root","-m","0755",str(DEST)],env=ENV,check=True)
        for tool,target in results.items():
            subprocess.run(["/usr/bin/sudo","-n","/usr/bin/install","-o","root","-g","root","-m","0755",str(target),str(DEST/tool)],env=ENV,check=True)
            p=pins[tool];actual=DEST/tool
            regular(actual,p["bytes"],p["sha256"])
            st=actual.stat()
            require(st.st_uid==0 and not st.st_mode&0o022 and stat.S_ISREG(st.st_mode),"untrusted installed fixture binary")
    print("Verified two exact CLI payloads; provisioned dedicated hosted tool path only.")

if __name__=="__main__":
    try:
        provision(os.environ)
    except (ValueError,OSError,KeyError,subprocess.SubprocessError,tarfile.TarError) as exc:
        print("Forge provisioning failed or blocked:",exc,file=sys.stderr)
        raise SystemExit(1)
