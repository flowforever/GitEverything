#!/usr/bin/env python3
"""Fixed synthetic language-neutral Agent Harness Protocol v1 reference.

--fixture-jsonl keeps the original deterministic trace.
--fixture-stdio is a tiny interactive *fixture*, not a general agent, shell,
session log reader, or provider. The developer Host binds this exact file's
reviewed bytes read-only into a disposable Linux sandbox; no real command,
credential, repository path, or provider input is permitted.
"""
import hashlib
import json
import os
import re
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

MAX_LINE = 8192
STDIO_CAPABILITIES = ["startSession", "subscribeEvents", "editActivity", "usage", "sendMessage", "cancelRun"]

def require(ok):
    if not ok:
        raise ValueError("fixture-protocol-refused")

def emit(frame, stream=sys.stdout):
    stream.write(json.dumps(frame, separators=(",", ":"), ensure_ascii=False) + "\n")
    stream.flush()

def exact_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result and key not in ("__proto__", "constructor", "prototype"))
        result[key] = value
    return result

def read_request():
    raw = sys.stdin.buffer.readline(MAX_LINE + 1)
    require(0 < len(raw) <= MAX_LINE and raw.endswith(b"\n") and b"\r" not in raw)
    value = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=exact_object)
    require(type(value) is dict)
    return value

def exact_keys(value, names):
    require(type(value) is dict and set(value) == set(names))

def sandbox_proof():
    with open("/proc/self/status", encoding="utf-8") as status:
        rows = dict(line.split(":", 1) for line in status.read().splitlines() if ":" in line)
    with open("/proc/net/route", encoding="utf-8") as route:
        route_rows = [line for line in route.read().splitlines() if line.strip() and not line.startswith("Iface")]
    with open("/proc/net/dev", encoding="utf-8") as devices:
        names = [line.split(":", 1)[0].strip() for line in devices.read().splitlines() if ":" in line]
    with open("/proc/net/ipv6_route", encoding="utf-8") as route6:
        route6_rows = [line.split()[-1] for line in route6.read().splitlines() if line.strip()]
    # Do not export raw mountinfo (it may expose host runtime paths).
    # Validate readonly mount flags for the exact fixture source and fixed
    # interpreter/runtime paths observed inside the sandbox.
    with open("/proc/self/mountinfo", encoding="utf-8") as mounts:
        mount_flags = {parts[4]: parts[5].split(",") for parts in
                       (line.split() for line in mounts.read().splitlines()) if len(parts) > 5}
    runtime_mounts = [sys.executable, "/usr/lib/python%d.%d" % sys.version_info[:2],
                      "/lib/x86_64-linux-gnu", "/lib64"]
    proof = {
        "kind": "fixed-fixture-sandbox-proof",
        "fixtureReadOnly": "ro" in mount_flags.get("/fixture/reference.py", []),
        "runtimeReadOnly": all("ro" in mount_flags.get(name, []) for name in runtime_mounts),
        "netns": os.readlink("/proc/self/ns/net"),
        "pidns": os.readlink("/proc/self/ns/pid"),
        "mountns": os.readlink("/proc/self/ns/mnt"),
        "userns": os.readlink("/proc/self/ns/user"),
        "capabilities": {key: rows[key].strip() for key in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb")},
        "noNewPrivileges": rows["NoNewPrivs"].strip() == "1",
        "environmentKeys": sorted(os.environ),
        "rootEntries": sorted(os.listdir("/")),
        "cwd": os.getcwd(),
        "interfaces": sorted(names),
        "ipv4RouteCount": len(route_rows),
        "ipv6RouteInterfaces": sorted(set(route6_rows)),
    }
    require(proof["fixtureReadOnly"] and proof["runtimeReadOnly"])
    require(proof["noNewPrivileges"] and all(v == "0000000000000000" for v in proof["capabilities"].values()))
    require(proof["environmentKeys"] == ["HOME", "LANG", "PWD"] and os.environ["HOME"] == "/tmp")
    require(proof["cwd"] == "/fixture" and proof["rootEntries"] == ["dev","fixture","lib","lib64","proc","tmp","usr"])
    require(proof["interfaces"] == ["lo"] and proof["ipv4RouteCount"] == 0 and all(i == "lo" for i in route6_rows))
    emit(proof, sys.stderr)

def interactive(fault=False):
    # No input is accepted before sandbox proof; no raw stderr or provider text.
    sandbox_proof()
    connect = read_request()
    exact_keys(connect, ["type","protocolVersion","transportId","scope","profile","sessionId","runId"])
    require(connect["type"] == "connect" and connect["protocolVersion"] == 1)
    profile = connect["profile"]
    require(profile in ("A","B"))
    scope = connect["scope"]
    exact_keys(scope, SCOPE)
    require(scope["adapterId"] == "fixture.python"
            and scope["accountId"] == "fixture-account-" + profile
            and scope["repoId"] == "fixture-repo-" + profile
            and scope["worktreeId"] == "fixture-tree-" + profile)
    require(re.fullmatch(r"connection-[a-f0-9]{32}", scope["connectionId"]) is not None)
    nonce = scope["connectionId"].removeprefix("connection-")
    require(scope["generation"] == "generation-" + nonce
            and connect["transportId"] == "transport-" + nonce
            and connect["sessionId"] == "fixture-session-" + profile
            and connect["runId"] == "fixture-run-" + nonce)
    ref = {**scope, "sessionId": connect["sessionId"]}
    run_id = connect["runId"]
    base = {**ref, "runId": run_id}
    seq = 0
    def observe(kind, payload):
        nonlocal seq
        seq += 1
        emit({"type":"event", **base, "eventId":"event-" + nonce + "-" + str(seq),
              "seq":seq, "observedAt":"2026-01-01T00:00:0%d.000Z" % seq,
              "kind":kind,"payload":payload})
    def receipt(operation, request_id, state):
        emit({"type":"receipt", **base, "requestId":request_id, "operation":operation,"state":state})
    def verify(request, kind, extra):
        exact_keys(request, ["type", *base, *extra])
        require(request["type"] == kind and all(request[key] == value for key,value in base.items()))
    emit({"type":"hello","protocolVersion":1,"transportId":connect["transportId"],"scope":scope,"capabilities":STDIO_CAPABILITIES})
    observe("run.started", {})
    if fault:
        # Explicit test-only unexpected process exit after a real start.
        return 42
    observe("edit.intent", {"paths":["src/fixture.ts"]})
    observe("usage.updated", {"requestId":"usage-" + nonce,"attempt":1,"source":"reported","input":12,
                              "output":None,"cache":None,"reasoning":None,"costUsd":None,"agent":"unknown","agentSessionId":None})
    sent = False
    cancel_id = None
    ended = False
    while True:
        request = read_request()
        if request.get("type") == "request":
            verify(request,"request",["operation","requestId","draftSha256"])
            require(not ended)
            operation, request_id = request["operation"], request["requestId"]
            if operation == "sendMessage":
                require(not sent and cancel_id is None and request_id == "send-" + nonce)
                expected = hashlib.sha256(("FIXTURE_MESSAGE_" + profile).encode()).hexdigest()
                require(request["draftSha256"] == expected)
                sent = True
                receipt(operation,request_id,"received")
                observe("message.delta",{"text":"Synthetic fixture reply " + profile})
                receipt(operation,request_id,"handled")
            elif operation == "cancelRun":
                require(cancel_id is None and request_id == "cancel-" + nonce and request["draftSha256"] is None)
                cancel_id = request_id
                receipt(operation,request_id,"received")
                # Deliberate test-only latch: receipt is not terminal.
            else:
                require(False)
        elif request.get("type") == "fixture-release-cancel":
            verify(request,"fixture-release-cancel",["requestId"])
            require(cancel_id is not None and request["requestId"] == cancel_id and not ended)
            receipt("cancelRun",cancel_id,"handled")
            observe("run.ended",{"state":"cancelled"})
            ended = True
        elif request.get("type") == "fixture-exit":
            verify(request,"fixture-exit",[])
            require(ended)
            return 0
        else:
            require(False)

if __name__ == "__main__":
    if sys.argv[1:] == ["--fixture-jsonl"]:
        for frame in fixture_frames():
            emit(frame)
    elif sys.argv[1:] in (["--fixture-stdio"], ["--fixture-stdio-fault-exit"]):
        try:
            sys.exit(interactive(sys.argv[1] == "--fixture-stdio-fault-exit"))
        except (ValueError, TypeError, KeyError, OSError, UnicodeError):
            # Fixed error code: no arbitrary inputs or stack traces sent.
            sys.exit(43)
    else:
        sys.exit("Synthetic fixture only; use --fixture-jsonl or --fixture-stdio")
