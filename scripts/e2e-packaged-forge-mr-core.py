"""One representative signed MR read-only AX journey; no OCR fallback, no AI run."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time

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
    # Match the exact accessible aggregate summary only after independently
    # verifying the whole immutable comparison: one file, one addition and
    # one deletion. No path filter can hide other changed files.
    require(git(linked,"diff","--numstat","--no-renames",v["base"],v["head"])==b"1\t1\tfixture.txt\n",
            "actual immutable comparison line counts or path differ")
    require(git(linked,"show",":fixture.txt")==b"local-staged\n" and (Path(linked)/"fixture.txt").read_bytes()==b"local-unstaged\n","actual staged and working fixture not independent")
    require(git(linked,"status","--porcelain")==b"MM fixture.txt\n" and git(repo,"status","--porcelain")==b"","wrong dirty comparison fixture")
    require(git(linked,"branch","--show-current").strip().decode()==BRANCH and git(repo,"branch","--show-current").strip()==b"main","wrong actual branches")
    result=[]
    for p in (repo,linked):
        require(git(p,"remote","get-url","origin").strip().decode()==ORIGIN,"unexpected remote")
        result.append(hashlib.sha256(b"\0".join([git(p,"rev-parse","HEAD"),git(p,"ls-files","--stage"),git(p,"status","--porcelain"),(Path(p)/"fixture.txt").read_bytes(),git(p,"remote","get-url","origin")])).hexdigest())
    return result

PREVIEW_REPO_LINE=re.compile(r"\s*team/project\s*!4\s*Open\s*")

def observe_exact_visible_text(ui,expected,*,ancestor=None,region=None,timeout=25,repo_line=False):
    """Passive exact AX text proof, never an input target. WebKit paragraph
    names may be empty although the read-only Text interface has the value.
    Keep actual same-surface text nodes, not substring/OCR matches."""
    require(isinstance(expected,tuple) and expected and all(isinstance(x,str) and x for x in expected),"exact text values required")
    deadline=time.monotonic()+timeout
    while True:
        # A WebKit container may expose the source's adjacent spans as one
        # accessible text run with absent or variable whitespace. Only for
        # this exact synthetic preview line, match the full ordered
        # repo/IID/status string, not a substring or an arbitrary name.
        names=ui.ax.scan(None,None) if repo_line else ui.ax.scan(set(expected))
        needles=("team/project","!4","Open") if repo_line else expected
        texts=ui.ax.scan(set(),text_needles=needles,text_only=True)
        found=[]
        relevant=[]
        if repo_line:require(ancestor is not None and ancestor[1]=={"Add Watch"},"preview line must be scoped to exact Add Watch dialog")
        for n in names+texts:
            if not (n.states.get("VISIBLE") is True and n.states.get("SHOWING") is True and n.states.get("EDITABLE") is False and n.states.get("DEFUNCT") is False and n.rect is not None):continue
            if ancestor and not any(role in ancestor[0] and name in ancestor[1] for role,name in n.ancestry):continue
            x,y,w,h=n.rect
            if region and not (region[0]<=x and region[1]<=y and x+w<=region[2] and y+h<=region[3]):continue
            values=tuple(v for v in (n.name,n.text) if isinstance(v,str))
            if repo_line and any(any(token in value for token in needles) for value in values) and n not in relevant:relevant.append(n)
            if not any(value in expected or (repo_line and PREVIEW_REPO_LINE.fullmatch(value)) for value in values):continue
            if n not in found:found.append(n)
        if found:
            # Passive proof may have a parent/child duplicate; record exact
            # nodes, without converting an observation into a click target.
            for n in found[:8]:ui._record(n,"Exact visible text: "+expected[0])
            return
        if time.monotonic()>=deadline:
            for n in relevant[:8]:ui._record(n,"Unmatched preview repository AX candidate (failure only)")
            raise ValueError("exact visible scoped AX text not exposed: "+expected[0])
        time.sleep(.25)

def exact_mr_row_id(url):
    require(url==URL,"only exact synthetic MR4 URL is accepted")
    return "my-work-"+re.sub(r"[^A-Za-z0-9_-]","_",url)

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
        observe_exact_visible_text(ui,(TITLE,),ancestor=dialog)
        # Hosted WebKit AX exposes the canonical URL input and title, but
        # not the inline preview repository/IID/status spans (raw #75). Do
        # not count those labels as an observed visual assertion in this
        # representative core lane. The independent Watch lane owns visual
        # preview labels. Identity here is proved by the native canonical
        # request, exact persisted Watch URL and exact source-derived row/tab
        # IDs, with the actual Git comparison oracle below.
        wait_watches(read_watches,[],initially_absent=True)
        ui.control("Watch MR",core.BUTTON,ancestor=dialog,click=True)
        preserved=wait_watches(read_watches,[URL])
        # The virtualized listbox can have extents taller than the viewport.
        # The row itself must be visible, exact source ID, and descendant of
        # the real "Your work" listbox. Never use its clipped parent's bounds.
        ui.control_by_id(exact_mr_row_id(URL),"option",click=True,ancestor=(core.LIST,{"Your work"}))
        ui.control_by_id(core.work_document_tab_id(IDENTITY),"tab",ui.navigation_region(),positive=("SELECTED",))
        observe_exact_visible_text(ui,(BRANCH,),region=ui.navigation_region())
        observe_exact_visible_text(ui,("main",),region=ui.navigation_region())
        unchanged()
        ui.record("GE-MR-001","actual signed exact MR tab and branches via explicit Watch",{"watch":preserved,"base":v["base"],"head":v["head"],"snapshot":before,"previewIdentityScope":"exact URL, app-attributed canonical provider response, observed title, explicit persisted Watch and exact row/tab IDs; inline preview repository/IID/status not visually asserted"})
        # Known complete response has exactly one changed file. Missing counts
        # or any alternative label are not treated as proof.
        result=core.mr_diff_path(ui,mr_identity=IDENTITY,filename="fixture.txt",old_token="before",new_token="after",assert_fixture_identity=unchanged,changes_label="Changes (1)")
        driver.last.update({"ocrFallback":False,"lastAXObservation":result["observations"][-1]})
        ui.record("GE-DIF-001","actual signed immutable MR Diff exact before and after source",{"diff":result,"base":v["base"],"head":v["head"],"snapshot":before})
        ui.control("Review",core.BUTTON,ui.navigation_region(),click=True,ancestor=({"navigation","landmark","panel","section"},{"Review sections"}))
        ui.control_by_id(core.work_document_tab_id(IDENTITY),"tab",ui.navigation_region(),positive=("SELECTED",))
        ui.control("Review",core.BUTTON,ui.navigation_region(),positive=("PRESSED",),ancestor=({"navigation","landmark","panel","section"},{"Review sections"}))
        observe_exact_visible_text(ui,("Quick Run",))
        unchanged()
        ui.record("GE-AI-001","actual signed MR Review Quick Run entry only",{"base":v["base"],"head":v["head"],"snapshot":before,"noAiRun":True})
    except Exception:
        driver.screenshot("mr-core-failure")
        with (driver.evidence/"signed-forge-mr-core-identity-diagnostics.json").open("x") as output:
            json.dump(ui.identity_notes,output,indent=2)
        raise
    finally:
        with (driver.evidence/"signed-forge-mr-core-ax-controls.json").open("x") as output:
            json.dump(ui.events,output,indent=2)
        unchanged()
