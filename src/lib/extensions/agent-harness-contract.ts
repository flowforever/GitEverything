/** Preview Agent Harness Protocol v1. This is a data boundary, not an OS sandbox.
 * Host authority supplies the exact registered identity; adapters cannot grant it. */
export const HARNESS_PROTOCOL_VERSION = 1;
export const HARNESS_CAPABILITIES = [
  "discoverExternalSessions",
  "startSession",
  "openExistingSession",
  "readExistingSession",
  "reconnectSession",
  "subscribeEvents",
  "editActivity",
  "sendMessage",
  "steerActiveRun",
  "queueFollowUp",
  "cancelRun",
  "review",
  "skills",
  "usage",
  "subAgentUsage",
] as const;
export type HarnessCapability = (typeof HARNESS_CAPABILITIES)[number];
export type HarnessState =
  | "unknown"
  | "idle"
  | "working"
  | "waitingInput"
  | "completed"
  | "cancelled"
  | "failed"
  | "disconnected";
export interface HarnessScope {
  adapterId: string;
  connectionId: string;
  accountId: string;
  repoId: string;
  worktreeId: string;
  generation: string;
}
export interface HarnessSessionRef extends HarnessScope {
  sessionId: string;
}
export interface HarnessSession extends HarnessSessionRef {
  source: "external" | "host-launched";
  state: HarnessState;
  runId: string | null;
  lastSeenAt: string;
  capabilities: readonly HarnessCapability[];
}
export interface HarnessHandshake {
  protocolVersion: 1;
  type: "hello";
  transportId: string;
  scope: HarnessScope;
  capabilities: HarnessCapability[];
}
interface HarnessUsage {
  requestId: string;
  attempt: number;
  source: "reported" | "estimated";
  input: number | null;
  output: number | null;
  cache: number | null;
  reasoning: number | null;
  costUsd: number | null;
  /** No fabricated parent/subagent partition. */
  agent: "main" | "subagent" | "unknown";
  agentSessionId: string | null;
}
type EventPayload =
  | { kind: "run.started"; payload: Record<string, never> }
  | {
      kind: "run.ended";
      payload: { state: "completed" | "cancelled" | "failed" };
    }
  | { kind: "message.delta"; payload: { text: string } }
  | {
      kind: "tool.start" | "tool.progress" | "tool.end";
      payload: { toolId: string; category: string };
    }
  | { kind: "edit.intent" | "edit.observed"; payload: { paths: string[] } }
  | { kind: "usage.updated"; payload: HarnessUsage }
  | {
      kind: "permission.requested";
      payload: { requestId: string; capability: HarnessCapability };
    }
  | { kind: "heartbeat"; payload: Record<string, never> }
  | { kind: "error"; payload: { code: string } };
export type HarnessEvent = EventPayload &
  HarnessSessionRef & {
    type: "event";
    eventId: string;
    runId: string | null;
    seq: number;
    observedAt: string;
  };
export type DeliveryState =
  | "received"
  | "queued"
  | "started"
  | "handled"
  | "rejected"
  | "unsupported";
export interface HarnessReceipt extends HarnessSessionRef {
  type: "receipt";
  requestId: string;
  runId: string;
  operation: "sendMessage" | "steerActiveRun" | "queueFollowUp" | "cancelRun";
  state: DeliveryState;
}
export type HarnessFrame = HarnessHandshake | HarnessEvent | HarnessReceipt;
export class HarnessProtocolError extends Error {
  constructor(readonlyCode: string) {
    super(readonlyCode);
    this.name = "HarnessProtocolError";
  }
}
function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new HarnessProtocolError(code);
}
type Row = Record<string, unknown>;
function row(value: unknown): Row {
  check(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "object-required",
  );
  return value as Row;
}
function keys(value: Row, expected: readonly string[]) {
  check(
    Object.keys(value).length === expected.length &&
      expected.every((k) => Object.hasOwn(value, k)),
    "unknown-or-missing-field",
  );
}
export function harnessId(value: unknown): string {
  check(
    typeof value === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(value),
    "invalid-identity",
  );
  return value;
}
function str(value: unknown, limit: number) {
  check(
    typeof value === "string" && value.length <= limit && !value.includes("\0"),
    "invalid-text",
  );
  return value;
}
function positive(value: unknown) {
  check(
    typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    "invalid-positive-integer",
  );
  return value;
}
function amount(value: unknown, integer = true): number | null {
  check(
    value === null ||
      (typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        (!integer || Number.isSafeInteger(value))),
    "invalid-usage",
  );
  return value;
}
const scopeFields = [
  "adapterId",
  "connectionId",
  "accountId",
  "repoId",
  "worktreeId",
  "generation",
] as const;
const sessionFields = [...scopeFields, "sessionId"] as const;
export function scopeKey(scope: HarnessScope): string {
  return JSON.stringify(scopeFields.map((k) => harnessId(scope[k])));
}
export function refKey(ref: HarnessSessionRef): string {
  return JSON.stringify([
    ...scopeFields.map((k) => harnessId(ref[k])),
    harnessId(ref.sessionId),
  ]);
}
export function sameHarnessScope(a: HarnessScope, b: HarnessScope): boolean {
  return scopeKey(a) === scopeKey(b);
}
function scopeFrom(value: Row): HarnessScope {
  return {
    adapterId: harnessId(value.adapterId),
    connectionId: harnessId(value.connectionId),
    accountId: harnessId(value.accountId),
    repoId: harnessId(value.repoId),
    worktreeId: harnessId(value.worktreeId),
    generation: harnessId(value.generation),
  };
}
function refFrom(value: Row): HarnessSessionRef {
  return { ...scopeFrom(value), sessionId: harnessId(value.sessionId) };
}
/** Strict host identity projection; never spread arbitrary host fields into an
 * adapter-visible session or snapshot (e.g. credentials or checkout paths). */
export function canonicalHarnessScope(value: unknown): HarnessScope {
  const data = row(value);
  keys(data, scopeFields);
  return scopeFrom(data);
}
export function canonicalHarnessRef(value: unknown): HarnessSessionRef {
  const data = row(value);
  keys(data, sessionFields);
  return refFrom(data);
}
export function capabilityList(value: unknown): HarnessCapability[] {
  check(
    Array.isArray(value) && value.length <= HARNESS_CAPABILITIES.length,
    "invalid-capabilities",
  );
  check(
    value.every((v) => HARNESS_CAPABILITIES.includes(v as HarnessCapability)) &&
      new Set(value).size === value.length,
    "invalid-capabilities",
  );
  return value as HarnessCapability[];
}
export function isoTime(value: unknown): string {
  check(
    typeof value === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString() === value,
    "invalid-observed-time",
  );
  return value;
}
/** Agent paths are only repository-relative labels. Never resolve or read them.
 * Windows separators, traversal, ADS, NUL, and absolute paths are refused. */
export function harnessRelativePath(value: unknown): string {
  check(
    typeof value === "string" &&
      value.length > 0 &&
      value.length <= 4096 &&
      !value.includes(":") &&
      !value.includes("\\") &&
      Array.from(value).every((ch) => ch.charCodeAt(0) >= 32) &&
      value.split("/").every((x) => x !== "" && x !== "." && x !== ".."),
    "invalid-relative-path",
  );
  return value;
}
const outcomes = ["completed", "cancelled", "failed"] as const;
const deliveries = [
  "received",
  "queued",
  "started",
  "handled",
  "rejected",
  "unsupported",
] as const;
const operations = [
  "sendMessage",
  "steerActiveRun",
  "queueFollowUp",
  "cancelRun",
] as const;
function one<T extends string>(value: unknown, choices: readonly T[]): T {
  check(
    typeof value === "string" && choices.includes(value as T),
    "invalid-enum",
  );
  return value as T;
}
function validateEvent(value: Row): HarnessEvent {
  keys(value, [
    "type",
    ...sessionFields,
    "eventId",
    "runId",
    "seq",
    "observedAt",
    "kind",
    "payload",
  ]);
  const base = {
    ...refFrom(value),
    type: "event" as const,
    eventId: harnessId(value.eventId),
    runId: value.runId === null ? null : harnessId(value.runId),
    seq: positive(value.seq),
    observedAt: isoTime(value.observedAt),
  };
  const payload = row(value.payload);
  switch (value.kind) {
    case "heartbeat":
    case "run.started":
      keys(payload, []);
      return { ...base, kind: value.kind, payload: {} };
    case "run.ended":
      keys(payload, ["state"]);
      return {
        ...base,
        kind: value.kind,
        payload: { state: one(payload.state, outcomes) },
      };
    case "message.delta":
      keys(payload, ["text"]);
      return {
        ...base,
        kind: value.kind,
        payload: { text: str(payload.text, 32768) },
      };
    case "tool.start":
    case "tool.progress":
    case "tool.end":
      keys(payload, ["toolId", "category"]);
      return {
        ...base,
        kind: value.kind,
        payload: {
          toolId: harnessId(payload.toolId),
          category: harnessId(payload.category),
        },
      };
    case "edit.intent":
    case "edit.observed": {
      keys(payload, ["paths"]);
      check(
        Array.isArray(payload.paths) && payload.paths.length <= 256,
        "invalid-path-list",
      );
      const paths = payload.paths.map(harnessRelativePath);
      check(new Set(paths).size === paths.length, "duplicate-path");
      return { ...base, kind: value.kind, payload: { paths } };
    }
    case "usage.updated": {
      keys(payload, [
        "requestId",
        "attempt",
        "source",
        "input",
        "output",
        "cache",
        "reasoning",
        "costUsd",
        "agent",
        "agentSessionId",
      ]);
      const agent = one(payload.agent, [
        "main",
        "subagent",
        "unknown",
      ] as const);
      const agentSessionId =
        payload.agentSessionId === null
          ? null
          : harnessId(payload.agentSessionId);
      check(
        agent === "unknown" ? agentSessionId === null : agentSessionId !== null,
        "missing-usage-identity",
      );
      return {
        ...base,
        kind: value.kind,
        payload: {
          requestId: harnessId(payload.requestId),
          attempt: positive(payload.attempt),
          source: one(payload.source, ["reported", "estimated"] as const),
          input: amount(payload.input),
          output: amount(payload.output),
          cache: amount(payload.cache),
          reasoning: amount(payload.reasoning),
          costUsd: amount(payload.costUsd, false),
          agent,
          agentSessionId,
        },
      };
    }
    case "permission.requested":
      keys(payload, ["requestId", "capability"]);
      return {
        ...base,
        kind: value.kind,
        payload: {
          requestId: harnessId(payload.requestId),
          capability: one(payload.capability, HARNESS_CAPABILITIES),
        },
      };
    case "error":
      keys(payload, ["code"]);
      return {
        ...base,
        kind: value.kind,
        payload: { code: harnessId(payload.code) },
      };
    default:
      throw new HarnessProtocolError("unsupported-event");
  }
}
export function validateHarnessFrame(input: unknown): HarnessFrame {
  const value = row(input);
  switch (value.type) {
    case "hello": {
      keys(value, [
        "type",
        "protocolVersion",
        "transportId",
        "scope",
        "capabilities",
      ]);
      check(
        value.protocolVersion === HARNESS_PROTOCOL_VERSION,
        "unsupported-protocol",
      );
      const rawScope = row(value.scope);
      keys(rawScope, scopeFields);
      return {
        type: "hello",
        protocolVersion: 1,
        transportId: harnessId(value.transportId),
        scope: scopeFrom(rawScope),
        capabilities: capabilityList(value.capabilities),
      };
    }
    case "event":
      return validateEvent(value);
    case "receipt":
      keys(value, [
        "type",
        ...sessionFields,
        "requestId",
        "runId",
        "operation",
        "state",
      ]);
      return {
        ...refFrom(value),
        type: "receipt",
        requestId: harnessId(value.requestId),
        runId: harnessId(value.runId),
        operation: one(value.operation, operations),
        state: one(value.state, deliveries),
      };
    default:
      throw new HarnessProtocolError("unsupported-frame");
  }
}
/** JSON.parse validates syntax; this lexical scan rejects duplicate object keys
 * (including escaped equivalents), forbidden prototype keys, depth and shape.
 * Framing is byte-bounded before parsing. */
function rejectAmbiguousJson(text: string) {
  const frames: Array<{
    type: "object" | "array";
    keys: Set<string>;
    key: boolean;
  }> = [];
  const tokens =
    text.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s{}[\]:,"]+/g) ?? [];
  for (const token of tokens) {
    const top = frames.at(-1);
    if (token === "{" || token === "[") {
      check(frames.length < 32, "json-depth-limit");
      frames.push({
        type: token === "{" ? "object" : "array",
        keys: new Set(),
        key: token === "{",
      });
    } else if (token === "}" || token === "]") frames.pop();
    else if (token === ",") {
      if (top?.type === "object") top.key = true;
    } else if (top?.type === "object" && top.key && token.startsWith('"')) {
      const key = JSON.parse(token) as string;
      check(
        !top.keys.has(key) &&
          !["__proto__", "prototype", "constructor"].includes(key),
        "ambiguous-json-key",
      );
      top.keys.add(key);
      top.key = false;
    }
  }
}
export const MAX_HARNESS_FRAME_BYTES = 65536;
/** Incremental UTF-8 JSONL parser. A bad frame closes the reader forever; callers
 * discard this transport and explicitly reconnect rather than skipping bytes. */
export class HarnessJsonlReader {
  private pending = new Uint8Array(0);
  private closed = false;
  push(bytes: Uint8Array): HarnessFrame[] {
    check(!this.closed, "transport-closed");
    // Bounded memory per chunk, not only per record.
    try {
      check(bytes.length <= MAX_HARNESS_FRAME_BYTES * 4, "chunk-limit");
      const data = new Uint8Array(this.pending.length + bytes.length);
      data.set(this.pending);
      data.set(bytes, this.pending.length);
      const frames: HarnessFrame[] = [];
      let offset = 0;
      for (let i = 0; i < data.length; i++)
        if (data[i] === 10) {
          const line = data.subarray(offset, i);
          offset = i + 1;
          check(
            line.length > 0 &&
              line.length <= MAX_HARNESS_FRAME_BYTES &&
              !line.includes(13),
            "invalid-jsonl-frame",
          );
          check(
            !(line[0] === 239 && line[1] === 187 && line[2] === 191),
            "unexpected-bom",
          );
          const text = new TextDecoder("utf-8", { fatal: true }).decode(line);
          const parsed: unknown = JSON.parse(text);
          rejectAmbiguousJson(text);
          frames.push(validateHarnessFrame(parsed));
        }
      this.pending = data.slice(offset);
      check(this.pending.length <= MAX_HARNESS_FRAME_BYTES, "frame-limit");
      return frames;
    } catch (error) {
      this.closed = true;
      this.pending = new Uint8Array(0);
      if (error instanceof HarnessProtocolError) throw error;
      throw new HarnessProtocolError("invalid-jsonl");
    }
  }
  finish(): void {
    check(!this.closed, "transport-closed");
    this.closed = true;
    check(this.pending.length === 0, "truncated-jsonl");
  }
}
