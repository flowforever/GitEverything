"""Actual external package global App journey. Partial named observations only.
No DOM, direct app store writes, fake results, or whole-case admission.
"""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import time

def load():
    spec=importlib.util.spec_from_file_location("external_ui", "/ui-driver.py")
    driver=importlib.util.module_from_spec(spec);spec.loader.exec_module(driver);return driver

def wait_setting(profile, predicate, timeout=20):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        try:
            settings=json.loads((profile/"settings.json").read_text())["settings"]
            if predicate(settings): return settings
        except (OSError,ValueError,KeyError):pass
        time.sleep(.3)
    raise ValueError("Actual persisted fixture preference did not reach expected state")

def mean(path):
    return float(subprocess.check_output(["convert",str(path),"-colorspace","Gray","-format","%[fx:mean]","info:"],text=True))

def main():
    case=os.environ["GE_UI_CASE"]
    assert case in ("global-app","fresh-app")
    if sys.argv[1:]==["--seed"]:return
    assert not sys.argv[1:]
    d=load().ExternalUIDriver.from_env()
    profile=Path(os.environ["GE_UI_PROFILE"]); repo=Path(os.environ["GE_UI_REPO"])
    assert repo.name=="FixtureRepo"
    d.open_repositories()
    d.expect_repositories_surface()
    if case=="fresh-app":
        d.record("GE-APP-001","released package displays real Repositories entry from synthetic privacy-off empty-recent profile",{"freshFixture":True,"noNativePickerClaim":True})
    else:
        d.expect_text("FixtureRepo")
        d.record("GE-APP-001","released package opens real Repositories with exact seeded fixture visible",{"fixture":str(repo),"registrationWasSeeded":True})
    # The actual release intentionally suppresses bare keys in editable
    # fields; Repositories autofocused its search input on both hosted runs.
    d.focus_repositories_heading()
    d.keys("F1")
    d.expect_text("Search help")
    d.record("GE-APP-010","actual F1 opens visible user guide search",{"language":"en","translationParityNotClaimed":True})
    # Help/search may also be editable. Use pointer navigation for setup,
    # then a real focused shortcut from a noneditable heading.
    d.open_repositories()
    d.expect_repositories_surface()
    d.focus_repositories_heading()
    d.keys("ctrl+comma")
    # On a normal settings sidebar Appearance is an actual visible category.
    d.click_text("Appearance")
    d.expect_text("Color scheme")
    light=d.screenshot("appearance-light")
    light_mean=mean(light)
    # Exact visible labels, one unique match; no blind guessed control points.
    d.click_text("Dark")
    wait_setting(profile,lambda s:s.get("theme")=="dark")
    d.expect_text("Color scheme")
    dark=d.screenshot("appearance-dark")
    dark_mean=mean(dark)
    assert light_mean-dark_mean>.12, (light_mean,dark_mean)
    d.record("GE-APP-007","actual released Settings dark theme persists and visible pixel luminance changes",{"lightMean":light_mean,"darkMean":dark_mean,"scope":"single settings surface, not all themes or contrast"})
    d.click_text("Light")
    wait_setting(profile,lambda s:s.get("theme")=="light")
    d.expect_text("Color scheme")
    light2=d.screenshot("appearance-light-restored")
    restored=mean(light2)
    assert restored-dark_mean>.12, (restored,dark_mean)
    d.record("GE-APP-007","actual released Settings returns to persisted light with pixel evidence",{"restoredMean":restored,"darkMean":dark_mean})
    d.keys("ctrl+t")
    d.expect_repositories_surface()
    if case=="global-app":
        d.expect_text("FixtureRepo")
    d.record("GE-APP-004","actual global Repositories Settings Help tab navigation returns to same fixture list",{"scope":"visible navigation only; no close/dedupe/restore claim"})
    # A visible shortcuts dialog is an actual positive result; no claim of
    # keyboard-only complete flow or Escape focus-restoration correctness.
    d.focus_repositories_heading()
    d.keys("ctrl+slash")
    d.expect_text("Keyboard shortcuts")
    d.record("GE-APP-008","actual keyboard shortcuts dialog opens via assigned key",{"scope":"dialog open only; known focus gap not claimed"})

if __name__=="__main__":main()
