"""Direct Python encoder negative tests; fixed fixture only."""
import copy
import importlib.util
from pathlib import Path
import unittest

MODULE_PATH = Path(__file__).with_name("harness-reference.py")
SPEC = importlib.util.spec_from_file_location("reference", MODULE_PATH)
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)
BINDING = {"ref": {key: key + "-A" for key in M.REF_FIELDS},
           "transportId": "transport-A", "runId": "run-A"}
CAPS = ["startSession", "subscribeEvents", "sendMessage", "cancelRun"]
TIME = "2026-01-01T00:00:00.000Z"
def observation(kind,payload=None):
    return {"kind":kind,"payload":{} if payload is None else payload,"observedAt":TIME}

class ReferenceTests(unittest.TestCase):
    def active(self):
        obj = M.Reference(BINDING, CAPS)
        obj.hello()
        obj.event(BINDING, observation("run.started"))
        return obj

    def test_capability_explicit_roster_and_unsupported(self):
        cap = M.declare_capabilities(CAPS)
        self.assertEqual(list(cap), list(M.CAPABILITIES))
        self.assertEqual(cap["review"]["status"], "unsupported")
        for invalid in (["review"], ["subscribeEvents"]*2, ["cancelRun"]):
            with self.assertRaises(ValueError):
                M.declare_capabilities(invalid)

    def test_foreign_every_binding_dimension_and_revoked(self):
        obj = self.active()
        for field in M.REF_FIELDS:
            bad = copy.deepcopy(BINDING)
            bad["ref"][field] = "foreign"
            with self.assertRaisesRegex(ValueError, "stale-or-foreign"):
                obj.event(bad, observation("message.delta", {"text":"x"}))
        for field in ("runId","transportId"):
            bad = copy.deepcopy(BINDING)
            bad[field] = "foreign"
            with self.assertRaisesRegex(ValueError, "stale-or-foreign"):
                obj.event(bad, observation("heartbeat"))
        obj.revoke()
        self.assertEqual(obj.state(),"disconnected")
        with self.assertRaises(ValueError):
            obj.event(BINDING, observation("run.ended", {"state":"completed"}))

    def test_invalid_observation_does_not_consume_sequence(self):
        obj = self.active()
        for bad in (
            observation("message.delta", {"text":"🧪"*16385}),
            observation("message.delta", {"text":"\ud800"}),
            observation("message.delta", {"text":"ok","extra":"x"}),
            observation("run.ended", {"state":"handled"}),
            observation("review.finding", {"text":"x"}),
            {**observation("heartbeat"),"observedAt":"2025-01-01T00:00:00.000Z"},
        ):
            with self.assertRaises(ValueError):
                obj.event(BINDING,bad)
        self.assertEqual(obj.event(BINDING,observation("heartbeat"))["seq"],2)

    def test_cancel_receipt_not_terminal_and_late_event_rejected(self):
        obj = self.active()
        cancel = {"operation":"cancelRun","requestId":"cancel-A","draftSha256":None}
        with self.assertRaises(ValueError):
            obj.register_request(BINDING,{**cancel,"draftSha256":"a"*64})
        obj.register_request(BINDING,cancel)
        with self.assertRaises(ValueError):
            obj.register_request(BINDING,cancel)
        report = {"operation":"cancelRun","requestId":"cancel-A","state":"received"}
        with self.assertRaises(ValueError):
            obj.receipt(BINDING,{**report,"requestId":"foreign"})
        obj.receipt(BINDING,report)
        obj.receipt(BINDING,{**report,"state":"handled"})
        self.assertEqual(obj.state(),"working")
        with self.assertRaises(ValueError):
            obj.receipt(BINDING,{**report,"state":"started"})
        obj.event(BINDING,observation("run.ended",{"state":"cancelled"}))
        self.assertEqual(obj.state(),"cancelled")
        with self.assertRaises(ValueError):
            obj.event(BINDING,observation("message.delta",{"text":"late"}))

    def test_review_context_only_explicitly_unsupported(self):
        compare={"baseOid":"a"*40,"headOid":"b"*40}
        result=M.reference_review_context(BINDING,compare)
        self.assertEqual(result["availability"],"unsupported-by-v1-reference")
        compare["baseOid"]="main"
        self.assertEqual(result["comparison"]["baseOid"],"a"*40)
        with self.assertRaises(ValueError):
            M.reference_review_context(BINDING,compare)

if __name__=="__main__":
    unittest.main()
