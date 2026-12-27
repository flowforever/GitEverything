"""No install/network/real signing secret. Synthetic keys generated in memory."""
import base64
import hashlib
import importlib.util
import os
import pathlib
import tempfile
import unittest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding,PublicFormat

HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("checker",HERE/"e2e-offline-updater-signatures.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
b64=base64.b64encode


def synthetic(payload=b"synthetic installer fixture",comment=b"timestamp:1\tfile:fixture.bin\tversion:2.0.1",algo=b"ED"):
    private=Ed25519PrivateKey.generate()
    key_id=b"12345678"
    raw=b"Ed"+key_id+private.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)
    public=b64(b"untrusted comment: minisign public key: fixture\n"+b64(raw)+b"\n")
    sign=private.sign(hashlib.blake2b(payload).digest() if algo==b"ED" else payload)
    sig=b64(b"untrusted comment: signature from synthetic fixture\n"+b64(algo+key_id+sign)+b"\n"+
            m.TRUSTED+comment+b"\n"+b64(private.sign(sign+comment))+b"\n")
    return payload,public,sig,m.sha(raw)


class OfflineTests(unittest.TestCase):
    def test_official_tauri_updater_versioned_vector(self):
        # Public test vector from Tauri plugins-workspace updater offline tests;
        # payload "test" and versioned tauri signer output, no secret key.
        pub=b64(b"untrusted comment: minisign public key: A49EF4746FA6E6D7\nRWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe")
        sig=b64(b"untrusted comment: signature from tauri secret key\n"
                b"RUTX5qZvdPSepPF2zsjvP/L/TQtBLRnWRvaq+4omK1UEugtQp/USrGiI1v762sDy3id3aor7bRC9ETyeot6lMHHrWoZ5hjUM1Qc=\n"
                b"trusted comment: timestamp:1791649051\tfile:payload\tversion:2.0.0\n"
                b"DDq2CLOEl5cQmC2eJRHlnZPVViOZsu1CjpPKQoei4A/XBfkDqGO0B+QMrcrHgEQ5qV3mne75tdFWhJpqUXh9AA==")
        fingerprint=m.sha(base64.b64decode(base64.b64decode(pub).splitlines()[1]))
        result=m.verify_bytes(b"test",sig,pub,fingerprint=fingerprint,version="2.0.0",installed="1.99.99")
        self.assertTrue(result["payloadSignatureVerified"])
        self.assertTrue(result["trustedCommentSignatureVerified"])

    def test_synthetic_payload_modified_and_wrong_key(self):
        payload,pub,sig,fp=synthetic()
        self.assertEqual(m.verify_bytes(payload,sig,pub,fingerprint=fp,version="2.0.1")["signedVersion"],"2.0.1")
        _,wrong,_,wrongfp=synthetic()
        variants=[(payload+b"!",sig,pub,fp),(payload,sig,wrong,fp),
                  (payload,sig,wrong,wrongfp),(payload,sig,b"",fp),(payload,sig,pub,None)]
        for p,s,k,f in variants:
            with self.subTest(p=p,key=k[:8]),self.assertRaises(ValueError):
                m.verify_bytes(p,s,k,fingerprint=f,version="2.0.1")

    def test_global_signature_and_trusted_comment_tamper(self):
        payload,pub,sig,fp=synthetic()
        rows=base64.b64decode(sig).splitlines()
        changed=list(rows);changed[2]=changed[2].replace(b"version:2.0.1",b"version:2.0.2")
        other=list(rows); global_bytes=bytearray(base64.b64decode(other[3]));global_bytes[0]^=1;other[3]=b64(global_bytes)
        body=list(rows);binary=bytearray(base64.b64decode(body[1]));binary[-1]^=1;body[1]=b64(binary)
        for r in (changed,other,body):
            with self.assertRaisesRegex(ValueError,"cryptographic signature"):
                m.verify_bytes(payload,b64(b"\n".join(r)),pub,fingerprint=fp,version="2.0.1")

    def test_signed_version_and_antirollback(self):
        payload,pub,sig,fp=synthetic()
        for version,installed in (("2.0.2",None),("2.0.1","2.0.1"),("2.0.1","3.0.0"),("02.0.1",None)):
            with self.subTest(v=version,i=installed),self.assertRaises(ValueError):
                m.verify_bytes(payload,sig,pub,fingerprint=fp,version=version,installed=installed)
        for comment in (b"timestamp:1",b"version:2.0.1\tversion:2.0.1"):
            p,k,s,f=synthetic(comment=comment)
            with self.assertRaisesRegex(ValueError,"missing/duplicate"):
                m.verify_bytes(p,s,k,fingerprint=f,version="2.0.1")
        p,k,s,f=synthetic(algo=b"Ed")
        with self.assertRaisesRegex(ValueError,"prehashed"):
            m.verify_bytes(p,s,k,fingerprint=f,version="2.0.1")

    def test_canonical_format_and_exact_pin_guards(self):
        p,k,s,f=synthetic()
        for altered in (s+b"\n\n",s+b"!",s[:-5],b"bogus"):
            with self.assertRaises(ValueError):
                m.verify_bytes(p,altered,k,fingerprint=f,version="2.0.1")
        with tempfile.TemporaryDirectory() as directory:
            path=pathlib.Path(directory)
            pin={"name":"asset","bytes":len(p),"digest":"sha256:"+m.sha(p)}
            (path/"asset").write_bytes(p)
            self.assertEqual(m.pinned_payload(path,pin)[2],hashlib.blake2b(p).digest())
            (path/"asset").write_bytes(b"!" + p[1:])
            with self.assertRaisesRegex(ValueError,"SHA256 mismatch"):
                m.pinned_payload(path,pin)
        self.assertEqual(m.sha((HERE.parent/"test/e2e/packaged/releases.json").read_bytes()),m.RELEASE_PINS_SHA256)
        upstream=m.unique_json((HERE.parent/"src-tauri/tauri.conf.json").read_bytes())["plugins"]["updater"]["pubkey"]
        with self.assertRaisesRegex(ValueError,"trusted exact identity"):
            m.parse_key(upstream,m.FORK_KEY_SHA256)


class ActualReadOnlyTests(unittest.TestCase):
    def test_actual_release_asset_negative_paths(self):
        root=os.getenv("GE_SIGNATURE_TEST_ASSET_ROOT")
        key=os.getenv("GE_SIGNATURE_TEST_PUBKEY")
        if not root and not key:
            self.skipTest("actual downloaded assets not explicitly supplied")
        self.assertTrue(root and key)
        public=pathlib.Path(key).read_bytes()
        root=pathlib.Path(root)
        asset=m.SLOTS["windows"][0]
        old=(root/"0.15.110"/asset).read_bytes()
        oldsig=(root/"0.15.110"/(asset+".sig")).read_bytes()
        new=(root/"0.15.111"/asset).read_bytes()
        newsig=(root/"0.15.111"/(asset+".sig")).read_bytes()
        # Test actual payload cryptographic rejection, not merely digest pin check.
        mutated=bytes([new[0]^1])+new[1:]
        rows=base64.b64decode(newsig.strip()).splitlines()
        rows[2]=rows[2].replace(b"version:0.15.111",b"version:0.15.112")
        altered=b64(b"\n".join(rows))
        self.assertTrue(m.verify_bytes(new,newsig,public,fingerprint=m.FORK_KEY_SHA256,
                                      version="0.15.111",installed="0.15.110")["payloadSignatureVerified"])
        for p,s,v,i in ((mutated,newsig,"0.15.111","0.15.110"),
                        (new,altered,"0.15.112","0.15.110"),
                        (old,oldsig,"0.15.111","0.15.110"),
                        (old,oldsig,"0.15.110","0.15.111"),
                        (new,newsig,"0.15.111","0.15.111")):
            with self.subTest(version=v,installed=i),self.assertRaises(ValueError):
                m.verify_bytes(p,s,public,fingerprint=m.FORK_KEY_SHA256,version=v,installed=i)


if __name__=="__main__":
    unittest.main()
