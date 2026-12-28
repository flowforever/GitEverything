import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("fixture_driver", Path(__file__).with_name("e2e-native-companion-fixture-driver.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class GuardTests(unittest.TestCase):
    def test_exact_receipt_fail_closed(self):
        r = {k: True for k in m.RECEIPT_TRUE}
        r["productionAuthority"] = False
        good = [m.RECEIPT_PREFIX + json.dumps(r)]
        self.assertEqual(m.validate_receipt(good, True), r)
        self.assertIsNone(m.validate_receipt([], False))
        for lines, allow in ((good, False), ([], True), (good * 2, True)):
            with self.assertRaises(AssertionError):
                m.validate_receipt(lines, allow)
        for key in r:
            altered = dict(r)
            altered[key] = not altered[key]
            with self.assertRaises(AssertionError):
                m.validate_receipt([m.RECEIPT_PREFIX + json.dumps(altered)], True)

    def test_duplicate_json_and_oversize_log_denied(self):
        with self.assertRaises(ValueError):
            m.strict_json('{"productionAuthority":true,"productionAuthority":false}')
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "log"
            p.write_bytes(b"x" * (1024 * 1024 + 1))
            with self.assertRaises(AssertionError):
                m.bounded_log(p)

    def test_exact_file_identity_and_digest_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "fixture"
            p.write_bytes(b"synthetic")
            p.chmod(0o700)
            digest = hashlib.sha256(b"synthetic").hexdigest()
            m.exact_hash(p, digest)
            with self.assertRaises(AssertionError):
                m.exact_hash(p, "0"*64)
            other = Path(tmp) / "symlink"
            other.symlink_to(p)
            with self.assertRaises(OSError):
                m.exact_hash(other, digest)
            hard = Path(tmp) / "hardlink"
            os.link(p, hard)
            with self.assertRaises(AssertionError):
                m.exact_hash(p, digest)

    def test_private_owner_root_rejects_modes_and_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            self.assertEqual(m.private_root(root), root)
            root.chmod(0o755)
            with self.assertRaises(AssertionError):
                m.private_root(root)
            root.chmod(0o700)
            path = root / "link"
            path.symlink_to(root, target_is_directory=True)
            with self.assertRaises(AssertionError):
                m.private_root(path)

class FakeAtspi:
    class Role:
        DIALOG = "dialog"
        FRAME = "frame"
        WINDOW = "window"
        PUSH_BUTTON = "button"
        ALERT = "alert"
    class CoordType:
        SCREEN = "screen"
    class StateType:
        SHOWING = "showing"
        ENABLED = "enabled"
    desktop = None
    @classmethod
    def get_desktop(cls, index):
        assert index == 0
        return cls.desktop


class FakeNode:
    def __init__(self, pid=42, name="", role="app", children=(), stale_children=False,
                 stale_identity=False, shown=True):
        self.pid, self.name, self.role = pid, name, role
        self.children = list(children)
        self.stale_children = stale_children
        self.stale_identity = stale_identity
        self.shown = shown
    def get_process_id(self):
        if self.stale_identity:
            raise RuntimeError("No such interface org.a11y.atspi.Accessible")
        return self.pid
    def get_name(self):
        return self.name
    def get_role(self):
        if self.stale_identity:
            raise RuntimeError("No such interface org.a11y.atspi.Accessible")
        return self.role
    def get_child_count(self):
        if self.stale_children:
            raise RuntimeError("No such interface org.a11y.atspi.Accessible")
        return len(self.children)
    def get_child_at_index(self, i):
        return self.children[i]
    def get_state_set(self):
        return {FakeAtspi.StateType.SHOWING, FakeAtspi.StateType.ENABLED} if self.shown else set()


# GI state sets expose contains; keep fake behavior equivalent.
class FakeStates(set):
    def contains(self, value):
        return value in self
FakeNode.get_state_set = lambda self: FakeStates(
    [FakeAtspi.StateType.SHOWING, FakeAtspi.StateType.ENABLED] if self.shown else [])


class NativeModalDiscoveryTests(unittest.TestCase):
    def desktop(self, *windows, foreign=()):
        FakeAtspi.desktop = FakeNode(children=[*foreign, FakeNode(children=windows)])
    def test_top_level_exact_modal_skips_known_main_webkit_descendants(self):
        target = FakeNode(name=m.GTK_ALERT_NAME, role="alert")
        main = FakeNode(name=m.FIXTURE_MAIN_TITLE, role="frame", stale_children=True)
        foreign = FakeNode(pid=77, stale_children=True)
        self.desktop(main, target, foreign=[foreign])
        report = {}
        self.assertIs(m.find_top_level_dialog(42, FakeAtspi, report), target)
        self.assertEqual(report["skippedKnownMain"], 1)
        self.assertEqual(report["exactModalCandidates"], 1)
        self.assertEqual(report["exactHostApplications"], 1)

    def test_top_level_missing_ambiguous_foreign_and_stale_fail_closed(self):
        main = FakeNode(name=m.FIXTURE_MAIN_TITLE, role="frame", stale_children=True)
        target = FakeNode(name=m.GTK_ALERT_NAME, role="alert")
        self.desktop(main)
        self.assertIsNone(m.find_top_level_dialog(42, FakeAtspi, {}))
        for other in (FakeNode(name=m.GTK_ALERT_NAME, role="alert", shown=False),
                      FakeNode(name=m.GTK_ALERT_NAME, role="document"),
                      FakeNode(pid=77, name=m.GTK_ALERT_NAME, role="alert"),
                      FakeNode(name="Other warning", role="alert"),
                      FakeNode(name=m.DIALOG_TITLE, role="dialog")):
            self.desktop(main, target, other)
            with self.assertRaises(AssertionError):
                m.find_top_level_dialog(42, FakeAtspi, {})
        self.desktop(main, target, FakeNode(stale_identity=True))
        with self.assertRaisesRegex(RuntimeError, "No such interface"):
            m.find_top_level_dialog(42, FakeAtspi, {})
        self.desktop(main, target, foreign=[FakeNode(stale_identity=True)])
        with self.assertRaisesRegex(RuntimeError, "No such interface"):
            m.find_top_level_dialog(42, FakeAtspi, {})
        # Staleness in the actual selected modal must not be ignored.
        self.desktop(main, FakeNode(name=m.GTK_ALERT_NAME, role="alert", stale_identity=True))
        with self.assertRaisesRegex(RuntimeError, "No such interface"):
            m.find_top_level_dialog(42, FakeAtspi, {})
        with self.assertRaisesRegex(RuntimeError, "No such interface"):
            list(m.walk(FakeNode(name=m.GTK_ALERT_NAME, role="alert", stale_children=True)))

    def test_gtk_warning_exact_label_associated_identity(self):
        sha = "a" * 64
        body = ("Connect to the exact already-started local companion once?\n"
                "Account: synthetic fixture account only (fixture-id)\n"
                "Checkout: private synthetic fixture checkout\n"
                "Package: fixture.companion 1.0.0\n"
                "Executable SHA-256:\n" + sha + "\n"
                "Expires within 2 minutes. Approval does not launch a process or establish\npeer identity.")
        self.assertTrue(all(m.consent_identity(body, sha).values()))
        for old, new in (("Executable SHA-256:", "Package SHA-256:"),
                         (sha, sha + "f"), ("fixture.companion", "foreign.companion"),
                         ("synthetic fixture account only", "foreign account"),
                         ("private synthetic fixture checkout", "foreign checkout"),
                         ("Connect to the exact", "Connect to an arbitrary"),
                         ("does not launch", "will launch")):
            self.assertFalse(all(m.consent_identity(body.replace(old, new), sha).values()))
        with self.assertRaises(AssertionError):
            m.consent_identity(body, "x")

    def test_gtk_warning_geometry_exact_or_explicit_unsupported(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        node = FakeNode(name=m.GTK_ALERT_NAME, role="alert")
        node.get_component_iface = lambda: None
        report = {}
        m.verify_modal_geometry(node, FakeAtspi, "123", report)
        self.assertEqual(report["geometry"], {"componentSupported": False})
        rect = SimpleNamespace(x=10, y=20, width=673, height=605)
        node.get_component_iface = lambda: SimpleNamespace(get_extents=lambda coord: rect)
        raw = "  Absolute upper-left X:  10\n  Absolute upper-left Y:  20\n  Width: 673\n  Height: 605"
        with patch.object(m, "command", return_value=raw) as command:
            m.verify_modal_geometry(node, FakeAtspi, "123", report)
            command.assert_called_once_with(["xwininfo", "-id", "123"])
        for altered in (raw.replace("673", "674"), raw + "\n  Width: 673",
                        raw.replace("Height: 605", "Height: 0")):
            with patch.object(m, "command", return_value=altered), self.assertRaises(AssertionError):
                m.verify_modal_geometry(node, FakeAtspi, "123", {})
        rect.width = 0
        with self.assertRaises(AssertionError):
            m.verify_modal_geometry(node, FakeAtspi, "123", {})

    def test_gtk_warning_actual_observed_frame_extents_exact(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        node = FakeNode(name=m.GTK_ALERT_NAME, role="alert")
        # Actual #195 raw AX and X11 client rectangles. The property is
        # a synthetic unit-test input, not a claim it was captured in #195.
        rect = SimpleNamespace(x=465, y=287, width=669, height=626)
        node.get_component_iface = lambda: SimpleNamespace(get_extents=lambda coord: rect)
        client = "  Absolute upper-left X:  466\n  Absolute upper-left Y:  307\n  Width: 667\n  Height: 605"
        extent = "_NET_FRAME_EXTENTS(CARDINAL) = 1, 1, 20, 1"
        report = {}
        with patch.object(m, "command", side_effect=[client, extent]) as command:
            m.verify_modal_geometry(node, FakeAtspi, "2097189", report)
            self.assertEqual([call.args[0] for call in command.call_args_list],
                [["xwininfo", "-id", "2097189"], ["xprop", "-id", "2097189", "_NET_FRAME_EXTENTS"]])
        self.assertEqual(report["geometry"]["matched"], "frame")
        self.assertEqual(report["geometry"]["frameExtents"], [1, 1, 20, 1])
        self.assertEqual(report["geometry"]["x11Frame"], [465, 287, 669, 626])
        for altered in ("_NET_FRAME_EXTENTS: not found.",
                        "_NET_FRAME_EXTENTS(STRING) = 1, 1, 20, 1",
                        "_NET_FRAME_EXTENTS(CARDINAL) = -1, 1, 20, 1",
                        "_NET_FRAME_EXTENTS(CARDINAL) = 1, 1, 20",
                        "_NET_FRAME_EXTENTS(CARDINAL) = 1, 1, 20, 1, 0",
                        "_NET_FRAME_EXTENTS(CARDINAL) = 1, 1, 65536, 1",
                        "_NET_FRAME_EXTENTS(CARDINAL) = 1, 1, 19, 2",
                        extent + "\n" + extent,
                        extent + " foreign"):
            with patch.object(m, "command", side_effect=[client, altered]), self.assertRaises(AssertionError):
                m.verify_modal_geometry(node, FakeAtspi, "2097189", {})
        rect.x = 466
        with patch.object(m, "command", side_effect=[client, extent]), self.assertRaises(AssertionError):
            m.verify_modal_geometry(node, FakeAtspi, "2097189", {})

    def test_gi_text_explicit_interface_dispatch_and_bounds(self):
        from types import SimpleNamespace
        class AccessibleProxy:
            # Reproduce the actual GI shadowing shape: instance get_text
            # takes no range parameters even though the Text interface exists.
            def __init__(self, body, length=None):
                self.body = body
                self.length = len(body) if length is None else length
            def get_text(self):
                raise AssertionError("wrong Accessible.get_text method")
            def get_character_count(self):
                raise AssertionError("wrong Accessible instance method")
            def get_text_iface(self):
                return self
        class Text:
            @staticmethod
            def get_character_count(proxy):
                return proxy.length
            @staticmethod
            def get_text(proxy, start, end):
                if start != 0 or end != proxy.length:
                    raise AssertionError("wrong exact range")
                return proxy.body
        atspi = SimpleNamespace(Text=Text)
        body = "Connect local companion • 合成"
        self.assertEqual(m.visible_interface_text(AccessibleProxy(body), atspi), body)
        self.assertEqual(m.visible_interface_text(AccessibleProxy(""), atspi), "")
        self.assertIsNone(m.visible_interface_text(SimpleNamespace(get_text_iface=lambda: None), atspi))
        for length in (-1, 8193, True, len(body)-1, len(body)+1):
            with self.assertRaises(AssertionError):
                m.visible_interface_text(AccessibleProxy(body, length), atspi)
        with self.assertRaises(AssertionError):
            m.visible_interface_text(AccessibleProxy(b"not a Unicode string"), atspi)

    def test_owned_x11_modal_exact_title_pid_focus_and_ambiguity(self):
        from unittest.mock import patch
        def commands(matches="123", pid="42", title=m.DIALOG_TITLE, focus="123"):
            def run(args, timeout=7):
                op = args[1]
                if op == "search":
                    self.assertEqual(args[-1], "^Connect local companion$")
                    return matches
                if op == "getwindowname":
                    return title
                if op == "getwindowpid":
                    return pid
                if op == "windowactivate":
                    self.assertEqual(args, ["xdotool", "windowactivate", "--sync", "123"])
                    return ""
                if op == "getactivewindow":
                    return focus
                raise AssertionError("unexpected X11 action")
            return run
        with patch.object(m, "command", side_effect=commands()):
            self.assertEqual(m.owned_modal(42, True), "123")
            self.assertEqual(m.owned_modal(42, False), "123")
        with patch.object(m, "command", side_effect=commands(matches="")):
            self.assertIsNone(m.owned_modal(42, True))
        for kwargs in ({"matches": "123\n456"}, {"pid": "77"},
                       {"title": "Other"}, {"focus": "456"}):
            with patch.object(m, "command", side_effect=commands(**kwargs)):
                with self.assertRaises(AssertionError):
                    m.owned_modal(42, True)

if __name__ == "__main__":
    unittest.main()
