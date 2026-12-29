"""Synthetic non-executable resource layouts and negative held-byte checks."""
import copy
import hashlib
import importlib.util
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
import preview_worker_resources as m
import preview_worker_native_handle as native
s = m.stage
spec=importlib.util.spec_from_file_location("headers",Path(__file__).with_name("preview_worker_package.test.py"))
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
header=mod.header

def config():
    return dict(identifier=s.ID,productName=s.NAME,mainBinaryName=s.BIN,version="3.32.1",
                bundle=dict(createUpdaterArtifacts=False,resources=copy.deepcopy(m.BASE_RESOURCES)),
                plugins=dict(updater=dict(endpoints=[],pubkey="")))

def fixture(root,platform="linux",arch="x86_64"):
    output=m.stage_dir(root,platform,arch); payload=output/"candidate-resources"
    (payload/"workers").mkdir(parents=True)
    paths=m.exact_paths(platform,arch)
    i={"appIdentifier":s.ID,"bundleVersion":"3.32.1","sourceVersion":"0.14.0",
       "channel":"refactor-preview","platform":platform,"arch":arch,"sourceSha":"a"*40,"sourceTree":"b"*40,"runAttempt":1}
    worker=payload/paths[2];worker.write_bytes(header(platform,arch));worker.chmod(0o755)
    manifest=s.worker_manifest(i,worker,platform,arch)
    (payload/paths[0]).write_bytes(s.canonical(i));(payload/paths[1]).write_bytes(s.canonical(manifest))
    graph=b"ge-plugin-host\nwasmtime v52.0.1\n";(output/"normal-runtime-tree.txt").write_bytes(graph)
    proof={"schemaVersion":1,"scope":"untrusted-preview-worker-stage-only","sourceSha":i["sourceSha"],
        "sourceTree":i["sourceTree"],"nativeTarget":s.TARGETS[(platform,arch)],"initialWorkerLockResolver":s.INITIAL_LOCK_PROOF,
        "currentWorkerLockedCompilation":s.LOCK_PROOF,"appIdentitySha256":s.sha(s.canonical(i)),
        "workerManifestSha256":s.sha(s.canonical(manifest)),"workerBinarySha256":s.file_sha(worker),"workerBytes":worker.stat().st_size,
        "runId":7,"runAttempt":1,"rustc":"release: 1.98.0\nhost: "+s.TARGETS[(platform,arch)],
        "runtimeTreeSha256":s.sha(graph),"packageInclusionVerified":False,"deploymentAuthenticated":False,"executionAuthorized":False}
    (output/"unsigned-stage-evidence.json").write_bytes(s.canonical(proof))
    extract=root/"package";extract.mkdir()
    if platform=="linux": resources=extract/"usr/lib"/s.NAME;exe=extract/"usr/bin"/s.BIN
    elif platform=="macos": resources=extract/(s.NAME+".app")/"Contents/Resources";exe=resources.parent/"MacOS"/s.BIN
    else: resources=extract;exe=extract/(s.BIN+".exe")
    exe.parent.mkdir(parents=True,exist_ok=True);exe.write_bytes(b"synthetic header only")
    shutil.copytree(payload,resources,dirs_exist_ok=True)
    installer=root/"installer";installer.write_bytes(b"synthetic installer")
    args=(output,i,extract,platform,arch,[arch],installer,s.file_sha(installer),installer.stat().st_size,"d"*64)
    return args,resources,payload

class Candidate(unittest.TestCase):
    def setUp(self):
        # These synthetic cross-target byte-layout fixtures contain headers,
        # not executable static musl images or authentic compiler receipts.
        # Scope only their local test environment, never the package process.
        self.synthetic_env=patch.dict(os.environ)
        self.synthetic_env.start()
        self.addCleanup(self.synthetic_env.stop)
        for k in ("GE_PREVIEW_WORKER_CANDIDATE","GE_PREVIEW_WORKER_CROSS_TARGET","GE_V5_CROSS_GATE","GITHUB_REF"):
            os.environ.pop(k,None)

    @unittest.skipIf(os.name=="nt","POSIX Linux fixture")
    def test_candidate_rejects_synthetic_gnu_and_fake_musl_proofs(self):
        for arch in ("x86_64","aarch64"):
            with self.subTest(arch=arch),tempfile.TemporaryDirectory() as d:
                args,_,_=fixture(Path(d).resolve(),"linux",arch)
                with patch.dict(os.environ,{"GE_PREVIEW_WORKER_CANDIDATE":"1"}):
                    with self.assertRaisesRegex(ValueError,"strict musl Worker required"):
                        m.inspect_candidate(*args)
                    proof=args[0]/"unsigned-stage-evidence.json"
                    forged=s.exact_json(proof);forged["nativeTarget"]=arch+"-unknown-linux-musl"
                    proof.write_bytes(s.canonical(forged))
                    with self.assertRaisesRegex(ValueError,"wrong static Worker provenance"):
                        m.inspect_candidate(*args)
                    self.assertEqual(os.environ["GE_PREVIEW_WORKER_CANDIDATE"],"1")
                self.assertNotIn("GE_PREVIEW_WORKER_CANDIDATE",os.environ)
    def test_cross_stage_proof_requires_intel_host_and_arm_binary_not_runtime(self):
        e={"GE_PREVIEW_WORKER_CROSS_TARGET":s.CROSS_TARGET,"GE_V5_CROSS_GATE":s.CROSS_GATE,"GITHUB_REF":s.CROSS_REF,"GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+s.WORKER_WORKFLOW+"@"+s.CROSS_REF,"RUNNER_OS":"macOS","RUNNER_ARCH":"X64"}
        with tempfile.TemporaryDirectory() as d:
            args,_,_=fixture(Path(d).resolve(),"macos","aarch64")
            proof=args[0]/"unsigned-stage-evidence.json";v=s.exact_json(proof);v.pop("nativeTarget")
            v.update(crossTarget=s.CROSS_TARGET,rustHost=s.CROSS_HOST,armRuntimeVerified=False,rustc="release: 1.98.0\nhost: "+s.CROSS_HOST)
            proof.write_bytes(s.canonical(v))
            with patch.dict(os.environ,e,clear=True):
                self.assertTrue(m.inspect_candidate(*args)["packageBytesMatched"])
                for bad in ({"rustHost":s.CROSS_TARGET},{"crossTarget":s.CROSS_HOST},{"armRuntimeVerified":True},{"nativeTarget":s.CROSS_TARGET},{"rustc":"release: 1.98.0\nhost: "+s.CROSS_TARGET}):
                    proof.write_bytes(s.canonical(v|bad))
                    with self.assertRaises(ValueError):m.inspect_candidate(*args)
                proof.write_bytes(s.canonical(v))
            with self.assertRaises(ValueError):m.inspect_candidate(*args)

    def test_exact_all_six_layout_bytes_nonadmitting(self):
        for platform,arch in s.TARGETS:
            if os.name=="nt" and platform!="windows": continue
            with self.subTest(platform=platform,arch=arch),tempfile.TemporaryDirectory() as d:
                args,resources,payload=fixture(Path(d).resolve(),platform,arch)
                evidence=m.inspect_candidate(*args)
                self.assertTrue(evidence["packageBytesMatched"])
                self.assertEqual(len(evidence["files"]),3)
                for flag in ("packageInclusionVerified","platformCodeSignatureVerified","installedResourceOwnerVerified",
                             "workerStaticImageVerified","deploymentAuthenticated","executionAuthorized","receiptIssued","signerProvisioned","stableRelease"):
                    self.assertIs(evidence[flag],False)
    def test_mapping_distinct_identity_arch_and_registration(self):
        root=Path("/synthetic")
        c=config();v=m.resource_plan(c,root,"linux","x86_64",["x86_64"])
        self.assertEqual(list(v["bundle"]["resources"].values()),["LICENSE","NOTICE",*m.exact_paths("linux","x86_64")])
        self.assertEqual(c,config())
        for update in ({"identifier":"stable"},{"plugins":{"updater":{"endpoints":["https://example.test"],"pubkey":""}}},
                       {"bundle":{"createUpdaterArtifacts":True,"resources":m.BASE_RESOURCES}},
                       {"bundle":{"createUpdaterArtifacts":False,"resources":{"*":"."}}},
                       {"plugins":{"updater":{"endpoints":[],"pubkey":"foreign"}}}):
            with self.assertRaises(ValueError):m.resource_plan(dict(c,**update),root,"linux","x86_64",["x86_64"])
        with self.assertRaises(ValueError):m.resource_plan(c,root,"macos","x86_64",["x86_64","aarch64"])
        with self.assertRaises(ValueError):m.resource_plan(c,root,"linux","x86_64",["aarch64"])
    @unittest.skipIf(os.name=="nt","Cross-target POSIX synthetic fixture; native Windows held path has separate test")
    def test_tamper_resources_manifest_and_installer(self):
        for which in ("binary","json","extra","installer","graph","proof","alternate"):
            with self.subTest(which=which),tempfile.TemporaryDirectory() as d:
                args,r,p=fixture(Path(d).resolve())
                if which=="binary":(r/m.exact_paths("linux","x86_64")[2]).write_bytes(header("linux","aarch64"))
                elif which=="json":(r/"worker-manifest.json").write_bytes(b'{"a":1}')
                elif which=="extra":(r/"workers/extra").write_bytes(b"bad")
                elif which=="installer":args[6].write_bytes(b"changed")
                elif which=="graph":(args[0]/"normal-runtime-tree.txt").write_bytes(b"changed")
                elif which=="proof":
                    proof=args[0]/"unsigned-stage-evidence.json";value=s.exact_json(proof);value["runAttempt"]=3;proof.write_bytes(s.canonical(value))
                else: r.rename(r.parent/"other")
                with self.assertRaises((ValueError,FileNotFoundError)):m.inspect_candidate(*args)
    @unittest.skipIf(os.name=="nt","POSIX link fixture")
    def test_held_rejects_aliases_duplicates_oversize(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve();a=root/"a";a.write_bytes(b'{"x":1,"x":1}');b=root/"b"
            with self.assertRaises(ValueError):m.raw_json(a)
            with self.assertRaises(ValueError):m.held(a,2)
            b.symlink_to(a)
            with self.assertRaises(ValueError):m.held(b,500)
            b.unlink();os.link(a,b)
            with self.assertRaises(ValueError):m.held(a,500)
    def test_win32_native_fake_snapshot_stream_and_negatives(self):
        class API:
            def __init__(self,change=None):self.change=change;self.reads=0;self.opens=0
            def open(self,p):self.opens+=1;return self.opens
            def close(self,h):pass
            def snapshot(self,h):
                v=dict(type=1,attributes=0,volumeSerial=7,fileIndex=8,fileIdVolume=7,fileId="a"*32,size=3,
                       links=1,creation=1,lastWrite=2,changeTime=3,finalPath=r"C:\fixture\file")
                if h==2 and self.change:v.update(self.change)
                return v
            def read(self,h,size):
                self.reads+=1;return b"abc" if self.reads==1 else b""
        p=Path(r"C:\fixture\file")
        self.assertEqual(native.windows_held(p,3,True,API())["raw"],b"abc")
        for change in (dict(attributes=0x400),dict(links=2),dict(fileId="b"*32),dict(size=4),dict(finalPath=r"C:\elsewhere")):
            with self.assertRaises(ValueError):native.windows_held(p,3,True,API(change))

if __name__=="__main__":unittest.main()
