import copy,importlib.util,os,unittest
from pathlib import Path
p=Path(__file__).with_name('e2e-native-process-tree-performance.py')
s=importlib.util.spec_from_file_location('perf',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_own_process_stat(self):
    self.assertEqual(m.proc(os.getpid())['pid'],os.getpid())
    with self.assertRaises(RuntimeError):m.parse_stat('1 (x) invalid',2)
    with self.assertRaises(RuntimeError):m.snapshot(os.getpid(),lambda _:False)
 def test_nearest_requires_twenty(self):
    self.assertEqual(m.nearest(list(range(1,21))),{'count':20,'p50':10,'p95':19})
    for values in (list(range(19)),list(range(19))+[float('nan')]):
      with self.assertRaises(RuntimeError):m.nearest(values)
 def test_stable_scope_and_negative(self):
    a={'rootPid':10,'clockTicks':100,'pageBytes':4096,'monotonicNs':0,'rows':[{'pid':10,'birthTicks':1,'cpuTicks':20,'rssPages':9},{'pid':11,'birthTicks':2,'cpuTicks':10,'rssPages':8}]}
    b=copy.deepcopy(a);b['monotonicNs']=5_000_000_000;b['rows'][0]['cpuTicks']=30
    d=m.stable_idle(a,b);self.assertEqual(d['cpuSeconds'],0.1);self.assertIn('not PSS',d['scope'])
    for change in (lambda x:x['rows'][0].update(birthTicks=999),lambda x:x['rows'].pop(),lambda x:x['rows'][0].update(cpuTicks=19),lambda x:x.update(monotonicNs=1)):
      c=copy.deepcopy(b);change(c)
      with self.assertRaises(RuntimeError):m.stable_idle(a,c)
if __name__=='__main__':unittest.main()
