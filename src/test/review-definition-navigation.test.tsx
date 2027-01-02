import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiffTextSearch } from "@/features/diff/DiffTextSearch";
import { runHostCodeNavigation } from "@/features/pulls/definition/host-code-navigation-provider";
import { DefinitionSourceOpenContext } from "@/features/pulls/definition/open-unchanged-source";
import { RepositorySourcePanel } from "@/features/pulls/definition/RepositorySourcePanel";
import { ReviewDefinitionNavigation } from "@/features/pulls/definition/ReviewDefinitionNavigation";
import { definitionCandidate } from "@/features/pulls/definition/use-definition-hover";
import { PrSourceFile } from "@/features/pulls/PrSourceFile";
import { WorktreeFilePreview } from "@/features/repository/WorktreeFilePreview";
import { isMac } from "@/lib/hotkeys/binding";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { useUiStore } from "@/lib/stores/ui";
import { focusedRepositorySource } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

const navigationDiagnostic = vi.hoisted(() => vi.fn());
vi.mock("@/lib/diagnostics", async (original) => ({
  ...(await original<typeof import("@/lib/diagnostics")>()),
  recordNavigationDiagnostic: navigationDiagnostic,
}));

const settingsMock = vi.hoisted(() => ({
  repos: [] as { path: string; name: string }[],
  registryFetch: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: settingsMock.registryFetch,
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => ({ recentRepos: settingsMock.repos }),
}));

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const displayed = "export const result = total();";
const path = "src/main.ts";
const definitionModifier = isMac ? "Meta" : "Control";
function moveWithDefinitionModifier(node: Element) {
  const event = createEvent.mouseMove(node);
  Object.defineProperty(event, "getModifierState", {
    value: (key: string) => key === definitionModifier,
  });
  fireEvent(node, event);
}
function pressDefinitionModifier() {
  const event = createEvent.keyDown(window, { key: definitionModifier });
  Object.defineProperty(event, "getModifierState", {
    value: (key: string) => key === definitionModifier,
  });
  fireEvent(window, event);
}

const targetPath = "src/math.ts";
const leafPath = "src/leaf.ts";
const track = [path, targetPath, leafPath];
const source = 'import { total } from "./math";\n' + displayed;
const baseFiles = {
  [path]: source,
  [targetPath]:
    'import { leaf } from "./leaf";\n\nexport function total() { return 37 + leaf(); }',
  [leafPath]: "export function leaf() { return 123; }",
};
const headFiles = {
  [path]: source,
  [targetPath]:
    'export function total() { return 90; }\nimport { leaf } from "./leaf";',
  [leafPath]: "export function leaf() { return 456; }",
};

class TestWorker {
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

function Fixture({
  local,
  withFind = false,
  importLine = false,
  splitSymbol = false,
  enabled = true,
}: {
  local?: { old?: string; new?: string };
  withFind?: boolean;
  importLine?: boolean;
  splitSymbol?: boolean;
  enabled?: boolean;
} = {}) {
  useHotkeysListener();
  const contentRef = useRef<HTMLDivElement>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setQuickOpen(true)}>
        Quick Open
      </button>
      {withFind && <DiffTextSearch contentRef={contentRef} />}
      <ReviewDefinitionNavigation
        contentRef={contentRef}
        quickOpen={quickOpen}
        changedPaths={[path]}
        closeQuickOpen={() => setQuickOpen(false)}
        scope={{
          repoPath: "/repo",
          number: 7,
          headSha: HEAD,
          lens: "origin",
          path,
          enabled,
          comparisonSupported: true,
          local,
        }}
      />
      <div ref={contentRef} data-testid="review-scroll">
        <textarea
          aria-label="Unsent review draft"
          defaultValue="Keep this draft"
        />
        <div
          data-diff-file-path={path}
          data-diff-head-sha={HEAD}
          data-diff-before-revision={BASE}
          tabIndex={-1}
        >
          <table>
            <tbody>
              {importLine && (
                <tr className="diff-line">
                  <td data-line-new-num="1">1</td>
                  <td className="diff-line-new-content diff-line-content-raw">
                    <div data-template data-testid="import-code">
                      {source.split("\n")[0]}
                    </div>
                  </td>
                </tr>
              )}
              <tr className="diff-line">
                <td data-line-old-num="2">2</td>
                <td className="diff-line-old-content diff-line-content-raw">
                  <div data-template data-testid="old-code">
                    {displayed}
                  </div>
                </td>
                <td data-line-new-num="2">2</td>
                <td className="diff-line-new-content diff-line-content-raw">
                  <div data-template data-testid="new-code">
                    {splitSymbol ? (
                      <>
                        {displayed.slice(0, displayed.indexOf("total"))}
                        <span data-testid="symbol-left">to</span>
                        <span>tal</span>
                        {displayed.slice(displayed.indexOf("total") + 5)}
                      </>
                    ) : (
                      displayed
                    )}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const originalCaret = Object.getOwnPropertyDescriptor(
  document,
  "caretPositionFromPoint",
);
afterEach(() => {
  navigationDiagnostic.mockClear();
  vi.unstubAllGlobals();
  settingsMock.repos = [];
  useUiStore.setState(useUiStore.getInitialState(), true);
  if (originalCaret)
    Object.defineProperty(document, "caretPositionFromPoint", originalCaret);
  else Reflect.deleteProperty(document, "caretPositionFromPoint");
});

describe("host language service request scope", () => {
  it.each(["wrong reply", "disabled while pending"] as const)(
    "does not land a definition from %s",
    async (kind) => {
      let release: (() => void) | undefined;
      const posted = vi.fn();
      class HeldWorker extends TestWorker {
        postMessage(input: unknown) {
          posted(input);
          const original = this.onmessage;
          release = () => {
            const response = runHostCodeNavigation(input);
            original?.({
              data:
                kind === "wrong reply"
                  ? { ...response, requestId: -1 }
                  : response,
            });
          };
        }
      }
      vi.stubGlobal("Worker", HeldWorker);
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_files")
          return track.map((path) => ({ path, undecodable: false }));
        if (cmd === "git_pr_snapshot_file") {
          expect(args?.headSha).toBe(HEAD);
          const text =
            headFiles[String(args?.filePath) as keyof typeof headFiles];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error("Unexpected command");
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      const client = new QueryClient();
      const fixture = (enabled: boolean) => (
        <QueryClientProvider client={client}>
          <Fixture enabled={enabled} />
        </QueryClientProvider>
      );
      const view = render(fixture(true));
      const code = screen.getByTestId("new-code");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
      await waitFor(() =>
        expect(posted).toHaveBeenCalledWith(
          expect.objectContaining({
            provider: "ge.code-navigation.typescript",
            operation: "definition",
            requestId: expect.any(Number),
          }),
        ),
      );
      if (kind === "disabled while pending") view.rerender(fixture(false));
      await act(async () => release?.());
      await waitFor(() =>
        expect(navigationDiagnostic).toHaveBeenCalledWith(
          expect.objectContaining({
            stage: "result",
            outcome: kind === "wrong reply" ? "failed" : "cancelled",
          }),
        ),
      );
      expect(screen.queryByRole("region", { name: "Definition" })).toBeNull();
      expect(
        screen.getByRole("textbox", { name: "Unsent review draft" }),
      ).toHaveValue("Keep this draft");
    },
  );
});

it("Peek symbols refuse a mismatched worker reply without changing the selected source", async () => {
  const posted = vi.fn();
  class WrongSymbolWorker extends TestWorker {
    postMessage(input: unknown) {
      posted(input);
      const response = runHostCodeNavigation(input);
      queueMicrotask(() =>
        this.onmessage?.({ data: { ...response, requestId: -1 } }),
      );
    }
  }
  vi.stubGlobal("Worker", WrongSymbolWorker);
  const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "git_pr_snapshot_files")
      return track.map((path) => ({ path, undecodable: false }));
    if (cmd === "git_pr_snapshot_file") {
      expect(args?.headSha).toBe(HEAD);
      const text = headFiles[String(args?.filePath) as keyof typeof headFiles];
      return { base64: btoa(text), size: text.length, tooLarge: false };
    }
    throw new Error("Unexpected command");
  });
  installTransport({
    invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
      run(cmd, args) as Promise<T>,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Fixture />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Quick Open" }));
  const input = await screen.findByRole("textbox", {
    name: "Find a file by path",
  });
  fireEvent.change(input, { target: { value: "math.ts:2" } });
  await screen.findByRole("button", { name: targetPath });
  fireEvent.keyDown(input, { key: "Enter" });
  const peek = await screen.findByRole("region", { name: "Definition" });
  expect(peek).toHaveTextContent(`${targetPath}:2`);
  fireEvent.change(
    within(peek).getByRole("textbox", { name: "Find symbol in this file" }),
    {
      target: { value: "@total" },
    },
  );
  expect(
    await within(peek).findByText("Could not read symbols."),
  ).toBeVisible();
  expect(posted).toHaveBeenCalledWith(
    expect.objectContaining({
      provider: "ge.code-navigation.typescript",
      operation: "symbols",
    }),
  );
  expect(within(peek).queryByRole("button", { name: "total · 1" })).toBeNull();
  expect(peek).toHaveTextContent(`${targetPath}:2`);
});

describe("snapshot budget and navigation diagnostics", () => {
  it.each(["./math", "total"] as const)(
    "opens %s directly from the import declaration without exhausting the budget",
    async (selection) => {
      vi.stubGlobal("Worker", TestWorker);
      const target = "src/implementation.ts";
      const others = Object.fromEntries(
        Array.from({ length: 210 }, (_, i) => [
          `src/extras${i}.ts`,
          `export const extra${i} = 0;`,
        ]),
      );
      const barrel = [
        ...Object.keys(others).map(
          (_, i) => `export { extra${i} } from "./extras${i}";`,
        ),
        'export { total } from "./implementation";',
      ].join("\n");
      const files: Record<string, string> = {
        [path]: source,
        [targetPath]: barrel,
        [target]: "export function total() { return 91; }",
        ...others,
      };
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_files")
          return Object.keys(files).map((path) => ({
            path,
            undecodable: false,
          }));
        if (cmd === "git_pr_snapshot_file") {
          expect(args?.headSha).toBe(HEAD);
          const text = files[String(args?.filePath)];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error("Unexpected command");
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture importLine />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId("import-code");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: source.indexOf(selection),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
      const view = await screen.findByRole(
        "region",
        { name: "Definition" },
        { timeout: 10000 },
      );
      const file = selection === "./math" ? targetPath : target;
      expect(view).toHaveTextContent(file);
      expect(
        run.mock.calls.filter(
          ([cmd, args]) =>
            cmd === "git_pr_snapshot_file" &&
            String(args?.filePath).includes("extras"),
        ),
      ).toEqual([]);
      expect(navigationDiagnostic).toHaveBeenCalledWith(
        expect.objectContaining({
          stage: "result",
          outcome: "success",
          reads: selection === "./math" ? 2 : 3,
        }),
      );
    },
  );
  it.each(["missing", "unsupported", "failed"] as const)(
    "separates %s snapshot reads from the API diagnostics",
    async (kind) => {
      vi.stubGlobal("Worker", TestWorker);
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_files")
          return [path, targetPath].map((entry) => ({
            path: entry,
            undecodable: false,
          }));
        if (cmd === "git_pr_snapshot_file") {
          if (args?.filePath === path)
            return {
              base64: btoa(source),
              size: source.length,
              tooLarge: false,
            };
          if (kind === "missing") return null;
          if (kind === "unsupported")
            return { base64: null, size: 200_000, tooLarge: true };
          throw new Error("PRIVATE_ERROR_TEST");
        }
        throw new Error("Unexpected command");
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId("new-code");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
      await waitFor(() =>
        expect(navigationDiagnostic).toHaveBeenCalledWith(
          expect.objectContaining({
            stage: "api_file",
            outcome: kind === "failed" ? "failed" : "partial",
            reason:
              kind === "missing"
                ? "snapshot_unavailable"
                : kind === "unsupported"
                  ? "unsupported"
                  : "read_failed",
          }),
        ),
      );
      expect(JSON.stringify(navigationDiagnostic.mock.calls)).not.toContain(
        "PRIVATE_ERROR_TEST",
      );
    },
  );

  it("records the reference snapshot API failure without its private error payload", async () => {
    vi.stubGlobal("Worker", TestWorker);
    const run = vi.fn(async (_cmd: string, _args?: Record<string, unknown>) => {
      throw new Error("SENSITIVE_TEST_REPOSITORY_PATH_OR_TOKEN");
    });
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        run(cmd, args) as Promise<T>,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture />
      </QueryClientProvider>,
    );
    const code = screen.getByTestId("new-code");
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({
        offsetNode: code.firstChild,
        offset: displayed.indexOf("total"),
      }),
    });
    fireEvent.contextMenu(code);
    fireEvent.click(screen.getByRole("button", { name: "Find References" }));
    await waitFor(() =>
      expect(navigationDiagnostic).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: "references",
          stage: "result",
          outcome: "failed",
          reason: "snapshot_unavailable",
        }),
      ),
    );
    expect(navigationDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "references",
        stage: "api_listing",
        outcome: "failed",
        reason: "snapshot_unavailable",
      }),
    );
    expect(JSON.stringify(navigationDiagnostic.mock.calls)).not.toContain(
      "SENSITIVE_TEST_REPOSITORY_PATH_OR_TOKEN",
    );
  });

  it.each([
    [70, false],
    [170, false],
    [170, true],
  ] as const)(
    "handles %i unrelated imports (ambiguous export: %s) with bounded reads",
    async (count, ambiguous) => {
      vi.stubGlobal("Worker", TestWorker);
      const dependencies = Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          "src/dep" + i + ".ts",
          "export const v" + i + " = " + i + ";",
        ]),
      );
      const targetText =
        Object.keys(dependencies)
          .map((_, i) => 'import "./dep' + i + '";')
          .join("\n") +
        (ambiguous
          ? "\nfunction total() { return 91; }\nexport { total };"
          : "\nexport function total() { return 91; }");
      const snapshots: Record<string, string> = {
        [path]: source,
        [targetPath]: targetText,
        ...dependencies,
      };
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_files")
          return Object.keys(snapshots).map((entry) => ({
            path: entry,
            undecodable: false,
          }));
        if (cmd === "git_pr_snapshot_file") {
          expect(args?.headSha).toBe(HEAD);
          const text = snapshots[String(args?.filePath)];
          if (text === undefined) throw new Error("Unexpected fixture");
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error("Unexpected command");
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId("new-code");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
      const result = () =>
        navigationDiagnostic.mock.calls
          .map(([event]) => event)
          .findLast((event) => event.stage === "result");
      if (ambiguous) {
        await waitFor(
          () =>
            expect(result()).toMatchObject({
              mode: "definition",
              stage: "result",
              outcome: "failed",
              reason: "file_limit",
              reads: 160,
            }),
          { timeout: 10000 },
        );
        expect(screen.queryByRole("region", { name: "Definition" })).toBeNull();
      } else {
        const view = await screen.findByRole(
          "region",
          { name: "Definition" },
          { timeout: 10000 },
        );
        expect(view).toHaveTextContent("return 91");
        expect(result()).toMatchObject({
          mode: "definition",
          stage: "result",
          outcome: "success",
          reads: 2,
        });
      }
      expect(navigationDiagnostic).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: "definition",
          stage: "api_file",
        }),
      );
      expect(JSON.stringify(navigationDiagnostic.mock.calls)).not.toContain(
        targetPath,
      );
    },
    20000,
  );
});

describe("go to definition in a Review tab", () => {
  it("finds literal text in the pinned cross-repository source tab", async () => {
    const text =
      "export const symbol = 'test';\n" +
      "// context\n".repeat(350) +
      "export const second = 'test';";
    const invoke = vi.fn(
      async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_code_snapshot_file") {
          expect(args).toEqual({
            repoPath: "/package",
            revision: HEAD,
            filePath: targetPath,
          });
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      },
    );
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        invoke(cmd, args) as Promise<T>,
    });
    function SourceTab() {
      useHotkeysListener();
      return (
        <RepositorySourcePanel
          repoPath="/package"
          snapshot={{
            commit: HEAD,
            path: targetPath,
            line: 1,
            column: 0,
            label: "Package source",
          }}
          tabId="test"
        />
      );
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SourceTab />
      </QueryClientProvider>,
    );
    const host = await screen.findByLabelText("File content");
    const modifier = isMac ? "Meta" : "Control";
    await userEvent.keyboard(`{${modifier}>}f{/${modifier}}`);
    const input = screen.getByRole("searchbox", { name: "Find in file" });
    fireEvent.change(input, { target: { value: "'test'" } });
    expect(await screen.findByText("1 of 2")).toBeVisible();
    expect(host.querySelector("[data-source-find-active]")).toHaveTextContent(
      "'test'",
    );
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("2 of 2");
    expect(
      host.querySelector(
        "[data-paged-source-line='351'] [data-source-find-active]",
      ),
    ).toHaveTextContent("'test'");
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("opens a unique verified new-side source through the file browser while old-side stays in Peek", async () => {
    vi.stubGlobal("Worker", TestWorker);
    const target = "export function total() { return 42; }";
    const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "git_pr_snapshot_comparison")
        return { baseSha: BASE, headSha: HEAD, oldPath: path };
      if (cmd === "git_pr_snapshot_files")
        return [path, targetPath].map((entry) => ({
          path: entry,
          undecodable: false,
        }));
      if (cmd === "git_pr_snapshot_file") {
        const text = args?.filePath === targetPath ? target : source;
        return { base64: btoa(text), size: text.length, tooLarge: false };
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        run(cmd, args) as Promise<T>,
    });
    const open = vi.fn(() => true);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DefinitionSourceOpenContext.Provider value={{ open }}>
          <Fixture />
        </DefinitionSourceOpenContext.Provider>
      </QueryClientProvider>,
    );
    const jump = (side: "new" | "old") => {
      const code = screen.getByTestId(`${side}-code`);
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
    };
    jump("new");
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining({
          path: targetPath,
          sha: HEAD,
          text: target,
          line: 1,
        }),
      ),
    );
    expect(screen.queryByRole("region", { name: "Definition" })).toBeNull();
    jump("old");
    expect(
      await screen.findByRole("region", { name: "Definition" }),
    ).toBeVisible();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("routes Cmd/Ctrl+F into an unchanged definition and finds matches across source pages", async () => {
    vi.stubGlobal("Worker", TestWorker);
    const target = [
      "export function total() { return 'needle'; }",
      ...Array.from({ length: 350 }, () => "// context"),
      "export const later = 'needle';",
    ].join("\n");
    const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "git_pr_snapshot_comparison")
        return { baseSha: BASE, headSha: HEAD, oldPath: path };
      if (cmd === "git_pr_snapshot_files")
        return [path, targetPath].map((entry) => ({
          path: entry,
          undecodable: false,
        }));
      if (cmd === "git_pr_snapshot_file") {
        expect(args?.headSha).toBe(HEAD);
        const text = args?.filePath === targetPath ? target : source;
        return { base64: btoa(text), size: text.length, tooLarge: false };
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        run(cmd, args) as Promise<T>,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture withFind />
      </QueryClientProvider>,
    );
    const code = screen.getByTestId("new-code");
    const original = screen.getByTestId("review-scroll");
    original.scrollTop = 120;
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({
        offsetNode: code.firstChild,
        offset: displayed.indexOf("total"),
      }),
    });
    fireEvent.contextMenu(code);
    fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
    const view = await screen.findByRole("region", { name: "Definition" });
    const modifier = isMac ? "Meta" : "Control";
    await userEvent.keyboard(`{${modifier}>}f{/${modifier}}`);
    const input = within(view).getByRole("searchbox", { name: "Find in file" });
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
    fireEvent.change(input, { target: { value: "needle" } });
    expect(await within(view).findByText("1 of 2")).toBeVisible();
    expect(view.querySelector("[data-source-find-active]")).toHaveTextContent(
      "needle",
    );
    expect(view.querySelector("[data-peek-line='352']")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await within(view).findByText("2 of 2")).toBeVisible();
    expect(
      view.querySelector("[data-peek-line='352'] [data-source-find-active]"),
    ).toHaveTextContent("needle");
    fireEvent.click(
      within(view).getByRole("button", { name: "Previous lines" }),
    );
    expect(view.querySelector("[data-peek-line='1'] mark")).toHaveTextContent(
      "needle",
    );
    expect(view.querySelector("[data-peek-line='352']")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(await within(view).findByText("1 of 2")).toBeVisible();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(within(view).queryByRole("searchbox")).toBeNull();
    expect(view.querySelector("mark")).toBeNull();
    fireEvent.click(
      within(view).getByRole("button", { name: "Back to review" }),
    );
    expect(original.scrollTop).toBe(120);
    expect(
      screen.getByRole("textbox", { name: "Unsent review draft" }),
    ).toHaveValue("Keep this draft");
  });

  it.each(["old", "new"] as const)(
    "opens a provable %s-side same-file definition despite a full dependency budget",
    async (side) => {
      vi.stubGlobal("Worker", TestWorker);
      const sha = side === "old" ? BASE : HEAD;
      const value = side === "old" ? 37 : 90;
      const imports = Array.from({ length: 60 }, (_, i) => i);
      const source =
        imports.map((i) => `import "./dep${i}";`).join(" ") +
        ` function total() { return ${value}; }\n` +
        displayed;
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_comparison")
          return { baseSha: BASE, headSha: HEAD, oldPath: path };
        if (cmd === "git_pr_snapshot_files")
          return [path, ...imports.map((i) => `src/dep${i}.ts`)].map(
            (entry) => ({
              path: entry,
              undecodable: false,
            }),
          );
        if (cmd === "git_pr_snapshot_file") {
          expect(args?.headSha).toBe(sha);
          expect(args?.filePath).toBe(path);
          return { base64: btoa(source), size: source.length, tooLarge: false };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId(`${side}-code`);
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
      const view = await screen.findByRole("region", { name: "Definition" });
      expect(view).toHaveTextContent(`${path}:1`);
      expect(view).toHaveTextContent(sha.slice(0, 8));
      expect(view).toHaveTextContent(`return ${value}`);
      expect(
        run.mock.calls.filter(([cmd]) => cmd === "git_pr_snapshot_file"),
      ).toHaveLength(1);
    },
  );

  it.each([
    ["old", "HEAD", HEAD, "HEAD"],
    ["new", "index", "index", "Index"],
    ["new", "worktree", "worktree", "Working copy"],
    ["old", `${HEAD}~1`, BASE, "Parent"],
    ["new", HEAD, HEAD, "Commit"],
  ])(
    "uses the %s local side from %s, reading %s",
    async (side, revision, expected, label) => {
      vi.stubGlobal("Worker", TestWorker);
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_code_snapshot_listing") {
          expect(args?.revision).toBe(revision);
          return {
            revision: expected,
            paths: track.map((path) => ({ path, undecodable: false })),
          };
        }
        if (cmd === "git_code_snapshot_file") {
          expect(args?.revision).toBe(expected);
          const text =
            headFiles[String(args?.filePath) as keyof typeof headFiles];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error(`Not a local snapshot command: ${cmd}`);
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      const scope = side === "old" ? { old: revision } : { new: revision };
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture local={scope} />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId(`${side}-code`);
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Find References" }));
      const panel = await screen.findByRole("region", {
        name: "Find References",
      });
      expect(panel).toHaveTextContent(label);
      expect(run.mock.calls.some(([cmd]) => cmd.startsWith("git_pr_"))).toBe(
        false,
      );
    },
  );

  it.each(["old", "new"] as const)(
    "finds %s-side references in unchanged files and restores the review",
    async (side) => {
      vi.stubGlobal("Worker", TestWorker);
      const sha = side === "old" ? BASE : HEAD;
      const caller = "src/retry.ts";
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_comparison")
          return { baseSha: BASE, headSha: HEAD, oldPath: path };
        if (cmd === "git_pr_snapshot_files")
          return [...track, caller].map((entry) => ({
            path: entry,
            undecodable: false,
          }));
        if (cmd === "git_pr_snapshot_file") {
          if (args?.headSha !== sha) throw new Error("Wrong snapshot");
          const files = {
            ...(side === "old" ? baseFiles : headFiles),
            [caller]:
              'import { total } from "./math";\nexport const retry = total();',
          };
          const text = files[String(args?.filePath) as keyof typeof files];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId(`${side}-code`);
      const scroller = screen.getByTestId("review-scroll");
      scroller.scrollTop = 120;
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Find References" }));
      const view = await screen.findByRole("region", {
        name: "Find References",
      });
      expect(view).toHaveTextContent(sha.slice(0, 8));
      const group = within(view).getByRole("group", {
        name: "Unchanged files",
      });
      fireEvent.click(
        within(group).getByRole("button", { name: /retry.ts:2/ }),
      );
      expect(view).toHaveTextContent("export const retry = total();");
      const handle = within(view).getByRole("button", {
        name: "Resize Find References",
      });
      const previous = localStorage.getItem("gd-find-references-width");
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
      expect(view.style.width).toBe("min(100%, 392px)");
      expect(
        fireEvent.keyDown(handle, { key: "ArrowLeft", altKey: true }),
      ).toBe(true);
      expect(view.style.width).toBe("min(100%, 392px)");
      fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 420 });
      fireEvent.pointerMove(handle, { pointerId: 1, clientX: 380 });
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect(view.style.width).toBe("min(100%, 432px)");
      fireEvent.click(
        within(view).getByRole("button", { name: "Back to review" }),
      );
      expect(
        screen.getByRole("textbox", { name: "Unsent review draft" }),
      ).toHaveValue("Keep this draft");
      expect(scroller.scrollTop).toBe(120);
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Find References" }));
      const reopened = await screen.findByRole("region", {
        name: "Find References",
      });
      expect(reopened.style.width).toBe("min(100%, 432px)");
      if (previous === null)
        localStorage.removeItem("gd-find-references-width");
      else localStorage.setItem("gd-find-references-width", previous);
    },
  );

  it.each(["old", "new"] as const)(
    "uses the %s snapshot for a target outside the changed-file list and returns to review",
    async (side) => {
      vi.stubGlobal("Worker", TestWorker);
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_comparison")
          return { baseSha: BASE, headSha: HEAD, oldPath: path };
        if (cmd === "git_pr_snapshot_files")
          return track.map((entry) => ({ path: entry, undecodable: false }));
        if (cmd === "git_pr_snapshot_file") {
          const snapshot =
            args?.headSha === BASE
              ? baseFiles
              : args?.headSha === HEAD
                ? headFiles
                : null;
          if (!snapshot) throw new Error("live checkout read");
          const text =
            snapshot[String(args?.filePath) as keyof typeof headFiles];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId(`${side}-code`);
      const scroller = screen.getByTestId("review-scroll");
      scroller.scrollTop = 120;
      const originalRow = code.closest("[data-diff-file-path]");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      if (side === "old") {
        fireEvent.contextMenu(code);
        fireEvent.click(
          screen.getByRole("button", { name: "Go to definition" }),
        );
      } else {
        const event = createEvent.click(code);
        Object.defineProperty(event, "getModifierState", {
          value: (key: string) => key === (isMac ? "Meta" : "Control"),
        });
        fireEvent(code, event);
      }
      const view = await screen.findByRole("region", { name: "Definition" });
      const commit = side === "old" ? BASE : HEAD;
      expect(view).toHaveTextContent(`${targetPath}:${side === "old" ? 3 : 1}`);
      expect(view).toHaveTextContent(commit.slice(0, 8));
      expect(view).toHaveTextContent(
        side === "old" ? "return 37" : "return 90",
      );
      expect(run).toHaveBeenCalledWith("git_pr_snapshot_file", {
        repoPath: "/repo",
        headSha: commit,
        filePath: targetPath,
        lens: "origin",
      });
      const definition = view.querySelector<HTMLElement>(
        side === "old"
          ? '[data-peek-line="3"] [data-peek-content]'
          : '[data-peek-line="2"] [data-peek-content]',
      );
      if (!definition) throw new Error("Missing definition code");
      const walker = document.createTreeWalker(
        definition,
        NodeFilter.SHOW_TEXT,
      );
      let node = walker.nextNode();
      while (node && !node.textContent?.includes("leaf"))
        node = walker.nextNode();
      if (!node) throw new Error("Missing referenced symbol");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: node,
          offset: node?.textContent?.indexOf("leaf"),
        }),
      });
      const event = createEvent.click(node.parentElement ?? definition);
      Object.defineProperty(event, "getModifierState", {
        value: (key: string) => key === (isMac ? "Meta" : "Control"),
      });
      fireEvent(node.parentElement ?? definition, event);
      const leaf = await screen.findByText(`${leafPath}:1`);
      const nested = screen.getByRole("region", { name: "Definition" });
      expect(leaf).toBeVisible();
      expect(nested).toHaveTextContent(
        side === "old" ? "return 123" : "return 456",
      );
      expect(run).toHaveBeenCalledWith(
        "git_pr_snapshot_file",
        expect.objectContaining({ headSha: commit, filePath: leafPath }),
      );
      fireEvent.click(
        within(nested).getByRole("button", { name: "Back in Peek history" }),
      );
      expect(
        screen.getByText(`${targetPath}:${side === "old" ? 3 : 1}`),
      ).toBeVisible();
      fireEvent.click(
        screen.getByRole("button", { name: "Forward in Peek history" }),
      );
      expect(screen.getByText(`${leafPath}:1`)).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
      expect(
        screen.getByRole("textbox", { name: "Unsent review draft" }),
      ).toHaveValue("Keep this draft");
      expect(screen.queryByRole("region", { name: "Definition" })).toBeNull();
      expect(code).toBeInTheDocument();
      expect(scroller.scrollTop).toBe(120);
      await waitFor(() => expect(originalRow).toHaveFocus());
      fireEvent.click(screen.getByRole("button", { name: "Quick Open" }));
      expect(
        await screen.findByRole("button", { name: leafPath }),
      ).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Changed files" }));
      expect(screen.queryByRole("button", { name: leafPath })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "MR snapshot" }));
      const input = screen.getByRole("textbox", {
        name: "Find a file by path",
      });
      fireEvent.change(input, { target: { value: "math.ts:2" } });
      fireEvent.keyDown(input, { key: "Enter" });
      const quick = await screen.findByRole("region", { name: "Definition" });
      expect(quick).toHaveTextContent(`${targetPath}:2`);
      expect(quick).toHaveTextContent("return 90");
      expect(quick).toHaveTextContent(HEAD.slice(0, 8));
      fireEvent.change(
        within(quick).getByRole("textbox", {
          name: "Find symbol in this file",
        }),
        { target: { value: "@total" } },
      );
      fireEvent.click(
        await within(quick).findByRole("button", { name: "total · 1" }),
      );
      expect(quick).toHaveTextContent(`${targetPath}:1`);
    },
  );
});

it.each(["tracked", "missing", "duplicate"] as const)(
  "keeps a known workspace package (%s) in the same snapshot without a source picker",
  async (kind) => {
    const packagePath = "packages/sdk/package.json";
    const target = "packages/sdk/src/index.ts";
    const manifest = '{"name":"@team/sdk","exports":"./src/index.ts"}';
    const files: Record<string, string> = {
      [path]: 'import { total } from "@team/sdk";\n' + displayed,
      [packagePath]: manifest,
      "package-lock.json":
        '{"packages":{"node_modules/@team/sdk":{"version":"git+https://git.test/team/sdk.git#cccccccccccccccccccccccccccccccccccccccc"}}}',
    };
    for (let i = 0; i < 55; i++)
      files[`packages/extra-${i}/package.json`] = JSON.stringify({
        name: `@team/extra-${i}`,
      });
    if (kind !== "missing")
      files[target] = "export function total() { return 42; }";
    if (kind === "duplicate") {
      files["packages/duplicate/package.json"] = manifest;
      files["packages/duplicate/src/index.ts"] =
        "export function total() { return 99; }";
    }
    settingsMock.repos = [{ path: "/package", name: "sdk" }];
    vi.stubGlobal("Worker", TestWorker);
    const info = vi.spyOn(toast, "info").mockImplementation(() => "");
    const invoke = vi.fn(
      async (command: string, args?: Record<string, unknown>) => {
        if (args?.repoPath !== "/repo")
          throw new Error("unexpected repository");
        if (command === "git_code_snapshot_listing")
          return {
            revision: HEAD,
            paths: Object.keys(files).map((path) => ({
              path,
              undecodable: false,
            })),
          };
        if (command === "git_code_snapshot_file") {
          const text = files[String(args.filePath)];
          if (text === undefined) throw new Error("unexpected snapshot path");
          return { size: text.length, base64: btoa(text), tooLarge: false };
        }
        throw new Error(command);
      },
    );
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        invoke(cmd, args) as Promise<T>,
    });
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture local={{ new: HEAD }} />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId("new-code");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
      if (kind === "tracked") {
        const preview = await screen.findByRole("region", {
          name: "Definition",
        });
        expect(preview).toHaveTextContent(`${target}:1`);
        expect(preview).toHaveTextContent("return 42");
      } else {
        await waitFor(() =>
          expect(info).toHaveBeenCalledWith(
            "No definition found for this workspace package in the selected revision.",
          ),
        );
      }
      expect(
        screen.queryByText("Choose source revision"),
      ).not.toBeInTheDocument();
      expect(
        invoke.mock.calls.every(([, args]) => args?.repoPath === "/repo"),
      ).toBe(true);
      expect(
        invoke.mock.calls.some(
          ([, args]) => args?.filePath === "package-lock.json",
        ),
      ).toBe(false);
    } finally {
      info.mockRestore();
    }
  },
);

it.each([
  "commit",
  "version-tag",
  "public-metadata",
  "private-unbuilt",
  "pinned",
] as const)(
  "uses %s to open the exact external definition without replacing the diff",
  async (kind) => {
    const commit = "c".repeat(40);
    const target = "packages/sdk/src/index.ts";
    const manifest = "packages/sdk/package.json";
    settingsMock.repos = [{ path: "/package", name: "sdk" }];
    const repoUrl = "https://github.com/team/sdk";
    const tarball =
      kind === "pinned"
        ? `git+${repoUrl}.git#${commit}`
        : kind === "private-unbuilt"
          ? "https://npm.example.test/sdk-2.4.1.tgz"
          : "https://registry.npmjs.org/@team/sdk/-/sdk-2.4.1.tgz";
    settingsMock.registryFetch.mockClear();
    vi.stubGlobal("Worker", TestWorker);
    const invoke = vi.fn(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "git_remote_url") return repoUrl;
        if (command === "git_code_source_commit") {
          if (
            kind === "version-tag" &&
            args?.name !== "v2.4.1" &&
            args?.ref !== "v2.4.1"
          )
            throw new Error("Tag does not exist");
          return commit;
        }
        if (command === "git_code_source_refs") return ["v2.4.1"];
        if (command === "git_code_snapshot_listing") {
          const external = args?.repoPath === "/package";
          return {
            revision: external ? commit : HEAD,
            paths: (external
              ? [
                  target,
                  manifest,
                  ...(kind === "private-unbuilt"
                    ? ["packages/sdk/tsconfig.json"]
                    : []),
                ]
              : [
                  path,
                  "package-lock.json",
                  ...(kind === "pinned" ? ["src/package-lock.json"] : []),
                ]
            ).map((path) => ({
              path,
              undecodable: false,
            })),
          };
        }
        if (command === "git_code_snapshot_file") {
          const text =
            args?.repoPath === "/repo"
              ? String(args?.filePath).endsWith("package-lock.json")
                ? JSON.stringify({
                    lockfileVersion: 3,
                    packages: {
                      "": { name: "consumer" },
                      ...(kind === "pinned"
                        ? {
                            "node_modules/other/node_modules/@team/sdk": {
                              version: "99.0.0",
                              resolved:
                                "https://registry.example.test/wrong.tgz",
                            },
                          }
                        : {}),
                      "node_modules/@team/sdk": {
                        version: "2.4.1",
                        resolved: tarball,
                        integrity:
                          kind === "public-metadata" ? "fixture" : undefined,
                      },
                    },
                  })
                : 'import { total } from "@team/sdk";\n' + displayed
              : args?.filePath === manifest
                ? kind === "public-metadata"
                  ? '{"name":"@team/sdk","version":"2.4.1","types":"./dist/index.d.ts","source":"./src/index.ts"}'
                  : kind === "private-unbuilt"
                    ? '{"name":"@team/sdk","version":"2.4.1","types":"es/index.d.ts","main":"es/index.js"}'
                    : '{"name":"@team/sdk","version":"2.4.1","exports":"./src/index.ts"}'
                : args?.filePath === "packages/sdk/tsconfig.json"
                  ? '{"compilerOptions":{"rootDir":"src","declarationDir":"es","declaration":true,"emitDeclarationOnly":true},"include":["src/**/*.ts"]}'
                  : "\nexport function total() { return 91; }";
          return { size: text.length, base64: btoa(text), tooLarge: false };
        }
        throw new Error(command);
      },
    );
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        invoke(cmd, args) as Promise<T>,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture local={{ new: HEAD }} />
      </QueryClientProvider>,
    );
    const code = screen.getByTestId("new-code");
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({
        offsetNode: code.firstChild,
        offset: displayed.indexOf("total"),
      }),
    });
    fireEvent.contextMenu(code);
    fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
    if (kind !== "pinned") {
      await screen.findByText("Choose source revision");
      expect(screen.getByText(/npm lock metadata/)).toBeInTheDocument();
      if (kind === "commit")
        fireEvent.click(screen.getByRole("button", { name: "Commit" }));
      fireEvent.change(screen.getByLabelText("Repository"), {
        target: { value: "/package" },
      });
      if (kind === "commit") {
        fireEvent.change(screen.getByLabelText("Full commit ID"), {
          target: { value: commit },
        });
        fireEvent.click(screen.getByRole("button", { name: "Open source" }));
      } else {
        fireEvent.click(
          screen.getByRole("button", { name: "Use matching version tag" }),
        );
      }
    }
    await waitFor(() =>
      expect(focusedRepositorySource(useUiStore.getState())).toMatchObject({
        repoPath: "/package",
        sourceSnapshot: { commit, path: target, line: 2 },
      }),
    );
    if (kind === "pinned") {
      expect(
        screen.queryByText("Choose source revision"),
      ).not.toBeInTheDocument();
      expect(
        invoke.mock.calls.some(
          ([, args]) => args?.filePath === "src/package-lock.json",
        ),
      ).toBe(true);
      expect(
        invoke.mock.calls.some(
          ([, args]) => args?.filePath === "package-lock.json",
        ),
      ).toBe(false);
    }
    expect(settingsMock.registryFetch).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Unsent review draft")).toHaveValue(
      "Keep this draft",
    );
  },
);

it.each(["pnpm", "pnp"] as const)(
  "routes %s lock metadata to explicit source selection without reading artifacts",
  async (manager) => {
    settingsMock.repos = [{ path: "/package", name: "sdk" }];
    settingsMock.registryFetch.mockClear();
    const files: Record<string, string> = {
      [path]: 'import { total } from "@team/sdk";\n' + displayed,
      "package.json": '{"name":"consumer","dependencies":{"@team/sdk":"^2"}}',
    };
    if (manager === "pnpm")
      files["pnpm-lock.yaml"] = `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      '@team/sdk': {specifier: ^2, version: 2.4.1}
packages:
  '@team/sdk@2.4.1': {}
snapshots:
  '@team/sdk@2.4.1': {}
`;
    else {
      files[".pnp.cjs"] = "throw new Error('must never read')";
      files[".pnp.data.json"] = JSON.stringify({
        ignorePatternData: null,
        enableTopLevelFallback: false,
        packageRegistryData: [
          [
            null,
            [
              [
                null,
                {
                  packageLocation: "./",
                  packageDependencies: [["@team/sdk", "npm:2.4.1"]],
                  linkType: "SOFT",
                },
              ],
            ],
          ],
          [
            "@team/sdk",
            [
              [
                "npm:2.4.1",
                {
                  packageLocation:
                    "./.yarn/cache/sdk.zip/node_modules/@team/sdk/",
                  packageDependencies: [],
                  linkType: "HARD",
                },
              ],
            ],
          ],
        ],
      });
    }
    vi.stubGlobal("Worker", TestWorker);
    const invoke = vi.fn(
      async (command: string, args?: Record<string, unknown>) => {
        expect(args?.repoPath).toBe("/repo");
        if (command === "git_code_snapshot_listing")
          return {
            revision: HEAD,
            paths: Object.keys(files).map((path) => ({
              path,
              undecodable: false,
            })),
          };
        if (command === "git_code_snapshot_file") {
          expect(args?.revision).toBe(HEAD);
          expect(args?.filePath).not.toBe(".pnp.cjs");
          const text = files[String(args?.filePath)];
          if (text === undefined) throw Error("unknown path");
          return { size: text.length, base64: btoa(text), tooLarge: false };
        }
        throw Error(command);
      },
    );
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        invoke(cmd, args) as Promise<T>,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture local={{ new: HEAD }} />
      </QueryClientProvider>,
    );
    const code = screen.getByTestId("new-code");
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({
        offsetNode: code.firstChild,
        offset: displayed.indexOf("total"),
      }),
    });
    fireEvent.contextMenu(code);
    fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
    await screen.findByText("Choose source revision");
    expect(
      screen.getByText(
        manager === "pnpm" ? /pnpm lock metadata/ : /Yarn PnP lock metadata/,
      ),
    ).toHaveTextContent("source not verified");
    expect(settingsMock.registryFetch).not.toHaveBeenCalled();
    expect(focusedRepositorySource(useUiStore.getState())).toBeNull();
  },
);

function UnchangedMrSource() {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <ReviewDefinitionNavigation
        contentRef={contentRef}
        scope={{
          repoPath: "/repo",
          number: 7,
          headSha: HEAD,
          lens: "origin",
          path,
          enabled: true,
          comparisonSupported: false,
        }}
      />
      <div ref={contentRef}>
        <PrSourceFile
          repoPath="/repo"
          headSha={HEAD}
          path={path}
          reportRead={() => undefined}
        />
      </div>
    </>
  );
}

it.each([
  ["worktree", "Go to definition", "Definition"],
  ["commit", "Find References", "Find References"],
  ["mr", "Go to definition", "Definition"],
] as const)(
  "opens the %s unchanged source with %s",
  async (kind, action, region) => {
    vi.stubGlobal("Worker", TestWorker);
    const revision = kind === "worktree" ? "worktree" : HEAD;
    const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      const paths = track.map((path) => ({ path, undecodable: false }));
      if (cmd === "git_code_snapshot_listing" && kind !== "mr") {
        expect(args?.revision).toBe(revision);
        return { revision, paths };
      }
      if (cmd === "git_pr_snapshot_files" && kind === "mr") return paths;
      if (cmd === "git_pr_snapshot_file" && kind === "mr")
        expect(args?.headSha).toBe(HEAD);
      else if (cmd === "git_code_snapshot_file" && kind !== "mr")
        expect(args?.revision).toBe(revision);
      else if (cmd === "git_file_base64" && kind !== "mr")
        expect(args?.rev).toBe(kind === "worktree" ? null : HEAD);
      else throw new Error(cmd);
      const text = headFiles[String(args?.filePath) as keyof typeof headFiles];
      return {
        base64: btoa(text),
        size: text.length,
        tooLarge: false,
        mime: null,
      };
    });
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        run(cmd, args) as Promise<T>,
    });
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        {kind === "mr" ? (
          <UnchangedMrSource />
        ) : (
          <WorktreeFilePreview
            repoPath="/repo"
            path={path}
            revision={kind === "worktree" ? null : HEAD}
            symbolChangedPaths={[targetPath]}
            embedded
          />
        )}
      </QueryClientProvider>,
    );
    const code = await waitFor(() => {
      const pre = view.container.querySelector("pre");
      if (!pre) throw new Error("Source is not rendered");
      return pre;
    });
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let match: { offsetNode: Node; offset: number } | undefined;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const offset = node.textContent?.lastIndexOf("total") ?? -1;
      if (offset >= 0) match = { offsetNode: node, offset };
    }
    expect(match).toBeDefined();
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => match,
    });
    const highlights = new Map<string, Set<Range>>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class extends Set<Range> {
        constructor(...ranges: Range[]) {
          super(ranges);
        }
      },
    );
    const readsBeforeHover = run.mock.calls.length;
    moveWithDefinitionModifier(code);
    await waitFor(() =>
      expect(
        Array.from(
          highlights.get("gd-definition-candidate") ?? [],
        )[0]?.toString(),
      ).toBe("total"),
    );
    expect(run.mock.calls.length).toBe(readsBeforeHover);
    fireEvent.keyUp(window, { key: isMac ? "Meta" : "Control" });
    expect(highlights.has("gd-definition-candidate")).toBe(false);
    fireEvent.contextMenu(code);
    fireEvent.click(screen.getByRole("button", { name: action }));
    expect(await screen.findByRole("region", { name: region })).toBeVisible();
  },
);

it("opens an unbuilt workspace package with a private registry config from a matching local version tag", async () => {
  const commit = "d".repeat(40);
  const buildRepo = "/registered/build";
  const target = "packages/sdk/src/math.ts";
  const workspace: Record<string, string> = {
    [path]: 'import { total } from "@test/sdk";\n' + displayed,
    "packages/sdk/package.json":
      '{"name":"@test/sdk","types":"./es/index.d.ts","main":"./es/index.js"}',
    "packages/sdk/tsconfig.json":
      '{"extends":"@test/build/config/tsconfig.json","compilerOptions":{"rootDir":"src","declarationDir":"es"},"include":["src/**/*.ts"]}',
    "packages/sdk/src/index.ts": 'export { total } from "./math";',
    [target]: "export function total() { return 42; }",
    "package-lock.json": JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { name: "consumer" },
        "node_modules/@test/build": {
          version: "2.4.1",
          resolved: "https://npm.example.test/build-2.4.1.tgz",
        },
      },
    }),
  };
  const external: Record<string, string> = {
    "package.json": '{"name":"@test/build","version":"2.4.1"}',
    "config/tsconfig.json": '{"extends":"./base.json"}',
    "config/base.json":
      '{"compilerOptions":{"declaration":true,"emitDeclarationOnly":true}}',
  };
  settingsMock.repos = [{ path: buildRepo, name: "build" }];
  settingsMock.registryFetch.mockClear();
  vi.stubGlobal("Worker", TestWorker);
  const invoke = vi.fn(
    async (command: string, args?: Record<string, unknown>) => {
      if (command === "git_code_source_commit") {
        expect(args?.repoPath).toBe(buildRepo);
        return commit;
      }
      const isExternal = args?.repoPath === buildRepo;
      const files = isExternal ? external : workspace;
      if (command === "git_code_snapshot_listing")
        return {
          revision: isExternal ? commit : HEAD,
          paths: Object.keys(files).map((path) => ({
            path,
            undecodable: false,
          })),
        };
      if (command === "git_code_snapshot_file") {
        expect(args?.revision).toBe(isExternal ? commit : HEAD);
        const text = files[String(args?.filePath)];
        if (text === undefined) throw new Error("untracked file");
        return { size: text.length, base64: btoa(text), tooLarge: false };
      }
      throw new Error(command);
    },
  );
  installTransport({
    invoke: <T,>(command: string, args?: Record<string, unknown>) =>
      invoke(command, args) as Promise<T>,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Fixture local={{ new: HEAD }} />
    </QueryClientProvider>,
  );
  const code = screen.getByTestId("new-code");
  Object.defineProperty(document, "caretPositionFromPoint", {
    configurable: true,
    value: () => ({
      offsetNode: code.firstChild,
      offset: displayed.indexOf("total"),
    }),
  });
  fireEvent.contextMenu(code);
  fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
  const peek = await screen.findByRole("region", { name: "Definition" });
  expect(peek).toHaveTextContent(`${target}:1`);
  expect(peek).toHaveTextContent("return 42");
  expect(screen.queryByText("Choose source revision")).not.toBeInTheDocument();
  expect(settingsMock.registryFetch).not.toHaveBeenCalled();
  expect(
    invoke.mock.calls.some(
      ([cmd, args]) =>
        cmd === "git_code_snapshot_file" &&
        args?.filePath === "config/base.json" &&
        args?.revision === commit,
    ),
  ).toBe(true);
});

describe("primary-modifier definition candidate underline", () => {
  it("underlines only the hovered identifier, with no request until click", async () => {
    const highlights = new Map<string, Set<Range>>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class extends Set<Range> {
        constructor(...ranges: Range[]) {
          super(ranges);
        }
      },
    );
    const worker = vi.fn();
    vi.stubGlobal("Worker", worker);
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <Fixture />
      </QueryClientProvider>,
    );
    const code = screen.getByTestId("new-code");
    let offset = displayed.indexOf("total") + 2;
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({ offsetNode: code.firstChild, offset }),
    });
    const name = "gd-definition-candidate";
    fireEvent.mouseMove(code);
    expect(highlights.has(name)).toBe(false);
    pressDefinitionModifier();
    await waitFor(() => {
      expect(Array.from(highlights.get(name) ?? [])[0]?.toString()).toBe(
        "total",
      );
    });
    expect(worker).not.toHaveBeenCalled();
    offset = displayed.indexOf("result") + 2;
    moveWithDefinitionModifier(code);
    await waitFor(() => {
      expect(Array.from(highlights.get(name) ?? [])[0]?.toString()).toBe(
        "result",
      );
    });
    expect(
      navigationDiagnostic.mock.calls.filter(
        ([event]) => event.stage === "hover",
      ),
    ).toHaveLength(1);
    offset = displayed.indexOf("const") + 1;
    moveWithDefinitionModifier(code);
    await waitFor(() => expect(highlights.has(name)).toBe(false));
    offset = displayed.indexOf("total") + 1;
    moveWithDefinitionModifier(code);
    await waitFor(() => expect(highlights.has(name)).toBe(true));
    fireEvent.keyUp(window, { key: isMac ? "Meta" : "Control" });
    expect(highlights.has(name)).toBe(false);
    moveWithDefinitionModifier(code);
    await waitFor(() => expect(highlights.has(name)).toBe(true));
    fireEvent.blur(window);
    expect(highlights.has(name)).toBe(false);
    moveWithDefinitionModifier(code);
    await waitFor(() => expect(highlights.has(name)).toBe(true));
    fireEvent.mouseLeave(screen.getByTestId("review-scroll"));
    expect(highlights.has(name)).toBe(false);
    moveWithDefinitionModifier(code);
    await waitFor(() => expect(highlights.has(name)).toBe(true));
    code
      .closest("[data-diff-file-path]")
      ?.setAttribute("data-diff-head-sha", BASE);
    await waitFor(() => expect(highlights.has(name)).toBe(false));
    moveWithDefinitionModifier(code);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(highlights.has(name)).toBe(false);
    expect(worker).not.toHaveBeenCalled();
  });

  it("joins split syntax spans and removes the highlight when navigation is disabled", async () => {
    const highlights = new Map<string, Set<Range>>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class extends Set<Range> {
        constructor(...ranges: Range[]) {
          super(ranges);
        }
      },
    );
    const client = new QueryClient();
    const fixture = (enabled: boolean) => (
      <QueryClientProvider client={client}>
        <Fixture splitSymbol enabled={enabled} />
      </QueryClientProvider>
    );
    const view = render(fixture(true));
    const node = screen.getByTestId("symbol-left");
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({ offsetNode: node.firstChild, offset: 1 }),
    });
    moveWithDefinitionModifier(node);
    await waitFor(() =>
      expect(
        Array.from(
          highlights.get("gd-definition-candidate") ?? [],
        )[0]?.toString(),
      ).toBe("total"),
    );
    view.rerender(fixture(false));
    expect(highlights.has("gd-definition-candidate")).toBe(false);
  });

  it("keeps punctuation, comments, strings and keywords out of hover affordances", () => {
    const line = 'const value = "ignore"; // comment';
    expect(definitionCandidate(line, line.indexOf("value") + 1)).toEqual({
      start: 6,
      end: 11,
    });
    for (const token of ["const", "=", "ignore", "comment"])
      expect(
        definitionCandidate(
          line,
          line.indexOf(token) + (token.length > 1 ? 1 : 0),
        ),
      ).toBeNull();
    expect(definitionCandidate("this.property", 7)).toEqual({
      start: 5,
      end: 13,
    });
  });
});
