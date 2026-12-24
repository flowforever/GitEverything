import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  CommitFilesRail,
  commitTreeFiles,
} from "@/features/history/CommitFilesRail";
import { PrFilesTree } from "@/features/pulls/PrFilesTree";
import {
  AllWorkingFiles,
  workingInventoryAbsolutePath,
} from "@/features/repository/AllWorkingFiles";
import {
  gitListFilesAtCommit,
  gitListTracked,
} from "@/lib/git/api/workingtree";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

const clipboard = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("@/lib/clipboard", () => clipboard);
vi.mock("@/lib/git/api/workingtree", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/workingtree")>()),
  gitListFilesAtCommit: vi.fn(),
  gitListTracked: vi.fn(),
  gitListUntracked: vi.fn(async () => []),
}));
vi.mock("@tanstack/react-virtual", () => ({
  defaultRangeExtractor: () => [],
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 33,
    getVirtualItems: () =>
      Array.from({ length: Math.min(count, 12) }, (_, index) => ({
        index,
        start: index * 33,
      })),
    scrollToIndex: () => undefined,
  }),
}));
Element.prototype.scrollIntoView ??= () => undefined;
const commit = "a".repeat(40);
const changed = [{ path: "changed.ts", added: 2, deleted: 1, isBinary: false }];
const sources = [
  { path: "00-unchanged.ts", undecodable: false },
  { path: "changed.ts", undecodable: false },
  { path: "01-unreadable.txt", undecodable: true },
  ...Array.from({ length: 420 }, (_, index) => ({
    path: `99-file-${index}.ts`,
    undecodable: false,
  })),
];

function mount(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  return render(
    <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  );
}

describe("All files context actions", () => {
  it("shares compact icons, directory order, collapse/expand and reveal controls with MR files", async () => {
    vi.mocked(gitListTracked).mockResolvedValue([
      { path: "aaa.ts", undecodable: false },
      { path: "src/file10.ts", undecodable: false },
      { path: "src/file2.ts", undecodable: false },
    ]);
    const preview = vi.fn();
    const { container } = mount(
      <AllWorkingFiles
        repoPath="/repo-tree"
        entries={[]}
        tree
        mayStage
        chosenPath="src/file2.ts"
        onPreview={preview}
        onDiff={vi.fn()}
        onToggle={vi.fn()}
      />,
    );
    const paths = () =>
      Array.from(container.querySelectorAll("[data-inventory-path]"), (row) =>
        row.getAttribute("data-inventory-path"),
      );
    const file = await screen.findByRole("button", { name: "src/file2.ts" });
    expect(paths()).toEqual(["src", "src/file2.ts", "src/file10.ts", "aaa.ts"]);
    expect(file.closest("[data-inventory-path]")).toHaveClass(
      "absolute",
      "h-7",
      "bg-primary/10",
    );
    expect(file.querySelector("[data-review-file-icon]")).toHaveAttribute(
      "data-review-file-icon",
      "typescript",
    );
    const name = file.querySelector("[data-file-tree-name]");
    expect(name).toHaveClass("truncate");
    expect(name?.children).toHaveLength(0);
    expect(file).toHaveAttribute("title", "src/file2.ts");
    expect(
      file
        .closest("[data-inventory-path]")
        ?.querySelectorAll("[data-file-tree-guide]"),
    ).toHaveLength(1);
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse all directories" }),
    );
    expect(paths()).toEqual(["src", "aaa.ts"]);
    await userEvent.click(
      screen.getByRole("button", { name: "Reveal current file" }),
    );
    await screen.findByRole("button", { name: "src/file2.ts" });
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse all directories" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Expand all directories" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "src/file2.ts" }),
    );
    expect(preview).toHaveBeenCalledWith("src/file2.ts");
  });

  it("opens working actions for an unchanged inventory row without mutating Git", async () => {
    vi.mocked(gitListTracked).mockResolvedValue(sources);
    clipboard.copyText.mockClear();
    const stage = vi.fn();
    mount(
      <AllWorkingFiles
        repoPath="/repo"
        entries={[]}
        tree={false}
        mayStage
        chosenPath={null}
        onPreview={vi.fn()}
        onDiff={vi.fn()}
        onToggle={stage}
        onHistory={vi.fn()}
        onBlame={vi.fn()}
      />,
    );
    const file = await screen.findByRole("button", { name: "00-unchanged.ts" });
    fireEvent.contextMenu(file, { button: 2 });
    const menu = await screen.findByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: "Show in Explorer" }),
    ).toBeVisible();
    expect(
      within(menu).getByRole("menuitem", { name: "View file history…" }),
    ).toBeVisible();
    expect(
      within(menu).queryByRole("menuitem", { name: /stage|discard/i }),
    ).toBeNull();
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: "Copy relative file path" }),
    );
    expect(clipboard.copyText).toHaveBeenCalledWith(
      "00-unchanged.ts",
      "Path copied",
    );
    expect(stage).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "99-file-410.ts" })).toBeNull();
  });

  it("keeps copy paths for unchanged virtual MR rows but not unreadable names", async () => {
    clipboard.copyText.mockClear();
    mount(
      <PrFilesTree
        layout="flat"
        files={commitTreeFiles(changed, sources)}
        allFiles
        effectivePath={null}
        onSelectPath={vi.fn()}
      />,
    );
    const expand = screen.queryByRole("button", { name: "Expand file list" });
    if (expand) await userEvent.click(expand);
    fireEvent.contextMenu(
      await screen.findByRole("treeitem", { name: /00-unchanged\.ts/ }),
      { button: 2 },
    );
    const menu = await screen.findByRole("menu");
    expect(
      within(menu).queryByRole("menuitem", { name: /Blame|Explorer|Stage/ }),
    ).toBeNull();
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: "Copy file path" }),
    );
    expect(clipboard.copyText).toHaveBeenCalledWith(
      "00-unchanged.ts",
      "Path copied",
    );
    const unreadable = screen.queryByRole("treeitem", {
      name: /unreadable.txt/,
    });
    if (unreadable) {
      fireEvent.contextMenu(unreadable, { button: 2 });
      expect(screen.queryByRole("menu")).toBeNull();
    }
  });

  it("lists the exact commit and uses the shared tree and context menu", async () => {
    vi.mocked(gitListFilesAtCommit).mockResolvedValue(sources);
    const onSource = vi.fn();
    const onDiff = vi.fn();
    mount(
      <CommitFilesRail
        repoPath="/repo"
        hash={commit}
        files={changed}
        effectivePath="changed.ts"
        onDiff={onDiff}
        onSource={onSource}
      />,
    );
    const expand = screen.queryByRole("button", { name: "Expand file list" });
    if (expand) await userEvent.click(expand);
    await userEvent.click(screen.getByRole("button", { name: "All files" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Switch to flat list" }),
    );
    const row = await screen.findByRole("treeitem", {
      name: /00-unchanged\.ts/,
    });
    expect(gitListFilesAtCommit).toHaveBeenCalledExactlyOnceWith(
      "/repo",
      commit,
    );
    await userEvent.click(row);
    expect(onSource).toHaveBeenLastCalledWith("00-unchanged.ts");
    expect(onDiff).not.toHaveBeenCalled();
    fireEvent.contextMenu(row, { button: 2 });
    const menu = await screen.findByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: "Blame…" }),
    ).toBeVisible();
    expect(
      within(menu).getByRole("menuitem", { name: "Copy file path" }),
    ).toBeVisible();
  });

  it("refuses ambiguous local paths rather than opening a different file", () => {
    expect(workingInventoryAbsolutePath("/repo", "../dir", false)).toBeNull();
    expect(
      workingInventoryAbsolutePath("C:\\repo", "src/a:b", true),
    ).toBeNull();
    expect(
      workingInventoryAbsolutePath("C:\\repo", "src/NUL.txt", true),
    ).toBeNull();
    expect(workingInventoryAbsolutePath("C:\\repo", "src/check.ts", true)).toBe(
      "C:\\repo\\src\\check.ts",
    );
  });
});
