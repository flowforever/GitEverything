"""End-to-end synthetic cryptographic fixtures; never actual package/admission."""
import base64
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding,PublicFormat

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("wrapper",HERE/"e2e-packaged-signature-proof.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
o=m.offline
b64=base64.b64encode

def raw_json(v):return (json.dumps(v,indent=2)+"\n").encode()

class Fixture:
    def __init__(self,temp,platform="linux",signed_new="0.15.111"):
        self.root=temp/"repo";self.root.mkdir()
        self.runner=temp/"runner";self.runner.mkdir()
        self.assets=self.runner/"ge-packaged-input";self.assets.mkdir()
        self.out=self.runner/f"ge-packaged-{platform}-evidence";self.out.mkdir()
        self.platform=platform
        self.git("init","-b","main")
        (self.root/"fixture.txt").write_text("synthetic source")
        self.git("add",".");self.git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-m","fixture")
        sha=self.git("rev-parse","HEAD");tree=self.git("rev-parse","HEAD^{tree}")
        self.release_meta={"0.15.110":("a"*40,1,2,3),"0.15.111":(sha,4,5,6)}
        key=Ed25519PrivateKey.generate()
        keyid=b"12345678"; raw=b"Ed"+keyid+key.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)
        public=b64(b"untrusted comment: minisign public key: synthetic\n"+b64(raw)+b"\n")+b"\n"
        self.pins_path=self.root/"test/e2e/packaged/releases.json";self.pins_path.parent.mkdir(parents=True)
        self.key_path=self.pins_path.with_name("fork-updater-public-key.b64");self.key_path.write_bytes(public)
        self.pins=dict(schemaVersion=1,repository=o.REPOSITORY,repositoryId=1460836179)
        downloaded=[]
        for version,slot in (("0.15.110","previous"),("0.15.111","baseline")):
            directory=self.assets/version;directory.mkdir()
            files={};entries={}
            for plat,(asset,slots) in o.SLOTS.items():
                payload=f"synthetic:{version}:{asset}".encode()
                sign=key.sign(hashlib.blake2b(payload).digest())
                comment=f"timestamp:1\tfile:{asset}\tversion:{signed_new if version=='0.15.111' else version}".encode()
                signature=b64(b"untrusted comment: signature from synthetic fixture\n"+b64(b"ED"+keyid+sign)+b"\n"+
                    o.TRUSTED+comment+b"\n"+b64(key.sign(sign+comment))+b"\n")
                files[asset]=payload;files[asset+".sig"]=signature
                for s in slots:entries[s]={"url":f"https://github.com/flowforever/GitDesktop/releases/download/fork-v{version}/{asset}",
                    "signature":signature.decode()}
            files["fork-stable.json"]=raw_json(dict(version=version,platforms=entries))
            commit=self.release_meta[version][0]
            files["BUILD.json"]=raw_json(dict(version=version,commit=commit,files={k:o.sha(v) for k,v in files.items()}))
            pins=[dict(name=k,bytes=len(v),digest="sha256:"+o.sha(v)) for k,v in files.items()]
            release=dict(version=version,tag="fork-v"+version,commit=commit,assets=pins)
            self.pins[slot]=release
            asset=o.SLOTS[platform][0];names={"BUILD.json","fork-stable.json",asset,asset+".sig"}
            for name in names:(directory/name).write_bytes(files[name])
            downloaded.append({**release,"assets":[p for p in pins if p["name"] in names],"buildIdentityVerified":True})
        self.pins_path.write_bytes(raw_json(self.pins))
        manifest=self.root/"docs/quality/baseline/manifest.json";manifest.parent.mkdir(parents=True)
        manifest.write_bytes(raw_json(dict(merged_sha=sha,tree=tree,release_sha=sha,release_tag="fork-v0.15.111",
                                            package_digests=self.pins["baseline"]["assets"])))
        # Real LF Git blobs, independent of a synthetic checkout's line endings.
        self.git("-c","core.autocrlf=false","add","test/e2e/packaged","docs/quality/baseline")
        self.git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-m","fixture pins")
        tested_sha=self.git("rev-parse","HEAD");tested_tree=self.git("rev-parse","HEAD^{tree}")
        (self.out/"download.json").write_bytes(raw_json(dict(platform=platform,releases=downloaded)))
        (self.out/"source-identity.json").write_bytes(raw_json(dict(sourceSha=tested_sha,sourceTree=tested_tree,baselineSha=sha,baselineTree=tree,
            checkedBase=sha,sourceRelation="exact-product-test-only-delta",productEquivalent=True,nonTestChanges=[])))
        self.env=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",RUNNER_OS=m.OS_NAMES[platform],
            GITHUB_REPOSITORY=o.REPOSITORY,GITHUB_SHA=tested_sha,GITHUB_RUN_ID="100",GITHUB_RUN_ATTEMPT="2",
            GITHUB_WORKSPACE=str(self.root),RUNNER_TEMP=str(self.runner),GE_PACKAGED_DIR=str(self.assets),GE_E2E_OUTPUT_DIR=str(self.out))
        self.patches=(patch.multiple(o,FORK_KEY_SHA256=o.sha(raw),FORK_KEY_ID=keyid[::-1].hex(),
            RELEASE_PINS_SHA256=o.sha(self.pins_path.read_bytes()),RELEASES=self.release_meta),
            patch.object(m,"PUBLIC_KEY_FILE_SHA256",o.sha(public)))
    def git(self,*args):return subprocess.check_output(["git",*args],cwd=self.root,text=True,stderr=subprocess.DEVNULL).strip()
    def verify(self):
        with self.patches[0],self.patches[1]:
            return m.verify_existing(self.platform,self.env,self.root)

class WrapperTests(unittest.TestCase):
    def test_observed_real_public_key_exact_identity(self):
        key=m.ROOT/"test/e2e/packaged/fork-updater-public-key.b64"
        canonical=subprocess.check_output(["git","cat-file","blob","HEAD:test/e2e/packaged/fork-updater-public-key.b64"],cwd=m.ROOT)
        self.assertEqual(o.sha(canonical),m.PUBLIC_KEY_FILE_SHA256)
        self.assertIn(key.read_bytes(),(canonical,canonical.replace(b"\n",b"\r\n")))
        self.assertEqual(o.parse_key(canonical,o.FORK_KEY_SHA256)[0][::-1].hex(),o.FORK_KEY_ID)

    def test_all_platform_pair_real_crypto_synthetic_bytes(self):
        for platform in m.OS_NAMES:
            with tempfile.TemporaryDirectory() as tmp:
                f=Fixture(Path(tmp),platform);out,result=f.verify()
                self.assertEqual(result["platformsVerified"],[platform])
                self.assertEqual([r["version"] for r in result["releases"]],["0.15.110","0.15.111"])
                self.assertTrue(all(r["assets"][0]["payloadSignatureVerified"] for r in result["releases"]))
                self.assertFalse(result["osCodeSigningVerified"]);self.assertFalse(result["caseAdmitted"])
                self.assertFalse(result["updaterInstallVerified"]);self.assertFalse(result["installExecuted"])
                target=m.write_proof(out,result)
                self.assertEqual(json.loads(target.read_text()),result)
                with self.assertRaises(FileExistsError):m.write_proof(out,result)

    def test_invalid_download_or_payload_fails_without_proof(self):
        for mutation in ("payload","missing","signature","feed","report","key","source","pins"):
            with tempfile.TemporaryDirectory() as tmp:
                f=Fixture(Path(tmp))
                asset=o.SLOTS[f.platform][0]
                p=f.assets/"0.15.111"/asset
                if mutation=="payload":
                    v=p.read_bytes();p.write_bytes(b"!"+v[1:])
                elif mutation=="missing":p.unlink()
                elif mutation=="signature":p.with_name(asset+".sig").write_bytes(b"bad")
                elif mutation=="feed":p.with_name("fork-stable.json").write_bytes(b"{}")
                elif mutation=="report":
                    r=f.out/"download.json";value=json.loads(r.read_text());value["releases"][0]["commit"]="b"*40;r.write_bytes(raw_json(value))
                elif mutation=="key":f.key_path.write_bytes(b"wrong")
                elif mutation=="source":
                    r=f.out/"source-identity.json";value=json.loads(r.read_text());value["sourceSha"]="b"*40;r.write_bytes(raw_json(value))
                else:f.pins_path.write_bytes(f.pins_path.read_bytes()+b" ")
                with self.subTest(mutation=mutation),self.assertRaises(ValueError):f.verify()
                self.assertFalse((f.out/m.REPORT_NAME).exists())

    def test_windows_exact_crlf_checkout_and_raw_git_blob_binding(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Fixture(Path(tmp),"windows")
            canonical_key=f.key_path.read_bytes()
            canonical_pins=f.pins_path.read_bytes()
            f.key_path.write_bytes(canonical_key.replace(b"\n",b"\r\n"))
            f.pins_path.write_bytes(canonical_pins.replace(b"\n",b"\r\n"))
            _,result=f.verify()
            self.assertEqual(result["publicKeyFileSha256"],o.sha(canonical_key))
            self.assertEqual(result["releasePinsSha256"],o.sha(canonical_pins))
            for name,canonical,raw in (("publicKey",canonical_key,f.key_path.read_bytes()),
                                       ("releasePins",canonical_pins,f.pins_path.read_bytes())):
                proof=result["canonicalCheckoutPins"][name]
                self.assertEqual(proof["gitBlobSha256"],o.sha(canonical))
                self.assertEqual(proof["checkoutSha256"],o.sha(raw))
                self.assertEqual(proof["checkoutEncoding"],"windows-crlf-exact")
            self.assertTrue(all(r["assets"][0]["payloadSignatureVerified"] for r in result["releases"]))

    def test_crlf_tamper_multiline_mixed_and_nonwindows_denied(self):
        for mutation in ("extra-line","extra-cr","missing-final","embedded-newline","tampered","mixed-json","nonwindows","changed-blob"):
            with self.subTest(mutation=mutation),tempfile.TemporaryDirectory() as tmp:
                f=Fixture(Path(tmp),"linux" if mutation=="nonwindows" else "windows")
                key=f.key_path.read_bytes()
                if mutation=="extra-line":f.key_path.write_bytes(key+b"\r\n")
                elif mutation=="extra-cr":f.key_path.write_bytes(key.replace(b"\n",b"\r\r\n"))
                elif mutation=="missing-final":f.key_path.write_bytes(key.rstrip(b"\n"))
                elif mutation=="embedded-newline":f.key_path.write_bytes(key[:10]+b"\r\n"+key[10:])
                elif mutation=="tampered":f.key_path.write_bytes(b"A"+key[1:] if key[0]!=65 else b"B"+key[1:])
                elif mutation=="mixed-json":f.pins_path.write_bytes(f.pins_path.read_bytes().replace(b"\n",b"\r\n",1))
                elif mutation=="nonwindows":f.key_path.write_bytes(key.replace(b"\n",b"\r\n"))
                else:
                    f.key_path.write_bytes(key+b" ")
                    f.git("-c","core.autocrlf=false","add","test/e2e/packaged/fork-updater-public-key.b64")
                    f.git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-m","tampered")
                    f.key_path.write_bytes(key)
                with self.assertRaises(ValueError):f.verify()
                self.assertFalse((f.out/m.REPORT_NAME).exists())

    def test_valid_crypto_with_rollback_signed_version_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Fixture(Path(tmp),signed_new="0.15.110")
            with self.assertRaisesRegex(ValueError,"signed version differs"):f.verify()
            self.assertFalse((f.out/m.REPORT_NAME).exists())

    def test_hosted_identity_paths_and_existing_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Fixture(Path(tmp))
            for key,value in (("RUNNER_OS","Windows"),("GITHUB_ACTIONS","false"),("RUNNER_ENVIRONMENT","self-hosted"),
                ("GITHUB_REPOSITORY","elsewhere/repo"),("GE_PACKAGED_DIR",str(f.out)),("GITHUB_RUN_ATTEMPT","0")):
                with self.subTest(key=key),self.assertRaises(ValueError):m.fixture_paths("linux",{**f.env,key:value})
            (f.out/m.REPORT_NAME).write_text("stale")
            with self.assertRaises(ValueError):m.fixture_paths("linux",f.env)

if __name__=="__main__":unittest.main()
