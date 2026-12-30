// Offline local curated lifecycle fixture. Not exported by production SDK,
// no provider process, socket, credentials, user trust or native authority.
// It exercises the same scoped request/projection/backpressure shape as
// the private Rust native actor; actual launch/attach remains native-only.

import {
  createOpenCodeV2Reference,
  OPENCODE_REFERENCE_COMMIT,
  OPENCODE_REFERENCE_SCOPE,
  OPENCODE_REFERENCE_VERSION,
} from "./opencode-v2-reference.mjs";
import {
  createPiRpcReference,
  PI_RPC_REFERENCE_COMMIT,
  PI_RPC_REFERENCE_SCOPE,
  PI_RPC_REFERENCE_VERSION,
} from "./pi-rpc-reference.mjs";

const CAPS = ["startSession", "subscribeEvents", "sendMessage", "cancelRun"];
const assert = (ok, reason) => {
  if (!ok) throw Error(reason);
};
export function createCuratedLocalFixtureActor(provider, binding, location) {
  const owner = Object.freeze({ ...binding.ref });
  const keys = [
    "adapterId",
    "connectionId",
    "accountId",
    "repoId",
    "worktreeId",
    "generation",
    "sessionId",
  ];
  assert(provider === "pi" || provider === "opencode", "unsupported-provider");
  assert(
    Object.keys(owner).length === keys.length &&
      keys.every((k) => typeof owner[k] === "string" && owner[k]),
    "exact-fixture-owner",
  );
  const adapter =
    provider === "pi"
      ? createPiRpcReference({
          scope: PI_RPC_REFERENCE_SCOPE,
          version: PI_RPC_REFERENCE_VERSION,
          sourceCommit: PI_RPC_REFERENCE_COMMIT,
          binding,
          requestedCapabilities: CAPS,
        })
      : createOpenCodeV2Reference({
          scope: OPENCODE_REFERENCE_SCOPE,
          version: OPENCODE_REFERENCE_VERSION,
          sourceCommit: OPENCODE_REFERENCE_COMMIT,
          binding,
          location,
          projectId: "fixture_project",
          requestedCapabilities: CAPS,
        });
  let closed = false,
    started = false,
    mailbox = null;
  const same = (other) =>
    other &&
    Object.keys(other).length === keys.length &&
    keys.every((k) => other[k] === owner[k]);
  const check = (other) =>
    assert(!closed && same(other), "foreign-retired-owner");
  const empty = () => assert(mailbox === null, "projection-backpressure");
  const publish = () => {
    const frames = adapter.takeFrames();
    if (frames.length)
      mailbox = frames.map((f) => ({
        type: f.type,
        kind: f.kind ?? null,
        payload: f.payload ?? null,
        state: f.state ?? null,
      }));
  };
  const revoke = () => {
    if (!closed) {
      closed = true;
      mailbox = null;
      adapter.disconnect();
    }
  };
  const action = (other, fn) => {
    check(other);
    empty();
    try {
      fn();
      publish();
    } catch (e) {
      revoke();
      throw e;
    }
  };
  return Object.freeze({
    productionAuthority: false,
    releaseEligible: false,
    start(other) {
      action(other, () => {
        assert(!started, "already-started");
        started = true;
        adapter.start();
      });
    },
    send(other, message, id) {
      action(other, () =>
        provider === "pi"
          ? adapter.prompt(message)
          : adapter.prompt(id, message),
      );
    },
    cancel(other, id) {
      action(other, () =>
        provider === "pi" ? adapter.cancel() : adapter.cancel(id),
      );
    },
    accept(other, kind, record) {
      action(other, () => {
        if (provider === "pi") {
          assert(kind === "rpc", "foreign-transport");
          adapter.accept(record);
        } else if (kind === "reply") {
          adapter.acceptReply(record);
        } else {
          assert(kind === "event", "foreign-transport");
          adapter.acceptEvent(record);
        }
      });
    },
    // Only synthetic fixture transports drain requests. No process/network
    // transport or arbitrary command invocation is exposed.
    drainFixtureRequests(other) {
      check(other);
      return provider === "pi"
        ? adapter.takeCommands().map((b) => JSON.parse(b.toString()))
        : adapter.takeRequests();
    },
    pull(other) {
      check(other);
      const value = mailbox;
      mailbox = null;
      return value ? structuredClone(value) : null;
    },
    state(other) {
      check(other);
      return adapter.state();
    },
    retire(other) {
      check(other);
      revoke();
    },
  });
}
