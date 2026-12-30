import {
  canonicalHarnessRef,
  canonicalHarnessScope,
  capabilityList,
  type HarnessCapability,
  type HarnessEvent,
  type HarnessFrame,
  HarnessProtocolError,
  type HarnessReceipt,
  type HarnessScope,
  type HarnessSession,
  type HarnessSessionRef,
  type HarnessState,
  harnessId,
  isoTime,
  refKey,
  sameHarnessScope,
  validateHarnessFrame,
} from "./agent-harness-contract.ts";

type Operation = HarnessReceipt["operation"];
type Outcome = "accepted" | "duplicate" | "stale" | "gap" | "rejected";
type ReceiptOutcome = "accepted" | "duplicate" | "rejected";
const MAX_EVENTS = 4096;
const MAX_CONNECTION_EVENT_BYTES = 4 * 1024 * 1024;
const MAX_RECENT_EDITS = 128;
const MAX_REQUESTS = 256;
const MAX_SESSIONS = 32;
function requireIt(value: unknown, code: string): asserts value {
  if (!value) throw new HarnessProtocolError(code);
}
interface Grant {
  /** Supplied by the host user action, not by a wire frame or plugin manifest. */
  scope: HarnessScope;
  transportId: string;
  capabilities: readonly HarnessCapability[];
  consent: boolean;
  expiresAt: number;
}
interface SessionState {
  session: HarnessSession;
  seq: number;
  events: Map<string, string>;
  activeTools: Set<string>;
  recentEdits: Array<{
    eventId: string;
    runId: string;
    seq: number;
    signal: "intent" | "reported-observed";
    paths: string[];
  }>;
  seenRuns: Set<string>;
  usage: Map<
    string,
    Extract<HarnessEvent, { kind: "usage.updated" }>["payload"]
  >;
  requests: Map<
    string,
    {
      operation: Operation;
      runId: string;
      draftSha256: string | null;
      receipt: HarnessReceipt | null;
    }
  >;
}
const receiptTerminal = new Set(["handled", "rejected", "unsupported"]);
const rank: Record<HarnessReceipt["state"], number> = {
  received: 1,
  queued: 2,
  started: 3,
  handled: 4,
  rejected: 4,
  unsupported: 4,
};
function active(state: HarnessState) {
  return state === "working" || state === "waitingInput";
}
function copy<T>(value: T): T {
  return structuredClone(value);
}
/** Host-only, opt-in preview; not a replacement for a native capability broker.
 * No native exec, network, callbacks into arbitrary plugin code, or background
 * polling. View detachment does not cancel a run. Scope and identity are exact;
 * no path guessing or session creation from adapter events. */
export class HarnessPreviewConnection {
  private scope: HarnessScope;
  private transportId: string;
  private allowed: Set<HarnessCapability>;
  private negotiated: Set<HarnessCapability> | null = null;
  private revoked = false;
  private sessions = new Map<string, SessionState>();
  private expiresAt: number;
  private eventBytes = 0;
  private now: () => number;
  constructor(grant: Grant, readonlyNow: () => number = Date.now) {
    this.now = readonlyNow;
    requireIt(
      grant.consent === true &&
        Number.isFinite(grant.expiresAt) &&
        grant.expiresAt > readonlyNow(),
      "consent-required",
    );
    this.scope = canonicalHarnessScope(grant.scope);
    this.transportId = harnessId(grant.transportId);
    requireIt(sameHarnessScope(this.scope, grant.scope), "bad-scope");
    this.allowed = new Set(capabilityList([...grant.capabilities]));
    this.expiresAt = grant.expiresAt;
  }
  private live(): boolean {
    if (!this.revoked && this.now() >= this.expiresAt) this.revoke();
    return !this.revoked;
  }
  private can(capability: HarnessCapability): boolean {
    return this.live() && !!this.negotiated?.has(capability);
  }
  /** The launch/connection identity comes from the host, never from an
   * unverified external hello. A manifest cannot expand a host grant. */
  handshake(
    input: unknown,
    observedTransportId: string,
  ): readonly HarnessCapability[] {
    requireIt(
      this.live() && this.negotiated === null,
      "handshake-not-available",
    );
    const frame = validateHarnessFrame(input);
    requireIt(
      frame.type === "hello" &&
        frame.transportId === this.transportId &&
        observedTransportId === this.transportId &&
        sameHarnessScope(frame.scope, this.scope),
      "transport-identity-mismatch",
    );
    this.negotiated = new Set(
      frame.capabilities.filter((cap) => this.allowed.has(cap)),
    );
    return [...this.negotiated];
  }
  /** Call only after a host adapter has independently verified the existing
   * native session identity. This creates a ledger entry, never a native session. */
  registerVerifiedSession(
    ref: HarnessSessionRef,
    source: HarnessSession["source"],
    lastSeenAt: string,
  ): HarnessSession {
    requireIt(
      this.live() && this.negotiated && sameHarnessScope(ref, this.scope),
      "scope-denied",
    );
    requireIt(
      source === "external" || source === "host-launched",
      "invalid-source",
    );
    requireIt(
      source === "external"
        ? this.can("discoverExternalSessions") ||
            this.can("readExistingSession")
        : this.can("startSession"),
      "session-capability-unavailable",
    );
    const identity = canonicalHarnessRef(ref);
    const key = refKey(identity);
    requireIt(
      !this.sessions.has(key) && this.sessions.size < MAX_SESSIONS,
      "session-already-registered-or-limit",
    );
    const session: HarnessSession = {
      ...identity,
      source,
      state: "unknown",
      runId: null,
      lastSeenAt: isoTime(lastSeenAt),
      capabilities: [...this.negotiated],
    };
    this.sessions.set(key, {
      session,
      seq: 0,
      events: new Map(),
      activeTools: new Set(),
      recentEdits: [],
      seenRuns: new Set(),
      usage: new Map(),
      requests: new Map(),
    });
    return copy(session);
  }
  private get(ref: HarnessSessionRef): SessionState | undefined {
    return sameHarnessScope(ref, this.scope)
      ? this.sessions.get(refKey(ref))
      : undefined;
  }
  read(ref: HarnessSessionRef): {
    session: HarnessSession;
    usage: readonly Extract<
      HarnessEvent,
      { kind: "usage.updated" }
    >["payload"][];
    lastSeq: number;
    recentEdits: readonly SessionState["recentEdits"][number][];
  } | null {
    if (!this.live()) return null;
    const entry = this.get(ref);
    return entry
      ? copy({
          session: entry.session,
          usage: [...entry.usage.values()],
          lastSeq: entry.seq,
          recentEdits: entry.recentEdits,
        })
      : null;
  }
  disconnect(): void {
    for (const entry of this.sessions.values())
      entry.session.state = "disconnected";
    this.negotiated = null;
  }
  revoke(): void {
    this.revoked = true;
    this.disconnect();
    // Revocation removes retained transient content and receipts. No user
    // or provider history is persisted by this preview.
    this.sessions.clear();
    this.eventBytes = 0;
  }
  /** Reconnection does not invent a new session or assume a run ended. The host
   * supplies an independently read snapshot + exact cursor for the same scope.
   * A failed or absent original session remains disconnected. */
  resyncVerifiedSession(
    ref: HarnessSessionRef,
    snapshot: {
      state: HarnessState;
      runId: string | null;
      lastSeenAt: string;
      lastSeq: number;
    },
  ): void {
    requireIt(this.can("reconnectSession"), "reconnect-unsupported");
    const entry = this.get(ref);
    requireIt(
      entry && entry.session.state === "disconnected",
      "session-not-disconnected",
    );
    const states: HarnessState[] = [
      "unknown",
      "idle",
      "working",
      "waitingInput",
      "completed",
      "cancelled",
      "failed",
    ];
    requireIt(
      states.includes(snapshot.state) &&
        Number.isSafeInteger(snapshot.lastSeq) &&
        snapshot.lastSeq >= entry.seq &&
        isoTime(snapshot.lastSeenAt) >= entry.session.lastSeenAt,
      "invalid-resync-snapshot",
    );
    requireIt(
      snapshot.runId === null
        ? !active(snapshot.state)
        : !!harnessId(snapshot.runId),
      "missing-run-identity",
    );
    requireIt(
      !snapshot.runId ||
        !entry.seenRuns.has(snapshot.runId) ||
        snapshot.runId === entry.session.runId,
      "old-run-identity",
    );
    const old = entry.session;
    entry.seq = snapshot.lastSeq;
    entry.session = {
      ...old,
      state: snapshot.state,
      runId: snapshot.runId,
      lastSeenAt: snapshot.lastSeenAt,
      capabilities: [...(this.negotiated ?? [])],
    };
    if (snapshot.runId) entry.seenRuns.add(snapshot.runId);
    entry.activeTools.clear();
    // Keep all old event ids, receipt correlation and usage attribution. No
    // replayed event can become a new charge or message after reconnect.
  }
  accept(input: unknown, observedTransportId: string): Outcome {
    const frame = validateHarnessFrame(input);
    if (
      frame.type !== "event" ||
      observedTransportId !== this.transportId ||
      !this.can("subscribeEvents")
    )
      return "rejected";
    const entry = this.get(frame);
    if (!entry) return "rejected";
    const signature = JSON.stringify(frame);
    const prior = entry.events.get(frame.eventId);
    if (prior !== undefined)
      return prior === signature ? "duplicate" : "rejected";
    if (frame.seq <= entry.seq || frame.observedAt < entry.session.lastSeenAt)
      return "stale";
    if (entry.session.state === "disconnected") return "gap";
    if (
      frame.seq !== entry.seq + 1 ||
      entry.events.size >= MAX_EVENTS ||
      this.eventBytes + signature.length * 2 > MAX_CONNECTION_EVENT_BYTES
    ) {
      entry.session.state = "disconnected";
      return "gap";
    }
    const needsRun = frame.kind !== "heartbeat";
    if (needsRun && frame.runId === null) return "rejected";
    // No terminal, late change, or usage event from a different/old run can
    // affect this ledger entry even with a valid sequence number.
    if (
      needsRun &&
      frame.kind !== "run.started" &&
      (!active(entry.session.state) || frame.runId !== entry.session.runId)
    )
      return "stale";
    switch (frame.kind) {
      case "heartbeat":
        if (frame.runId !== null && frame.runId !== entry.session.runId)
          return "stale";
        break;
      case "run.started":
        if (
          active(entry.session.state) ||
          !frame.runId ||
          entry.seenRuns.has(frame.runId)
        )
          return "rejected";
        entry.seenRuns.add(frame.runId);
        entry.session.runId = frame.runId;
        entry.session.state = "working";
        break;
      case "run.ended":
        entry.session.state = frame.payload.state;
        entry.activeTools.clear();
        break;
      case "tool.start":
        if (entry.activeTools.has(frame.payload.toolId)) return "rejected";
        entry.activeTools.add(frame.payload.toolId);
        break;
      case "tool.progress":
      case "tool.end":
        if (!entry.activeTools.has(frame.payload.toolId)) return "rejected";
        if (frame.kind === "tool.end")
          entry.activeTools.delete(frame.payload.toolId);
        break;
      case "edit.intent":
      case "edit.observed":
        if (!this.can("editActivity")) return "rejected";
        // A harness-reported observation isn't Git-confirmed. No file update
        // is performed; Follow Latest still requires the real Core Git diff.
        entry.recentEdits.push({
          eventId: frame.eventId,
          runId: frame.runId ?? "",
          seq: frame.seq,
          signal: frame.kind === "edit.intent" ? "intent" : "reported-observed",
          paths: [...frame.payload.paths],
        });
        if (entry.recentEdits.length > MAX_RECENT_EDITS)
          entry.recentEdits.shift();
        break;
      case "usage.updated": {
        const usage = frame.payload;
        if (
          !this.can("usage") ||
          (usage.agent === "subagent" && !this.can("subAgentUsage"))
        )
          return "rejected";
        const key = JSON.stringify([
          frame.runId,
          usage.requestId,
          usage.attempt,
          usage.agent,
          usage.agentSessionId,
          usage.source,
        ]);
        // latest snapshot per actual attempt/source, not sum of duplicates.
        entry.usage.set(key, copy(usage));
        break;
      }
      case "permission.requested":
        entry.session.state = "waitingInput";
        break;
      case "message.delta":
      case "error":
        break;
    }
    entry.seq = frame.seq;
    entry.events.set(frame.eventId, signature);
    this.eventBytes += signature.length * 2;
    entry.session.lastSeenAt = frame.observedAt;
    return "accepted";
  }
  /** Intent only, no actual message or process is sent. Requires an explicit
   * host-approved invocation and exact original run. An adapter's receipt
   * can't grant authority or acknowledge a different session. */
  authorizeIntent(
    ref: HarnessSessionRef,
    operation: Operation,
    runId: string,
    requestId: string,
    approved: boolean,
    draftSha256: string | null = null,
  ): {
    operation: Operation;
    requestId: string;
    runId: string;
    draftSha256: string | null;
    ref: HarnessSessionRef;
  } {
    requireIt(
      approved === true && this.can(operation),
      "operation-not-authorized",
    );
    harnessId(requestId);
    harnessId(runId);
    const identity = canonicalHarnessRef(ref);
    requireIt(
      operation === "cancelRun"
        ? draftSha256 === null
        : typeof draftSha256 === "string" && /^[a-f0-9]{64}$/.test(draftSha256),
      "exact-approved-draft-required",
    );
    const entry = this.get(ref);
    requireIt(
      entry && active(entry.session.state) && entry.session.runId === runId,
      "run-not-active",
    );
    requireIt(
      !entry.requests.has(requestId) && entry.requests.size < MAX_REQUESTS,
      "duplicate-request-or-limit",
    );
    entry.requests.set(requestId, {
      operation,
      runId,
      draftSha256,
      receipt: null,
    });
    return copy({ operation, requestId, runId, draftSha256, ref: identity });
  }
  acceptReceipt(input: unknown, observedTransportId: string): ReceiptOutcome {
    const frame = validateHarnessFrame(input);
    if (
      frame.type !== "receipt" ||
      observedTransportId !== this.transportId ||
      !this.can(frame.operation)
    )
      return "rejected";
    const entry = this.get(frame);
    const request = entry?.requests.get(frame.requestId);
    if (
      !entry ||
      entry.session.state === "disconnected" ||
      !request ||
      request.operation !== frame.operation ||
      request.runId !== frame.runId
    )
      return "rejected";
    const prior = request.receipt;
    if (prior) {
      if (prior.state === frame.state) return "duplicate";
      if (
        receiptTerminal.has(prior.state) ||
        rank[frame.state] <= rank[prior.state]
      )
        return "rejected";
    }
    request.receipt = copy(frame);
    // A cancel acknowledgment, even handled, is not a terminal run event.
    // Never mutate the run state from a delivery receipt.
    return "accepted";
  }
  receipt(ref: HarnessSessionRef, requestId: string): HarnessReceipt | null {
    if (!this.live()) return null;
    const found = this.get(ref)?.requests.get(requestId)?.receipt;
    return found ? copy(found) : null;
  }
}
/** Data-only preview transport entry: strict first handshake, then normalized
 * frame delivery. The caller owns actual authenticated transport lifecycle. */
export function deliverHarnessFrame(
  connection: HarnessPreviewConnection,
  frame: HarnessFrame,
  transportId: string,
) {
  switch (frame.type) {
    case "hello":
      return connection.handshake(frame, transportId);
    case "event":
      return connection.accept(frame, transportId);
    case "receipt":
      return connection.acceptReceipt(frame, transportId);
  }
}
