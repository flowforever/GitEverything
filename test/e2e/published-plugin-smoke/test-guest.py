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
        self.assertEqual(hashlib.sha256(binary).hexdigest(),"33fbbce1b342c007f7d618b9807375257eab3e5fdd2e2a6184ca56261142c2eb")
        m=json.loads((root/"fixtures/status-consumer/manifest.json").read_text())
        self.assertEqual(m["runtime"]["componentBytes"],len(binary)); self.assertEqual(m["runtime"]["componentSha256"],hashlib.sha256(binary).hexdigest())
        self.assertEqual(m["permissions"],[{"capability":"platform.capability","scope":"approved-platform-contracts"}])
        self.assertEqual(m["consumes"],[{"capabilityId":"giteverything.worktree-status","versionRange":"^1.0.0","optional":False,"operations":[{"name":"read-status","kind":"request"}]}])
    def reply(self,revision="a3"*20,**updates):
        fields={"revision":revision,"staged":1,"unstaged":1,"untracked":1,"conflicted":0}
        fields.update(updates)
        return b"\0"+json.dumps(fields,separators=(",",":"),sort_keys=True).encode()
    def test_real_dynamic_revision_and_counts(self):
        for revision in ["a3"*20,"9b"*20]:
            result=self.execute(self.reply(revision))
            self.assertEqual(result,{"schemaVersion":1,"revision":revision,"summary":"Synthetic checked status: staged=1 unstaged=1 untracked=1 conflicted=0"})
    def test_wrong_or_denied_status_traps(self):
        for payload in [self.reply(staged=0),self.reply(unstaged=11),self.reply(untracked=10),self.reply(conflicted=1),
                        b"\1"+self.reply()[1:],b"\0{}",self.reply(revision="a"*39),self.reply(revision="a"*41)]:
            with self.subTest(payload=payload):
                with self.assertRaisesRegex((wasmtime.Trap,wasmtime.WasmtimeError),"unreachable"):self.execute(payload)
if __name__=="__main__":unittest.main()
