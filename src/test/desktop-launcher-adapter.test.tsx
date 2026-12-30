import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { RepoWorkbenchTabs } from "@/features/repository/RepoWorkbenchTabs";
import { SessionOpenMenu } from "@/features/sessions/SessionOpenMenu";
import { hostDesktopLaunchers } from "@/lib/extensions/desktop-launcher-adapter";
import {
  detectEditors,
  detectTerminals,
  openInTerminal,
  openWithProgram,
} from "@/lib/git/api";
import { installTransport } from "@/lib/transport";

const prefs = vi.hoisted(() => ({
  externalEditor: "/fixture/tools/Configured Editor",
  externalEditorName: "Fixture Editor",
  terminal: "custom-command",
  terminalPath: "",
  terminalCommand: 'fixture-terminal --working-directory "{path}"',
}));

vi.mock("@/features/actions/BranchCiBadge", () => ({
  BranchCiBadge: () => null,
}));
vi.mock("@/lib/settings/queries", async (original) => ({
  ...(await original<typeof import("@/lib/settings/queries")>()),
  useSettings: () => ({ data: prefs }),
}));
const notifications = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@/lib/toast", async (original) => ({
  ...(await original<typeof import("@/lib/toast")>()),
  toastError: notifications.error,
}));
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let failure: unknown;
beforeEach(() => {
  calls.length = 0;
  notifications.error.mockClear();
  failure = undefined;
  prefs.externalEditor = "/fixture/tools/Configured Editor";
  prefs.externalEditorName = "Fixture Editor";
  prefs.terminal = "custom-command";
  prefs.terminalPath = "";
  prefs.terminalCommand = 'fixture-terminal --working-directory "{path}"';
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      if (failure) throw failure;
      switch (command) {
        case "detect_editors":
          return [{ name: "Fixture Editor", path: prefs.externalEditor }] as T;
        case "detect_terminals":
          return [
            {
              id: "fixture-terminal",
              name: "Fixture Terminal",
              path: "/fixture/terminal",
            },
          ] as T;
        case "open_with_program":
        case "open_in_terminal":
        case "open_with_default":
        case "reveal_in_explorer":
          return undefined as T;
        default:
          throw new Error(`Unexpected IPC: ${command}`);
      }
    },
  });
});

const checkout = "/fixture/worktrees/review a&b";
const other = "/fixture/worktrees/next";
function tabs(repoPath: string) {
  return (
    <RepoWorkbenchTabs
      repoPath={repoPath}
      tab="changes"
      tools={[]}
      onSelect={vi.fn()}
      showAutomation={false}
      taskRunning={false}
      repositoryActions={{
        groups: [],
        onToolsOpenChange: vi.fn(),
        openAutomations: vi.fn(),
        openAutomationHistory: vi.fn(),
      }}
    />
  );
}

it("launches the actual repository Tools actions only on click with exact selected checkout and literal host settings", async () => {
  const user = userEvent.setup();
  const view = render(tabs(checkout));
  expect(calls).toEqual([]);
  const click = async (name: string) => {
    await user.click(screen.getByRole("button", { name: "Repository tools" }));
    await user.click(await screen.findByRole("menuitem", { name }));
  };
  await user.click(screen.getByRole("button", { name: "Repository tools" }));
  expect(calls).toEqual([]);
  await user.click(
    await screen.findByRole("menuitem", { name: "Open in Fixture Editor" }),
  );
  expect(calls).toEqual([
    ["open_with_program", { program: prefs.externalEditor, path: checkout }],
  ]);
  view.rerender(tabs(other));
  await click("Open in terminal");
  expect(calls.at(-1)).toEqual([
    "open_in_terminal",
    {
      path: other,
      terminal: "custom-command",
      program: null,
      command: prefs.terminalCommand,
    },
  ]);
  prefs.externalEditor = "";
  view.rerender(tabs(other));
  await click("Show in Explorer");
  expect(calls.at(-1)).toEqual(["open_with_default", { path: other }]);
  expect(calls).toHaveLength(3);
});

it("preserves actual session worktree selection, container restrictions and explicit reveal", async () => {
  const user = userEvent.setup();
  const view = render(
    <SessionOpenMenu worktreePath={checkout} isolation="worktree" />,
  );
  const clickOpen = async () =>
    user.click(screen.getByRole("button", { name: "Open" }));
  await clickOpen();
  expect(calls).toEqual([]);
  await user.click(
    await screen.findByRole("menuitem", { name: "Open in terminal" }),
  );
  expect(calls).toEqual([
    [
      "open_in_terminal",
      {
        path: checkout,
        terminal: "custom-command",
        program: null,
        command: prefs.terminalCommand,
      },
    ],
  ]);
  view.rerender(<SessionOpenMenu worktreePath={other} isolation="container" />);
  await clickOpen();
  expect(
    screen.queryByRole("menuitem", { name: "Open in terminal" }),
  ).toBeNull();
  expect(
    screen.queryByRole("menuitem", { name: "Open with default program" }),
  ).toBeNull();
  await user.click(
    await screen.findByRole("menuitem", { name: "Open in Fixture Editor" }),
  );
  expect(calls.at(-1)).toEqual([
    "open_with_program",
    { program: prefs.externalEditor, path: other },
  ]);
  await clickOpen();
  await user.click(
    await screen.findByRole("menuitem", { name: "Reveal in file manager" }),
  );
  expect(calls.at(-1)).toEqual(["reveal_in_explorer", { path: other }]);
  expect(calls).toHaveLength(3);
});

it("uses the existing Settings discovery façade and exact default/configured command wire without executing subprocesses", async () => {
  expect(detectEditors).toBe(hostDesktopLaunchers.editor.detect);
  expect(detectTerminals).toBe(hostDesktopLaunchers.terminal.detect);
  expect(openWithProgram).toBe(hostDesktopLaunchers.editor.open);
  expect(openInTerminal).toBe(hostDesktopLaunchers.terminal.open);
  expect(Object.isFrozen(hostDesktopLaunchers.editor)).toBe(true);
  expect(Object.isFrozen(hostDesktopLaunchers.terminal)).toBe(true);
  expect(await detectEditors()).toEqual([
    { name: "Fixture Editor", path: prefs.externalEditor },
  ]);
  expect(await detectTerminals()).toEqual([
    {
      id: "fixture-terminal",
      name: "Fixture Terminal",
      path: "/fixture/terminal",
    },
  ]);
  await openInTerminal(checkout);
  await openInTerminal(checkout, "custom", "/fixture/Terminal App", "");
  expect(calls).toEqual([
    ["detect_editors", undefined],
    ["detect_terminals", undefined],
    [
      "open_in_terminal",
      { path: checkout, terminal: null, program: null, command: null },
    ],
    [
      "open_in_terminal",
      {
        path: checkout,
        terminal: "custom",
        program: "/fixture/Terminal App",
        command: null,
      },
    ],
  ]);
});

it("surfaces the exact native refusal in the original repository menu without launching an alternate action", async () => {
  const user = userEvent.setup();
  render(tabs(checkout));
  const refused = {
    kind: "invalidArgument",
    message: "Synthetic invalid command template",
  };
  failure = refused;
  await user.click(screen.getByRole("button", { name: "Repository tools" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Open in terminal" }),
  );
  await waitFor(() =>
    expect(notifications.error).toHaveBeenCalledExactlyOnceWith(refused),
  );
  expect(calls).toEqual([
    [
      "open_in_terminal",
      {
        path: checkout,
        terminal: "custom-command",
        program: null,
        command: prefs.terminalCommand,
      },
    ],
  ]);
});
