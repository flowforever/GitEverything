import sys,time,subprocess,unittest
from process_family import family,FamilySampler,baseline_webkit
class SamplerTests(unittest.TestCase):
    def test_exact_family_excludes_detached_and_other_root(self):
        self.assertEqual(family({10:(1,"host"),11:(10,"child"),12:(11,"grandchild"),13:(1,"WebKit"),14:(2,"other")},10),{10,11,12})
    def test_actual_owned_process_metric_and_cpu_counter(self):
        baseline=baseline_webkit()
        code="import time; x=bytearray(24*1024*1024); x[::4096]=b'x'*(len(x)//4096); t=time.monotonic()+1.5; exec('while time.monotonic()<t: pass'); time.sleep(3)"
        p=subprocess.Popen([sys.executable,"-c",code])
        try:
            time.sleep(.25);sampler=FamilySampler(p.pid,baseline)
            a=sampler.sample();time.sleep(.5);b=sampler.sample()
            self.assertEqual(a["root_pid"],p.pid);self.assertEqual(a["root_start"],b["root_start"])
            self.assertGreater(a["known_bytes"],0);self.assertEqual(a["missing"],[])
            self.assertGreater(b["cpu_core_equiv_lower_bound"],.05)
            self.assertLess(b["cpu_core_equiv_lower_bound"],2.0)
        finally:
            p.terminate();p.wait(timeout=5)
if __name__=="__main__":unittest.main()
