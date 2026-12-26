import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { PrLoadingFrame } from "@/features/pulls/PrLoadingFrame";
import type { PrSection } from "@/lib/pulls/pr-section";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

const tabs = ["Conversation", "Commits", "Changes", "Review"].map((label) => (
  <Button key={label} disabled>
    {label}
  </Button>
));

function mount(section: PrSection, collapsed = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffFileListCollapsed: collapsed,
  });
  return render(
    <QueryClientProvider client={client}>
      <PrLoadingFrame
        number={42}
        noun="merge request"
        mark="!"
        section={section}
        tabs={tabs}
        showComposer
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
      top: 0,
      left: 0,
      right: 1200,
      bottom: 800,
      toJSON: () => ({}),
    }),
  );
});
afterEach(() => vi.restoreAllMocks());

describe("workspace loading geometry", () => {
  it.each(["conversation", "commits", "files", "review"] as const)(
    "uses the requested %s shape with no fake data or write controls",
    (section) => {
      const view = mount(section);
      expect(
        screen.getByRole("navigation", { name: "Review sections" }),
      ).toBeVisible();
      expect(screen.getByRole("status")).toHaveTextContent(
        "Loading this merge request",
      );
      const body = view.container.querySelector(
        `[data-review-loading-section="${section}"]`,
      )!;
      expect(body.closest('[aria-busy="true"]')).toBeInTheDocument();
      expect(
        body.querySelector(
          "button,input,textarea,[role=button],[data-slot=badge]",
        ),
      ).toBeNull();
      expect(body).not.toHaveTextContent(
        /Open|Draft|Merge|Checkout|Pipeline passed/i,
      );
      expect(
        body.querySelectorAll("[data-slot=skeleton]").length,
      ).toBeGreaterThan(3);
      if (section === "files") {
        expect(
          body.querySelector("[data-loading-file-rail]"),
        ).toBeInTheDocument();
        expect(body.querySelector(".ge-loading-code")).toBeInTheDocument();
        expect(body.querySelector(".ge-loading-code")).not.toHaveTextContent(
          /\+|-/,
        );
      }
    },
  );

  it("does not allocate a second rail when the saved file sidebar is collapsed", () => {
    const view = mount("files", true);
    expect(view.container.querySelector("[data-loading-file-rail]")).toBeNull();
    expect(
      view.container.querySelector("[data-loading-rail-collapsed]"),
    ).toBeInTheDocument();
    expect(
      view.container.querySelector("main.review-workbench-diff"),
    ).toBeVisible();
  });
});
