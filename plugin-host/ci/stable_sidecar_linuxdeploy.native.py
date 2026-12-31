#!/usr/bin/env python3
"""Native, non-admitting AppDir qualification against the exact pinned
linuxdeploy. No App build, signing, package execution or release authority.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

import stable_user_worker_package as stable

PIN="36a2d7e274d12e1050d0e9ecfe11d339ed54720b2bec464c286d53f8b07f5c62"
NAME="linuxdeploy-07333c6-x86_64.AppImage"

def run(argv,cwd):
    proc=subprocess.run([str(x) for x in argv],cwd=cwd,check=True,capture_output=True,text=True,timeout=120)
    return proc.stdout+"\n"+proc.stderr

def main():
    stable.static.check_env(os.environ)
    stable.require(os.environ.get("GD_LINUXDEPLOY_PIN")==NAME,"wrong pinned linuxdeploy identity")
    cache=Path(os.environ.get("XDG_CACHE_HOME",Path.home()/".cache"))/"tauri"
    original=stable.stage.regular(cache/NAME)
    stable.require(stable.static.sha(original)==PIN,"wrong pinned native bundler bytes")
    with tempfile.TemporaryDirectory(prefix="ge-static-sidecar-qualify-",dir=os.environ["RUNNER_TEMP"]) as d:
        temp=Path(d).resolve(strict=True)
        stable.stage_sidecar(temp)
        before=stable.verify_sidecar(temp)
        appdir=temp/"AppDir"
        resources=appdir/"usr/lib/GitEverything"
        payload=resources/stable.SIDECAR_RESOURCE
        payload.mkdir(parents=True)
        for rel in stable.SIDECAR_PATHS:
            shutil.copy2(stable.sidecar_payload(temp)/rel,payload/rel)
        stable.inspect_sidecar(resources,temp,before)
        tool=temp/NAME
        shutil.copy2(original,tool)
        stable.require(stable.static.sha(tool)==PIN,"native bundler copy differs")
        run([tool,"--appimage-extract"],temp)
        log=run([temp/"squashfs-root/AppRun","--appdir",appdir,"--deploy-deps-only",
                 payload/stable.SIDECAR_NAME,"--verbosity=0"],temp)
        stable.require("Not setting rpath in statically-linked file:" in log,"native bundler did not identify static Sidecar")
        stable.inspect_sidecar(resources,temp,before)
        stable.require(stable.static.sha(original)==PIN,"native bundler cache changed")
        # Negative mutation remains rejected; the sealed manifest is never updated.
        with (payload/stable.SIDECAR_NAME).open("ab") as f: f.write(b"changed")
        try: stable.inspect_sidecar(resources,temp,before)
        except ValueError: pass
        else: raise ValueError("modified Sidecar accepted")
        print(json.dumps({"scope":"native-sidecar-pinned-linuxdeploy-appdir-only","linuxdeploySha256":PIN,
                          "binarySha256":before["binarySha256"],"binaryBytes":before["binaryBytes"],
                          "manifestSha256":before["manifestSha256"],"exactAppDirBytesPreserved":True,
                          "mutatedBytesRejected":True,"packageInclusionVerified":False,
                          "executionAuthorized":False,"protectedTrust":False},sort_keys=True))

if __name__=="__main__": main()
