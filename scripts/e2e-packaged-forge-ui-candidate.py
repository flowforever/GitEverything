"""External actual signed-package UI subjourneys; non-admitting candidate.

The separate shared ExternalUIDriver must already have bound the verified
signed executable/process and exact foreground X11 window in an isolated
fixture container. No DOM, IPC, profile writes, or public provider traffic.
This script deliberately fails closed when an OCR target is missing/ambiguous.
"""
import importlib.util
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

GL = "gitlab.e2e.test"
URL = lambda iid: f"https://{GL}/team/project/-/merge_requests/{iid}"
EMPTY_WATCH = "No watched merge requests"

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def exact_private_settings(root, settings_dir):
    root, settings_dir = Path(root), Path(settings_dir)
    require(root.is_absolute() and root.resolve(strict=True) == root, "noncanonical fixture root")
    require(settings_dir.is_absolute() and settings_dir.resolve(strict=True) == settings_dir,
            "noncanonical profile directory")
    require(settings_dir.is_relative_to(root) and settings_dir != root,
            "profile not owned by exact fixture")
    require(root.stat().st_uid == os.getuid(), "fixture root owner mismatch")
    settings = settings_dir / "settings.json"
    require(settings.is_file() and not settings.is_symlink() and settings.resolve(strict=True) == settings,
            "actual settings file absent/redirected")
    require(settings.stat().st_uid == os.getuid() and settings.stat().st_size < 4 * 1024 * 1024,
            "unexpected profile file size/ownership")
    raw = settings.read_bytes()
    data = json.loads(raw)
    value = data.get("settings", {}).get("myWorkWatchedMergeRequests")
    if value is not None:
        require(isinstance(value, list) and all(isinstance(x, str) for x in value),
                "invalid actual persisted Watch array")
        require(len(value) == len(set(value)), "duplicate actual persisted Watch")
        require(all(x in (URL(4), URL(264)) for x in value),
                "profile has unexpected non-fixture Watch")
    # Do not disclose unrelated settings or any auth/profile contents.
    return value, hashlib.sha256(raw).hexdigest()

def wait_watches(read, expected, *, initially_absent=False, timeout=12):
    deadline = time.monotonic() + timeout
    while True:
        value, digest = read()
        if value == expected or (initially_absent and expected == [] and value is None):
            return {"actualPersistedWatches": value, "settingsSha256": digest}
        if time.monotonic() >= deadline:
            raise ValueError("Actual persisted Watch array did not match exact expected synthetic URLs")
        time.sleep(.25)

def wait_exact_count(driver, phrase, count, region, timeout=30):
    require(count > 0, "OCR non-recognition cannot prove absence")
    deadline = time.monotonic() + timeout
    while True:
        matches = driver._observe(phrase, region)
        if len(matches) == count and len(set(matches)) == count:
            return matches
        if time.monotonic() >= deadline:
            raise ValueError(f"Exact visible occurrence count differs for {phrase!r}: {len(matches)}")
        time.sleep(.4)

def right_click_exact(driver, phrase, region):
    x0,y0,x1,y1=driver.expect_text(phrase,region=region)
    driver.verify()
    x,y=(x0+x1)//2,(y0+y1)//2
    w,h=driver.geometry()
    require(0 <= x < w and 0 <= y < h, "native secondary click outside exact app window")
    subprocess.run(["xdotool","mousemove","--window",str(driver.window_id),str(x),str(y),"click","3"],
                   check=True,timeout=15)

def regions(driver):
    w,h=driver.geometry()
    require(w >= 1024 and h >= 700, "fixture window too small for unambiguous external target")
    # Fixed regions only delimit UI zones; each target coordinate comes from
    # exact actual OCR. A differently arranged layout fails, never guesses.
    return {
        "queue":(0,0,w//3,h),
        "top":(w//5,0,w,min(h,170)),
        "modal":(w//5,h//5,4*w//5,4*h//5),
        "list":(w//5,min(h,170),w,h),
    }

DIALOG_ROLES={"dialog","alert"}
BUTTON_ROLES={"button","push button","toggle button"}
def verify_link_ax(ui,iid):
    dialog=(DIALOG_ROLES,{"Add Watch"})
    ui.control("Merge request URL",{"entry","text"},ancestor=dialog,value=URL(iid),positive=("FOCUSED",))
    ui.control("Verify link",BUTTON_ROLES,ancestor=dialog,click=True)

def preview_watch(driver, position, iid,ui):
    driver.click_text("Add Watch",region=position["top"])
    driver.expect_text("Merge request URL",region=position["modal"])
    # Release source Input autoFocus={true} for explicit manual Add Watch.
    # Verify the real user-visible Verify link control after typing.
    driver.type_text(URL(iid))
    verify_link_ax(ui,iid)
    driver.expect_text(f"Synthetic change {iid}",region=position["modal"])
    driver.expect_text("team/project",region=position["modal"])
    driver.expect_text(GL,region=position["modal"])

def watch_journey(driver, read,ui):
    position=regions(driver)
    # Caller enters My Work in horizontal layout through actual UI. No
    # hidden setting assignment. These visible anchors establish the context.
    driver.expect_text("My Merge Requests",region=position["queue"])
    driver.click_text("Watched",region=position["queue"])
    driver.expect_text("Add Watch",region=position["top"])
    driver.expect_text(EMPTY_WATCH,region=position["list"])
    before=wait_watches(read,[],initially_absent=True)
    preview_watch(driver,position,4,ui)
    preview=wait_watches(read,[],initially_absent=True)
    ui.control("Cancel",BUTTON_ROLES,ancestor=(DIALOG_ROLES,{"Add Watch"}),click=True)
    driver.expect_text(EMPTY_WATCH,region=position["list"])
    cancelled=wait_watches(read,[],initially_absent=True)
    driver.record("GE-MY-005","actual signed Watch manual preview and cancel preserve empty Watched queue",
                  {"before":before,"preview":preview,"cancelled":cancelled})
    preview_watch(driver,position,4,ui)
    wait_watches(read,[],initially_absent=True)
    ui.control("Watch MR",BUTTON_ROLES,ancestor=(DIALOG_ROLES,{"Add Watch"}),click=True)
    saved=wait_watches(read,[URL(4)])
    driver.expect_text("Synthetic change 4",region=position["list"])
    driver.record("GE-MY-005","actual signed explicit Watch persists exact open MR once",
                  saved)
    preview_watch(driver,position,264,ui)
    wait_watches(read,[URL(4)])
    ui.control("Watch MR",BUTTON_ROLES,ancestor=(DIALOG_ROLES,{"Add Watch"}),click=True)
    saved=wait_watches(read,[URL(4),URL(264)])
    driver.click_text("Merged",region=position["top"])
    driver.expect_text("Synthetic change 264",region=position["list"])
    driver.record("GE-MY-005","actual signed merged watch appears in Merged status",
                  saved)
    driver.click_text("Closed",region=position["top"])
    driver.expect_text(EMPTY_WATCH,region=position["list"])
    driver.click_text("Add Watch",region=position["top"])
    driver.expect_text("Merge request URL",region=position["modal"])
    driver.type_text(URL(272))
    verify_link_ax(ui,272)
    driver.expect_text("This merge request is closed.",region=position["modal"])
    unchanged=wait_watches(read,[URL(4),URL(264)])
    ui.control("Cancel",BUTTON_ROLES,ancestor=(DIALOG_ROLES,{"Add Watch"}),click=True)
    driver.expect_text(EMPTY_WATCH,region=position["list"])
    driver.record("GE-MY-005","actual signed closed input refuses Watch, saved open and merged URLs unchanged",unchanged)
    driver.click_text("Open",region=position["top"])
    right_click_exact(driver,"Synthetic change 4",position["list"])
    # If the OS popup has a different XID, shared driver must refuse rather
    # than posting to an unrelated window. Actual menu is required.
    driver.click_text("Stop watching")
    removed=wait_watches(read,[URL(264)])
    driver.expect_text(EMPTY_WATCH,region=position["list"])
    driver.record("GE-MY-005","actual signed stop watching removes only selected exact open URL",removed)
    # Restart persistence and full clipboard qualification are separate.

PROVIDER_ROLES={"combo box","combo","button","menu button"}
def provider_nodes(ui,click=False):
    rows=ui.ax.scan({"Work provider"},PROVIDER_ROLES)
    return [n for n in rows if n.name=="Work provider" and n.attrs.get("tag")=="select" and n.states.get("VISIBLE") is True and n.states.get("SHOWING") is True and n.rect is not None and (not click or n.states.get("ENABLED") is True and n.states.get("SENSITIVE") is True)]

def click_provider(ui):
    ui._act(lambda:provider_nodes(ui,click=True),"Exact native provider select",click=True)

def exact_provider_selection(ui,expected,timeout=20):
    """User-visible label of a uniquely identified actual select. The hosted
    WebKit exposes the rendered value but not a selected-child interface.
    Only the select's content box is OCR'd; no whole-window label fallback."""
    require(expected in ("All providers","GitHub","GitLab"),"unsupported exact provider")
    # Source is a native select with aria-label 'Work provider'. Match that
    # owned widget, not its label elsewhere. This observation does not click.
    deadline=time.monotonic()+timeout
    while True:
        choices=provider_nodes(ui)
        require(len(choices)<=1,"ambiguous provider select")
        if len(choices)==1:
            n=choices[0];x,y,w,h=n.rect
            # Verified on the exact failed run screenshot: leave the native
            # caret and border out; actual AX rectangle, no screen guess.
            require(w>=76 and h>=22,"provider select too small for exact label crop")
            region=(x+8,y+4,x+w-22,y+h-4)
            ui._record(n,"Exact selected provider: "+expected)
            matches=ui.d._observe(expected,region)
            if len(matches)==1:
                ui.events[-1]["selectedValueObservation"]={**ui.d.last,"scope":"exact visible native provider select content box"}
                return
            # Keep unsuccessful observation as diagnostic, not selected value.
            ui.events[-1]["semanticTarget"]="Provider value not yet observed"
        if time.monotonic()>=deadline:raise ValueError("actual exact selected provider not exposed: "+expected)
        time.sleep(.25)


def mywork_journey(driver,ui):
    position=regions(driver)
    # The vertical overview authored scope is required; caller may use actual
    # layout UI before entering. We never infer a scope from a fixture response.
    ui.control("Use vertical tabs",BUTTON_ROLES,click=True)
    ui.control("Use compact vertical tabs",BUTTON_ROLES)
    scope=({"group","grouping","panel","section"},{"Personal merge request scope"})
    ui.control("My MRs",BUTTON_ROLES,ancestor=scope,click=True)
    # Verify the observed accessibility pressed/checked state, not merely
    # a pointer click or the fixture result.
    deadline=time.monotonic()+20
    while True:
        rows=ui.ax.scan({"My MRs"},BUTTON_ROLES)
        exact=[n for n in rows if n.name=="My MRs" and n.states.get("VISIBLE") is True and n.states.get("SHOWING") is True and any(role in scope[0] and name in scope[1] for role,name in n.ancestry)]
        require(len(exact)<=1,"ambiguous authored scope")
        if len(exact)==1 and (exact[0].states.get("PRESSED") is True or exact[0].states.get("CHECKED") is True):
            ui._record(exact[0],"My MRs pressed/checked");break
        if time.monotonic()>=deadline:raise ValueError("actual My MRs authored selection not exposed")
        time.sleep(.25)
    exact_provider_selection(ui,"All providers")
    driver.keys("ctrl+f")
    driver.type_text("Synthetic change 257")
    matches=wait_exact_count(driver,"Synthetic change 257",4,position["list"])
    driver.record("GE-MY-001","actual signed My MRs shows four same-title cross-provider/repository rows",
                  {"actualDistinctVisibleTitleBoxes":[list(x) for x in matches],
                   "fixtureJournalRequired":True})
    # Provider dropdown is an actual native select. The fixed option order is
    # reviewed from published source: All providers, GitHub, GitLab.
    click_provider(ui)
    driver.keys("Home","Down","Return")
    exact_provider_selection(ui,"GitHub")
    boxes=wait_exact_count(driver,"Synthetic change 257",2,position["list"])
    driver.record("GE-MY-001","actual signed GitHub provider filter reduces visible matching rows to two",
                  {"actualDistinctVisibleTitleBoxes":[list(x) for x in boxes],
                   "fixtureJournalRequired":True})
    click_provider(ui)
    driver.keys("Home","Down","Down","Return")
    exact_provider_selection(ui,"GitLab")
    boxes=wait_exact_count(driver,"Synthetic change 257",2,position["list"])
    driver.record("GE-MY-001","actual signed GitLab provider filter reduces visible matching rows to two",
                  {"actualDistinctVisibleTitleBoxes":[list(x) for x in boxes],
                   "fixtureJournalRequired":True})
    click_provider(ui)
    driver.keys("Home","Return")
    exact_provider_selection(ui,"All providers")
    boxes=wait_exact_count(driver,"Synthetic change 257",4,position["list"])
    driver.record("GE-MY-001","actual signed All providers restores four exact visible matching rows",
                  {"actualDistinctVisibleTitleBoxes":[list(x) for x in boxes],
                   "fixtureJournalRequired":True})
    # Title boxes alone are not full host/IID/row identity proof. Actual
    # fixture journal and positive group/identity evidence remain necessary.

def verify_visible_accounts(driver):
    w,h=driver.geometry()
    driver.keys("ctrl+comma")
    driver.click_text("Accounts",region=(0,0,w//3,h))
    account_region=(w//5,0,w,h)
    driver.expect_text(GL,region=account_region)
    account_boxes=wait_exact_count(driver,"fixture-user",2,account_region)
    proof={"scope":"actual signed Accounts UI positive synthetic account observations",
           "syntheticLogin":"fixture-user","actualVisibleAccountBoxes":[list(x) for x in account_boxes],
           "gitlabHost":GL,"observation":driver.last}
    out=Path(os.environ["GE_UI_EVIDENCE"]).resolve(strict=True)
    with (out/"signed-forge-accounts-ui.json").open("x",encoding="utf-8") as f:json.dump(proof,f,sort_keys=True)

def main():
    require(len(sys.argv)==2 and sys.argv[1] in ("watch","mywork","mr-core"),"explicit isolated subjourney required")
    # Imported only from the reviewed shared file in the same test checkout.
    source=Path(__file__).with_name("e2e-packaged-ui-driver.py")
    require(source.is_file() and not source.is_symlink(),"shared external driver not integrated")
    spec=importlib.util.spec_from_file_location("external_ui_driver",source)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    driver=module.ExternalUIDriver.from_env()
    def load(name,filename):
        spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
        obj=importlib.util.module_from_spec(spec);sys.modules[name]=obj;spec.loader.exec_module(obj);return obj
    core=load("forge_core_ax","e2e-packaged-ax-core.py")
    adapter=load("forge_core_ax_adapter","e2e-packaged-diff-ax.py")
    if sys.argv[1]=="mr-core":
        # AX-only core never calls OCR readiness or navigation.
        journey=load("forge_mr_core","e2e-packaged-forge-mr-core.py")
        root=os.environ["GE_PACKAGED_ROOT"];settings=os.environ["GD_SETTINGS_DIR"]
        journey.run(driver,core,adapter,lambda:exact_private_settings(root,settings),wait_watches)
        return
    # The first published-package pilot had a real visible window before React's navigation was initialized.
    driver.wait_ready()
    verify_visible_accounts(driver)
    driver.keys("ctrl+shift+m")  # reviewed production Open My Works accelerator
    ui=core.CoreAX(driver,adapter,root=Path(os.environ["GE_UI_ROOT"]),profile=Path(os.environ["GE_UI_PROFILE"]))
    try:
        if sys.argv[1]=="watch":
            root=os.environ["GE_PACKAGED_ROOT"];settings=os.environ["GD_SETTINGS_DIR"]
            watch_journey(driver,lambda:exact_private_settings(root,settings),ui)
        else: mywork_journey(driver,ui)
    except Exception:
        driver.screenshot("forge-ax-failure")
        raise
    finally:
        with (driver.evidence/"signed-forge-ax-actions.json").open("x") as output:json.dump(ui.events,output,indent=2)

if __name__=="__main__":main()
