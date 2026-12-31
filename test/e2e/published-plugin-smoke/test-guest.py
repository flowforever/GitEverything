#!/usr/bin/env python3
"""Offline fixture compiler/consumer test using pinned Wasmtime Python 51.
Not app execution, proof of UI behavior, or release authority.
"""
import hashlib
import json
from pathlib import Path
import unittest
import wasmtime
from wasmtime.component import Component,Linker

root=Path(__file__).resolve().parent
expected=b'{"op":"capability-invoke","capabilityId":"giteverything.worktree-status","version":"1.0.0","operation":"read-status","payload":null}'
binary=(root/"fixtures/status-consumer/component.wasm").read_bytes()

class GuestTests(unittest.TestCase):
    def execute(self,payload):
        engine=wasmtime.Engine(); c=Component(engine,binary); s=wasmtime.Store(engine); link=Linker(engine)
        calls=[]
        def call(store,req):
            calls.append(bytes(req))
            return payload
        with link.root() as parent:
            with parent.add_instance("giteverything:extension/host-operations@1.0.0") as api:
                api.add_func("call",call)
        instance=link.instantiate(s,c)
        self.assertEqual(instance.get_func(s,"abi-version")(s),3)
        out=instance.get_func(s,"run")(s)
        self.assertEqual(calls,[expected])
        return json.loads(bytes(out))
    def test_exact_compiled_fixture_and_sdk_identity(self):
        self.assertEqual(bytes(wasmtime.wat2wasm((root/"status-consumer.wat").read_text())),binary)
        self.assertEqual(hashlib.sha256(binary).hexdigest(),"9ff586ad0ebbca138d6b3dd574f6187428b8a2ac463c0f9afe5abd834b5dab7c")
        m=json.loads((root/"fixtures/status-consumer/manifest.json").read_text())
        self.assertEqual(m["runtime"]["componentBytes"],len(binary)); self.assertEqual(m["runtime"]["componentSha256"],hashlib.sha256(binary).hexdigest())
        self.assertEqual(m["permissions"],[{"capability":"platform.capability","scope":"approved-platform-contracts"}])
        self.assertEqual(m["consumes"],[{"capabilityId":"giteverything.worktree-status","versionRange":"^1.0.0","optional":False,"operations":[{"name":"read-status","kind":"request"}]}])
    def reply(self,revision="a3"*20,sort_keys=True,**updates):
        # The wire frame is status byte + JSON, but the stable Worker validates
        # that byte and strips it before returning WIT guest call bytes.
        fields={"revision":revision,"staged":1,"unstaged":1,"untracked":1,"conflicted":0}
        fields.update(updates)
        return json.dumps(fields,separators=(",",":"),sort_keys=sort_keys).encode()
    def test_real_dynamic_revision_and_counts(self):
        for revision in ["a3"*20,"9b"*20,"f18b0922be4c8c5eee744e21305361047da154e3"]:
            for sort_keys in (True,False):
                with self.subTest(revision=revision,sort_keys=sort_keys):
                    native_wire=b"\0"+self.reply(revision,sort_keys)
                    self.assertEqual(native_wire[0],0)
                    result=self.execute(native_wire[1:])
                    self.assertEqual(result,{"schemaVersion":1,"revision":revision,"summary":"Synthetic checked status: staged=1 unstaged=1 untracked=1 conflicted=0"})
    def test_wrong_or_denied_status_traps(self):
        correct=self.reply()
        for payload in [self.reply(staged=0),self.reply(unstaged=11),self.reply(untracked=10),self.reply(conflicted=1),
                        b"\0"+correct,b"\1"+correct,b"{}",correct[:-1],correct[1:],correct+b"}",
                        self.reply(revision="a"*39),self.reply(revision="a"*41),self.reply(revision="G"*40),
                        correct.replace(b'"staged":1',b'"stagex":1'),correct.replace(b'"staged":1',b'"staged":0'),
                        correct.replace(b'"staged":1',b'"staged":1,"staged":1'),correct.replace(b'":',b'" :'),
                        correct.replace(b'"conflicted":0',b'"conflicted":"0"'),b" "*108]:
            with self.subTest(payload=payload):
                with self.assertRaisesRegex((wasmtime.Trap,wasmtime.WasmtimeError),"unreachable"):self.execute(payload)
if __name__=="__main__":unittest.main()
