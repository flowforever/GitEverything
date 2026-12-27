#!/usr/bin/env python3
"""Private test-only external UI candidate for exact signed 0.15.111 AppImage.

No product build, test bridge, DOM query, native keyboard injection by JS,
editing real repos, live Forge, or case admission. A verified package driver
owns the exact process/window, offline container and fresh isolated profile.
Only screen observations and independently read Git fixture state are used.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import struct
import subprocess
import sys
import zlib

BASELINE = "12e765ef63790bd41900bcd0164e088ae2a8b520"
BASELINE_TREE = "bdaa0a50a89c8b4f76e02c0655bef056438c1043"
APPIMAGE_SHA = "cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
FIXTURE_NAMES = {"core": "DiffFixture", "media": "DiffMediaFixture", "bulk": "DiffBulkFixture", "navigation": "DiffNavFixture"}
MARKERS = {
    "Alpha.txt": (("BEFORE ALPHA ORANGE","AFTER ALPHA GREEN"),("BEFORE ALPHA PURPLE","AFTER ALPHA VIOLET")),
    "Beta.txt": (("BEFORE BETA ORANGE","AFTER BETA GREEN"),),
}
GIT_ENV = {k:v for k,v in os.environ.items() if not k.startswith("GIT_")}
GIT_ENV.update(GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL="/dev/null",GIT_ALLOW_PROTOCOL="file",GIT_OPTIONAL_LOCKS="0",GIT_AUTHOR_NAME="Synthetic Diff",GIT_AUTHOR_EMAIL="diff@example.invalid",GIT_COMMITTER_NAME="Synthetic Diff",GIT_COMMITTER_EMAIL="diff@example.invalid",GIT_AUTHOR_DATE="2026-12-25T01:00:00Z",GIT_COMMITTER_DATE="2026-12-25T01:00:00Z",LC_ALL="C.UTF-8")
def need(predicate, message):
    if not predicate: raise RuntimeError(message)
def digest(data):return hashlib.sha256(data).hexdigest()
def git(repo,*args):
    p=subprocess.run(["git","-C",str(repo),*args],env=GIT_ENV,capture_output=True,timeout=60)
    need(p.returncode==0,"Git fixture command failed: "+str(args[0])+": "+p.stderr.decode(errors="replace"))
    return p.stdout
def validate_repo(root,repo,flavor):
    need(flavor in FIXTURE_NAMES,"unknown fixture flavor")
    root=Path(root).resolve(strict=True);raw=Path(repo)
    need(not raw.is_symlink(),"aliased repo root refused")
    repo=raw.resolve(strict=True)
    need(repo.is_dir() and repo.name==FIXTURE_NAMES[flavor],"unexpected fixture repo name")
    need(repo.parent==root or (repo.parent.name=="home" and repo.parent.parent==root),"repo must be direct isolated root/home child")
    need(repo!=root,"refuse root-level checkout")
    if (repo/".git").exists():
        need((repo/".git").is_dir() and not (repo/".git").is_symlink(),"nonordinary or aliased .git refused")
        need(Path(git(repo,"rev-parse","--show-toplevel").decode().strip()).resolve()==repo,"wrong Git root")
    return root,repo
def write(repo,name,content):
    p=repo/name; need(repo in p.parents and ".." not in Path(name).parts,"unsafe fixture path")
    p.parent.mkdir(parents=True,exist_ok=True)
    need(not p.is_symlink() and all(not x.is_symlink() for x in p.parents if repo in x.parents or x==repo),"symlink refused")
    p.write_bytes(content if isinstance(content,bytes) else content.encode())
def read_snapshot(repo):
    names=sorted(set(git(repo,"ls-files","-z","--cached","--others","--exclude-standard").split(b"\0"))-{b""})
    files={}
    for n in names:
        path=n.decode();p=repo/path
        # Tracked deletion is intentional, but symlinks and aliasing aren't.
        if not p.exists():files[path]=None;continue
        need(p.is_file() and p.resolve()==p and not p.is_symlink(),"fixture path aliased or invalid")
        files[path]=digest(p.read_bytes())
    return dict(head=git(repo,"rev-parse","HEAD").decode().strip(),branch=git(repo,"branch","--show-current").decode().strip(),
        index=git(repo,"ls-files","--stage","-z").decode(),status=git(repo,"status","--porcelain=v1","-z","--untracked-files=all").decode(),
        workingDiff=digest(git(repo,"diff","--binary","--no-ext-diff")),stagedDiff=digest(git(repo,"diff","--cached","--binary","--no-ext-diff")),
        refs=git(repo,"for-each-ref","--format=%(refname):%(objectname)").decode(),remote=git(repo,"remote","-v").decode(),
        files=files)
def seed_png(rgb):
    # Exact 8x8 RGB pixels, real PNG bytes; test fixture not an artwork.
    def chunk(kind,data):return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data)&0xffffffff)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",8,8,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\x00"+bytes(rgb)*8)*8))+chunk(b"IEND",b"")
def text_rows(name,changed=False):
    lines=[f"LINE {i:03d} {name.upper()} CONTEXT" for i in range(1,181)]
    for idx,(old,new) in zip((4,140),MARKERS[name]):
        lines[idx-1]=new if changed else old
    return "\n".join(lines)+"\n"
def commit(repo,message):
    git(repo,"-c","commit.gpgsign=false","commit","-m",message)
    return git(repo,"rev-parse","HEAD").decode().strip()
def prepare(root,repo,flavor):
    root,repo=validate_repo(root,repo,flavor)
    if not (repo/".git").exists():
        need(not any(repo.iterdir()),"existing directory not empty")
        git(repo,"init","-b","main","--template=")
    need(git(repo,"remote","-v")==b"" and git(repo,"ls-files","-z")==b"" and git(repo,"status","--porcelain=v1","-z","--untracked-files=all")==b"","existing Git contents/remote refused")
    # Driver may have initialized a single empty test commit; never reset it.
    pre=subprocess.run(["git","-C",str(repo),"rev-parse","--verify","HEAD"],env=GIT_ENV,capture_output=True,timeout=10)
    if pre.returncode==0:
        need(int(git(repo,"rev-list","--count","HEAD"))==1,"unexpected existing history")
    need(git(repo,"branch","--show-current").decode().strip() in {"main","master"},"unexpected fixture branch")
    git(repo,"config","core.autocrlf","false")
    if flavor=="core":
        for n in MARKERS:write(repo,n,text_rows(n))
        write(repo,"Delete.txt","DELETE ORANGE TOKEN\n");write(repo,"RenameOld.txt","RENAME IMMUTABLE TOKEN\n"*12)
        write(repo,"History.txt","HISTORY BEFORE TOKEN\n")
        write(repo,"Unchanged.txt","UNCHANGED EXACT TOKEN\n")
        write(repo,"Review.md","# Markdown Fixture\n\nBEFORE MARKDOWN ORANGE\n\n"+("stable paragraph\n\n"*65)+"BEFORE MARKDOWN PURPLE\n")
        write(repo,"src/one/Leaf.txt","FOLDER OLD TOKEN\n")
        write(repo,"src/two/Unchanged.txt","FOLDER UNCHANGED TOKEN\n")
    elif flavor=="media":
        write(repo,"Photo.png",seed_png((210,20,30)))
        write(repo,"Vector.svg",'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="#b2243a"/><!-- BEFORE VECTOR ORANGE --></svg>\n')
        write(repo,"Binary.dat",bytes(range(256))*4)
        write(repo,"BadEncoding.txt",b"BEFORE BAD\xff\xfe\n")
        write(repo,"Huge.txt","".join(f"LARGE BEFORE ROW {i:05d}\n" for i in range(1,6001)))
        write(repo,"Unicode.txt","BEFORE UNICODE café Ω 中文\r\nstable\r\n".encode())
    elif flavor=="bulk":
        for i in range(120):
            write(repo,f"src/group{i//20:02d}/Entry{i:03d}.txt",f"BULK OLD {i:03d}\n"+"".join(f"CONTEXT ROW {n:04d}\n" for n in range(1,260)))
        write(repo,"Unchanged.txt","BULK UNCHANGED TOKEN\n")
    else:
        write(repo,"package.json",'{"name":"diff-fixture","private":true,"workspaces":["packages/*"]}\n')
        write(repo,"tsconfig.json",'{"compilerOptions":{"moduleResolution":"Node","baseUrl":".","paths":{"@fixture/core":["packages/core/src/index.ts"]}},"include":["packages/**/*.ts"]}\n')
        write(repo,"packages/core/package.json",'{"name":"@fixture/core","version":"1.0.0","types":"src/index.ts"}\n')
        write(repo,"packages/core/src/index.ts","export function computeFixture(value: number) { return value + 1; }\n")
        write(repo,"packages/app/package.json",'{"name":"@fixture/app","version":"1.0.0","dependencies":{"@fixture/core":"1.0.0"}}\n')
        write(repo,"packages/app/src/main.ts","import {computeFixture} from '@fixture/core';\nconst fixtureValue=1; // NAVIGATION TARGET ORANGE\nexport const result=computeFixture(fixtureValue);\nclass FixtureClass { base=1; next(){return this.base;} }\n")
        write(repo,"packages/app/src/reference.ts","import {computeFixture} from '@fixture/core';\nexport const exactReference=computeFixture(7);\n")
    git(repo,"add","--",".");base=commit(repo,"Synthetic Diff Base")
    if flavor=="core":
        write(repo,"History.txt","HISTORY AFTER TOKEN\n")
        (repo/"Delete.txt").unlink()
        git(repo,"mv","RenameOld.txt","RenameNew.txt")
        write(repo,"Add.txt","ADD GREEN TOKEN\n")
        git(repo,"add","--",".");head=commit(repo,"Synthetic Diff Revision")
        changes=git(repo,"diff","--name-status","-M",base,head).decode().splitlines()
        need(set(changes)=={"A\tAdd.txt","D\tDelete.txt","M\tHistory.txt","R100\tRenameOld.txt\tRenameNew.txt"},"history exact add/delete/rename/modify fixture differs")
        for n in MARKERS:write(repo,n,text_rows(n,True))
        write(repo,"Review.md",(repo/"Review.md").read_text().replace("BEFORE MARKDOWN ORANGE","AFTER MARKDOWN GREEN").replace("BEFORE MARKDOWN PURPLE","AFTER MARKDOWN VIOLET"))
        write(repo,"src/one/Leaf.txt","FOLDER NEW TOKEN\n")
    elif flavor=="media":
        head=base
        write(repo,"Photo.png",seed_png((30,200,110)))
        write(repo,"Vector.svg",'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><circle cx="50" cy="40" r="38" fill="#0b8060"/><!-- AFTER VECTOR GREEN --></svg>\n')
        write(repo,"Binary.dat",bytes(reversed(range(256)))*4)
        write(repo,"BadEncoding.txt",b"AFTER BAD\xff\x80\n")
        write(repo,"Huge.txt","".join(f"LARGE {'AFTER' if i in (2,5999) else 'BEFORE'} ROW {i:05d}\n" for i in range(1,6001)))
        write(repo,"Unicode.txt","AFTER UNICODE naïve λ 日本語\r\nstable\r\n".encode())
    elif flavor=="bulk":
        head=base
        for i in range(120):
            n=f"src/group{i//20:02d}/Entry{i:03d}.txt";write(repo,n,(repo/n).read_text().replace(f"BULK OLD {i:03d}",f"BULK NEW {i:03d}"))
    else:
        head=base
        n="packages/app/src/main.ts";write(repo,n,(repo/n).read_text().replace("fixtureValue=1","fixtureValue=2").replace("base=1","base=2").replace("NAVIGATION TARGET ORANGE","NAVIGATION TARGET GREEN"))
    snap=read_snapshot(repo);need(snap["head"]==head and snap["remote"]=="" and git(repo,"diff","--cached")==b"","unexpected working-tree setup")
    return dict(flavor=flavor,repo=str(repo),releaseSource=BASELINE,releaseTree=BASELINE_TREE,base=base,head=head,snapshot=snap,
        scope="synthetic repo state, not UI evidence")
def invariant(repo,manifest):
    need(read_snapshot(repo)==manifest["snapshot"],"fixture changed: unexpected Git write, ref, index, staged/working diff or source bytes")
def runtime_paths():
    root=Path(os.environ["GE_UI_ROOT"]);repo=Path(os.environ["GE_UI_REPO"]);evidence=Path(os.environ["GE_UI_EVIDENCE"])
    flavor=os.environ.get("GE_UI_DIFF_FLAVOR","core")
    root,repo=validate_repo(root,repo,flavor)
    need(evidence.resolve(strict=True).is_dir() and not evidence.is_symlink(),"invalid evidence dir")
    return root,repo,evidence,flavor
def observe(driver,phrase,region=None,timeout=25):
    bounds=driver.expect_text(phrase,timeout=timeout,region=region)
    return {"phrase":phrase,"bounds":list(bounds),"observation":dict(driver.last)}
def click(driver,phrase,region=None,timeout=25):
    bounds=driver.click_text(phrase,timeout=timeout,region=region)
    return {"clicked":phrase,"bounds":list(bounds),"observation":dict(driver.last)}
def partial(driver,repo,manifest,case,check,details):
    invariant(repo,manifest)
    # Retain driver.last OCR/raw screenshot provenance; do not replace it with
    # an unbound screenshot between assertion and durable record.
    driver.record(case,check,dict(details,scope="partial external packaged UI observation only; not required Case/layer evidence",repo=str(repo),revision=manifest["head"],fixtureUntouched=True))
def enter_repo(driver,repo):
    w,h=driver.geometry()
    driver.open_repositories()
    # Actual pilot reached Repositories, but full-window Tesseract fused
    # the heading into Localrepositories on all four lanes. Use shared exact
    # independent destination anchors and scoped literal heading instead.
    x0,y0,x1,y1=driver.expect_repositories_surface()
    heading={"phrase":"Local repositories","bounds":[x0,y0,x1,y1],
             "observation":dict(driver.last)}
    # The measured actual list header gives the content-side region; excludes
    # the separate titlebar/nav. If OCR cannot disambiguate, fail closed.
    repos_region=(max(0,x0-12),y1,min(w,x0+max(400,int(w*.72))),h)
    entry=click(driver,repo.name,region=repos_region)
    tabs=observe(driver,"Changes",region=(0,0,w,max(100,h//6)))
    # Derive file list region from visible Filter label; actual text, no blind
    # coordinate click. This also avoids selecting duplicate filename in header.
    filter_box=observe(driver,"Filter",region=(0,0,int(w*.55),max(150,h//3)))
    fx,fy,fr,fb=filter_box["bounds"]
    tree=(max(0,fx-130),fb,min(w,fx+max(180,int(w*.23))),h)
    toolbar=(max(tree[2],int(w*.30)),0,w,min(h,max(120,h//6)))
    return tree,toolbar,[heading,entry,tabs,filter_box]
def core_ui(driver,repo,manifest):
    tree,toolbar,entry=enter_repo(driver,repo)
    a=click(driver,"Alpha.txt",region=tree)
    old=observe(driver,"BEFORE ALPHA ORANGE");new=observe(driver,"AFTER ALPHA GREEN")
    partial(driver,repo,manifest,"GE-DIF-001","packed-partial-alpha-exact-old-new-visible",dict(entry=entry,assertions=[a,old,new]))
    b=click(driver,"Beta.txt",region=tree)
    old=observe(driver,"BEFORE BETA ORANGE");new=observe(driver,"AFTER BETA GREEN")
    partial(driver,repo,manifest,"GE-DIF-007","packed-partial-file-click-exact-next-content",dict(assertions=[b,old,new]))
    md=click(driver,"Review.md",region=tree)
    old=observe(driver,"BEFORE MARKDOWN ORANGE");new=observe(driver,"AFTER MARKDOWN GREEN")
    partial(driver,repo,manifest,"GE-DIF-009","packed-partial-markdown-default-both-sides-visible",dict(assertions=[md,old,new]))
    button=click(driver,"New",region=toolbar);new=observe(driver,"AFTER MARKDOWN GREEN")
    partial(driver,repo,manifest,"GE-DIF-009","packed-partial-markdown-new-mode-positive-token",dict(assertions=[button,new]))
    button=click(driver,"Old",region=toolbar);old=observe(driver,"BEFORE MARKDOWN ORANGE")
    partial(driver,repo,manifest,"GE-DIF-009","packed-partial-markdown-old-mode-positive-token",dict(assertions=[button,old]))
    # A duplicate "Diff" is ambiguous; fail closed rather than guess.
    button=click(driver,"Diff",region=toolbar);old=observe(driver,"BEFORE MARKDOWN ORANGE");new=observe(driver,"AFTER MARKDOWN GREEN")
    partial(driver,repo,manifest,"GE-DIF-009","packed-partial-markdown-diff-mode-both-positive-tokens",dict(assertions=[button,old,new]))
def count_color(path,region,color):
    # Exact screenshot pixels, not OCR or an inferred palette. Expected
    # 8×8 PNG has unique synthetic RGB values; crop only content side.
    x0,y0,x1,y1=region
    p=subprocess.run(["convert",str(path),"-crop",f"{x1-x0}x{y1-y0}+{x0}+{y0}","+repage","-depth","8","-format","%c","histogram:info:-"],capture_output=True,text=True,timeout=20)
    need(p.returncode==0,"could not inspect screenshot pixels")
    import re
    matches=[int(m.group(1)) for line in p.stdout.splitlines() if (m:=re.search(r"^\s*(\d+):.*#"+color+r"(?:[0-9A-Fa-f]{2})?\s",line,re.I))]
    return sum(matches)
def media_ui(driver,repo,manifest):
    tree,toolbar,entry=enter_repo(driver,repo)
    shot=click(driver,"Photo.png",region=tree)
    # Prove both positive visible labels before recording color patches;
    # no reliance on OCR-derived absence or decoder internals.
    w,h=driver.geometry();pane=(toolbar[0],toolbar[3]//2,w,h)
    old=observe(driver,"Old",region=pane);new=observe(driver,"New",region=pane)
    raw=driver.screenshot("packed-photo-visible")
    counts={c:count_color(raw,pane,c) for c in ("D2141E","1EC86E")}
    need(all(n>=16 for n in counts.values()),"expected unique old/new image pixels not found; image proof unavailable")
    partial(driver,repo,manifest,"GE-DIF-010","packed-partial-png-old-new-positive-pixel-observation",dict(assertions=[shot,old,new],exactSyntheticPixelCounts=counts,screenshot=raw.name,screenshotHash=digest(raw.read_bytes())))
    svg=click(driver,"Vector.svg",region=tree)
    # Actual text mode button exists on SVG; no guess for icon-only controls.
    button=click(driver,"Text",region=toolbar)
    # Unique source syntax token is only a visible positive observation; exact
    # SVG code/line and safety remain separate renderer oracle requirements.
    rect=observe(driver,"BEFORE VECTOR ORANGE",region=pane);circle=observe(driver,"AFTER VECTOR GREEN",region=pane)
    partial(driver,repo,manifest,"GE-DIF-010","packed-partial-svg-text-positive-shapes",dict(assertions=[svg,button,rect,circle]))
def navigation_ui(driver,repo,manifest):
    tree,toolbar,entry=enter_repo(driver,repo)
    # External OCR cannot safely click a truncated path or ambiguous symbol.
    # The changed file's exact basename and distinctive line must be visible.
    button=click(driver,"main.ts",region=tree)
    observed=observe(driver,"NAVIGATION TARGET GREEN",region=(toolbar[0],toolbar[3]//2,driver.geometry()[0],driver.geometry()[1]))
    partial(driver,repo,manifest,"GE-DIF-011","packed-partial-navigation-fixture-changed-line-marker-visible",dict(assertions=[button,observed],limitations="No definition or hover proof; exact symbol click/target requires AX or supported external pixel oracle."))
def bulk_ui(driver,repo,manifest):
    tree,toolbar,entry=enter_repo(driver,repo)
    # A visible count is not DOM/read-budget evidence. Only record explicit
    # 120-change count if production UI exposes exact phrase in one line.
    count=observe(driver,"Changes (120)",region=tree)
    partial(driver,repo,manifest,"GE-DIF-015","packed-partial-bulk-visible-120-changes",dict(assertions=[count],limitations="No bounded DOM or read-request evidence from OCR."))
def check_package_proof(root,evidence):
    need(os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture","not isolated package run")
    need({p.name for p in Path("/sys/class/net").iterdir()}=={"lo"},"package scenario requires offline network namespace")
    executed=json.loads((evidence/"executed-package.json").read_text())
    need(executed["version"]=="0.15.111" and executed["asset"]["digest"]=="sha256:"+APPIMAGE_SHA and executed["asset"]["bytes"]==106289656,"wrong exact released package digest")
    archive=root/"release/app.AppImage"
    need(archive.is_file() and not archive.is_symlink() and archive.stat().st_size==106289656,"wrong exact private AppImage copy")
    with archive.open("rb") as f:need(hashlib.file_digest(f,"sha256").hexdigest()==APPIMAGE_SHA,"signed payload hash mismatch")
    proof=json.loads((evidence/"updater-signature-verification.json").read_text())
    release=next(r for r in proof["releases"] if r["version"]=="0.15.111")
    need(len(release["assets"])==1 and release["assets"][0]["payloadSignatureVerified"] is True and release["assets"][0]["trustedCommentSignatureVerified"] is True,"package signature proof not established")
    exe=Path(os.environ["GE_UI_EXE"]).resolve(strict=True)
    need((root/"release/squashfs-root").resolve(strict=True) in exe.parents,"process outside exact AppImage extraction")
    return dict(version="0.15.111",sha256=APPIMAGE_SHA,signatureVerified=True,source=BASELINE,tree=BASELINE_TREE)
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--seed",action="store_true"); ns=ap.parse_args()
    root,repo,evidence,flavor=runtime_paths()
    path=root/"diff-external-fixture.json"
    if ns.seed:
        need(not path.exists(),"existing fixture manifest refused")
        manifest=prepare(root,repo,flavor)
        body=json.dumps(manifest,indent=2)
        path.write_text(body)
        proof=evidence/"diff-fixture-expected.json"
        need(not proof.exists(),"fixture expectation would overwrite evidence")
        proof.write_text(body)
        return
    need(path.is_file() and not path.is_symlink(),"exact synthetic manifest required")
    manifest=json.loads(path.read_text())
    need(manifest["repo"]==str(repo) and manifest["flavor"]==flavor and manifest["releaseSource"]==BASELINE,"wrong fixture manifest")
    invariant(repo,manifest)
    package=check_package_proof(root,evidence)
    (evidence/"diff-package-identity.json").write_text(json.dumps(package,indent=2))
    # Driver verifies signed AppImage process, exact window and isolated profile;
    # no fallback to a different executable or debugging interface.
    sys.path.insert(0,"/")
    from importlib.machinery import SourceFileLoader
    from importlib.util import spec_from_loader,module_from_spec
    spec=spec_from_loader("packaged_ui_driver",SourceFileLoader("packaged_ui_driver","/ui-driver.py"))
    module=module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
    driver=module.ExternalUIDriver.from_env()
    try:
        {"core":core_ui,"media":media_ui,"navigation":navigation_ui,"bulk":bulk_ui}[flavor](driver,repo,manifest)
    finally:
        invariant(repo,manifest)
        (evidence/"diff-fixture-final.json").write_text(json.dumps(read_snapshot(repo),indent=2))
if __name__=="__main__":main()
