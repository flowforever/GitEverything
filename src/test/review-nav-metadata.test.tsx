import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewNavMetadata } from "@/features/pulls/ReviewNavMetadata";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn(async () => true) }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));

const SOURCE = "feature/a-very-long-source-branch-name-for-a-synthetic-project";
const TARGET = "release/main";

describe("Review toolbar metadata", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("preserves full branch names for tooltips and copy, while source takes the shrinkable slot", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ReviewNavMetadata author="@reviewer" source={SOURCE} target={TARGET} />,
    );
    expect(screen.getByTitle(`Copy branch name ${SOURCE}`)).toHaveTextContent(
      SOURCE,
    );
    expect(screen.getByTitle(`Copy branch name ${TARGET}`)).toHaveTextContent(
      TARGET,
    );
    const author = screen.getByTitle("@reviewer");
    expect(author).toHaveClass("review-workbench-nav-author");
    const source = container.querySelector(
      ".review-workbench-nav-branch-source",
    );
    const target = container.querySelector(
      ".review-workbench-nav-branch-target",
    );
    expect(source).toBe(screen.getByTitle(`Copy branch name ${SOURCE}`));
    expect(target).toBe(screen.getByTitle(`Copy branch name ${TARGET}`));
    await user.click(
      screen.getByRole("button", { name: "Copy source branch name" }),
    );
    expect(copyText).toHaveBeenCalledWith(SOURCE, "Copied");
    await user.click(
      screen.getByRole("button", { name: "Copy target branch name" }),
    );
    expect(copyText).toHaveBeenCalledWith(TARGET, "Copied");
  });

  it("uses only the two branch labels as copy buttons and supports keyboard copying", async () => {
    const user = userEvent.setup();
    render(
      <ReviewNavMetadata author="@reviewer" source={SOURCE} target={TARGET} />,
    );
    const source = screen.getByRole("button", {
      name: "Copy source branch name",
    });
    const target = screen.getByRole("button", {
      name: "Copy target branch name",
    });
    expect(screen.getAllByRole("button")).toEqual([source, target]);
    expect(source).toHaveTextContent(SOURCE);
    expect(target).toHaveTextContent(TARGET);
    expect(source).toHaveAccessibleDescription(SOURCE);
    expect(target).toHaveAccessibleDescription(TARGET);
    expect(source.querySelector("svg")).toBeNull();
    expect(target.querySelector("svg")).toBeNull();
    await user.tab();
    expect(source).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(target).toHaveFocus();
    await user.keyboard(" ");
    expect(copyText).toHaveBeenNthCalledWith(1, SOURCE, "Copied");
    expect(copyText).toHaveBeenNthCalledWith(2, TARGET, "Copied");
    expect(recordDiagnostic).toHaveBeenCalledWith(
      "review_nav_branch_copy_succeeded",
    );
  });

  it("records clipboard failure without fabricating success and omits empty branch actions", async () => {
    const user = userEvent.setup();
    vi.mocked(copyText).mockResolvedValueOnce(false);
    render(<ReviewNavMetadata source="" target={TARGET} />);
    expect(
      screen.queryByRole("button", { name: "Copy source branch name" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Copy target branch name" }),
    );
    expect(copyText).toHaveBeenCalledWith(TARGET, "Copied");
    expect(recordDiagnostic).toHaveBeenCalledWith(
      "review_nav_branch_copy_failed",
    );
    expect(recordDiagnostic).not.toHaveBeenCalledWith(
      "review_nav_branch_copy_succeeded",
    );
  });

  it("discloses full metadata and both copy actions in narrow allocated space, then restores inline", async () => {
    const observers: { callback: ResizeObserverCallback; node?: Element }[] =
      [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private entry: { callback: ResizeObserverCallback; node?: Element };
        constructor(callback: ResizeObserverCallback) {
          this.entry = { callback };
          observers.push(this.entry);
        }
        observe(node: Element) {
          this.entry.node = node;
        }
        disconnect() {
          this.entry.node = undefined;
        }
        unobserve() {
          /* not used by the width hook */
        }
      },
    );
    const user = userEvent.setup();
    const { container } = render(
      <nav>
        <ReviewNavMetadata author="@reviewer" source={SOURCE} target={TARGET} />
        <button type="button">Open locally</button>
      </nav>,
    );
    const slot = container.querySelector(".review-workbench-nav-meta")!;
    function resize(width: number) {
      act(() => {
        const observer = observers.find((entry) => entry.node === slot)!;
        observer.callback(
          [
            {
              target: slot,
              borderBoxSize: [{ inlineSize: width, blockSize: 28 }],
              contentRect: { width },
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
      });
    }
    resize(100);
    const trigger = screen.getByRole("button", { name: "Author and branches" });
    expect(slot).toContainElement(trigger);
    expect(slot).toHaveAttribute("data-compact", "true");
    expect(
      screen.queryByRole("button", { name: "Copy source branch name" }),
    ).toBeNull();
    await user.click(trigger);
    const popup = await screen.findByRole("dialog", {
      name: "Author and branches",
    });
    expect(
      within(popup).getByTitle(`Copy branch name ${SOURCE}`),
    ).toHaveTextContent(SOURCE);
    expect(
      within(popup).getByTitle(`Copy branch name ${TARGET}`),
    ).toHaveTextContent(TARGET);
    expect(within(popup).getByTitle("@reviewer")).toHaveClass(
      "review-workbench-nav-author-full",
    );
    await user.click(
      within(popup).getByRole("button", { name: "Copy source branch name" }),
    );
    await user.click(
      within(popup).getByRole("button", { name: "Copy target branch name" }),
    );
    expect(copyText).toHaveBeenCalledWith(SOURCE, "Copied");
    expect(copyText).toHaveBeenCalledWith(TARGET, "Copied");
    await user.keyboard("{Escape}");
    resize(450);
    expect(slot).not.toHaveAttribute("data-compact");
    expect(slot).toContainElement(
      screen.getByRole("button", { name: "Copy source branch name" }),
    );
    expect(slot.nextElementSibling).toHaveTextContent("Open locally");
  });
});
