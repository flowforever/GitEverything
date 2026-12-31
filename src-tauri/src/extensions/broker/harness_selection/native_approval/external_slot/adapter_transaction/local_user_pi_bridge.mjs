// Fixed bundled Pi 1.12.0 local-user bridge. Loaded only by the native
// explicit opt-in launch. Never discovered as a project extension.
import { createHmac, randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  unlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";

const PROTOCOL = "ge-local-pi-capability/1";
const TOOL = "giteverything_read_repo_context";
const CAP = Object.freeze({
  capabilityId: "giteverything.repo-context",
  version: "1.0.0",
  operation: "read-context",
  schemaDigest:
    "fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6",
});
const MAX_LINE = 8192,
  MAX_CALLS = 32,
  TTL = 5000;
const deny = () => new Error("GitEverything repository context unavailable");
const exact = (x, keys) =>
  x !== null &&
  typeof x === "object" &&
  (Object.getPrototypeOf(x) === Object.prototype ||
    Object.getPrototypeOf(x) === null) &&
  Reflect.ownKeys(x).length === keys.length &&
  keys.every((k) => {
    const d = Object.getOwnPropertyDescriptor(x, k);
    return d?.enumerable && Object.hasOwn(d, "value");
  });
const id = (x) => typeof x === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const token = (x) =>
  typeof x === "string" && /^[a-f0-9]{64}$/.test(x) && x !== "0".repeat(64);
const nonce = () => {
  const n = randomBytes(32).toString("hex");
  if (!token(n)) throw deny();
  return n;
};
const same = (x, y) => Object.entries(y).every(([k, v]) => x[k] === v);
function valueText(x) {
  if (
    !exact(x, ["repository", "worktree", "base", "head", "generation"]) ||
    !id(x.repository) ||
    !id(x.worktree) ||
    ![x.base, x.head].every(
      (v) => typeof v === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v),
    ) ||
    typeof x.generation !== "string" ||
    !/^(?:0|[1-9][0-9]{0,19})$/.test(x.generation) ||
    BigInt(x.generation) > 18446744073709551615n
  )
    throw deny();
  return JSON.stringify(x);
}
function readBootstrap(path) {
  const old = lstatSync(path);
  if (
    !old.isFile() ||
    old.isSymbolicLink() ||
    old.nlink !== 1 ||
    old.size < 1 ||
    old.size > 4096 ||
    (process.platform !== "win32" && (old.mode & 0o077) !== 0)
  )
    throw deny();
  const fd = openSync(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  let raw;
  try {
    const st = fstatSync(fd);
    if (
      !st.isFile() ||
      st.dev !== old.dev ||
      st.ino !== old.ino ||
      st.size !== old.size ||
      st.nlink !== 1
    )
      throw deny();
    raw = Buffer.alloc(old.size);
    let at = 0;
    while (at < raw.length) {
      const n = readSync(fd, raw, at, raw.length - at, null);
      if (n === 0) throw deny();
      at += n;
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, null) !== 0) throw deny();
    const end = fstatSync(fd),
      named = lstatSync(path);
    if (
      raw.length !== old.size ||
      end.dev !== old.dev ||
      end.ino !== old.ino ||
      end.size !== old.size ||
      named.dev !== old.dev ||
      named.ino !== old.ino ||
      named.nlink !== 1
    )
      throw deny();
    unlinkSync(path);
  } finally {
    closeSync(fd);
  }
  const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  if (
    !exact(v, ["protocol", "port", "secret", "entrypoint"]) ||
    v.protocol !== PROTOCOL ||
    !Number.isInteger(v.port) ||
    v.port < 1 ||
    v.port > 65535 ||
    !token(v.secret) ||
    typeof v.entrypoint !== "string" ||
    !v.entrypoint ||
    v.entrypoint.includes("\0")
  )
    throw deny();
  return v;
}
// One exact private connection. No reconnect, URL, proxy, arbitrary host,
// tool-provided endpoint or secret; malformed/late/unsolicited line closes.
function socketChannel(boot) {
  const proof = createHmac("sha256", Buffer.from(boot.secret, "hex"))
    .update(PROTOCOL)
    .digest("hex");
  boot.secret = "";
  const sock = createConnection({ host: "127.0.0.1", port: boot.port });
  let waiting,
    buffer = Buffer.alloc(0),
    closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    const pending = waiting;
    waiting = undefined;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(deny());
    }
    sock.destroy();
  };
  sock.on("error", close);
  sock.on("end", close);
  sock.on("close", close);
  sock.on("data", (chunk) => {
    if (closed || !waiting || buffer.length + chunk.length > MAX_LINE) {
      close();
      return;
    }
    buffer = Buffer.concat([buffer, chunk]);
    const at = buffer.indexOf(10);
    if (at < 0) return;
    if (at !== buffer.length - 1 || at === 0) {
      close();
      return;
    }
    let value;
    try {
      value = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          buffer.subarray(0, at),
        ),
      );
    } catch {
      close();
      return;
    }
    buffer = Buffer.alloc(0);
    const p = waiting;
    waiting = undefined;
    clearTimeout(p.timer);
    p.resolve(value);
  });
  const exchange = (value, signal, remaining) =>
    new Promise((resolve, reject) => {
      if (
        closed ||
        waiting ||
        signal?.aborted ||
        !Number.isFinite(remaining) ||
        remaining <= 0
      ) {
        reject(deny());
        return;
      }
      const raw = Buffer.from(JSON.stringify(value) + "\n");
      if (raw.length > MAX_LINE) {
        reject(deny());
        return;
      }
      const cancel = () => close();
      const done = (fn) => (x) => {
        signal?.removeEventListener("abort", cancel);
        fn(x);
      };
      waiting = {
        resolve: done(resolve),
        reject: done(reject),
        timer: setTimeout(close, Math.min(TTL, remaining)),
      };
      signal?.addEventListener("abort", cancel, { once: true });
      sock.write(raw, (e) => {
        if (e) close();
      });
    });
  const ready = exchange(
    { protocol: PROTOCOL, kind: "hello", proof },
    undefined,
    TTL,
  )
    .then((v) => {
      if (
        !exact(v, ["protocol", "kind"]) ||
        v.protocol !== PROTOCOL ||
        v.kind !== "ready"
      )
        throw deny();
    })
    .catch((e) => {
      close();
      throw e;
    });
  // Handle an initialization failure even if Pi never invokes a tool.
  ready.catch(() => {});
  return {
    async exchange(value, signal, remaining) {
      const start = performance.now();
      await ready;
      return exchange(value, signal, remaining - (performance.now() - start));
    },
    close,
  };
}
// Testable tool factory; production uses only the exact local socket above.
export function registerLocalRepoContext(pi, Type, channel) {
  if (
    !pi ||
    typeof pi.registerTool !== "function" ||
    typeof pi.getAllTools !== "function" ||
    typeof pi.on !== "function" ||
    !Type ||
    typeof Type.Object !== "function" ||
    !channel ||
    typeof channel.exchange !== "function" ||
    typeof channel.close !== "function"
  )
    throw deny();
  const existing = pi.getAllTools();
  if (
    !Array.isArray(existing) ||
    existing.some((x) => !x || typeof x.name !== "string" || x.name === TOOL)
  )
    throw deny();
  const seen = new Set();
  let closed = false,
    active = false;
  const retire = () => {
    if (!closed) {
      closed = true;
      channel.close();
    }
  };
  pi.on("session_shutdown", retire);
  pi.registerTool({
    name: TOOL,
    label: "GitEverything repository context",
    description:
      "Read the explicitly approved immutable repository/worktree revision metadata (no file content or paths).",
    parameters: Type.Object({}, { additionalProperties: false }),
    async execute(toolCallId, params, signal, _onUpdate, ctx) {
      if (
        closed ||
        active ||
        signal?.aborted ||
        !id(toolCallId) ||
        !exact(params, []) ||
        seen.has(toolCallId) ||
        seen.size >= MAX_CALLS
      )
        throw deny();
      const session = ctx?.sessionManager?.getSessionId();
      if (!id(session)) throw deny();
      const n = nonce();
      seen.add(toolCallId);
      active = true;
      const remaining = () => TTL - (performance.now() - start);
      const start = performance.now();
      const base = {
        protocol: PROTOCOL,
        session,
        toolCallId,
        nonce: n,
        ...CAP,
      };
      try {
        const offered = await channel.exchange(
          { ...base, kind: "request", payload: null },
          signal,
          remaining(),
        );
        if (
          !exact(offered, [...Object.keys(base), "kind", "receipt"]) ||
          !same(offered, base) ||
          offered.kind !== "offered" ||
          !token(offered.receipt) ||
          closed ||
          signal?.aborted ||
          ctx.sessionManager.getSessionId() !== session ||
          remaining() <= 0
        )
          throw deny();
        const result = await channel.exchange(
          { ...base, kind: "accept", receipt: offered.receipt },
          signal,
          remaining(),
        );
        if (
          !exact(result, [...Object.keys(base), "kind", "receipt", "value"]) ||
          !same(result, base) ||
          result.kind !== "accepted" ||
          result.receipt !== offered.receipt ||
          closed ||
          signal?.aborted ||
          ctx.sessionManager.getSessionId() !== session ||
          remaining() <= 0
        )
          throw deny();
        return {
          content: [{ type: "text", text: valueText(result.value) }],
          details: {},
        };
      } catch {
        retire();
        throw deny();
      } finally {
        active = false;
      }
    },
  });
}
export default function (pi) {
  const boot = readBootstrap(
    fileURLToPath(new URL("./ge-local-pi-bridge.json", import.meta.url)),
  );
  const { Type } = createRequire(boot.entrypoint)("@sinclair/typebox");
  const channel = socketChannel(boot);
  try {
    registerLocalRepoContext(pi, Type, channel);
  } catch {
    channel.close();
    throw deny();
  }
}
