import { createHash, randomBytes } from "node:crypto";

// Private launcher-injected adapter for Pi v1.12.0. Never auto-discovered.
// Native bootstrap must hold the exact process/module and authenticate the peer;
// these JS guards are correlation checks, NOT an OS identity or approval issuer.
const PIN = Object.freeze({
  capabilityId: "giteverything.repo-context",
  version: "1.0.0",
  operation: "read-context",
  schemaDigest: "fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6",
});
const TOOL = "giteverything_read_repo_context";
const PROTOCOL = "ge-pi-native-callback/1";
const ARG_SHA = createHash("sha256").update("null").digest("hex");
const MAX_CALLS = 256;
const MAX_ACTIVE = 8;
const MS = 5000;
const deny = () => new Error("Native repository context unavailable");
const exact = (value, keys) =>
  value !== null && typeof value === "object" &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
  Reflect.ownKeys(value).length === keys.length &&
  keys.every((key) => {
    const item = Object.getOwnPropertyDescriptor(value, key);
    return item !== undefined && Object.hasOwn(item, "value") && item.enumerable;
  });
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
const token = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value) && value !== "0".repeat(64);
const bindingFields = ["protocol", "peer", "connection", "run", "session", "lease", "catalogToken", ...Object.keys(PIN)];
function validateBinding(value) {
  if (!exact(value, bindingFields) || value.protocol !== PROTOCOL ||
    !["peer", "connection", "run", "session"].every((key) => id(value[key])) ||
    !token(value.lease) || !token(value.catalogToken) ||
    !Object.entries(PIN).every(([key, expected]) => value[key] === expected)) throw deny();
  return Object.freeze({ ...value });
}
function same(value, expected) {
  return exact(value, Object.keys(expected)) &&
    Object.entries(expected).every(([key, field]) => value[key] === field);
}
function valueText(value) {
  const keys = ["repository", "worktree", "base", "head", "generation"];
  if (!exact(value, keys)) throw deny();
  // Native identifiers only: no filesystem paths, content or optional fields.
  if (!id(value.repository) || !id(value.worktree) ||
    ![value.base, value.head].every((v) => typeof v === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v)) ||
    typeof value.generation !== "string" || !/^(?:0|[1-9][0-9]{0,19})$/.test(value.generation) ||
    BigInt(value.generation) > 18446744073709551615n) throw deny();
  return JSON.stringify(Object.fromEntries(keys.map((key) => [key, value[key]])));
}

// The trusted launcher injects both the expected immutable run binding and a
// private, authenticated native connection. No default transport or fallback.
// channel contract:
// current(binding) -> exact native current binding or undefined (sync).
// request(callback, { signal }) -> Promise<exact callback + opaque receipt>.
// accept(callback, receipt, { signal }) -> Promise<exact callback, receipt,
//   status:"ok", value> after one-use native owner/approval/provider recheck.
// cancel(callback): native cancellation; closeRun(binding): retire this run.
// Native request is a suspended tool callback, not a provider observed event;
// native independently derives its own deadline, uses V3 Prepare/Begin/Poll/
// AuthorizeCapabilityOutput and does not accept a JS approval or clock.
export function registerNativeRepoContext(pi, Type, channel, expectedBinding) {
  const binding = validateBinding(expectedBinding);
  if (!pi || typeof pi.registerTool !== "function" || typeof pi.getAllTools !== "function" ||
    typeof pi.on !== "function" || !Type || typeof Type.Object !== "function" ||
    !channel || !["current", "request", "accept", "cancel", "closeRun"].every((name) => typeof channel[name] === "function"))
    throw deny();
  const seen = new Set();
  const seenReceipts = new Set();
  const active = new Map();
  let closed = false;
  function retire() {
    if (closed) return;
    closed = true;
    for (const controller of active.values()) controller.abort();
    try { Promise.resolve(channel.closeRun(binding)).catch(() => {}); } catch { /* closed locally regardless */ }
  }
  function current(ctx) {
    try {
      if (!closed && same(channel.current(binding), binding) &&
        (!ctx || ctx.sessionManager.getSessionId() === binding.session)) return;
    } catch { /* unknown peer/session is closed */ }
    retire();
    throw deny();
  }
  function cancel(request) {
    try { Promise.resolve(channel.cancel(request)).catch(retire); } catch { retire(); }
  }
  try {
    current();
    const existing = pi.getAllTools();
    if (!Array.isArray(existing) || existing.some((entry) => !entry || typeof entry.name !== "string" || entry.name === TOOL))
      throw deny();
    // Pinned official API: Type.Object and execute(toolCallId, params,
    // signal, onUpdate, ctx). No extra args, provider ID, paths or commands.
    pi.on("session_shutdown", retire);
    pi.registerTool({
      name: TOOL,
      label: "Repository context",
      description: "Read the currently authorized repository and worktree identity.",
      parameters: Type.Object({}, { additionalProperties: false }),
      async execute(toolCallId, params, signal, _onUpdate, ctx) {
        let request;
        let controller;
        let timer;
        let abort;
        let completed = false;
        try {
          current(ctx);
          if (!ctx || !id(toolCallId) || !exact(params, []) || signal?.aborted ||
            seen.has(toolCallId) || seen.size >= MAX_CALLS || active.size >= MAX_ACTIVE) throw deny();
          // Reserve synchronously before any await; never recycle call IDs.
          seen.add(toolCallId);
          const nonce = randomBytes(32).toString("hex");
          if (!token(nonce)) throw deny();
          request = Object.freeze({ ...binding, toolCallId, nonce, payload: null, payloadSha256: ARG_SHA });
          controller = new AbortController();
          active.set(toolCallId, controller);
          abort = () => controller.abort();
          signal?.addEventListener("abort", abort, { once: true });
          if (signal?.aborted) abort();
          const deadline = performance.now() + MS;
          timer = setTimeout(abort, MS);
          const expired = () => controller.signal.aborted || performance.now() >= deadline;
          const stopped = new Promise((_, reject) => {
            if (controller.signal.aborted) reject(deny());
            else controller.signal.addEventListener("abort", () => reject(deny()), { once: true });
          });
          const race = (fn) => Promise.race([stopped, Promise.resolve().then(() => {
            if (expired()) throw deny();
            return fn();
          })]);
          const opts = Object.freeze({ signal: controller.signal });
          const offered = await race(() => channel.request(request, opts));
          current(ctx);
          if (!exact(offered, ["callback", "receipt"]) || !same(offered.callback, request) ||
            !token(offered.receipt) || expired() || seenReceipts.has(offered.receipt)) throw deny();
          // The offered receipt contains no result. Only the authenticated
          // native endpoint can consume it after its own fresh authorization.
          const receipt = offered.receipt;
          seenReceipts.add(receipt);
          const accepted = await race(() => channel.accept(request, receipt, opts));
          current(ctx);
          if (!exact(accepted, ["callback", "receipt", "status", "value"]) ||
            !same(accepted.callback, request) || accepted.receipt !== receipt ||
            accepted.status !== "ok" || expired()) throw deny();
          const text = valueText(accepted.value);
          completed = true;
          return { content: [{ type: "text", text }], details: undefined };
        } catch {
          throw deny(); // never propagate native diagnostics, paths or secrets
        } finally {
          if (timer !== undefined) clearTimeout(timer);
          if (abort) signal?.removeEventListener("abort", abort);
          if (controller) {
            if (!completed) {
              controller.abort();
              cancel(request);
            }
            active.delete(toolCallId);
          }
        }
      },
    });
  } catch {
    retire();
    throw deny();
  }
  return retire;
}
