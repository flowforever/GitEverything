import {
  type AgentSessionArgs,
  cancelAgentSession,
  runAgentSession,
} from "@/lib/ai/agent";
import {
  buildResearchDistillPrompt,
  buildResearchFollowUp,
  buildResearchPrompt,
} from "@/lib/ai/prompt";
import { readRepoInstructions } from "@/lib/git/api";
import { loadSettings } from "@/lib/settings/api";
import { repoNameFromPath } from "@/lib/stores/notifications";

/** Internal trusted research contribution, using only the existing Core
 * web-enabled read-only agent profile. Not a guest command/process API. */
export const RESEARCH_ID = "ge.research" as const;
export const RESEARCH_CONTRIBUTION = Object.freeze({
  id: RESEARCH_ID,
  authority: "host-web-enabled-read-only-research" as const,
  contributes: Object.freeze([
    "agent.research.brainstorm",
    "agent.research.deep",
    "agent.research.followUp",
    "agent.research.planBrief",
  ] as const),
});
type Depth = "brainstorm" | "deep";
type ResearchSession = Pick<
  AgentSessionArgs,
  "agent" | "model" | "effort" | "sessionId" | "nativeSessionId"
> & { repoPath: string };
type OnEvent = AgentSessionArgs["onEvent"];

function readOnlyArgs(run: ResearchSession) {
  // Copy only known host identity fields. No caller-supplied binPath, write
  // mode, isolation, steering, MCP, image, approval or harness observer option
  // crosses the adapter, even if a structural object carries extra keys.
  return {
    binPath: null,
    agent: run.agent,
    model: run.model,
    effort: run.effort,
    worktreePath: run.repoPath,
    sessionId: run.sessionId,
    nativeSessionId: run.nativeSessionId,
    readOnly: true,
    web: true,
    isolation: "worktree",
  } as const;
}

export const hostResearch = Object.freeze({
  resolve(id: string) {
    if (id !== RESEARCH_ID)
      throw new Error("Unsupported host Research contribution");
    return RESEARCH_CONTRIBUTION;
  },
  async initialPrompt(args: { repoPath: string; topic: string; depth: Depth }) {
    const [repoInstructions, settings] = await Promise.all([
      readRepoInstructions(args.repoPath).catch(() => null),
      loadSettings().catch(() => null),
    ]);
    return buildResearchPrompt({
      depth: args.depth,
      topic: args.topic,
      repoName: repoNameFromPath(args.repoPath),
      repoInstructions,
      globalInstructions: settings?.globalInstructions ?? "",
    });
  },
  followUpPrompt(args: { message: string; depth: Depth; switched: boolean }) {
    return buildResearchFollowUp(args);
  },
  runTurn(
    run: ResearchSession,
    systemPrompt: string,
    userPrompt: string,
    resume: boolean,
    onEvent: OnEvent,
  ) {
    return runAgentSession({
      ...readOnlyArgs(run),
      systemPrompt,
      userPrompt,
      resume,
      onEvent,
    });
  },
  distillPlanBrief(run: ResearchSession, onEvent: OnEvent) {
    // Claude is the legacy fork-capable route. Others must retain the existing
    // raw-report fallback rather than append a synthesis to the conversation.
    if (run.agent !== "claude") return Promise.resolve(null);
    return runAgentSession({
      ...readOnlyArgs(run),
      systemPrompt: "",
      userPrompt: buildResearchDistillPrompt(),
      resume: true,
      fork: true,
      onEvent,
    });
  },
  cancel(sessionId: string) {
    return cancelAgentSession(sessionId);
  },
});
