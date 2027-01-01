#!/usr/bin/env python3
"""Disposable Mac PR DMG: mint from already-built signed app, no second Cargo build.

Not the stable publication packaging recipe, not an updater install or notarization
claim. The existing caller still signs/version-verifies and seals the final DMG
with the original ephemeral key; never place that key in the staging folder.
"""
import hashlib
import json
import os
import pathlib
import plistlib
import re
import stat
import subprocess
import sys
import time

APP = "GitEverything.app"
VERSION = "0.15.112"
IDENTIFIER = "io.github.flowforever.gitdesktop"
NAME = "GitEverything_0.15.112_universal.dmg"
DEVICE = re.compile(r"/dev/disk[0-9]+(?:s[0-9]+)*")

def require(condition, message):
    if not condition:
        raise ValueError(message)

def call(*args, timeout=180):
    return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=timeout).stdout

def file_sha(path):
    h = hashlib.sha256()
    with pathlib.Path(path).open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""):
            h.update(block)
    return h.hexdigest()

def tree_digest(app):
    """Regular bytes, permissions and exact symlink targets; no following links."""
    app=pathlib.Path(app)
    require(app.is_dir() and not app.is_symlink(),"Expected actual app directory")
    rows=[]
    for root,dirs,files in os.walk(app, followlinks=False):
        for name in dirs+files:
            p=pathlib.Path(root)/name
            s=p.lstat()
            rel=p.relative_to(app).as_posix()
            if stat.S_ISLNK(s.st_mode):
                rows.append([rel,"link",os.readlink(p)])
            elif stat.S_ISREG(s.st_mode):
                rows.append([rel,"file",stat.S_IMODE(s.st_mode),s.st_size,file_sha(p)])
            elif stat.S_ISDIR(s.st_mode):
                rows.append([rel,"dir",stat.S_IMODE(s.st_mode)])
            else:
                raise ValueError(f"Unexpected app filesystem object: {rel}")
    require(rows,"Empty bundle")
    return hashlib.sha256(json.dumps(sorted(rows),separators=(",",":"),ensure_ascii=True).encode()).hexdigest()

def verify_app(app):
    app=pathlib.Path(app)
    require(app.name==APP and app.is_dir() and not app.is_symlink(),"Wrong app bundle name or type")
    plist=app/"Contents/Info.plist"
    executable=app/"Contents/MacOS/gitdesktop-flowforever"
    require(plist.is_file() and not plist.is_symlink() and executable.is_file() and not executable.is_symlink(),"Missing app inputs")
    info=plistlib.loads(plist.read_bytes())
    require(info["CFBundleShortVersionString"]==VERSION and info["CFBundleIdentifier"]==IDENTIFIER
            and info["CFBundleExecutable"]==executable.name,"Wrong app identifier/version/executable")
    call("/usr/bin/lipo",str(executable),"-verify_arch","x86_64","arm64")
    call("/usr/bin/codesign","--verify","--deep","--strict",str(app))
    return tree_digest(app)

def mount_device(entities,mount):
    """Require exactly one owned mountpoint and valid attached device."""
    found=[x.get("dev-entry") for x in entities
           if isinstance(x.get("mount-point"),str) and pathlib.Path(x["mount-point"]).resolve()==mount]
    require(len(found)==1 and isinstance(found[0],str) and DEVICE.fullmatch(found[0]),"Wrong or ambiguous owned mount")
    return found[0]

def owned_mount(info,image,mount):
    """Only exact known image + exact private mountpoint, never a guessed disk."""
    matches=[x for x in info.get("images",[]) if isinstance(x.get("image-path"),str)
             and pathlib.Path(x["image-path"]).resolve()==image]
    if not matches:
        require(not any(isinstance(e.get("mount-point"),str) and pathlib.Path(e["mount-point"]).resolve()==mount
                        for x in info.get("images",[]) for e in x.get("system-entities",[])),"Mountpoint reassigned")
        return None
    require(len(matches)==1,"Ambiguous image identity")
    return mount_device(matches[0].get("system-entities",[]),mount)

def cleanup_mount_state(info,image,mount,expected_device,known_devices):
    """Strictly identify the owned image before detach; poll its post-detach state.

    hdiutil info may temporarily retain an image with no mount-point. Never
    infer ownership from a missing mount or attempt detach on a guessed device.
    Only the device roster from an earlier verified exact mount is eligible
    for post-detach polling; an empty stale record is not a live attachment.
    """
    require(isinstance(info,dict) and isinstance(info.get("images"),list),"Malformed image info")
    require(expected_device is None or isinstance(expected_device,str) and DEVICE.fullmatch(expected_device),"Invalid expected device")
    protected=set(known_devices or ())
    if expected_device is not None:
        protected.add(expected_device)
    matches=[]
    foreign_devices=set()
    for row in info["images"]:
        require(isinstance(row,dict) and isinstance(row.get("system-entities"),list),"Malformed image entities")
        entities=row["system-entities"]
        require(all(isinstance(e,dict) for e in entities),"Malformed image entity")
        if isinstance(row.get("image-path"),str) and pathlib.Path(row["image-path"]).resolve()==image:
            matches.append(entities)
        else:
            for entity in entities:
                point=entity.get("mount-point")
                require(not (isinstance(point,str) and point and pathlib.Path(point).resolve()==mount),"Mountpoint reassigned")
                dev=entity.get("dev-entry")
                require(not (isinstance(dev,str) and dev in protected),"Owned device reassigned")
                if isinstance(dev,str):
                    foreign_devices.add(dev)
    if not matches:
        return "detached",None,known_devices
    require(len(matches)==1,"Ambiguous image identity")
    entities=matches[0]
    devices=set()
    points=[]
    for entity in entities:
        dev=entity.get("dev-entry")
        if dev is not None:
            require(isinstance(dev,str) and DEVICE.fullmatch(dev) and dev not in devices,"Ambiguous owned device roster")
            devices.add(dev)
        point=entity.get("mount-point")
        if point is not None and point!="":
            require(isinstance(point,str),"Malformed owned mountpoint")
            points.append(pathlib.Path(point).resolve())
    require(devices.isdisjoint(foreign_devices),"Ambiguous image device ownership")
    if known_devices is not None:
        require(devices.issubset(known_devices),"Owned image device roster changed")
    if points:
        require(points==[mount],"Wrong or ambiguous owned mount")
        device=mount_device(entities,mount)
        require(expected_device is None or device==expected_device,"Owned mount device changed")
        require(device in devices,"Owned mount device absent from roster")
        return "mounted",device,frozenset(devices) if known_devices is None else known_devices
    require(expected_device is not None and known_devices is not None,"Unqualified unmounted image before detach")
    # An exact image with still-attached known devices is transitional, not
    # detached. Wait for them to disappear; there is no verified mount to eject.
    return ("unmounted" if devices else "detached"),None,known_devices

def detach_owned(image,mount,expected_device=None,query=None,detach=None,sleep=time.sleep):
    """Bounded cleanup of our exact private mount only; no force/device guess."""
    if query is None:
        query=lambda:plistlib.loads(call("/usr/bin/hdiutil","info","-plist"))
    if detach is None:
        detach=lambda:call("/usr/bin/hdiutil","detach",str(mount),timeout=30)
    known_devices=None
    def complete():
        require(not os.path.ismount(mount),"Private mount remains mounted despite image info")
        # Even when info has dropped the image/entities, a surviving owned
        # device node is not proof of a clean detach. Poll, never eject it.
        devices=set(known_devices or ())
        if expected_device is not None:
            devices.add(expected_device)
        return not any(os.path.lexists(d) for d in devices)
    for attempt in range(4):
        state,device,known_devices=cleanup_mount_state(query(),image,mount,expected_device,known_devices)
        if state=="detached" and complete():
            return
        if state=="mounted":
            expected_device=device
            try:
                detach()
            except subprocess.CalledProcessError as error:
                require(b"resource busy" in (error.stderr or b"").lower(),"Unexpected detach failure")
            state,_,known_devices=cleanup_mount_state(query(),image,mount,expected_device,known_devices)
            if state=="detached" and complete():
                return
        # With no owned mountpoint, poll only. A lingering attached device
        # is never permission to pass a device name to hdiutil detach.
        if attempt<3:
            sleep(attempt+1)
    raise ValueError("Owned DMG remains attached after four attempts; refusing seal")

def canonical_child(root,child):
    root=pathlib.Path(root).resolve(strict=True)
    child=pathlib.Path(child)
    require(not child.exists() and not child.is_symlink() and child.parent.resolve(strict=True)==root,"Expected fresh direct child")
    return root/child.name

def create(app,output,work,receipt):
    require(sys.platform=="darwin" and os.environ.get("RUNNER_OS")=="macOS"
            and os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted"
            and os.environ.get("GITHUB_REPOSITORY")=="flowforever/GitEverything"
            and os.environ.get("GITHUB_REPOSITORY_ID")=="1460836179"
            and os.environ.get("GITHUB_EVENT_NAME")=="pull_request" and os.environ.get("GITHUB_JOB")=="packaged-macos",
            "Canonical disposable hosted Mac candidate only")
    root=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    work=pathlib.Path(work)
    require(not work.is_symlink() and work.resolve(strict=True).parent==root,"Wrong runner-private candidate work")
    work=work.resolve(strict=True)
    require((work/"candidate.key").is_file() and (work/"candidate.key.pub").is_file(),"Original temporary signing context missing")
    app=pathlib.Path(app)
    repo=pathlib.Path(os.environ["GITHUB_WORKSPACE"]).resolve(strict=True)
    expected_bundle=repo/"src-tauri/target/universal-apple-darwin/release/bundle"
    require(app.resolve(strict=True)==expected_bundle/"macos"/APP,"Wrong source app location")
    output=pathlib.Path(output)
    require(output.name==NAME and output.parent.resolve()==expected_bundle/"dmg" and not output.parent.is_symlink(),"Wrong candidate output location")
    require(not output.exists() and not output.is_symlink(),"Refusing preexisting candidate DMG")
    output.parent.mkdir(exist_ok=True)
    require(list(output.parent.iterdir())==[],"Refusing stale candidate bundle directory")
    output=output.resolve()
    source_digest=verify_app(app)
    stage=canonical_child(work,work/"dmg-stage")
    stage.mkdir(mode=0o700)
    # Parent stays runner-private; the volume root must not inherit umask 077.
    stage.chmod(0o755)
    staged_app=stage/APP
    call("/usr/bin/ditto","--rsrc","--extattr","--acl",str(app),str(staged_app))
    require(verify_app(staged_app)==source_digest,"Staged bundle differs")
    (stage/"Applications").symlink_to("/Applications")
    # The old Tauri Finder-driven intermediate eject is unnecessary for this
    # disposable installer test. No app build, no attach/detach of intermediate
    # writable images, no force-eject and no existing image overwrite.
    call("/usr/bin/hdiutil","create","-srcfolder",str(stage),"-volname","GitEverything",
         "-format","UDZO","-imagekey","zlib-level=6",str(output))
    require(output.is_file() and not output.is_symlink(),"DMG creation did not generate exact output")
    call("/usr/bin/hdiutil","verify",str(output))
    mount=canonical_child(work,work/"dmg-mount")
    mount.mkdir(mode=0o700)
    device=None
    try:
        attach=plistlib.loads(call("/usr/bin/hdiutil","attach",str(output),"-readonly","-nobrowse","-owners","on","-mountpoint",str(mount),"-plist"))
        device=mount_device(attach.get("system-entities",[]),mount)
        observed=owned_mount(plistlib.loads(call("/usr/bin/hdiutil","info","-plist")),output,mount)
        require(observed==device,"Attached image identity differs")
        require({p.name for p in mount.iterdir()}=={APP,"Applications"},"Wrong disposable installer root roster")
        require((mount/"Applications").is_symlink() and os.readlink(mount/"Applications")=="/Applications","Wrong Applications link")
        require(verify_app(mount/APP)==source_digest,"Mounted bundle differs from original signed app")
    finally:
        detach_owned(output,mount,device)
    mount.rmdir()
    # Reverify image after read-only inspection; caller will version-sign exact
    # bytes and existing seal command independently verifies detached signature.
    call("/usr/bin/hdiutil","verify",str(output))
    with pathlib.Path(receipt).open("x",encoding="utf-8") as f:
        json.dump({"schemaVersion":1,"scope":"disposable-pr-candidate-dmg-no-stable-layout-claim",
          "recipe":"one-signed-tauri-app-direct-read-only-dmg-v1","sourceSha":os.environ["GITHUB_SHA"],
          "runId":os.environ["GITHUB_RUN_ID"],"attempt":os.environ["GITHUB_RUN_ATTEMPT"],
          "sourceReceiptSha256":file_sha(work/"source.json"),"configSha256":file_sha(work/"config.json"),
          "appTreeSha256":source_digest,"dmgSha256":file_sha(output),"dmgBytes":output.stat().st_size,
          "appBuildReusedWithinJob":True,"mountedAppVerified":True,"ownedMountDetached":True,
          "releaseVerified":False,"caseAdmitted":False},f,indent=2)

if __name__=="__main__":
    require(len(sys.argv)==5,"Usage: APP OUTPUT WORK RECEIPT")
    try:
        create(*sys.argv[1:])
    except subprocess.CalledProcessError as e:
        print((e.stderr or b"").decode(errors="replace"),file=sys.stderr)
        raise
