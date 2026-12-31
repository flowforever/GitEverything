"""Offline verifier contracts; synthetic fixtures are never runtime evidence."""
import base64
import hashlib
import json
import pathlib
import runpy
import tempfile
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

M=runpy.run_path(str(pathlib.Path(__file__).with_name("e2e-published-smoke.py")))
ENV=dict(GE_PACKAGED_ROUTE="published-smoke",GITHUB_REPOSITORY=M["REPO"],GITHUB_REPOSITORY_ID=M["REPO_ID"],
         GITHUB_EVENT_NAME="push",GITHUB_REF=M["BRANCH"],RUNNER_ENVIRONMENT="github-hosted",GITHUB_JOB="smoke",
         GITHUB_SHA="1"*40,GITHUB_RUN_ID="1",GITHUB_RUN_ATTEMPT="1",GITHUB_ACTIONS="true",RUNNER_OS="Linux")

OLD,NEW=sorted(M["pins"](),key=M["version_tuple"])

class PublishedSmokeTests(unittest.TestCase):
    def test_only_exact_hosted_scope(self):
        M["check_context"]("linux",ENV,False)
        for k,v in {"GITHUB_REPOSITORY":"other/repo","GITHUB_REPOSITORY_ID":"1","GITHUB_EVENT_NAME":"pull_request",
                    "GITHUB_REF":"refs/heads/example","RUNNER_ENVIRONMENT":"self-hosted","GITHUB_JOB":"build",
                    "GITHUB_SHA":"broken","GITHUB_RUN_ID":"0","GE_PACKAGED_ROUTE":"candidate"}.items():
            with self.subTest(k=k),self.assertRaises(ValueError):
                M["check_context"]("linux",dict(ENV,**{k:v}),False)

    def test_event_scope(self):
        with tempfile.TemporaryDirectory() as d:
            event=pathlib.Path(d)/"event.json"
            env=dict(ENV,GITHUB_EVENT_PATH=str(event))
            valid={"ref":M["BRANCH"],"after":env["GITHUB_SHA"],
                   "repository":{"id":int(M["REPO_ID"]),"full_name":M["REPO"]},"deleted":False}
            event.write_text(json.dumps(valid))
            M["check_context"]("linux",env,True)
            for change in ({"ref":"refs/heads/master"},{"after":"0"*40},
                           {"repository":{"id":1,"full_name":M["REPO"]}},{"deleted":True}):
                event.write_text(json.dumps(dict(valid,**change)))
                with self.assertRaises(ValueError): M["check_context"]("linux",env,True)
            event.write_text(json.dumps(valid))
            for event_name in ("schedule","workflow_dispatch","pull_request"):
                with self.assertRaises(ValueError): M["check_context"]("linux",dict(env,GITHUB_EVENT_NAME=event_name),True)

    def test_exact_pin_roster_and_redirect(self):
        data=M["pins"]()
        for bad in ("latest","1.02.3","01.2.3","1.2.3-beta","../1.2.3"):
            with self.assertRaises(ValueError):
                M["version_tuple"](bad)
        self.assertEqual(set(data),{OLD,NEW})
        self.assertTrue(all(len(x["assets"])==8 for x in data.values()))
        for url in ("http://github.com/asset","https://evil.example/asset","https://github.com@evil.example/",
                    "https://user@github.com/","https://github.com:443/"):
            with self.assertRaises(ValueError):
                M["check_url"](url)
        self.assertEqual(M["check_url"]("https://release-assets.githubusercontent.com/blob"),"https://release-assets.githubusercontent.com/blob")

    def test_digest_and_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"candidate"
            p.write_bytes(b"package")
            a=dict(bytes=7,sha256=hashlib.sha256(b"package").hexdigest())
            M["check_file"](p,a)
            p.write_bytes(b"PACKage")
            with self.assertRaises(ValueError):
                M["check_file"](p,a)

    def test_signature_trusted_comment_and_payload(self):
        private=Ed25519PrivateKey.generate()
        public=private.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)
        keyid=b"12345678"
        key=base64.b64encode(b"untrusted comment: public key\n"+base64.b64encode(b"Ed"+keyid+public)+b"\n").decode()
        payload=b"synthetic-payload"
        note=b"timestamp:test"
        with tempfile.TemporaryDirectory() as d, patch.dict(M["verify_signature"].__globals__,{"PUBLIC_KEY":key}):
            file=pathlib.Path(d)/"synthetic"
            sig=file.with_name("synthetic.sig")
            file.write_bytes(payload)
            for magic in (b"Ed",b"ED"):
                s=private.sign(hashlib.blake2b(payload).digest() if magic==b"ED" else payload)
                def writer(comment):
                    sig.write_bytes(base64.b64encode(b"\n".join([b"untrusted comment: test",base64.b64encode(magic+keyid+s),
                        b"trusted comment: "+comment,base64.b64encode(private.sign(s+note))])+b"\n"))
                writer(note)
                M["verify_signature"](file)
                file.write_bytes(payload+b"x")
                with self.assertRaises(InvalidSignature):
                    M["verify_signature"](file)
                file.write_bytes(payload)
                writer(b"tampered")
                with self.assertRaises(InvalidSignature):
                    M["verify_signature"](file)

    def test_published_manifest_and_pair_not_historical(self):
        # Synthetic complete roster validates the reader independently of real downloads.
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            data={}
            for version in (OLD,NEW):
                folder=root/version
                folder.mkdir()
                release=dict(commit="a"*40,tag="fork-v"+version,releaseId=1,assets={})
                payloads={}
                for platform,name in M["LAYOUT"].items():
                    payloads[name]=version.encode()+platform.encode()
                    payloads[name+".sig"]=b"synthetic-signature"
                updater={"version":version,"platforms":{k:{"url":f"https://github.com/flowforever/GitDesktop/releases/download/{release['tag']}/{M['LAYOUT'][target]}",
                                                           "signature":"synthetic-signature"} for k,target in M["ALIASES"].items()}}
                payloads["fork-stable.json"]=json.dumps(updater).encode()
                def pin(payload):
                    return dict(bytes=len(payload),sha256=hashlib.sha256(payload).hexdigest())
                release["assets"]={name:pin(payload) for name,payload in payloads.items()}
                payloads["BUILD.json"]=json.dumps({"version":version,"commit":release["commit"],
                                                   "files":{k:v["sha256"] for k,v in release["assets"].items()}}).encode()
                release["assets"]["BUILD.json"]=pin(payloads["BUILD.json"])
                data[version]=release
                for name in M["selected_names"]("linux"):
                    (folder/name).write_bytes(payloads[name])
            env=dict(ENV)
            with patch.dict(M["read_pair"].__globals__,{"pins":lambda:data}):
                pair=M["read_pair"](root,"linux",env)
                self.assertEqual(pair["layer"],"packaged-published-qualification")
                self.assertIs(pair["candidate"],False)
                self.assertIs(pair["caseAdmitted"],False)
                self.assertIs(pair["qualificationOnly"],True)
                self.assertEqual(pair["releasePins"][NEW]["tag"],"fork-v0.15.112")
                with self.assertRaises(ValueError):
                    M["read_pair"](root,"linux",env,False)
                changed=root/NEW/M["LAYOUT"]["linux"]
                changed.write_bytes(b"x"*changed.stat().st_size)
                with self.assertRaises(ValueError):
                    M["read_pair"](root,"linux",env)

if __name__=="__main__":
    unittest.main()
