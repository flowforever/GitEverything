"""Exact #380 normal Linux seal, reader only. No stage, launch, fetch, build or admission."""
import hashlib, json, os, stat, zipfile
from pathlib import Path
OUTER_SIZE=31397770
OUTER_SHA="af653fd0057bd034ed9686a2b4fcfb8de3e8c4ce35f09f6a1b081e2d736631a7"
MANIFEST_SHA="c209bb8569cb66e989f79e4f085007b6dc0deaa067edc2842360628d6722c308"
EXPECTED=json.loads(r'''{"build":{"cargoLock":"3deac46d3a005b2b162f00722456e39ba26d6f415091aa84323d8a11ec1ba5c5","configSha256":"051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c","driverRegistration":"tauri-driver v2.1.0:\n    tauri-driver","flavor":"Linux x64 profile-neutral Native no-bundle","pnpmLock":"746c57aa5ecd15ed5bef66f3ce080e789049057fa3b0198bad3df6786f509a15"},"files":{"gitdesktop":{"sha256":"8775814f664db67a238f583ad37c7e7b28ed77008d4de4e49b0d6c77cf5b5643","size":100942640},"tauri-driver":{"sha256":"1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5","size":2379664},"test-config.json":{"sha256":"051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c","size":193}},"historicalAdmission":false,"productionPackage":false,"runtime":{"cargo":"cargo 1.101.0 (6b5fa4792 2026-12-16)","cargoSha256":"94932ba64f36893d35c9045b92e0e2412dd99f2d088af9398e5e44bbb347278b","dpkgRosterSha256":"b133a57fc05f3a9f4e93ac9ec797a50f75072690ac4c6e2554ec3a2d48898156","imageOS":"ubuntu24","imageVersion":"20261129.29.1","node":"v24.22.3","osReleaseSha256":"87458b3b1f1ca0e5c693ade771de7007c3783bdc692fa6b39eb6414bf2af2763","pnpm":"11.18.0","rustc":"rustc 1.101.0 (4fe83d837 2026-12-22)\nbinary: rustc\ncommit-hash: 4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25\ncommit-date: 2026-12-22\nhost: x86_64-unknown-linux-gnu\nrelease: 1.101.0\nLLVM version: 23.1.8","rustcSha256":"f7e796f38a878f4be6f05a8cea03f77e5eee535c0a0746589d6f93d1a534526b","webkitDriverSha256":"18f4fcab95f3c59e53296614e863677b3f9ba67783365ac27bd9ea99cc3378c6"},"schemaVersion":1,"source":{"attempt":1,"base":"e8bbc5c983421d96f52da8076fc903ea77e4402c","prHead":"47b85579cc170c0932b02409cdd92df1eb5ddd08","prNumber":380,"productFixTree":"0145f2598e7d4ed070bbf3323fba34459c7ed897","repository":"flowforever/GitEverything","run":52659722116,"sourceSha":"70072f20e7290b45b2196c8e273547212b9d658d","sourceTree":"21eaf800770ddc2695283ce17c9cd9e896dc22cf"}}''')
MAX_MANIFEST=65536
NAMES={"manifest.json","gitdesktop","tauri-driver","test-config.json"}
CONFIG=b'{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}\n'
def need(ok,reason):
    if not ok: raise ValueError(reason)
def sha(b):return hashlib.sha256(b).hexdigest()
def pairs(rows):
    result={}
    for key,value in rows:
        need(key not in result,"duplicate manifest key")
        result[key]=value
    return result
def verify_manifest(raw):
    need(type(raw) is bytes and 0<len(raw)<=MAX_MANIFEST and sha(raw)==MANIFEST_SHA,"wrong exact normal producer manifest bytes")
    parsed=json.loads(raw.decode("utf-8"),object_pairs_hook=pairs)
    need(type(parsed) is dict and parsed==EXPECTED and parsed["productionPackage"] is False and parsed["historicalAdmission"] is False,"wrong exact normal manifest/schema; quarantine forbidden")
    need(type(parsed["schemaVersion"]) is int and parsed["schemaVersion"]==1 and type(parsed["source"]["attempt"]) is int and parsed["source"]["attempt"]==1,"wrong manifest integer schema/context")
    need(len(parsed["runtime"])==11 and parsed["build"]["driverRegistration"]=="tauri-driver v2.1.0:\n    tauri-driver","wrong exact runtime or driver registration")
    need(sha(CONFIG)==parsed["build"]["configSha256"],"wrong fixed neutral config")
    return parsed
def identity(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def compare_runtime(actual):
    expected=EXPECTED["runtime"]
    need(type(actual) is dict and set(actual)==set(expected),"wrong exact runtime field roster")
    mismatch=[key for key in sorted(expected) if type(actual[key]) is not str or actual[key]!=expected[key]]
    return {"qualified":not mismatch,"mismatchedFields":mismatch,"fields":{key:{"matches":key not in mismatch,"expected":expected[key],"actual":actual[key] if type(actual[key]) is str else None} for key in sorted(expected)},"artifactId":18204081796,"nativeLaunch":False,"caseAdmission":False}
def compare_current_runtime(actual,setup):
    # Exact current-host setup is bound to the authenticated producer, but
    # its dpkg bytes describe this observed runner, not the original host.
    need(type(setup) is dict and setup.get("qualificationScope")=="observed-current-host" and setup.get("producerRuntimeEquivalent") is False and setup.get("producerJob")==162964867330 and setup.get("producerLogSha256")=="52f0fb507974e3f76e412e0fbc2a5852e1f519c9422352114757ad498e74dd88" and setup.get("producerDpkgSha256")==EXPECTED["runtime"]["dpkgRosterSha256"] and setup.get("setupOnly") is True and setup.get("qualifiedCurrentHostSetup") is True and setup.get("nativeLaunch") is False and setup.get("caseAdmission") is False,"wrong explicit current-host setup receipt")
    import re
    digest=setup.get("finalDpkgSha256")
    need(type(digest) is str and re.fullmatch(r"[0-9a-f]{64}",digest) and setup.get("predictedDpkgSha256")==setup.get("expectedDpkgSha256")==digest,"wrong exact observed current host final roster receipt")
    expected={**EXPECTED["runtime"],"dpkgRosterSha256":digest}
    need(type(actual) is dict and set(actual)==set(expected),"wrong exact current runtime field roster")
    mismatch=[key for key in sorted(expected) if type(actual[key]) is not str or actual[key]!=expected[key]]
    return {"qualified":not mismatch,"mismatchedFields":mismatch,"fields":{key:{"matches":key not in mismatch,"expected":expected[key],"actual":actual[key] if type(actual[key]) is str else None} for key in sorted(expected)},"artifactId":18204081796,"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"nativeLaunch":False,"caseAdmission":False}

def rows(z):
    members=z.infolist()
    need(len(members)==4 and {i.filename for i in members}==NAMES,"wrong exact ZIP names/count")
    for i in members:
        need(not i.is_dir() and not i.flag_bits&1 and i.create_system==3 and stat.S_IFMT(i.external_attr>>16)==stat.S_IFREG and stat.S_IMODE(i.external_attr>>16)==0o400,"wrong normal seal ZIP member type/mode")
        need(i.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED) and i.file_size>0,"unsupported ZIP member encoding/size")
        if i.filename=="manifest.json":need(i.file_size<=MAX_MANIFEST,"manifest too large")
        else:need(i.file_size==EXPECTED["files"][i.filename]["size"],"wrong pinned member size")
    return members
def streamcheck(z,name):
    pin=EXPECTED["files"][name];h=hashlib.sha256();count=0;first=b"";config=b""
    with z.open(name,"r") as f:
        while True:
            b=f.read(1024*1024)
            if not b:break
            if not first:first=b[:20]
            h.update(b);count+=len(b)
            need(count<=pin["size"],"oversize decompressed member")
            if name=="test-config.json":config+=b
    need(count==pin["size"] and h.hexdigest()==pin["sha256"],"wrong member SHA/size or CRC")
    if name=="test-config.json":need(config==CONFIG,"wrong exact config bytes")
    else:need(first[:6]==b"\x7fELF\x02\x01" and first[18:20]==b"\x3e\x00","wrong exact Linux x64 ELF")
def verify_normal_archive(path):
    """Use only after exact original API and upload binding independently authenticated. Does not grant launch authority."""
    path=Path(path)
    need(path.is_absolute() and path.resolve(strict=True)==path,"unsafe archive path")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        before=os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and before.st_uid==os.getuid() and before.st_nlink==1 and stat.S_IMODE(before.st_mode)==0o400 and before.st_size==OUTER_SIZE,"wrong exact held archive")
        with os.fdopen(fd,"rb",closefd=False) as f:
            need(hashlib.file_digest(f,"sha256").hexdigest()==OUTER_SHA,"wrong sealed outer ZIP digest")
            f.seek(0)
            with zipfile.ZipFile(f) as z:
                rows(z);verify_manifest(z.read("manifest.json"))
                for name in ("gitdesktop","tauri-driver","test-config.json"):streamcheck(z,name)
        need(identity(before)==identity(os.fstat(fd))==identity(path.lstat()),"held outer archive changed")
    finally:os.close(fd)
    return {"artifactId":18204081796,"outerSha256":OUTER_SHA,"manifestSha256":MANIFEST_SHA,"crcMembers":4,"nativeLaunch":False,"caseAdmission":False,"productionPackage":False,"historicalAdmission":False}

def verify_host(root):
    e=os.environ
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","not exact hosted Linux x64")
    need(e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong canonical repository/attempt")
    # Caller independently pins its own exact narrower event/ref/head/tree/row; common module grants no workflow authority.
    need(e.get("GITHUB_EVENT_NAME") in ("pull_request","workflow_dispatch"),"unexpected common consumer event")
    forbid=("GH_TOKEN","GITHUB_TOKEN","GITHUB_AUTH_TOKEN","GH_ENTERPRISE_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")
    need(not any(e.get(k) for k in forbid),"ambient authentication/signing refused")
    temp=Path(e["RUNNER_TEMP"]).resolve(strict=True)
    root=Path(root)
    need(root.is_absolute() and root.resolve(strict=True)==root and root.parent==temp,"wrong canonical private stage root")
    st=root.lstat()
    need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700,"wrong stage root owner/mode")
    return root,temp,identity(st)
def system_digest(path):
    p=Path(path).resolve(strict=True); fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        before=os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and 0<before.st_size<=256*1024*1024,"wrong bounded system file")
        with os.fdopen(fd,"rb",closefd=False) as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
        need(identity(before)==identity(os.fstat(fd))==identity(p.lstat()),"system file changed")
    finally:os.close(fd)
    return digest
def observe_runtime():
    # Exact producer field semantics. No installation or compilation.
    import subprocess, shutil
    def command(*a):
        need(shutil.which(a[0]) is not None,"missing required pre-existing runtime command")
        return subprocess.check_output(a,timeout=30)
    def txt(*a): return command(*a).decode("utf-8").strip()
    return {"rustc":txt("rustc","-Vv"),"cargo":txt("cargo","-V"),"rustcSha256":system_digest(txt("rustup","which","rustc")),"cargoSha256":system_digest(txt("rustup","which","cargo")),"node":txt("node","--version"),"pnpm":txt("pnpm","--version"),"webkitDriverSha256":system_digest("/usr/bin/WebKitWebDriver"),"osReleaseSha256":system_digest("/etc/os-release"),"dpkgRosterSha256":sha(command("dpkg-query","-W","-f=${Package}:${Architecture}=${Version}\\n")),"imageOS":os.environ["ImageOS"],"imageVersion":os.environ["ImageVersion"]}
def verify_build_inputs(source_root):
    root=Path(source_root)
    need(root.is_absolute() and root.resolve(strict=True)==root,"wrong canonical source root")
    for rel,field in (("src-tauri/Cargo.lock","cargoLock"),("pnpm-lock.yaml","pnpmLock")):
        p=root/rel
        need(p.resolve(strict=True)==p and system_digest(p)==EXPECTED["build"][field],"wrong exact producer lock bytes")
    return {"cargoLock":EXPECTED["build"]["cargoLock"],"pnpmLock":EXPECTED["build"]["pnpmLock"],"buildInputsOnly":True,"nativeLaunch":False}
def held_stage_file(path,name):
    pin=EXPECTED["files"][name];mode=0o0400 if name=="test-config.json" else 0o0500
    need(path.resolve(strict=True)==path,"wrong exact canonical staged file")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        before=os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and before.st_uid==os.getuid() and before.st_nlink==1 and stat.S_IMODE(before.st_mode)==mode and before.st_size==pin["size"],"wrong retained file owner/size/mode")
        with os.fdopen(fd,"rb",closefd=False) as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
        need(digest==pin["sha256"] and identity(before)==identity(os.fstat(fd))==identity(path.lstat()),"staged bytes/identity changed")
    finally:os.close(fd)
    return {"sha256":digest,"size":before.st_size,"mode":format(mode,"04o"),"device":before.st_dev,"inode":before.st_ino,"ctimeNs":before.st_ctime_ns,"mtimeNs":before.st_mtime_ns}
def assert_staged(root):
    root,temp,root_id=verify_host(root)
    result={name:held_stage_file(root/name,name) for name in sorted(EXPECTED["files"])}
    # The root may receive other fixture files later; direct identity and mode remain mandatory, not brittle directory timestamps.
    need(identity(root.lstat())[:5]==root_id[:5],"stage root identity changed")
    return result
def private_receipt(path,receipt):
    path=Path(path)
    need(path.parent.is_absolute() and path.parent.resolve(strict=True)==path.parent,"wrong private receipt parent")
    st=path.parent.lstat()
    need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700,"wrong receipt parent owner/mode")
    raw=(json.dumps(receipt,sort_keys=True,separators=(",",":"))+"\n").encode()
    parent_fd=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        need(identity(os.fstat(parent_fd))==identity(st),"receipt parent changed before write")
        fd=os.open(path.name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=parent_fd)
        with os.fdopen(fd,"wb") as f:f.write(raw)
        need(identity(os.fstat(parent_fd))[:5]==identity(path.parent.lstat())[:5]==identity(st)[:5],"receipt parent changed")
    finally:os.close(parent_fd)
def stage_current_host_archive(archive,root,runtime_receipt,setup):
    """Caller separately verifies exact API/upload, source and its row. Common module cannot grant native launch authority."""
    root,temp,root_id=verify_host(root);archive=Path(archive);runtime_receipt=Path(runtime_receipt)
    need(archive==temp/"ge-current-native-normal-retained.zip","wrong sole fixed retained artifact path")
    need(runtime_receipt.parent.parent==temp and runtime_receipt.parent!=root and runtime_receipt.name=="current-normal-retained-runtime.json","wrong independent receipt path")
    for n in EXPECTED["files"]:need(not os.path.lexists(root/n),"staged destination already exists")
    first=compare_current_runtime(observe_runtime(),setup)
    # Record exact runtime mismatch before any copied bytes or App launch. No guessed dpkg roster or host retry.
    private_receipt(runtime_receipt,first)
    need(first["qualified"],"actual retained runtime differs; no App or fallback")
    proof=verify_normal_archive(archive)
    rootfd=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        need(identity(os.fstat(rootfd))==root_id,"stage root changed before copy")
        fd=os.open(archive,os.O_RDONLY|os.O_NOFOLLOW)
    except BaseException:
        os.close(rootfd);raise
    try:
        before=os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and before.st_uid==os.getuid() and before.st_nlink==1 and stat.S_IMODE(before.st_mode)==0o400 and before.st_size==OUTER_SIZE and identity(before)==identity(archive.lstat()),"wrong held archive before stage")
        with os.fdopen(fd,"rb",closefd=False) as f:
            need(hashlib.file_digest(f,"sha256").hexdigest()==OUTER_SHA,"outer archive changed before staged copy")
            f.seek(0)
            with zipfile.ZipFile(f) as z:
                rows(z);verify_manifest(z.read("manifest.json"))
                for name in ("gitdesktop","tauri-driver","test-config.json"):
                    pin=EXPECTED["files"][name];mode=0o0400 if name=="test-config.json" else 0o0500
                    h=hashlib.sha256();count=0
                    need(identity(os.fstat(rootfd))[:5]==identity(root.lstat())[:5]==root_id[:5],"stage root replaced")
                    ofd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode,dir_fd=rootfd)
                    with os.fdopen(ofd,"wb") as target,z.open(name,"r") as src:
                        while True:
                            b=src.read(1024*1024)
                            if not b:break
                            h.update(b);count+=len(b)
                            need(count<=pin["size"],"oversize member during private copy")
                            target.write(b)
                    need(count==pin["size"] and h.hexdigest()==pin["sha256"],"bad copy digest/size/CRC")
                    held_stage_file(root/name,name)
        need(identity(before)==identity(os.fstat(fd))==identity(archive.lstat()),"archive changed during copy")
        need(identity(os.fstat(rootfd))[:5]==identity(root.lstat())[:5]==root_id[:5],"stage root replaced after copy")
    finally:os.close(fd);os.close(rootfd)
    need(compare_current_runtime(observe_runtime(),setup)["qualified"],"actual runtime changed during stage")
    files=assert_staged(root)
    return {**proof,"files":files,"stageOnly":True,"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"nativeLaunch":False,"caseAdmission":False}
