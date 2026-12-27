"""Exact archive replay and fail-closed semantic mutation checks."""
import copy,json,os,runpy,unittest,zipfile
from pathlib import Path
M=runpy.run_path(str(Path(__file__).with_name('e2e-historical-clipboard-audit.py')))
class ActualRaw(unittest.TestCase):
    def fixtures(self,kind):
        env='GE_CLIPBOARD_'+kind.upper()+'_RAW'
        p=os.environ.get(env)
        if not p:self.skipTest(env+' exact historical archive not supplied')
        raw=Path(p).read_bytes()
        with zipfile.ZipFile(p) as z:
            j=lambda n:json.loads(z.read(n))
            producer={**j('frozen-build-frozen-provenance.json')['historicalBuild'],'manifest':j('frozen-build-manifest.json')}
            return raw,producer,j('forge-gui-evidence.json'),j('network-isolation.json'),j('shadow-process-summary.json')
    def test_roles(self):
        raw,p,*_=self.fixtures('roles')
        self.assertEqual(len(M['verify_raw']('roles',raw,p)['checks']),7)
        with self.assertRaises(ValueError):M['verify_raw']('roles',raw+b'x',p)
        with self.assertRaises(ValueError):M['verify_raw']('bracket',raw,p)
        x=copy.deepcopy(p);x['job']['jobId']+=1
        with self.assertRaises(ValueError):M['verify_raw']('roles',raw,x)
    def test_bracket(self):
        raw,p,*_=self.fixtures('bracket')
        self.assertEqual(len(M['verify_raw']('bracket',raw,p)['checks']),1)
        with self.assertRaises(ValueError):M['verify_raw']('bracket',raw+b'x',p)
        with self.assertRaises(ValueError):M['verify_raw']('roles',raw,p)
    def mutate(self,kind,mutations):
        _,_,q,n,r=self.fixtures(kind)
        for name,change in mutations:
            with self.subTest(name=name):
                bad=copy.deepcopy(q);change(bad)
                with self.assertRaises((ValueError,KeyError,IndexError)):M['validate_semantics'](kind,bad,n,r)
    def test_roles_negatives(self):
        self.mutate('roles',[
            ('automatic-watch',lambda q:q['checks'][0]['saved'].append(M['BASE']+'4')),
            ('missing-role',lambda q:q['checks'].pop(2)),
            ('unknown-offer',lambda q:q['checks'][4]['observation'].update(noOffer=False)),
            ('stale-A-active',lambda q:q['checks'][5]['observation'].update(aAbsent=False)),
            ('old-offer-retained',lambda q:q['checks'][6]['observation'].update(oldOfferRetired=False)),
            ('other-account',lambda q:q['checks'][6]['observation']['authoredRow'].update(account='fixture-user')),
            ('git-change',lambda q:q['afterGit'].update(status='')),
            ('remote-write',lambda q:q.update(remoteWrites=True)),
            ('foreign-host',lambda q:q['appRequests'][0].update(host='gitlab.com')),
            ('unowned-cli',lambda q:q['cliProcessTraces'][0].update(processes=[])),
            ('missing-trace',lambda q:q['cliProcessTraces'].pop()),
        ])
    def test_bracket_negatives(self):
        self.mutate('bracket',[
            ('watch',lambda q:q['checks'][0]['saved'].append(M['BASE']+'16')),
            ('account-before-after-same',lambda q:q['checks'][0]['observation'].update(finalAccount='fixture-user')),
            ('premature-release',lambda q:q['checks'][0]['observation']['order'].update(releaseBoundary=50)),
            ('not-held',lambda q:q['checks'][0]['observation']['heldAfterSwitch'].update(stage='released')),
            ('no-focus-proof',lambda q:q['checks'][0]['observation'].update(foregroundUnchanged=False)),
            ('stale-offer',lambda q:q['checks'][0]['observation'].update(noProposal=False)),
            ('missing-final-user',lambda q:q['appRequests'].pop()),
            ('wrong-user',lambda q:q['appRequests'][91].update(account='fixture-user')),
        ])
if __name__=='__main__':unittest.main()
