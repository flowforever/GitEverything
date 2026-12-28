"""Closed synthetic Python entry point for the native Harness v1 inner wire.

No provider, credentials, shell, command/path argument, network, tool calls,
filesystem access to a checkout, or production activation. This is not an OS
sandbox or authenticated transport. Only the fixed offline fixture is supported.
"""
import json
import re
import struct
import sys
import time

MAX_FRAME = 8192
MAX_REQUESTS = 64
MAX_RUNS = 8
BINDING_KEYS = ("provider", "adapterId", "connectionId", "accountId",
                "repoId", "worktreeId", "generation", "sessionId")
CAPABILITIES = ["subscribe_events", "send_message", "cancel_run"]
UNSUPPORTED = {
    "discover_external_sessions", "open_original_session", "reconnect_transport",
    "steer_active_run", "queue_follow_up", "review", "skills", "edit_activity",
    "usage", "sub_agent_usage", "host_command",
}
FIELDS = {
    "attach": ("version", "binding"),
    "begin": ("binding", "run_id", "message"),
    "cancel": ("binding", "run_id", "request_id"),
    "probe_unsupported": ("binding", "capability", "request_id"),
    "complete_fixture": ("binding", "run_id"),
    "stall_fixture": ("binding",),
    "shutdown": ("binding",),
}


def require(condition):
    if not condition:
        raise ValueError("invalid fixture frame")


def label(value):
    return type(value) is str and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) is not None


def pairs(items):
    result = {}
    for key, value in items:
        require(key not in result and key not in ("__proto__", "constructor", "prototype"))
        result[key] = value
    return result


def read_exact(stream, size):
    result = bytearray()
    while len(result) < size:
        chunk = stream.read(size - len(result))
        require(bool(chunk))
        result.extend(chunk)
    return bytes(result)


def read_frame(stream):
    prefix = stream.read(1)
    require(bool(prefix))
    length = struct.unpack(">I", prefix + read_exact(stream, 3))[0]
    require(0 < length <= MAX_FRAME)
    def reject_constant(_):
        raise ValueError("invalid constant")
    value = json.loads(read_exact(stream, length).decode("utf-8", errors="strict"),
                       object_pairs_hook=pairs, parse_constant=reject_constant)
    require(type(value) is dict and type(value.get("type")) is str)
    kind = value["type"]
    require(kind in FIELDS and set(value) == {"type", *FIELDS[kind]})
    binding = value["binding"]
    require(type(binding) is dict and set(binding) == set(BINDING_KEYS)
            and binding["provider"] == "python"
            and all(label(binding[key]) for key in BINDING_KEYS[1:]))
    for field in ("run_id", "request_id"):
        if field in value:
            require(label(value[field]))
    if kind == "attach":
        require(type(value["version"]) is int and value["version"] == 1)
    if kind == "begin":
        message = value["message"]
        require(type(message) is str and "\0" not in message and
                0 < len(message.encode("utf-8", errors="strict")) <= 4096)
    if kind == "probe_unsupported":
        require(type(value["capability"]) is str and value["capability"] in UNSUPPORTED)
    return value


def write_frame(stream, value):
    body = json.dumps(value, ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).encode("utf-8", errors="strict")
    require(0 < len(body) <= MAX_FRAME)
    stream.write(struct.pack(">I", len(body)))
    stream.write(body)
    stream.flush()


def run(source, sink):
    attach = read_frame(source)
    require(attach["type"] == "attach")
    binding = attach["binding"]
    def send(kind, **data):
        write_frame(sink, {"type": kind, "binding": binding, **data})
    send("hello", version=1, capabilities=CAPABILITIES)
    active = None
    seen = set()
    for _ in range(MAX_REQUESTS):
        request = read_frame(source)
        kind, target = request["type"], request.get("run_id")
        if request["binding"] != binding:
            send("rejected")
        elif kind == "begin" and active is None and target not in seen and len(seen) < MAX_RUNS:
            seen.add(target)
            active = target
            send("started", run_id=target, sequence=1)
            send("delta", run_id=target, sequence=2, text="synthetic fixture response")
        elif kind == "cancel" and active is not None and target == active:
            send("cancel_received", run_id=target, request_id=request["request_id"])
            send("terminal", run_id=target, sequence=3, outcome="cancelled")
            active = None
        elif kind == "complete_fixture" and active is not None and target == active:
            send("terminal", run_id=target, sequence=3, outcome="completed")
            active = None
        elif kind == "probe_unsupported":
            send("unsupported", capability=request["capability"], request_id=request["request_id"])
        elif kind == "stall_fixture":
            # A bounded, deliberate stall for the parent's real deadline test.
            time.sleep(60)
            raise ValueError("fixture stalled")
        elif kind == "shutdown" and active is None:
            send("closed")
            return
        else:
            send("rejected")
    raise ValueError("fixture request limit")


if __name__ == "__main__":
    try:
        require(sys.argv[1:] == ["--synthetic-native-fixture"])
        run(sys.stdin.buffer, sys.stdout.buffer)
    except (ValueError, TypeError, KeyError, UnicodeError, OSError, RecursionError):
        sys.exit("synthetic-native-fixture-rejected")
