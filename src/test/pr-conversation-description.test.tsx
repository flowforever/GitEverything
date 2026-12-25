import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/markdown";
import { PrConversationDescription } from "@/features/pulls/PrConversationDescription";
import { recordDiagnostic } from "@/lib/diagnostics";

vi.mock("@/lib/diagnostics", async (original) => ({
  ...(await original<typeof import("@/lib/diagnostics")>()),
  recordDiagnostic: vi.fn(),
}));

describe("Conversation description", () => {
  it("collapses the full-width description without hiding its toolbar or losing selection", () => {
    const body = "## Summary\n\nReview context";
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PrConversationDescription
          body={body}
          actions={<button type="button">Description actions</button>}
        >
          <Markdown compactImages>{body}</Markdown>
        </PrConversationDescription>
      </QueryClientProvider>,
    );
    const section = screen.getByRole("region", { name: "Description" });
    const collapse = within(section).getByRole("button", {
      name: "Collapse description",
    });
    expect(collapse).toHaveAttribute("aria-expanded", "true");
    expect(within(section).getByText("Review context")).toBeVisible();
    expect(
      section.querySelector("[data-conversation-image-preview]"),
    ).toBeVisible();
    collapse.focus();
    fireEvent.click(collapse);
    const expand = within(section).getByRole("button", {
      name: "Expand description",
    });
    expect(expand).toHaveFocus();
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(within(section).queryByText("Review context")).toBeNull();
    expect(
      within(section).getByRole("button", { name: "Description actions" }),
    ).toBeVisible();
    expect(
      within(section).getByRole("button", {
        name: "Copy description Markdown",
      }),
    ).toBeVisible();
    fireEvent.click(expand);
    expect(within(section).getByText("Review context")).toBeVisible();
    expect(recordDiagnostic).toHaveBeenCalledWith(
      "conversation_description_collapse_started",
    );
    expect(recordDiagnostic).toHaveBeenCalledWith(
      "conversation_description_expand_started",
    );
    expect(recordDiagnostic).toHaveBeenCalledWith(
      "conversation_description_toggled",
    );
  });
});
