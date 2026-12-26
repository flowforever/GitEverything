import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ReviewQuickRun } from "@/features/pulls/ReviewQuickRun";
import { streamAi } from "@/lib/ai/stream";
import { SAVED_REVIEW_PROMPTS_KEY } from "@/lib/pulls/review-workbench";

vi.mock("@/lib/ai/stream", () => ({
  streamAi: vi.fn(async (opts) => opts.setText("AI-generated checklist")),
}));
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  readAgentCommands: vi.fn(async () => [
    {
      kind: "skill",
      name: "code-review",
      scope: "project",
      description: "Review changes",
      prompt: "",
      argumentHint: "",
    },
    {
      kind: "command",
      name: "unsafe-command",
      scope: "global",
      description: "A command (not a skill)",
      prompt: "",
      argumentHint: "",
    },
  ]),
}));
const ctx = {
  title: "Review auth boundaries",
  body: "",
  commitSubjects: [],
  repoPath: "/fixture",
  lens: "origin" as const,
  headSha: "a".repeat(40),
  comparisonKey: "fixture-comparison",
  loadDiff: async () => ({ text: "", truncated: false, files: [] }),
};
describe("review Quick Run", () => {
  it("runs only a deliberately selected discovered skill; suggestions are local/editable", async () => {
    localStorage.removeItem(SAVED_REVIEW_PROMPTS_KEY);
    const onRun = vi.fn();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <ReviewQuickRun
            context={ctx}
            promptAi={{
              provider: "codex-cli",
              model: "fixture",
              ollamaBaseUrl: "",
              openaiCompatibleBaseUrl: "",
            }}
            agent="codex"
            ready
            busy={false}
            onRun={onRun}
            prRef="42"
            advanced={false}
            onAdvanced={() => undefined}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    const skill = await screen.findByText("code-review");
    expect(streamAi).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Generate prompt with AI" }),
    );
    const editable = await screen.findByDisplayValue("AI-generated checklist");
    expect(editable).toBeTruthy();
    expect(streamAi).toHaveBeenCalledWith(
      expect.objectContaining({ headSha: ctx.headSha, strictReviewHead: true }),
    );
    expect(onRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "From this MR" }));
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.queryByText("unsafe-command")).toBeNull();
    fireEvent.click(
      within(skill.closest(".review-center-row")!).getByRole("button", {
        name: "Run",
      }),
    );
    expect(onRun).toHaveBeenCalledWith({
      kind: "skill",
      name: "code-review",
      text: "code-review",
      scope: "project",
    });
    fireEvent.click(screen.getByRole("button", { name: "From this MR" }));
    expect(onRun).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /^Edit$/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Review focus" }), {
      target: { value: "My edited checklist" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(localStorage.getItem(SAVED_REVIEW_PROMPTS_KEY)).toContain(
      "My edited checklist",
    );
    expect(onRun).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
    expect(onRun).toHaveBeenLastCalledWith({
      kind: "prompt",
      name: "MR review",
      text: "My edited checklist",
    });
    localStorage.clear();
  });
});
