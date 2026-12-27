#!/usr/bin/env python3
"""Synthetic language-neutral Agent Harness Protocol v1 reference fixture.
Never opens a real session or provider; emits deterministic JSONL trace only.
No application execution path invokes this fixture.
"""
import json
import sys

SCOPE = {
    "adapterId": "fixture.python",
    "connectionId": "connection-A",
    "accountId": "account-A",
    "repoId": "repo-A",
    "worktreeId": "tree-A",
    "generation": "gen-A",
}
CAPABILITIES = [
    "discoverExternalSessions", "subscribeEvents", "reconnectSession",
    "editActivity", "usage", "sendMessage", "cancelRun",
]
BASE = {**SCOPE, "sessionId": "session-A", "runId": "run-A"}

def event(seq, kind, payload):
    return {"type": "event", **BASE, "eventId": "event-" + str(seq),
            "seq": seq, "observedAt": "2026-01-01T00:00:0%d.000Z" % seq,
            "kind": kind, "payload": payload}

def fixture_frames():
    yield {"type": "hello", "protocolVersion": 1, "transportId": "fixture-transport",
           "scope": SCOPE, "capabilities": CAPABILITIES}
    yield event(1, "run.started", {})
    yield event(2, "edit.intent", {"paths": ["src/fixture.ts"]})
    yield event(3, "usage.updated", {"requestId": "request-A", "attempt": 1,
        "source": "reported", "input": 12, "output": None, "cache": None,
        "reasoning": None, "costUsd": None, "agent": "unknown", "agentSessionId": None})
    yield event(4, "message.delta", {"text": "Synthetic test message."})
    yield {"type": "receipt", **BASE, "requestId": "cancel-A", "operation": "cancelRun", "state": "received"}
    yield event(5, "run.ended", {"state": "cancelled"})

if __name__ == "__main__":
    if sys.argv[1:] != ["--fixture-jsonl"]:
        sys.exit("Synthetic fixture only; use --fixture-jsonl")
    for frame in fixture_frames():
        sys.stdout.write(json.dumps(frame, separators=(",", ":"), ensure_ascii=False) + "\n")
