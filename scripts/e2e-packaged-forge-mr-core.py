"""One representative signed MR read-only AX journey; no OCR fallback, no AI run."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

HOST="gitlab.e2e.test"
URL=f"https://{HOST}/team/project/-/merge_requests/4"
TITLE="Synthetic change 4"
IDENTITY=[HOST,"team/project",4]
ORIGIN=f"https://{HOST}/team/project.git"
BRANCH="fixture/change-4"

def require(ok,reason):
    if not ok:raise ValueError(reason)

def load_exact(root,manifest):
    root=Path(root);manifest=Path(manifest)
    require(root==Path("/forge-root") and root.resolve(strict=True)==root,"wrong exact Forge root")
    require(manifest==root/"mr-core-comparison.json" and manifest.resolve(strict=True)==manifest and manifest.is_file(),"wrong comparison manifest")
    st=manifest.stat()
    require(st.st_uid==os.getuid() and st.st_mode&0o077==0 and st.st_size<16384,"comparison manifest not owner-private")
    v=json.loads(manifest.read_bytes())
    require(set(v)=={"repo","linked","base","head","sourceBranch","file"},"unexpected exact fixture fields")
    require(v["sourceBranch"]==BRANCH and v["file"]=="fixture.txt","wrong comparison identity")
    require(all(re.fullmatch(r"[a-f0-9]{40}",v[k]) for k in ("base","head")) and v["base"]!=v["head"],"invalid comparison commits")
    repo,linked=Path(v["repo"]),Path(v["linked"])
    for p,name in ((repo,"FixtureCheckout"),(linked,"FixtureLinked")):
        require(p.name==name and re.fullmatch(r"signed-forge-[A-Za-z0-9]{6}",p.parent.name) is not None and p.parent.parent==root and p.resolve(strict=True)==p and p.is_dir(),"comparison checkout outside fixture")
        require(p.stat().st_uid==os.getuid() and p.parent.stat().st_uid==os.getuid() and p.parent.stat().st_mode&0o077==0,"comparison directory outside private owner parent")
    require(repo.parent==linked.parent,"comparison checkouts not same fixture")
    return v

def git(p,*args):
    return subprocess.check_output(["/usr/bin/git","--no-optional-locks","-C",p,*args],env={"PATH":"/usr/bin:/bin","HOME":os.environ["HOME"],"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":"/dev/null","GIT_ALLOW_PROTOCOL":"file","LC_ALL":"C"},timeout=10)

def snapshot(v):
    repo,linked=v["repo"],v["linked"]
    require(git(repo,"rev-parse","HEAD").strip().decode()==v["base"] and git(linked,"rev-parse","HEAD").strip().decode()==v["head"],"actual comparison commits changed")
    require(git(linked,"show",v["base"]+":fixture.txt")==b"before\n" and git(linked,"show",v["head"]+":fixture.txt")==b"after\n","actual remote immutable bytes differ")
    require(git(linked,"show",":fixture.txt")==b"local-staged\n" and (Path(linked)/"fixture.txt").read_bytes()==b"local-unstaged\n","actual staged and working fixture not independent")
    require(git(linked,"status","--porcelain")==b"MM fixture.txt\n" and git(repo,"status","--porcelain")==b"","wrong dirty comparison fixture")
    require(git(linked,"branch","--show-current").strip().decode()==BRANCH and git(repo,"branch","--show-current").strip()==b"main","wrong actual branches")
    result=[]
    for p in (repo,linked):
        require(git(p,"remote","get-url","origin").strip().decode()==ORIGIN,"unexpected remote")
        result.append(hashlib.sha256(b"\0".join([git(p,"rev-parse","HEAD"),git(p,"ls-files","--stage"),git(p,"status","--porcelain"),(Path(p)/"fixture.txt").read_bytes(),git(p,"remote","get-url","origin")])).hexdigest())
    return result

def run(driver,core,adapter,read_watches,wait_watches):
    root=Path(os.environ["GE_UI_ROOT"])
    v=load_exact(root,root/"mr-core-comparison.json")
    before=snapshot(v)
    def unchanged():
        require(snapshot(v)==before,"real Git comparison snapshot changed")
    ui=core.CoreAX(driver,adapter,root=root,profile=Path(os.environ["GE_UI_PROFILE"]))
    try:
        ui.wait_ready()
        # The fixed reviewed application accelerator opens My Work; all later
        # targets are unique native accessibility controls, not OCR.
        driver.keys("ctrl+shift+m")
        ui.control("Watch MR",core.BUTTON,click=True)
        ui.control("Add Watch",core.BUTTON,click=True)
        dialog=(core.DIALOG,{"Add Watch"})
        ui.control("Merge request URL",core.ENTRY,ancestor=dialog,positive=("FOCUSED",))
        driver.type_text(URL)
        ui.control("Merge request URL",core.ENTRY,ancestor=dialog,value=URL)
        ui.control("Verify link",core.BUTTON,ancestor=dialog,click=True)
        ui.control(TITLE,core.TEXT,ancestor=dialog)
        ui.control("team/project",core.TEXT,ancestor=dialog)
        ui.control(HOST,core.TEXT,ancestor=dialog)
        wait_watches(read_watches,[],initially_absent=True)
        ui.control("Watch MR",core.BUTTON,ancestor=dialog,click=True)
        preserved=wait_watches(read_watches,[URL])
        listbox=ui.control("Your work",core.LIST)
        ui.structural(TITLE,core.OPTION,(core.LIST,{"Your work"}),region=listbox,click=True)
        ui.control_by_id(core.work_document_tab_id(IDENTITY),"tab",ui.navigation_region(),positive=("SELECTED",))
        ui.control(BRANCH,core.TEXT)
        ui.control("main",core.TEXT)
        unchanged()
        ui.record("GE-MR-001","actual signed exact MR tab and branches via explicit Watch",{"watch":preserved,"base":v["base"],"head":v["head"],"snapshot":before})
        # Known complete response has exactly one changed file. Missing counts
        # or any alternative label are not treated as proof.
        result=core.mr_diff_path(ui,mr_identity=IDENTITY,filename="fixture.txt",old_token="before",new_token="after",assert_fixture_identity=unchanged,changes_label="Changes (1)")
        driver.last.update({"ocrFallback":False,"lastAXObservation":result["observations"][-1]})
        ui.record("GE-DIF-001","actual signed immutable MR Diff exact before and after source",{"diff":result,"base":v["base"],"head":v["head"],"snapshot":before})
        ui.control("Review",core.BUTTON,ui.navigation_region(),click=True,ancestor=({"navigation","landmark","panel","section"},{"Review sections"}))
        ui.control_by_id(core.work_document_tab_id(IDENTITY),"tab",ui.navigation_region(),positive=("SELECTED",))
        ui.control("Quick Run",core.TEXT)
        unchanged()
        ui.record("GE-AI-001","actual signed MR Review Quick Run entry only",{"base":v["base"],"head":v["head"],"snapshot":before,"noAiRun":True})
    finally:
        with (driver.evidence/"signed-forge-mr-core-ax-controls.json").open("x") as output:
            json.dump(ui.events,output,indent=2)
        unchanged()
