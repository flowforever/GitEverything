import {
  cancelAgentReview,
  type ReviewEvent,
  steerAgentSession,
} from "@/lib/ai/agent";
import { validateRepo } from "@/lib/git/api/repo";
import { repoIdentityUnmemoized } from "@/lib/git/repo-identity";
import {
  canonicalHarnessRef,
  HarnessProtocolError,
  type HarnessSessionRef,
  harnessId,
  refKey,
} from "./agent-harness-contract";
import {
  type BuiltinTurnGrant,
  BuiltinTurnPreview,
  type BuiltinTurnSnapshot,
} from "./agent-harness-legacy-turn";

/** Trusted Core-only opt-in observation of an existing user-started native
 * turn. This object never starts a process or grants an installed plugin
 * native access. The ordinary Review/Chat call owns its existing permission
 * and execution behavior; this route only attaches bounded metadata/control
 * to that exact call. No original external session or account proof. */
export interface NativeBuiltinTurnTarget {
  provider: string;
  mode: "review" | "session";
  legacyRequestId: string;
  checkoutPath: string;
}
export interface NativeBuiltinObservationGrant {
  turn: BuiltinTurnGrant;
  legacyRequestId: string;
  checkoutPath: string;
  commonGitDir: string;
}
type Operation = "cancelRun" | "steerActiveRun";
export interface NativeBuiltinActionApproval {
  ref: HarnessSessionRef;
  runId: string;
  requestId: string;
  operation: Operation;
  approved: boolean;
  expiresAt: number;
  expectedTurnId?: string;
  draftSha256?: string;
}
export interface NativeBuiltinActionReceipt {
  ref: HarnessSessionRef;
  runId: string;
  requestId: string;
  operation: Operation;
  /** The existing native command returned, not proof of an agent response,
   * terminal run state, provider-side handling or sequence recovery. */
  state: "received";
}
function requireScope(condition: unknown, code: string): asserts condition {
  if (!condition) throw new HarnessProtocolError(code);
}
function working(state: BuiltinTurnSnapshot | null) {
  return state?.state === "working" || state?.state === "waitingInput";
}
async function draftDigest(draft: string): Promise<string> {
  const bytes = new TextEncoder().encode(draft);
  requireScope(bytes.length > 0 && bytes.length <= 64 * 1024, "draft-limit");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
export class NativeBuiltinHarnessRoute {
  private readonly grant: NativeBuiltinObservationGrant;
  private readonly mirror: BuiltinTurnPreview;
  private readonly clock: () => number;
  private binding = false;
  private bound = false;
  private settled = false;
  private revoked = false;
  private activeTurnId: string | null = null;
  private actions = new Set<string>();
  private cancelRequested = false;
  constructor(grant: NativeBuiltinObservationGrant, now = Date.now) {
    this.clock = now;
    const ref = canonicalHarnessRef(grant.turn.ref);
    this.grant = {
      ...grant,
      legacyRequestId: harnessId(grant.legacyRequestId),
      turn: { ...grant.turn, ref, runId: harnessId(grant.turn.runId) },
    };
    requireScope(
      grant.checkoutPath.length > 0 &&
        grant.commonGitDir.length > 0 &&
        grant.checkoutPath !== grant.commonGitDir &&
        (grant.turn.mode !== "session" ||
          ref.sessionId === this.grant.legacyRequestId),
      "builtin-target-unverified",
    );
    this.mirror = new BuiltinTurnPreview(this.grant.turn, now);
  }
  private current(): BuiltinTurnSnapshot | null {
    if (this.revoked) return null;
    try {
      const state = this.mirror.read();
      if (!state) this.revoke();
      return state;
    } catch {
      this.revoke();
      return null;
    }
  }
  private async verifyCheckout() {
    try {
      requireScope(this.current(), "builtin-route-stale");
      // Common-dir alone is shared by sibling linked worktrees. Require the
      // actual native toplevel before and after the fresh common-dir read,
      // never a subdirectory/sibling/alias whose common identity just matches.
      const before = await validateRepo(this.grant.checkoutPath);
      requireScope(
        before.root === this.grant.checkoutPath,
        "builtin-worktree-root-mismatch",
      );
      const identity = await repoIdentityUnmemoized(this.grant.checkoutPath);
      const after = await validateRepo(this.grant.checkoutPath);
      requireScope(
        identity === this.grant.commonGitDir &&
          identity !== this.grant.checkoutPath &&
          after.root === before.root,
        "builtin-worktree-identity-mismatch",
      );
      requireScope(this.current(), "builtin-route-stale");
    } catch (error) {
      this.revoke();
      throw error;
    }
  }
  /** Invoked by the existing native Review/Session entry, not by guest code.
   * Exact scope is proved before native invocation. A route is single-use. */
  async bindNativeTurn(target: NativeBuiltinTurnTarget): Promise<void> {
    requireScope(
      !this.binding && !this.bound && !this.settled,
      "builtin-route-already-bound",
    );
    requireScope(
      target.provider === this.grant.turn.provider &&
        target.mode === this.grant.turn.mode &&
        target.legacyRequestId === this.grant.legacyRequestId &&
        target.checkoutPath === this.grant.checkoutPath,
      "builtin-turn-binding-mismatch",
    );
    this.binding = true;
    try {
      await this.verifyCheckout();
      this.bound = true;
    } catch (error) {
      this.revoke();
      throw error;
    } finally {
      this.binding = false;
    }
  }
  /** The actual existing channel delivers here once, after its normal
   * ordering gate. Metadata observer failures never suppress the original
   * user event or manufacture a provider failure. */
  observeNativeEvent(event: ReviewEvent): void {
    try {
      if (!this.bound || this.settled || !this.current()) return;
      const accepted = this.mirror.observe(
        this.grant.turn.ref,
        this.grant.turn.runId,
        event,
      );
      if (accepted === "accepted") {
        if (event.kind === "steeringReady") {
          this.activeTurnId = harnessId(event.turnId);
        }
        if (
          event.kind === "steeringUnavailable" ||
          event.kind === "done" ||
          event.kind === "error"
        ) {
          this.activeTurnId = null;
        }
      }
    } catch {
      this.revoke();
    }
  }
  /** Native return is the only cancellation completion evidence. IPC failure
   * or target drift simply revokes observation; no invented completion. */
  async settleNativeReturn(actual: ReviewEvent | null): Promise<void> {
    if (!this.bound || this.settled) return;
    this.settled = true;
    this.activeTurnId = null;
    try {
      await this.verifyCheckout();
      this.mirror.settleNativeReturn(
        this.grant.turn.ref,
        this.grant.turn.runId,
        actual,
      );
    } catch {
      this.revoke();
    }
  }
  revoke(): void {
    this.revoked = true;
    this.activeTurnId = null;
    this.actions.clear();
    this.mirror.revoke();
  }
  async readCurrent(): Promise<BuiltinTurnSnapshot | null> {
    try {
      if (!this.bound || !this.current()) return null;
      await this.verifyCheckout();
      return this.current();
    } catch {
      this.revoke();
      return null;
    }
  }
  capabilities(): {
    cancelRun: boolean;
    steerActiveRun: boolean;
    originalExternalSessionVerified: false;
    accountVerified: false;
  } {
    const state = this.current();
    const active =
      this.bound && !this.settled && !this.cancelRequested && working(state);
    return {
      cancelRun: active,
      steerActiveRun:
        active &&
        this.grant.turn.provider === "codex" &&
        this.grant.turn.mode === "session" &&
        this.activeTurnId !== null &&
        state?.nativeSessionId !== null &&
        state?.steeringReady === true,
      originalExternalSessionVerified: false,
      accountVerified: false,
    };
  }
  private validateApproval(
    approval: NativeBuiltinActionApproval,
    operation: Operation,
  ) {
    requireScope(
      approval.approved === true &&
        approval.operation === operation &&
        approval.runId === this.grant.turn.runId &&
        refKey(canonicalHarnessRef(approval.ref)) ===
          refKey(this.grant.turn.ref) &&
        Number.isFinite(approval.expiresAt) &&
        approval.expiresAt > this.clock() &&
        this.capabilities()[operation],
      "builtin-action-approval-required",
    );
    const id = harnessId(approval.requestId);
    requireScope(
      !this.actions.has(id) && this.actions.size < 128,
      "builtin-action-replay",
    );
    return id;
  }
  private receipt(
    approval: NativeBuiltinActionApproval,
  ): NativeBuiltinActionReceipt {
    requireScope(this.current(), "builtin-action-revoked");
    return {
      ref: canonicalHarnessRef(this.grant.turn.ref),
      runId: this.grant.turn.runId,
      requestId: approval.requestId,
      operation: approval.operation,
      state: "received",
    };
  }
  /** Explicit host approval, exact active originating request only. The
   * command's acknowledgement does NOT set cancelled; native return does. */
  async cancel(
    approval: NativeBuiltinActionApproval,
  ): Promise<NativeBuiltinActionReceipt> {
    approval = Object.freeze({
      ...approval,
      ref: canonicalHarnessRef(approval.ref),
    });
    requireScope(
      approval.expectedTurnId === undefined &&
        approval.draftSha256 === undefined,
      "builtin-cancel-unexpected-content",
    );
    this.validateApproval(approval, "cancelRun");
    await this.verifyCheckout();
    const id = this.validateApproval(approval, "cancelRun");
    this.actions.add(id);
    this.cancelRequested = true;
    try {
      await cancelAgentReview(this.grant.legacyRequestId);
      await this.verifyCheckout();
      return this.receipt(approval);
    } catch (error) {
      this.revoke();
      throw error;
    }
  }
  /** Only live host-launched Codex turn steering; not arbitrary session
   * discovery, external session send, follow-up queue or another process. */
  async steer(
    approval: NativeBuiltinActionApproval,
    draft: string,
  ): Promise<NativeBuiltinActionReceipt> {
    approval = Object.freeze({
      ...approval,
      ref: canonicalHarnessRef(approval.ref),
    });
    this.validateApproval(approval, "steerActiveRun");
    requireScope(
      typeof approval.draftSha256 === "string" &&
        /^[0-9a-f]{64}$/.test(approval.draftSha256) &&
        approval.expectedTurnId === this.activeTurnId &&
        approval.draftSha256 === (await draftDigest(draft)),
      "builtin-steering-draft-mismatch",
    );
    await this.verifyCheckout();
    const id = this.validateApproval(approval, "steerActiveRun");
    const turn = this.activeTurnId;
    requireScope(
      turn !== null && turn === approval.expectedTurnId,
      "builtin-steering-turn-changed",
    );
    this.actions.add(id);
    try {
      await steerAgentSession(this.grant.legacyRequestId, turn, draft);
      await this.verifyCheckout();
      return this.receipt(approval);
    } catch (error) {
      this.revoke();
      throw error;
    }
  }
}
