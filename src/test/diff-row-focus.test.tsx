import { DiffModeEnum, DiffView } from "@git-diff-view/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffColumns } from "@/components/diff-columns";
import { createDiffFile } from "@/features/diff/DiffSurface";
import { focusDiffChange, useDiffRowFocus } from "@/features/diff/row-focus";
import { PrChangesNav } from "@/features/pulls/PrChangesNav";

import { stubCanvas } from "./canvas-stub";

beforeEach(stubCanvas);
afterEach(() => vi.restoreAllMocks());

const raw = `diff --git a/fixture.ts b/fixture.ts
--- a/fixture.ts
+++ b/fixture.ts
@@ -1,6 +1,7 @@
 context
-old
+new
 context
-old 2
+new 2
+extra
 context
 context
`;

function Fixture({
  split = false,
  nav = false,
  wrap = true,
}: {
  split?: boolean;
  nav?: boolean;
  wrap?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  return (
    <>
      {nav && <PrChangesNav contentRef={host} disabled={false} standalone />}
      <button type="button">Outside</button>
      <div ref={host} tabIndex={0} data-testid="focus-test-scroll">
        <DiffColumns
          mode={split ? "split" : "unified"}
          focusIdentity="fixture.ts"
        >
          <DiffView
            diffFile={createDiffFile("fixture.ts", raw) ?? undefined}
            diffViewMode={split ? DiffModeEnum.Split : DiffModeEnum.Unified}
            diffViewWrap={wrap}
          />
        </DiffColumns>
      </div>
    </>
  );
}

const marker = (host: HTMLElement) =>
  host.querySelector<HTMLElement>("[data-gd-focus-kind]");
const range = (host: HTMLElement) => [
  ...host.querySelectorAll("[data-gd-focus-range]"),
];
const sign = (cell: Element | null) =>
  cell?.nextElementSibling
    ?.querySelector("[data-operator]")
    ?.getAttribute("data-operator");
const content = (cell: Element | null) => cell?.nextElementSibling?.textContent;
const rowFor = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll<HTMLElement>("tr.diff-line")].find((row) =>
    row.textContent?.includes(text),
  );

function setup(props?: { split?: boolean; nav?: boolean; wrap?: boolean }) {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Fixture {...props} />
    </QueryClientProvider>,
  );
  return screen.getByTestId("focus-test-scroll");
}

// Same actual row identities as the vendor's separate non-wrapping tables,
// with thousands of unchanged rows. The row-focus hook must not enumerate and
// sort them just to mark one changed line or restore a clicked line.
function SparseFocusFixture({ revision }: { revision: number }) {
  const host = useRef<HTMLDivElement>(null);
  useDiffRowFocus(host, "split", "same-file");
  return (
    <div ref={host} data-gd-diff-row-focus data-testid="sparse-focus">
      <div data-gd-diff-row-focus>
        <table>
          <tbody>
            <tr className="diff-line" data-line="1" data-state="diff">
              <td className="diff-line-new-num">
                <span data-line-num="1">1</span>
              </td>
              <td>
                <span className="diff-line-content-operator" data-operator="+">
                  +
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {(["old", "new"] as const).map((side) => (
        <table key={side}>
          <tbody key={revision}>
            {Array.from({ length: 1200 }, (_, index) => {
              const line = index + 1;
              const changed =
                side === "old" ? line === 700 : line === 400 || line === 401;
              return (
                <tr
                  key={line}
                  className="diff-line"
                  data-line={line}
                  data-state={changed ? "diff" : "plain"}
                >
                  <td className={`diff-line-${side}-num`}>
                    <span data-line-num={line}>{line}</span>
                  </td>
                  <td className={`diff-line-${side}-content`}>
                    <span
                      className="diff-line-content-operator"
                      data-operator={
                        changed ? (side === "old" ? "-" : "+") : undefined
                      }
                    >
                      {changed ? (side === "old" ? "-" : "+") : " "}
                    </span>
                    {side} {line}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
    </div>
  );
}

describe("shared diff row focus", () => {
  it("opens at the first change without moving and keeps a unified multi-row stripe on its own run", async () => {
    const host = setup();
    await waitFor(() => expect(sign(marker(host))).toBe("-"));
    expect(content(marker(host))).toMatch(/old/);
    expect(marker(host)).not.toHaveAttribute("data-gd-focus-motion");
    expect(
      marker(host)?.querySelector("[role=tooltip]")?.textContent,
    ).toContain("SpaceNext changeShift+SpacePrevious change");
    expect(range(host)).toHaveLength(0);
    const second = rowFor(host, "old 2");
    if (!second) throw new Error("second change not rendered");
    focusDiffChange(second, true);
    await waitFor(() => expect(range(host)).toHaveLength(3));
    expect(range(host).map(sign)).toEqual(["-", "+", "+"]);
    expect(content(marker(host))).toMatch(/old 2/);
  });

  it("marks only one split side, and clicking the paired old code moves focus without extending a range", async () => {
    const host = setup({ split: true });
    await waitFor(() => expect(marker(host)).toHaveClass("diff-line-new-num"));
    const pair = rowFor(host, "old 2");
    if (!pair) throw new Error("split row not rendered");
    focusDiffChange(pair, true);
    await waitFor(() => expect(range(host)).toHaveLength(2));
    expect(
      range(host).every((cell) => cell.classList.contains("diff-line-new-num")),
    ).toBe(true);
    const oldCode = pair.querySelector(".diff-line-old-content");
    if (!oldCode) throw new Error("old code not rendered");
    fireEvent.click(oldCode);
    expect(marker(host)).toHaveClass("diff-line-old-num");
    expect(marker(host)).toHaveAttribute("data-gd-focus-kind", "click");
    expect(range(host)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Outside" }));
    expect(marker(host)).toHaveClass("diff-line-old-num");
  });

  it("keeps the paired change on the new side in the actual separate split tables", async () => {
    const host = setup({ split: true, wrap: false });
    await waitFor(() => expect(marker(host)).toHaveClass("diff-line-new-num"));
    const pair = rowFor(host, "old 2");
    if (!pair) throw new Error("split row not rendered");
    focusDiffChange(pair, true);
    await waitFor(() => expect(range(host)).toHaveLength(2));
    expect(content(marker(host))).toMatch(/new 2/);
    const oldCode = pair.querySelector(".diff-line-old-content");
    if (!oldCode) throw new Error("old code not rendered");
    fireEvent.click(oldCode);
    expect(marker(host)).toHaveClass("diff-line-old-num");
    expect(range(host)).toHaveLength(0);
  });

  it("restores an exact picked line and marks an earlier split change without a full row scan", async () => {
    const query = vi.spyOn(Element.prototype, "querySelectorAll");
    const view = render(<SparseFocusFixture revision={0} />);
    const host = screen.getByTestId("sparse-focus");
    await waitFor(() => expect(content(marker(host))).toMatch(/new 400/));
    expect(range(host)).toHaveLength(2);
    const last = host
      .querySelector(".diff-line-old-num [data-line-num='1200']")
      ?.closest("tr")
      ?.querySelector(".diff-line-old-content");
    if (!last) throw Error("last source row");
    fireEvent.click(last);
    expect(content(marker(host))).toMatch(/old 1200/);
    view.rerender(<SparseFocusFixture revision={1} />);
    await waitFor(() => expect(content(marker(host))).toMatch(/old 1200/));
    expect(marker(host)).toHaveAttribute("data-gd-focus-kind", "click");
    expect(range(host)).toHaveLength(0);
    // The old implementation calls this full-universe selector on every
    // refresh. Targeted line and changed-marker selectors remain allowed.
    expect(
      query.mock.calls.filter(
        ([selector]) => selector === "tr.diff-line[data-line]",
      ),
    ).toHaveLength(0);
  });

  it("focuses a visible single-side deletion boundary without scanning all diff rows", async () => {
    function BoundaryFixture() {
      const host = useRef<HTMLDivElement>(null);
      useDiffRowFocus(host, "split", "single-side");
      return (
        <div ref={host} data-gd-diff-row-focus data-testid="boundary-focus">
          <table>
            <tbody>
              <tr className="diff-line" data-line="2" data-state="plain">
                <td className="diff-line-new-num">
                  <span data-line-num="2">2</span>
                </td>
                <td className="diff-line-new-content">surviving source</td>
              </tr>
            </tbody>
          </table>
        </div>
      );
    }
    const query = vi.spyOn(Element.prototype, "querySelectorAll");
    render(<BoundaryFixture />);
    const host = screen.getByTestId("boundary-focus");
    expect(marker(host)).toBeNull();
    const row = host.querySelector("tr");
    if (!row) throw Error("missing surviving row");
    row.dataset.geBoundarySide = "new";
    await waitFor(() => expect(content(marker(host))).toBe("surviving source"));
    expect(
      query.mock.calls.filter(
        ([selector]) => selector === "tr.diff-line[data-line]",
      ),
    ).toHaveLength(0);
  });

  it("starts Space navigation after the already focused first change, and the arrow returns to it", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    try {
      const host = setup({ nav: true });
      await waitFor(() => expect(content(marker(host))).toMatch(/old/));
      fireEvent.keyDown(host, { key: " " });
      await waitFor(() => expect(content(marker(host))).toMatch(/old 2/));
      fireEvent.click(screen.getByRole("button", { name: "Previous change" }));
      await waitFor(() => expect(content(marker(host))).not.toMatch(/old 2/));
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
});
