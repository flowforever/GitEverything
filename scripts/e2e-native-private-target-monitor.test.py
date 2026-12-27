import importlib.util, unittest
from pathlib import Path
p=Path(__file__).with_name('e2e-native-private-target-monitor.py')
s=importlib.util.spec_from_file_location('mon',p)
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_empty(self):self.assertEqual(m.parse_events(b''),[])
    def test_access(self):self.assertEqual(m.parse_events(m.HEADER.pack(1,0x20,0,0)),[{'wd':1,'mask':0x20,'cookie':0}])
    def test_overflow_not_ignored(self):self.assertTrue(m.parse_events(m.HEADER.pack(-1,0x4000,0,0)))
    def test_short_header(self):
        with self.assertRaises(RuntimeError):m.parse_events(b'x')
    def test_short_name(self):
        with self.assertRaises(RuntimeError):m.parse_events(m.HEADER.pack(1,1,0,4)+b'x')
if __name__=='__main__':unittest.main()
