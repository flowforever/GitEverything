"""Failure-only preservation of complete candidate stage and optional installer.
Never a delivery, install, execution, or deployment receipt. No ambient files.
"""
import hashlib, os, re, stat
from pathlib import Path
import preview_worker_package as stage
import preview_worker_resources as resources
MAX_INSTALLER=512*1024*1024
MAX_METADATA=2*1024*1024

def copy_owned(source,dest,limit):
    source=stage.regular(source);before=source.lstat()
    def identity(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
    stage.require(0<before.st_size<=limit and dest.parent.resolve(strict=True)==dest.parent and not dest.exists(),"quarantine bounds or destination")
    fd=os.open(source,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        stage.require(identity(before)==identity(os.fstat(fd)),"quarantine source changed")
        h=hashlib.sha256();remaining=before.st_size
        with dest.open("xb") as out:
            while remaining:
                chunk=os.read(fd,min(1024*1024,remaining));stage.require(bool(chunk),"quarantine source truncated")
                remaining-=len(chunk);h.update(chunk);stage.require(out.write(chunk)==len(chunk),"quarantine copy truncated")
            stage.require(os.read(fd,1)==b"" and identity(before)==identity(os.fstat(fd))==identity(source.lstat()),"quarantine source changed while held")
            out.flush();os.fsync(out.fileno())
        stage.require(stage.file_sha(dest)==h.hexdigest() and dest.stat().st_size==before.st_size,"quarantine copied bytes differ")
        return {"bytes":before.st_size,"sha256":h.hexdigest()}
    finally:os.close(fd)

def package_path(root,arch,version):
    triple=stage.TARGETS[("linux",arch)]
    extension,bundle=("AppImage","appimage") if arch=="x86_64" else ("deb","deb")
    directory=root/"src-tauri/target"/triple/"release/bundle"/bundle
    if not directory.exists():return None
    stage.require(directory.resolve(strict=True)==directory and directory.is_dir(),"quarantine package path redirected")
    files=sorted(directory.glob("*."+extension))
    if not files:return None
    stage.require(len(files)==1,"ambiguous quarantine installer output")
    p=stage.regular(files[0]);fixed={"x86_64":f"{stage.NAME}_{version}_amd64.AppImage","aarch64":f"{stage.NAME}_{version}_arm64.deb"}
    # Tauri platform bundlers may replace spaces with underscores; accept only
    # the known V5 product stem, exact source-generated version and architecture.
    stage.require(p.name in {fixed[arch],fixed[arch].replace(stage.NAME,stage.NAME.replace(" ","_"))},"foreign quarantine installer basename")
    return p

def preserve():
    source,tree,temp=stage.scope();platform,arch=stage.native_target()
    stage.require(platform=="linux" and os.environ.get("GE_PREVIEW_WORKER_NATIVE_TARGET")==stage.TARGETS[(platform,arch)],"wrong exact quarantine lane")
    stage.verify_lock(stage.ROOT)
    output=resources.stage_dir(temp,platform,arch);payload=output/"candidate-resources"
    config_path=temp/"gitdesktop-preview.json";meta_path=temp/"gitdesktop-preview-build.json"
    config=stage.exact_json(config_path);meta=stage.exact_json(meta_path)
    identity=stage.app_identity(stage.ROOT,config,meta,source,tree,platform,arch,stage.file_sha(config_path))
    attempt=stage.exact_json(output/"worker-layout-attempt.json")
    stage.require(attempt["sourceSha"]==source and attempt["sourceTree"]==tree and attempt["runId"]==int(os.environ["GITHUB_RUN_ID"]) and attempt["runAttempt"]==1 and attempt["workerTarget"]==arch+"-unknown-linux-musl" and attempt["workerLockSha256"]==stage.LOCK and attempt["deliverable"] is False and attempt["productionAuthority"] is False,"foreign layout attempt")
    if attempt["failure"] is not None:
        stage.require(not (output/"unsigned-stage-evidence.json").exists() and attempt["linuxStaticImage"]["strictStaticElfLayout"] is False and not package_path(stage.ROOT,arch,config["version"]),"failed layout cannot be completed or packaged")
        root=temp/"v5-linux-quarantine";root.mkdir(mode=0o700)
        worker=payload/"workers"/stage.fixed_name(platform,arch);files={}
        for src,name,limit in ((worker,worker.name,stage.MAX),(output/"worker-layout-attempt.json","worker-layout-attempt.json",MAX_METADATA),(output/"worker-layout.ld","worker-layout.ld",65536),(output/"normal-runtime-tree.txt","normal-runtime-tree.txt",MAX_METADATA)):
            files[name]=copy_owned(src,root/name,limit)
        stage.require(files[worker.name]["sha256"]==attempt["workerBinarySha256"] and files[worker.name]["bytes"]==attempt["workerBytes"] and files["worker-layout.ld"]["sha256"]==attempt["linuxStaticImage"]["linkerLayout"]["paddedScriptSha256"],"partial Worker proof mismatch")
        stage.require(stage.scope()[:2]==(source,tree),"quarantine source changed")
        stage.write_new(root/"QUARANTINE.json",stage.canonical({"schemaVersion":1,"scope":"failed-static-layout-quarantine-not-deliverable","sourceSha":source,"sourceTree":tree,"target":stage.TARGETS[(platform,arch)],"workerTarget":attempt["workerTarget"],"workerLockSha256":stage.LOCK,"runId":attempt["runId"],"runAttempt":1,"stageCompleted":False,"packageState":"no-installer-output","installer":None,"files":files,"deliverable":False,"packageAdmission":False,"installed":False,"workerExecuted":False,"applicationLaunched":False,"productionAuthority":False}))
        return
    proof=resources.verify_stage(output,identity,platform,arch)["proof"]
    stage.require(proof["runId"]==int(os.environ["GITHUB_RUN_ID"]) and proof["runAttempt"]==1 and proof["nativeTarget"]==arch+"-unknown-linux-musl" and proof["linuxStaticImage"]["strictStaticElfLayout"] is True,"quarantine stage proof is not exact completed static Worker")
    root=temp/"v5-linux-quarantine";root.mkdir(mode=0o700)
    files={}; worker=payload/"workers"/stage.fixed_name(platform,arch)
    for src,name,limit in ((worker,worker.name,stage.MAX),(payload/"app-identity.json","app-identity.json",MAX_METADATA),(payload/"worker-manifest.json","worker-manifest.json",MAX_METADATA),(output/"unsigned-stage-evidence.json","unsigned-stage-evidence.json",MAX_METADATA),(output/"normal-runtime-tree.txt","normal-runtime-tree.txt",MAX_METADATA),(config_path,"gitdesktop-preview.json",MAX_METADATA),(meta_path,"gitdesktop-preview-build.json",MAX_METADATA)):
        files[name]=copy_owned(src,root/name,limit)
    stage.require(files[worker.name]["sha256"]==proof["workerBinarySha256"] and files[worker.name]["bytes"]==proof["workerBytes"],"quarantine Worker proof mismatch")
    installer=None
    try:
        p=package_path(stage.ROOT,arch,config["version"])
    except (ValueError,FileNotFoundError):
        package_state="foreign-or-ambiguous-output-refused"
    else:
        package_state="no-installer-output" if p is None else "unverified-installer-bytes-preserved"
        if p is not None:
            installer=p.name;files[installer]=copy_owned(p,root/installer,MAX_INSTALLER)
    stage.require(stage.scope()[:2]==(source,tree),"quarantine source changed")
    stage.write_new(root/"QUARANTINE.json",stage.canonical({"schemaVersion":1,"scope":"failed-preview-stage-quarantine-not-deliverable","sourceSha":source,"sourceTree":tree,"target":stage.TARGETS[(platform,arch)],"workerTarget":proof["nativeTarget"],"workerLockSha256":stage.LOCK,"runId":proof["runId"],"runAttempt":proof["runAttempt"],"stageCompleted":True,"packageState":package_state,"installer":installer,"files":files,"deliverable":False,"packageAdmission":False,"installed":False,"workerExecuted":False,"applicationLaunched":False,"productionAuthority":False}))

if __name__=="__main__":preserve()
