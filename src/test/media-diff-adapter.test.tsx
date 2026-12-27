import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffPaneHold } from "@/features/diff/diff-pane-hold";
import {
  ImageComparisonPanes,
  ImagePanes,
  SvgViewToggle,
} from "@/features/diff/ImageDiff";
import { PrDiffImage } from "@/features/pulls/PrDiffImage";
import {
  hostMediaDiff,
  MEDIA_DIFF_CONTRIBUTION,
  MEDIA_DIFF_ID,
} from "@/lib/extensions/media-diff-adapter";
import { type FileBytes, gitFileBase64 } from "@/lib/git/api";
import { gitPrSnapshotComparison } from "@/lib/git/api/pr-snapshot";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitFileBase64: vi.fn(),
}));
vi.mock("@/lib/git/api/pr-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitPrSnapshotComparison: vi.fn(),
}));
const media = hostMediaDiff.resolve(MEDIA_DIFF_ID);
const png = (base64 = "iVBORw0KGgo="): FileBytes => ({
  base64,
  mime: "image/png",
  tooLarge: false,
  size: 8,
});
const svg: FileBytes = {
  base64: btoa(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>neverRun()</script><rect width="1" height="1"/></svg>',
  ),
  mime: null,
  tooLarge: false,
  size: 100,
};
const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const clients: QueryClient[] = [];
function client() {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(c);
  return c;
}
const release = () => undefined;
const reportSettled = () => release;
beforeEach(() => {
  vi.mocked(gitFileBase64).mockReset();
  vi.mocked(gitPrSnapshotComparison).mockReset();
});
afterEach(() => {
  cleanup();
  for (const c of clients.splice(0)) c.clear();
});
describe("fixed media Diff host contribution", () => {
  it("closed contribution and existing local vs verified MIME/absence/refusal plans", () => {
    expect(MEDIA_DIFF_CONTRIBUTION.id).toBe("ge.diff.media");
    expect(MEDIA_DIFF_CONTRIBUTION.contributes).toEqual([
      "diff.media.compare",
      "diff.svg.toolbar",
    ]);
    expect(() =>
      hostMediaDiff.resolve("external.renderer" as typeof MEDIA_DIFF_ID),
    ).toThrow();
    expect(media.pathMime("renamed.JPEG")).toBe("image/jpeg");
    expect(media.pathMime("file.unknown")).toBeNull();
    expect(media.pathMime("file.constructor")).toBeNull();
    expect(media.isSvgPath("side.SVG")).toBe(true);
    expect(media.sidePlan({ bytes: null }, "old.svg", true)).toEqual({
      kind: "absent",
    });
    expect(media.sidePlan({ pending: true }, "a.png", false)).toEqual({
      kind: "pending",
    });
    expect(media.sidePlan({ error: "readFailed" }, "a.png", false)).toEqual({
      kind: "error",
      error: "readFailed",
    });
    expect(
      media.sidePlan({ bytes: { ...png(), tooLarge: true } }, "a.png", false),
    ).toEqual({ kind: "refused", bytes: 8 });
    expect(media.sidePlan({ bytes: png() }, "renamed.svg", true)).toMatchObject(
      { kind: "image", mime: "image/png" },
    );
    expect(media.sidePlan({ bytes: svg }, "valid.svg", true)).toMatchObject({
      kind: "image",
      mime: "image/svg+xml",
    });
    expect(
      media.sidePlan(
        { bytes: { ...svg, base64: btoa("not SVG") } },
        "wrong.svg",
        true,
      ),
    ).toMatchObject({ kind: "error", error: "notImage" });
    // Existing byte-bound local BMP/ICO are not added to the strict MR policy.
    expect(
      media.sidePlan({ bytes: { ...png(), mime: null } }, "legacy.bmp", false),
    ).toMatchObject({ kind: "image", mime: "image/bmp" });
    expect(
      media.sidePlan({ bytes: { ...png(), mime: null } }, "legacy.ico", false),
    ).toMatchObject({ kind: "image", mime: "image/x-icon" });
    expect(
      media.sidePlan({ bytes: { ...png(), mime: null } }, "legacy.ico", true),
    ).toMatchObject({ kind: "error", error: "notImage" });
    expect(
      media.sidePlan(
        { bytes: { ...png(), mime: "text/html" } },
        "a.png",
        false,
      ),
    ).toMatchObject({ kind: "error", error: "notImage" });
    expect(
      media.sidePlan({ bytes: { ...png(), mime: "text/html" } }, "a.png", true),
    ).toMatchObject({ kind: "error", error: "notImage" });
  });
  it("selection scope guards stale identity, disabled and held; actual SVG toggle preserves composer and blocks held", () => {
    const scope = ["repo", "old.svg", "new.svg", "rev-A", "rev-B"];
    const action = { scope, interactive: true, enabled: true };
    expect(
      media.currentAction(action, {
        ...action,
        scope: [...scope.slice(0, -1), "rev-C"],
      }),
    ).toBe(false);
    expect(media.currentAction(action, { ...action, interactive: false })).toBe(
      false,
    );
    expect(media.currentAction(action, { ...action, enabled: false })).toBe(
      false,
    );
    const change = vi.fn();
    const hold = (interactive: boolean, disabled = false) => (
      <DiffPaneHold.Provider
        value={{
          interactive,
          phase: interactive ? "shown" : "held",
          reportSettled,
        }}
      >
        <SvgViewToggle
          image={false}
          scope={scope}
          onChange={change}
          disabled={disabled}
          protectComposer
        />
      </DiffPaneHold.Provider>
    );
    const ui = render(hold(true));
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
    const composer = document.createElement("div");
    composer.dataset.diffLineWidget = "layout";
    document.body.append(composer);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Image" }));
      expect(change).toHaveBeenCalledTimes(1);
    } finally {
      composer.remove();
    }
    ui.rerender(hold(false));
    expect(screen.getByRole("button", { name: "Text" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Image" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    ui.rerender(hold(true, true));
    expect(screen.getByRole("button", { name: "Image" })).toBeDisabled();
    expect(change).toHaveBeenCalledTimes(1);
  });
  it("local lazy mounted pair keeps exact rename old and index/new revisions and fixed inert image display", async () => {
    vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev) =>
      rev === "HEAD" ? png() : svg,
    );
    const c = client();
    const ui = render(
      <QueryClientProvider client={c}>
        <div>Other file</div>
      </QueryClientProvider>,
    );
    expect(gitFileBase64).not.toHaveBeenCalled();
    ui.rerender(
      <QueryClientProvider client={c}>
        <ImagePanes
          repoPath="/repo"
          filePath="new.svg"
          oldPath="old.png"
          revs={{ old: "HEAD", new: ":0" }}
        />
      </QueryClientProvider>,
    );
    const before = await screen.findByAltText("Old");
    expect(before).toHaveAttribute("src", "data:image/png;base64,iVBORw0KGgo=");
    expect(screen.getByAltText("New")).toHaveAttribute(
      "src",
      `data:image/svg+xml;base64,${svg.base64}`,
    );
    const reads = vi
      .mocked(gitFileBase64)
      .mock.calls.map((args) => args.slice(0, 3));
    expect(reads).toEqual([
      ["/repo", "HEAD", "old.png"],
      ["/repo", ":0", "new.svg"],
    ]);
    expect(
      ui.container.querySelector(
        "iframe, object, script, svg:not([aria-hidden=true])",
      ),
    ).toBeNull();
  });
  it("verified MR pair preserves exact requested head/base/path and rejects mismatched head rather than fallback", async () => {
    const c = client();
    const read = vi.mocked(gitPrSnapshotComparison);
    read.mockResolvedValueOnce({
      baseSha: BASE,
      headSha: HEAD,
      oldPath: "old.png",
      newPath: "new.svg",
      before: png(),
      after: svg,
      patch: null,
    });
    const ui = render(
      <QueryClientProvider client={c}>
        <PrDiffImage
          repoPath="/repo"
          number={7}
          headSha={HEAD}
          path="new.svg"
          lens="origin"
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByAltText("Old")).toHaveAttribute(
      "src",
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(screen.getByAltText("New")).toHaveAttribute(
      "src",
      `data:image/svg+xml;base64,${svg.base64}`,
    );
    expect(read).toHaveBeenCalledExactlyOnceWith(
      "/repo",
      7,
      HEAD,
      "new.svg",
      "origin",
    );
    const other = "c".repeat(40);
    read.mockResolvedValueOnce({
      baseSha: BASE,
      headSha: HEAD,
      oldPath: "old.png",
      newPath: "new.svg",
      before: png(),
      after: svg,
      patch: null,
    });
    ui.rerender(
      <QueryClientProvider client={c}>
        <PrDiffImage
          repoPath="/repo"
          number={7}
          headSha={other}
          path="new.svg"
          lens="origin"
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Image preview unavailable")).toBeVisible();
    expect(screen.queryByAltText("Old")).toBeNull();
    expect(screen.queryByAltText("New")).toBeNull();
    expect(read).toHaveBeenLastCalledWith(
      "/repo",
      7,
      other,
      "new.svg",
      "origin",
    );
    expect(gitFileBase64).not.toHaveBeenCalled();
  });
  it("same-file changed bytes replace only the changed side, clear fullscreen and old measurements", async () => {
    const renderPair = (current: FileBytes, interactive = true) => (
      <DiffPaneHold.Provider
        value={{
          interactive,
          phase: interactive ? "shown" : "held",
          reportSettled,
        }}
      >
        <ImageComparisonPanes
          id="same-exact-path-and-revs"
          oldPath="same.png"
          filePath="same.png"
          oldRead={{ bytes: png() }}
          newRead={{ bytes: current }}
        />
      </DiffPaneHold.Provider>
    );
    const ui = render(renderPair(png("QUJD")));
    const old = screen.getByAltText("Old"),
      before = screen.getByAltText("New");
    Object.defineProperty(old, "naturalWidth", { value: 23 });
    Object.defineProperty(old, "naturalHeight", { value: 18 });
    fireEvent.load(old);
    Object.defineProperty(before, "naturalWidth", { value: 99 });
    Object.defineProperty(before, "naturalHeight", { value: 88 });
    fireEvent.load(before);
    expect(screen.getByText(/99 × 88/)).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "View New image fullscreen" }),
    );
    expect(await screen.findByRole("dialog")).toBeVisible();
    ui.rerender(renderPair(png("REVG")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByAltText("Old")).toBe(old);
    expect(screen.getByText(/23 × 18/)).toBeVisible();
    expect(screen.getByAltText("New")).not.toBe(before);
    expect(screen.getByAltText("New")).toHaveAttribute(
      "src",
      "data:image/png;base64,REVG",
    );
    expect(screen.queryByText(/99 × 88/)).toBeNull();
    ui.rerender(renderPair(png("REVG"), false));
    expect(
      screen.getByRole("button", { name: "View New image fullscreen" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "View New image fullscreen" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("retry of one failed side retains the measured sibling and held retry cannot read", () => {
    const retry = vi.fn();
    const pair = (pending: boolean, interactive: boolean) => (
      <DiffPaneHold.Provider
        value={{
          interactive,
          phase: interactive ? "shown" : "held",
          reportSettled,
        }}
      >
        <ImageComparisonPanes
          id="retry-same"
          oldPath="old.png"
          filePath="new.png"
          oldRead={pending ? { pending: true } : { error: "readFailed" }}
          newRead={{ bytes: png() }}
          retryOld={retry}
        />
      </DiffPaneHold.Provider>
    );
    const ui = render(pair(false, true));
    const good = screen.getByAltText("New");
    Object.defineProperty(good, "naturalWidth", { value: 23 });
    Object.defineProperty(good, "naturalHeight", { value: 18 });
    fireEvent.load(good);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
    ui.rerender(pair(true, true));
    expect(screen.getByAltText("New")).toBe(good);
    expect(screen.getByText(/23 × 18/)).toBeVisible();
    ui.rerender(pair(false, false));
    expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText("New")).toBe(good);
  });
});
