import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorState, EditorView } from "@uiw/react-codemirror";
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffPathControlsHost } from "@/features/diff/DiffPathRow";
import {
  type DiffFindHandle,
  DiffTextSearch,
} from "@/features/diff/DiffTextSearch";
import { DiffPaneHold } from "@/features/diff/diff-pane-hold";
import { PrSourceFile } from "@/features/pulls/PrSourceFile";
import type { FileBytes } from "@/lib/git/api";
import { gitPrSnapshotFile } from "@/lib/git/api/pr-snapshot";
import { prSnapshotFileOptions } from "@/lib/git/queries/pr-snapshot";

vi.mock("@/lib/git/api/pr-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitPrSnapshotFile: vi.fn(),
}));

const REPO = "/repos/demo";
const HEAD = "abcdef0123".repeat(4);
const NEXT_HEAD = "123456789a".repeat(4);
const PATH = "src/unchanged.ts";
const readFile = vi.mocked(gitPrSnapshotFile);

function fileBytes(content: string | Uint8Array, mime: string | null = null) {
  const bytes =
    typeof content === "string"
      ? Buffer.from(content, "utf8")
      : Buffer.from(content);
  return {
    base64: bytes.toString("base64"),
    mime,
    tooLarge: false,
    size: bytes.length,
  } satisfies FileBytes;
}

// jsdom has no Range layout; let the virtual editor schedule its normal reveal.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  onlineManager.setOnline(true);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  readFile.mockResolvedValue(fileBytes("export const answer = 42;\n"));
});
afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
});

type Props = ComponentProps<typeof PrSourceFile>;

const sourceRegion = () => screen.getByRole("region", { name: /^Source of / });

async function expectSource(content: string) {
  await waitFor(() => expect(sourceRegion()).toHaveTextContent(content));
}

function ReviewChangesSearch({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const find = useRef<DiffFindHandle>(null);
  return (
    <>
      <button type="button" onClick={() => find.current?.show()}>
        Find in review section
      </button>
      <DiffTextSearch ref={find} contentRef={content} />
      <div ref={content}>
        <span className="diff-line-content-raw">needle in a changed file</span>
        <div data-flow-current="false">
          <pre data-find-source>needle in another preview</pre>
        </div>
        {children}
      </div>
    </>
  );
}

function mountSource(overrides: Partial<Props> = {}, searchable = false) {
  const reportRead = vi.fn();
  const props: Props = {
    repoPath: REPO,
    headSha: HEAD,
    path: PATH,
    reportRead,
    ...overrides,
  };
  const gates = new Map<symbol, boolean>();
  const hold = {
    interactive: true,
    phase: "shown" as const,
    reportSettled(settled: boolean) {
      const gate = Symbol();
      gates.set(gate, settled);
      return () => {
        gates.delete(gate);
      };
    },
  };
  function PreviewHost({ children }: { children: ReactNode }) {
    const [host, setHost] = useState<HTMLDivElement | null>(null);
    return (
      <>
        <header data-review-file-header>
          <div ref={setHost} />
        </header>
        <DiffPathControlsHost value={host}>{children}</DiffPathControlsHost>
      </>
    );
  }
  const view = render(<PrSourceFile {...props} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <DiffPaneHold value={hold}>
          {searchable ? (
            <ReviewChangesSearch>{children}</ReviewChangesSearch>
          ) : props.hideHeading ? (
            <PreviewHost>{children}</PreviewHost>
          ) : (
            children
          )}
        </DiffPaneHold>
      </QueryClientProvider>
    ),
  });
  return {
    ...view,
    props,
    reportRead,
    settled: () => gates.size > 0 && [...gates.values()].every(Boolean),
  };
}

describe("read-only MR source", () => {
  it("shows source line numbers without polluting the selected source or find text", async () => {
    const text = "const first = 0;\n\nconst third = 0;";
    readFile.mockResolvedValueOnce(fileBytes(text));
    mountSource({}, true);
    await waitFor(() =>
      expect(sourceRegion().querySelector("pre")?.textContent).toBe(text),
    );
    const gutter = sourceRegion().querySelector("[data-source-line-numbers]");
    expect(gutter?.textContent).toBe("1\n2\n3");
    const pre = sourceRegion().querySelector("pre") as HTMLPreElement;
    pre.focus();
    expect(pre).toHaveFocus();
    fireEvent.keyDown(pre, { key: "ArrowRight" });
    expect(document.getSelection()?.focusOffset).toBe(1);

    expect(gutter).toHaveAttribute("aria-hidden", "true");
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Find in review section" }),
    );
    await user.type(screen.getByRole("searchbox"), "3");
    expect(await screen.findByText("No matches")).toBeVisible();
  });

  it("uses the existing Review find bar for an unchanged source file only", async () => {
    const user = userEvent.setup();
    readFile.mockResolvedValueOnce(fileBytes("const needle = 'needle';"));
    mountSource({}, true);
    await expectSource("const needle = 'needle';");
    await user.click(
      screen.getByRole("button", { name: "Find in review section" }),
    );
    await user.type(screen.getByRole("searchbox"), "needle");
    expect(await screen.findByText("1 of 2")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next match" }));
    expect(await screen.findByText("2 of 2")).toBeVisible();
  });

  it("does not return changed-file matches while an image preview is active", async () => {
    const user = userEvent.setup();
    readFile.mockResolvedValueOnce(fileBytes("image bytes", "image/png"));
    mountSource({ path: "diagram.png" }, true);
    await screen.findByRole("img", { name: "diagram.png at MR head" });
    await user.click(
      screen.getByRole("button", { name: "Find in review section" }),
    );
    await user.type(screen.getByRole("searchbox"), "needle");
    expect(await screen.findByText("No matches")).toBeVisible();
  });

  it("finds a match beyond the virtualized source viewport", async () => {
    const user = userEvent.setup();
    const text = "empty line\n".repeat(2300) + "needle at end";
    readFile.mockResolvedValueOnce(fileBytes(text));
    mountSource({}, true);
    await waitFor(() => {
      expect(
        sourceRegion().querySelector("[data-find-source-editor]"),
      ).not.toBeNull();
    });
    expect(sourceRegion()).not.toHaveTextContent("needle at end");
    await user.click(
      screen.getByRole("button", { name: "Find in review section" }),
    );
    await user.type(screen.getByRole("searchbox"), "needle");
    expect(await screen.findByText("1 of 1")).toBeVisible();
    const editor = sourceRegion().querySelector<HTMLElement>(".cm-editor");
    expect(editor && EditorView.findFromDOM(editor)?.state.doc.toString()).toBe(
      text,
    );
  });

  it.each([false, true])(
    "toggles unchanged Markdown using the same MR snapshot (embedded: %s)",
    async (hideHeading) => {
      const user = userEvent.setup();
      const path = "docs/README.md";
      readFile.mockResolvedValueOnce(
        fileBytes("# Review notes\n\n**Read this**"),
      );
      mountSource({ path, hideHeading, lens: "upstream" });
      const source = await screen.findByRole("button", { name: "Source" });
      expect(source).toHaveAttribute("aria-pressed", "false");
      expect(sourceRegion().querySelector("pre")).toBeNull();
      if (hideHeading)
        expect(source.closest("header")).toHaveAttribute(
          "data-review-file-header",
        );
      expect(
        await screen.findByRole("heading", { name: "Review notes" }),
      ).toBeVisible();
      expect(sourceRegion().querySelector("strong")).toHaveTextContent(
        "Read this",
      );
      expect(sourceRegion().querySelector("pre")).toBeNull();

      await user.click(source);
      expect(sourceRegion().querySelector("pre")).toHaveTextContent(
        "# Review notes",
      );
      await user.click(screen.getByRole("button", { name: "Preview" }));
      expect(
        await screen.findByRole("heading", { name: "Review notes" }),
      ).toBeVisible();
      expect(readFile).toHaveBeenCalledExactlyOnceWith(
        REPO,
        HEAD,
        path,
        "upstream",
      );
    },
  );

  it("reads the exact MR head snapshot and settles after source arrives", async () => {
    let resolveRead!: (value: FileBytes) => void;
    readFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );
    const view = mountSource({ lens: "upstream" });

    expect(screen.getByRole("group", { name: "File path" })).toHaveTextContent(
      PATH,
    );
    expect(screen.getByText("No MR changes")).toBeVisible();
    expect(view.settled()).toBe(false);
    expect(view.reportRead).toHaveBeenLastCalledWith({
      placeholder: false,
      loading: true,
    });
    expect(readFile).toHaveBeenCalledExactlyOnceWith(
      REPO,
      HEAD,
      PATH,
      "upstream",
    );

    await act(async () => {
      resolveRead(
        fileBytes('export const name = "<script>unsafe</script>";\n'),
      );
    });

    const source = screen.getByRole("region", { name: `Source of ${PATH}` });
    await waitFor(() => {
      expect(source).toHaveTextContent('export const name = "<script>');
      expect(view.settled()).toBe(true);
    });
    expect(source.querySelector(".hljs-keyword")).not.toBeNull();
    expect(source.querySelector("script")).toBeNull();
    expect(source.querySelector("textarea,[contenteditable=true]")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /comment|review|save/i }),
    ).toBeNull();
    expect(view.reportRead).toHaveBeenLastCalledWith({
      placeholder: false,
      loading: false,
    });
  });

  it("settles an uncached source offline and resumes the same lens on reconnect", async () => {
    onlineManager.setOnline(false);
    const view = mountSource({ lens: "upstream" });

    expect(
      screen.getByText(
        "You're offline — this file's source will load once you're back online.",
      ),
    ).toBeVisible();
    expect(view.reportRead).toHaveBeenLastCalledWith({
      placeholder: false,
      loading: false,
    });
    expect(view.settled()).toBe(true);
    expect(readFile).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();

    await act(async () => onlineManager.setOnline(true));
    await expectSource("export const answer");

    expect(readFile).toHaveBeenCalledExactlyOnceWith(
      REPO,
      HEAD,
      PATH,
      "upstream",
    );
    expect(view.settled()).toBe(true);
  });

  it("never shows another head's cached source while the next head is loading", async () => {
    const view = mountSource({ statusLabel: "MR changes unavailable" });
    await expectSource("export const answer");
    expect(screen.getByText("MR changes unavailable")).toBeVisible();
    let resolveRead!: (value: FileBytes) => void;
    readFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );

    view.rerender(<PrSourceFile {...view.props} headSha={NEXT_HEAD} />);

    expect(sourceRegion()).not.toHaveTextContent("export const answer");
    expect(view.settled()).toBe(false);
    expect(readFile).toHaveBeenLastCalledWith(REPO, NEXT_HEAD, PATH, "origin");
    await act(async () => {
      resolveRead(fileBytes("export const next = true;\n"));
    });
    await expectSource("export const next");
    expect(view.settled()).toBe(true);
  });

  it.each(["", "HEAD"])(
    "refuses the non-commit head %j without reading the working tree",
    (headSha) => {
      const view = mountSource({ headSha });

      expect(screen.getByText("MR head commit is unavailable.")).toBeVisible();
      expect(readFile).not.toHaveBeenCalled();
      expect(view.settled()).toBe(true);
      expect(view.reportRead).toHaveBeenLastCalledWith({
        placeholder: false,
        loading: false,
      });
    },
  );

  it.each([
    { data: fileBytes(""), message: "Empty file" },
    { data: null, message: "File not present at this MR head." },
  ])(
    "settles a terminal empty or missing source: $message",
    async ({ data, message }) => {
      readFile.mockResolvedValueOnce(data);
      const view = mountSource();

      expect(await screen.findByText(message)).toBeVisible();
      expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
      expect(view.settled()).toBe(true);
    },
  );

  it.each([
    { kind: "NUL", bytes: new Uint8Array([65, 0, 66]) },
    { kind: "invalid UTF-8", bytes: new Uint8Array([0xff, 0xfe, 0x41]) },
  ])("treats $kind bytes as binary despite a null MIME", async ({ bytes }) => {
    readFile.mockResolvedValueOnce(fileBytes(bytes));
    const view = mountSource();

    expect(
      await screen.findByText("Binary file — source preview unavailable."),
    ).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
    expect(view.settled()).toBe(true);
  });

  it("settles an oversized refusal without decoding its withheld bytes", async () => {
    readFile.mockResolvedValueOnce({
      base64: null,
      mime: "image/png",
      tooLarge: true,
      size: 20_000_001,
    });
    const view = mountSource();

    expect(await screen.findByText("File too large to preview")).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
    expect(view.settled()).toBe(true);
  });

  it("previews only a vetted raster MIME and waits for image decode before settling", async () => {
    const data = fileBytes(new Uint8Array([137, 80, 78, 71]), "image/png");
    readFile.mockResolvedValueOnce(data);
    const view = mountSource({ path: "assets/image.unknown" });

    const image = await screen.findByRole("img", {
      name: "assets/image.unknown at MR head",
    });
    expect(image).toHaveAttribute(
      "src",
      `data:image/png;base64,${data.base64}`,
    );
    expect(view.settled()).toBe(false);

    fireEvent.load(image);

    expect(view.settled()).toBe(true);
  });

  it("settles a failed image decode with an explicit refusal", async () => {
    readFile.mockResolvedValueOnce(
      fileBytes(new Uint8Array([137, 80, 78, 71]), "image/png"),
    );
    const view = mountSource();
    const image = await screen.findByRole("img");

    fireEvent.error(image);

    expect(
      await screen.findByText("Image could not be previewed."),
    ).toBeVisible();
    expect(view.settled()).toBe(true);
  });

  it("renders SVG and HTML as escaped source rather than active documents", async () => {
    readFile.mockResolvedValueOnce(
      fileBytes(
        '<svg onload="alert(1)"><script>alert(1)</script></svg>',
        "image/svg+xml",
      ),
    );
    const view = mountSource({ path: "assets/vector.svg" });
    const source = screen.getByRole("region", {
      name: "Source of assets/vector.svg",
    });

    await waitFor(() =>
      expect(source).toHaveTextContent('<svg onload="alert(1)">'),
    );

    expect(
      source.querySelector("img,script,iframe,object,svg[onload]"),
    ).toBeNull();
    expect(view.settled()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    const image = await screen.findByRole("img", {
      name: "assets/vector.svg at MR head",
    });
    expect(image.getAttribute("src")).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(source.querySelector("script,iframe,object,svg[onload]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Text" }));
    expect(source.querySelector("[data-source-line-numbers]")).not.toBeNull();
  });

  it("uses a read-only virtualized plain editor for large source", async () => {
    const content = "const line = 'read me';\n".repeat(12_000);
    readFile.mockResolvedValueOnce(fileBytes(content));
    const view = mountSource();
    const editor = await screen.findByRole("textbox", {
      name: `Source of ${PATH}`,
    });

    expect(editor).toHaveAttribute("contenteditable", "false");
    expect(editor).toHaveAttribute("tabindex", "0");
    const cm = EditorView.findFromDOM(editor);
    expect(cm?.state.facet(EditorState.readOnly)).toBe(true);
    if (!cm) throw new Error("Missing source editor");
    // Its cursor is selectable without making the DOM content editable.
    cm.focus();
    cm.dispatch({ selection: { anchor: 3 } });
    expect(editor).toHaveFocus();
    fireEvent.keyDown(editor, { key: "ArrowRight" });
    expect(cm.state.selection.main.head).toBe(4);
    fireEvent.keyDown(editor, { key: "ArrowLeft", shiftKey: true });
    expect(
      cm.state.sliceDoc(
        cm.state.selection.main.from,
        cm.state.selection.main.to,
      ),
    ).toBe("s");
    fireEvent.keyDown(editor, { key: "Delete" });
    fireEvent.keyDown(editor, { key: "x" });
    expect(cm.state.doc.toString()).toBe(content);
    expect(editor.querySelectorAll(".cm-line").length).toBeLessThan(500);
    expect(editor.querySelector(".hljs-keyword")).toBeNull();
    expect(view.settled()).toBe(true);
  });

  it("offers Retry for a failed read and rescues focus when the retry starts", async () => {
    const user = userEvent.setup();
    readFile.mockRejectedValue(new Error("object unavailable"));
    const view = mountSource();
    const retry = await screen.findByRole("button", {
      name: "Retry loading file source",
    });
    expect(view.settled()).toBe(true);
    let resolveRead!: (value: FileBytes) => void;
    readFile.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );

    await user.click(retry);
    await waitFor(() => expect(view.settled()).toBe(false));

    expect(
      screen.getByRole("region", { name: `Source of ${PATH}` }),
    ).toHaveFocus();
    await act(async () => {
      resolveRead(fileBytes("export const recovered = true;\n"));
    });
    await expectSource("export const recovered");
    expect(view.settled()).toBe(true);
  });

  it("keeps the last exact-head source visible when a refresh fails", async () => {
    mountSource();
    await expectSource("export const answer");
    readFile.mockRejectedValue(new Error("object unavailable"));

    await act(async () => {
      await client.refetchQueries({
        queryKey: prSnapshotFileOptions(REPO, HEAD, PATH, "origin").queryKey,
        exact: true,
      });
    });

    expect(sourceRegion()).toHaveTextContent("export const answer");
    expect(
      await screen.findByText(
        "Couldn't refresh this file source — showing the last loaded version.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Retry loading file source" }),
    ).toBeVisible();
  });
});
