import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { toast } from "sonner";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ensureBuiltinShikiLang } from "@/features/diff/shiki-highlighter";
import { runHostCodeNavigation } from "@/features/pulls/definition/host-code-navigation-provider";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { gitObjectsPresent } from "@/lib/git/api";
import {
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
  gitCodeSourceCommit,
  gitCodeSourceRefs,
  gitPrSnapshotComparison,
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { focusedRepositorySource } from "@/lib/stores/work-documents";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitObjectsPresent: vi.fn(),
}));
vi.mock("@/lib/git/api/pr-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitCodeSnapshotFile: vi.fn(),
  gitCodeSnapshotListing: vi.fn(),
  gitCodeSourceCommit: vi.fn(),
  gitCodeSourceRefs: vi.fn(),
  gitPrSnapshotFiles: vi.fn(),
  gitPrSnapshotFile: vi.fn(),
  gitPrSnapshotComparison: vi.fn(),
}));

vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));

class ImportWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  postMessage(input: unknown) {
    queueMicrotask(() =>
      this.onmessage?.({ data: runHostCodeNavigation(input) }),
    );
  }
  terminate() {
    this.onmessage = null;
  }
}

const HEAD = "a".repeat(40);
const NEXT_HEAD = "b".repeat(40);
const ENTRY = "src/entry.ts";
const FILES = [
  { path: ENTRY, additions: 4, deletions: 0 },
  { path: "src/next.ts", additions: 1, deletions: 0 },
];
const listing = [
  ENTRY,
  "src/next.ts",
  "src/context.tsx",
  "src/other.ts",
  "src/lib/alias.ts",
  "tsconfig.json",
].map((path) => ({ path, undecodable: false }));
const IMPORTS = [
  'import next from "./next";',
  'import context from "./context";',
  'import other from "./other";',
  'import alias from "@lib/alias";',
].join("\n");
const snapshot = vi.mocked(gitPrSnapshotFiles);
const bytes = vi.mocked(gitPrSnapshotFile);
const comparison = vi.mocked(gitPrSnapshotComparison);
const clients: QueryClient[] = [];

// jsdom has no scrolling implementation; real tree bounds are browser-verified.
Element.prototype.scrollIntoView ??= () => undefined;

function fileBytes(text: string) {
  return { base64: btoa(text), mime: null, tooLarge: false, size: text.length };
}

beforeAll(() => {
  stubCanvas();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(gitObjectsPresent).mockResolvedValue(false);
  snapshot.mockResolvedValue(listing);
  bytes.mockImplementation(async (_repo, _head, path) =>
    fileBytes(
      path === "tsconfig.json"
        ? '{ "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["src/lib/*"] } } }'
        : 'import next from "./next";\nexport const value = "MR head context";\n',
    ),
  );
  comparison.mockResolvedValue({
    baseSha: "c".repeat(40),
    headSha: HEAD,
    oldPath: ENTRY,
    newPath: ENTRY,
    before: fileBytes(`${IMPORTS}\n`),
    after: fileBytes(`${IMPORTS}\n`),
    patch: "",
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 800,
    right: 1200,
    width: 1200,
    height: 800,
    toJSON: () => ({}),
  });
});
afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore();
  document
    .querySelectorAll("[data-test-import-composer]")
    .forEach((node) => node.remove());
});

type HarnessProps = {
  head?: string;
  enabled?: boolean;
  firstLine?: number;
  imports?: string;
};
function Harness({
  head = HEAD,
  enabled = true,
  firstLine = 1,
  imports = IMPORTS,
}: HarnessProps) {
  const [path, setPath] = useState<string | null>(ENTRY);
  const text =
    path === ENTRY ? imports : 'export const next = "changed target";';
  const lines = text.split("\n");
  return (
    <>
      <output aria-label="Selected MR change">{path}</output>
      <button type="button" onClick={() => setPath("src/next.ts")}>
        Pick next externally
      </button>
      <PrFilesPane
        files={FILES}
        effectivePath={path}
        onSelectPath={setPath}
        fileDiff={{
          filePath: path ?? ENTRY,
          text: `diff --git a/${path} b/${path}\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +${firstLine},${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`,
          isBinary: false,
          isTruncated: false,
        }}
        isPending={false}
        isError={false}
        isFetching={false}
        repoPath="/repo"
        lens="origin"
        number={7}
        blameRev={head}
        provider="gitlab"
        interactionEnabled={enabled}
      />
    </>
  );
}

function mount(initial: HarnessProps = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  const view = render(
    <QueryClientProvider client={client}>
      <Harness {...initial} />
    </QueryClientProvider>,
  );
  return {
    ...view,
    update: (props: HarnessProps) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <Harness {...initial} {...props} />
        </QueryClientProvider>,
      ),
  };
}

describe("MR import navigation", () => {
  it("opens a changed import and reveals it without eagerly loading the source tree", async () => {
    mount();
    // Cold syntax rendering may exceed RTL's default one-second wait. Wait
    // for the actual accessible import link, not a fixed sleep or a fake link.
    const link = await screen.findByRole(
      "link",
      { name: "./next" },
      { timeout: 4000 },
    );
    expect(snapshot).not.toHaveBeenCalled();
    await userEvent.click(link);
    await waitFor(() =>
      expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
        "src/next.ts",
      ),
    );
    expect(screen.getByRole("treeitem", { name: /next.ts/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("button", { name: "File scope: MR changes" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(snapshot).toHaveBeenCalledWith("/repo", 7, HEAD, "origin");
  });

  it("opens an unchanged import at MR head and reveals only its ancestors in All files", async () => {
    // Preload the real grammar: this navigation test must not click an anchor
    // detached by the asynchronous fallback-to-TextMate markup upgrade.
    await ensureBuiltinShikiLang("tsx");
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    const source = await screen.findByRole("region", {
      name: "Source of src/context.tsx",
    });
    await waitFor(() => expect(source).toHaveTextContent("MR head context"));
    expect(
      screen.getByRole("button", { name: "File scope: All files" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("treeitem", { name: /context.ts/ }),
    ).toHaveAttribute("aria-selected", "true");
    expect(bytes).toHaveBeenCalledWith(
      "/repo",
      HEAD,
      "src/context.tsx",
      "origin",
    );
    expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
      ENTRY,
    );
    // The held diff may still contain its own ./next anchor; activate the
    // link within the exact source preview rather than querying globally.
    await userEvent.click(
      await within(source).findByRole("link", { name: "./next" }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
        "src/next.ts",
      ),
    );
  });

  it("prepares an unfetched head before proving an import in a partial hunk", async () => {
    let headPresent = false;
    snapshot.mockImplementation(async () => {
      headPresent = true;
      return listing;
    });
    bytes.mockImplementation(async (_repo, _head, path) => {
      if (!headPresent) throw new Error("Head commit is unavailable");
      return fileBytes(
        path === ENTRY
          ? `${Array.from({ length: 7 }, () => "// Earlier source context").join("\n")}\n${IMPORTS}\n`
          : 'export const context = "proven MR head";\n',
      );
    });
    mount({ firstLine: 8 });
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await screen.findByRole("region", { name: "Source of src/context.tsx" });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(bytes).toHaveBeenCalledWith("/repo", HEAD, ENTRY, "origin");
  });

  it("uses aliases declared in this MR's config snapshot", async () => {
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "@lib/alias" }),
    );
    await screen.findByRole("region", { name: "Source of src/lib/alias.ts" });
    expect(bytes).toHaveBeenCalledWith(
      "/repo",
      HEAD,
      "tsconfig.json",
      "origin",
    );
    expect(bytes).toHaveBeenCalledWith(
      "/repo",
      HEAD,
      "src/lib/alias.ts",
      "origin",
    );
  });

  it("opens the tracked workspace entry from the actual decorated MR import link", async () => {
    const packagePath = "packages/sdk/src/index.ts";
    const imports = `${IMPORTS}\nimport { total } from "@demo/sdk";`;
    const fixtures: Record<string, string> = {
      "packages/sdk/package.json":
        '{"name":"@demo/sdk","type":"module","main":"es/index.js","module":"es/index.js","types":"es/index.d.ts"}',
      "packages/sdk/tsconfig.json":
        '{"extends":"@demo/build/src/typescript/tsconfig.json","compilerOptions":{"rootDir":"src","declarationDir":"es","declaration":true,"emitDeclarationOnly":true},"include":["src/**/*.ts"],"exclude":["**/__tests__/**"]}',
      [packagePath]: "export function total() { return 42; }",
    };
    snapshot.mockResolvedValue([
      ...listing,
      ...Object.keys(fixtures).map((path) => ({ path, undecodable: false })),
    ]);
    bytes.mockImplementation(async (_repo, _head, path) =>
      fileBytes(fixtures[path] ?? (path === ENTRY ? imports : "{}")),
    );
    mount({ imports });
    await userEvent.click(
      await screen.findByRole("link", { name: "@demo/sdk" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: `Source of ${packagePath}` }),
      ).toHaveTextContent("return 42"),
    );
    expect(bytes).toHaveBeenCalledWith("/repo", HEAD, packagePath, "origin");
    expect(
      screen.getByRole("button", { name: "File scope: All files" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("supports the same links in complete before/after views", async () => {
    mount();
    await screen.findByRole("link", { name: "./context" });
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));
    const link = await screen.findByRole("link", { name: "./context" });
    await userEvent.click(link);
    await screen.findByRole("region", { name: "Source of src/context.tsx" });
    expect(comparison).toHaveBeenCalledWith("/repo", 7, HEAD, ENTRY, "origin");
  });

  it("follows an import from the large plain-source editor using its native decorations", async () => {
    bytes.mockImplementation(async () =>
      fileBytes(
        `const heading = <p>import example from "./ordinary-text";</p>;\nimport next from "./next";\n${"// Large read-only source context\n".repeat(2_100)}`,
      ),
    );
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    const source = await screen.findByRole("region", {
      name: "Source of src/context.tsx",
    });
    const link = await within(source).findByRole("link", { name: "./next" });
    expect(link.closest(".cm-editor")).not.toBeNull();
    expect(
      within(source).queryByRole("link", { name: "./ordinary-text" }),
    ).toBeNull();
    expect(source).toHaveTextContent('import example from "./ordinary-text";');
    link.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
        "src/next.ts",
      ),
    );
  });

  it("discards a resolution when a different file is selected while it loads", async () => {
    let finish!: (value: typeof listing) => void;
    snapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await waitFor(() => expect(snapshot).toHaveBeenCalledOnce());
    await userEvent.click(
      screen.getByRole("button", { name: "Pick next externally" }),
    );
    await act(async () => finish(listing));
    expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
      "src/next.ts",
    );
    expect(
      screen.queryByRole("region", { name: "Source of src/context.tsx" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "File scope: MR changes" }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("discards a resolution when the request head changes", async () => {
    let finish!: (value: typeof listing) => void;
    snapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await waitFor(() => expect(snapshot).toHaveBeenCalledOnce());
    view.update({ head: NEXT_HEAD });
    await act(async () => finish(listing));
    expect(
      screen.queryByRole("region", { name: "Source of src/context.tsx" }),
    ).toBeNull();
    expect(bytes).not.toHaveBeenCalled();
  });

  it("blocks import activation while an unsaved line composer is open", async () => {
    mount();
    const link = await screen.findByRole("link", { name: "./context" });
    const editor = document.createElement("div");
    editor.dataset.diffLineWidget = "layout";
    editor.dataset.testImportComposer = "";
    document.body.append(editor);
    fireEvent.click(link);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it("retires a pending import after another navigation even when the same file remains shown", async () => {
    let finish!: (value: typeof listing) => void;
    snapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await waitFor(() => expect(snapshot).toHaveBeenCalledOnce());
    useUiStore.getState().noteUserInteraction();
    await act(async () => finish(listing));
    expect(
      screen.queryByRole("region", { name: "Source of src/context.tsx" }),
    ).toBeNull();
    expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
      ENTRY,
    );
  });

  it("retires a pending import when the request becomes inactive and active again", async () => {
    let finish!: (value: typeof listing) => void;
    snapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await waitFor(() => expect(snapshot).toHaveBeenCalledOnce());
    view.update({ enabled: false });
    view.update({ enabled: true });
    await act(async () => finish(listing));
    expect(
      screen.queryByRole("region", { name: "Source of src/context.tsx" }),
    ).toBeNull();
  });

  it("lands only the most recent import activation while sharing the snapshot read", async () => {
    let finish!: (value: typeof listing) => void;
    snapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await userEvent.click(screen.getByRole("link", { name: "./other" }));
    await act(async () => finish(listing));
    await screen.findByRole("region", { name: "Source of src/other.ts" });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("region", { name: "Source of src/context.tsx" }),
    ).toBeNull();
    expect(bytes).not.toHaveBeenCalledWith(
      "/repo",
      HEAD,
      "src/context.tsx",
      "origin",
    );
  });

  it("keeps the current view and explains an unresolved import", async () => {
    snapshot.mockResolvedValueOnce([{ path: ENTRY, undecodable: false }]);
    const info = vi.spyOn(toast, "info");
    mount();
    await userEvent.click(
      await screen.findByRole("link", { name: "./context" }),
    );
    await waitFor(() => expect(info).toHaveBeenCalled());
    expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(
      ENTRY,
    );
    expect(
      screen.getByRole("button", { name: "File scope: MR changes" }),
    ).toHaveAttribute("aria-pressed", "false");
    info.mockRestore();
  });
});

it("opens the module entry from the actual external import link, with selected-commit sibling configuration and a Yarn version hint", async () => {
  const commit = "d".repeat(40);
  const imports = 'import { total } from "@demo/sdk";';
  const target = "packages/sdk/src/index.ts";
  const external: Record<string, string> = {
    "packages/sdk/package.json":
      '{"name":"@demo/sdk","version":"2.4.1","types":"dist/index.d.ts"}',
    "packages/sdk/tsconfig.json": '{"extends":"../tsconfig.shared.json"}',
    "packages/tsconfig.shared.json":
      '{"compilerOptions":{"rootDir":"sdk/src","declarationDir":"sdk/dist","declaration":true,"emitDeclarationOnly":true},"include":["sdk/src/**/*.ts"]}',
    [target]: "\nexport function total() { return 42; }",
    "packages/sdk/sdk/src/index.ts":
      "export const total = 'wrong leaf-relative target';",
    "packages/private/config.json": '{"private":true}',
    "packages/private/index.ts": "export const unrelated = true;",
  };
  const yarn =
    '# yarn lockfile v1\n\n"@demo/sdk@^2.4.0":\n  version "2.4.1"\n  resolved "https://registry.example.test/sdk-2.4.1.tgz"';
  vi.mocked(loadSettings).mockResolvedValue({
    ...DEFAULT_SETTINGS,
    recentRepos: [{ path: "/sdk", name: "sdk", lastOpenedAt: "" }],
  });
  snapshot.mockResolvedValue(
    [ENTRY, "yarn.lock"].map((path) => ({ path, undecodable: false })),
  );
  bytes.mockImplementation(async (_repo, _head, path) =>
    fileBytes(path === ENTRY ? imports : yarn),
  );
  vi.mocked(gitCodeSourceRefs).mockResolvedValue(["v2.4.1"]);
  vi.mocked(gitCodeSourceCommit).mockResolvedValue(commit);
  vi.mocked(gitCodeSnapshotListing).mockResolvedValue({
    revision: commit,
    paths: Object.keys(external).map((path) => ({ path, undecodable: false })),
  });
  vi.mocked(gitCodeSnapshotFile).mockImplementation(
    async (repo, revision, path) => {
      expect(repo).toBe("/sdk");
      expect(revision).toBe(commit);
      expect(path).toBeOneOf([
        "packages/sdk/package.json",
        "packages/sdk/tsconfig.json",
        "packages/tsconfig.shared.json",
        target,
      ]);
      return fileBytes(external[path]);
    },
  );
  vi.stubGlobal("Worker", ImportWorker);
  mount({ imports });
  await userEvent.click(await screen.findByRole("link", { name: "@demo/sdk" }));
  await screen.findByText("Choose source revision");
  expect(screen.getByText("@demo/sdk@2.4.1")).toBeInTheDocument();
  expect(gitCodeSourceCommit).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Repository"), {
    target: { value: "/sdk" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Use matching version tag" }),
  );
  await waitFor(() =>
    expect(focusedRepositorySource(useUiStore.getState())).toMatchObject({
      repoPath: "/sdk",
      sourceSnapshot: { commit, path: target, line: 1 },
    }),
  );
  expect(gitCodeSnapshotFile).toHaveBeenCalledWith(
    "/sdk",
    commit,
    "packages/tsconfig.shared.json",
  );
  expect(gitCodeSnapshotFile).not.toHaveBeenCalledWith(
    "/sdk",
    commit,
    "packages/private/config.json",
  );
  expect(screen.getByLabelText("Selected MR change")).toHaveTextContent(ENTRY);
});

it.each(["internal", "ambiguous", "incomplete", "stale"] as const)(
  "does not open an external revision picker for %s source evidence",
  async (kind) => {
    const imports = 'import { total } from "@demo/sdk";';
    const manifest = "packages/sdk/package.json";
    const duplicate = "packages/second/package.json";
    const paths = [
      ENTRY,
      ...(kind !== "stale" ? [manifest] : []),
      ...(kind === "ambiguous" ? [duplicate] : []),
    ];
    vi.mocked(loadSettings).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      recentRepos: [{ path: "/sdk", name: "sdk", lastOpenedAt: "" }],
    });
    snapshot.mockResolvedValue(
      paths.map((path) => ({ path, undecodable: false })),
    );
    bytes.mockImplementation(async (_repo, _head, path) => {
      if (path === ENTRY)
        return fileBytes(
          kind === "stale" ? 'import { total } from "./math";' : imports,
        );
      if (kind === "incomplete") return null;
      return fileBytes('{"name":"@demo/sdk","types":"dist/index.d.ts"}');
    });
    const info = vi.spyOn(toast, "info");
    vi.stubGlobal("Worker", ImportWorker);
    try {
      mount({ imports });
      await userEvent.click(
        await screen.findByRole("link", { name: "@demo/sdk" }),
      );
      await waitFor(() => expect(info).toHaveBeenCalled());
      expect(
        screen.queryByText("Choose source revision"),
      ).not.toBeInTheDocument();
      expect(gitCodeSourceCommit).not.toHaveBeenCalled();
      expect(gitCodeSnapshotListing).not.toHaveBeenCalled();
    } finally {
      info.mockRestore();
    }
  },
);
