"""Fetch only pinned public CLI packages before the isolated signed-app run."""
import hashlib,json,os,pathlib,subprocess

def require(ok,message):
    if not ok: raise ValueError(message)

def verify_file(path,expected_bytes,expected_sha):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size==expected_bytes,"wrong pinned file size/type")
    with path.open("rb") as f: actual=hashlib.file_digest(f,"sha256").hexdigest()
    require(actual==expected_sha,"wrong pinned file digest")
    return actual

def main():
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted","not isolated hosted setup")
    source=pathlib.Path(__file__).resolve().parent.parent
    pins=json.loads((source/"test/e2e/forge/cli-pins.json").read_text())
    require(pins["schemaVersion"]==1 and pins["platform"]=="linux-amd64","wrong CLI pin platform")
    temp=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    root=temp/"ge-signed-forge-input";root.mkdir(mode=0o700)
    dest=root/"bin";dest.mkdir(mode=0o700)
    evidence=pathlib.Path(os.environ["GE_E2E_OUTPUT_DIR"]).resolve(strict=True)
    require(evidence==temp/"ge-packaged-linux-evidence","wrong output")
    proof={}
    for tool,origin in (("gh","https://github.com/cli/cli/releases/download/"),("glab","https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/packages/generic/glab/")):
        pin=pins[tool]
        require(pin["packageUrl"].startswith(origin) and pathlib.Path(pin["packageName"]).name==pin["packageName"],"wrong exact official package path")
        deb=root/pin["packageName"]
        subprocess.run(["curl","--fail","--silent","--show-error","--location","--max-redirs","5","--proto","=https","--proto-redir","=https","--max-time","180","--output",str(deb),pin["packageUrl"]],check=True)
        package_sha=verify_file(deb,pin["packageBytes"],pin["packageSha256"])
        extract=root/(tool+"-extract");extract.mkdir(mode=0o700)
        subprocess.run(["dpkg-deb","-x",str(deb),str(extract)],check=True)
        exe=extract/"usr/bin"/tool
        exe_sha=verify_file(exe,pin["bytes"],pin["sha256"])
        target=dest/tool
        target.write_bytes(exe.read_bytes());target.chmod(0o555)
        verify_file(target,pin["bytes"],pin["sha256"])
        version=subprocess.check_output([str(target),"--version"],text=True,timeout=10,env={"PATH":"/usr/bin:/bin","HOME":str(root),"LANG":"C.UTF-8"})
        require(pin["version"] in version.split(),"wrong genuine CLI version")
        proof[tool]={"version":version.splitlines()[0],"packageSha256":package_sha,"binarySha256":exe_sha,"packageBytes":pin["packageBytes"],"binaryBytes":pin["bytes"]}
    (evidence/"forge-exact-cli-input.json").write_text(json.dumps(proof,indent=2)+"\n")
if __name__=="__main__": main()
