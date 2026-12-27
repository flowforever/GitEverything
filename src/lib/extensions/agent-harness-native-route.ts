import type { ReviewEvent } from "@/lib/ai/agent";
import { validateRepo } from "@/lib/git/api/repo";
import { repoIdentityUnmemoized } from "@/lib/git/repo-identity";
import {
  canonicalHarnessRef,
  HarnessProtocolError,
  type HarnessSessionRef,
  harnessId,
} from "./agent-harness-contract";
import {
  type BuiltinTurnGrant,
  BuiltinTurnPreview,
  type BuiltinTurnSnapshot,
} from "./agent-harness-legacy-turn";

/** Trusted Core-only opt-in observation of an existing user-started native
 * turn. This object never starts a process or grants an installed plugin
 * native access. The ordinary Review/Chat call owns its existing permission
 * and execution behavior; this route only attaches bounded metadata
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
  /** Reserved for a future generation-scoped native command receipt. The
   * current passive route never returns a receipt for control actions. */
  state: "received";
}
function requireScope(condition: unknown, code: string): asserts condition {
  if (!condition) throw new HarnessProtocolError(code);
}
export class NativeBuiltinHarnessRoute {
  private readonly grant: NativeBuiltinObservationGrant;
  private readonly mirror: BuiltinTurnPreview;
  private binding = false;
  private bound = false;
  private settled = false;
  private revoked = false;
  constructor(grant: NativeBuiltinObservationGrant, now = Date.now) {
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
      this.mirror.observe(this.grant.turn.ref, this.grant.turn.runId, event);
    } catch {
      this.revoke();
    }
  }
  /** Native return is the only cancellation completion evidence. IPC failure
   * or target drift simply revokes observation; no invented completion. */
  async settleNativeReturn(actual: ReviewEvent | null): Promise<void> {
    if (!this.bound || this.settled) return;
    this.settled = true;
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
    // Legacy native cancel is keyed by a reusable session/request ID and
    // can seed a tombstone; steering uses provider turn identity, not a Core
    // generation. Neither is an atomic native run-scoped authorization.
    // Keep metadata passive until an opaque generation handle exists.
    return {
      cancelRun: false,
      steerActiveRun: false,
      originalExternalSessionVerified: false,
      accountVerified: false,
    };
  }
  async cancel(
    _approval: NativeBuiltinActionApproval,
  ): Promise<NativeBuiltinActionReceipt> {
    throw new HarnessProtocolError("builtin-native-run-handle-required");
  }
  async steer(
    _approval: NativeBuiltinActionApproval,
    _draft: string,
  ): Promise<NativeBuiltinActionReceipt> {
    throw new HarnessProtocolError("builtin-native-run-handle-required");
  }
}
