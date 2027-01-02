// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interceptTerminalDocumentClose } from "@/features/terminal/terminal-lifecycle";
import { WorkspaceTerminalPanel } from "@/features/terminal/WorkspaceTerminalPanel";
import { retireTerminalControllers } from "@/features/terminal/workspace-controller";

const { invoke, onAttach } = vi.hoisted(() => ({
  invoke: vi.fn(),
  onAttach: vi.fn(),
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke,
  errorMessage: (e: unknown) => String(e),
}));
vi.mock("@/lib/use-is-dark", () => ({ useIsDark: () => false }));
vi.mock("@/lib/clipboard", () => ({ writeClipboard: vi.fn() }));
vi.mock("@/lib/i18n/runtime", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/stores/ui", () => ({
  useUiStore: { subscribe: () => () => {} },
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  Channel: class {
    onmessage?: unknown;
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options = { theme: {} };
    cols = 80;
    rows = 24;
    element?: HTMLElement;
    loadAddon() {}
    onData() {
      return { dispose() {} };
    }
    open(host: HTMLElement) {
      this.element = document.createElement("div");
      host.append(this.element);
      onAttach();
    }
    focus() {}
    write() {}
    dispose() {
      this.element?.remove();
    }
    getSelection() {
      return "";
    }
  },
}));
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  let sequence = 0;
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) => {
    if (command === "workspace_terminal_confirm_checkout_close") return false;
    if (command === "workspace_terminal_open")
      return (
        "ge-workspace-terminal:00000000-0000-4000-8000-" +
        String(++sequence).padStart(12, "0")
      );
  });
});
afterEach(() => {
  cleanup();
  retireTerminalControllers();
  vi.unstubAllGlobals();
});
describe("Terminal user entry point with mocked native transport", () => {
  it("never starts on mount; explicit clicks start distinct scoped shells, and Activity-style unmount retains them", async () => {
    const path = "/fixture/repo";
    const first = render(<WorkspaceTerminalPanel checkout={path} />);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "New terminal" })[0]);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "workspace_terminal_open",
        expect.objectContaining({
          expectedRepoPath: path,
          profile: "default",
          requestId: expect.any(String),
        }),
      ),
    );
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "New terminal" }));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2));
    const requests = invoke.mock.calls.filter(
      ([command]) => command === "workspace_terminal_open",
    );
    expect(requests).toHaveLength(2);
    expect(requests[0][1].requestId).not.toBe(requests[1][1].requestId);
    first.unmount();
    expect(
      invoke.mock.calls.filter(
        ([command]) => command === "workspace_terminal_close",
      ),
    ).toHaveLength(0);
    render(<WorkspaceTerminalPanel checkout={path} />);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(
      invoke.mock.calls.filter(
        ([command]) => command === "workspace_terminal_open",
      ),
    ).toHaveLength(2);
  });
  it("drag and keyboard reorder actual session tabs without new shell starts", async () => {
    render(<WorkspaceTerminalPanel checkout="/fixture/reorder" />);
    fireEvent.click(screen.getAllByRole("button", { name: "New terminal" })[0]);
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(1));
    await waitFor(() =>
      expect(document.querySelector('[data-phase="running"]')).not.toBeNull(),
    );
    fireEvent.change(screen.getByLabelText("Shell profile"), {
      target: { value: "bash" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New terminal" }));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2));
    await waitFor(() =>
      expect(document.querySelectorAll('[data-phase="running"]')).toHaveLength(
        2,
      ),
    );
    const rows = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>("[data-terminal-session]"),
      );
    const first = rows()[0].dataset.terminalSession;
    const second = rows()[1].dataset.terminalSession;
    const data = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? "",
    };
    fireEvent.dragStart(rows()[0], { dataTransfer });
    fireEvent.dragOver(rows()[1], { dataTransfer });
    fireEvent.drop(rows()[1], { dataTransfer });
    expect(rows().map((x) => x.dataset.terminalSession)).toEqual([
      second,
      first,
    ]);
    const tab = rows()[1].querySelector('[role="tab"]');
    if (!tab) throw Error("Missing terminal tab");
    fireEvent.keyDown(tab, { altKey: true, key: "ArrowLeft" });
    expect(rows().map((x) => x.dataset.terminalSession)).toEqual([
      first,
      second,
    ]);
    expect(
      invoke.mock.calls.filter(
        ([command]) => command === "workspace_terminal_open",
      ),
    ).toHaveLength(2);
  });
  it("session context menu offers explicit rename, split and close actions", async () => {
    render(<WorkspaceTerminalPanel checkout="/fixture/context" />);
    fireEvent.click(screen.getAllByRole("button", { name: "New terminal" })[0]);
    await waitFor(() =>
      expect(document.querySelector('[data-phase="running"]')).not.toBeNull(),
    );
    const row = document.querySelector("[data-terminal-session]");
    if (!row) throw Error("Missing terminal session");
    fireEvent.contextMenu(row, { clientX: 20, clientY: 20 });
    expect(
      await screen.findByRole("menuitem", { name: "Rename" }),
    ).toBeVisible();
    expect(
      screen.getByRole("menuitem", { name: "Split terminal" }),
    ).toBeVisible();
    expect(
      screen.getByRole("menuitem", { name: "Close terminal" }),
    ).toBeVisible();
    expect(
      invoke.mock.calls.filter(
        ([command]) => command === "workspace_terminal_open",
      ),
    ).toHaveLength(1);
  });
  it("whole-document close cancellation retains running sessions; approval retires through native control", async () => {
    const path = "/fixture/guard";
    const done = vi.fn();
    render(<WorkspaceTerminalPanel checkout={path} />);
    fireEvent.click(screen.getAllByRole("button", { name: "New terminal" })[0]);
    await waitFor(() =>
      expect(document.querySelector('[data-phase="running"]')).not.toBeNull(),
    );
    expect(interceptTerminalDocumentClose(path, done)).toBe(true);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "workspace_terminal_confirm_checkout_close",
        { expectedRepoPath: path },
      ),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    invoke.mockImplementation(async (command: string) =>
      command === "workspace_terminal_confirm_checkout_close"
        ? true
        : undefined,
    );
    expect(interceptTerminalDocumentClose(path, done)).toBe(true);
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(invoke).toHaveBeenCalledWith("workspace_terminal_retire_checkout", {
      expectedRepoPath: path,
    });
  });
  it("starts no shell in another checkout and does not treat Project tasks as shell input", async () => {
    const tasks = vi.fn();
    render(
      <WorkspaceTerminalPanel
        checkout="/fixture/linked"
        onOpenTasks={tasks}
        taskOutput={<div>Existing run output</div>}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Project tasks" }));
    expect(tasks).toHaveBeenCalledOnce();
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Task output" }));
    expect(screen.getByText("Existing run output")).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
    expect(document.querySelectorAll("[data-terminal-session]")).toHaveLength(
      0,
    );
  });
});
