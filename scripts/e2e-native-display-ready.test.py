import importlib.util
import os
import pathlib as P
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("display_ready", P.Path(__file__).with_name("e2e-native-display-ready.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class NativeDisplayReadyTests(unittest.TestCase):
    def test_private_local_display_and_auth(self):
        with tempfile.TemporaryDirectory() as t:
            root = P.Path(t).resolve()
            tmp = root / "xvfb-tmp"
            tmp.mkdir(mode=0o700)
            owner = tmp / "xvfb-run.test"
            owner.mkdir(mode=0o700)
            auth = owner / "Xauthority"
            auth.touch(mode=0o600)
            env = dict(DISPLAY=":99", GE_NATIVE_DIR=str(root), XAUTHORITY=str(auth))
            self.assertEqual(m.local_inputs(env), (":99", auth, os.getuid()))
            for change in [dict(DISPLAY="other:99"), dict(DISPLAY=":99.1"),
                           dict(XAUTHORITY=str(root / "other")), dict(GE_NATIVE_DIR=str(root / "outside"))]:
                with self.assertRaises((OSError, ValueError)):
                    m.local_inputs({**env, **change})
            auth.chmod(0o644)
            with self.assertRaisesRegex(ValueError, "auth ownership"):
                m.local_inputs(env)
            auth.unlink()
            auth.symlink_to(root / "foreign")
            with self.assertRaises((OSError, ValueError)):
                m.local_inputs(env)

    def test_exact_xvfb_identity(self):
        runner = dict(pid=11)
        proc = dict(pid=20, uid=1001, ppid=11, start="42", state="S",
                    argv=["Xvfb", ":99", "-nolisten", "tcp", "-auth", "/private/Xauthority"])
        m.validate_xvfb(proc, runner, ":99", "/private/Xauthority", 1001)
        for change in [dict(uid=1002), dict(ppid=33), dict(argv=["Xvfb", ":98", "-nolisten", "tcp", "-auth", "/private/Xauthority"]),
                       dict(argv=["Xvfb", ":99", "-nolisten", "tcp", "-auth", "/private/other"]),
                       dict(argv=["Xvfb", ":99", "-auth", "/private/Xauthority"]),
                       dict(argv=proc["argv"]+["-auth", "/foreign"])]:
            with self.assertRaises(ValueError):
                m.validate_xvfb({**proc, **change}, runner, ":99", "/private/Xauthority", 1001)
        m.alive(proc, lambda pid: {**proc, "state": "R"})
        for change in [dict(start="43"), dict(state="Z"), dict(uid=0)]:
            with self.assertRaises(ValueError):
                m.alive(proc, lambda pid: {**proc, **change})

    def test_actual_display_and_wm_observations(self):
        self.assertTrue(m.x_display_ready("name of display: :99\n", ":99"))
        self.assertTrue(m.x_display_ready("name of display: :99.0\n", ":99"))
        for output in ["", "name of display: :98\n", "name of display: :99.1\n",
                       "name of display: other:99\n"]:
            self.assertFalse(m.x_display_ready(output, ":99"))
        self.assertEqual(m.wm_window_id("_NET_SUPPORTING_WM_CHECK(WINDOW): window id # 0x400005\n"), "0x400005")
        self.assertIsNone(m.wm_window_id("window id # 0x0"))
        self.assertTrue(m.wm_properties_ready("0x400005",
            '_NET_SUPPORTING_WM_CHECK(WINDOW): window id # 0x400005\n_NET_WM_NAME(UTF8_STRING) = "Openbox"\n'))
        self.assertFalse(m.wm_properties_ready("0x400005", 'window id # 0x400006\n_NET_WM_NAME(UTF8_STRING) = "Openbox"\n'))
        self.assertFalse(m.wm_properties_ready("0x400005", 'window id # 0x400005\n_NET_WM_NAME(UTF8_STRING) = "Other"\n'))

    def test_bounded_two_successes_and_no_stale_process(self):
        t = [0.]
        checks = iter([True, False, True, True])
        calls = []
        self.assertEqual(m.stable_ready(lambda: next(checks), ["x", "wm"], clock=lambda: t[0],
            pause=lambda x: t.__setitem__(0, t[0] + x), check_alive=calls.append), 4)
        self.assertEqual(len(calls), 16)
        with self.assertRaisesRegex(ValueError, "timed out"):
            m.stable_ready(lambda: False, [], limit=.3, clock=lambda: t[0], pause=lambda x: t.__setitem__(0, t[0] + x))
        def dead(proc):
            raise ValueError("dead")
        with self.assertRaisesRegex(ValueError, "dead"):
            m.stable_ready(lambda: True, ["x"], check_alive=dead)


if __name__ == "__main__":
    unittest.main()
