"""Stage verified same-attempt bytes into the existing fresh Linux fixture."""
import hashlib
import json
import os
import pathlib
import re
import shutil
import sys
import subprocess
def require(ok,m):
    if not ok:raise ValueError(m)
def digest(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def stage(input_dir,root,out):
    env=os.environ
    temp=pathlib.Path(env["RUNNER_TEMP"]).resolve()
    require(input_dir==temp/"ge-native-shadow-build-input" and input_dir.resolve()==input_dir and not input_dir.is_symlink(),"wrong staged input")
    require(root.resolve()==root and root.parent==temp and re.fullmatch(r"ge-native-e2e\.[a-zA-Z0-9]+",root.name),"wrong disposable fixture")
    require(out.resolve()==out and out.parent==temp and out!=input_dir and out!=root,"wrong evidence root")
    verify=json.loads((input_dir/"provenance.json").read_text())
    m=json.loads((input_dir/"manifest.json").read_text())
    c=verify["context"];b=verify["builder"]
    require(c["source"]==env["GITHUB_SHA"] and c["run"]==int(env["GITHUB_RUN_ID"]) and c["attempt"]==int(env["GITHUB_RUN_ATTEMPT"]) and verify["scenario"]==env["GE_NATIVE_SCENARIO"],"wrong staged run/attempt/source")
    require(verify["tree"]==subprocess.check_output(["git","rev-parse","HEAD^{tree}"],text=True).strip() and subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()==c["source"],"wrong local checkout")
    require(m["context"]==c and m["tree"]==verify["tree"] and m["builderJobId"]==b["jobId"] and verify["consumerAbi"]==m["abi"],"wrong staged build manifest")
    for name,key in (("gitdesktop","binarySha256"),("tauri-driver","driverSha256"),("test-config.json","configSha256"),("manifest.json","manifestSha256")):
        p=input_dir/name
        require(p.resolve()==p and p.is_file() and digest(p)==b[key],"staged build digest changed")
    target=root/"gitdesktop"
    require(not target.exists() and not target.is_symlink(),"fixture binary already exists")
    shutil.copyfile(input_dir/"gitdesktop",target);target.chmod(0o500)
    require(digest(target)==b["binarySha256"],"fixture copy digest mismatch")
    (root/"shadow-binary.sha256").write_text(b["binarySha256"]+"\n")
    driver=pathlib.Path.home()/".cargo/bin/tauri-driver"
    driver.parent.mkdir(parents=True,exist_ok=True)
    require(driver.parent.resolve()==driver.parent and not driver.exists() and not driver.is_symlink(),"preexisting driver refused")
    shutil.copyfile(input_dir/"tauri-driver",driver);driver.chmod(0o500)
    require(digest(driver)==b["driverSha256"],"fixture driver copy digest mismatch")
    require(shutil.which("tauri-driver")==str(driver),"wrong actual driver on PATH")
    for n in ("provenance.json","manifest.json","test-config.json"):
        shutil.copyfile(input_dir/n,out/("shadow-build-"+n))
if __name__=="__main__":stage(*(pathlib.Path(x) for x in sys.argv[1:]))
