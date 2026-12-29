"""One retained-only current Linux Native consumer; never build or publish."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

spec=importlib.util.spec_from_file_location("producer",Path(__file__).with_name("e2e-native-linux-retained.py"))
old=importlib.util.module_from_spec(spec);spec.loader.exec_module(old)
req=old.req
sha=old.sha
PRODUCER="8856ae5f375749a76775d15ea72058feaffacd13"
PRODUCER_TREE="89b8026fa2e4fcdc0fb242adf8d544dc78532b1d"
PRODUCT_TREE=old.PRODUCT_TREE
RUN=52519335445
JOB=162484496130
ART=18145295730
SIZE=103321687
DIGEST="46cdbd5c1d090933e7f529b719f88f2b597d6ed9984a938baa41a85ff63750b3"
MANIFEST_SHA="7466e8495babe8bed7223444edeb0c09bee0766cbe2e19e6348c1f84b26797bd"
NAME="e2e-current-linux-native-retained-52519335445-attempt-1"
BRANCH="test/e2e-current-linux-discard-retained-consumer"
REPO=old.REPO
WORKFLOW=old.WORKFLOW
CHANGED={WORKFLOW:"6cd7a15ad8e44f8bb8585399ecd3f2129c86a0197fc6ef640a583f768b059ed7","scripts/e2e-native-linux.sh":"c1151f42c3efdac0945e6b398362419a2eaf2a5b4e6e960693c5a5fa321753be",
    "scripts/e2e-native-linux-consumer.py":"SELF","scripts/e2e-native-linux-consumer.test.py":"fc148c9d75fcc8a54b30fa8994828bc2c5a70c308709fc7754ca32a2eff47bf9"}
EXPECTED_CONTEXT={"attempt":1,"productTree":PRODUCT_TREE,"repository":REPO,"run":RUN,"sha":PRODUCER,"tree":PRODUCER_TREE}
FILES={"gitdesktop":{"size":100938544,"sha256":"063d86fc4a8807434fde221840bb45d9f69944cf84d83695b5122cd33cc189e2"},
       "tauri-driver":{"size":2379664,"sha256":"1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5"},
       "test-config.json":{"size":193,"sha256":"051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c"}}
TOOLS={"cargo":"cargo 1.101.0 (6b5fa4792 2026-12-16)","cargoSha256":"94932ba64f36893d35c9045b92e0e2412dd99f2d088af9398e5e44bbb347278b",
       "dpkgRosterSha256":"b4454d8ed901b6a3da413fd32f9ea2cc780cc497d94851a2a1ccfc8cbd12a98c","imageOS":"ubuntu24","imageVersion":"20261129.29.1",
       "node":"v24.22.3","osReleaseSha256":"87458b3b1f1ca0e5c693ade771de7007c3783bdc692fa6b39eb6414bf2af2763","pnpm":"11.18.0",
       "rustc":"rustc 1.101.0 (4fe83d837 2026-12-22)\nbinary: rustc\ncommit-hash: 4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25\ncommit-date: 2026-12-22\nhost: x86_64-unknown-linux-gnu\nrelease: 1.101.0\nLLVM version: 23.1.8",
       "rustcSha256":"f7e796f38a878f4be6f05a8cea03f77e5eee535c0a0746589d6f93d1a534526b",
       "tauriDriverCargoRegistration":"tauri-driver v2.1.0:\n    tauri-driver",
       "webkitDriverSha256":"18f4fcab95f3c59e53296614e863677b3f9ba67783365ac27bd9ea99cc3378c6"}
MEMBERS=set(FILES)|{"manifest.json"}

def scope():
    env=os.environ
    req(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_OS")=="Linux" and env.get("RUNNER_ARCH")=="X64" and env.get("RUNNER_ENVIRONMENT")=="github-hosted","not exact hosted Linux consumer")
    req(env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")=="refs/heads/"+BRANCH and env.get("GE_RETAINED_PROFILE")=="refactor-baseline" and env.get("GITHUB_RUN_ATTEMPT")=="1","wrong consumer scope")
    req(Path.cwd().resolve()==Path(env["GITHUB_WORKSPACE"]).resolve() and old.git("rev-parse","HEAD")==env.get("GITHUB_SHA"),"wrong checkout")
    req(old.git("rev-list","--parents","-n","1","HEAD").split()[1:]==[PRODUCER] and old.git("rev-parse",PRODUCER+"^{tree}")==PRODUCER_TREE and old.git("rev-parse",old.PARENT+"^{tree}")==PRODUCT_TREE,"wrong exact consumer ancestry")
    req(not old.git("status","--porcelain","--untracked-files=no"),"dirty checkout")
    req(set(old.git("diff","--name-only","--no-renames",PRODUCER,"HEAD").splitlines())==set(CHANGED),"wrong test-only consumer delta")
    for name,pin in CHANGED.items():
        req(old.git("ls-tree","HEAD","--",name).startswith("100644 blob "),"wrong file mode")
        if pin=="SELF":continue
        data=old.raw(name)
        if name==WORKFLOW:
            data,n=re.subn(rb"(?m)^          echo '[0-9a-f]{64}  scripts/e2e-native-linux-consumer\.py' \| sha256sum -c$",b"          echo 'NORMALIZED  scripts/e2e-native-linux-consumer.py' | sha256sum -c",data)
            req(n==1,"workflow scope checksum absent")
        req(sha(data)==pin,"unreviewed source bytes: "+name)
    return {"sourceSha":env["GITHUB_SHA"],"sourceTree":old.git("rev-parse","HEAD^{tree}"),"producerSha":PRODUCER,"producerTree":PRODUCER_TREE,"baselineAdmission":False}

def verify_image():
    req(os.environ.get("ImageOS")==TOOLS["imageOS"] and os.environ.get("ImageVersion")==TOOLS["imageVersion"],"producer runner image changed; stop before runtime setup")
    req(sha(old.raw("/etc/os-release"))==TOOLS["osReleaseSha256"],"OS release digest differs")

def verify_runtime():
    verify_image()
    # No cargo install/driver compilation: the producer's registration and
    # exact tauri-driver bytes remain authenticated in its manifest/ZIP.
    # Every other recorded toolchain/runtime field must match this real host.
    actual=old.tools()
    actual.pop("tauriDriverCargoRegistration")
    expected={k:v for k,v in TOOLS.items() if k!="tauriDriverCargoRegistration"}
    req(actual==expected,"producer and consumer runtime/toolchain context differs")
    return actual

def validate_manifest(data):
    req(len(data)==2794 and sha(data)==MANIFEST_SHA,"producer manifest bytes differ")
    manifest=json.loads(data)
    req(manifest["context"]==EXPECTED_CONTEXT and manifest["tools"]==TOOLS and manifest["files"]==FILES and manifest["productionPackage"] is False and manifest["baselineAdmission"] is False,"producer source/file/tool identity changed")
    inputs=manifest["buildInputs"]
    req(inputs["productTree"]==PRODUCT_TREE and inputs["configSha256"]==FILES["test-config.json"]["sha256"] and inputs["command"]=="VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config <private>/test-config.json","wrong producer build inputs")
    expected={k:sha(old.command("git","show",PRODUCER+":"+k)) for k in old.CHANGED if k.startswith("scripts/")}
    req(inputs["driverFiles"]==expected,"original driver source bytes differ")
    return manifest

def filehash(path):
    h=hashlib.sha256()
    with Path(path).open("rb") as f:
        st=os.fstat(f.fileno());req(stat.S_ISREG(st.st_mode) and st.st_size<=old.LIMIT,"not bounded regular bytes")
        n=0
        while b:=f.read(1024*1024):
            n+=len(b);req(n<=st.st_size,"file grew");h.update(b)
        req(n==st.st_size,"file shrank")
    return {"size":n,"sha256":h.hexdigest()}

def archive_contents(archive):
    req(filehash(archive)=={"size":SIZE,"sha256":DIGEST},"outer retained archive digest/size mismatch")
    with zipfile.ZipFile(archive) as z:
        rows=z.infolist()
        req(len(rows)==4 and {i.filename for i in rows}==MEMBERS,"exact retained roster")
        req(all(not i.is_dir() and not i.flag_bits&1 and stat.S_IFMT(i.external_attr>>16)==stat.S_IFREG and (i.external_attr>>16)&0o777==0o400 for i in rows),"wrong original archive member mode/type")
        manifest=validate_manifest(z.read("manifest.json"))
        binaries={n:z.read(n) for n in FILES}
    req({n:{"size":len(v),"sha256":sha(v)} for n,v in binaries.items()}==FILES,"retained member digest/size differs")
    req(binaries["test-config.json"]==old.CONFIG,"test config differs")
    for n in ("gitdesktop","tauri-driver"):
        req(binaries[n][:6]==b"\x7fELF\x02\x01" and binaries[n][18:20]==b"\x3e\x00","wrong retained executable architecture")
    return manifest,binaries

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None

def response(path,opener,sleep=time.sleep):
    req(path in (f"actions/runs/{RUN}",f"actions/jobs/{JOB}",f"actions/artifacts/{ART}",f"actions/artifacts/{ART}/zip"),"unexpected API path")
    token=os.environ.get("GH_TOKEN","");req(bool(token),"missing read-only token")
    for delay in (1,2,4,8,0):
        request=urllib.request.Request(f"https://api.github.com/repos/{REPO}/{path}",headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
        try: return opener.open(request,timeout=30)
        except urllib.error.HTTPError as exc:
            if path.endswith("/zip") and exc.code==302:return exc
            code=exc.code;exc.close()
            print(f"Retained GitHub API GET status {code}",flush=True)
            if delay and (code in {429,500,502,503,504} or (path==f"actions/artifacts/{ART}" and code==404)):
                sleep(delay);continue
            raise ValueError("retained GitHub API GET rejected: HTTP "+str(code)) from None
        except (urllib.error.URLError,TimeoutError,OSError):
            raise ValueError("retained GitHub API transport failed") from None
    raise ValueError("bounded retained API GET exhausted")

def json_get(path,opener):
    with response(path,opener) as r:
        req(r.code==200,"unexpected metadata status")
        data=r.read(2*1024*1024+1);req(len(data)<=2*1024*1024,"metadata too large")
        return json.loads(data)

def validate_producer(run,job,artifact):
    req(run.get("id")==RUN and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="failure" and run.get("event")=="workflow_dispatch" and run.get("head_sha")==PRODUCER and run.get("head_branch")==old.BRANCH and run.get("path","").split("@")[0]==WORKFLOW and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179,"wrong producer run")
    req(job.get("id")==JOB and job.get("run_id")==RUN and job.get("run_attempt")==1 and job.get("status")=="completed" and job.get("conclusion")=="failure" and job.get("name")=="Current Linux Native failed-slot retained producer and consumer","wrong producer job")
    steps={s["name"]:(s["status"],s["conclusion"]) for s in job.get("steps",[])}
    for name in ("Verify exact reviewed current Linux source and scope","Authenticate exact previous failed native slot","Verify exact native fixture guards and diagnostic","Build one instrumented nonproduction Linux test executable","Upload immutable native test executable BEFORE the consumer"):
        req(steps.get(name)==("completed","success"),"producer prerequisite absent")
    req(steps.get("Authenticate exact uploaded artifact service and archive")==("completed","failure") and steps.get("Verify retained executable and run original full native scenario prerequisites")==("completed","skipped"),"producer consumer already ran or different failure")
    wr=artifact.get("workflow_run",{})
    req(artifact.get("id")==ART and artifact.get("name")==NAME and artifact.get("size_in_bytes")==SIZE and artifact.get("digest")=="sha256:"+DIGEST and artifact.get("expired") is False and wr.get("id")==RUN and wr.get("head_sha")==PRODUCER and wr.get("head_branch")==old.BRANCH and wr.get("repository_id")==1460836179 and wr.get("head_repository_id")==1460836179,"wrong immutable producer artifact")

def fetch(path):
    scope();verify_image()
    opener=urllib.request.build_opener(NoRedirect())
    validate_producer(json_get(f"actions/runs/{RUN}",opener),json_get(f"actions/jobs/{JOB}",opener),json_get(f"actions/artifacts/{ART}",opener))
    with response(f"actions/artifacts/{ART}/zip",opener) as r:
        req(r.code==302,"expected GitHub signed artifact redirect")
        location=r.headers.get("Location","");url=urllib.parse.urlsplit(location)
        req(url.scheme=="https" and url.hostname and not url.username and not url.password and not url.fragment and url.port in (None,443),"invalid signed artifact redirect")
    # Fresh request without Bearer; never forward the GitHub token or print
    # signed URL/error body. No redirects are permitted at the storage host.
    try:
        with opener.open(urllib.request.Request(location),timeout=30) as r,Path(path).open("xb") as out:
            req(r.code==200,"unexpected signed storage status")
            remaining=SIZE;deadline=time.monotonic()+180
            while remaining:
                req(time.monotonic()<deadline,"retained download deadline")
                b=r.read(min(1024*1024,remaining));req(b,"truncated retained archive");out.write(b);remaining-=len(b)
            req(not r.read(1),"oversized retained archive")
    except (urllib.error.URLError,TimeoutError,OSError):
        raise ValueError("signed artifact download failed (sanitized)") from None
    req(filehash(path)=={"size":SIZE,"sha256":DIGEST},"downloaded producer archive differs")

def consume(archive,dest):
    context=scope();runtime=verify_runtime()
    manifest,binaries=archive_contents(archive)
    out=Path(dest);req(not out.exists(),"consumer stage exists");out.mkdir(mode=0o700)
    for name,data in binaries.items():
        p=out/name
        with p.open("xb") as f:f.write(data)
        p.chmod(0o500 if name!="test-config.json" else 0o400)
    # Preserve exact original manifest bytes, not a reserialized substitute.
    with zipfile.ZipFile(archive) as z: data=z.read("manifest.json")
    p=out/"manifest.json";p.write_bytes(data);p.chmod(0o400)
    print(json.dumps({"current":context,"producer":manifest["context"],"artifactId":ART,"archiveSha256":DIGEST,"manifestSha256":MANIFEST_SHA,"runtime":runtime,"retainedDriverSha256":FILES["tauri-driver"]["sha256"],"producerBuildReexecuted":False,"driverCompiled":False,"nativeConsumerNotYetExecuted":True,"baselineAdmission":False}))

def check_stage(dest,archive):
    scope();verify_runtime();manifest,binaries=archive_contents(archive)
    folder=Path(dest);req(folder.is_dir() and not folder.is_symlink() and {p.name for p in folder.iterdir()}==MEMBERS,"wrong stage roster")
    for name in MEMBERS:
        p=folder/name;req(not p.is_symlink() and p.stat().st_nlink==1 and stat.S_IMODE(p.stat().st_mode)==(0o500 if name in {"gitdesktop","tauri-driver"} else 0o400),"wrong stage object")
        if name=="manifest.json":req(validate_manifest(old.raw(p))==manifest,"stage manifest differs")
        else:req(filehash(p)==FILES[name],"stage member differs")
def check_launch(dest,archive):
    scope();verify_runtime();archive_contents(archive)
    for name in ("gitdesktop","tauri-driver"):
        p=Path(dest)/name;req(not p.is_symlink() and p.stat().st_nlink==1 and stat.S_IMODE(p.stat().st_mode)==0o500 and filehash(p)==FILES[name],"launch copy differs")

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("mode",choices=("scope","image","fetch","consume","check-stage","check-launch"));parser.add_argument("args",nargs="*");a=parser.parse_args()
    if a.mode=="scope":req(not a.args,"scope args");print(json.dumps(scope()))
    elif a.mode=="image":req(not a.args,"image args");scope();verify_image()
    elif a.mode=="fetch":req(len(a.args)==1,"fetch args");fetch(*a.args)
    elif a.mode=="consume":req(len(a.args)==2,"consume args");consume(*a.args)
    elif a.mode=="check-stage":req(len(a.args)==2,"stage args");check_stage(*a.args)
    else:req(len(a.args)==2,"launch args");check_launch(*a.args)
