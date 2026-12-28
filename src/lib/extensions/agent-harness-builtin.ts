import { repoIdentityUnmemoized } from "@/lib/git/repo-identity";
import { invoke } from "@/lib/tauri/invoke";
import {
  canonicalHarnessScope,
  type HarnessCapability,
  HarnessProtocolError,
  type HarnessScope,
  harnessId,
  harnessRelativePath,
  scopeKey,
} from "./agent-harness-contract";

/** These adapters expose *existing Hook metadata*, not external provider
 * sessions/RPC, tokens or user-account proof. Legacy UI remains unchanged. */
export type BuiltinHookProvider = "codex" | "claude";
const HOOK_CAPABILITIES: readonly HarnessCapability[] = ["editActivity"];
export function hookAdapterDescriptor(provider: BuiltinHookProvider) {
  if (provider !== "codex" && provider !== "claude")
    throw new HarnessProtocolError("unsupported-hook-provider");
  return {
    adapterId: "builtin." + provider + "-hook",
    accountIdentity: "unverified-local-hook" as const,
    supported: [...HOOK_CAPABILITIES],
    unsupported: [
      "discoverExternalSessions",
      "startSession",
      "openExistingSession",
      "readExistingSession",
      "reconnectSession",
      "subscribeEvents",
      "sendMessage",
      "steerActiveRun",
      "queueFollowUp",
      "cancelRun",
      "review",
      "skills",
      "usage",
      "subAgentUsage",
    ] as HarnessCapability[],
    source: "existing-native-hook-metadata" as const,
  };
}
/** Host-only grant, from the currently selected verified repository and explicit
 * user approval. Checkout/common-dir are not given to third-party adapters.
 * isCurrent is a host-owned authorization check, reevaluated across awaits. */
export interface BuiltinHookReadGrant {
  provider: BuiltinHookProvider;
  scope: HarnessScope;
  checkoutPath: string;
  commonGitDir: string;
  consent: boolean;
  expiresAt: number;
  isCurrent: (scope: HarnessScope) => boolean;
}
type Status = "pending" | "reported" | "observed" | "uncertain" | "ended";
export interface HookObservedSession {
  sessionId: string;
  lastSeenAt: number;
  signal: "pending-reported" | "history-only";
  usage: "unknown";
  /** Not a verified native session that can receive messages or be resumed. */
  originalSessionVerified: false;
  files: {
    path: string;
    status: Status;
    timestamp: number;
    gitConfirmed: boolean;
  }[];
}
export interface HookSnapshot {
  scope: HarnessScope;
  provider: BuiltinHookProvider;
  outcome: "observed-metadata" | "scope-disabled";
  capability: ReturnType<typeof hookAdapterDescriptor>;
  sessions: HookObservedSession[];
}
function guard(ok: unknown, code: string): asserts ok {
  if (!ok) throw new HarnessProtocolError(code);
}
function live(grant: BuiltinHookReadGrant, now: number) {
  guard(
    grant.consent === true &&
      Number.isFinite(grant.expiresAt) &&
      grant.expiresAt > now &&
      grant.isCurrent(grant.scope),
    "hook-consent-required",
  );
  canonicalHarnessScope(grant.scope);
  const descriptor = hookAdapterDescriptor(grant.provider);
  guard(
    grant.scope.adapterId === descriptor.adapterId &&
      grant.scope.accountId === descriptor.accountIdentity,
    "hook-identity-mismatch",
  );
  guard(
    grant.checkoutPath.length > 0 &&
      grant.commonGitDir.length > 0 &&
      grant.checkoutPath !== grant.commonGitDir,
    "hook-checkout-unverified",
  );
}
function object(value: unknown): Record<string, unknown> {
  guard(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "invalid-hook-record",
  );
  return value as Record<string, unknown>;
}
const hookStatuses: readonly Status[] = [
  "pending",
  "reported",
  "observed",
  "uncertain",
  "ended",
];
const MAX_HOOK_EVENTS = 4096;
/** Normalize actual native agent_progress_read snapshot without synthesizing
 * run IDs, monotonic event sequences, cost or terminal outcomes. Foreign
 * provider events from the same backend response are excluded; selected
 * provider events must carry the exact canonical checkout from the Host. */
export function normalizeBuiltinHookSnapshot(
  grant: BuiltinHookReadGrant,
  input: unknown,
  gitChanged: ReadonlySet<string>,
  now = Date.now(),
): HookSnapshot {
  live(grant, now);
  const wire = object(input);
  guard(
    typeof wire.scopeEnabled === "boolean" &&
      Array.isArray(wire.events) &&
      wire.events.length <= MAX_HOOK_EVENTS,
    "invalid-hook-snapshot",
  );
  const result: HookSnapshot = {
    scope: canonicalHarnessScope(grant.scope),
    provider: grant.provider,
    outcome: wire.scopeEnabled ? "observed-metadata" : "scope-disabled",
    capability: hookAdapterDescriptor(grant.provider),
    sessions: [],
  };
  if (!wire.scopeEnabled) {
    guard(wire.events.length === 0, "disabled-hook-scope-has-events");
    return result;
  }
  const bySession = new Map<string, HookObservedSession>();
  const byTool = new Map<string, string>();
  for (const item of wire.events) {
    const event = object(item);
    guard(
      event.provider === "codex" || event.provider === "claude",
      "unknown-hook-provider",
    );
    if (event.provider !== grant.provider) continue;
    guard(event.worktreePath === grant.checkoutPath, "foreign-hook-checkout");
    const sessionId = harnessId(event.sessionId),
      toolId = harnessId(event.toolUseId);
    guard(
      typeof event.timestamp === "number" &&
        Number.isSafeInteger(event.timestamp) &&
        event.timestamp >= 0,
      "invalid-hook-time",
    );
    guard(
      hookStatuses.includes(event.status as Status) &&
        Array.isArray(event.paths) &&
        event.paths.length <= 256,
      "invalid-hook-event",
    );
    const status = event.status as Status,
      timestamp = event.timestamp;
    const paths = event.paths.map(harnessRelativePath);
    const key = JSON.stringify([sessionId, toolId]);
    const signature = JSON.stringify([status, timestamp, paths]);
    const prior = byTool.get(key);
    guard(
      prior === undefined || prior === signature,
      "ambiguous-hook-tool-event",
    );
    if (prior !== undefined) continue;
    byTool.set(key, signature);
    const session: HookObservedSession = bySession.get(sessionId) ?? {
      sessionId,
      lastSeenAt: timestamp,
      signal: "history-only",
      usage: "unknown",
      originalSessionVerified: false,
      files: [],
    };
    session.lastSeenAt = Math.max(session.lastSeenAt, timestamp);
    if (status === "pending") session.signal = "pending-reported";
    if (status !== "ended")
      for (const path of paths)
        session.files.push({
          path,
          status,
          timestamp,
          gitConfirmed: gitChanged.has(path),
        });
    bySession.set(sessionId, session);
  }
  result.sessions = [...bySession.values()].sort(
    (a, b) => b.lastSeenAt - a.lastSeenAt,
  );
  return result;
}
/** Real production read-only native API, reached only by an explicit preview
 * caller. No polling/on-start, no process launch or raw provider history.
 * Re-resolve repository identity before and after native Hook read; an identity
 * fallback or revoked/changed generation discards the entire result. */
export async function readBuiltinHookSnapshot(
  grant: BuiltinHookReadGrant,
  gitChanged: ReadonlySet<string>,
): Promise<HookSnapshot> {
  live(grant, Date.now());
  const confirmedPaths = new Set(gitChanged);
  const requested = grant.checkoutPath,
    common = grant.commonGitDir,
    key = scopeKey(grant.scope);
  const verify = async () => {
    live(grant, Date.now());
    const identity = await repoIdentityUnmemoized(requested);
    live(grant, Date.now());
    guard(
      identity === common &&
        identity !== requested &&
        requested === grant.checkoutPath &&
        common === grant.commonGitDir &&
        key === scopeKey(grant.scope),
      "hook-repo-identity-changed",
    );
  };
  await verify();
  const raw = await invoke<unknown>("agent_progress_read", {
    repoPath: requested,
  });
  await verify();
  return normalizeBuiltinHookSnapshot(grant, raw, confirmedPaths);
}
type KnownHarness = "codex" | "claude" | "opencode" | "pi" | "custom";
/** Discoverability is honest: existing built-ins can only read hook metadata
 * through this preview; neither OpenCode nor Pi is certified by offline fixtures. */
export function previewHarnessAvailability(kind: KnownHarness) {
  if (kind === "codex" || kind === "claude")
    return {
      kind,
      status: "read-only-hook-metadata" as const,
      descriptor: hookAdapterDescriptor(kind),
    };
  if (kind !== "opencode" && kind !== "pi" && kind !== "custom")
    throw new HarnessProtocolError("unsupported-harness-provider");
  return {
    kind,
    status: "not-integrated-or-version-verified" as const,
    supported: [] as HarnessCapability[],
  };
}
