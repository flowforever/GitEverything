"""Private current-only reusable stage adapter draft; no entrypoint, fetch, build or launch.
A final pinned workflow must independently authenticate live original upload and
exact current fixture source before calling this module. Never import a mutable
path or let a historical scope flag authorize the current route.
"""
import hashlib,json,os,re,stat,subprocess,zipfile
from pathlib import Path
APP="063d86fc4a8807434fde221840bb45d9f69944cf84d83695b5122cd33cc189e2"
DRIVER="1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5"
ARCHIVE="46cdbd5c1d090933e7f529b719f88f2b597d6ed9984a938baa41a85ff63750b3"
SIZE=103321687
MANIFEST="7466e8495babe8bed7223444edeb0c09bee0766cbe2e19e6348c1f84b26797bd"
FILES={"gitdesktop":(100938544,APP),"tauri-driver":(2379664,DRIVER),"test-config.json":(193,"051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c")}
BRANCH="refs/heads/test/e2e-current-app006-app008-retained-failed-only"
def need(v,m):
    if not v:raise ValueError(m)
def sha(data):return hashlib.sha256(data).hexdigest()
def context_matches(manifest,actual):
    expected={k:v for k,v in manifest["tools"].items() if k!="tauriDriverCargoRegistration"}
    need(len(expected)==11 and set(actual)==set(expected),"wrong exact original runtime roster")
    mismatch=[k for k in sorted(expected) if expected[k]!=actual[k]]
    return {"fields":{k:{"matches":k not in mismatch,"expected":expected[k],"actual":actual[k]} for k in sorted(expected)},"mismatchedFields":mismatch,"qualified":not mismatch}
def verify_host(e,root):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","not exact hosted native consumer")
    need(e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_REF")==BRANCH and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact current scope")
    need(e.get("GE_NATIVE_SCENARIO") in ("app-window-handoff","current-app008"),"wrong current scenario")
    need(root==Path(e["GE_NATIVE_DIR"]) and root.resolve(strict=True)==root and root.parent==Path(e["RUNNER_TEMP"]).resolve(strict=True) and root.name.startswith("ge-native-e2e."),"wrong private root")
    st=root.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and st.st_mode&0o077==0,"not private owned root")
    need(not any(e.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY")),"ambient authentication refused")
def held(path,count,digest):
    need(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink(),"unsafe retained file")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        before=os.fstat(fd);need(stat.S_ISREG(before.st_mode) and before.st_uid==os.getuid() and before.st_nlink==1 and before.st_size==count,"wrong retained held file")
        with os.fdopen(fd,"rb",closefd=False) as file:
            data=file.read(count+1)
        after=os.fstat(fd);named=path.lstat()
        key=lambda s:(s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_mode)
        need(key(before)==key(after)==key(named) and len(data)==count and sha(data)==digest,"retained bytes/identity changed")
        return data
    finally:os.close(fd)
ROSTER=Path(__file__).resolve().parent.parent/"test/e2e/current-native-forward-dpkg-roster.txt"
ROSTER_SHA="b4454d8ed901b6a3da413fd32f9ea2cc780cc497d94851a2a1ccfc8cbd12a98c"
def package_delta(expected,actual):
    def parse(data):
        need(0<len(data)<=2*1024*1024 and data.endswith(b"\n"),"wrong bounded package roster")
        rows={}
        for line in data.decode("ascii").splitlines():
            m=re.fullmatch(r"([a-z0-9][a-z0-9+.-]*:[a-z0-9-]+)=([a-zA-Z0-9.+:~_-]+)",line)
            need(m is not None and m[1] not in rows,"malformed/duplicate package row")
            rows[m[1]]=m[2]
        return rows
    a,b=parse(expected),parse(actual)
    changed=[{"package":k,"expected":a.get(k),"actual":b.get(k)} for k in sorted(a.keys()|b.keys()) if a.get(k)!=b.get(k)]
    return {"expectedCount":len(a),"actualCount":len(b),"differenceCount":len(changed),"differences":changed[:64],"truncated":len(changed)>64,"diagnosticOnly":True}
def runtime_context():
    # Independent actual host observation, never caller-provided expected
    # values. Exact previous toolchain/runtime fields remain mandatory.
    def command(*args):
        return subprocess.check_output(args,timeout=30)
    def system_digest(p):
        p=Path(p).resolve(strict=True)
        need(p.is_file(),"missing exact system executable or OS release")
        with p.open("rb") as f:
            a=os.fstat(f.fileno());need(stat.S_ISREG(a.st_mode) and a.st_size<=256*1024*1024,"wrong bounded system file")
            h=hashlib.file_digest(f,"sha256").hexdigest();b=os.fstat(f.fileno())
        need((a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns)==(b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns),"system file changed during hash")
        return h
    roster=command("dpkg-query","-W","-f=${Package}:${Architecture}=${Version}\\n")
    return {"rustc":command("rustc","-Vv").decode().strip(),"cargo":command("cargo","-V").decode().strip(),
      "rustcSha256":system_digest(command("rustup","which","rustc").decode().strip()),"cargoSha256":system_digest(command("rustup","which","cargo").decode().strip()),
      "node":command("node","--version").decode().strip(),"pnpm":command("pnpm","--version").decode().strip(),
      "webkitDriverSha256":system_digest("/usr/bin/WebKitWebDriver"),"osReleaseSha256":system_digest("/etc/os-release"),
      "dpkgRosterSha256":sha(roster),"imageOS":os.environ["ImageOS"],"imageVersion":os.environ["ImageVersion"]},roster
def stage(archive,root,out):
    # Input acquisition is a separately approved exact live artifact GET.
    root=Path(root);archive=Path(archive);out=Path(out);verify_host(os.environ,root)
    need(out.resolve(strict=True)==out and out.parent==root.parent and out!=root and out.lstat().st_uid==os.getuid(),"wrong private evidence directory")
    need(archive==root.parent/"ge-native-retained.zip","wrong fixed artifact path")
    outer=held(archive,SIZE,ARCHIVE)
    import io
    with zipfile.ZipFile(io.BytesIO(outer)) as z:
        rows=z.infolist();need(len(rows)==4 and {i.filename for i in rows}==set(FILES)|{"manifest.json"},"wrong exact retained archive roster")
        need(all(not i.is_dir() and not i.flag_bits&1 and stat.S_IFMT(i.external_attr>>16)==stat.S_IFREG and (i.external_attr>>16)&0o777==0o400 for i in rows),"wrong original archive member type")
        raw=z.read("manifest.json");need(len(raw)==2794 and sha(raw)==MANIFEST,"wrong sealed producer manifest")
        m=json.loads(raw);need(m["context"]=={"attempt":1,"productTree":"57cdf5e556e3454ceb5c2c9d6fd8f4a3b752f0d3","repository":"flowforever/GitEverything","run":52519335445,"sha":"8856ae5f375749a76775d15ea72058feaffacd13","tree":"89b8026fa2e4fcdc0fb242adf8d544dc78532b1d"} and m["productionPackage"] is False and m["baselineAdmission"] is False,"wrong retained producer/source")
        need(m["files"]=={k:{"size":v[0],"sha256":v[1]} for k,v in FILES.items()},"wrong manifest file roster")
        actual,roster=runtime_context();receipt=context_matches(m,actual)
        expected=ROSTER.read_bytes();need(len(expected)==53348 and sha(expected)==ROSTER_SHA and sha(roster)==actual["dpkgRosterSha256"],"wrong prior or actual package bytes")
        need(m["tools"]["dpkgRosterSha256"]==ROSTER_SHA,"wrong sealed original package digest")
        with (out/"current-retained-package-delta.json").open("x") as f:json.dump(package_delta(expected,roster),f,sort_keys=True)
        with (out/"current-retained-runtime-context.json").open("x") as f:json.dump(receipt,f,sort_keys=True)
        need(receipt["qualified"],"actual retained runtime changed")
        for name in ("gitdesktop","tauri-driver"):
            count,digest=FILES[name];data=z.read(name);need(len(data)==count and sha(data)==digest and data[:6]==b"\x7fELF\x02\x01" and data[18:20]==b"\x3e\x00","wrong retained executable")
            with (root/name).open("xb") as f:f.write(data)
            (root/name).chmod(0o500);held(root/name,count,digest)
        config=z.read("test-config.json");count,digest=FILES["test-config.json"];need(len(config)==count and sha(config)==digest,"wrong fixed original profile-neutral test config")
    # Existing proven exact owned launch observer consumes this pinned digest.
    with (root/"shadow-binary.sha256").open("x") as f:f.write(APP+"\n")
    held(archive,SIZE,ARCHIVE)
    return {"artifactId":18145295730,"archiveSha256":ARCHIVE,"manifestSha256":MANIFEST,"appSha256":APP,"retainedDriverSha256":DRIVER,"stageOnly":True,"nativeLaunch":False,"caseAdmission":False}
