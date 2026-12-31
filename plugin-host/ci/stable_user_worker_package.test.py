"""Pure exact stable scope/resource/manifest guards. No build or native launch."""
import copy
import struct
from pathlib import Path
import unittest
from unittest.mock import patch
import stable_user_worker_package as stable
def env(slot):
    runner,arch=stable.RUNNERS[slot]
    return {"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":"flowforever/GitEverything",
        "GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_ACTOR_ID":"1191872",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":"refs/heads/master",
        "GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+stable.WORKFLOW+"@refs/heads/master",
        "GE_STABLE_USER_WORKER_SLOT":slot,"RUNNER_OS":runner,"RUNNER_ARCH":arch,
        "FORK_STABLE_SOURCE_SHA":"a"*40,"FORK_STABLE_SOURCE_TREE":"b"*40,"FORK_STABLE_WORKFLOW_BLOB":"c"*40,
        "GITHUB_WORKFLOW_SHA":"d"*40,"GITHUB_RUN_ID":"1","GITHUB_RUN_NUMBER":"2","GITHUB_RUN_ATTEMPT":"1",
        "FORK_STABLE_VERSION":"0.15.112"}
def config(slot):
    bundle={"resources":copy.deepcopy(stable.custody.BASE_RESOURCES),"createUpdaterArtifacts":slot!="macos"}
    if slot=="macos":bundle["macOS"]={"bundleVersion":"0.15.112","signingIdentity":"-","infoPlist":"native/FinderInfo.plist"}
    if slot=="windows":bundle["windows"]={"nsis":{"installerHooks":"windows/folder-menu.nsh"}}
    return {"identifier":stable.ID,"productName":stable.product(slot),"mainBinaryName":stable.BIN,"version":"0.15.112",
        "bundle":bundle,"plugins":{"updater":{"endpoints":[stable.ENDPOINT],"pubkey":"fixture-public","requireSignedVersion":True}}}
class StableTests(unittest.TestCase):
    def test_scope_exact_host_owner_and_event(self):
        for slot in stable.SLOTS:stable.scope_env(env(slot),slot,"stage")
        for key,value in [("GITHUB_ACTOR_ID","2"),("GITHUB_REPOSITORY","flowforever/other"),("GITHUB_REF","refs/heads/other"),
                          ("GITHUB_EVENT_NAME","pull_request"),("GITHUB_WORKFLOW_REF","other"),("FORK_STABLE_SOURCE_TREE","wrong"),
                          ("RUNNER_ARCH","ARM64"),("GE_STABLE_USER_WORKER_SLOT","macos")]:
            e=env("linux");e[key]=value
            with self.assertRaises(ValueError):stable.scope_env(e,"linux","stage")
    def test_no_signing_or_runtime_or_preview_authority_in_worker_stage(self):
        for key in stable.FORBIDDEN:
            e=env("linux");e[key]="1"
            with self.assertRaises(ValueError):stable.scope_env(e,"linux","stage")
        for name in stable.PINS.values():
            e=env("linux");e[name]="a"*64
            with self.assertRaises(ValueError):stable.scope_env(e,"linux","stage")
    def test_exact_per_arch_inspect_no_generic_fallback(self):
        e=env("macos")
        for p,a in stable.expected_targets("macos"):e[stable.PINS[p,a]]="a"*64
        stable.scope_env(e,"macos","inspect")
        for missing in [stable.PINS["macos","x86_64"],stable.PINS["macos","aarch64"]]:
            bad=dict(e);del bad[missing]
            with self.assertRaises(ValueError):stable.scope_env(bad,"macos","inspect")
        for extra in [stable.PINS["linux","x86_64"],"GE_USER_WORKER_MANIFEST_SHA256"]:
            bad=dict(e);bad[extra]="b"*64
            with self.assertRaises(ValueError):stable.scope_env(bad,"macos","inspect")
    def test_exact_resource_map_preserves_identity_updater_hooks_and_source(self):
        temp=Path("/fixed/private/fixture")
        for slot in stable.SLOTS:
            before=config(slot);original=copy.deepcopy(before)
            result=stable.resource_plan(before,temp,slot,"0.15.112","fixture-public")
            self.assertEqual(before,original)
            resources=result["bundle"]["resources"]
            self.assertEqual(len(resources),2+3*len(stable.expected_targets(slot))+(2 if slot=="linux" else 0))
            if slot=="linux":
                for rel in stable.SIDECAR_PATHS:
                    self.assertEqual(resources[str(stable.sidecar_payload(temp)/rel)],f"{stable.SIDECAR_RESOURCE}/{rel}")
            else:self.assertFalse(any("sidecar-resources-v1" in value for value in resources.values()))
            for p,a in stable.expected_targets(slot):
                for rel in stable.paths(p,a):
                    self.assertEqual(resources[str(stable.output(temp,p,a)/"candidate-resources"/Path(rel))],
                                     stable.destination(p,a,rel))
            result["bundle"]["resources"]=original["bundle"]["resources"]
            self.assertEqual(result,original)
    def test_sidecar_only_linux_compile_pin_and_exact_manifest(self):
        e=env("linux");e[stable.PINS["linux","x86_64"]]="a"*64
        with self.assertRaises(ValueError):stable.scope_env(e,"linux","inspect")
        e[stable.SIDECAR_PIN]="b"*64;stable.scope_env(e,"linux","inspect")
        e[stable.SIDECAR_PIN]="0"*64
        with self.assertRaises(ValueError):stable.scope_env(e,"linux","inspect")
        for slot in ("linux","windows","macos"):
            bad=env(slot);bad[stable.SIDECAR_PIN]="b"*64
            with self.assertRaises(ValueError):stable.scope_env(bad,slot,"stage")
            if slot!="linux":
                for p,a in stable.expected_targets(slot):bad[stable.PINS[p,a]]="c"*64
                with self.assertRaises(ValueError):stable.scope_env(bad,slot,"inspect")
        raw=bytearray(120);raw[:7]=b"\x7fELF\x02\x01\x01"
        struct.pack_into("<HH",raw,16,2,62);struct.pack_into("<Q",raw,32,64)
        struct.pack_into("<HHH",raw,52,64,56,1);struct.pack_into("<I",raw,64,1)
        b={"raw":bytes(raw),"bytes":len(raw),"sha256":stable.sha(raw),"mode":0o755}
        m=stable.sidecar_manifest(b)
        self.assertEqual(m,{"schema":1,"id":"giteverything.worktree-status-sidecar","version":"0.1.0",
            "target":"linux-x86_64","protocol":"worktree-status-v1-confined","file":"ge-worktree-status-sidecar",
            "sha256":b["sha256"],"bytes":b["bytes"]})
        for bad in [dict(b,mode=0o644),dict(b,sha256="a"*64),dict(b,bytes=1)]:
            with self.assertRaises(ValueError):stable.sidecar_manifest(bad)
        for kind in (2,3):
            # PT_DYNAMIC and PT_INTERP are rejected, even with no imported libraries.
            struct.pack_into("<I",raw,64,kind)
            with self.assertRaises(ValueError):stable.sidecar_elf(bytes(raw))
        struct.pack_into("<I",raw,64,1)
        struct.pack_into("<H",raw,16,3)
        with self.assertRaises(ValueError):stable.sidecar_elf(bytes(raw))
    def test_wrong_preview_or_stable_registration_and_pubkey_denied(self):
        for slot in stable.SLOTS:
            for bad in [dict(config(slot),identifier="io.github.flowforever.giteverything.refactor-preview"),
                        dict(config(slot),productName="foreign"),dict(config(slot),mainBinaryName="other")]:
                with self.assertRaises(ValueError):stable.resource_plan(bad,Path("/tmp"),slot,"0.15.112","fixture-public")
        wrong=config("windows");wrong["bundle"]["windows"]["nsis"]["installerHooks"]=""
        with self.assertRaises(ValueError):stable.resource_plan(wrong,Path("/tmp"),"windows","0.15.112","fixture-public")
        with self.assertRaises(ValueError):stable.resource_plan(config("linux"),Path("/tmp"),"linux","0.15.112","foreign")
    def test_manifest_distinct_target_hash_and_strict_shape(self):
        common={"channel":"fork-stable","appIdentifier":stable.ID,"bundleVersion":"0.15.112","sourceVersion":"0.15.0"}
        binary={"header":b"test","bytes":100,"sha256":"a"*64,"mode":0o755}
        with patch.object(stable.stage,"header_ok",return_value=True):
            a=stable.manifest_for({**common,"platform":"macos","arch":"x86_64"},binary,"macos","x86_64")
            b=stable.manifest_for({**common,"platform":"macos","arch":"aarch64"},binary,"macos","aarch64")
            self.assertNotEqual(a["appManifestSha256"],b["appManifestSha256"])
            self.assertEqual(set(a),{"appIdentifier","bundleVersion","sourceVersion","appManifestSha256","workerVersion",
                "workerLockSha256","platform","arch","abi","requestMagic","responseMagic","relativePath","bytes","binarySha256"})
            for altered in [{**common,"platform":"macos","arch":"aarch64"},{**common,"channel":"refactor-preview","platform":"macos","arch":"x86_64"}]:
                with self.assertRaises(ValueError):stable.manifest_for(altered,binary,"macos","x86_64")
        with patch.object(stable.stage,"header_ok",return_value=False):
            with self.assertRaises(ValueError):stable.manifest_for({**common,"platform":"macos","arch":"x86_64"},binary,"macos","x86_64")
if __name__=="__main__":unittest.main()
