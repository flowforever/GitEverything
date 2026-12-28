import copy,hashlib,importlib.util,io,json,pathlib,unittest,zipfile
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("reuse",pathlib.Path(__file__).with_name("e2e-pr-package-candidate-reuse.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Reuse(unittest.TestCase):
    def fixture(self,slot="linux"):
        name=m.SLOTS[slot][2]
        def data(o):return json.dumps(o).encode()
        files={name:b"exact fixture bytes",name+".sig":b"synthetic signature bytes","config.json":b'{"config":"fixture only"}',"candidate.key.pub":b"fixture public key"}
        context={"schemaVersion":1,"sourceSha":m.SOURCE,"sourceTree":m.TREE,"baseSha":m.BASE,"headSha":m.HEAD,"prNumber":m.PR,"job":"packaged-"+slot,"runId":str(m.RUN),"attempt":str(m.ATTEMPT),"oldVersion":"0.15.111","oldSourceSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","oldReleaseTag":"fork-v0.15.111","candidateVersion":"0.15.112","channel":"unpublished-disposable-pr-candidate","releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
        files["source.json"]=data({**context,"platform":slot,"configDigest":m.sha(files["config.json"])})
        pair={**context,"platform":slot,"oldAsset":{"name":name,"bytes":13,"sha256":"a"*64,"signatureSha256":"b"*64},"candidateAsset":{"name":name,"bytes":len(files[name]),"sha256":m.sha(files[name]),"signatureSha256":m.sha(files[name+".sig"])},"signing":{"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":m.sha(files["candidate.key.pub"]),"candidateConfigSha256":m.sha(files["config.json"])}}
        files["pr-candidate-pair.json"]=data(pair)
        return files,pair
    def archive(self,slot,files):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,"w",zipfile.ZIP_DEFLATED) as z:
            for n,b in files.items():z.writestr(n,b)
        raw=stream.getvalue()
        info={"artifactId":123,"name":f"unpublished-pr-candidate-{slot}-{m.RUN}-attempt-{m.ATTEMPT}","sha256":m.sha(raw),"metadataSize":len(raw)}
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
