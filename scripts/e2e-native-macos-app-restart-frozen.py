"""Narrow adapter to existing immutable Mac producer protocol, no new build."""
import importlib.util,os,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("desktop",HERE/"e2e-native-frozen-desktop.py")
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
SCENARIO="desktop-app-restart"
def activate():
    d.require(os.environ.get("GE_FROZEN_DESKTOP_SCENARIO")==SCENARIO and os.environ.get("RUNNER_OS")=="macOS","wrong exact Mac restart lane")
    pin=d.read_plan()["macos"]
    d.require(pin["mode"]=="reuse" and pin["artifactId"]==17978399962 and pin["binarySha256"]=="363ac82c61cd18391d78126a4ca773cfb1eea8ed397bb25a391906a9a0770497","wrong historical Mac binary")
    d.SCENARIOS["macos"]=(*d.SCENARIOS["macos"],SCENARIO)
if __name__=="__main__":
    activate()
    if sys.argv[1]=="fetch":d.authenticate("macos",Path(sys.argv[2]).resolve())
    elif sys.argv[1]=="stage":d.stage("macos",*(Path(p).resolve() for p in sys.argv[2:]))
    else:raise ValueError("only immutable fetch/stage; no build")
