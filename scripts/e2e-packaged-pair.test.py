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
    def test_pr362_exact_new_product_sealed_reuse_only(self):
        d,e=self.fixture("linux");d["prNumber"]=362;d["baseSha"]="e40b43774b5e29bbb8bbe375f2233ae5c8b0d407"
        now={k:d[k] for k in ("sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt")};now.update(inputFingerprint="e"*64,priorInputFingerprint="e"*64)
        source=dict(sourceSha="a4950a69748e15c73456f00a23b914665841f478",sourceTree="0ce2cd6ac7eca731eb6bb7ee5d810c0f71fffc7d",headSha="e9a6eae19148210d71484924103cb2207b781aba",prNumber=362,runId="52231993987",job="packaged-linux")
        d["reuse"]=dict(schemaVersion=1,policy="pr362-exact-registry-only-package-reuse",producerRunId=52231993987,producerAttempt=1,producerHeadSha=source["headSha"],producerSourceSha=source["sourceSha"],producerSourceTree=source["sourceTree"],producerJobId=161521733709,priorCandidateAsset=d["candidateAsset"],priorPairSha256="f"*64,currentSource=now,priorConsumer=dict(historicalOnly=True,source=source,candidateAsset=d["candidateAsset"],checks=3),caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
        self.write(d);self.assertEqual(pair.read_pair(self.root,"linux",e)["pair"],d)
        for key,val in [("producerRunId",52223607786),("producerSourceSha","f"*40),("producerJobId",161521733810),("policy","app008-one-time-reviewed-test-only-package-reuse")]:
            bad=copy.deepcopy(d);bad["reuse"][key]=val;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
        bad=copy.deepcopy(d);bad["reuse"]["priorConsumer"]["checks"]=2;self.write(bad)
        with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
    def test_post362_only_exact_latest_consumer_and_original_seal(self):
        d,e=self.fixture("linux");d["prNumber"]=999;d["baseSha"]="a3561f64e70c341bf88a2aac978aeb42d7605a43"
        now={k:d[k] for k in ("sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt")};now.update(inputFingerprint="e"*64,priorInputFingerprint="e"*64)
        artifact=dict(artifactId=18025915144,name="unpublished-pr-candidate-linux-52231993987-attempt-1",metadataSize=105634334,sha256="ee36bcbc138c6f6fea9de739553b8e3df4750e6a410f82c6c8f1f110c8be6773")
        source=dict(sourceSha="2d53053ba0bdbe854672c90ebbab764c08e2a156",sourceTree="09f3b9acbc0baef3ed18b2f5372e6be21d558124",baseSha="e40b43774b5e29bbb8bbe375f2233ae5c8b0d407",headSha="b128e0c18b5e99b34fa8a4d46c9d229a7c37424e",prNumber=362,job="packaged-linux",runId="52241484497",attempt="1")
        consumer=dict(historicalOnly=True,source=source,candidateAsset=d["candidateAsset"],checks=3,originalProducer=artifact,artifact=dict(artifactId=18027313510,name="e2e-packaged-linux-52241484497-attempt-1",metadataSize=908601,sha256="b55ed5eeb4d677248f30f747d7d7ba7f996e21ce833790a6daeb7579b5443df2"))
        d["reuse"]=dict(schemaVersion=1,policy="post362-exact-evidence-only-package-reuse",producerRunId=52231993987,producerAttempt=1,producerHeadSha="e9a6eae19148210d71484924103cb2207b781aba",producerSourceSha="a4950a69748e15c73456f00a23b914665841f478",producerSourceTree="0ce2cd6ac7eca731eb6bb7ee5d810c0f71fffc7d",producerJobId=161521733709,artifact=artifact,priorCandidateAsset=d["candidateAsset"],priorPairSha256="f"*64,currentSource=now,priorConsumer=consumer,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
        self.write(d);self.assertEqual(pair.read_pair(self.root,"linux",e)["pair"],d)
        for key,val in [("producerRunId",52223607786),("producerSourceSha","f"*40),("policy","pr362-exact-registry-only-package-reuse")]:
            bad=copy.deepcopy(d);bad["reuse"][key]=val;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
        for key,val in [("checks",2),("historicalOnly",False),("artifact",artifact)]:
            bad=copy.deepcopy(d);bad["reuse"]["priorConsumer"][key]=val;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
    def test_post363_only_exact_latest_consumer_and_original_seal(self):
        d,e=self.fixture("linux");d["prNumber"]=999;d["baseSha"]="fbfb7e081b4f180fd20bb7cbbcc634606b1d193e"
        now={k:d[k] for k in ("sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt")};now.update(inputFingerprint="e"*64,priorInputFingerprint="e"*64)
        artifact=dict(artifactId=18025915144,name="unpublished-pr-candidate-linux-52231993987-attempt-1",metadataSize=105634334,sha256="ee36bcbc138c6f6fea9de739553b8e3df4750e6a410f82c6c8f1f110c8be6773")
        source=dict(sourceSha="4394dcf30003e019e0db1381c0a5b6656e751708",sourceTree="dc64ebc7c64ddebf52e99417c72a8111e4c700fc",baseSha="a3561f64e70c341bf88a2aac978aeb42d7605a43",headSha="c0f607f9b99e47c531635338a90ab20cd0de520a",prNumber=363,job="packaged-linux",runId="52256519069",attempt="1")
        consumer=dict(historicalOnly=True,source=source,candidateAsset=d["candidateAsset"],checks=3,originalProducer=artifact,artifact=dict(artifactId=18033922535,name="e2e-packaged-linux-52256519069-attempt-1",metadataSize=908881,sha256="d7122c823e182bc72a8d1369af09c6dd0bf1fb2f766122481b98bf68658b9c10"))
        d["reuse"]=dict(schemaVersion=1,policy="post363-exact-evidence-maintenance-package-reuse",producerRunId=52231993987,producerAttempt=1,producerHeadSha="e9a6eae19148210d71484924103cb2207b781aba",producerSourceSha="a4950a69748e15c73456f00a23b914665841f478",producerSourceTree="0ce2cd6ac7eca731eb6bb7ee5d810c0f71fffc7d",producerJobId=161521733709,artifact=artifact,priorCandidateAsset=d["candidateAsset"],priorPairSha256="f"*64,currentSource=now,priorConsumer=consumer,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
        self.write(d);self.assertEqual(pair.read_pair(self.root,"linux",e)["pair"],d)
        for key,val in [("producerRunId",52223607786),("producerSourceSha","f"*40),("policy","post362-exact-evidence-only-package-reuse")]:
            bad=copy.deepcopy(d);bad["reuse"][key]=val;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
        for key,val in [("checks",2),("historicalOnly",False),("artifact",artifact)]:
            bad=copy.deepcopy(d);bad["reuse"]["priorConsumer"][key]=val;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
    def test_post365_exact_current_product_pair_for_all_platforms(self):
        for slot in ("linux","windows","macos"):
            with tempfile.TemporaryDirectory() as td:
                self.root=pathlib.Path(td)
                d,e=self.fixture(slot);d["prNumber"]=999;d["baseSha"]=pair.POST365_BASE
                pin=pair.POST365_RECEIPTS[slot]
                d.update(candidateAsset=pin["candidateAsset"],oldAsset=pin["oldAsset"],signing=pin["signing"])
                source={**pair.POST365_SOURCE,"job":d["job"]}
                now={k:d[k] for k in ("sourceSha","sourceTree","baseSha","headSha","prNumber","job","runId","attempt")}
                now.update(inputFingerprint="a"*64,priorInputFingerprint="a"*64)
                d["reuse"]=dict(schemaVersion=1,policy=pair.POST365_POLICY,producerRunId=52312487471,producerAttempt=1,producerHeadSha=source["headSha"],producerSourceSha=source["sourceSha"],producerSourceTree=source["sourceTree"],producerJobId=pin["producerJobId"],artifact=pin["artifact"],priorPairSha256=pin["priorPairSha256"],priorCandidateAsset=pin["candidateAsset"],currentSource=now,priorConsumer=dict(historicalOnly=True,source=source,artifact=pin["consumer"],checks=pin["checks"],originalProducer=pin["artifact"],candidateAsset=pin["candidateAsset"]),caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
                self.write(d)
                # This unit fixture has metadata, not the actual installer bytes.
                self.assertEqual(pair.read_pair(self.root,slot,e,verify_files=False)["pair"],d)
                for key,val in [("producerRunId",52231993987),("producerAttempt",True),("producerJobId",123),("priorPairSha256","f"*64),("caseResultsReused",True),("releaseVerified",True),("stableUpdaterContinuity",True),("caseAdmitted",True)]:
                    bad=copy.deepcopy(d);bad["reuse"][key]=val;self.write(bad)
                    with self.assertRaises(ValueError):pair.read_pair(self.root,slot,e,verify_files=False)
                for key,val in [("historicalOnly",1),("checks",2),("artifact",pin["artifact"]),("source",{**source,"attempt":"2"})]:
                    bad=copy.deepcopy(d);bad["reuse"]["priorConsumer"][key]=val;self.write(bad)
                    with self.assertRaises(ValueError):pair.read_pair(self.root,slot,e,verify_files=False)
                bad=copy.deepcopy(d);bad["signing"]["candidatePublicKeySha256"]="f"*64;self.write(bad)
                with self.assertRaises(ValueError):pair.read_pair(self.root,slot,e,verify_files=False)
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
    def test_reuse_retains_prior_identity_and_requires_current_consumer(self):
        d,e=self.fixture()
        now={k:d[k] for k in ("sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt")}
        now.update(inputFingerprint="a"*64,priorInputFingerprint="a"*64)
        reuse=dict(schemaVersion=1,policy="app008-one-time-reviewed-test-only-package-reuse",producerRunId=52197058340,producerAttempt=1,producerJobId=161409889925,producerHeadSha="e67ab2349170c10a9049424233d9ece4e37f7f87",producerSourceSha="ba9895a524c25c852cc09047cfa30893b2bad903",producerSourceTree="26db3b2a10e62a2629b239527f8abec7d1bab5ae",priorCandidateAsset=d["candidateAsset"],priorPairSha256="b"*64,currentSource=now,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
        d["reuse"]=reuse;self.write(d)
        self.assertEqual(pair.read_pair(self.root,"linux",e)["pair"]["reuse"]["producerRunId"],52197058340)
        for k,v in dict(caseResultsReused=True,caseAdmitted=True,releaseVerified=True,stableUpdaterContinuity=True,producerSourceSha=d["sourceSha"],producerJobId=123).items():
            bad=copy.deepcopy(d);bad["reuse"][k]=v;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
        bad=copy.deepcopy(d);bad["reuse"]["currentSource"]["inputFingerprint"]="c"*64;self.write(bad)
        with self.assertRaises(ValueError):pair.read_pair(self.root,"linux",e)
    def test_windows_reuse_is_bound_to_its_separate_exact_producer(self):
        d,e=self.fixture("windows")
        now={k:d[k] for k in ("sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt")}
        now.update(inputFingerprint="a"*64,priorInputFingerprint="a"*64)
        reuse=dict(schemaVersion=1,policy="app008-one-time-reviewed-test-only-package-reuse",producerRunId=52208398567,producerAttempt=1,producerJobId=161446206906,producerHeadSha="1dc32350738ca6a5efb70c37d0d753667d3050ff",producerSourceSha="3e385ccdef7094418c2518fb5097ca748fd3c6c9",producerSourceTree="21e6b8cb8d83c807bab1b715fe9adca2b543dfeb",priorCandidateAsset=d["candidateAsset"],priorPairSha256="b"*64,currentSource=now,caseResultsReused=False,releaseVerified=False,stableUpdaterContinuity=False,caseAdmitted=False)
        d["reuse"]=reuse;self.write(d);self.assertEqual(pair.read_pair(self.root,"windows",e)["pair"]["reuse"]["producerRunId"],52208398567)
        for k,v in dict(producerRunId=52197058340,producerJobId=161409889925,producerHeadSha="e67ab2349170c10a9049424233d9ece4e37f7f87",caseResultsReused=True).items():
            bad=copy.deepcopy(d);bad["reuse"][k]=v;self.write(bad)
            with self.assertRaises(ValueError):pair.read_pair(self.root,"windows",e)
    def test_candidate_other_platform_rosters(self):
        # Validate each exact OS name in independent fixture.
        for platform in ("macos","windows"):
            with tempfile.TemporaryDirectory() as temp:
                root=self.root;self.root=pathlib.Path(temp)
                try:
                    _,e=self.fixture(platform);self.assertTrue(pair.read_pair(self.root,platform,e)["candidate"])
                finally:self.root=root

if __name__=="__main__": unittest.main()
