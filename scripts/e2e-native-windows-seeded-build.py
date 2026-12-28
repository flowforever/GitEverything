"""Distinct test-only producer; never changes or reinterprets historical desktop pins."""
import importlib.util,json,os,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("desktop",HERE/"e2e-native-frozen-desktop.py")
desktop=importlib.util.module_from_spec(spec);spec.loader.exec_module(desktop)
VARIANT="windows-seeded-profile-v1"
PLAN=HERE.parent/"test/e2e/native/frozen-windows-seeded-build-pin.json"
BASE=desktop.overlay.expected_contents
DEFAULT_GUARD='        assert!(std::fs::read_dir(&profile).expect("fixture profile read").next().is_none());'
def contents(source):
    result=BASE(source)
    lib="src-tauri/src/lib.rs";cargo="src-tauri/Cargo.toml"
    block=(HERE.parent/"test/e2e/native/windows-seeded-profile-guard.rs").read_text()
    # Original default guard remains exact in Windows ordinary reusable overlay.
    # Distinct binary supports only the explicit seeded mode, no default/fallback.
    result[lib]=desktop.overlay.one(result[lib],DEFAULT_GUARD,block)
    result[cargo]=desktop.overlay.one(result[cargo],'  "Win32_System_JobObjects",','  "Win32_System_JobObjects",\n  "Win32_Storage_FileSystem",')
    return result
def plan():
    v=json.loads(PLAN.read_text())
    desktop.require(set(v)=={"schemaVersion","variant","windows"} and v["schemaVersion"]==1 and v["variant"]==VARIANT,"wrong seeded variant plan")
    row=v["windows"]
    if row.get("mode")=="produce-once":desktop.require(set(row)=={"mode"},"unpinned new producer")
    else:
        desktop.require(set(row)=={"mode","run","attempt","source","tree","jobId","artifactId","sha256","size","manifestSha256","binarySha256"} and row["mode"]=="reuse","wrong separate immutable pin")
        desktop.require(all(type(row[k]) is int and row[k]>0 for k in ("run","attempt","jobId","artifactId","size")) and row["size"]<desktop.old.MAX_BUILD,"wrong pin ids")
        desktop.require(all(desktop.old.HEX40.fullmatch(row[k]) for k in ("source","tree")) and all(desktop.old.HEX64.fullmatch(row[k]) for k in ("sha256","manifestSha256","binarySha256")),"wrong pin hash")
    return v
def activate():
    desktop.require(os.environ.get("GE_WIN_SEEDED_PROFILE_VARIANT")==VARIANT and os.environ.get("RUNNER_OS")=="Windows","wrong variant/OS")
    desktop.overlay.expected_contents=contents
    desktop.read_plan=plan
    desktop.job_name=lambda p:"NON-ADMISSION frozen Windows seeded-profile producer"
    desktop.artifact_name=lambda p,ctx:f'nonadmission-frozen-windows-seeded-build-{ctx["run"]}-attempt-{ctx["attempt"]}'
    desktop.mode_orig=desktop.mode
    # Historical scope preserved for common consumer verification, while exact job,
    # independent artifact name, overlay hashes and separate pin bind the variant.
    desktop.require(os.environ.get("GE_WIN_NATIVE_BUILD_ONCE")=="true","wrong build-once mode")
def main():
    op=sys.argv[1];activate()
    if op=="first-build-guard":desktop.first_build_guard("windows")
    elif op in {"prepare","finalize"}:getattr(desktop,op)("windows",*(Path(p).resolve() for p in sys.argv[2:]))
    elif op=="fetch":desktop.authenticate("windows",Path(sys.argv[2]).resolve())
    elif op=="stage":desktop.stage("windows",*(Path(p).resolve() for p in sys.argv[2:]))
    else:raise ValueError("unknown seeded producer operation")
if __name__=="__main__":main()
