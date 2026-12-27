"""Actual native pointer controls via the existing read-only AX observer."""
import json,os,time
from pathlib import Path
from ui_driver import ExternalUIDriver
from diff_ax import AccessibilityObserver

d=ExternalUIDriver.from_env();d.verify();d.screenshot('preview-initial')
a=AccessibilityObserver(d)
# Ctrl+, is a native application chord, no DOM/IPC or focus injection.
d.keys('ctrl+comma')
roles=('push button','toggle button','radio button','page tab','tab')
appearance=a.click('Appearance',roles)
color=a.expect('Color scheme',('label','heading','paragraph','static','text','section'))
dark=a.click('Dark',roles)
d.screenshot('preview-dark')
Path('/evidence/preview-actual-ax.json').write_text(json.dumps({'appearance':appearance,'colorScheme':color,'dark':dark},indent=2))
