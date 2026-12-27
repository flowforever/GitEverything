"""Dependency-free offline Harness v1 reference, not a live provider/transport.

The CLI reads only the adjacent fixed synthetic fixture, and --verify-fixture
only accepts its exact emitted transcript on stdin. There is no execution of
commands, live provider, credentials, filesystem writes or plugin activation.
"""
from datetime import datetime
from pathlib import Path
import json
import re
import sys

CAPABILITIES = (
    "discoverExternalSessions", "startSession", "openExistingSession",
    "readExistingSession", "reconnectSession", "subscribeEvents", "editActivity",
    "sendMessage", "steerActiveRun", "queueFollowUp", "cancelRun", "review",
    "skills", "usage", "subAgentUsage",
)
OPERATIONS = ("sendMessage", "steerActiveRun", "queueFollowUp", "cancelRun")
REFERENCE_CAPABILITIES = (
    "discoverExternalSessions", "startSession", "readExistingSession",
    "subscribeEvents", *OPERATIONS,
)
SCOPE_FIELDS = ("adapterId", "connectionId", "accountId", "repoId", "worktreeId", "generation")
REF_FIELDS = (*SCOPE_FIELDS, "sessionId")
RANK = {"received": 1, "queued": 2, "started": 3, "handled": 4, "rejected": 4, "unsupported": 4}
MAX_FRAME = 65536
MAX_TRANSCRIPT = 4 * 1024 * 1024


def require(ok, code):
    if not ok:
        raise ValueError(code)


def exact(value, fields):
    require(type(value) is dict and set(value) == set(fields), "unknown-or-missing-field")


def identity(value):
    require(type(value) is str and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}", value),
            "invalid-identity")
    return value


def canonical_binding(value):
    exact(value, ("ref", "transportId", "runId"))
    exact(value["ref"], REF_FIELDS)
    return {"ref": {key: identity(value["ref"][key]) for key in REF_FIELDS},
            "transportId": identity(value["transportId"]), "runId": identity(value["runId"])}


def iso_time(value):
    require(type(value) is str and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", value),
            "invalid-observed-time")
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ")
    except ValueError as exc:
        raise ValueError("invalid-observed-time") from exc
    return value


def text(value, limit):
    require(type(value) is str and "\0" not in value, "invalid-text")
    # Core JS limits strings by UTF-16 code unit count, not Python code points.
    try:
        valid = len(value.encode("utf-16-le", errors="strict")) // 2 <= limit
    except UnicodeError as exc:
        raise ValueError("invalid-text") from exc
    require(valid, "invalid-text")
    return value


def encode(frame):
    raw = json.dumps(frame, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8", errors="strict")
    require(len(raw) <= MAX_FRAME and b"\r" not in raw and b"\n" not in raw, "frame-limit")
    return raw + b"\n"


def pairs(items):
    result = {}
    for key, value in items:
        require(key not in result and key not in ("__proto__", "constructor", "prototype"), "duplicate-or-reserved-key")
        result[key] = value
    return result


def decode_line(raw):
    require(1 < len(raw) <= MAX_FRAME + 1 and raw.endswith(b"\n") and b"\r" not in raw
            and raw.count(b"\n") == 1, "invalid-jsonl")
    def reject_constant(_):
        raise ValueError("invalid-jsonl-constant")
    frame = json.loads(raw[:-1].decode("utf-8", errors="strict"),
                       object_pairs_hook=pairs, parse_constant=reject_constant)
    require(type(frame) is dict, "object-required")
    # Re-encode to enforce scalar Unicode and nonfinite numbers in addition to UTF-8.
    encode(frame)
    return frame


def declare_capabilities(available):
    require(type(available) is list and all(c in REFERENCE_CAPABILITIES for c in available)
            and len(set(available)) == len(available), "unsupported-or-duplicate-capability")
    require(not available or "subscribeEvents" in available, "events-required")
    return {cap: ({"status": "declared"} if cap in available else
                  {"status": "unsupported", "reason": "not-declared-by-adapter"
                   if cap in REFERENCE_CAPABILITIES else "not-implemented-by-v1-reference"})
            for cap in CAPABILITIES}


class Reference:
    """One independently host-bound run, correlations only (not authority)."""

    def __init__(self, binding, available):
        self._binding = canonical_binding(binding)
        self._support = declare_capabilities(available)
        self._caps = [cap for cap in CAPABILITIES if self._support[cap]["status"] == "declared"]
        self._phase = "idle"
        self._announced = False
        self._revoked = False
        self._seq = 0
        self._event_bytes = 0
        self._last_time = ""
        self._requests = {}

    def support(self):
        return {cap: status.copy() for cap, status in self._support.items()}

    def state(self):
        return "disconnected" if self._revoked else self._phase

    def revoke(self):
        self._revoked = True
        self._requests.clear()

    def _check(self, target):
        require(not self._revoked and self._announced and canonical_binding(target) == self._binding,
                "stale-or-foreign-binding")

    def _active(self):
        require(self._phase == "working", "run-not-active")

    def hello(self):
        require(not self._revoked and not self._announced, "handshake-not-available")
        frame = {"type": "hello", "protocolVersion": 1, "transportId": self._binding["transportId"],
                 "scope": {key: self._binding["ref"][key] for key in SCOPE_FIELDS},
                 "capabilities": self._caps.copy()}
        encode(frame)
        self._announced = True
        return frame

    def event(self, target, observation):
        self._check(target)
        require("subscribeEvents" in self._caps, "events-unsupported")
        exact(observation, ("kind", "payload", "observedAt"))
        observed_at = iso_time(observation["observedAt"])
        require(observed_at >= self._last_time, "stale-observation")
        kind, payload = observation["kind"], observation["payload"]
        phase = self._phase
        if kind == "run.started":
            exact(payload, ())
            require(phase == "idle", "run-already-started")
            normalized, phase = {}, "working"
        else:
            self._active()
            if kind == "heartbeat":
                exact(payload, ())
                normalized = {}
            elif kind == "message.delta":
                exact(payload, ("text",))
                normalized = {"text": text(payload["text"], 32768)}
            elif kind == "error":
                exact(payload, ("code",))
                normalized = {"code": identity(payload["code"])}
            elif kind == "run.ended":
                exact(payload, ("state",))
                require(payload["state"] in ("completed", "cancelled", "failed"), "invalid-terminal-state")
                phase = payload["state"]
                normalized = {"state": phase}
            else:
                raise ValueError("unsupported-event")
        require(self._seq < 4096, "event-limit")
        frame = {"type": "event", **self._binding["ref"], "eventId": "reference-" + str(self._seq + 1),
                 "runId": self._binding["runId"], "seq": self._seq + 1,
                 "observedAt": observed_at, "kind": kind, "payload": normalized}
        raw = encode(frame)
        frame_cost = len(raw[:-1].decode("utf-8").encode("utf-16-le"))
        require(self._event_bytes + frame_cost <= MAX_TRANSCRIPT, "event-byte-limit")
        self._seq += 1
        self._event_bytes += frame_cost
        self._last_time, self._phase = observed_at, phase
        return frame

    def register_request(self, target, request):
        self._check(target)
        self._active()
        exact(request, ("operation", "requestId", "draftSha256"))
        request_id, operation = identity(request["requestId"]), request["operation"]
        digest = request["draftSha256"]
        require(operation in OPERATIONS and operation in self._caps, "operation-unsupported")
        require(digest is None if operation == "cancelRun" else
                type(digest) is str and re.fullmatch(r"[a-f0-9]{64}", digest), "exact-draft-required")
        require(request_id not in self._requests and len(self._requests) < 256, "duplicate-request-or-limit")
        self._requests[request_id] = {"operation": operation, "state": None}

    def receipt(self, target, report):
        self._check(target)
        exact(report, ("requestId", "operation", "state"))
        request_id = identity(report["requestId"])
        request, state = self._requests.get(request_id), report["state"]
        require(request is not None and request["operation"] == report["operation"] and
                type(state) is str and state in RANK, "unknown-request-or-state")
        old = request["state"]
        require(old is None or (RANK[old] < 4 and RANK[state] > RANK[old]), "nonmonotonic-receipt")
        frame = {"type": "receipt", **self._binding["ref"], "requestId": request_id,
                 "runId": self._binding["runId"], "operation": request["operation"], "state": state}
        encode(frame)
        request["state"] = state
        # A receipt never modifies run state, even cancel handled.
        return frame


def reference_review_context(binding, comparison):
    normalized = canonical_binding(binding)
    exact(comparison, ("baseOid", "headOid"))
    base, head = comparison["baseOid"], comparison["headOid"]
    def oid(value):
        return (type(value) is str and re.fullmatch(r"(?:[a-f0-9]{40}|[a-f0-9]{64})", value)
                and any(ch != "0" for ch in value))
    require(oid(base) and oid(head) and len(base) == len(head), "invalid-comparison-oid")
    return {**normalized, "comparison": {"baseOid": base, "headOid": head},
            "availability": "unsupported-by-v1-reference"}


def fixture_frames():
    fixture = json.loads(Path(__file__).with_name("harness-reference.fixture.json").read_text(encoding="utf-8"),
                         object_pairs_hook=pairs)
    binding = fixture["binding"]
    reference = Reference(binding, fixture["available"])
    require(reference.support()["review"]["status"] == "unsupported", "review-unsupported")
    require(reference_review_context(binding, fixture["comparison"])["availability"] ==
            "unsupported-by-v1-reference", "review-unsupported")
    yield reference.hello()
    for step in fixture["steps"]:
        kind = step["kind"]
        if kind == "event":
            yield reference.event(binding, step["observation"])
        elif kind == "request":
            reference.register_request(binding, step["request"])
        elif kind == "receipt":
            yield reference.receipt(binding, step["report"])
            require(reference.state() == "working", "receipt-is-not-terminal")
        else:
            raise ValueError("unknown-fixture-step")
    require(reference.state() == "cancelled", "missing-terminal-event")


def verify_fixture(stream):
    for expected in fixture_frames():
        actual = decode_line(stream.readline(MAX_FRAME + 2))
        # Strict scalars by type via canonical bytes; Python bool == 1 is unsafe.
        # Allow property order variations, but not differing scalar types or content.
        canonical = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"),
                                             sort_keys=True, allow_nan=False)
        require(canonical(actual) == canonical(expected), "fixture-frame-mismatch")
    require(not stream.read(1), "unexpected-extra-frame")


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--emit-fixture"]:
            for frame in fixture_frames():
                sys.stdout.buffer.write(encode(frame))
        elif sys.argv[1:] == ["--verify-fixture"]:
            verify_fixture(sys.stdin.buffer)
            print("synthetic-fixture-verified")
        else:
            raise ValueError("fixed-fixture-only")
    except (ValueError, TypeError, KeyError, UnicodeError, OSError, RecursionError):
        sys.exit("synthetic-fixture-rejected")
