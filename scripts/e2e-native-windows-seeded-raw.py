"""Strict same-run seeded native receipt; original raw profile oracle unchanged."""
import json,os,re,runpy,sys,hashlib
from pathlib import Path
HERE=Path(__file__).resolve().parent
old=runpy.run_path(str(HERE/"e2e-native-desktop-app-profile-scope.py"))
scope=runpy.run_path(str(HERE/"e2e-native-windows-seeded-scope.py"))
sha=lambda b:hashlib.sha256(b).hexdigest()
req=old["req"]
def validate_seed(ctx,mode,m,seed,receipt,raw,positive,negative,actual):
    req(mode in old["MODES"] and m["mode"]==mode==seed["mode"]==receipt["mode"],"wrong seed mode")
    req(set(m)=={"schemaVersion","variant","mode","root","profile","source","run","attempt","createdMs","expiresMs","files"} and m["schemaVersion"]==1 and m["variant"]=="windows-seeded-profile-v1","wrong seed manifest structure")
    req(m["source"]==ctx["source"] and m["run"]==str(ctx["run"]) and m["attempt"]==str(ctx["attempt"]),"foreign seed run")
    req(old["norm"](m["root"],"windows")==old["norm"](seed["root"],"windows") and old["norm"](m["profile"],"windows")==old["norm"](seed["profile"],"windows"),"foreign seed root")
    req(type(m["createdMs"]) is int and seed["start"]<=m["createdMs"] and m["createdMs"]-seed["start"]<=120000 and m["expiresMs"]==m["createdMs"]+120000,"wrong seed validity")
    hashes=dict(seed["otherHashes"])
    if mode!="missing":hashes["last-checkout.json"]=seed["memoryHash"]
    req(set(m["files"])==set(hashes) and all(set(row)=={"size","sha256"} and type(row["size"]) is int and 0<=row["size"]<1024*1024 and row["sha256"]==hashes[n] for n,row in m["files"].items()),"seed bytes differ")
    digest=sha(raw);marker=f"GE_NATIVE_SEEDED_PROFILE_VERIFIED={digest}".encode()
    req(receipt["sha256"]==digest and receipt["positiveExit"]==0 and type(receipt["negativeExit"]) is int and receipt["negativeExit"]!=0 and all(type(receipt[k]) is int and receipt[k]>1 for k in ("positivePid","negativePid")) and receipt["positivePid"]!=receipt["negativePid"],"wrong actual guard process receipt")
    req(positive.splitlines().count(marker)==1 and actual.splitlines().count(marker)==1 and b"GE_NATIVE_SEEDED_PROFILE_VERIFIED=" not in negative and digest.encode() in negative and b"0"*64 in negative and b"assertion `left == right` failed" in negative,"guard marker or exact negative reason absent")
def raw(out):
    ctx=scope["verify"]();mode=out.name
    req(mode in old["MODES"] and mode==os.environ["GE_APP_PROFILE_MODE"],"wrong matrix mode")
    base=Path(os.environ["RUNNER_TEMP"]).resolve()/"ge-native-frozen-windows-desktop-app-profile-batch-evidence"
    req(out.parent==base and out.resolve()==out and not out.is_symlink(),"wrong private evidence")
    def read(n):
        p=out/n;req(p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_size<4_000_000,"unsafe raw member "+n);return p.read_bytes()
    def j(n):return json.loads(read(n))
    r,prov,s,v,c,pin=(j(n) for n in ("native-case-evidence.json","frozen-desktop-provenance.json","desktop-profile-seed.json","desktop-profile-result.json","desktop-profile-cleanup.json","frozen-desktop-reuse-pin.json"))
    # Authentication earlier verified API run/job/upload/digest and raw binary,
    # including separate seeded exact overlay. Require exact same successful job,
    # current source and artifact identity; never use old immutable pin.
    h=prov["historicalBuild"];require_name="NON-ADMISSION frozen Windows seeded-profile producer"
    req(h["producer"]=={k:ctx[k] for k in ("run","attempt","source","tree")} and h["job"]["jobId"]==pin["jobId"] and h["job"]["name"]==require_name and h["job"]["conclusion"]=="success","not exact current seeded producer")
    req(pin["artifactId"]!=17978790862 and h["artifact"]["name"]==f'nonadmission-frozen-windows-seeded-build-{ctx["run"]}-attempt-{ctx["attempt"]}',"ordinary empty-only or foreign artifact forbidden")
    old["validate"](ctx,"windows",mode,r,prov,s,v,c,pin)
    req(not Path(c["root"]).exists() and sha(read("frozen-desktop-manifest.json"))==pin["manifestSha256"],"cleanup/manifest failed")
    for n in ["desktop-profile-legacy-owner.png"]+ (["desktop-profile-sibling-hint.png","desktop-profile-sibling-open.png"] if mode=="mixed" else ["desktop-profile-damage-refused.png","desktop-profile-damage-retry.png"] if mode=="damage" else []):
        req(read(n).startswith(b"\x89PNG\r\n\x1a\n"),"missing native screenshot")
    if mode=="damage":old["damage"]["validate_observations"](j("desktop-profile-damage-states.json"))
    mraw=read("seed-profile-v1.json");g=j("native-seed-guard-receipt.json")
    validate_seed(ctx,mode,json.loads(mraw),s,g,mraw,read("guard-positive-err.log"),read("guard-negative-err.log"),read("app-err.log"))
    print("Exact distinct seeded Windows runner",mode,"partial APP002; NON-ADMISSION")
if __name__=="__main__":raw(Path(sys.argv[1]).resolve())
