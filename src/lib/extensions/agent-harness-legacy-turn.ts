import type { ReviewEvent } from "@/lib/ai/agent";
import {
  canonicalHarnessRef,
  HarnessProtocolError,
  type HarnessSessionRef,
  type HarnessState,
  harnessId,
  refKey,
} from "./agent-harness-contract";

/** Passive observer of the *existing* runAgentReview/runAgentSession callback.
 * It does not invoke either function, start a second process, or assert external
 * session authority. Host code may opt in around a single existing execution. */
export interface BuiltinTurnGrant {
  ref: HarnessSessionRef;
  runId: string;
  provider: "codex" | "claude";
  mode: "review" | "session";
  approved: boolean;
  expiresAt: number;
  isCurrent: (ref: HarnessSessionRef, runId: string) => boolean;
}
export interface BuiltinTurnSnapshot {
  ref: HarnessSessionRef;
  runId: string;
  provider: "codex" | "claude";
  mode: "review" | "session";
  state: HarnessState;
  source: "existing-host-channel";
  nativeSessionId: string | null;
  /** A nativeSession callback alone cannot prove ownership of an external
   * session, nor that the session can receive an externally initiated message. */
  originalExternalSessionVerified: false;
  steeringReady: boolean;
  usage: {
    costUsd: number | null;
    costSource: "reported" | "unknown";
    inputTokens: null;
    outputTokens: null;
    subAgentUsage: "unknown";
  };
  sequence: "unavailable-in-legacy-channel";
}
function need(ok: unknown, code: string): asserts ok {
  if (!ok) throw new HarnessProtocolError(code);
}
export class BuiltinTurnPreview {
  private snapshot: BuiltinTurnSnapshot;
  private approvals = new Set<string>();
  private terminal = false;
  private revoked = false;
  private grant: BuiltinTurnGrant;
  private now: () => number;
  constructor(grant: BuiltinTurnGrant, now: () => number = Date.now) {
    this.now = now;
    const ref = canonicalHarnessRef(grant.ref);
    need(
      (grant.provider === "codex" || grant.provider === "claude") &&
        (grant.mode === "review" || grant.mode === "session"),
      "unsupported-builtin-turn",
    );
    need(
      ref.adapterId === "builtin." + grant.provider + "-turn" &&
        ref.accountId === "unverified-local-cli",
      "builtin-turn-identity-mismatch",
    );
    this.grant = { ...grant, ref, runId: harnessId(grant.runId) };
    need(this.current(), "builtin-turn-consent-required");
    this.snapshot = {
      ref,
      runId: grant.runId,
      provider: grant.provider,
      mode: grant.mode,
      state: "working",
      source: "existing-host-channel",
      nativeSessionId: null,
      originalExternalSessionVerified: false,
      steeringReady: false,
      usage: {
        costUsd: null,
        costSource: "unknown",
        inputTokens: null,
        outputTokens: null,
        subAgentUsage: "unknown",
      },
      sequence: "unavailable-in-legacy-channel",
    };
  }
  private current(): boolean {
    if (!this.revoked && this.now() >= this.grant.expiresAt) this.revoke();
    return (
      !this.revoked &&
      this.grant.approved === true &&
      Number.isFinite(this.grant.expiresAt) &&
      this.grant.expiresAt > this.now() &&
      this.grant.isCurrent(this.grant.ref, this.grant.runId)
    );
  }
  private matches(ref: HarnessSessionRef, runId: string): boolean {
    return (
      this.current() &&
      refKey(canonicalHarnessRef(ref)) === refKey(this.grant.ref) &&
      runId === this.grant.runId
    );
  }
  read(): BuiltinTurnSnapshot | null {
    return this.current() ? structuredClone(this.snapshot) : null;
  }
  revoke(): void {
    this.revoked = true;
    this.approvals.clear();
  }
  /** No raw prompts, model transcript, tool targets or approval details are
   * retained by this passive metadata mirror. Legacy channel lacks seq, so it
   * never claims gap/dedupe parity with an external Agent Harness transport. */
  observe(
    ref: HarnessSessionRef,
    runId: string,
    event: ReviewEvent,
  ): "accepted" | "ignored" {
    if (!this.matches(ref, runId) || this.terminal) return "ignored";
    switch (event.kind) {
      case "nativeSession":
        if (this.snapshot.mode !== "session") return "ignored";
        harnessId(event.id);
        if (
          this.snapshot.nativeSessionId !== null &&
          this.snapshot.nativeSessionId !== event.id
        ) {
          this.snapshot.state = "disconnected";
          this.terminal = true;
          return "ignored";
        }
        this.snapshot.nativeSessionId = event.id;
        break;
      case "steeringReady":
        if (
          this.snapshot.provider !== "codex" ||
          this.snapshot.mode !== "session"
        )
          return "ignored";
        harnessId(event.turnId);
        this.snapshot.steeringReady = true;
        break;
      case "steeringUnavailable":
        this.snapshot.steeringReady = false;
        break;
      case "approvalRequested":
        harnessId(event.id);
        need(this.approvals.size < 128, "builtin-approval-limit");
        this.approvals.add(event.id);
        this.snapshot.state = "waitingInput";
        break;
      case "approvalResolved":
        if (!this.approvals.delete(event.id)) return "ignored";
        if (this.approvals.size === 0) this.snapshot.state = "working";
        break;
      case "done":
        need(
          event.costUsd === null ||
            (typeof event.costUsd === "number" &&
              Number.isFinite(event.costUsd) &&
              event.costUsd >= 0),
          "invalid-native-reported-cost",
        );
        this.snapshot.usage.costUsd = event.costUsd;
        this.snapshot.usage.costSource =
          event.costUsd === null ? "unknown" : "reported";
        this.finish(event.isError ? "failed" : "completed");
        break;
      case "error":
        this.finish("failed");
        break;
      case "delta":
      case "status":
      case "tool":
        break;
      default:
        return "ignored";
    }
    return "accepted";
  }
  private finish(state: "completed" | "failed" | "cancelled") {
    this.terminal = true;
    this.snapshot.state = state;
    this.snapshot.steeringReady = false;
    this.approvals.clear();
  }
  /** Call only with the actual settled result of runAgentReview/runAgentSession.
   * Existing documented native contract returns null upon cancellation. A
   * cancel-request/ack is never passed here, and cannot complete the run. */
  settleNativeReturn(
    ref: HarnessSessionRef,
    runId: string,
    returned: ReviewEvent | null,
  ): "accepted" | "ignored" {
    if (!this.matches(ref, runId) || this.terminal) return "ignored";
    if (returned === null) {
      this.finish("cancelled");
      return "accepted";
    }
    if (returned.kind !== "done" && returned.kind !== "error") {
      this.snapshot.state = "disconnected";
      this.terminal = true;
      return "ignored";
    }
    return this.observe(ref, runId, returned);
  }
}
