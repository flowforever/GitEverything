import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectTaskRunOutput } from "@/features/project-tools/ProjectTaskRunOutput";
import {
  ProjectToolsProvider,
  ProjectToolsRail,
} from "@/features/project-tools/ProjectToolsRail";

const mocks = vi.hoisted(() => ({
  native: true,
  builtin: "enabled",
  invoke: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => mocks.native }));
vi.mock("@/features/extensions/builtins", () => ({
  useBuiltinStatus: () => mocks.builtin,
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: mocks.invoke }));
vi.mock("@/lib/i18n/runtime", () => ({ useT: () => (v: string) => v }));

const id = (value: number) =>
  `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
function activation(repoPath: string, n: number) {
  return {
    repoPath,
    registrationId: id(n),
    leaseId: id(n + 1),
    worktreeId: id(n + 2),
  };
}
function RailHarness({
  repoPath,
  active,
}: {
  repoPath: string;
  active: boolean;
}) {
  return (
    <ProjectToolsProvider repoPath={repoPath} active={active}>
      <ProjectToolsRail repoPath={repoPath} active={active} />
      <ProjectTaskRunOutput />
    </ProjectToolsProvider>
  );
}

const digest = "a".repeat(64);
function snapshot(
  a: ReturnType<typeof activation>,
  complete = true,
  files = [
    {
      path: "package.json",
      digest,
      text: '{"name":"root","packageManager":"npm@10.0.0","workspaces":["packages/*"],"scripts":{"build":"example-sensitive-command"}}',
    },
    {
      path: "packages/app/package.json",
      digest,
      text: '{"name":"demo","scripts":{"test":"secret-command"}}',
    },
  ],
) {
  return {
    identity: {
      checkoutId: a.registrationId,
      worktreeId: a.worktreeId,
      generation: a.leaseId,
      revision: id(900),
    },
    files,
    complete,
  };
}
function setup(repoPath: string, n: number, complete = true) {
  const a = activation(repoPath, n),
    req = id(n + 3);
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "project_tools_begin") return { requestId: req };
    if (
      command === "project_tools_activate" ||
      command === "project_tools_select"
    )
      return a;
    if (command === "project_tools_scan") return snapshot(a, complete);
  });
  return { a, req };
}
beforeEach(() => {
  mocks.native = true;
  mocks.builtin = "enabled";
  mocks.invoke.mockReset();
});
afterEach(cleanup);

describe("Project Tools in repository file rail", () => {
  it("never prompts or scans without an explicit first activation; disabled/browser or inactive rail stays absent", () => {
    const { rerender } = render(
      <RailHarness repoPath="/checkout/disabled" active />,
    );
    expect(screen.getByText("Activate Project Tools")).toBeTruthy();
    mocks.builtin = "disabled";
    rerender(<RailHarness repoPath="/checkout/disabled" active />);
    expect(screen.queryByText("Activate Project Tools")).toBeNull();
    mocks.builtin = "enabled";
    mocks.native = false;
    rerender(<RailHarness repoPath="/checkout/disabled" active />);
    expect(screen.queryByText("Activate Project Tools")).toBeNull();
    mocks.native = true;
    rerender(<RailHarness repoPath="/checkout/disabled" active={false} />);
    expect(screen.queryByText("Activate Project Tools")).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("projects recognized nested workspaces using exact native identity and shows no executable Run", async () => {
    const path = "/checkout/nested";
    const { a, req } = setup(path, 100);
    const { rerender } = render(<RailHarness repoPath={path} active />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    const group = await screen.findByRole("button", { name: "NPM Scripts" });
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_begin", {
      expectedRepoPath: path,
    });
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_activate", {
      requestId: req,
    });
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_scan", {
      leaseId: a.leaseId,
    });
    expect(screen.queryByText("build")).toBeNull();
    fireEvent.click(group);
    fireEvent.click(screen.getByRole("button", { name: "root" }));
    fireEvent.click(
      screen.getByRole("button", { name: "demo · packages/app" }),
    );
    const task = screen.getByText("build").closest("[data-project-task-id]");
    expect(task?.getAttribute("data-project-task-id")).toBeTruthy();
    expect(
      within(task as HTMLElement).getByText("Run unavailable"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /run/i })).toBeNull();
    expect(
      screen.queryByText(/secret-command|example-sensitive-command/),
    ).toBeNull();
    rerender(<RailHarness repoPath={path} active={false} />);
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_cancel", {
      requestId: req,
    });
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_retire", {
      leaseId: a.leaseId,
    });
    expect(screen.queryByText("build")).toBeNull();
  });
  it("cancels late request and does not open a native picker after changing checkout", async () => {
    let resolve!: (v: unknown) => void;
    mocks.invoke.mockImplementation((command: string) =>
      command === "project_tools_begin"
        ? new Promise((done) => {
            resolve = done;
          })
        : Promise.resolve(undefined),
    );
    const { rerender } = render(
      <RailHarness repoPath="/checkout/late-begin" active />,
    );
    fireEvent.click(screen.getByText("Activate Project Tools"));
    rerender(<RailHarness repoPath="/checkout/new" active />);
    await act(async () => resolve({ requestId: id(200) }));
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_cancel", {
      requestId: id(200),
    });
    expect(
      mocks.invoke.mock.calls.some(([c]) => c === "project_tools_activate"),
    ).toBe(false);
    expect(screen.getByText("Activate Project Tools")).toBeTruthy();
  });
  it("cancels picker and retires late lease on disable; no stale scan", async () => {
    const path = "/checkout/late-picker",
      a = activation(path, 300),
      req = id(304);
    let resolve!: (v: unknown) => void;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "project_tools_begin") return { requestId: req };
      if (command === "project_tools_activate")
        return new Promise((done) => {
          resolve = done;
        });
    });
    const { rerender } = render(<RailHarness repoPath={path} active />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("project_tools_activate", {
        requestId: req,
      }),
    );
    mocks.builtin = "disabled";
    rerender(<RailHarness repoPath={path} active />);
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_cancel", {
      requestId: req,
    });
    await act(async () => resolve(a));
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_retire", {
      leaseId: a.leaseId,
    });
    expect(
      mocks.invoke.mock.calls.some(([c]) => c === "project_tools_scan"),
    ).toBe(false);
    expect(screen.queryByText("NPM Scripts")).toBeNull();
  });
  it("returns to known repo using exact registration without a second picker; rejects wrong scan identity", async () => {
    const path = "/checkout/reselect",
      { a, req } = setup(path, 400);
    const { rerender } = render(<RailHarness repoPath={path} active />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await screen.findByText("NPM Scripts");
    rerender(<RailHarness repoPath={path} active={false} />);
    const next = { ...a, leaseId: id(410) };
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "project_tools_begin") return { requestId: id(411) };
      if (command === "project_tools_select") return next;
      if (command === "project_tools_scan") return snapshot(a); // old generation
    });
    rerender(<RailHarness repoPath={path} active />);
    await screen.findByText(
      "Project tools unavailable. Select this checkout again.",
    );
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_select", {
      requestId: id(411),
      registrationId: a.registrationId,
    });
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_cancel", {
      requestId: req,
    });
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_retire", {
      leaseId: next.leaseId,
    });
    expect(
      mocks.invoke.mock.calls.filter(([c]) => c === "project_tools_activate"),
    ).toHaveLength(1);
    expect(screen.queryByText("NPM Scripts")).toBeNull();
  });
  it("ignores a late old checkout scan after switching and retires its exact lease", async () => {
    const path = "/checkout/late-scan";
    const a = activation(path, 700);
    let resolve!: (v: unknown) => void;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "project_tools_begin") return { requestId: id(704) };
      if (command === "project_tools_activate") return a;
      if (command === "project_tools_scan")
        return new Promise((done) => {
          resolve = done;
        });
    });
    const { rerender } = render(<RailHarness repoPath={path} active />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("project_tools_scan", {
        leaseId: a.leaseId,
      }),
    );
    rerender(<RailHarness repoPath="/checkout/new-scan" active />);
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_retire", {
      leaseId: a.leaseId,
    });
    await act(async () => resolve(snapshot(a)));
    expect(screen.queryByText("NPM Scripts")).toBeNull();
    expect(screen.getByText("Activate Project Tools")).toBeTruthy();
  });
  it("marks partial inventory, never shows fabricated section for complete unrecognized inventory", async () => {
    const path = "/checkout/partial",
      { a } = setup(path, 500, false);
    const { rerender } = render(<RailHarness repoPath={path} active />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await screen.findByText(
      "Project discovery is incomplete. Some tasks may be unavailable.",
    );
    const empty = activation("/checkout/no-project", 600);
    mocks.invoke.mockImplementation(async (c: string) => {
      if (c === "project_tools_begin") return { requestId: id(604) };
      if (c === "project_tools_activate") return empty;
      if (c === "project_tools_scan") return snapshot(empty, true, []);
    });
    rerender(<RailHarness repoPath={empty.repoPath} active />);
    fireEvent.click(screen.getByText("Activate Project Tools"));
    await waitFor(() =>
      expect(screen.queryByText("Discovering projects…")).toBeNull(),
    );
    expect(screen.queryByText("NPM Scripts")).toBeNull();
    expect(mocks.invoke).toHaveBeenCalledWith("project_tools_retire", {
      leaseId: a.leaseId,
    });
  });
});

it("explicit trust then exact shared native Run, status/Stop and rerun without generic command execution", async () => {
  const repoPath = "/checkout/native-run";
  const { a } = setup(repoPath, 3000);
  const original = mocks.invoke.getMockImplementation();
  let trusted = false;
  let stopped = false;
  mocks.invoke.mockImplementation(async (command: string, args: unknown) => {
    if (command === "project_tools_run_capability")
      return {
        platformAvailable: true,
        available: trusted,
        manager: trusted ? "npm" : null,
        toolchainLabel: trusted ? "npm 10.0.0" : null,
      };
    if (command === "project_tools_trust_node_toolchain") {
      trusted = true;
      return { label: "npm 10.0.0" };
    }
    if (command === "project_tools_run") {
      stopped = false;
      return { runId: id(3100) };
    }
    if (command === "project_tools_run_status")
      return {
        phase: stopped ? "stopped" : "running",
        output: "actual owned output",
        truncated: false,
        exitCode: null,
      };
    if (command === "project_tools_stop") {
      stopped = true;
      return;
    }
    return original?.(command, args);
  });
  render(<RailHarness repoPath={repoPath} active />);
  fireEvent.click(screen.getByText("Activate Project Tools"));
  fireEvent.click(await screen.findByRole("button", { name: "NPM Scripts" }));
  fireEvent.click(screen.getByRole("button", { name: "root" }));
  expect(screen.queryByRole("button", { name: "Run build" })).toBeNull();
  expect(mocks.invoke).not.toHaveBeenCalledWith(
    "project_tools_trust_node_toolchain",
    expect.anything(),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Trust installed toolchain" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Run build" }));
  expect(mocks.invoke).toHaveBeenCalledWith(
    "project_tools_trust_node_toolchain",
    { leaseId: a.leaseId },
  );
  await screen.findByText("actual owned output");
  expect(mocks.invoke).toHaveBeenCalledWith("project_tools_run", {
    leaseId: a.leaseId,
    revision: id(900),
    manifestPath: "package.json",
    manifestDigest: digest,
    script: "build",
  });
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(mocks.invoke).toHaveBeenCalledWith("project_tools_stop", {
    leaseId: a.leaseId,
    runId: id(3100),
  });
  await screen.findByText("Stopped", {}, { timeout: 2000 });
  fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
  await waitFor(() =>
    expect(
      mocks.invoke.mock.calls.filter(([c]) => c === "project_tools_run"),
    ).toHaveLength(2),
  );
});
