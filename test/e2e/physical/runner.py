"""Physical lab preparation and structural evidence checking. Operator invoked;
never installs/launches anything, captures screens, reads accounts, or admits
a physical test. Recovered scoped helper; only approved disposable devices."""
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import zipfile

sys.dont_write_bytecode=True
import fixture

HERE=Path(__file__).resolve().parent
REPO=HERE.parents[2]
PINS=REPO/"test/e2e/packaged/releases.json"
MANIFEST=REPO/"docs/quality/baseline/manifest.json"
KEY=REPO/"test/e2e/packaged/fork-updater-public-key.b64"
KEY_HASH="804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91"
CASES={"macos":{"GE-DIF-013","GE-NAT-001","GE-NAT-002","GE-NAT-008"},
       "windows":{"GE-NAT-001","GE-NAT-002","GE-NAT-008"},
       "linux":{"GE-NAT-008"}}
ASSETS={"macos":"GitDesktop-Flowforever-macos-universal.dmg","windows":"GitDesktop-Flowforever-windows-x86_64.exe","linux":"GitDesktop-Flowforever-linux-x86_64.AppImage"}
TEMPLATE=HERE/"evidence-template.json"
RESULTS={"not-run","blocked","partial","failed","passed"}
VIDEO={".mp4",".mov",".mkv",".webm"}
VISUAL=VIDEO|{".png",".jpg",".jpeg",".webp"}
SPEECH=VIDEO|{".wav",".m4a",".txt",".md"}
MEDIA=VISUAL|SPEECH|{".json"}
require=fixture.require


def safe(path, directory=False):
    return (path.is_dir() if directory else path.is_file()) and not path.is_symlink() and path.resolve()==path.absolute() and not (
        getattr(path.lstat(),"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0x400))


def sha(path):
    require(safe(path),"not a regular unlinked file: "+path.name)
    digest=hashlib.sha256()
    with path.open("rb") as inp:
        while chunk:=inp.read(1024*1024):digest.update(chunk)
    return digest.hexdigest()


def load(path):
    require(safe(path) and path.stat().st_size<=2*1024*1024,"missing/oversize JSON: "+path.name)
    def unique(pairs):
        result={}
        for k,v in pairs:
            require(k not in result,"duplicate JSON field")
            result[k]=v
        return result
    return json.loads(path.read_text("utf-8"),object_pairs_hook=unique)


def write(path,value):
    with path.open("x",encoding="utf-8",newline="\n") as out:
        json.dump(value,out,ensure_ascii=False,indent=2);out.write("\n")


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def stamp(value):
    require(isinstance(value,str),"missing timestamp")
    date=dt.datetime.fromisoformat(value.replace("Z","+00:00"))
    require(date.tzinfo is not None,"timestamp without zone")
    return date


def platform_guard(requested,approved):
    require(approved,"explicit approved disposable physical lab required")
    system,arch=platform.system(),platform.machine().lower()
    require((requested=="macos" and system=="Darwin" and arch=="arm64") or
        (requested=="windows" and system=="Windows" and arch in ("amd64","x86_64")) or
        (requested=="linux" and system=="Linux" and arch in ("amd64","x86_64")),"native approved Mac ARM/Windows/Linux x64 only")
    return {"osVersion":platform.mac_ver()[0] if requested=="macos" else platform.version(),"arch":arch}


def existing_guard(requested):
    # Check only existence of known app/profile paths and exact registry keys.
    # This cannot prove machine ownership/absence of other installs.
    if requested=="macos":
        paths=[base/name for base in (Path("/Applications"),Path.home()/"Applications") for name in ("GitEverything.app","GitDesktop.app")]
        paths.append(Path.home()/"Library/Application Support/io.github.flowforever.gitdesktop")
    elif requested=="linux":
        paths=[Path(os.environ.get("XDG_DATA_HOME",str(Path.home()/".local/share")))/"io.github.flowforever.gitdesktop",
               Path(os.environ.get("XDG_CONFIG_HOME",str(Path.home()/".config")))/"io.github.flowforever.gitdesktop",
               Path("/usr/local/bin/gitdesktop-flowforever")]
        paths.extend(Path.home()/"Applications"/name for name in ("GitEverything.AppImage","GitDesktop.AppImage","GitDesktop-Flowforever-linux-x86_64.AppImage"))
    else:
        import winreg
        paths=[Path(os.environ[k])/"io.github.flowforever.gitdesktop" for k in ("APPDATA","LOCALAPPDATA") if k in os.environ]
        for k in ("ProgramFiles","ProgramFiles(x86)","LOCALAPPDATA"):
            if k in os.environ:paths.extend(Path(os.environ[k])/name for name in ("GitEverything","GitDesktop","Programs/GitEverything"))
        for hive in (winreg.HKEY_CURRENT_USER,winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(hive,r"Software\Classes\Directory\shell\GitEverything.OpenFolder",0,winreg.KEY_READ):
                    raise RuntimeError("existing native Explorer registration")
            except FileNotFoundError:pass
    require(not any(p.exists() or p.is_symlink() for p in paths),"existing installation/profile; stop")


def identity():
    def git(*args):
        return subprocess.check_output(["git","-C",str(REPO),*args],env=fixture.git_env(),text=True,timeout=30).strip()
    head,tree=git("rev-parse","HEAD"),git("rev-parse","HEAD^{tree}")
    require(re.fullmatch(r"[a-f0-9]{40}",head) and re.fullmatch(r"[a-f0-9]{40}",tree),"missing test source identity")
    require(git("rev-parse",fixture.BASELINE_SHA+"^{tree}")==fixture.BASELINE_TREE,"wrong exact baseline")
    require(git("status","--porcelain","--untracked-files=normal")=="","reviewed test checkout must remain clean")
    return {"sourceSha":head,"sourceTree":tree,"packageSourceSha":fixture.BASELINE_SHA,"packageSourceTree":fixture.BASELINE_TREE}


def roster():
    cases=load(REPO/"test/e2e/catalog/cases.json")
    matrix=[(c["id"],m["platform"]) for c in cases["cases"] for m in c["required_matrix"] if m["level"]=="physical"]
    template=[(c["caseId"],c["platform"]) for c in load(TEMPLATE)["cells"]]
    require(len(matrix)==len(set(matrix)) and sorted(matrix)==sorted(template),"physical roster mismatch")
    require({(c,p) for p,cs in CASES.items() for c in cs}==set(matrix),"runner scope differs")


def verify_assets(path,requested):
    require(safe(path,True),"asset directory is not isolated real path")
    spec=importlib.util.spec_from_file_location("offline_signature",REPO/"scripts/e2e-offline-updater-signatures.py")
    verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
    require(sha(PINS)==verifier.RELEASE_PINS_SHA256 and sha(KEY)==KEY_HASH,"reviewed release/public key pins changed")
    pins,baseline=load(PINS),load(MANIFEST)
    release=pins["baseline"]
    require(pins["repository"]=="flowforever/GitEverything" and pins["repositoryId"]==1460836179 and release["tag"]==fixture.TAG==baseline["release_tag"] and release["commit"]==fixture.BASELINE_SHA==baseline["release_sha"] and baseline["tree"]==fixture.BASELINE_TREE and release["assets"]==baseline["package_digests"],"release pins mismatch")
    name=ASSETS[requested];names={"BUILD.json","fork-stable.json",name,name+".sig"}
    require(all(safe(path/n) for n in names),"missing/nonregular exact asset")
    proof=verifier.verify_release(path,release,KEY.read_bytes(),[requested])
    require(proof["releaseCommit"]==fixture.BASELINE_SHA and proof["version"]=="0.15.111" and proof["buildIdentityVerified"] is True and len(proof["assets"])==1,"wrong signed release")
    a=proof["assets"][0]
    require(a["platform"]==requested and a["asset"]==name and a["signedVersion"]=="0.15.111" and a["payloadSignatureVerified"] is True and a["trustedCommentSignatureVerified"] is True and a["manifestSignatureMatchesSidecar"] is True,"signature proof incomplete")
    return {"schemaVersion":1,"baselineTree":fixture.BASELINE_TREE,"platform":requested,"release":proof,"pinsSha256":sha(PINS),"keyFileSha256":sha(KEY),"physicalVerified":False,"caseAdmitted":False,"osCodeSigningVerified":False},names


def prepare(assets,requested,approved,operator):
    device=platform_guard(requested,approved)
    require(re.fullmatch(r"[a-zA-Z0-9_-]{2,32}",operator),"use short nonpersonal pseudonym")
    existing_guard(requested);roster();source=identity()
    _,names=verify_assets(assets,requested)
    root=fixture.create();stage=root/"verified-release";stage.mkdir()
    for n in sorted(names):
        with (assets/n).open("rb") as inp,(stage/n).open("xb") as out:shutil.copyfileobj(inp,out)
    proof,_=verify_assets(stage,requested)
    write(root/"package-proof.json",proof)
    write(root/"physical-lab.json",{"schemaVersion":1,"platform":requested,"operator":operator,"device":device,"checkoutIdentity":source,"approvedDisposableLabDeclared":True,"preparedAt":now(),"packageProofSha256":sha(root/"package-proof.json"),"caseAdmitted":False})
    return root


def lab(root,case):
    fixture.guard(root)
    info=load(root/"physical-lab.json")
    require(info["schemaVersion"]==1 and info["approvedDisposableLabDeclared"] is True and info["caseAdmitted"] is False,"invalid preparation")
    platform_guard(info["platform"],True);roster()
    require(case in CASES[info["platform"]] and identity()==info["checkoutIdentity"],"wrong case or changed source")
    proof,_=verify_assets(root/"verified-release",info["platform"])
    require(proof==load(root/"package-proof.json") and sha(root/"package-proof.json")==info["packageProofSha256"],"package proof changed")
    return info,proof


def compare_snapshots(before,after,case,complete=False):
    require(before["baselineSha"]==after["baselineSha"]==fixture.BASELINE_SHA and before["baselineTree"]==after["baselineTree"]==fixture.BASELINE_TREE and before["outsidePath"]==after["outsidePath"],"wrong fixture baseline/outside")
    require(set(before["repos"])==set(after["repos"])==set(fixture.REPOS),"wrong repo roster")
    changes=[]
    for role in fixture.REPOS:
        a,b=before["repos"][role],after["repos"][role]
        require(all(a[k]==b[k] for k in ("path","branch","head","indexEntries")),"Git identity/index changed: "+role)
        if a==b:continue
        require(case=="GE-NAT-002" and role in ("active","recent") and a["status"]=="" and b["status"]==" M tray-edit.txt","unexpected worktree mutation")
        x,y=dict(a["filesSha256"]),dict(b["filesSha256"])
        require(x.pop("tray-edit.txt")==hashlib.sha256(fixture.TRAY_BEFORE).hexdigest() and y.pop("tray-edit.txt")==hashlib.sha256(fixture.TRAY_AFTER).hexdigest() and x==y,"wrong exact tray edit")
        changes.append(role)
    if complete and case=="GE-NAT-002":require(set(changes)=={"active","recent"},"both actual tray edits required")
    return changes


def begin(root,case):
    info,proof=lab(root,case);target=root/"evidence"/case
    require(safe(target.parent,True) and not target.exists() and not target.is_symlink(),"existing case directory")
    before=fixture.snapshot(root)
    compare_snapshots(load(root/"evidence/before.json"),before,"GE-NAT-002")
    target.mkdir();(target/"raw").mkdir()
    write(target/"before.json",before)
    for n,source in [("package-proof.json",root/"package-proof.json"),("fixture-manifest.json",root/fixture.MANIFEST)]:
        with source.open("rb") as inp,(target/n).open("xb") as out:shutil.copyfileobj(inp,out)
    template=load(TEMPLATE)
    cell=next(x for x in template["cells"] if x["caseId"]==case and x["platform"]==info["platform"])
    a=proof["release"]["assets"][0]
    cell.update(operator=info["operator"],startedAtUtc=now(),baselineAsset={"name":a["asset"],"sha256":a["sha256"],"bytes":a["bytes"],"proof":"package-proof.json"},fixtureManifest="fixture-manifest.json",beforeSnapshot="before.json",afterSnapshot="after.json")
    cell["device"].update(info["device"])
    write(target/"evidence.json",{"schemaVersion":1,"baseline":template["baseline"],"cell":cell})
    return target


def finish(root,case):
    lab(root,case);target=root/"evidence"/case
    require(safe(target,True),"case not begun")
    try:after=fixture.snapshot(root)
    except Exception as exc:
        write(target/"raw"/"fixture-snapshot-failure.json",{"time":now(),"reason":str(exc)});raise
    write(target/"after.json",after)
    write(target/"raw"/"fixture-finish-time.json",{"finishedAtUtc":now()})
    return compare_snapshots(load(target/"before.json"),after,case)


def index(target):
    entries=[];total=0
    for p in sorted(target.rglob("*")):
        if p.is_dir():require(safe(p,True),"linked evidence directory");continue
        require(safe(p),"nonregular evidence")
        rel=p.relative_to(target).as_posix()
        if rel in ("evidence.json","evidence.sealed.json"):continue
        require(rel in ("before.json","after.json","fixture-manifest.json","package-proof.json") or rel.startswith("raw/") and p.suffix.lower() in MEDIA,"unexpected evidence path: "+rel)
        n=p.stat().st_size;total+=n
        require(0<n<=512*1024*1024 and total<=2*1024*1024*1024,"empty/oversized evidence")
        entries.append({"path":rel,"bytes":n,"sha256":sha(p)})
    return entries


def validate_candidate(report,target,info,proof,review=False):
    template=load(TEMPLATE);c=report["cell"]
    require(report["schemaVersion"]==1 and report["baseline"]==template["baseline"],"wrong evidence baseline")
    expected=[x for x in template["cells"] if x["caseId"]==c["caseId"] and x["platform"]==c["platform"]]
    require(len(expected)==1 and c["platform"]==info["platform"] and c["level"]=="physical","wrong cell")
    require([s["id"] for s in c["steps"]]==[s["id"] for s in expected[0]["steps"]],"missing/duplicate steps")
    require(c["result"] in RESULTS and all(s["result"] in RESULTS for s in c["steps"]),"invalid result")
    require(c["operator"]==info["operator"] and c["fixtureManifest"]=="fixture-manifest.json" and c["beforeSnapshot"]=="before.json" and c["afterSnapshot"]=="after.json","wrong operator/refs")
    a=proof["release"]["assets"][0]
    require(c["baselineAsset"]=={"name":a["asset"],"sha256":a["sha256"],"bytes":a["bytes"],"proof":"package-proof.json"} and load(target/"package-proof.json")==proof,"wrong asset proof")
    require(load(target/"fixture-manifest.json")==load(target.parents[1]/fixture.MANIFEST),"wrong fixture manifest")
    compare_snapshots(load(target/"before.json"),load(target/"after.json"),c["caseId"],c["result"]=="passed")
    entries=index(target);require(c["artifactIndex"]==entries,"evidence index/hash differs")
    paths={e["path"] for e in entries}
    require(stamp(c["finishedAtUtc"])>=stamp(c["startedAtUtc"]),"invalid timestamps")
    for s in c["steps"]:
        refs=s["evidence"]
        require(isinstance(refs,list) and len(refs)==len(set(refs)) and all(isinstance(p,str) and p.startswith("raw/") and p in paths and p not in ("raw/fixture-finish-time.json","raw/fixture-snapshot-failure.json") for p in refs),"missing/unsafe evidence refs")
        if s["result"]=="passed":
            require(isinstance(s["observed"],str) and s["observed"].strip() and refs,"passed step needs real observation+evidence")
            suffix={Path(p).suffix.lower() for p in refs}
            if c["caseId"]=="GE-DIF-013":require(suffix&VIDEO,"physical gesture clip missing")
            elif c["caseId"]=="GE-NAT-008":require(suffix&SPEECH and suffix&VISUAL,"actual speech/visible evidence missing")
            else:require(suffix&VISUAL,"native visual evidence missing")
    if c["result"]=="passed":
        d=c["device"]
        require(all(s["result"]=="passed" for s in c["steps"]) and d["physical"] is True and d["class"] and d["input"] and d["osVersion"]==info["device"]["osVersion"] and d["arch"]==info["device"]["arch"],"incomplete actual device/steps")
        trust=(c.get("normalAppImageLaunchAttested") is True and c.get("osTrustObserved") in (None,False)) if info["platform"]=="linux" else c.get("osTrustObserved") is True
        require(c.get("normalLaunchVersion")=="0.15.111" and trust and c.get("aboutEvidence") in paths and c["aboutEvidence"].startswith("raw/") and Path(c["aboutEvidence"]).suffix.lower() in VISUAL,"normal OS launch/about proof missing")
        if c["caseId"]=="GE-DIF-013":require(c.get("actualTrackpadGesturesAttested") is True,"real trackpad attestation missing")
        if c["caseId"]=="GE-NAT-001":require(c.get("actualNativeContextMenuAndUninstallAttested") is True,"actual shell/uninstall attestation missing")
        if c["caseId"]=="GE-NAT-002":
            t=c.get("trayProof",{})
            require(all(t.get(k) is True for k in ("realTimeCohorts","twoDistinctRecentWhileActive","populatedSyntheticMr","actualNativePlacement","notificationObserved")) and t.get("cohortObservation"),"real timed/ordering/MR/notification evidence incomplete")
        if c["caseId"]=="GE-NAT-008":require(d["assistiveTechnology"]==({"macos":"VoiceOver","windows":"NVDA","linux":"Orca"}[info["platform"]]) and d["assistiveVersion"],"wrong reader")
        if review:
            r=c["independentReviewer"]
            require(isinstance(r,dict) and r.get("id") and r["id"]!=c["operator"] and r.get("decision")=="verified" and r.get("reason") and stamp(r["at"])>=stamp(c["finishedAtUtc"]),"independent human review missing")
    else:require(c.get("reason"),"incomplete cell reason required")
    return {"structureVerified":True,"operatorResult":c["result"],"physicalVerified":False,"caseAdmitted":False,"scope":"structural evidence validation only; human review required"}


def seal(root,case):
    info,proof=lab(root,case);target=root/"evidence"/case
    report=load(target/"evidence.json");report["cell"]["artifactIndex"]=index(target)
    validate_candidate(report,target,info,proof)
    write(target/"evidence.sealed.json",report)
    return target/"evidence.sealed.json"


def validate(root,case,review=False):
    info,proof=lab(root,case);target=root/"evidence"/case
    return validate_candidate(load(target/"evidence.sealed.json"),target,info,proof,review)


def archive(root,case):
    validate(root,case,True);target=root/"evidence"/case
    report=load(target/"evidence.sealed.json");out=root/"evidence"/(case+"-physical.zip")
    require(not out.exists() and not out.is_symlink(),"existing archive")
    with zipfile.ZipFile(out,"x",compression=zipfile.ZIP_DEFLATED) as z:
        z.write(target/"evidence.sealed.json","evidence.json")
        for e in report["cell"]["artifactIndex"]:
            p=target/e["path"];require(sha(p)==e["sha256"],"evidence changed before archive");z.write(p,e["path"])
    with zipfile.ZipFile(out) as z:
        expected={"evidence.json"}|{e["path"] for e in report["cell"]["artifactIndex"]}
        require(len(z.namelist())==len(expected) and set(z.namelist())==expected and z.read("evidence.json")== (target/"evidence.sealed.json").read_bytes(),"archive member mismatch")
        for e in report["cell"]["artifactIndex"]:
            h=hashlib.sha256()
            with z.open(e["path"]) as inp:
                while chunk:=inp.read(1024*1024):h.update(chunk)
            require(h.hexdigest()==e["sha256"],"archive bytes changed")
    return {"archive":out.name,"sha256":sha(out),"physicalVerified":False,"caseAdmitted":False}


def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest="cmd",required=True)
    q=sub.add_parser("prepare");q.add_argument("--platform",choices=CASES,required=True);q.add_argument("--assets",type=Path,required=True);q.add_argument("--approved-disposable-physical-lab",action="store_true");q.add_argument("--operator",required=True)
    for cmd in ("begin","finish","seal","validate","archive"):
        q=sub.add_parser(cmd);q.add_argument("--root",type=Path,required=True);q.add_argument("--case",required=True)
        if cmd=="validate":q.add_argument("--require-review",action="store_true")
    a=p.parse_args()
    if a.cmd=="prepare":print(prepare(a.assets.absolute(),a.platform,a.approved_disposable_physical_lab,a.operator));return
    root=a.root.absolute()
    if a.cmd=="begin":print(begin(root,a.case))
    elif a.cmd=="finish":print(json.dumps({"observedFixtureChanges":finish(root,a.case),"caseAdmitted":False}))
    elif a.cmd=="seal":print(seal(root,a.case))
    elif a.cmd=="validate":print(json.dumps(validate(root,a.case,a.require_review),indent=2))
    else:print(json.dumps(archive(root,a.case),indent=2))


if __name__=="__main__":main()
