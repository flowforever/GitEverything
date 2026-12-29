"""Dedicated exact frozen Mac consumer, no build entrypoint or prior case reuse."""
import importlib.util,os,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("desktop",HERE/"e2e-native-frozen-desktop.py")
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
BRANCH="test/e2e-native-macos-profile-concurrent"
HISTORICAL_BRANCH="test/e2e-native-functional-frozen"
SCENARIO="desktop-profile-concurrent"
PIN={"artifactId":17978399962,"attempt":1,"binarySha256":"363ac82c61cd18391d78126a4ca773cfb1eea8ed397bb25a391906a9a0770497","jobId":161141641899,"manifestSha256":"084b93e1b95b6148e9e4dd645822cf8e19323d3c68d7fbbc64a40377ee817040","mode":"reuse","run":52113413746,"sha256":"7f3015d77816b2872a819448faf13715481924f0f9d6e50742e14e4bce25c6c7","size":29110035,"source":"edf4e6300d27e44cb114235b9b1c8c244c596a01","tree":"6241a5b773eac06eed6c8af057de7a0e91a7e32b"}
def activate():
    e=os.environ
    d.require(e.get("GE_FROZEN_DESKTOP_SCENARIO")==SCENARIO and e.get("RUNNER_OS")=="macOS" and e.get("GE_MAC_PROFILE_CONCURRENT")=="1" and e.get("GITHUB_REF")=="refs/heads/"+BRANCH,"wrong exact Mac concurrent lane")
    d.require(d.read_plan()["macos"]==PIN and d.common.BRANCH==HISTORICAL_BRANCH,"wrong immutable Mac producer pin/original helper")
    old_validate=d.validate_run
    historic={k:PIN[k] for k in ("run","attempt","source","tree")}
    def validate(run,commit,ctx):
        # Only original exact previous producer is authorized under its old
        # ref. The current dedicated run always uses the new separate branch.
        if ctx==historic:
            d.common.BRANCH=HISTORICAL_BRANCH
            try: return old_validate(run,commit,ctx)
            finally:d.common.BRANCH=BRANCH
        d.require(ctx.get("run")!=PIN["run"],"mismatched historical producer identity")
        d.require(d.common.BRANCH==BRANCH,"wrong exact current branch")
        return old_validate(run,commit,ctx)
    d.validate_run=validate
    d.common.BRANCH=BRANCH;d.common.REF="refs/heads/"+BRANCH
    d.SCENARIOS["macos"]=(SCENARIO,)
if __name__=="__main__":
    activate()
    if len(sys.argv)==3 and sys.argv[1]=="fetch":d.authenticate("macos",Path(sys.argv[2]).resolve())
    elif len(sys.argv)==5 and sys.argv[1]=="stage":d.stage("macos",*(Path(p).resolve() for p in sys.argv[2:]))
    else:raise ValueError("only exact immutable fetch/stage; no build")
