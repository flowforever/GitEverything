import copy,hashlib,importlib.util,io,json,pathlib,unittest,zipfile
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("reuse",pathlib.Path(__file__).with_name("e2e-pr-package-candidate-reuse.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Reuse(unittest.TestCase):
    def fixture(self,slot="linux"):
        name=m.SLOTS[slot][2];producer=m.producer(slot)
        def data(o):return json.dumps(o).encode()
        files={name:b"exact fixture bytes",name+".sig":b"synthetic signature bytes","config.json":b'{"config":"fixture only"}',"candidate.key.pub":b"fixture public key"}
        context={"schemaVersion":1,"sourceSha":producer["source"],"sourceTree":producer["tree"],"baseSha":producer["base"],"headSha":producer["head"],"prNumber":m.PR,"job":"packaged-"+slot,"runId":str(producer["run"]),"attempt":str(producer["attempt"]),"oldVersion":"0.15.111","oldSourceSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","oldReleaseTag":"fork-v0.15.111","candidateVersion":"0.15.112","channel":"unpublished-disposable-pr-candidate","releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
        files["source.json"]=data({**context,"platform":slot,"configDigest":m.sha(files["config.json"])})
        pair={**context,"platform":slot,"oldAsset":{"name":name,"bytes":13,"sha256":"a"*64,"signatureSha256":"b"*64},"candidateAsset":{"name":name,"bytes":len(files[name]),"sha256":m.sha(files[name]),"signatureSha256":m.sha(files[name+".sig"])},"signing":{"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":m.sha(files["candidate.key.pub"]),"candidateConfigSha256":m.sha(files["config.json"])}}
        files["pr-candidate-pair.json"]=data(pair)
        return files,pair
    def archive(self,slot,files):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,"w",zipfile.ZIP_DEFLATED) as z:
            for n,b in files.items():z.writestr(n,b)
        raw=stream.getvalue()
        producer=m.producer(slot)
        info={"artifactId":123,"name":f"unpublished-pr-candidate-{slot}-{producer['run']}-attempt-{producer['attempt']}","sha256":m.sha(raw),"metadataSize":len(raw)}
        return raw,info
    def test_exact_closed_archive_and_pair(self):
        for slot in m.SLOTS:
            files,pair=self.fixture(slot);raw,info=self.archive(slot,files)
            self.assertEqual(m.verify_files(slot,m.strict_zip(slot,raw,info)),pair)
            with self.assertRaises(ValueError):m.strict_zip(slot,raw,{**info,"sha256":"0"*64})
            with self.assertRaises(ValueError):m.strict_zip(slot,raw,{**info,"metadataSize":len(raw)+1})
    def test_archive_fails_on_extra_unsafe_or_wrong_source(self):
        files,pair=self.fixture()
        for extra in ("../outside","candidate.key","other.AppImage"):
            raw,info=self.archive("linux",{**files,extra:b"bad"})
            with self.assertRaises(ValueError):m.strict_zip("linux",raw,info)
        for k,v in (("sourceSha","f"*40),("runId","2"),("caseAdmitted",True),("releaseVerified",True),("stableUpdaterContinuity",True)):
            bad={**pair,k:v}
            with self.assertRaises(ValueError):m.verify_files("linux",{**files,"pr-candidate-pair.json":json.dumps(bad).encode()})
        with self.assertRaises(ValueError):m.verify_files("linux",{**files,m.SLOTS["linux"][2]:b"bad"})
        with self.assertRaises(ValueError):m.verify_files("linux",{**files,"config.json":b"bad"})
    def test_exact_replay_log_and_pin(self):
        files,_=self.fixture();raw,info=self.archive("linux",files)
        name=info["name"]
        log=f"Uploading artifact: {name}.zip\r\nSHA256 digest of uploaded artifact is {info['sha256']}\r\nArtifact {name} successfully finalized. Artifact ID 123\r\nUploading artifact: other.zip\r\nSHA256 digest of uploaded artifact is {'f'*64}\r\n".encode()
        m.upload(log,name,info)
        with self.assertRaises(ValueError):m.upload(log,name,{**info,"artifactId":125})
        with self.assertRaises(ValueError):m.upload(log.replace(info["sha256"].encode(),b"0"*64),name,info)
        self.assertRaises(ValueError,m.upload,log+log,name,info)
        pins=dict(schemaVersion=1,run=m.RUN,attempt=m.ATTEMPT,head=m.HEAD,source=m.SOURCE,tree=m.TREE,entries={"linux":info})
        self.assertEqual(m.pin_for("linux",pins),info)
        with self.assertRaises(ValueError):m.pin_for("macos",pins)
        with self.assertRaises(ValueError):m.pin_for("linux",{**pins,"source":"f"*40})
    def test_windows_producer_pin_cannot_cross_platform_or_old_run(self):
        files,pair=self.fixture("windows");raw,info=self.archive("windows",files)
        self.assertEqual(m.verify_files("windows",m.strict_zip("windows",raw,info)),pair)
        pins=dict(schemaVersion=1,run=m.RUN,attempt=m.ATTEMPT,head=m.HEAD,source=m.SOURCE,tree=m.TREE,windowsProducer={k:v for k,v in m.producer("windows").items() if k!="base"},entries={"windows":info})
        self.assertEqual(m.pin_for("windows",pins),info)
        for k,v in (("run",m.RUN),("head",m.HEAD),("source",m.SOURCE),("tree",m.TREE)):
            with self.assertRaises(ValueError):m.pin_for("windows",{**pins,"windowsProducer":{**pins["windowsProducer"],k:v}})
        with self.assertRaises(ValueError):m.verify_files("windows",{**files,"pr-candidate-pair.json":json.dumps({**pair,"runId":str(m.RUN)}).encode()})
        with self.assertRaises(ValueError):m.pin_for("linux",pins)
    def test_only_exact_nonbuild_roster_excluded(self):
        def rows(path,oid):return f"100644 blob {oid}\t{path}\0".encode()
        source=rows("src/App.tsx","a"*40);proof=rows("scripts/e2e-pr-package-candidate.test.mjs","b"*40)
        self.assertEqual(m.fingerprint_rows(source+proof),m.fingerprint_rows(source+rows("scripts/e2e-pr-package-candidate.test.mjs","c"*40)))
        self.assertNotEqual(m.fingerprint_rows(source+proof),m.fingerprint_rows(rows("src/App.tsx","c"*40)+proof))
        self.assertNotEqual(m.fingerprint_rows(source+proof),m.fingerprint_rows(source+proof+rows("src/test/unrelated.test.tsx","d"*40)))
    def test_only_exact_reviewed_357_base_tree_parent_roster_and_blobs(self):
        base=m.NEXT_MERGED_BASE
        def text(*args):
            if args==("rev-parse",base+"^{tree}"):return m.NEXT_BASE_TREE
            if args==("show","-s","--format=%P",base):return m.BASE
            if args[:3]==("ls-tree",base,"--"):return m.NEXT_EVIDENCE_PINS[args[3]]+"\t"+args[3]
            raise AssertionError(args)
        def git(*args):
            return ("\0".join(sorted(m.NEXT_EVIDENCE_PINS))+"\0").encode()
        with patch.object(m,"text",side_effect=text),patch.object(m,"git",side_effect=git):
            self.assertEqual(m.approved_base(base),m.DELTA|set(m.NEXT_EVIDENCE_PINS))
            with self.assertRaises(ValueError):m.approved_base("a"*40)
        with patch.object(m,"text",return_value="f"*40):
            with self.assertRaises(ValueError):m.approved_base(base)
        with patch.object(m,"text",side_effect=text),patch.object(m,"git",return_value=b"src/App.tsx\0"):
            with self.assertRaises(ValueError):m.approved_base(base)
        def bad(*args):
            return "100644 blob "+"f"*40 if args[:3]==("ls-tree",base,"--") else text(*args)
        with patch.object(m,"text",side_effect=bad),patch.object(m,"git",side_effect=git):
            with self.assertRaises(ValueError):m.approved_base(base)
    def test_prospective_358_refused_until_exact_merged_sha_and_pins(self):
        later="e"*40
        with self.assertRaises(ValueError):m.approved_base(later)
        with patch.object(m,"NEXT358_MERGED_BASE",later),patch.object(m,"exact_evidence_delta") as verify:
            self.assertEqual(m.approved_base(later),m.DELTA|set(m.NEXT_EVIDENCE_PINS)|set(m.NEXT358_EVIDENCE_PINS))
            self.assertEqual(verify.call_count,2)
            self.assertEqual(verify.call_args.args,(later,m.NEXT_MERGED_BASE,m.NEXT358_BASE_TREE,m.NEXT358_EVIDENCE_PINS))
            pins,exceptions=m.current_evidence(later)
            self.assertEqual(pins,{**m.NEXT_EVIDENCE_PINS,**m.NEXT358_EVIDENCE_PINS})
            self.assertIn("scripts/e2e-historical-frozen-batch-proof-scope.test.py",exceptions)
            self.assertNotIn("src/App.tsx",exceptions)
        with self.assertRaises(ValueError):m.current_evidence(later)
    def test_native_prior_archive_and_exact_marker_scope(self):
        slot="linux"
        e={"schemaVersion":1,"platform":slot,"layer":"native","githubRunId":str(m.NATIVE_RUN),"sourceSha":m.NATIVE_SOURCE,"sourceTree":m.NATIVE_TREE,"outcome":"subchecks-passed","sourceIdentity":{"sourceSha":m.NATIVE_SOURCE,"sourceTree":m.NATIVE_TREE,"productEquivalent":False,"releaseVerified":False},"checks":[{"id":id,"name":name,"result":"passed","details":{}} for id,name in m.NATIVE_MARKERS]}
        def archive(report,extra=None):
            data=json.dumps(report).encode();stream=io.BytesIO()
            with zipfile.ZipFile(stream,"w",zipfile.ZIP_DEFLATED) as z:
                z.writestr("native-case-evidence.json",data)
                if extra:z.writestr(extra,b"bad")
            raw=stream.getvalue()
            pin={"metadataSize":len(raw),"sha256":m.sha(raw),"members":2 if extra else 1,"reportSha256":m.sha(data)}
            return raw,pin
        raw,pin=archive(e)
        self.assertEqual(m.verify_native_archive(slot,raw,pin)["checks"],19)
        for field,value in (("sourceSha","f"*40),("outcome","failed"),("platform","macos")):
            raw,bad=archive({**e,field:value})
            with self.assertRaises(ValueError):m.verify_native_archive(slot,raw,bad)
        for k,v in (("productEquivalent",True),("releaseVerified",True)):
            raw,bad=archive({**e,"sourceIdentity":{**e["sourceIdentity"],k:v}})
            with self.assertRaises(ValueError):m.verify_native_archive(slot,raw,bad)
        for changes in (e["checks"][:-1],e["checks"]+[e["checks"][0]],[{**e["checks"][0],"result":"failed"},*e["checks"][1:]]):
            raw,bad=archive({**e,"checks":changes})
            with self.assertRaises(ValueError):m.verify_native_archive(slot,raw,bad)
        raw,bad=archive(e,"../outside")
        with self.assertRaises(ValueError):m.verify_native_archive(slot,raw,bad)
        with patch.object(m,"current",return_value={}),patch.object(m,"NATIVE_PINS",{"linux":{}}):
            with self.assertRaisesRegex(ValueError,"all three"):m.verify_native_repin({})
        wf="  native-linux:\n    runs-on: linux\n  other:\n"
        self.assertNotEqual(m.sha(m.native_job_section(wf,"linux")),m.sha(m.native_job_section(wf.replace("runs-on: linux","runs-on: windows"),"linux")))
    def test_native_mac_split_profile_and_instrumentation_fail_closed(self):
        identity={"sourceSha":m.NATIVE_SOURCE,"sourceTree":m.NATIVE_TREE,"productEquivalent":False,"releaseVerified":False}
        instrument={"sourceSha":m.NATIVE_SOURCE,"existingPackageIdentitiesUnchanged":True}
        def phase(name):
            return {"schemaVersion":1,"platform":"macos","layer":"native","phase":name,"githubRunId":str(m.NATIVE_RUN),"sourceSha":m.NATIVE_SOURCE,"sourceTree":m.NATIVE_TREE,"outcome":"subchecks-passed","sourceIdentity":identity,"runtimeMacDataStoreIdentityApplied":True,"instrumentation":instrument,"checks":[{"id":id,"name":title,"result":"passed","details":{}} for id,title in m.NATIVE_MAC_MARKERS[name]]}
        def archive(reports):
            stream=io.BytesIO();digests={}
            with zipfile.ZipFile(stream,"w",zipfile.ZIP_DEFLATED) as z:
                z.writestr("test-instrumentation.json",json.dumps(instrument))
                for k,e in reports.items():
                    raw=json.dumps(e).encode();digests[k]=m.sha(raw);z.writestr("native-"+k+"-case-evidence.json",raw)
            raw=stream.getvalue()
            return raw,{"metadataSize":len(raw),"sha256":m.sha(raw),"members":1+len(reports),"reportSha256":digests}
        reports={k:phase(k) for k in ("fresh","seeded")}
        raw,pin=archive(reports);self.assertEqual(m.verify_native_archive("macos",raw,pin)["checks"],19)
        for k,v in (("phase","fresh"),("runtimeMacDataStoreIdentityApplied",False),("instrumentation",{**instrument,"existingPackageIdentitiesUnchanged":False})):
            raw,bad=archive({**reports,"seeded":{**reports["seeded"],k:v}})
            with self.assertRaises(ValueError):m.verify_native_archive("macos",raw,bad)
        raw,bad=archive({"seeded":reports["seeded"]})
        with self.assertRaises(ValueError):m.verify_native_archive("macos",raw,bad)
    def test_corrected_359_requires_actual_squash_and_exact_renderer_proof(self):
        later="e"*40
        self.assertEqual(len(m.NEXT359_EVIDENCE_PINS),48)
        with self.assertRaises(ValueError):m.approved_base(later)
        with patch.object(m,"NEXT359_MERGED_BASE",later),patch.object(m,"NEXT359_RENDERER_PROOF_SHA",None),patch.object(m,"exact_evidence_delta"):
            with self.assertRaisesRegex(ValueError,"renderer"):m.approved_base(later)
        with patch.object(m,"NEXT359_MERGED_BASE",later),patch.object(m,"NEXT359_RENDERER_PROOF_SHA","a"*64),patch.object(m,"NEXT359_TOOLS_FIXTURE_PROOF_SHA","b"*64),patch.object(m,"exact_evidence_delta") as verify:
            self.assertEqual(m.approved_base(later),m.DELTA|set(m.NEXT_EVIDENCE_PINS)|set(m.NEXT358_EVIDENCE_PINS)|set(m.NEXT359_EVIDENCE_PINS))
            self.assertEqual(verify.call_count,3)
            self.assertEqual(verify.call_args.args,(later,m.NEXT358_MERGED_BASE,m.NEXT359_BASE_TREE,m.NEXT359_EVIDENCE_PINS))
            pins,exceptions=m.current_evidence(later)
            self.assertEqual(pins,{**m.NEXT_EVIDENCE_PINS,**m.NEXT358_EVIDENCE_PINS,**m.NEXT359_EVIDENCE_PINS,m.CATALOG_PATH:m.NEXT359_COMBINED_CATALOG_BLOB,m.TOOLS_FIXTURE_PATH:m.NEXT359_COMBINED_TOOLS_FIXTURE_BLOB})
            self.assertNotIn("src/App.tsx",exceptions)
        with self.assertRaises(ValueError):m.current_evidence(later)
    def test_exact_tools_fixture_correction_requires_byte_proof_and_pinned_blob(self):
        base=m.NEXT359_MERGED_BASE;source="d"*40
        with patch.object(m,"NEXT359_TOOLS_FIXTURE_PROOF_SHA",None),patch.object(m,"exact_evidence_delta"):
            with self.assertRaisesRegex(ValueError,"Tools fixture renderer"):m.approved_base(base)
        self.assertIn(m.TOOLS_FIXTURE_PATH,m.NEXT359_EVIDENCE_PINS)
        self.assertNotEqual(m.NEXT359_EVIDENCE_PINS[m.TOOLS_FIXTURE_PATH],m.NEXT359_COMBINED_TOOLS_FIXTURE_BLOB)
        expected,exceptions=m.current_evidence(base)
        self.assertNotIn(m.TOOLS_FIXTURE_PATH,exceptions)
        def exact(*args):return expected[args[-1]]+"\t"+args[-1]
        with patch.object(m,"text",side_effect=exact):m.verify_current_evidence(source,base)
        for changed in (m.TOOLS_FIXTURE_PATH,"test/apple-repo-browser/tools-integrations-journey-check.mjs"):
            def wrong(*args):return "100644 blob "+"f"*40 if args[-1]==changed else exact(*args)
            with patch.object(m,"text",side_effect=wrong):
                with self.assertRaisesRegex(ValueError,"modified reviewed"):m.verify_current_evidence(source,base)
    def test_reachable_head_only_when_prior_pr_merge_object_is_unavailable(self):
        p=m.producer("windows");head="e"*40
        row=b"100644 blob "+b"a"*40+b"\tsrc/App.tsx\0"
        fingerprint=m.fingerprint_rows(row,set())
        def exact_text(*args):
            # Any access to the ephemeral merge object is forbidden, exactly
            # like a clean hosted checkout after the PR ref advanced.
            self.assertEqual(args,("rev-parse",p["head"]+"^{tree}"));return p["tree"]
        with patch.object(m,"text",side_effect=exact_text),patch.object(m,"git",return_value=row) as git,patch.object(m.subprocess,"run") as run:
            run.return_value.returncode=0
            m.verify_reachable_producer(p,head,set(),fingerprint)
            git.assert_called_once_with("ls-tree","-rz",p["head"])
            self.assertEqual([x.args[0] for x in run.call_args_list],[["git","merge-base","--is-ancestor",p["head"],head],["git","merge-base","--is-ancestor",p["base"],p["head"]]])
            with self.assertRaisesRegex(ValueError,"input mismatch"):m.verify_reachable_producer(p,head,set(),"f"*64)
            run.return_value.returncode=1
            with self.assertRaisesRegex(ValueError,"ancestry"):m.verify_reachable_producer(p,head,set(),fingerprint)
        with patch.object(m,"text",return_value="f"*40):
            with self.assertRaisesRegex(ValueError,"ancestry"):m.verify_reachable_producer(p,head,set(),fingerprint)
        commit={"sha":p["source"],"tree":{"sha":p["tree"]},"parents":[{"sha":p["base"]},{"sha":p["head"]}]}
        m.verify_prior_merge(commit,p)
        for bad in ({**commit,"sha":"0"*40},{**commit,"tree":{"sha":"0"*40}},{**commit,"parents":commit["parents"][::-1]},{**commit,"parents":commit["parents"][:1]}):
            with self.assertRaisesRegex(ValueError,"prior merge"):m.verify_prior_merge(bad,p)
    def test_only_exact_failure_stop_gate_may_differ_in_native_recipe(self):
        previous=b"    needs: [proof_scope]\n"+m.NATIVE_GATE_ORIGINAL+b"\n    runs-on: ubuntu-24.04\n"
        current=previous.replace(m.NATIVE_GATE_ORIGINAL,m.NATIVE_GATE_REPIN)
        m.verified_native_recipe(previous,current,m.sha(previous))
        self.assertIn(b"!(github.event_name == 'pull_request'",m.NATIVE_GATE_REPIN)
        self.assertIn(b"|| needs.proof_scope.result == 'success'",m.NATIVE_GATE_REPIN)
        self.assertEqual(m.NATIVE_GATE_REPIN.count(b"needs.proof_scope.result != 'success'"),1)
        self.assertIn(b"github.event.pull_request.number == 355",m.NATIVE_GATE_REPIN)
        self.assertIn(m.NEXT359_MERGED_BASE.encode(),m.NATIVE_GATE_REPIN)
        for bad in (previous,current.replace(b"number == 355",b"number == 356"),current.replace(b"ubuntu-24.04",b"ubuntu-26.04"),current+m.NATIVE_GATE_REPIN):
            with self.assertRaises(ValueError):m.verified_native_recipe(previous,bad,m.sha(previous))
        with self.assertRaises(ValueError):m.verified_native_recipe(previous,current,"f"*64)
    def test_pr361_only_exact_reviewed_proof_and_guard_paths(self):
        source="e"*40;paths=set(m.PR361_PROOF_PINS)|m.PR361_REUSE_PATHS
        self.assertEqual(len(m.PR361_PROOF_PINS),15)
        with patch.object(m,"text",side_effect=lambda *a:m.PR361_PROOF_PINS[a[-1]]+"\t"+a[-1]):
            m.verify_361_source_roster(source,paths)
            for wrong in (paths|{"src/App.tsx"},paths|{"pnpm-lock.yaml"},paths-{next(iter(m.PR361_PROOF_PINS))}):
                with self.assertRaisesRegex(ValueError,"roster"):m.verify_361_source_roster(source,wrong)
        with patch.object(m,"text",return_value="100644 blob "+"f"*40):
            with self.assertRaisesRegex(ValueError,"blob changed"):m.verify_361_source_roster(source,paths)
    def test_pr361_exact_native_failure_stop_and_old_recipe(self):
        old=b"    needs: [proof_scope]\n"+m.NATIVE_GATE_ORIGINAL+b"\n    runs-on: ubuntu-24.04\n"
        new=old.replace(m.NATIVE_GATE_ORIGINAL,m.NATIVE_GATE_REPIN_361)
        m.verified_native_recipe(old,new,m.sha(old),m.PR361)
        self.assertIn(m.PR361_BASE.encode(),m.NATIVE_GATE_REPIN_361)
        self.assertIn(m.PR361_BRANCH.encode(),m.NATIVE_GATE_REPIN_361)
        self.assertEqual(m.NATIVE_GATE_REPIN_361.count(b"needs.proof_scope.result != 'success'"),1)
        for wrong in (new.replace(b"number == 361",b"number == 362"),new.replace(m.PR361_BASE.encode(),b"f"*40),new.replace(b"ubuntu-24.04",b"ubuntu-26.04")):
            with self.assertRaises(ValueError):m.verified_native_recipe(old,wrong,m.sha(old),m.PR361)
        with self.assertRaises(ValueError):m.verified_native_recipe(old,new,m.sha(old),m.PR)
    def test_prior_pr361_run_wrong_tree_workflow_or_result_refused(self):
        run=dict(id=m.PR361_PRIOR_RUN,run_attempt=1,head_sha=m.PR361_PRIOR_HEAD,head_branch=m.BRANCH,event="pull_request",path=m.WORKFLOW,repository={"id":m.api.REPO_ID},head_repository={"id":m.api.REPO_ID},status="completed",conclusion="success")
        commit=dict(sha=m.PR361_PRIOR_SOURCE,tree={"sha":m.PR361_BASE_TREE},parents=[{"sha":m.NEXT359_MERGED_BASE},{"sha":m.PR361_PRIOR_HEAD}])
        def get(k):return json.dumps(run if k==f"actions/runs/{m.PR361_PRIOR_RUN}" else commit).encode()
        with patch.object(m.api,"listed",return_value=[]):
            self.assertEqual(m.prior_361_run(get)[0]["source"],m.PR361_PRIOR_SOURCE)
            for obj,key,val in [(run,"conclusion","failure"),(run,"head_sha","a"*40),(commit,"tree",{"sha":"b"*40}),(commit,"parents",commit["parents"][::-1])]:
                old=obj[key];obj[key]=val
                with self.assertRaises(ValueError):m.prior_361_run(get)
                obj[key]=old
    def test_exact_api_producer_failure_refused(self):
        files,_=self.fixture();raw,info=self.archive("linux",files);name=info["name"]
        run=dict(id=m.RUN,run_attempt=m.ATTEMPT,head_sha=m.HEAD,head_branch=m.BRANCH,event="pull_request",path=m.WORKFLOW,repository={"id":m.api.REPO_ID},head_repository={"id":m.api.REPO_ID},status="completed")
        commit=dict(sha=m.SOURCE,tree={"sha":m.TREE},parents=[{"sha":m.BASE},{"sha":m.HEAD}])
        job=dict(id=m.SLOTS["linux"][0],name="packaged-linux",run_id=m.RUN,run_attempt=m.ATTEMPT,head_sha=m.HEAD,status="completed",conclusion="success",started_at="2026-12-28T00:44:13Z",completed_at="2026-12-28T01:00:00Z",steps=[dict(name="Build and verify one disposable candidate installer (linux)",status="completed",conclusion="success"),dict(name="Launch both actual pinned AppImages offline",status="completed",conclusion="success")])
        artifact=dict(id=info["artifactId"],name=name,expired=False,size_in_bytes=info["metadataSize"],digest="sha256:"+info["sha256"],workflow_run={"id":m.RUN,"head_sha":m.HEAD,"repository_id":m.api.REPO_ID,"head_repository_id":m.api.REPO_ID})
        log=f"Uploading artifact: {name}.zip\nSHA256 digest of uploaded artifact is {info['sha256']}\nArtifact {name} successfully finalized. Artifact ID {info['artifactId']}\n".encode()
        def get(path):
            if path==f"actions/runs/{m.RUN}":value=run
            elif path=="git/commits/"+m.SOURCE:value=commit
            elif "/jobs?" in path:value={"total_count":1,"jobs":[job]}
            elif "/artifacts?" in path:value={"total_count":1,"artifacts":[artifact]}
            elif path==f"actions/artifacts/{info['artifactId']}":value=artifact
            else:raise AssertionError(path)
            return json.dumps(value).encode()
        m.verify_metadata("linux",info,get,lambda _:log)
        for obj,key,v in [(job,"conclusion","failure"),(job["steps"][0],"conclusion","failure"),(job["steps"][1],"status","in_progress"),(run,"status","queued"),(artifact,"expired",True),(run,"head_sha","f"*40)]:
            old=obj[key];obj[key]=v
            with self.assertRaises(ValueError):m.verify_metadata("linux",info,get,lambda _:log)
            obj[key]=old

if __name__=="__main__":unittest.main()
