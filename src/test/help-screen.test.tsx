import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HelpScreen } from "@/features/help/HelpScreen";
import { useAiEnabled } from "@/lib/settings/queries";

vi.mock("@/lib/settings/queries", async (original) => ({
  ...(await original<typeof import("@/lib/settings/queries")>()),
  useAiEnabled: vi.fn(),
}));

vi.mock("@/features/help/content", () => ({
  GUIDE_SECTIONS: [
    {
      id: "getting-started",
      label: "Getting started",
      body: "# Welcome\nRead the guide. {{ai}}Private AI hint{{/ai}}",
    },
    {
      id: "changes",
      label: "Changes",
      body: "# Repository changes\nReview syntax highlighting.",
    },
    {
      id: "worktrees",
      label: "Worktrees",
      body: "# Worktree cleanup\nRemove abandoned checkouts.",
    },
    {
      id: "agent",
      ai: true,
      label: "Agent",
      body: "# Agent session\nPrivate AI hint.",
    },
  ],
}));

function renderGuide() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <HelpScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.mocked(useAiEnabled).mockReturnValue(true));

describe("Help workspace", () => {
  it("groups topics, searches article content and restores navigation when cleared", async () => {
    const user = userEvent.setup();
    renderGuide();
    const rail = screen.getByRole("navigation", { name: "Guide sections" });
    expect(within(rail).getByText("Repository workflow")).toBeVisible();
    const search = screen.getByRole("searchbox", { name: "Search help" });
    await user.type(search, "abandoned");
    expect(
      screen.getByRole("heading", { name: "Worktree cleanup" }),
    ).toBeVisible();
    expect(within(rail).queryByRole("button", { name: "Changes" })).toBeNull();
    await user.clear(search);
    await user.click(within(rail).getByRole("button", { name: "Changes" }));
    expect(
      screen.getByRole("heading", { name: "Repository changes" }),
    ).toBeVisible();
    expect(
      within(rail).getByRole("button", { name: "Changes" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("does not expose hidden AI passages or whole AI sections in search", async () => {
    vi.mocked(useAiEnabled).mockReturnValue(false);
    const user = userEvent.setup();
    renderGuide();
    const search = screen.getByRole("searchbox");
    await user.type(search, "Private AI hint");
    expect(
      screen.getByRole("heading", { name: "No matching help topics" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Agent" })).toBeNull();
    await user.keyboard("{Escape}");
    expect(search).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Welcome" })).toBeVisible();
  });
});
