import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StatusIndicator, sessionStatus } from "@/features/sessions/status";
import type { AgentSession } from "@/features/sessions/store";
import {
  AGENT_SESSION_METADATA_ID,
  hostAgentSessionMetadata,
} from "@/lib/extensions/agent-session-metadata";

const calls = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: calls.invoke }));
const host = hostAgentSessionMetadata.resolve(AGENT_SESSION_METADATA_ID);

function fixture(
  agent: AgentSession["agent"],
  override: Partial<AgentSession> = {},
): AgentSession {
  return {
    id: "private-host-id",
    repoPath: "/private/repo",
    worktreePath: "/private/worktree",
    branch: "private-branch",
    base: "base",
    headHash: "base",
    claudeSessionId: "private-claude",
    nativeSessionId: "private-native-resume",
    model: "private-model",
    effort: "",
    isolation: "worktree",
    agent,
    mcpServers: ["private-mcp"],
    running: false,
    kept: false,
    turns: [],
    ...override,
  };
}
const failed = {
  prompt: "private prompt",
  narration: "private narration",
  status: "error",
  error: "private error",
} as AgentSession["turns"][number];

describe("host-owned neutral agent session display metadata", () => {
  it.each(["codex", "opencode", "claude", "copilot"] as const)(
    "keeps the actual Core display vocabulary and precedence for %s",
    (agent) => {
      expect(sessionStatus(fixture(agent))).toEqual({
        kind: "idle",
        label: "No changes yet",
      });
      expect(sessionStatus(fixture(agent, { headHash: "changed" }))).toEqual({
        kind: "review",
        label: "Ready to review",
      });
      expect(
        sessionStatus(fixture(agent, { headHash: "changed", turns: [failed] })),
      ).toEqual({ kind: "error", label: "Failed" });
      expect(
        sessionStatus(
          fixture(agent, {
            headHash: "changed",
            turns: [{ ...failed, error: "Cancelled." }],
          }),
        ),
      ).toEqual({ kind: "review", label: "Ready to review" });
      expect(
        sessionStatus(fixture(agent, { kept: true, turns: [failed] })),
      ).toEqual({ kind: "kept", label: "Kept" });
      expect(
        sessionStatus(
          fixture(agent, { running: true, kept: true, turns: [failed] }),
        ),
      ).toEqual({ kind: "working", label: "Working…" });
    },
  );
  it("runs the actual production indicator for Codex and OpenCode with no raw transcript exposure or invocation", () => {
    const { rerender } = render(
      <StatusIndicator session={fixture("codex", { headHash: "changed" })} />,
    );
    expect(screen.getByText("Ready to review")).toBeVisible();
    rerender(
      <StatusIndicator session={fixture("opencode", { turns: [failed] })} />,
    );
    expect(screen.getByText("Failed")).toBeVisible();
    expect(screen.queryByText("private error")).not.toBeInTheDocument();
    expect(calls.invoke).not.toHaveBeenCalled();
  });
  it("projects only fixed metadata and denies plugin context, native activity, attachment and execution", () => {
    const facts = {
      provider: "opencode" as const,
      running: true,
      kept: false,
      lastTurnFailed: false,
      hasCheckpointChanges: false,
      rawTranscript: "PRIVATE",
      nativeSessionId: "PRIVATE",
      accountId: "forged",
      generation: "forged",
    };
    const projected = host.project(facts);
    expect(projected).toEqual({
      provider: "opencode",
      status: { kind: "working", label: "Working…" },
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
    expect(JSON.stringify(projected)).not.toMatch(/PRIVATE|forged/);
    expect(Object.isFrozen(projected)).toBe(true);
    expect(Object.isFrozen(projected.status)).toBe(true);
    expect(host.pluginContext).toEqual({
      available: false,
      reason: "native-session-context-grant-unavailable",
    });
    expect(
      host.project({ ...facts, provider: "pi" as never }).provider,
    ).toBeNull();
    expect(() => hostAgentSessionMetadata.resolve("ge.third-party")).toThrow();
    expect(() => hostAgentSessionMetadata.resolve("__proto__")).toThrow();
    expect(calls.invoke).not.toHaveBeenCalled();
  });
});
