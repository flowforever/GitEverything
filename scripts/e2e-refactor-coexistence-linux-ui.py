"""Real owned window pointer and keyboard interaction; visible UI + disk oracle."""
import json
from pathlib import Path
from dataclasses import asdict
from ui_driver import ExternalUIDriver
from diff_ax import AccessibilityObserver, Unavailable

d=ExternalUIDriver.from_env();d.verify();d.screenshot('preview-initial')
a=AccessibilityObserver(d)
roles=('push button','toggle button','radio button','page tab','tab')
def snapshot(label):
    d.screenshot(label)
    try:
        nodes=a.scan(full=True)
        Path('/evidence/'+label+'-ax.json').write_text(json.dumps([asdict(n) for n in nodes],indent=2))
    except Unavailable as ex:
        Path('/evidence/'+label+'-ax-unavailable.txt').write_text(str(ex))

# Native application shortcut; positively confirm actual destination, not
# merely that the chord was sent. Capture the screenshot/tree even on failure.
d.keys('ctrl+comma')
snapshot('preview-after-settings-key')
w,h=d.geometry()
try:
    appearance=a.click('Appearance',roles)
    dark=a.click('Dark',roles)
    result={'modality':'actual AT-SPI + X11 pointer','appearance':appearance,'dark':dark}
except Unavailable as ex:
    # The old job demonstrated a visible real window but no exact AX locator.
    # This is a distinct visible-only journey, NOT an accessibility pass.
    # If Settings wasn't opened, reach it via the real My Work toolbar button.
    snapshot('preview-ax-locator-failed')
    try:
        d.expect_text('Appearance',timeout=3,region=(0,0,w//2,h))
    except ValueError:
        d.click_text('Settings',region=(w//2,0,w,min(h,100)))
    a_box=d.click_text('Appearance',region=(0,0,w//2,h))
    scheme=d.expect_text('Color scheme')
    x0,y0,x1,y1=scheme
    dark_box=d.click_text('Dark',region=(x0,max(0,y0),w,min(h,y1+220)))
    result={'modality':'actual visible OCR + X11 pointer; NO AX assertion','axUnavailable':str(ex),'appearanceBounds':a_box,'colorSchemeBounds':scheme,'darkBounds':dark_box}
d.screenshot('preview-dark')
Path('/evidence/preview-actual-ui.json').write_text(json.dumps(result,indent=2))
