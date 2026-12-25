import { act, render, waitFor } from "@testing-library/react";
import { type ReactNode, useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type PersistentReviewSearch,
  PersistentReviewSearchHighlights,
} from "@/features/diff/PersistentReviewSearchHighlights";
import {
  type DiffFindScope,
  registerFindSource,
} from "@/features/diff/text-search";
import PrSourceEditor from "@/features/pulls/PrSourceEditor";

Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
const highlights = new Map<string, Set<Range>>();
const scroll = vi.fn();
beforeEach(() => {
  highlights.clear();
  vi.stubGlobal("Highlight", class extends Set<Range> {});
  vi.stubGlobal("CSS", { ...globalThis.CSS, highlights });
  HTMLElement.prototype.scrollIntoView = scroll;
  scroll.mockClear();
});
afterEach(() => vi.unstubAllGlobals());
const first = { id: 1, query: "needle", matchCase: false };
const second = { id: 2, query: "token", matchCase: false };

function Fixture({
  searches,
  scope,
  children,
}: {
  searches: PersistentReviewSearch[];
  scope: DiffFindScope;
  children: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  return (
    <>
      <PersistentReviewSearchHighlights
        contentRef={host}
        scope={scope}
        searches={searches}
      />
      <div ref={host}>{children}</div>
    </>
  );
}
function painted() {
  return [...(highlights.get("gd-diff-find") ?? [])].map((range) =>
    range.toString(),
  );
}

it("keeps minimized terms highlighted across Review pages and removes only the closed instance", async () => {
  const view = render(
    <Fixture scope="review" searches={[first, second]}>
      <p>needle TOKEN</p>
    </Fixture>,
  );
  expect(painted()).toEqual(["needle", "TOKEN"]);
  view.rerender(
    <Fixture scope="diff" searches={[first, second]}>
      <span className="diff-line-content-raw">Needle token</span>
    </Fixture>,
  );
  await waitFor(() => expect(painted()).toEqual(["Needle", "token"]));
  view.rerender(
    <Fixture scope="diff" searches={[second]}>
      <pre data-find-source>token needle token</pre>
    </Fixture>,
  );
  expect(painted()).toEqual(["token", "token"]);
  view.rerender(
    <Fixture scope="source" searches={[]}>
      <pre data-find-source>token needle</pre>
    </Fixture>,
  );
  expect(painted()).toEqual([]);
  expect(scroll).not.toHaveBeenCalled();
});

it("repaints lazy source changes and paints registered virtual source without revealing matches", async () => {
  const view = render(
    <Fixture scope="diff" searches={[first, second]}>
      <div data-testid="editor" />
    </Fixture>,
  );
  const editor = view.getByTestId("editor");
  const mark = vi.fn();
  const reveal = vi.fn();
  const unregister = registerFindSource(editor, {
    text: "needle token needle",
    reveal,
    highlight: mark,
  });
  try {
    await waitFor(() =>
      expect(mark).toHaveBeenLastCalledWith([
        { from: 0, to: 6, active: false },
        { from: 7, to: 12, active: false },
        { from: 13, to: 19, active: false },
      ]),
    );
    expect(reveal).not.toHaveBeenCalled();
    view.rerender(
      <Fixture scope="diff" searches={[second]}>
        <div data-testid="editor" />
      </Fixture>,
    );
    expect(mark).toHaveBeenLastCalledWith([{ from: 7, to: 12, active: false }]);
    expect(reveal).not.toHaveBeenCalled();
    await act(async () => unregister());
  } finally {
    view.unmount();
  }
});

it("renders all passive matches for the real virtual source editor and clears them independently", async () => {
  const text =
    "const needle = token; // needle\n" + "empty line\n".repeat(2300);
  function Source({ searches }: { searches: PersistentReviewSearch[] }) {
    return (
      <Fixture scope="diff" searches={searches}>
        <PrSourceEditor
          path="src/unchanged.ts"
          text={text}
          importLinks={false}
          isDark={false}
          onReady={() => undefined}
        />
      </Fixture>
    );
  }
  const view = render(<Source searches={[first, second]} />);
  await waitFor(() =>
    expect(
      view.container.querySelectorAll(".gd-file-find-editor-match"),
    ).toHaveLength(3),
  );
  view.rerender(<Source searches={[second]} />);
  await waitFor(() =>
    expect(
      view.container.querySelectorAll(".gd-file-find-editor-match"),
    ).toHaveLength(1),
  );
  expect(
    view.container.querySelector(".gd-file-find-editor-match"),
  ).toHaveTextContent("token");
  view.rerender(<Source searches={[]} />);
  await waitFor(() =>
    expect(
      view.container.querySelectorAll(".gd-file-find-editor-match"),
    ).toHaveLength(0),
  );
  expect(scroll).not.toHaveBeenCalled();
});

it("highlights both rendered diff and isolated source without counting source text twice", async () => {
  const view = render(
    <Fixture scope="diff" searches={[first]}>
      <span className="diff-line-content-raw">needle</span>
      <section data-find-isolated>
        <pre data-find-source>needle other</pre>
      </section>
    </Fixture>,
  );
  expect(painted()).toEqual(["needle", "needle"]);
  view.rerender(
    <Fixture scope="diff" searches={[first]}>
      <div inert>
        <span className="diff-line-content-raw">needle</span>
      </div>
      <section data-find-isolated>
        <pre data-find-source>needle other</pre>
      </section>
    </Fixture>,
  );
  await waitFor(() => expect(painted()).toEqual(["needle"]));
  expect(scroll).not.toHaveBeenCalled();
});
