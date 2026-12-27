import importlib.util
import os
import pathlib
import unittest
import time

spec=importlib.util.spec_from_file_location('perf', pathlib.Path(__file__).with_name('e2e-packaged-performance.py'))
perf=importlib.util.module_from_spec(spec)
spec.loader.exec_module(perf)

class PerformanceTest(unittest.TestCase):
    def test_cpu_parser(self):
        for s, v in [('0:00.07', .07), ('01:02:03',3723), ('2-01:02:03',176523), ('10:22',622)]:
            self.assertAlmostEqual(perf.cpu_seconds(s),v)
        with self.assertRaises(ValueError): perf.cpu_seconds('garbage')
    def test_exact_process_snapshot(self):
        sample=perf.snapshot(os.getpid())
        self.assertEqual(sample['pid'],os.getpid())
        self.assertGreater(sample['rssBytes'],0)
        self.assertLessEqual(sample['observedMonotonicNs'],time.monotonic_ns())
    def test_summarize_rejects_invalid_identity_and_duration(self):
        before=dict(pid=99,identity='original',cpuSeconds=1,rssBytes=10000,observedMonotonicNs=3_000_000_000)
        after=dict(before, cpuSeconds=1.2,rssBytes=20000,observedMonotonicNs=8_100_000_000)
        result=perf.summarize(99,1_000_000_000,2_000_000_000,before,after)
        self.assertEqual(result['launchToVisibleMs'],1000)
        self.assertEqual(result['idleMainProcessRssBytes'],20000)
        for bad in [dict(after,identity='different'),dict(after,pid=98),dict(after,cpuSeconds=.2),dict(after,observedMonotonicNs=7_000_000_000)]:
            with self.assertRaises(ValueError): perf.summarize(99,1_000_000_000,2_000_000_000,before,bad)
        with self.assertRaises(ValueError): perf.summarize(99,2_000_000_000,1_000_000_000,before,after)

if __name__ == '__main__': unittest.main()
