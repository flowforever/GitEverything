import copy, hashlib, importlib.util, json, pathlib, tempfile, unittest
spec=importlib.util.spec_from_file_location("pair",pathlib.Path(__file__).with_name("e2e-packaged-pair.py"))
pair=importlib.util.module_from_spec(spec);spec.loader.exec_module(pair)

class PairTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name)
    def tearDown(self):
        self.tmp.cleanup()
    def fixture(self,platform="linux"):
        name=pair.NAMES[platform];a="a"*40
        def asset(v,content):
            d=self.root/v;d.mkdir();p=d/name;p.write_bytes(content);sig=d/(name+".sig");sig.write_bytes(content+b"sig")
            return dict(name=name,bytes=len(content),sha256=hashlib.sha256(content).hexdigest(),signatureSha256=hashlib.sha256(sig.read_bytes()).hexdigest())
        old=asset(pair.OLD,b"old");new=asset(pair.CANDIDATE,b"candidate")
        for name in ("BUILD.json","fork-stable.json"):(self.root/pair.OLD/name).write_text("{}")
        data=dict(schemaVersion=1,sourceSha=a,sourceTree="b"*40,baseSha="c"*40,headSha="d"*40,prNumber=355,job="packaged-"+platform,runId="123",attempt="1",oldVersion=pair.OLD,oldSourceSha="12e765ef63790bd41900bcd0164e088ae2a8b520",oldReleaseTag="fork-v"+pair.OLD,candidateVersion=pair.CANDIDATE,channel="unpublished-disposable-pr-candidate",releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False,platform=platform,oldAsset=old,candidateAsset=new,signing=dict(oldStableSignatureVerified=True,ephemeralCandidateSignatureVerified=True,candidatePublicKeySha256="e"*64,candidateConfigSha256="f"*64))
        env=dict(GE_PACKAGED_ROUTE="candidate",GITHUB_ACTIONS="true",GITHUB_JOB="packaged-"+platform,GITHUB_SHA=a,GITHUB_EVENT_NAME="pull_request",GITHUB_RUN_ID="123",GITHUB_RUN_ATTEMPT="1")
        self.write(data);return data,env
    def write(self,data):
        (self.root/"pr-candidate-pair.json").write_text(json.dumps(data))
    def test_frozen_fixed_versions_only(self):
        for v in ("0.15.110","0.15.111"):(self.root/v).mkdir()
        self.assertEqual(pair.read_pair(self.root,"linux",{"GE_PACKAGED_ROUTE":"frozen"})["layer"],"packaged")
    def test_candidate_exact_pair(self):
        d,e=self.fixture()
        self.assertEqual(pair.read_pair(self.root,"linux",e)["layer"],"packaged-pr-candidate")
    def test_candidate_rejects_spoofed_scope_and_trust(self):
        d,e=self.fixture()
        for k,v in dict(releaseVerified=True,stableUpdaterContinuity=True,caseAdmitted=True,headSha="fake",prNumber=0,platform="macos",candidateVersion="0.15.113").items():
            bad=copy.deepcopy(d);bad[k]=v;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
        self.write(d)
        for k,v in dict(GITHUB_SHA="x"*40,GITHUB_EVENT_NAME="schedule",GITHUB_RUN_ID="other",GITHUB_RUN_ATTEMPT="2").items():
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",{**e,k:v})
    def test_candidate_rejects_wrong_bytes_and_extra_payload(self):
        d,e=self.fixture();file=self.root/pair.CANDIDATE/d["candidateAsset"]["name"]
        file.write_bytes(b"bad")
        with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
        file.write_bytes(b"candidate")
        (file.parent/"extra").write_text("bad")
        with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
    def test_candidate_guard_never_falls_back_to_old_releases(self):
        d,e=self.fixture();(self.root/"pr-candidate-pair.json").unlink()
        with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
    def test_candidate_other_platform_rosters(self):
        # Validate each exact OS name in independent fixture.
        for platform in ("macos","windows"):
            with tempfile.TemporaryDirectory() as temp:
                root=self.root;self.root=pathlib.Path(temp)
                try:
                    _,e=self.fixture(platform);self.assertTrue(pair.read_pair(self.root,platform,e)["candidate"])
                finally:self.root=root

if __name__=="__main__": unittest.main()
