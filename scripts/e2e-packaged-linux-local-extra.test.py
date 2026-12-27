import datetime as dt,importlib.util,os,sys,unittest
from pathlib import Path
from unittest.mock import patch
def load(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+'.py'))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
integ=load('e2e-packaged-linux-integrations-case')
diag=load('e2e-packaged-linux-diagnostics-case')
class Guards(unittest.TestCase):
    def test_tasks_safe_default(self):
        v=integ.task('fixture','Synthetic','/tmp/synthetic')
        self.assertTrue(v['confirmBeforeRun']);self.assertEqual(v['runConfirmedIn'],[])
        self.assertEqual(integ.ARGV,['--label','hello world','|','$FIXTURE'])
    def test_no_postlaunch_git_mutation(self):
        with patch.object(sys,'argv',['case.py']):
            with self.assertRaises(RuntimeError):integ.git(Path('/refused'),'commit')
    def test_missing_context(self):
        with patch.dict(os.environ,{},clear=True):
            with self.assertRaises(KeyError):integ.paths()
            with self.assertRaises(KeyError):diag.paths()
    def test_exact_report_accept_and_reject(self):
        end=1798360000000
        date=lambda n:dt.datetime.fromtimestamp(n/1000,dt.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
        t=end-60000;row=f'{date(t)}  shell_folder.open_failed'
        s=f'GitEverything diagnostic report\nApp version at export: 0.15.111\nPlatform: linux (x86_64)\nRange (UTC): {date(end-7200000)} to {date(end)}\n\n{row}\n'
        args=([(t,'shell_folder.open_failed')],2,end-1,end+1,'SYNTHETIC-PRIVATE')
        self.assertEqual(diag.oracle(s.encode(),*args)['rows'],args[0])
        for bad in (s.replace('0.15.111','0.15.110'),s+row+'\n',s.replace(row+'\n',''),s.replace(row,row+' SYNTHETIC-PRIVATE'),s.replace(date(end-7200000),date(end-3600000)),s.replace('shell_folder.open_failed','review_workbench.finding_draft_added'),s.replace(row,row+' extra'),s+'unparsed\n'):
            with self.subTest(bad=bad),self.assertRaises(RuntimeError):diag.oracle(bad.encode(),*args)
if __name__=='__main__':unittest.main()
