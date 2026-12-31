"""Read-only native release-profile qualification, never an App resource or trust receipt."""
import json
import os
from pathlib import Path
import tempfile
import preview_worker_linux_static as static
import preview_worker_package as stage
import preview_worker_resources as custody

def main():
    root=Path(__file__).resolve().parents[2]
    stage.verify_lock(root)
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"],prefix="ge-static-worker-qualification-") as d:
        out=Path(d).resolve()
        exe,rust,graph,details=static.build(root,out,"x86_64")
        stage.require("commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea" in rust.splitlines(),"wrong exact Worker compiler revision")
        staged=out/"checked-worker"
        n,digest=stage.copy_cargo_output(exe,staged,out,details["target"],"linux")
        observed=custody.held(staged,stage.MAX)
        stage.require((n,digest)==(observed["bytes"],observed["sha256"]),"qualification copy mismatch")
        checks=[static.held(staged,out/"static-elf-inspector","x86_64",page,root,dict(os.environ)) for page in (4096,16384,65536)]
        stage.require(all(c["sha256"]==digest and c["bytes"]==n for c in checks),"qualification static stage drift")
        stage.verify_lock(root)
        print(json.dumps({"scope":"native-static-worker-qualification-only","bytes":n,"sha256":digest,"checks":checks,"executionAuthorized":False,"packageInclusionVerified":False,"protectedTrust":False},sort_keys=True))

if __name__=="__main__":main()
