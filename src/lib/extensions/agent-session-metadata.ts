import { type AgentKind, isAgentKind } from "./agent-provider-adapter";

/** Existing Core-owned session presentation only. This is not an installed
 * plugin contribution registry, a native session broker, or IPC. */
export const AGENT_SESSION_METADATA_ID = "ge.agent-session-metadata" as const;

export type SessionStatusKind =
  | "working"
  | "error"
  | "review"
  | "idle"
  | "kept";

export interface ExistingCoreSessionFacts {
  provider: AgentKind | null;
  running: boolean;
  kept: boolean;
  lastTurnFailed: boolean;
  hasCheckpointChanges: boolean;
}

export interface ExistingCoreSessionMetadata {
  readonly provider: AgentKind | null;
  readonly status: Readonly<{ kind: SessionStatusKind; label: string }>;
  readonly source: "existing-core-ui-record";
  readonly scope: "host-presentation-only";
  /** UI state is not verified native run or provider account evidence. */
  readonly providerAccountVerified: false;
  readonly checkoutIdentityVerified: false;
  readonly generationVerified: false;
  readonly nativeActivityVerified: false;
  readonly pluginContextAuthorized: false;
  readonly sessionAttachAuthorized: false;
  readonly executionAuthorized: false;
}

const status = (
  facts: ExistingCoreSessionFacts,
): ExistingCoreSessionMetadata["status"] => {
  // Keep the existing sidebar and canvas precedence including benign Cancel.
  if (facts.running) return { kind: "working", label: "Working…" };
  if (facts.kept) return { kind: "kept", label: "Kept" };
  if (facts.lastTurnFailed) return { kind: "error", label: "Failed" };
  if (facts.hasCheckpointChanges)
    return { kind: "review", label: "Ready to review" };
  return { kind: "idle", label: "No changes yet" };
};

function project(facts: ExistingCoreSessionFacts): ExistingCoreSessionMetadata {
  return Object.freeze({
    provider: isAgentKind(facts.provider) ? facts.provider : null,
    status: Object.freeze(status(facts)),
    source: "existing-core-ui-record",
    scope: "host-presentation-only",
    providerAccountVerified: false,
    checkoutIdentityVerified: false,
    generationVerified: false,
    nativeActivityVerified: false,
    pluginContextAuthorized: false,
    sessionAttachAuthorized: false,
    executionAuthorized: false,
  });
}

const contribution = Object.freeze({
  project,
  // Persisted session headers and native resume IDs are not authoritative
  // account/checkout/transport/generation grants. No fallback to legacy IPC.
  pluginContext: Object.freeze({
    available: false as const,
    reason: "native-session-context-grant-unavailable" as const,
  }),
});

export const hostAgentSessionMetadata = Object.freeze({
  resolve(id: string) {
    if (id !== AGENT_SESSION_METADATA_ID)
      throw new Error("Unsupported host agent session metadata contribution");
    return contribution;
  },
});
