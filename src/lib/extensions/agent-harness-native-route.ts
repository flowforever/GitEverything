import type { ReviewEvent } from "@/lib/ai/agent";
import { validateRepo } from "@/lib/git/api/repo";
import { repoIdentityUnmemoized } from "@/lib/git/repo-identity";
import { invoke } from "@/lib/tauri/invoke";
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
  /** Cancellation signal is not process completion; a steer acknowledgement
   * is not another run or a terminal response. */
  state: "signalled" | "acknowledged";
}
export type NativeBuiltinControlEvent =
  | {
      kind: "ready";
      handle: string;
      legacyId: string;
      provider: "codex" | "claude";
      mode: "review" | "session";
      turnId: string | null;
    }
  | { kind: "retired"; handle: string };
type NativeControlReady = Extract<NativeBuiltinControlEvent, { kind: "ready" }>;
function validHandle(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      value,
    )
  );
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
  private control: NativeControlReady | null = null;
  private readonly usedControls = new Set<string>();
  private readonly clock: () => number;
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
      this.mirror.observe(this.grant.turn.ref, this.grant.turn.runId, event);
    } catch {
      this.revoke();
    }
  }
  /** Separate native-only channel. The handle is neither provider identity
   * nor a plugin grant, and is never included in the user's transcript. */
  observeNativeControl(event: NativeBuiltinControlEvent): void {
    if (
      !this.bound ||
      this.settled ||
      !this.current() ||
      !event ||
      !validHandle(event.handle)
    )
      return;
    if (event.kind === "retired") {
      if (this.control?.handle === event.handle) this.control = null;
      return;
    }
    if (
      event.kind !== "ready" ||
      event.legacyId !== this.grant.legacyRequestId ||
      event.provider !== this.grant.turn.provider ||
      event.mode !== this.grant.turn.mode ||
      (event.turnId !== null &&
        (event.provider !== "codex" ||
          event.mode !== "session" ||
          typeof event.turnId !== "string" ||
          !/^[A-Za-z0-9-]{8,64}$/.test(event.turnId)))
    )
      return;
    // A replacement is only accepted after an exact retirement.
    if (this.control && this.control.handle !== event.handle) {
      this.control = null;
      this.revoke();
      return;
    }
    this.control = Object.freeze({ ...event });
  }
  /** Native return is the only cancellation completion evidence. IPC failure
   * or target drift simply revokes observation; no invented completion. */
  async settleNativeReturn(actual: ReviewEvent | null): Promise<void> {
    if (!this.bound || this.settled) return;
    this.settled = true;
    this.control = null;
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
    this.control = null;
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
    const active =
      this.bound && !this.settled && this.current() && this.control;
    return {
      cancelRun: Boolean(active),
      steerActiveRun: Boolean(active && this.control?.turnId),
      originalExternalSessionVerified: false,
      accountVerified: false,
    };
  }
  private async controlAction(
    approval: NativeBuiltinActionApproval,
    operation: Operation,
    draft?: string,
  ): Promise<NativeBuiltinActionReceipt> {
    const control = this.control;
    requireScope(
      this.bound && !this.settled && this.current() && control,
      "builtin-native-run-handle-required",
    );
    requireScope(
      approval.approved === true &&
        approval.operation === operation &&
        refKey(approval.ref) === refKey(this.grant.turn.ref) &&
        approval.runId === this.grant.turn.runId &&
        Number.isFinite(approval.expiresAt) &&
        approval.expiresAt > this.clock() &&
        approval.expiresAt - this.clock() <= 120_000 &&
        !this.usedControls.has(harnessId(approval.requestId)) &&
        this.usedControls.size < 64,
      "builtin-native-control-approval-invalid",
    );
    if (operation === "steerActiveRun") {
      requireScope(
        control.turnId &&
          approval.expectedTurnId === control.turnId &&
          typeof draft === "string" &&
          draft.trim() &&
          new TextEncoder().encode(draft).length <= 4096,
        "builtin-native-control-draft-invalid",
      );
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(draft),
      );
      const digest = Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      requireScope(
        approval.draftSha256 === digest,
        "builtin-native-control-draft-invalid",
      );
    } else
      requireScope(
        approval.expectedTurnId === undefined &&
          approval.draftSha256 === undefined,
        "builtin-native-control-approval-invalid",
      );
    await this.verifyCheckout();
    requireScope(
      this.control === control &&
        !this.settled &&
        this.current() &&
        approval.expiresAt > this.clock() &&
        !this.usedControls.has(approval.requestId),
      "builtin-native-run-handle-required",
    );
    this.usedControls.add(approval.requestId);
    // Native re-verifies current owned generation/checkout and displays its
    // own explicit operation confirmation; the renderer boolean is not sent.
    const receipt = await invoke<{
      handle: string;
      kind: string;
      state: string;
    }>("agent_native_run_control", {
      handle: control.handle,
      action:
        operation === "cancelRun"
          ? { kind: "cancel" }
          : { kind: "steer", expectedTurnId: control.turnId, draft },
    });
    requireScope(
      receipt?.handle === control.handle &&
        receipt.kind === (operation === "cancelRun" ? "cancel" : "steer") &&
        receipt.state ===
          (operation === "cancelRun" ? "signalled" : "acknowledged"),
      "builtin-native-control-receipt-invalid",
    );
    // A cancel signal can race actual native terminal/retirement; never mark
    // a run cancelled here. Return the exact signal receipt even if its run
    // retired immediately after the native lock was released.
    if (operation === "cancelRun") {
      if (this.control === control) this.control = null;
    } else {
      await this.verifyCheckout();
      requireScope(
        this.control === control && !this.settled && this.current(),
        "builtin-native-run-handle-required",
      );
    }
    return {
      ref: canonicalHarnessRef(approval.ref),
      runId: approval.runId,
      requestId: approval.requestId,
      operation,
      state: operation === "cancelRun" ? "signalled" : "acknowledged",
    };
  }
  async cancel(
    approval: NativeBuiltinActionApproval,
  ): Promise<NativeBuiltinActionReceipt> {
    return this.controlAction(approval, "cancelRun");
  }
  async steer(
    approval: NativeBuiltinActionApproval,
    draft: string,
  ): Promise<NativeBuiltinActionReceipt> {
    return this.controlAction(approval, "steerActiveRun", draft);
  }
}
