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
import { createPortal } from "react-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import {
  closeableWorkTab,
  HELP_WORK_TAB_ID,
  MR_WINDOW_DRAG_TYPE,
  useCloseActiveWorkTabShortcut,
  useWorkTabNavigation,
  VerticalWorkTitleBar,
  WorkDocumentBar,
  type WorkQueueFlyoutHost,
} from "@/features/mywork/WorkDocumentBar";
import { workTabColor } from "@/features/mywork/work-tab-color";
import {
  beginWorkRailDrag,
  moveWorkRailDrag,
  useWorkTabLayout,
} from "@/features/mywork/work-tab-layout";
import {
  CommandPalette,
  useCommandPalette,
} from "@/features/shortcuts/CommandPalette";
import { repoOriginPath, validateRepo } from "@/lib/git/api/repo";
import { hasLiveHandler } from "@/lib/hotkeys/handler-registry";
import {
  dispatchAction,
  useEffectiveBindings,
  useHotkeyAction,
  useHotkeysListener,
} from "@/lib/hotkeys/hotkeys";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useConfirm } from "@/lib/stores/confirm";
import { registerRepoShellWarmup, useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedRepositoryDocument,
  focusedWorkDocument,
  repositoryDocumentId,
  workItemFromDocument,
} from "@/lib/stores/work-documents";

// These tests exercise the command dispatcher and tab lifecycle, not the
// global result router. Importing its real repo navigation module also
// installs the asynchronous shell warmup process-wide; that lifecycle is
// covered separately by review-window-handoff and global search tests.
vi.mock("@/features/global-search/navigate", () => ({
  navigateSearch: vi.fn(),
}));
const dragMainWindow = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ startDragging: dragMainWindow }),
}));

vi.mock("@/lib/git/api/repo", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/repo")>()),
  validateRepo: vi.fn(),
  repoOriginPath: vi.fn(),
}));

const store = () => useUiStore.getState();
const FIRST = {
  host: "git.test",
  repoFullName: "team/repo",
  number: 7,
  title: "First merge request",
  repoPath: "/repos/repo",
  repoName: "repo",
};
const SECOND = { ...FIRST, number: 8, title: "Second merge request" };

function openDocuments() {
  for (const document of [FIRST, SECOND]) {
    store().openPr({
      kind: "remote",
      ref: String(document.number),
      repoPath: document.repoPath,
      repoName: document.repoName,
      section: "conversation",
      document,
    });
  }
}

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.mocked(validateRepo).mockResolvedValue({
    root: FIRST.repoPath,
    name: FIRST.repoName,
  });
  vi.mocked(repoOriginPath).mockResolvedValue({
    provider: "gitlab",
    host: FIRST.host,
    authority: FIRST.host,
    path: FIRST.repoFullName,
  });
});

const tab = (name: string | RegExp) => screen.getByRole("tab", { name });

function WorkTabsHost({
  visible = true,
  enabled = true,
}: {
  visible?: boolean;
  enabled?: boolean;
}) {
  const switcher = useWorkTabNavigation(enabled);
  return (
    <>
      {visible ? <WorkDocumentBar /> : null}
      {switcher}
    </>
  );
}

it("switches work tabs in most-recent order only after Control release", async () => {
  const user = userEvent.setup();
  render(<WorkTabsHost />);
  await user.click(tab("Repositories"));
  await user.click(tab("My works"));
  act(() => {
    expect(dispatchAction("work-mru-next")).toBe(true);
  });
  const chooser = screen.getByRole("listbox", { name: "Recent work tabs" });
  expect(
    within(chooser).getByRole("option", { name: "Repositories" }),
  ).toHaveAttribute("aria-selected", "true");
  expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  fireEvent.keyUp(window, { key: "Control" });
  expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  expect(
    screen.queryByRole("listbox", { name: "Recent work tabs" }),
  ).toBeNull();
  act(() => dispatchAction("work-mru-next"));
  expect(screen.getByRole("option", { name: "My works" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  fireEvent.keyDown(window, { key: "Escape" });
  expect(
    screen.queryByRole("listbox", { name: "Recent work tabs" }),
  ).toBeNull();
  expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
});

describe("Settings work tab", () => {
  it("opens once, keeps its entry on another work tab, and closes without changing the current view when inactive", async () => {
    const user = userEvent.setup();
    render(<WorkTabsHost />);

    act(() => store().openSettings());
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    expect(tab("Settings")).toHaveAttribute(
      "aria-controls",
      "work-settings-panel",
    );
    act(() => store().openSettings("notifications"));
    expect(screen.getAllByRole("tab", { name: "Settings" })).toHaveLength(1);
    expect(store().settingsTarget).toBe("notifications");

    await user.click(tab("Repositories"));
    expect(tab("Settings")).toHaveAttribute("aria-selected", "false");
    act(() => {
      dispatchAction("work-next-document");
    });
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    act(() => store().openMcpBrowse());
    expect(store().settingsTarget).toBe("mcp-servers");
    expect(store().mcpBrowseOpen).toBe(true);
    await user.click(tab("Repositories"));
    await user.click(
      screen.getByRole("button", { name: "Close Settings tab" }),
    );
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  });

  it("restores keyboard focus when the inactive Settings close button is removed", async () => {
    const user = userEvent.setup();
    render(<WorkTabsHost />);
    act(() => store().openSettings());
    await user.click(tab("Repositories"));

    await user.tab();
    expect(
      screen.getByRole("button", { name: "Close Settings tab" }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab("Repositories")).toHaveFocus();
  });

  it("appears as a focusable icon in the compact rail", async () => {
    const user = userEvent.setup();
    store().openSettings("accounts");
    render(<WorkDocumentBar vertical collapsed />);
    const settings = tab("Settings");
    expect(settings).toHaveAttribute("tabindex", "0");
    expect(settings).toHaveAttribute("aria-selected", "true");
    await user.click(tab("My works"));
    expect(settings).toHaveAttribute("tabindex", "0");
    await user.click(settings);
    expect(settings).toHaveAttribute("aria-selected", "true");
  });

  it("uses the normal leave guard for the close shortcut and returns to the active review", () => {
    openDocuments();
    store().openSettings();
    render(<ShortcutSettingsHost />);
    let resume: (() => void) | undefined;
    store().setSettingsLeaveGuard((next) => {
      resume = next;
    });

    act(() => {
      dispatchAction("work-close-review");
    });
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    expect(resume).toBeTypeOf("function");
    act(() => {
      store().setSettingsLeaveGuard(null);
      resume?.();
    });
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

describe("Help work tab", () => {
  it("opens once, survives switching tabs, participates in cycling and closes independently", async () => {
    const user = userEvent.setup();
    render(<WorkTabsHost />);
    act(() => store().openHelp());
    act(() => store().openHelp());
    expect(screen.getAllByRole("tab", { name: "Help" })).toHaveLength(1);
    expect(tab("Help")).toHaveAttribute("aria-controls", "work-help-panel");
    expect(tab("Help")).toHaveAttribute("aria-selected", "true");
    await user.click(tab("Repositories"));
    expect(tab("Help")).toHaveAttribute("aria-selected", "false");
    act(() => dispatchAction("work-next-document"));
    expect(tab("Help")).toHaveAttribute("aria-selected", "true");
    await user.click(tab("My works"));
    await user.click(screen.getByRole("button", { name: "Close Help tab" }));
    expect(screen.queryByRole("tab", { name: "Help" })).toBeNull();
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it.each([false, true])(
    "offers the Help tab in vertical layout (compact=%s)",
    async (collapsed) => {
      const user = userEvent.setup();
      store().openHelp();
      render(<WorkDocumentBar vertical collapsed={collapsed} />);
      expect(tab("Help")).toHaveAttribute("aria-selected", "true");
      await user.click(tab("Repositories"));
      await user.click(tab("Help"));
      expect(tab("Help")).toHaveAttribute("aria-selected", "true");
    },
  );

  it("closes through the existing shortcut and restores the active MR", () => {
    function Host() {
      const active = useUiStore((s) =>
        s.view === "help" ? HELP_WORK_TAB_ID : null,
      );
      useCloseActiveWorkTabShortcut(active);
      return <WorkDocumentBar vertical collapsed />;
    }
    openDocuments();
    store().openHelp();
    render(<Host />);
    act(() => dispatchAction("work-close-review"));
    expect(screen.queryByRole("tab", { name: "Help" })).toBeNull();
    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

function ShortcutSettingsHost() {
  const active = useUiStore((s) => (s.view === "settings" ? "settings" : null));
  useCloseActiveWorkTabShortcut(active);
  return <WorkDocumentBar />;
}

describe("fixed work tabs", () => {
  it("keeps My works and Repositories available without any MR documents", async () => {
    const user = userEvent.setup();
    render(<WorkDocumentBar />);

    expect(screen.getAllByRole("tab").map((item) => item.textContent)).toEqual([
      "My works",
      "Repositories",
    ]);
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("button", { name: /^Close / })).toBeNull();

    await user.click(tab("Repositories"));

    expect(store().view).toBe("welcome");
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab("Repositories")).toHaveAttribute("tabindex", "0");
    expect(tab("My works")).toHaveAttribute("tabindex", "-1");

    await user.click(tab("My works"));

    expect(store().view).toBe("mywork");
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("leaves MR tabs open when switching between the chooser and My works", async () => {
    const user = userEvent.setup();
    store().setWorkCategory("team");
    openDocuments();
    render(<WorkDocumentBar />);
    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(tab("Repositories"));

    expect(store().view).toBe("welcome");
    expect(store().workDocuments.activeId).toBeNull();
    expect(
      store().workDocuments.documents.map((document) => document.number),
    ).toEqual([7, 8]);
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab(/First merge request/)).toBeVisible();
    expect(tab(/Second merge request/)).toBeVisible();

    await user.click(tab(/First merge request/));
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(store().repoPath).toBe("/repos/repo");
    expect(store().selectedPr).toEqual({ kind: "remote", id: "7" });

    await user.click(tab("My works"));

    expect(store().workCategory).toBe("team");
    expect(store().workDocuments.documents).toHaveLength(2);
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    { repoTab: "changes" as const },
    { selectedPr: { kind: "remote" as const, id: "99" } },
    { selectedPr: { kind: "local" as const, id: "8" } },
    { repoPath: "/repos/another" },
  ])(
    "selects Repositories when the visible repository is not the active document: %j",
    (patch) => {
      openDocuments();
      useUiStore.setState(patch);
      render(<WorkDocumentBar />);

      expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "false",
      );
      expect(screen.getAllByRole("tab", { selected: true })).toHaveLength(1);
    },
  );

  it("moves between the fixed tabs with arrows, Home and End", async () => {
    const user = userEvent.setup();
    render(<WorkDocumentBar />);
    tab("My works").focus();

    await user.keyboard("{ArrowRight}");
    expect(tab("Repositories")).toHaveFocus();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}");
    expect(tab("My works")).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(tab("Repositories")).toHaveFocus();
    await user.keyboard("{Home}{End}");
    expect(tab("Repositories")).toHaveFocus();

    const chord = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    tab("Repositories").dispatchEvent(chord);
    expect(chord.defaultPrevented).toBe(false);
    expect(store().view).toBe("welcome");
  });

  it("cycles the fixed tabs and MR documents in their displayed order", async () => {
    const user = userEvent.setup();
    openDocuments();
    store().openMyWork();
    render(<WorkDocumentBar />);
    tab("My works").focus();

    await user.keyboard("{ArrowRight}{ArrowRight}");
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(tab(/First merge request/)).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await user.keyboard("{ArrowRight}");
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{End}");
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await user.keyboard("{Home}");
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("includes both fixed tabs in the next and previous work-tab commands", () => {
    render(<WorkTabsHost />);

    act(() => {
      expect(dispatchAction("work-next-document")).toBe(true);
    });
    expect(store().view).toBe("welcome");
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");

    act(() => {
      expect(dispatchAction("work-previous-document")).toBe(true);
    });
    expect(store().view).toBe("mywork");
  });

  it("keeps disabled work-tab commands registered while the tab bar is concealed", () => {
    const host = render(<WorkTabsHost />);

    host.rerender(<WorkTabsHost visible={false} enabled={false} />);

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(hasLiveHandler("work-next-document")).toBe(true);
    expect(hasLiveHandler("work-previous-document")).toBe(true);
    act(() => {
      expect(dispatchAction("work-next-document")).toBe(false);
      expect(dispatchAction("work-previous-document")).toBe(false);
    });
    expect(store().view).toBe("mywork");
  });

  it("keeps repository navigation behind the Settings leave guard", async () => {
    const user = userEvent.setup();
    openDocuments();
    store().openSettings();
    let resume: (() => void) | undefined;
    store().setSettingsLeaveGuard((next) => {
      resume = next;
    });
    render(<WorkDocumentBar />);

    await user.click(tab("Repositories"));

    expect(store().view).toBe("settings");
    expect(store().workDocuments.documents).toHaveLength(2);
    act(() => {
      store().setSettingsLeaveGuard(null);
      resume?.();
    });
    expect(store().view).toBe("welcome");
    expect(store().workDocuments.activeId).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  });

  it("does not let navigation keys on a close button activate a fixed tab", () => {
    openDocuments();
    render(<WorkDocumentBar />);
    const close = screen.getByRole("button", { name: "Close team/repo !8" });

    fireEvent.keyDown(close, { key: "Home" });

    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(store().workDocuments.documents).toHaveLength(2);
  });

  it.each([
    {
      patch: { repoTab: "changes" as const },
      tab: "changes",
      selected: { kind: "remote", id: "8" },
    },
    {
      patch: { selectedPr: { kind: "remote" as const, id: "7" } },
      tab: "pulls",
      selected: { kind: "remote", id: "7" },
    },
  ])(
    "closes a background MR without leaving the repository view: $tab",
    async ({ patch, tab: expectedTab, selected }) => {
      const user = userEvent.setup();
      openDocuments();
      useUiStore.setState(patch);
      render(<WorkDocumentBar />);

      await user.click(
        screen.getByRole("button", { name: "Close team/repo !8" }),
      );
      await waitFor(() =>
        expect(store().workDocuments.documents).toHaveLength(1),
      );

      expect(store().view).toBe("repo");
      expect(store().repoTab).toBe(expectedTab);
      expect(store().selectedPr).toEqual(selected);
      expect(store().workDocuments.activeId).toBeNull();
      expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    },
  );
});

describe("title-bar review tab controls", () => {
  it("marks only title bar backgrounds for native window dragging", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<WorkDocumentBar />);
    const strip = screen.getByRole("tablist", { name: "Work documents" });
    const rail = strip.querySelector(".work-titlebar-rail");
    expect(strip).not.toHaveAttribute("data-tauri-drag-region");
    expect(rail).not.toHaveAttribute("data-tauri-drag-region");

    rerender(<WorkDocumentBar titleBar />);
    expect(strip).toHaveAttribute("data-tauri-drag-region", "");
    expect(rail).toHaveAttribute("data-tauri-drag-region", "");
    expect(rail?.querySelector(".work-titlebar-empty")).toHaveAttribute(
      "data-tauri-drag-region",
      "",
    );
    const repositories = tab("Repositories");
    expect(repositories).not.toHaveAttribute("data-tauri-drag-region");
    expect(
      screen.getByRole("button", { name: "Global search" }),
    ).not.toHaveAttribute("data-tauri-drag-region");
    expect(
      screen.queryByRole("button", { name: "Keyboard shortcuts" }),
    ).toBeNull();
    await user.click(repositories);
    expect(repositories).toHaveAttribute("aria-selected", "true");
  });

  it("reserves space for macOS window controls outside the scrolling rail", () => {
    openDocuments();
    render(<WorkDocumentBar titleBar />);
    const strip = screen.getByRole("tablist", { name: "Work documents" });
    const rail = strip.querySelector(".work-titlebar-rail");
    expect(strip).toHaveAttribute("data-titlebar", "true");
    expect(strip.querySelector(".work-titlebar-lights")).toHaveAttribute(
      "data-tauri-drag-region",
    );
    expect(rail).not.toContainElement(tab("My works"));
    expect(rail).not.toContainElement(tab("Repositories"));
    expect(rail).toContainElement(tab(/Second merge request/));
    expect(
      rail?.querySelector("[data-document-kind=mr].is-current"),
    ).toContainElement(tab(/Second merge request/));
  });

  it("lists the open review tabs in the overflow menu", async () => {
    openDocuments();
    const user = userEvent.setup();
    render(<WorkDocumentBar titleBar />);
    await user.click(screen.getByRole("button", { name: "More work tabs" }));
    await user.click(
      await screen.findByRole("menuitem", { name: /First merge request/ }),
    );
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  });

  it("opens the exact repository checkout from its tab context menu", async () => {
    const path = "/demo/ui-worktree";
    store().openRepo({ root: path, name: "UI worktree" });
    const detachRepo = vi.fn();
    const detachMr = vi.fn();
    const user = userEvent.setup();
    render(
      <WorkDocumentBar
        titleBar
        onDetachMr={detachMr}
        onDetachRepo={detachRepo}
      />,
    );
    fireEvent.contextMenu(tab("UI worktree"), { clientX: 140, clientY: 26 });
    await user.click(
      await screen.findByRole("menuitem", { name: "Open in New Window" }),
    );
    expect(detachRepo).toHaveBeenCalledExactlyOnceWith(
      repositoryDocumentId({ repoPath: path }),
    );
    expect(detachMr).not.toHaveBeenCalled();
  });

  it("passes the selected MR identity to Open in New Window", async () => {
    openDocuments();
    const detach = vi.fn();
    const user = userEvent.setup();
    render(<WorkDocumentBar titleBar onDetachMr={detach} />);
    fireEvent.contextMenu(tab(/Second merge request/), {
      clientX: 150,
      clientY: 25,
    });
    await user.click(
      await screen.findByRole("menuitem", { name: "Open in New Window" }),
    );
    expect(detach).toHaveBeenCalledExactlyOnceWith(documentId(SECOND));
  });

  function pointer(target: HTMLElement, type: string, x: number, y: number) {
    const event = new MouseEvent(type, {
      button: 0,
      bubbles: true,
      clientX: x,
      clientY: y,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(target, event);
  }

  it("detaches only on a real drag released outside the title bar", () => {
    openDocuments();
    const detach = vi.fn();
    render(<WorkDocumentBar titleBar onDetachMr={detach} />);
    const strip = screen.getByRole("tablist", { name: "Work documents" });
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 1100,
      top: 0,
      bottom: 50,
      x: 0,
      y: 0,
      width: 1100,
      height: 50,
      toJSON: () => ({}),
    });
    const control = tab(/Second merge request/);
    pointer(control, "pointerdown", 400, 24);
    pointer(control, "pointerup", 430, 26);
    expect(detach).not.toHaveBeenCalled();

    pointer(control, "pointerdown", 400, 24);
    fireEvent.keyDown(window, { key: "Escape" });
    pointer(control, "pointerup", 420, 86);
    expect(detach).not.toHaveBeenCalled();

    pointer(control, "pointerdown", 400, 24);
    pointer(control, "pointercancel", 410, 60);
    pointer(control, "pointerup", 420, 86);
    expect(detach).not.toHaveBeenCalled();

    pointer(control, "pointerdown", 400, 24);
    pointer(control, "pointerup", 420, 86);
    expect(detach).toHaveBeenCalledExactlyOnceWith(documentId(SECOND));
  });

  it("accepts an MR docking drop over the target tab, but ignores unrelated files", () => {
    openDocuments();
    const dock = vi.fn();
    render(<WorkDocumentBar titleBar onDockMr={dock} />);
    const control = tab(/Second merge request/);
    const dataTransfer = {
      types: [MR_WINDOW_DRAG_TYPE],
      getData: (type: string) =>
        type === MR_WINDOW_DRAG_TYPE ? documentId(FIRST) : "",
    };
    fireEvent.dragOver(control, { dataTransfer });
    expect(screen.getByText("Drop here to dock")).toBeInTheDocument();
    fireEvent.drop(control, { dataTransfer });
    expect(screen.queryByText("Drop here to dock")).not.toBeInTheDocument();
    expect(dock).toHaveBeenCalledExactlyOnceWith(
      documentId(FIRST),
      documentId(SECOND),
    );
    fireEvent.drop(control, { dataTransfer: { types: ["Files"] } });
    expect(dock).toHaveBeenCalledTimes(1);
  });
});

describe("macOS pinned title-bar tabs", () => {
  it.each(["My works", "Repositories"])(
    "moves the window when dragging %s, but preserves clicks and keyboard activation",
    (name) => {
      openDocuments();
      dragMainWindow.mockClear();
      render(<WorkDocumentBar titleBar />);
      const control = tab(name);
      function pointer(type: string, x: number) {
        const event = new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: 1,
          screenX: x,
          screenY: 40,
        });
        Object.defineProperties(event, {
          pointerId: { value: 1 },
          pointerType: { value: "mouse" },
        });
        fireEvent(control, event);
      }
      pointer("pointerdown", 50);
      pointer("pointermove", 53);
      expect(dragMainWindow).not.toHaveBeenCalled();
      pointer("pointermove", 64);
      pointer("pointermove", 80);
      pointer("pointerup", 80);
      fireEvent.click(control, { detail: 1 });
      expect(dragMainWindow).toHaveBeenCalledTimes(1);
      expect(store().view).toBe("repo");
      pointer("pointerdown", 50);
      pointer("pointerup", 50);
      fireEvent.click(control, { detail: 1 });
      expect(store().view).toBe(name === "My works" ? "mywork" : "welcome");
      openDocuments();
      fireEvent.click(control, { detail: 0 });
      expect(store().view).toBe(name === "My works" ? "mywork" : "welcome");
    },
  );
});

it("shows remapped keys in tab and keyboard-control hints without changing accessible names", () => {
  render(
    <WorkDocumentBar
      titleBar
      bindings={
        new Map([
          ["open-my-work", "mod+alt+m"],
          ["show-repositories", null],
          ["show-shortcuts", "mod+alt+k"],
          ["work-next-document", "mod+alt+right"],
        ])
      }
    />,
  );
  expect(tab("My works")).toHaveAttribute(
    "aria-keyshortcuts",
    expect.stringContaining("+Alt+M"),
  );
  expect(tab("Repositories")).not.toHaveAttribute("aria-keyshortcuts");
  expect(
    screen.queryByRole("button", { name: "Keyboard shortcuts" }),
  ).toBeNull();
  expect(screen.getByRole("button", { name: "Global search" })).toBeVisible();
});

it.each([false, true])(
  "opens a document tooltip without native title (vertical=%s)",
  async (vertical) => {
    const user = userEvent.setup();
    openDocuments();
    render(<WorkDocumentBar vertical={vertical} />);
    const mr = tab(/Second merge request/);
    expect(mr).not.toHaveAttribute("title");
    await act(async () => mr.focus());
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent("Second merge request");
    expect(tip).toHaveTextContent("git.test/team/repo · !8");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  },
);

it.each([
  [679, "!679"],
  [43508, "43508"],
  [123456, "123456"],
  [12345678, "…5678"],
])(
  "fits MR %s in the compact rail without shortening its accessible name",
  async (number, compact) => {
    store().openPr({
      kind: "remote",
      ref: String(number),
      repoPath: FIRST.repoPath,
      repoName: FIRST.repoName,
      section: "conversation",
      document: { ...FIRST, number },
    });
    render(<WorkDocumentBar vertical collapsed />);
    const mr = await screen.findByRole("tab", {
      name: `!${number} ${FIRST.title}`,
    });
    expect(mr.querySelector(".work-compact-mr-id")).toHaveTextContent(compact);
    expect(mr.closest(".work-vertical-tabs")).toHaveStyle({
      "--work-compact-rail-width": "46px",
    });
    await act(async () => mr.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(`!${number}`);
  },
);

it("shows the uppercase repository initial only in the compact rail", async () => {
  store().openRepo({ root: "/demo/storefront", name: "storefront" });
  const { rerender } = render(<WorkDocumentBar vertical collapsed />);
  const repo = await screen.findByRole("tab", { name: /^storefront$/ });
  expect(repo).not.toHaveAttribute("title");
  expect(
    repo.querySelector('span[aria-hidden="true"] svg text'),
  ).toHaveTextContent("S");
  rerender(<WorkDocumentBar vertical />);
  expect(
    tab(/^storefront$/).querySelector('span[aria-hidden="true"]'),
  ).toBeNull();
});

it.each([/^storefront$/, /Second merge request/])(
  "only closes a compact tab matching %s from its context menu",
  async (name) => {
    store().openRepo({ root: "/demo/storefront", name: "storefront" });
    openDocuments();
    const user = userEvent.setup();
    render(<WorkDocumentBar vertical collapsed />);

    vi.mocked(validateRepo).mockImplementation(async (root) => ({
      root,
      name: root === "/demo/storefront" ? "storefront" : FIRST.repoName,
    }));
    const target = tab(name);
    expect(screen.queryByRole("button", { name: /^Close / })).toBeNull();
    await user.hover(target);
    await user.click(target);
    await waitFor(() =>
      expect(tab(name)).toHaveAttribute("aria-selected", "true"),
    );
    expect(screen.queryByRole("button", { name: /^Close / })).toBeNull();

    fireEvent.contextMenu(target, { clientX: 30, clientY: 120 });
    await user.click(
      await screen.findByRole("menuitem", { name: "Close Tab" }),
    );
    expect(screen.queryByRole("tab", { name })).toBeNull();
    expect(tab(/First merge request/)).toBeInTheDocument();
  },
);

it.each(["Meta", "Control"])(
  "closes a selected repository tab with %o",
  async (modifier) => {
    function Host() {
      const mr = useUiStore(focusedWorkDocument);
      const repo = useUiStore(focusedRepositoryDocument);
      useHotkeysListener();
      useCloseActiveWorkTabShortcut(mr ?? repo);
      return <WorkDocumentBar vertical collapsed />;
    }
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
    store().openRepo({ root: "/demo/storefront", name: "storefront" });
    render(
      <QueryClientProvider client={client}>
        <Host />
      </QueryClientProvider>,
    );
    const repo = tab(/^storefront$/);
    expect(repo).toHaveAttribute("aria-selected", "true");
    repo.focus();
    await userEvent.keyboard(`{${modifier}>}w{/${modifier}}`);
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: /^storefront$/ })).toBeNull(),
    );
    expect(tab("Repositories")).toBeVisible();
  },
);

it("keeps one remote project color across clones, MR numbers, and layouts", async () => {
  const namespace = "group/subgroup/renderer";
  const color = workTabColor(namespace);
  expect(color).toBeDefined();
  expect(workTabColor("/group/subgroup/renderer.git/")).toBe(color);
  expect(workTabColor("group/another/renderer")).not.toBe(color);
  expect(workTabColor(null)).toBeUndefined();
  vi.mocked(repoOriginPath).mockImplementation(async (path) => ({
    host: FIRST.host,
    authority: FIRST.host,
    provider: "gitlab",
    path: path.endsWith("/no-remote") ? "" : namespace,
  }));
  store().openRepo({ root: "/clones/one", name: "First checkout" });
  store().openRepo({ root: "/elsewhere/two", name: "Second checkout" });
  store().openRepo({ root: "/clones/no-remote", name: "Local only" });
  for (const number of [41, 23000]) {
    store().openPr({
      kind: "remote",
      ref: String(number),
      repoPath: "/clones/one",
      repoName: "renderer",
      section: "conversation",
      document: {
        ...FIRST,
        repoFullName: namespace,
        repoPath: "/clones/one",
        repoName: "renderer",
        number,
        title: `Review ${number}`,
      },
    });
  }
  const { rerender } = render(<WorkDocumentBar />);
  const chip = (name: string | RegExp) =>
    tab(name).closest("[data-work-document]");
  for (const layout of ["horizontal", "vertical", "compact"] as const) {
    rerender(
      <WorkDocumentBar
        vertical={layout !== "horizontal"}
        collapsed={layout === "compact"}
      />,
    );
    await waitFor(() => {
      for (const name of [
        "First checkout",
        "Second checkout",
        /Review 41/,
        /Review 23000/,
      ])
        expect(chip(name)).toHaveAttribute("data-repo-color", color);
    });
    expect(chip("Local only")).not.toHaveAttribute("data-repo-color");
    expect(chip(/Review 23000/)).toHaveClass("is-current");
    expect(chip(/Review 41/)).not.toHaveClass("is-current");
    expect(tab(/Review 23000/)).toHaveAttribute("aria-selected", "true");
  }
});

it("groups repository and MR tabs by exact remote identity in all layouts", async () => {
  const a = { ...FIRST, repoPath: "/grouping/a", title: "Group A first" };
  const b = {
    ...a,
    repoFullName: "other/repo",
    repoPath: "/grouping/b",
    title: "Group B",
  };
  const port = {
    ...a,
    host: "git.test:9443",
    repoPath: "/grouping/port",
    title: "Port MR",
  };
  const upper = {
    ...a,
    repoFullName: "Team/repo",
    repoPath: "/grouping/upper",
    title: "Case MR",
  };
  const second = { ...a, number: 8, title: "Group A second" };
  const clone = "/grouping/clone";
  const origin = (doc: typeof a) => ({
    provider: "gitlab" as const,
    authority: doc.host,
    host: doc.host.split(":")[0],
    path: doc.repoFullName,
  });
  vi.mocked(repoOriginPath).mockImplementation(async (path) => {
    return origin(
      path === b.repoPath
        ? b
        : path === port.repoPath
          ? port
          : path === upper.repoPath
            ? upper
            : a,
    );
  });
  for (const document of [a, b, port, upper, second]) {
    store().openPr({
      kind: "remote",
      ref: String(document.number),
      repoPath: document.repoPath,
      repoName: document.repoName,
      section: "conversation",
      document,
    });
  }
  store().openRepo({ root: a.repoPath, name: "A checkout" });
  store().openRepo({ root: clone, name: "A clone" });
  store().openSettings();
  const { container, rerender } = render(<WorkDocumentBar />);
  const renderedIds = () =>
    Array.from(container.querySelectorAll("[data-work-document]"), (node) =>
      node.getAttribute("data-work-document"),
    );
  const expected = [
    repositoryDocumentId({ repoPath: a.repoPath }),
    repositoryDocumentId({ repoPath: clone }),
    documentId(a),
    documentId(second),
    documentId(b),
    documentId(port),
    documentId(upper),
  ];
  for (const layout of ["horizontal", "vertical", "compact"] as const) {
    rerender(
      <WorkDocumentBar
        vertical={layout !== "horizontal"}
        collapsed={layout === "compact"}
      />,
    );
    await waitFor(() => expect(renderedIds()).toEqual(expected));
    expect(screen.getAllByRole("tab").at(-1)).toHaveAccessibleName("Settings");
  }
  // A changed remote must not leave the clone assigned to its old group.
  act(() => {
    queryClient.setQueryData(["repo", clone, "work-tab-origin"], origin(b));
  });
  await waitFor(() =>
    expect(renderedIds()).toEqual([
      expected[0],
      expected[2],
      expected[3],
      expected[1],
      expected[4],
      expected[5],
      expected[6],
    ]),
  );
});

describe("vertical work tabs", () => {
  it("does not open the compact queue menu from pointer focus or a click", async () => {
    const user = userEvent.setup({ skipHover: true });
    openDocuments();
    render(<WorkDocumentBar vertical collapsed onQueueFlyoutHost={vi.fn()} />);
    const home = tab("My works");
    const matches = vi.spyOn(home, "matches").mockReturnValue(false);
    try {
      fireEvent.focusIn(home);
      expect(home).toHaveAttribute("aria-expanded", "false");
      await user.click(home);
      expect(home).toHaveAttribute("aria-selected", "true");
      expect(home).toHaveAttribute("aria-expanded", "false");
    } finally {
      matches.mockRestore();
    }
  });

  it("keeps a hovered menu usable without letting icon focus pin it", async () => {
    const user = userEvent.setup({ skipHover: true });
    const onQueueFlyoutHost = vi.fn();
    openDocuments();
    render(
      <WorkDocumentBar
        vertical
        collapsed
        onQueueFlyoutHost={onQueueFlyoutHost}
      />,
    );
    const home = tab("My works");
    act(() => home.focus());
    await user.hover(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    const menu = onQueueFlyoutHost.mock.lastCall?.[0]?.node;
    expect(menu).toBeInstanceOf(HTMLElement);
    await user.hover(menu);
    expect(home).toHaveAttribute("aria-expanded", "true");
    await user.unhover(menu);
    await waitFor(() => expect(home).toHaveAttribute("aria-expanded", "false"));
    expect(home).toHaveFocus();
  });

  it("keeps the portalled queue reachable during a slow diagonal move", () => {
    const select = vi.fn();
    function QueueFixture() {
      const [host, setHost] = useState<WorkQueueFlyoutHost | null>(null);
      return (
        <>
          <WorkDocumentBar vertical collapsed onQueueFlyoutHost={setHost} />
          <div data-testid="adjacent-tab-area" />
          {host &&
            createPortal(
              <button type="button" onClick={select}>
                Bottom queue
              </button>,
              host.node,
            )}
        </>
      );
    }

    vi.useFakeTimers();
    try {
      openDocuments();
      render(<QueueFixture />);
      const home = tab("My works");
      const rail = home.closest(".work-queue-flyout-anchor")!;
      vi.spyOn(rail, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 40, 32),
      );
      const mouse = (clientX: number, clientY: number) => ({
        pointerType: "mouse",
        clientX,
        clientY,
      });
      fireEvent.pointerOver(home, mouse(26, 22));
      const item = screen.getByRole("button", { name: "Bottom queue" });
      const panel = item.parentElement!;
      vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
        new DOMRect(48, 0, 240, 240),
      );
      const gap = screen.getByTestId("adjacent-tab-area");
      fireEvent.pointerOut(home, { ...mouse(37, 70), relatedTarget: gap });
      fireEvent.pointerMove(gap, mouse(37, 70));
      act(() => vi.advanceTimersByTime(220));
      fireEvent.pointerMove(gap, mouse(43, 118));
      act(() => vi.advanceTimersByTime(220));
      expect(home).toHaveAttribute("aria-expanded", "true");
      fireEvent.pointerOver(item, { ...mouse(70, 155), relatedTarget: gap });
      fireEvent.pointerMove(item, mouse(70, 155));
      act(() => vi.advanceTimersByTime(550));
      expect(home).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(item);
      expect(select).toHaveBeenCalledOnce();
      fireEvent.pointerOut(item, { ...mouse(310, 160), relatedTarget: gap });
      fireEvent.pointerMove(gap, mouse(310, 160));
      act(() => vi.advanceTimersByTime(550));
      expect(home).toHaveAttribute("aria-expanded", "false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("still opens the compact queue menu with the keyboard", async () => {
    const user = userEvent.setup();
    openDocuments();
    render(<WorkDocumentBar vertical collapsed onQueueFlyoutHost={vi.fn()} />);
    const home = tab("My works");
    act(() => home.focus());
    await user.keyboard("{ArrowRight}");
    expect(home).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(home).toHaveAttribute("aria-expanded", "false");
  });

  it("dismisses the compact queue menu on an active or different MR and outside press", async () => {
    const user = userEvent.setup();
    openDocuments();
    render(
      <>
        <WorkDocumentBar vertical collapsed onQueueFlyoutHost={vi.fn()} />
        <div data-testid="page-background" />
      </>,
    );
    const home = tab("My works");
    const first = tab(/First merge request/);
    const second = tab(/Second merge request/);

    await user.hover(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    expect(second).toHaveAttribute("aria-selected", "true");
    // A keyboard-generated click can activate a tab without a pointer event.
    fireEvent.click(second);
    expect(home).toHaveAttribute("aria-expanded", "false");
    expect(home).not.toHaveFocus();

    await user.unhover(home);
    await user.hover(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(first);
    await waitFor(() => expect(first).toHaveAttribute("aria-selected", "true"));
    expect(home).toHaveAttribute("aria-expanded", "false");
    expect(home).not.toHaveFocus();

    await user.unhover(home);
    await user.hover(home);
    fireEvent.pointerDown(screen.getByTestId("page-background"));
    expect(home).toHaveAttribute("aria-expanded", "false");

    await user.unhover(home);
    await user.hover(home);
    await act(async () => store().activateWorkDocument(documentId(SECOND)));
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(home).toHaveAttribute("aria-expanded", "false");
  });

  it("separates work and document navigation and moves through tabs with up/down", async () => {
    const user = userEvent.setup();
    openDocuments();
    render(<WorkDocumentBar vertical />);
    expect(screen.getByRole("tablist", { name: "Workspace" })).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    expect(screen.getByRole("tablist", { name: "Open tabs" })).toContainElement(
      tab(/Second merge request/),
    );
    tab(/Second merge request/).focus();
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  });

  it("remembers a keyboard-adjusted width without losing it when collapsed", async () => {
    const user = userEvent.setup();
    localStorage.removeItem("giteverything.work-tab-layout");
    function Harness() {
      const layout = useWorkTabLayout();
      return (
        <>
          {layout.vertical && (
            <VerticalWorkTitleBar
              native={false}
              collapsed={layout.railCollapsed}
              title="GitEverything"
              bindings={new Map()}
              onSwitchLayout={layout.cycleLayout}
              dockDragActive={false}
            />
          )}
          <WorkDocumentBar
            vertical={layout.vertical}
            collapsed={layout.railCollapsed}
            railWidth={layout.railWidth}
            onResizeRail={layout.setRailWidth}
            onPreviewRailResize={layout.previewRailResize}
            railResizeEpoch={layout.railResizeEpoch}
            onSwitchLayout={layout.cycleLayout}
          />
        </>
      );
    }
    const view = render(<Harness />);
    const horizontal = screen.getByRole("button", {
      name: "Use vertical tabs",
    });
    expect(horizontal).toHaveAttribute("data-layout", "horizontal");
    expect(horizontal).toHaveAttribute(
      "title",
      "Horizontal tabs · Use vertical tabs",
    );
    await user.click(horizontal);
    expect(
      screen.getByRole("button", { name: "Use compact vertical tabs" }),
    ).toHaveAttribute("data-layout", "vertical");
    const separator = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(separator).toHaveAttribute("aria-valuenow", "256");
    separator.focus();
    await user.keyboard("{ArrowRight}{End}");
    expect(separator).toHaveAttribute("aria-valuenow", "400");
    await user.click(
      screen.getByRole("button", { name: "Use compact vertical tabs" }),
    );
    expect(
      screen.getByRole("separator", { name: "Resize sidebar" }),
    ).toHaveAttribute("aria-valuenow", "46");
    view.unmount();
    render(<Harness />);
    expect(
      screen.getByRole("separator", { name: "Resize sidebar" }),
    ).toHaveAttribute("aria-valuenow", "46");
    expect(screen.queryByRole("button", { name: "Expand sidebar" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Use horizontal tabs" }),
    ).toHaveAttribute("data-layout", "compact");
    await user.click(
      screen.getByRole("button", { name: "Use horizontal tabs" }),
    );
    expect(screen.queryByRole("tablist", { name: "Workspace" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Use vertical tabs" }));
    expect(
      screen.getByRole("separator", { name: "Resize sidebar" }),
    ).toHaveAttribute("aria-valuenow", "400");
    localStorage.removeItem("giteverything.work-tab-layout");
  });

  it("resolves logical drag thresholds with hysteresis and no accidental click or narrow-window collapse", () => {
    const expanded = beginWorkRailDrag(
      { railWidth: 256, railCollapsed: false },
      256,
    );
    expect(moveWorkRailDrag(expanded, 0)).toBe(expanded);
    expect(moveWorkRailDrag(expanded, -47).next).toEqual({
      railWidth: 209,
      railCollapsed: false,
    });
    const compact = moveWorkRailDrag(expanded, -48);
    expect(compact.next).toEqual({ railWidth: 256, railCollapsed: true });
    expect(moveWorkRailDrag(compact, -30).next.railCollapsed).toBe(true);
    const reopened = moveWorkRailDrag(compact, -24);
    expect(reopened.next).toEqual({ railWidth: 232, railCollapsed: false });
    expect(moveWorkRailDrag(reopened, 32).next.railWidth).toBe(288);
    const fromCompact = beginWorkRailDrag(
      { railWidth: 300, railCollapsed: true },
      46,
    );
    expect(moveWorkRailDrag(fromCompact, 185).next.railCollapsed).toBe(true);
    const opened = moveWorkRailDrag(fromCompact, 186);
    expect(opened.next).toEqual({ railWidth: 232, railCollapsed: false });
    expect(moveWorkRailDrag(opened, 242).next.railWidth).toBe(288);
    expect(moveWorkRailDrag(opened, 150).next.railCollapsed).toBe(true);
    const narrow = beginWorkRailDrag(
      { railWidth: 256, railCollapsed: false },
      144,
    );
    expect(moveWorkRailDrag(narrow, -2)).toBe(narrow);
    expect(moveWorkRailDrag(narrow, 0).next.railCollapsed).toBe(false);
    expect(
      moveWorkRailDrag(moveWorkRailDrag(narrow, 8), 0).next.railCollapsed,
    ).toBe(false);
  });

  it("previews collapse and reverse drag without saving until release, cancels and keeps tab/focus/remembered width", async () => {
    const user = userEvent.setup();
    openDocuments();
    const key = "giteverything.work-tab-layout";
    const initial = {
      vertical: true,
      railCollapsed: false,
      railWidth: 256,
      queuesCollapsed: false,
    };
    localStorage.setItem(key, JSON.stringify(initial));
    function Harness() {
      const layout = useWorkTabLayout();
      return (
        <>
          <VerticalWorkTitleBar
            native={false}
            collapsed={layout.railCollapsed}
            title="GitEverything"
            bindings={new Map()}
            onSwitchLayout={layout.cycleLayout}
            dockDragActive={false}
          />
          <WorkDocumentBar
            vertical={layout.vertical}
            collapsed={layout.railCollapsed}
            railWidth={layout.railWidth}
            onResizeRail={layout.setRailWidth}
            onPreviewRailResize={layout.previewRailResize}
            railResizeEpoch={layout.railResizeEpoch}
            onSwitchLayout={layout.cycleLayout}
          />
        </>
      );
    }
    const mount = render(<Harness />);
    const separator = screen.getByRole("separator", { name: "Resize sidebar" });
    const saved = () => JSON.parse(localStorage.getItem(key) ?? "null");
    const selected = () =>
      document.querySelector('[data-work-tab][aria-selected="true"]')?.id;
    const selectedBefore = selected();
    const pointer = (type: string, x: number, pointerId = 11) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        button: 0,
        clientX: x,
      });
      Object.defineProperty(event, "pointerId", { value: pointerId });
      fireEvent(separator, event);
    };
    separator.focus();
    pointer("pointerdown", 300);
    pointer("pointerup", 300);
    expect(saved()).toEqual(initial);
    pointer("pointerdown", 300);
    pointer("pointermove", 252);
    expect(separator).toHaveAttribute("aria-valuenow", "46");
    expect(saved()).toEqual(initial);
    expect(
      screen.getByRole("button", { name: "Use horizontal tabs" }),
    ).toBeVisible();
    expect(document.activeElement).toBe(separator);
    expect(selected()).toBe(selectedBefore);
    pointer("pointermove", 270);
    expect(separator).toHaveAttribute("aria-valuenow", "46");
    pointer("pointercancel", 270);
    expect(separator).toHaveAttribute("aria-valuenow", "256");
    expect(saved()).toEqual(initial);
    pointer("pointerdown", 300);
    pointer("pointermove", 252);
    pointer("pointerup", 252);
    expect(saved()).toEqual({ ...initial, railCollapsed: true });
    expect(separator).toHaveAttribute("aria-valuenow", "46");
    pointer("pointerdown", 100);
    pointer("pointermove", 285);
    expect(separator).toHaveAttribute("aria-valuenow", "46");
    pointer("pointermove", 286);
    expect(separator).toHaveAttribute("aria-valuenow", "232");
    expect(saved()).toEqual({ ...initial, railCollapsed: true });
    pointer("pointermove", 342);
    expect(separator).toHaveAttribute("aria-valuenow", "288");
    pointer("pointerup", 342);
    expect(saved()).toEqual({ ...initial, railWidth: 288 });
    expect(selected()).toBe(selectedBefore);
    // Keyboard collapse and explicit toggle preserve the expanded preference.
    separator.focus();
    await user.keyboard("{Home}");
    expect(saved()).toEqual({
      ...initial,
      railCollapsed: true,
      railWidth: 288,
    });
    mount.unmount();
    render(<Harness />);
    const compact = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(compact).toHaveAttribute("aria-valuenow", "46");
    compact.focus();
    await user.keyboard("{ArrowRight}");
    expect(compact).toHaveAttribute("aria-valuenow", "288");
    expect(saved()).toEqual({ ...initial, railWidth: 288 });
    localStorage.removeItem(key);
  });

  it.each([false, true])(
    "uses the same hover queue menu in vertical/compact (collapsed=%s) without a separate arrow",
    async (collapsed) => {
      const user = userEvent.setup({ skipHover: true });
      const onQueueFlyoutHost = vi.fn();
      openDocuments();
      render(
        <WorkDocumentBar
          vertical
          collapsed={collapsed}
          onQueueFlyoutHost={onQueueFlyoutHost}
        />,
      );
      const home = tab("My works");
      expect(
        screen.queryByRole("button", {
          name: /collapse work queues|expand work queues/i,
        }),
      ).toBeNull();
      expect(document.getElementById("work-sidebar-queue-host")).toBeNull();
      await user.hover(home);
      expect(home).toHaveAttribute("aria-expanded", "true");
      const menu = onQueueFlyoutHost.mock.lastCall?.[0]?.node;
      expect(menu).toBeInstanceOf(HTMLElement);
      await user.hover(menu);
      expect(home).toHaveAttribute("aria-expanded", "true");
      await user.unhover(menu);
      await waitFor(() =>
        expect(home).toHaveAttribute("aria-expanded", "false"),
      );
      await user.click(home);
      expect(home).toHaveAttribute("aria-selected", "true");
      expect(home).toHaveAttribute("aria-expanded", "false");
      act(() => home.focus());
      await user.keyboard("{ArrowRight}");
      expect(home).toHaveAttribute("aria-expanded", "true");
      await user.keyboard("{Escape}");
      expect(home).toHaveAttribute("aria-expanded", "false");
    },
  );
});

it("keeps a read-only source tab distinct from the origin MR and checkout tab", async () => {
  openDocuments();
  const original = focusedWorkDocument(store());
  expect(original).toBe(documentId(SECOND));
  const document = {
    repoPath: FIRST.repoPath,
    repoName: FIRST.repoName,
    sourceSnapshot: {
      commit: "a".repeat(40),
      path: "packages/sdk/src/index.ts",
      line: 27,
      column: 10,
      label: "Pinned by lockfile",
    },
  };
  const sourceId = repositoryDocumentId(document);
  expect(sourceId).not.toBe(
    repositoryDocumentId({ repoPath: document.repoPath }),
  );
  store().openRepositorySource(document);
  expect(focusedWorkDocument(store())).toBe(original);
  expect(store().workDocuments.activeId).toBe(original);
  expect(store().repositorySourceFocus?.id).toBe(sourceId);
  await store().activateWorkDocument(documentId(SECOND));
  expect(focusedWorkDocument(store())).toBe(original);
  expect(store().repositorySourceFocus?.epoch).not.toBe(
    store().interactionEpoch,
  );
  await store().activateWorkDocument(sourceId);
  expect(store().repositorySourceFocus?.epoch).toBe(store().interactionEpoch);
  store().closeWorkDocument(sourceId);
  expect(
    store().workDocuments.repositories?.some(
      (entry) => repositoryDocumentId(entry) === sourceId,
    ),
  ).toBe(false);
  expect(focusedWorkDocument(store())).toBe(original);
});

it.each([false, true])(
  "opens global search from the vertical titlebar (compact=%s)",
  async (compact) => {
    const user = userEvent.setup();
    const search = vi.fn();
    function SidebarActions() {
      useHotkeyAction("command-palette", search);
      return (
        <>
          <VerticalWorkTitleBar
            native={false}
            collapsed={compact}
            title=""
            bindings={new Map()}
            onSwitchLayout={() => undefined}
            dockDragActive={false}
          />
          <WorkDocumentBar vertical collapsed={compact} />
        </>
      );
    }
    render(<SidebarActions />);
    await user.click(screen.getByRole("button", { name: "Global search" }));
    expect(search).toHaveBeenCalledOnce();
  },
);

it.each(["horizontal", "vertical", "compact"] as const)(
  "opens and reuses Settings and Help from commands without sidebar duplicates (%s)",
  async (layout) => {
    const user = userEvent.setup();
    const client = new QueryClient({
      defaultOptions: { queries: { enabled: false } },
    });
    client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
    function UtilityCommands() {
      const palette = useCommandPalette();
      const active = useUiStore((s) =>
        s.view === "settings" || s.view === "help" ? s.view : null,
      );
      useHotkeysListener();
      useCloseActiveWorkTabShortcut(active);
      useHotkeyAction("command-palette", palette.show);
      useHotkeyAction("show-help", store().openHelp);
      useHotkeyAction("open-settings", store().openSettings);
      return (
        <>
          <WorkDocumentBar
            vertical={layout !== "horizontal"}
            collapsed={layout === "compact"}
          />
          <CommandPalette
            open={palette.open}
            onOpenChange={palette.onOpenChange}
            origin={palette.origin}
          />
        </>
      );
    }
    const { container } = render(
      <QueryClientProvider client={client}>
        <UtilityCommands />
      </QueryClientProvider>,
    );
    expect(container.querySelector(".work-vertical-footer")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open user guide" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Open settings" })).toBeNull();
    expect(
      screen.getAllByRole("tab").map((entry) => entry.textContent),
    ).toHaveLength(2);

    await user.keyboard("{Control>},{/Control}");
    const settings = tab("Settings");
    expect(settings).toHaveAttribute("aria-selected", "true");
    await user.click(tab("Repositories"));
    // This is also the action dispatched by the native Settings menu.
    act(() => expect(dispatchAction("open-settings")).toBe(true));
    expect(tab("Settings")).toBe(settings);
    expect(settings).toHaveAttribute("aria-selected", "true");
    settings.focus();
    await user.keyboard("{Meta>},{/Meta}");
    expect(screen.getAllByRole("tab", { name: "Settings" })).toHaveLength(1);
    expect(settings).toHaveFocus();
    await user.keyboard("{Control>}w{/Control}");
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull(),
    );
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");

    // Reopen Settings from the real command palette after closing its tab.
    await user.keyboard("{Control>}k{/Control}");
    const settingsSearch = await screen.findByRole("textbox", {
      name: "Search commands",
    });
    await user.type(settingsSearch, "Open settings");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(tab("Settings")).toHaveAttribute("aria-selected", "true"),
    );
    expect(screen.getAllByRole("tab", { name: "Settings" })).toHaveLength(1);
    tab("Settings").focus();
    await user.keyboard("{Control>}w{/Control}");
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull(),
    );
    expect(tab("Repositories")).toHaveFocus();

    // Find Help in the real shared command palette, even without the footer.
    await user.keyboard("{Control>}k{/Control}");
    const search = await screen.findByRole("textbox", {
      name: "Search commands",
    });
    await user.type(search, "Open user guide");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(tab("Help")).toHaveAttribute("aria-selected", "true"),
    );
    const help = tab("Help");
    await user.keyboard("{F1}");
    expect(screen.getAllByRole("tab", { name: "Help" })).toHaveLength(1);
    await user.click(tab("Repositories"));
    await user.keyboard("{F1}");
    expect(tab("Help")).toBe(help);
    expect(help).toHaveAttribute("aria-selected", "true");
    help.focus();
    await user.keyboard("{Meta>}w{/Meta}");
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: "Help" })).toBeNull(),
    );
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  },
);

describe("All Worktrees work tab", () => {
  it("opens a single tab alongside Settings, cycles and closes independently", async () => {
    const user = userEvent.setup();
    render(<WorkTabsHost />);
    act(() => store().openSettings());
    act(() => store().openAllWorktrees());
    act(() => store().openAllWorktrees());
    expect(screen.getAllByRole("tab", { name: "Worktrees" })).toHaveLength(1);
    expect(tab("Worktrees")).toHaveAttribute(
      "aria-controls",
      "work-all-worktrees-panel",
    );
    expect(tab("Worktrees")).toHaveAttribute("aria-selected", "true");
    await user.click(tab("Settings"));
    expect(tab("Worktrees")).toHaveAttribute("aria-selected", "false");
    act(() => dispatchAction("work-next-document"));
    expect(tab("Worktrees")).toHaveAttribute("aria-selected", "true");
    await user.click(tab("Repositories"));
    await user.click(
      screen.getByRole("button", { name: "Close Worktrees tab" }),
    );
    expect(screen.queryByRole("tab", { name: "Worktrees" })).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab("Settings")).toBeVisible();
  });
  it.each([true, false])(
    "supports the vertical rail (compact=%s)",
    async (collapsed) => {
      store().openAllWorktrees();
      render(<WorkDocumentBar vertical collapsed={collapsed} />);
      expect(tab("Worktrees")).toHaveAttribute("aria-selected", "true");
      await userEvent.click(tab("Repositories"));
      await userEvent.click(tab("Worktrees"));
      expect(tab("Worktrees")).toHaveAttribute("aria-selected", "true");
    },
  );
});

it("keeps Settings, Help and Worktrees independent when all are open", async () => {
  const user = userEvent.setup();
  render(<WorkTabsHost />);
  act(() => store().openSettings());
  act(() => store().openHelp());
  act(() => store().openAllWorktrees());
  for (const name of ["Settings", "Help", "Worktrees"]) {
    expect(screen.getAllByRole("tab", { name })).toHaveLength(1);
  }
  expect(tab("Worktrees")).toHaveAttribute("aria-selected", "true");
  await user.click(tab("Help"));
  expect(tab("Help")).toHaveAttribute("aria-selected", "true");
  act(() => dispatchAction("work-next-document"));
  expect(tab("Worktrees")).toHaveAttribute("aria-selected", "true");
  await user.click(tab("Repositories"));
  await user.click(screen.getByRole("button", { name: "Close Help tab" }));
  expect(screen.queryByRole("tab", { name: "Help" })).toBeNull();
  expect(tab("Worktrees")).toBeVisible();
  expect(tab("Settings")).toBeVisible();
  expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
});

describe("workspace visit history controls", () => {
  const back = () =>
    screen.getByRole("button", { name: "Previous visited tab" });
  const forward = () =>
    screen.getByRole("button", { name: "Next visited tab" });
  function HistoryHarness(props: {
    mode: "horizontal" | "vertical" | "compact";
    blocked?: boolean;
    hotkeys?: Record<string, string | null>;
  }) {
    const [client] = useState(() => {
      const value = new QueryClient({
        defaultOptions: { queries: { enabled: false } },
      });
      value.setQueryData(settingsKeys.settings, {
        ...DEFAULT_SETTINGS,
        hotkeys: props.hotkeys ?? {},
      });
      return value;
    });
    return (
      <QueryClientProvider client={client}>
        <HistoryHarnessInner {...props} />
      </QueryClientProvider>
    );
  }
  function HistoryHarnessInner({
    mode,
    blocked = false,
  }: {
    mode: "horizontal" | "vertical" | "compact";
    blocked?: boolean;
  }) {
    useHotkeysListener();
    const bindings = useEffectiveBindings();
    return (
      <>
        {mode !== "horizontal" && (
          <VerticalWorkTitleBar
            native={false}
            collapsed={mode === "compact"}
            title=""
            bindings={bindings}
            onSwitchLayout={() => undefined}
            dockDragActive={false}
            navigationBlocked={blocked}
          />
        )}
        <WorkDocumentBar
          vertical={mode !== "horizontal"}
          collapsed={mode === "compact"}
          onSwitchLayout={() => undefined}
          navigationBlocked={blocked}
          bindings={bindings}
        />
        <input aria-label="History typing test" />
      </>
    );
  }

  it.each(["horizontal", "vertical", "compact"] as const)(
    "traverses actual visits, truncates forward on new navigation and keeps file navigation separate (%s)",
    async (mode) => {
      const user = userEvent.setup();
      render(<HistoryHarness mode={mode} />);
      expect(back()).toBeDisabled();
      expect(forward()).toBeDisabled();
      await user.click(tab("Repositories"));
      act(() => store().openSettings());
      expect(back()).toBeEnabled();
      expect(forward()).toBeDisabled();
      await user.click(back());
      expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
      expect(forward()).toBeEnabled();
      await user.click(forward());
      expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
      await user.click(back());
      await user.click(tab("My works"));
      expect(forward()).toBeDisabled();
      expect(store().workspaceTabHistory).toEqual({
        entries: ["home", "repositories", "home"],
        index: 2,
      });
      await user.click(back());
      await user.click(back());
      expect(back()).toBeDisabled();
      expect(forward()).toBeEnabled();
    },
  );

  it.each(["horizontal", "vertical", "compact"] as const)(
    "uses actual distinct history shortcuts, leaves typing alone and skips closed tabs (%s)",
    async (mode) => {
      const user = userEvent.setup();
      const view = render(<HistoryHarness mode={mode} />);
      expect(back()).toHaveAttribute("aria-keyshortcuts", "Control+Alt+[");
      expect(forward()).toHaveAttribute("aria-keyshortcuts", "Control+Alt+]");
      await user.click(tab("Repositories"));
      act(() => store().openSettings());
      act(() => store().openHelp());
      act(() => store().closeSettings());
      const press = (key: "[" | "]", target = document.body) =>
        fireEvent.keyDown(target, {
          key,
          code: key === "[" ? "BracketLeft" : "BracketRight",
          ctrlKey: true,
          altKey: true,
        });
      const input = screen.getByRole("textbox", {
        name: "History typing test",
      });
      input.focus();
      expect(press("[", input)).toBe(true);
      expect(tab("Help")).toHaveAttribute("aria-selected", "true");
      input.blur();
      expect(press("[")).toBe(false);
      expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
      expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
      expect(press("]")).toBe(false);
      expect(tab("Help")).toHaveAttribute("aria-selected", "true");
      const original = store().workspaceTabHistory;
      view.rerender(<HistoryHarness mode={mode} blocked />);
      press("[");
      expect(store().workspaceTabHistory).toBe(original);
      expect(back()).toBeDisabled();
    },
  );

  it("does not dispatch through focused modal, connection prompt or confirmation", async () => {
    const user = userEvent.setup();
    render(<HistoryHarness mode="horizontal" />);
    await user.click(tab("Repositories"));
    const original = store().workspaceTabHistory;
    const press = (target: HTMLElement) =>
      fireEvent.keyDown(target, {
        key: "[",
        code: "BracketLeft",
        ctrlKey: true,
        altKey: true,
      });
    const modal = render(
      <div data-slot="dialog-content" data-open="">
        <button type="button">Modal inside</button>
      </div>,
    );
    const inside = modal.getByRole("button", { name: "Modal inside" });
    inside.focus();
    press(inside);
    expect(store().workspaceTabHistory).toBe(original);
    modal.unmount();
    act(() =>
      useUiStore.setState({ workDocumentConnection: { document: FIRST } }),
    );
    expect(back()).toBeDisabled();
    press(document.body);
    expect(store().workspaceTabHistory).toBe(original);
    act(() => store().clearWorkDocumentConnection());
    act(() => {
      void useConfirm
        .getState()
        .ask({
          title: "Check",
          body: "Verify guard",
          confirmLabel: "Continue",
        });
    });
    expect(back()).toBeDisabled();
    press(document.body);
    expect(store().workspaceTabHistory).toBe(original);
    act(() => useConfirm.getState().answer(false));
    expect(back()).toBeEnabled();
    press(document.body);
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("uses the configured key and honors explicit Unbound in real titlebar and dispatcher", async () => {
    const user = userEvent.setup();
    render(
      <HistoryHarness
        mode="vertical"
        hotkeys={{
          "workspace-history-back": "f10",
          "workspace-history-forward": null,
        }}
      />,
    );
    await user.click(tab("Repositories"));
    expect(back()).toHaveAttribute("aria-keyshortcuts", "F10");
    expect(forward()).not.toHaveAttribute("aria-keyshortcuts");
    fireEvent.keyDown(document.body, {
      key: "[",
      code: "BracketLeft",
      ctrlKey: true,
      altKey: true,
    });
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.body, { key: "F10", code: "F10" });
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.body, {
      key: "]",
      code: "BracketRight",
      ctrlKey: true,
      altKey: true,
    });
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    await user.click(forward());
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  });

  it("keeps the same history across layout change and skips a closed inactive tab", async () => {
    const user = userEvent.setup();
    const view = render(<HistoryHarness mode="horizontal" />);
    act(() => store().openSettings());
    act(() => store().openHelp());
    view.rerender(<HistoryHarness mode="compact" />);
    await user.click(back());
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    act(() => store().closeHelp());
    expect(forward()).toBeDisabled();
    await user.click(back());
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("removes a closed current tab and treats reopening its identity as a new visit", async () => {
    const user = userEvent.setup();
    render(<HistoryHarness mode="horizontal" />);
    act(() => store().openSettings());
    await user.click(tab("Repositories"));
    await user.click(tab("Settings"));
    await user.click(
      screen.getByRole("button", { name: "Close Settings tab" }),
    );
    expect(store().workspaceTabHistory.entries).not.toContain("settings");
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    await user.click(back());
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    expect(forward()).toBeEnabled();
    act(() => store().openSettings());
    expect(store().workspaceTabHistory).toEqual({
      entries: ["home", "settings"],
      index: 1,
    });
    expect(forward()).toBeDisabled();
  });

  it("retains a guarded Settings draft until the original leave guard resumes", async () => {
    render(<HistoryHarness mode="horizontal" />);
    act(() => store().openSettings());
    const original = store().workspaceTabHistory;
    let resume: (() => void) | undefined;
    act(() =>
      store().setSettingsLeaveGuard((next) => {
        resume = next;
      }),
    );
    fireEvent.keyDown(document.body, {
      key: "[",
      code: "BracketLeft",
      ctrlKey: true,
      altKey: true,
    });
    expect(resume).toBeTypeOf("function");
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    expect(store().workspaceTabHistory).toBe(original);
    act(() => {
      store().setSettingsLeaveGuard(null);
      resume?.();
    });
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    expect(forward()).toBeEnabled();
  });

  it("replays independently visited MR tabs using the ordinary validated activation and skips closed MRs", async () => {
    const user = userEvent.setup();
    render(<HistoryHarness mode="vertical" />);
    act(openDocuments);
    await user.click(back());
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(store().workspaceTabHistory.index).toBe(1);
    await user.click(forward());
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(store().workspaceTabHistory.index).toBe(2);
    const visitHistory = store().workspaceTabHistory;
    // Updating the current MR file/section does not create a workspace visit.
    act(() =>
      store().updateWorkDocument(documentId(SECOND), {
        section: "files",
        selectedPath: "example.ts",
      }),
    );
    expect(store().workspaceTabHistory).toBe(visitHistory);
    act(() => store().closeWorkDocument(documentId(FIRST)));
    await user.click(back());
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("replays read-only source tab visits without losing the ordinary MR they cover", async () => {
    const user = userEvent.setup();
    render(<HistoryHarness mode="horizontal" />);
    act(openDocuments);
    const source = {
      repoPath: FIRST.repoPath,
      repoName: FIRST.repoName,
      sourceSnapshot: {
        commit: "a".repeat(40),
        path: "src/index.ts",
        line: 1,
        column: 1,
        label: "Source",
      },
    };
    act(() => store().openRepositorySource(source));
    const history = store().workspaceTabHistory;
    expect(history.entries.at(-1)).toBe(repositoryDocumentId(source));
    await user.click(back());
    expect(focusedWorkDocument(store())).toBe(documentId(SECOND));
    expect(store().workspaceTabHistory.index).toBe(history.index - 1);
    await user.click(forward());
    expect(store().workspaceTabHistory.index).toBe(history.index);
    expect(store().repositorySourceFocus?.id).toBe(
      repositoryDocumentId(source),
    );
  });

  it("records a single visit when leaving a source tab for a different workspace tab", async () => {
    const user = userEvent.setup();
    render(<HistoryHarness mode="horizontal" />);
    act(openDocuments);
    const source = {
      repoPath: FIRST.repoPath,
      repoName: FIRST.repoName,
      sourceSnapshot: {
        commit: "a".repeat(40),
        path: "src/other.ts",
        line: 1,
        column: 1,
        label: "Source",
      },
    };
    act(() => store().openRepositorySource(source));
    const history = store().workspaceTabHistory;
    await user.click(tab("Repositories"));
    expect(store().workspaceTabHistory.entries).toEqual([
      ...history.entries,
      "repositories",
    ]);
    await user.click(back());
    expect(store().workspaceTabHistory.index).toBe(history.index);
    await user.click(forward());
    expect(store().workspaceTabHistory.index).toBe(history.index + 1);
  });

  it("does not traverse while a modal blocks workspace navigation", async () => {
    const user = userEvent.setup();
    const view = render(<HistoryHarness mode="horizontal" />);
    await user.click(tab("Repositories"));
    const original = store().workspaceTabHistory;
    view.rerender(<HistoryHarness mode="horizontal" blocked />);
    expect(back()).toBeDisabled();
    await user.click(back());
    expect(store().workspaceTabHistory).toBe(original);
  });
});

it.each(["horizontal", "vertical", "compact"] as const)(
  "owns one final MR chat titlebar seat after global controls and retires it for another document (%s)",
  (layout) => {
    const host = vi.fn();
    const vertical = layout !== "horizontal";
    const activity = <button type="button">Notifications</button>;
    function Chrome({ doc }: { doc: string | null }) {
      return (
        <>
          {vertical ? (
            <VerticalWorkTitleBar
              native={false}
              collapsed={layout === "compact"}
              title=""
              bindings={new Map()}
              onSwitchLayout={() => undefined}
              dockDragActive={false}
              reviewChatHeaderKey={doc}
              onReviewChatHeaderHost={host}
              activityControl={activity}
            />
          ) : (
            <WorkDocumentBar
              reviewChatHeaderKey={doc}
              onReviewChatHeaderHost={host}
              activityControl={activity}
            />
          )}
        </>
      );
    }
    const { container, rerender } = render(<Chrome doc="mr-seven" />);
    const seat = container.querySelector(
      '[data-review-chat-header="mr-seven"]',
    )!;
    expect(seat).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Keyboard shortcuts" }),
    ).toBeNull();
    for (const label of ["Global search", "Notifications"]) {
      const control = screen.getByRole("button", { name: label });
      expect(
        control.compareDocumentPosition(seat) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(seat.parentElement?.lastElementChild).toBe(seat);
    rerender(<Chrome doc="mr-eight" />);
    const next = container.querySelector(
      '[data-review-chat-header="mr-eight"]',
    );
    expect(next).not.toBe(seat);
    expect(seat.isConnected).toBe(false);
    expect(host.mock.lastCall?.[0]).toBe(next);
    rerender(<Chrome doc={null} />);
    expect(container.querySelector("[data-review-chat-header]")).toBeNull();
    expect(host.mock.lastCall?.[0]).toBeNull();
  },
);

describe("immediate close while the successor proves its identity", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((success, failure) => {
      resolve = success;
      reject = failure;
    });
    return { promise, resolve, reject };
  }
  function Host() {
    const active = useUiStore(closeableWorkTab);
    useHotkeysListener();
    useCloseActiveWorkTabShortcut(active);
    return <WorkDocumentBar />;
  }
  function show() {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
    return render(
      <QueryClientProvider client={client}>
        <Host />
      </QueryClientProvider>,
    );
  }
  const third = {
    ...FIRST,
    number: 9,
    title: "Third merge request",
    repoPath: "/repos/third",
  };
  function openThird() {
    store().openPr({
      kind: "remote",
      ref: String(third.number),
      repoPath: third.repoPath,
      repoName: third.repoName,
      section: "conversation",
      document: third,
    });
  }

  it.each(["Meta", "Control"])(
    "removes the closed MR before slow successor proof; %s+W repeat cannot close another",
    async (modifier) => {
      openDocuments();
      const pending = deferred<Awaited<ReturnType<typeof validateRepo>>>();
      vi.mocked(validateRepo).mockReturnValueOnce(pending.promise);
      show();
      const old = tab(/Second merge request/);
      old.focus();
      await userEvent.keyboard(`{${modifier}>}w{/${modifier}}`);
      expect(tab(/First merge request/)).toBeInTheDocument();
      expect(
        screen.queryByRole("tab", { name: /Second merge request/ }),
      ).toBeNull();
      expect(store().workDocuments.activeId).toBeNull();
      expect(store().repoPath).toBeNull();
      expect(store().selectedPr).toBeNull();
      expect(store().workspaceTabHistory.entries).not.toContain(
        documentId(SECOND),
      );
      // The initial Home visit remains only once, no intermediate Home created.
      expect(
        store().workspaceTabHistory.entries.filter((entry) => entry === "home"),
      ).toHaveLength(1);
      // Generate real repeated key-downs via user-event rather than manually
      // constructing raw platform-modifier flags.
      await userEvent.keyboard(`{${modifier}>}{w>2/}{/${modifier}}`);
      expect(tab(/First merge request/)).toBeInTheDocument();
      await act(async () =>
        pending.resolve({ root: FIRST.repoPath, name: FIRST.repoName }),
      );
      await waitFor(() =>
        expect(tab(/First merge request/)).toHaveAttribute(
          "aria-selected",
          "true",
        ),
      );
      expect(tab(/First merge request/)).toHaveFocus();
      expect(store().selectedPr?.id).toBe(String(FIRST.number));
      expect(
        store().workspaceTabHistory.entries.filter((entry) => entry === "home"),
      ).toHaveLength(1);
    },
  );

  it("a newer explicit third-tab activation retires the pending second and its late result", async () => {
    openDocuments();
    openThird();
    const pending = deferred<Awaited<ReturnType<typeof validateRepo>>>();
    vi.mocked(validateRepo).mockReturnValueOnce(pending.promise);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Close team/repo !9" }));
    expect(
      screen.queryByRole("tab", { name: /Third merge request/ }),
    ).toBeNull();
    // The remaining tab chosen explicitly wins even when the old automatic
    // successor returns afterwards.
    await userEvent.click(tab(/First merge request/));
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await act(async () =>
      pending.resolve({ root: SECOND.repoPath, name: SECOND.repoName }),
    );
    expect(store().selectedPr?.id).toBe(String(FIRST.number));
    expect(
      store().workDocuments.documents.some(
        (doc) => documentId(doc) === documentId(third),
      ),
    ).toBe(false);
  });

  it("a failed repository successor does not resurrect the confirmed close", async () => {
    store().openRepo({ root: "/repo/other", name: "Other checkout" });
    store().openPr({
      kind: "remote",
      ref: String(FIRST.number),
      repoPath: FIRST.repoPath,
      repoName: FIRST.repoName,
      section: "conversation",
      document: FIRST,
    });
    const pending = deferred<Awaited<ReturnType<typeof validateRepo>>>();
    vi.mocked(validateRepo).mockReturnValueOnce(pending.promise);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Close team/repo !7" }));
    expect(
      screen.queryByRole("tab", { name: /First merge request/ }),
    ).toBeNull();
    await act(async () => pending.reject(new Error("checkout deleted")));
    await waitFor(() => expect(store().view).toBe("mywork"));
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    expect(tab(/Other checkout/)).toBeInTheDocument();
    expect(store().repoPath).toBeNull();
  });

  it("refuses a successor whose validated checkout root changed", async () => {
    openDocuments();
    vi.mocked(validateRepo).mockResolvedValueOnce({
      root: "/wrong/root",
      name: "wrong",
    });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Close team/repo !8" }));
    expect(
      screen.queryByRole("tab", { name: /Second merge request/ }),
    ).toBeNull();
    await waitFor(() =>
      expect(store().workDocumentConnection?.document).toMatchObject({
        number: FIRST.number,
      }),
    );
    expect(store().selectedPr).toBeNull();
    expect(store().view).toBe("mywork");
    expect(store().workDocuments.documents).toHaveLength(1);
  });

  it.each(["settings", "help", "all-worktrees", "explore"] as const)(
    "opening %s during successor proof retires it and closing returns to Home",
    async (utility) => {
      openDocuments();
      const pending = deferred<Awaited<ReturnType<typeof validateRepo>>>();
      vi.mocked(validateRepo).mockReturnValueOnce(pending.promise);
      show();
      fireEvent.click(
        screen.getByRole("button", { name: "Close team/repo !8" }),
      );
      expect(store().repoPath).toBeNull();
      act(() => {
        if (utility === "settings") store().openSettings();
        else if (utility === "help") store().openHelp();
        else if (utility === "all-worktrees") store().openAllWorktrees();
        else store().openExplore();
      });
      expect(store().view).toBe(utility);
      expect(store().previousView).toBe("mywork");
      await act(async () =>
        pending.resolve({ root: FIRST.repoPath, name: FIRST.repoName }),
      );
      expect(store().view).toBe(utility);
      act(() => {
        if (utility === "settings") store().requestCloseSettingsTab();
        else if (utility === "help") store().closeHelp();
        else if (utility === "all-worktrees") store().closeAllWorktrees();
        else store().closeExplore();
      });
      expect(store().view).toBe("mywork");
      expect(store().workDocuments.documents).toHaveLength(1);
    },
  );

  it("an unconnected successor requests its own connection, not the closed MR", async () => {
    const remote = { ...FIRST, title: "Remote only review", repoPath: "" };
    store().addBackgroundWorkDocument(remote);
    store().openPr({
      kind: "remote",
      ref: String(SECOND.number),
      repoPath: SECOND.repoPath,
      repoName: SECOND.repoName,
      section: "conversation",
      document: SECOND,
    });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Close team/repo !8" }));
    expect(
      screen.queryByRole("tab", { name: /Second merge request/ }),
    ).toBeNull();
    await waitFor(() =>
      expect(store().workDocumentConnection?.document).toMatchObject({
        title: remote.title,
        repoPath: "",
      }),
    );
    expect(store().workDocumentConnection?.closeDocumentId).toBeUndefined();
    expect(store().view).toBe("mywork");
    expect(tab(/Remote only review/)).toBeInTheDocument();
  });

  it("does not wait for a cold shell warmup on the already-validated successor", async () => {
    openDocuments();
    const warm = vi.fn(() => ({
      settled: new Promise<void>(() => {
        /* Never resolves in this test. */
      }),
      stillCurrent: () => true,
    }));
    registerRepoShellWarmup(warm);
    try {
      show();
      fireEvent.click(
        screen.getByRole("button", { name: "Close team/repo !8" }),
      );
      await waitFor(() =>
        expect(tab(/First merge request/)).toHaveAttribute(
          "aria-selected",
          "true",
        ),
      );
      expect(warm).not.toHaveBeenCalled();
    } finally {
      registerRepoShellWarmup(() => ({
        settled: Promise.resolve(),
        stillCurrent: () => true,
      }));
    }
  });
});

// The installed Tauri 2.12.2 drag listener reads the actual composed path
// at document mousedown/up. Observe the event-scoped native marker there,
// not an artificial click handler or a permanent overlay.
function observedTitlebarMarker(
  target: Element,
  eventType: "mousedown" | "mouseup" = "mousedown",
  options: MouseEventInit = {},
) {
  let marker: string | null | undefined;
  const observe = (event: MouseEvent) => {
    const html = event
      .composedPath()
      .find((node): node is HTMLElement => node instanceof HTMLElement);
    marker = html?.getAttribute("data-tauri-drag-region");
  };
  document.addEventListener(eventType, observe, { once: true });
  fireEvent(
    target,
    new MouseEvent(eventType, {
      bubbles: true,
      composed: true,
      button: 0,
      detail: 1,
      ...options,
    }),
  );
  document.removeEventListener(eventType, observe);
  return marker;
}

it("qualifies only unused horizontal titlebar hit targets for native window drag", async () => {
  openDocuments();
  const { unmount } = render(<WorkDocumentBar titleBar />);
  const strip = screen.getByRole("tablist", { name: "Work documents" });
  const rail = strip.querySelector(".work-titlebar-rail")!;
  const nested = document.createElement("div");
  rail.append(nested);
  expect(observedTitlebarMarker(nested)).toBe("");
  expect(observedTitlebarMarker(nested, "mouseup", { detail: 2 })).toBe("");
  await act(async () => {
    /* event-scoped native marker expires */
  });
  expect(nested).not.toHaveAttribute("data-tauri-drag-region");
  expect(observedTitlebarMarker(tab(/First merge request/))).toBe("false");
  expect(observedTitlebarMarker(tab("Repositories"))).toBe("false");
  expect(
    observedTitlebarMarker(
      screen.getByRole("button", { name: "Global search" }),
    ),
  ).toBe("false");
  expect(observedTitlebarMarker(nested, "mousedown", { ctrlKey: true })).toBe(
    "false",
  );
  await act(async () => {
    /* restore author marker */
  });
  expect(nested).not.toHaveAttribute("data-tauri-drag-region");
  unmount();
});

it.each([false, true])(
  "supports relocated sparse titlebar toolbars in expanded/compact layout (compact=%s)",
  async (compact) => {
    function Harness() {
      const [host, setHost] = useState<HTMLDivElement | null>(null);
      return (
        <>
          <VerticalWorkTitleBar
            native
            collapsed={compact}
            title=""
            bindings={new Map()}
            onSwitchLayout={() => undefined}
            dockDragActive={false}
            workspaceHeaderKey="fixture"
            onWorkspaceHeaderHost={setHost}
          />
          <WorkspaceToolbar host={host}>
            <nav aria-label="Synthetic toolbar">
              <div data-testid="blank-gap" />
              <span data-testid="static-label">Pipeline passed</span>
              <span data-testid="selectable" style={{ userSelect: "text" }}>
                Copy this label
              </span>
              <button type="button">
                <span data-testid="inner-button">Action</span>
              </button>
              <input aria-label="Search" />
              <span
                role="combobox"
                aria-expanded="false"
                data-testid="custom-chooser"
              >
                Choose
              </span>
              <div data-titlebar-no-drag data-testid="custom-handle">
                Handle
              </div>
              <div role="menu">
                <div data-testid="menu-pad" />
              </div>
            </nav>
          </WorkspaceToolbar>
          <main data-testid="page-body">Content</main>
        </>
      );
    }
    render(<Harness />);
    const blank = screen.getByTestId("blank-gap");
    expect(blank.closest("header")).toBe(screen.getByRole("banner"));
    expect(observedTitlebarMarker(blank)).toBe("");
    expect(observedTitlebarMarker(screen.getByTestId("static-label"))).toBe("");
    for (const target of [
      screen.getByTestId("selectable"),
      screen.getByTestId("inner-button"),
      screen.getByRole("textbox", { name: "Search" }),
      screen.getByTestId("custom-chooser"),
      screen.getByTestId("custom-handle"),
      screen.getByTestId("menu-pad"),
    ])
      expect(observedTitlebarMarker(target)).toBe("false");
    expect(observedTitlebarMarker(screen.getByTestId("page-body"))).toBeNull();
    await act(async () => {
      /* restore transient markers */
    });
    expect(blank).not.toHaveAttribute("data-tauri-drag-region");
  },
);

describe("double-click close exact page tab", () => {
  async function openExactTabs() {
    await act(async () => {
      store().addBackgroundWorkDocument(FIRST);
      store().addBackgroundWorkDocument(SECOND);
      await store().activateWorkDocument(documentId(SECOND));
    });
  }
  it.each(["horizontal", "vertical", "compact"] as const)(
    "closes active/inactive MR and repository tabs plus utility pages, but not fixed workspace tabs (%s)",
    async (layout) => {
      const user = userEvent.setup();
      dragMainWindow.mockClear();
      const repo = {
        root: "/demo/double-click-repo",
        name: "Double click repo",
      };
      store().openRepo(repo);
      await openExactTabs();
      render(
        <WorkDocumentBar
          titleBar={layout === "horizontal"}
          vertical={layout !== "horizontal"}
          collapsed={layout === "compact"}
        />,
      );
      await user.dblClick(tab(/First merge request/));
      await waitFor(() =>
        expect(
          screen.queryByRole("tab", { name: /First merge request/ }),
        ).toBeNull(),
      );
      expect(tab(/Second merge request/)).toBeVisible();
      await user.click(tab(/Second merge request/));
      expect(tab(/Second merge request/)).toBeVisible();
      await user.dblClick(tab(/Second merge request/));
      await waitFor(() =>
        expect(
          screen.queryByRole("tab", { name: /Second merge request/ }),
        ).toBeNull(),
      );
      vi.mocked(validateRepo).mockResolvedValue(repo);
      await user.dblClick(tab(/Double click repo/));
      await waitFor(() =>
        expect(
          screen.queryByRole("tab", { name: /Double click repo/ }),
        ).toBeNull(),
      );
      act(() => store().openSettings());
      await user.dblClick(tab("Settings"));
      expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
      act(() => store().openHelp());
      await user.dblClick(tab("Help"));
      expect(screen.queryByRole("tab", { name: "Help" })).toBeNull();
      act(() => store().openAllWorktrees());
      await user.dblClick(tab("Worktrees"));
      expect(screen.queryByRole("tab", { name: "Worktrees" })).toBeNull();
      await user.dblClick(tab("My works"));
      await user.dblClick(tab("Repositories"));
      expect(tab("My works")).toBeVisible();
      expect(tab("Repositories")).toBeVisible();
      expect(dragMainWindow).not.toHaveBeenCalled();
    },
  );

  it("retains unfinished MR drafts on cancel and uses the exact existing close confirmation", async () => {
    await openExactTabs();
    const user = userEvent.setup();
    const key = [
      "repo",
      SECOND.repoPath,
      "pr",
      "origin",
      SECOND.number,
      "review-drafts",
    ];
    queryClient.setQueryData(key, [{ id: "synthetic-draft" }]);
    render(<WorkDocumentBar titleBar />);
    try {
      await user.dblClick(tab(/Second merge request/));
      expect(useConfirm.getState().request?.title).toBe("Close MR tab?");
      act(() => useConfirm.getState().answer(false));
      expect(tab(/Second merge request/)).toBeVisible();
      expect(queryClient.getQueryData(key)).toEqual([
        { id: "synthetic-draft" },
      ]);
      await user.dblClick(tab(/Second merge request/));
      expect(useConfirm.getState().request?.title).toBe("Close MR tab?");
      await act(async () => useConfirm.getState().answer(true));
      expect(
        screen.queryByRole("tab", { name: /Second merge request/ }),
      ).toBeNull();
      expect(tab(/First merge request/)).toBeVisible();
    } finally {
      useConfirm.getState().answer(false);
      queryClient.removeQueries({ queryKey: key, exact: true });
    }
  });

  it("retains the Settings draft until the existing leave guard resumes", async () => {
    store().openSettings();
    let resume: (() => void) | undefined;
    store().setSettingsLeaveGuard((next) => {
      resume = next;
    });
    render(<WorkDocumentBar vertical />);
    await userEvent.dblClick(tab("Settings"));
    expect(resume).toBeTypeOf("function");
    expect(tab("Settings")).toBeVisible();
    act(() => {
      store().setSettingsLeaveGuard(null);
      resume?.();
    });
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
  });

  it("does not close a different tab after a nested close click or when a modal blocks navigation", async () => {
    await openExactTabs();
    const view = render(<WorkDocumentBar titleBar navigationBlocked />);
    fireEvent.click(tab(/First merge request/), { detail: 1 });
    fireEvent.click(tab(/First merge request/), { detail: 2 });
    expect(tab(/First merge request/)).toBeVisible();
    view.rerender(<WorkDocumentBar titleBar />);
    fireEvent.click(tab(/First merge request/), { detail: 1 });
    fireEvent.click(
      screen.getByRole("button", { name: "Close team/repo !8" }),
      { detail: 1 },
    );
    fireEvent.click(tab(/First merge request/), { detail: 2 });
    expect(tab(/First merge request/)).toBeVisible();
  });
});

describe("GitHub local review document activation", () => {
  const doc = {
    ...FIRST,
    provider: "github" as const,
    host: "github.com",
    repoFullName: "Octo/Project",
    url: "https://github.com/Octo/Project/pull/7",
  };
  const origin = {
    host: "github.com",
    authority: "github.com",
    path: "octo/project",
    provider: "github",
  };
  it.each([true, false])(
    "reopens a GitHub work tab with a valid checkout (legacy=%s)",
    async (legacy) => {
      vi.mocked(repoOriginPath).mockResolvedValue(origin);
      const document = legacy ? { ...doc, provider: undefined } : doc;
      store().addBackgroundWorkDocument(document);
      render(<WorkDocumentBar vertical />);
      fireEvent.click(tab(/First merge request/));
      await waitFor(() =>
        expect(store().selectedPr?.id).toBe(String(doc.number)),
      );
      expect(store().workDocumentConnection).toBeNull();
      expect(store().repoPath).toBe(doc.repoPath);
      expect(store().workDocuments.documents[0].provider).toBe("github");
    },
  );
  it.each([
    { host: "github.enterprise.test", authority: "github.enterprise.test" },
    { authority: "github.com:8443" },
    { path: "fork/project" },
    { provider: "gitlab" },
    { authority: "" },
  ])("does not accept an unrelated checkout %j", async (mismatch) => {
    vi.mocked(repoOriginPath).mockResolvedValue({ ...origin, ...mismatch });
    store().addBackgroundWorkDocument(doc);
    await act(async () => store().activateWorkDocument(documentId(doc)));
    expect(store().workDocumentConnection?.document).toMatchObject(doc);
    expect(store().selectedPr).toBeNull();
  });
  it("derives a strict canonical legacy URL and retains GitLab no-URL compatibility", () => {
    expect(
      workItemFromDocument({ ...doc, provider: undefined })?.provider,
    ).toBe("github");
    expect(workItemFromDocument(FIRST)?.provider).toBe("gitlab");
    for (const invalid of [
      { ...doc, url: "https://github.com/fork/project/pull/7" },
      { ...doc, url: "https://other.test/Octo/Project/pull/7" },
      { ...doc, url: "https://github.com/Octo/Project/pull/8" },
      { ...doc, url: "https://github.com/Octo/Project/-/merge_requests/7" },
      { ...doc, url: "https://github.com/Octo/Project/issues/7" },
      { ...doc, url: "https://user:password@github.com/Octo/Project/pull/7" },
    ])
      expect(workItemFromDocument(invalid)).toBeNull();
  });
});
