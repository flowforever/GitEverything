import type { HarnessCapability } from "./agent-harness-contract";

/** Published interface mappings are design inputs, not detected, negotiated,
 * or tested capabilities of an installed provider. No actual endpoint or
 * command is invoked here. A version-pinned broker must verify identity and
 * terminal events before advertising any capability. */
export interface DocumentedHarnessOperation {
  capability: HarnessCapability;
  interface: string;
  boundary: string;
}
export interface DocumentedHarnessMapping {
  provider: "opencode" | "pi";
  documentation: string[];
  /** Frontend preview supports no actual provider operations through this
   * mapping until version-specific host transport and parity tests are ready. */
  supported: readonly HarnessCapability[];
  candidates: readonly DocumentedHarnessOperation[];
  unavailable: readonly { capability: HarnessCapability; reason: string }[];
}
const opencode: DocumentedHarnessMapping = {
  provider: "opencode",
  documentation: [
    "https://opencode.ai/docs/build/api",
    "https://opencode.ai/docs/build/sdk/",
  ],
  supported: [],
  candidates: [
    {
      capability: "discoverExternalSessions",
      interface: "session list / active sessions + session.get",
      boundary:
        "Only a selected authenticated server's verified project/location and session identity; no local process/log scan.",
    },
    {
      capability: "startSession",
      interface: "sessions.create({location:{directory}})",
      boundary:
        "Core must resolve and authorize canonical checkout; no automatic creation during reconnect.",
    },
    {
      capability: "readExistingSession",
      interface: "GET /api/session/{sessionID} + message reads",
      boundary:
        "Exact server connection/account/project/session and scoped data grant; no other directory.",
    },
    {
      capability: "subscribeEvents",
      interface: "events.subscribe()",
      boundary:
        "Detach observer without stopping runner; independently correlate session and execution.",
    },
    {
      capability: "reconnectSession",
      interface: "experimental.session.log (exclusive cursor, follow)",
      boundary:
        "Experimental API; re-read the same verified session and resynchronize before continuing, not a new session.",
    },
    {
      capability: "sendMessage",
      interface: "POST /api/session/{sessionID}/prompt",
      boundary:
        "Acknowledgement indicates queue acceptance. Use execution events/wait and message read to verify completion, not response alone.",
    },
    {
      capability: "cancelRun",
      interface: "POST /api/session/{sessionID}/interrupt",
      boundary:
        "Same running server/session and no automatic resume. Verify actual terminal event; interrupted=false is not cancellation success.",
    },
    {
      capability: "skills",
      interface: "experimental.session.skill",
      boundary:
        "Activation endpoint alone does not certify skill discovery or GitEverything review parity.",
    },
  ],
  unavailable: [
    {
      capability: "openExistingSession",
      reason:
        "No verified external original-session UI launch/attach in an installed version.",
    },
    {
      capability: "editActivity",
      reason:
        "File/tool evidence must be normalized against exact Worktree and independent Core Git diff; no inferred Editing.",
    },
    {
      capability: "steerActiveRun",
      reason:
        "Exact active-run steering semantics not verified by this mapping.",
    },
    {
      capability: "queueFollowUp",
      reason: "Do not infer run ordering from generic prompt queue response.",
    },
    {
      capability: "review",
      reason:
        "Core review capability/profile and exact immutable comparison require separate integration.",
    },
    {
      capability: "usage",
      reason:
        "No verified per-request/attempt field mapping from an installed version.",
    },
    {
      capability: "subAgentUsage",
      reason: "No verified attribution for individual subagents.",
    },
  ],
};
const pi: DocumentedHarnessMapping = {
  provider: "pi",
  documentation: [
    "https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md",
    "https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc-commands.md",
  ],
  supported: [],
  candidates: [
    {
      capability: "startSession",
      interface: "Host-owned pi RPC mode / new_session",
      boundary:
        "Version-pinned approved executable, explicit local isolation; no arbitrary user arguments or provider launch yet.",
    },
    {
      capability: "readExistingSession",
      interface: "get_state + get_messages",
      boundary:
        "Verify current RPC process sessionId and exact checkout; result cannot authorize another session file.",
    },
    {
      capability: "subscribeEvents",
      interface: "RPC stdout session events",
      boundary:
        "Correlate response ids/run/session and retain trace; no claim of durable cursor without proof.",
    },
    {
      capability: "sendMessage",
      interface: "prompt",
      boundary:
        "Map disposition handled/queued/started without interpreting acceptance as completed work.",
    },
    {
      capability: "steerActiveRun",
      interface: "steer",
      boundary:
        "Only approved active session in owned process; queued/handled does not prove later delivery.",
    },
    {
      capability: "queueFollowUp",
      interface: "follow_up",
      boundary:
        "Follow-up queue is distinct from steering; do not silently start a new session.",
    },
    {
      capability: "cancelRun",
      interface: "abort",
      boundary:
        "Require the same host-bound session and terminal result. Pi agent_end can precede retry, compaction, steering or follow-up; agent_settled is the documented session-level settling boundary. An abort response alone is not terminal proof.",
    },
    {
      capability: "usage",
      interface: "get_session_stats",
      boundary:
        "Documented session totals are not per-request or subagent values; retain aggregate only until detailed mapping is verified.",
    },
    {
      capability: "skills",
      interface: "prompt skill expansion",
      boundary:
        "Expansion does not by itself provide authorized skill discovery or Quick Run parity.",
    },
  ],
  unavailable: [
    {
      capability: "discoverExternalSessions",
      reason:
        "RPC owns a subprocess; no verified discovery of another already-running process.",
    },
    {
      capability: "openExistingSession",
      reason:
        "switch_session loads an explicitly selected file into owned RPC process, not the original running external session.",
    },
    {
      capability: "reconnectSession",
      reason:
        "No proven independent transport reattach/cursor recovery after process exit.",
    },
    {
      capability: "editActivity",
      reason:
        "Adapter needs actual tool/file events plus independent Core Git observation.",
    },
    {
      capability: "review",
      reason: "No verified immutable MR/Review integration.",
    },
    {
      capability: "subAgentUsage",
      reason: "Aggregate session counters cannot identify main vs subagent.",
    },
  ],
};
export function documentedHarnessMapping(
  provider: "opencode" | "pi",
): DocumentedHarnessMapping {
  if (provider !== "opencode" && provider !== "pi")
    throw new Error("unsupported-documented-provider");
  return structuredClone(provider === "opencode" ? opencode : pi);
}

/** Source implementation status, not capability advertisement or a native grant. */
export function curatedLocalHarnessLifecycleStatus(
  provider: "opencode" | "pi",
) {
  if (provider !== "opencode" && provider !== "pi")
    throw new Error("unsupported-documented-provider");
  return Object.freeze({
    provider,
    hostSessionManager: "implemented-private" as const,
    ownerBoundProjection: "implemented-private" as const,
    localDeveloperLaunch:
      provider === "pi"
        ? ("fixed-recipe-awaiting-independent-native-launch-authority" as const)
        : ("attach-only-no-verified-isolated-startup" as const),
    productionAttachAvailable: false as const,
    productionLaunchAvailable: false as const,
    developerExecutionAuthorized: false as const,
  });
}
