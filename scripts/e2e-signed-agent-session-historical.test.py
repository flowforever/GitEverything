"""Unit gates for the exact signed-only Agent historical proof.
Live historical audit independently replays the exact raw and nine tamper negatives.
"""
import copy,importlib.util,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location('agent_historical',ROOT/'scripts/e2e-signed-agent-session-historical.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class Tests(unittest.TestCase):
    def test_exact_narrow_manifest(self):
        d=p.proof(ROOT);e=d['eligible']
        self.assertEqual(len(e),1)
        self.assertEqual(e[0],{'coreId':p.CORE,'platform':'linux','actualLocalSyntheticSession':True,'exactPriorContextResumed':True,'nativeProcessCount':2,'nativeInputCount':8,'nativeAXObservations':30,'sameOwnedAppAndCheckout':True,'noRealAccountProviderOrUnapprovedWrite':True,'functionalCasesAdmitted':False})
        self.assertIs(d['caseAdmitted'],False);self.assertIs(d['functionalCoverageSeparate'],True)
        self.assertEqual(d['signedCoreDenominator'],27)
        self.assertEqual(d['rawArtifact'],{'id':p.ARTIFACT,'size':p.SIZE,'sha256':p.DIGEST})
        for k in ('path','sessionId','threadId','prompt','transcript'):
            self.assertNotIn(k,str(e))
    def test_only_linux_signed_agent(self):
        v=p.expected(ROOT,p.CORE,'linux')
        self.assertEqual(v['proofSha256'],p.SHA);self.assertEqual(v['runId'],p.RUN);self.assertEqual(v['testedSourceSha'],p.HEAD)
        for c,plat in ((p.CORE,'windows'),(p.CORE,'macos'),('GE-AG-001','linux'),('core-mr-review-diff','linux')):
            with self.assertRaises(ValueError):p.expected(ROOT,c,plat)
    def test_literal_source_no_execution(self):
        code='CASE="core-agent-session"\nFIRST="a"\nNEXT="b"\nTHREAD="c"\nMODEL="d"\nRESULTS=("e","f")\nTRACKED="g"\nraise RuntimeError("never execute")'
        d=p.constants(code);self.assertEqual(d['MODEL'],'d')
        self.assertEqual(d['_sourceSha256'],p.sha(code.encode()))
        for s in (code.replace('CASE="core-agent-session"','CASE="foreign"'),code.replace('MODEL="d"','MODEL=print("not a literal")'),code.replace('TRACKED="g"','OTHER="g"')):
            with self.assertRaises(ValueError):p.constants(s)
    def test_raw_roster_no_unreviewed(self):
        self.assertEqual(len(p.NAMES),52);self.assertEqual(len(p.PINS),7)
        self.assertNotIn('profile.json',p.NAMES)
if __name__=='__main__':unittest.main(verbosity=2)
