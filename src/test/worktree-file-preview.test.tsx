import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrContinuousFiles } from "@/features/pulls/PrContinuousFiles";
import { WorktreeFilePreview } from "@/features/repository/WorktreeFilePreview";
import { type FileBytes, gitFileBase64 } from "@/lib/git/api/workingtree";

vi.mock("@/lib/git/api/workingtree", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/workingtree")>()),
  gitFileBase64: vi.fn(),
}));

const repo = "/demo/linked-worktree";
const bytes = (text: string, mime: string | null = null): FileBytes => ({
  base64: btoa(text),
  mime,
  tooLarge: false,
  size: text.length,
});

function show(path: string, embedded = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function view(repoPath: string, file: string) {
    return (
      <QueryClientProvider client={client}>
        <WorktreeFilePreview
          repoPath={repoPath}
          path={file}
          embedded={embedded}
        />
      </QueryClientProvider>
    );
  }
  const rendered = render(view(repo, path));
  return {
    ...rendered,
    open: (newPath: string, worktree: string = repo) =>
      rendered.rerender(view(worktree, newPath)),
  };
}

afterEach(() => vi.mocked(gitFileBase64).mockReset());

describe("Changes All files worktree preview", () => {
  it("shows accurate line numbers in unchanged Repo source", async () => {
    const source = "first\n\nthird";
    vi.mocked(gitFileBase64).mockResolvedValueOnce(bytes(source));
    const { container } = show("docs/example.txt", true);
    await screen.findByRole("button", { name: "Find in file" });
    expect(
      container.querySelector("[data-source-line-numbers]")?.textContent,
    ).toBe("1\n2\n3");
    expect(container.querySelector("pre")?.textContent).toBe(source);
    const pre = container.querySelector("pre") as HTMLPreElement;
    pre.focus();
    expect(pre).toHaveFocus();
    fireEvent.keyDown(pre, { key: "ArrowRight" });
    expect(document.getSelection()?.focusOffset).toBe(1);
  });

  it("finds and advances through matches only in the selected unchanged file", async () => {
    const user = userEvent.setup();
    vi.mocked(gitFileBase64)
      .mockResolvedValueOnce(bytes("const needle = 'NEEDLE';"))
      .mockResolvedValueOnce(bytes("const different = 1;"));
    const view = show("src/old.ts", true);
    await user.click(
      await screen.findByRole("button", { name: "Find in file" }),
    );
    const input = screen.getByRole("searchbox", { name: "Find in file" });
    expect(input).toHaveFocus();
    await user.type(input, "needle");
    expect(await screen.findByText("1 of 2")).toBeVisible();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("2 of 2")).toBeVisible();
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(await screen.findByText("1 of 2")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Match case" }));
    expect(await screen.findByText("1 of 1")).toBeVisible();
    view.open("src/next.ts");
    await screen.findByRole("button", { name: "Find in file" });
    expect(
      screen.getByRole("region", { name: "Read-only file preview" }),
    ).toHaveTextContent("const different = 1;");
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("searches the visible Markdown view, not the hidden source", async () => {
    const user = userEvent.setup();
    vi.mocked(gitFileBase64).mockResolvedValueOnce(
      bytes("# Topic\n\n**needle**"),
    );
    show("docs/README.md", true);
    await user.click(await screen.findByRole("button", { name: "Source" }));
    await user.click(
      await screen.findByRole("button", { name: "Find in file" }),
    );
    await user.type(screen.getByRole("searchbox"), "**needle**");
    expect(await screen.findByText("1 of 1")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("No matches")).toBeVisible();
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "needle");
    expect(await screen.findByText("1 of 1")).toBeVisible();
  });

  it("defaults embedded Markdown to preview and switches to source without another worktree read", async () => {
    const user = userEvent.setup();
    vi.mocked(gitFileBase64).mockResolvedValueOnce(
      bytes("# Project notes\n\n**Example**\n\n<script>doNotRun()</script>"),
    );
    const path = "docs/README.md";
    const view = show(path, true);
    const source = await screen.findByRole("button", { name: "Source" });
    const pane = screen.getByRole("region", { name: "Read-only file preview" });
    expect(source).toHaveAttribute("aria-pressed", "false");
    expect(pane.querySelector("pre")).toBeNull();
    expect(
      await screen.findByRole("heading", { name: "Project notes" }),
    ).toBeVisible();
    expect(pane.querySelector("strong")).toHaveTextContent("Example");
    expect(pane.querySelector("script")).toBeNull();
    await user.click(source);
    expect(pane.querySelector("pre")).toHaveTextContent("# Project notes");
    expect(gitFileBase64).toHaveBeenCalledExactlyOnceWith(
      repo,
      null,
      path,
      false,
    );

    vi.mocked(gitFileBase64).mockResolvedValueOnce(bytes("const a = 1;"));
    view.open("plain.ts");
    expect(await screen.findByText("const")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });

  it("keys each read to the selected worktree and paints code, Markdown and unknown source", async () => {
    vi.mocked(gitFileBase64).mockImplementation(
      async (worktree, _rev, path) => {
        if (path.endsWith(".ts"))
          return bytes(
            worktree === repo ? "const start = 7;" : "const start = 9;",
          );
        if (path.endsWith(".md"))
          return bytes("# Project notes\n\n**Example**");
        return bytes("plain text");
      },
    );
    const { open } = show("src/start.ts");
    const pane = screen.getByRole("region", { name: "Read-only file preview" });
    expect(await within(pane).findByText("const")).toHaveClass("hljs-keyword");
    expect(pane.querySelector("pre")).toHaveTextContent("const start = 7;");
    expect(gitFileBase64).toHaveBeenCalledWith(
      repo,
      null,
      "src/start.ts",
      false,
    );

    open("src/start.ts", "/demo/other-worktree");
    expect(await within(pane).findByText("9")).toHaveClass("hljs-number");
    expect(pane.querySelector("pre")).toHaveTextContent("const start = 9;");

    open("README.md");
    expect(pane).not.toHaveTextContent("const start");
    expect(
      await within(pane).findByRole("heading", { name: "Project notes" }),
    ).toBeVisible();

    open("LICENSE");
    expect(await within(pane).findByText("plain text")).toBeVisible();
  });

  it.each([false, true])(
    "puts the unchanged Markdown search and mode buttons in the actual file header (continuous: %s)",
    async (follow) => {
      const user = userEvent.setup();
      const path = "docs/README.md";
      vi.mocked(gitFileBase64).mockResolvedValue(
        bytes("# Project notes\n\n**needle**"),
      );
      function Fixture() {
        const scroll = useRef<HTMLDivElement>(null);
        return (
          <PrContinuousFiles
            rows={[{ path, temporary: true }]}
            active={path}
            jump={null}
            follow={follow}
            enabled
            scrollRef={scroll}
            onVisible={() => undefined}
            onClosePreview={() => undefined}
            renderFile={() => (
              <WorktreeFilePreview repoPath={repo} path={path} embedded />
            )}
          />
        );
      }
      const { container } = render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const rendered = await screen.findByRole("heading", {
        name: "Project notes",
      });
      const header = container.querySelector<HTMLElement>(
        "[data-review-file-header]",
      );
      if (!header) throw new Error("Missing file header");
      expect(
        within(header).getByRole("button", { name: "Preview" }),
      ).toHaveAttribute("aria-pressed", "true");
      const search = within(header).getByRole("button", {
        name: "Find in file",
      });
      expect(container.querySelectorAll("header")).toHaveLength(1);
      expect(container.querySelector("[data-diff-path-row]")).toBeNull();
      expect(screen.queryByRole("searchbox")).toBeNull();
      await user.click(search);
      await user.type(screen.getByRole("searchbox"), "needle");
      expect(await screen.findByText("1 of 1")).toBeVisible();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("searchbox")).toBeNull();
      expect(search).toHaveFocus();
      expect(rendered).toBeVisible();
      await user.click(within(header).getByRole("button", { name: "Source" }));
      expect(container.querySelector("pre")).toHaveTextContent(
        "# Project notes",
      );
      expect(container.querySelectorAll("header")).toHaveLength(1);
      expect(gitFileBase64).toHaveBeenCalledTimes(1);
    },
  );

  it("uses native MIME for raster and displays SVG solely in a data image", async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><script>neverRun()</script><rect width="1" height="1"/></svg>';
    vi.mocked(gitFileBase64).mockImplementation(async (_repo, _rev, path) =>
      path.endsWith(".svg") ? bytes(svg) : bytes("png bytes", "image/png"),
    );
    const { open } = show("image.snapshot");
    expect(
      await screen.findByRole("img", { name: "image.snapshot" }),
    ).toHaveAttribute("src", "data:image/png;base64,cG5nIGJ5dGVz");
    open("icon.svg");
    const image = await screen.findByRole("img", { name: "icon.svg" });
    expect(image).toHaveAttribute(
      "src",
      `data:image/svg+xml;base64,${btoa(svg)}`,
    );
    const pane = screen.getByRole("region");
    expect(
      pane.querySelector("svg:not([aria-hidden=true]), iframe, object, script"),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Text" }));
    expect(pane.querySelector("[data-source-line-numbers]")).not.toBeNull();
    expect(pane.querySelector("pre")?.textContent).toEqual(svg);
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    fireEvent.error(await screen.findByRole("img", { name: "icon.svg" }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(pane.querySelector("pre")?.textContent).toEqual(svg);
    expect(pane.querySelector("script")).toBeNull();
  });

  it.each([
    [bytes(""), "This file is empty."],
    [null, "This file is no longer in this worktree."],
    [bytes("\u0000\u0001"), "Preview unavailable for this file type."],
    [
      { base64: null, mime: "image/png", size: null, tooLarge: true },
      "This file is too large to preview.",
    ],
  ] satisfies [FileBytes | null, string][])(
    "shows explicit states rather than a blank preview",
    async (data, message) => {
      vi.mocked(gitFileBase64).mockResolvedValue(data);
      show("example.bin");
      expect(await screen.findByText(message)).toBeVisible();
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
    },
  );
});
