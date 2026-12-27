import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/markdown";
import { PrConversationDescription } from "@/features/pulls/PrConversationDescription";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn(async () => true) }));
vi.mock("@/lib/diagnostics", async (original) => ({
  ...(await original<typeof import("@/lib/diagnostics")>()),
  recordDiagnostic: vi.fn(),
}));

describe("Conversation description", () => {
  it("keeps untrusted MR description script form event and unsafe authorities inert without opening or dispatching actions", () => {
    const body = [
      "Synthetic untrusted description",
      '<script>document.body.dataset.executed="yes"</script>',
      '<form action="https://untrusted.invalid/"><input name="secret"><button>Submit</button></form>',
      '<iframe src="https://untrusted.invalid/"></iframe>',
      "<span onclick=\"document.body.dataset.executed='yes'\">Inline event</span>",
      "[Unsafe script](javascript:alert(1))",
      "[Unsafe scheme](data:text/html,test)",
      "[Unsafe authority](//untrusted.invalid/path)",
      "[Unsafe encoded authority](%2F%2Funtrusted.invalid/path)",
    ].join("\n\n");
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(settingsKeys.settings, {
      ...DEFAULT_SETTINGS,
      fetchLinkPreviews: false,
    });
    const unexpectedAction = vi.fn();
    const openBefore = vi.mocked(openUrl).mock.calls.length;
    const view = render(
      <QueryClientProvider client={client}>
        <PrConversationDescription
          body={body}
          actions={
            <button type="button" onClick={unexpectedAction}>
              Description actions
            </button>
          }
        >
          <Markdown compactImages>{body}</Markdown>
        </PrConversationDescription>
      </QueryClientProvider>,
    );
    const section = screen.getByRole("region", { name: "Description" });
    expect(
      section.querySelector("script,form,iframe,map,area,[onclick]"),
    ).toBeNull();
    for (const label of [
      "Unsafe script",
      "Unsafe scheme",
      "Unsafe authority",
      "Unsafe encoded authority",
      "Inline event",
    ]) {
      const node = within(section).getByText(label);
      fireEvent.click(node);
    }
    expect(document.body.dataset.executed).toBeUndefined();
    expect(vi.mocked(openUrl).mock.calls).toHaveLength(openBefore);
    expect(unexpectedAction).not.toHaveBeenCalled();
    expect(
      within(section).getByText("Synthetic untrusted description"),
    ).toBeVisible();
    view.unmount();
    client.clear();
  });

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
  it("copies exact Description Markdown including link and image when collapsed and expanded", async () => {
    const body =
      "## Summary\n\n[Build docs](https://docs.example.invalid/build)\n\n![Synthetic shot](https://images.example.invalid/large.png)\n\n```tsx\nconst ready = true;\n```";
    const user = userEvent.setup();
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
    const region = screen.getByRole("region", { name: "Description" });
    const copy = () =>
      within(region).getByRole("button", { name: "Copy description Markdown" });
    vi.mocked(copyText).mockClear();
    expect(
      within(region).getByRole("link", { name: "Build docs" }),
    ).toHaveAttribute("href", "https://docs.example.invalid/build");
    await user.click(copy());
    expect(copyText).toHaveBeenLastCalledWith(body, "Markdown copied");
    await user.click(
      within(region).getByRole("button", { name: "Collapse description" }),
    );
    expect(
      within(region).queryByRole("link", { name: "Build docs" }),
    ).toBeNull();
    await user.click(copy());
    expect(copyText).toHaveBeenCalledTimes(2);
    expect(copyText).toHaveBeenLastCalledWith(body, "Markdown copied");
    await user.click(
      within(region).getByRole("button", { name: "Expand description" }),
    );
    expect(
      within(region).getByRole("link", { name: "Build docs" }),
    ).toHaveAttribute("href", "https://docs.example.invalid/build");
  });
  it("opens a loaded large Conversation image by keyboard with dimensions and toggles fit and actual view", async () => {
    const body =
      "![Synthetic large image](https://images.example.invalid/large.png)";
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PrConversationDescription body={body} actions={null}>
          <Markdown compactImages>{body}</Markdown>
        </PrConversationDescription>
      </QueryClientProvider>,
    );
    const region = screen.getByRole("region", { name: "Description" });
    const image = within(region).getByAltText(
      "Synthetic large image",
    ) as HTMLImageElement;
    Object.defineProperties(image, {
      naturalWidth: { value: 1600 },
      naturalHeight: { value: 900 },
      currentSrc: { value: "https://images.example.invalid/large.png" },
    });
    fireEvent.load(image);
    await waitFor(() =>
      expect(image).toHaveAttribute(
        "aria-label",
        "View image: Synthetic large image",
      ),
    );
    image.focus();
    await user.keyboard("{Enter}");
    const viewer = await screen.findByRole("dialog", {
      name: "Synthetic large image",
    });
    expect(within(viewer).getByText("1600 × 900")).toBeVisible();
    const shown = within(viewer).getByAltText("Synthetic large image");
    expect(shown).toHaveClass("max-w-[96vw]");
    await user.click(
      within(viewer).getAllByRole("button", { name: "Zoom to 100%" })[1],
    );
    expect(shown).toHaveClass("max-w-none", "max-h-none");
    await user.click(
      within(viewer).getAllByRole("button", { name: "Fit to window" })[1],
    );
    expect(shown).toHaveClass("max-w-[96vw]");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Synthetic large image" }),
      ).toBeNull(),
    );
    expect(within(region).getByAltText("Synthetic large image")).toBe(image);
  });
});
