import { createHash, webcrypto } from "node:crypto";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HighlightedCode } from "@/features/diff/HighlightedCode";
import {
  ProjectTaskGutter,
  useVisibleProjectTasks,
} from "@/features/project-tools/ProjectTaskGutter";
import {
  ProjectToolsProvider,
  ProjectToolsRail,
} from "@/features/project-tools/ProjectToolsRail";

const mocks = vi.hoisted(() => ({ builtin: "enabled", invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@/features/extensions/builtins", () => ({
  useBuiltinStatus: () => mocks.builtin,
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: mocks.invoke }));
vi.mock("@/lib/i18n/runtime", () => ({ useT: () => (v: string) => v }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
// The JSON file uses the real HighlightedCode highlight.js path, not Shiki's
// unrelated heavy grammars. The real source caret/number gutter are mounted.
vi.mock("@/features/diff/shiki-highlighter", () => ({
  ensureBuiltinShikiLang: vi.fn(),
  highlightShikiSource: vi.fn(),
  isBuiltinShikiLang: () => false,
  isShikiLang: () => false,
}));
const source =
  '{\r\n  "name":"root",\r\n  "packageManager":"npm@10.0.0",\r\n  "scripts": {\r\n    "build": "synthetic build", "test": "synthetic test",\r\n    "lint": "synthetic lint"\r\n  }\r\n}';
const digest = createHash("sha256").update(source).digest("hex");
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function setup(repoPath: string, n: number, complete = true) {
  const a = {
    repoPath,
    registrationId: id(n),
    leaseId: id(n + 1),
    worktreeId: id(n + 2),
  };
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "project_tools_begin") return { requestId: id(n + 3) };
    if (command === "project_tools_activate") return a;
    if (command === "project_tools_scan")
      return {
        identity: {
          checkoutId: a.registrationId,
          worktreeId: a.worktreeId,
          generation: a.leaseId,
          revision: id(n + 4),
        },
        complete,
        files: [{ path: "package.json", digest, text: source }],
      };
  });
}
type Props = {
  repoPath: string;
  path?: string;
  text?: string;
  revision?: string | null;
  fresh?: boolean;
  numbered?: boolean;
  readRevision?: number;
  active?: boolean;
  raw?: string;
};
function Source({
  repoPath,
  path = "package.json",
  text = source,
  revision = null,
  fresh = true,
  numbered = true,
  readRevision = 1,
  raw = text,
}: Props) {
  const { tasks, unavailable } = useVisibleProjectTasks({
    repoPath,
    path,
    revision,
    source: text,
    base64: Buffer.from(raw).toString("base64"),
    readRevision,
    fresh,
    numbered,
  });
  return (
    <section>
      {unavailable && <p role="status">Source revision unavailable</p>}
      <HighlightedCode
        path={path}
        content={text}
        language="json"
        lineNumbers
        findSource
        lineAnnotations={
          tasks.length ? <ProjectTaskGutter tasks={tasks} /> : undefined
        }
      />
    </section>
  );
}
function Workspace(props: Props) {
  return (
    <ProjectToolsProvider
      repoPath={props.repoPath}
      active={props.active ?? true}
    >
      <ProjectToolsRail
        repoPath={props.repoPath}
        active={props.active ?? true}
      />
      <Source {...props} />
    </ProjectToolsProvider>
  );
}
beforeEach(() => {
  mocks.builtin = "enabled";
  mocks.invoke.mockReset();
  vi.stubGlobal("crypto", webcrypto);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("project tasks on exact read-only source", () => {
  it("shares a single native scan and exact task IDs with nested rail; same-line scripted keys and CRLF positions remain exact", async () => {
    const repoPath = "/checkout/gutter-1";
    setup(repoPath, 1000);
    const { container } = render(<Workspace repoPath={repoPath} />);
    const code = container.querySelector("[data-find-source]");
    expect(code?.getAttribute("tabindex")).toBe("0");
    fireEvent.click(screen.getByText("Activate Project Tools"));
    fireEvent.click(await screen.findByRole("button", { name: "NPM Scripts" }));
    fireEvent.click(screen.getByRole("button", { name: "root" }));
    const gutter = await screen.findByRole("group", {
      name: "Project task locations",
    });
    const rail = container.querySelector("[data-project-tools-rail]");
    expect(rail).toBeTruthy();
    const ids = (node: Element) =>
      [...node.querySelectorAll("[data-project-task-id]")]
        .map((v) => v.getAttribute("data-project-task-id"))
        .sort();
    expect(ids(gutter)).toEqual(ids(rail as Element));
    expect(ids(gutter)).toHaveLength(3);
    const line5 = gutter.querySelector<HTMLElement>(
      '[data-project-task-line="5"]',
    );
    const line6 = gutter.querySelector<HTMLElement>(
      '[data-project-task-line="6"]',
    );
    expect(line5?.querySelectorAll("[data-project-task-id]")).toHaveLength(2);
    expect(line6?.querySelectorAll("[data-project-task-id]")).toHaveLength(1);
    expect(line5?.style.top).toContain("6.5em");
    expect(line6?.style.top).toContain("8.125em");
    expect(gutter.querySelector("button,[tabindex]")).toBeNull();
    expect(within(gutter).getAllByRole("note")).toHaveLength(3);
    expect(
      container.querySelector("[data-source-line-numbers]")?.textContent,
    ).toBe("1\n2\n3\n4\n5\n6\n7\n8");
    // Actual source is the same DOM island and string; the adjacent gutter
    // is excluded from source find/selection and does not steal its focus.
    expect(container.querySelector("[data-find-source]")).toBe(code);
    expect(code?.textContent?.replace(/\r\n/g, "\n")).toBe(
      source.replace(/\r\n/g, "\n"),
    );
    expect(
      mocks.invoke.mock.calls.filter(([c]) => c === "project_tools_scan"),
    ).toHaveLength(1);
  });
  it("drops old proof immediately for changed bytes, stale query, historical source, mismatched path or large virtual view", async () => {
    const repoPath = "/checkout/gutter-2";
    setup(repoPath, 1100);
    const { rerender, container } = render(<Workspace repoPath={repoPath} />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await screen.findByRole("group", { name: "Project task locations" });
    rerender(<Workspace repoPath={repoPath} fresh={false} />);
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    expect(screen.getByText("Source revision unavailable")).toBeTruthy();
    rerender(<Workspace repoPath={repoPath} revision="head" />);
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    rerender(<Workspace repoPath={repoPath} numbered={false} />);
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    rerender(<Workspace repoPath={repoPath} path="nested/package.json" />);
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    rerender(
      <Workspace
        repoPath={repoPath}
        text={source.replace("build", "other")}
        readRevision={2}
      />,
    );
    await screen.findByText("Source revision unavailable");
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    rerender(
      <Workspace repoPath={repoPath} raw={source + " "} readRevision={3} />,
    );
    await screen.findByText("Source revision unavailable");
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    rerender(<Workspace repoPath={repoPath} readRevision={4} />);
    await screen.findByRole("group", { name: "Project task locations" });
    // No remount of the source document or reactivation when disabling builtin.
    const code = container.querySelector("[data-find-source]");
    mocks.builtin = "disabled";
    rerender(<Workspace repoPath={repoPath} readRevision={4} />);
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    expect(container.querySelector("[data-find-source]")).toBe(code);
    await waitFor(() =>
      expect(
        mocks.invoke.mock.calls.filter(([c]) => c === "project_tools_retire"),
      ).toHaveLength(1),
    );
    expect(
      mocks.invoke.mock.calls.filter(([c]) => c === "project_tools_scan"),
    ).toHaveLength(1);
  });
  it("partial catalog gives unavailable status, never runnable task annotations", async () => {
    const repoPath = "/checkout/gutter-partial";
    setup(repoPath, 1200, false);
    render(<Workspace repoPath={repoPath} />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await screen.findByText(
      "Project discovery is incomplete. Some tasks may be unavailable.",
    );
    expect(
      screen.queryByRole("group", { name: "Project task locations" }),
    ).toBeNull();
    expect(screen.getByText("Source revision unavailable")).toBeTruthy();
  });
});

it("gutter Run shares exact native observation and cannot run a historical source", async () => {
  const repoPath = "/checkout/gutter-run";
  setup(repoPath, 5000);
  const original = mocks.invoke.getMockImplementation();
  mocks.invoke.mockImplementation(async (command: string, args: unknown) => {
    if (command === "project_tools_run_capability")
      return {
        platformAvailable: true,
        available: true,
        manager: "npm",
        toolchainLabel: "npm 10.0.0",
      };
    if (command === "project_tools_run") return { runId: id(5010) };
    if (command === "project_tools_run_status")
      return { phase: "succeeded", output: "", truncated: false, exitCode: 0 };
    return original?.(command, args);
  });
  const { rerender } = render(<Workspace repoPath={repoPath} />);
  fireEvent.click(screen.getByText("Activate Project Tools"));
  const gutter = await screen.findByRole("group", {
    name: "Project task locations",
  });
  fireEvent.click(
    await within(gutter).findByRole("button", { name: "Run lint" }),
  );
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_run", {
      leaseId: id(5001),
      revision: id(5004),
      manifestPath: "package.json",
      manifestDigest: digest,
      script: "lint",
    }),
  );
  rerender(<Workspace repoPath={repoPath} revision="old-commit" />);
  expect(
    screen.queryByRole("group", { name: "Project task locations" }),
  ).toBeNull();
});
