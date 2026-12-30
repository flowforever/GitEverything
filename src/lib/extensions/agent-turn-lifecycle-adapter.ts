import {
  appendTranscriptText,
  appendTranscriptTool,
  ensureTranscriptText,
  type ReviewEvent,
  type TranscriptSegment,
} from "@/lib/ai/agent";
import { terminalErrorMessage } from "@/lib/ai/terminal-error";

/** Fixed host-owned presentation contribution. Only already-correlated native
 * callbacks from the existing Core stores reach this projection. No wire
 * parser, provider identity, capability grant, process or plugin callback. */
export const AGENT_TURN_LIFECYCLE_ID = "ge.agent-turn-lifecycle" as const;
export const AGENT_TURN_LIFECYCLE_CONTRIBUTION = Object.freeze({
  id: AGENT_TURN_LIFECYCLE_ID,
  contributes: Object.freeze([
    "agent.session.transcript",
    "mr.chat.transcript",
  ] as const),
  authority: "host-existing-scoped-native-callback" as const,
  externalExecutionAuthorized: false as const,
});

interface TurnPresentation {
  narration: string;
  segments?: TranscriptSegment[];
}
interface PresentationPatch {
  narration?: string;
  segments?: TranscriptSegment[];
  statusText?: string;
  status?: "done" | "error";
  error?: string | null;
  costUsd?: number | null;
}

/** A shared exact projection for ordinary progress. The caller owns selected
 * turn and lifecycle; a result never writes another session or calls a tool. */
function progress(
  turn: TurnPresentation,
  event: ReviewEvent,
): PresentationPatch | null {
  switch (event.kind) {
    case "delta":
      return {
        narration: turn.narration + event.text,
        segments: appendTranscriptText(turn.segments ?? [], event.text),
        statusText: "",
      };
    case "tool":
      return {
        segments: appendTranscriptTool(
          turn.segments ?? [],
          event.tool,
          event.target,
        ),
        statusText: "",
      };
    case "status":
      return { statusText: event.text };
    default:
      return null;
  }
}

/** Worktree Session successful provider terminal does not mean the user-visible
 * turn is complete: existing Core still creates its requested Git checkpoint.
 * Retain streamed text when present, as before. */
function session(
  turn: TurnPresentation,
  event: ReviewEvent,
): PresentationPatch | null {
  const patch = progress(turn, event);
  if (patch) return patch;
  if (event.kind === "error")
    return {
      status: "error",
      error: event.message,
      statusText: "",
      ...(event.partialText?.trim() && !turn.narration
        ? {
            narration: event.partialText,
            segments: appendTranscriptText(
              turn.segments ?? [],
              event.partialText,
            ),
          }
        : {}),
    };
  if (event.kind === "done")
    return {
      costUsd: event.costUsd,
      statusText: "",
      ...(event.text && !turn.narration && !event.isError
        ? {
            narration: event.text,
            segments: appendTranscriptText(turn.segments ?? [], event.text),
          }
        : {}),
      ...(event.isError
        ? {
            status: "error",
            error: terminalErrorMessage(
              event.text,
              "The agent reported an error.",
            ),
          }
        : {}),
    };
  return null;
}

/** MR Chat has no Session checkpoint commit. Its successful terminal carries
 * authoritative full text, with streaming narration as fallback; error reason
 * is not assistant narration. Preserve its exact existing completion policy. */
function mrChat(
  turn: TurnPresentation,
  event: ReviewEvent,
): PresentationPatch | null {
  const patch = progress(turn, event);
  if (patch) return patch;
  if (event.kind === "done") {
    const text = event.isError ? turn.narration : event.text || turn.narration;
    return {
      status: event.isError ? "error" : "done",
      narration: text,
      segments: ensureTranscriptText(turn.segments ?? [], text),
      costUsd: event.costUsd,
      error: event.isError ? terminalErrorMessage(event.text) : null,
      statusText: "",
    };
  }
  if (event.kind === "error") {
    const text = event.partialText || turn.narration;
    return {
      status: "error",
      error: event.message,
      narration: text,
      segments: ensureTranscriptText(turn.segments ?? [], text),
      statusText: "",
    };
  }
  return null;
}

const contribution = Object.freeze({ session, mrChat });
export const hostAgentTurnLifecycle = Object.freeze({
  resolve(id: string) {
    if (id !== AGENT_TURN_LIFECYCLE_ID)
      throw new Error("Unsupported host agent turn lifecycle contribution");
    return contribution;
  },
});
