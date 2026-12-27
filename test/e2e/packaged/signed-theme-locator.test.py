"""Static guard for signed external locator correction; not native E2E."""
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[3]
class ThemeLocator(unittest.TestCase):
    def test_actual_exact_actionable_buttons_and_durable_preference_oracles_retained(self):
        win=(ROOT/'scripts/e2e-packaged-windows-ui.ps1').read_text()
        mac=(ROOT/'scripts/e2e-packaged-macos-ui.sh').read_text()
        swift=(ROOT/'test/e2e/packaged/signed-macos-external-ui.swift').read_text()
        self.assertIn("Observe 'Dark' 'settings-color-scheme' 'ControlType.Button'",win)
        self.assertIn("Invoke-Exact 'Dark';Wait-Theme 'dark';$dark=Observe 'Dark' 'settings-dark' 'ControlType.Button'",win)
        self.assertIn("Invoke-Exact 'Light';Wait-Theme 'light';$light=Observe 'Light' 'settings-light' 'ControlType.Button'",win)
        self.assertNotIn("Observe 'Color scheme'",win)
        self.assertIn("observe 'Dark' 'settings-color'",mac)
        self.assertIn("activate-theme 'Dark'",mac);self.assertIn("wait_theme dark",mac);self.assertIn("observe 'Dark' 'settings-dark'",mac)
        self.assertIn("activate-theme 'Light'",mac);self.assertIn("wait_theme light",mac);self.assertIn("observe 'Light' 'settings-light'",mac)
        self.assertNotIn("observe 'Color scheme'",mac)
        self.assertIn('press:op=="press" || actionableControl',swift)
        self.assertIn('need(rect.contains(box),"settings control not fully visible in exact owned window")',swift)
        self.assertIn('AXUIElementPerformAction(node,kAXPressAction',swift)
    def test_fixed_native_activation_and_focus_guard(self):
        win=(ROOT/'scripts/e2e-packaged-windows-ui.ps1').read_text()
        mac=(ROOT/'scripts/e2e-packaged-macos-ui.sh').read_text()
        swift=(ROOT/'test/e2e/packaged/signed-macos-external-ui.swift').read_text()
        self.assertIn("elseif ($label -cin @('Dark','Light')",win)
        self.assertLess(win.index('Focus-Noneditable $label $name'),win.index("SendWait(' ')"))
        self.assertIn("(@($focused.GetRuntimeId()) -join ',') -cne ($rid -join ',')",win)
        self.assertIn("$app.MainWindowHandle -ne $hwnd",win)
        self.assertIn("!$c.HasKeyboardFocus",win)
        self.assertLess(mac.index("observe 'Appearance' 'settings-appearance-ready'"),mac.index("press 'Appearance'"))
        self.assertIn('press-appearance-error.log',mac)
        self.assertIn('CFEqual(currentFocus,candidate)',swift)
        self.assertIn('virtualKey:49,keyDown:true',swift)
        self.assertIn('down.postToPid(pid);up.postToPid(pid)',swift)
        self.assertNotIn('CGEventPost(',swift)
        self.assertIn('s.get("analyticsEnabled") is False',mac)
if __name__=='__main__':unittest.main()
