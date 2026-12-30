import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import {
  TrayPopoverWindow,
  type TraySnapshot,
} from "@/features/agent-progress/TrayPopover";

let phase = 0;
const calls: unknown[] = [];
const now = Date.now();
const snap = (generation: number, editing: boolean): TraySnapshot => ({
  generation,
  days: 3,
  historyHours: 72,
  mine: [],
  team: [],
  worktrees: [
    {
      project: "Same",
      worktree: "older",
      fileCount: 2,
      editing: false,
      timestamp: now - 2 * 3600_000,
    },
    {
      project: "Same",
      worktree: "active",
      fileCount: 1,
      editing,
      timestamp: now - 500,
    },
    {
      project: "Same",
      worktree: "history",
      fileCount: 4,
      editing: false,
      timestamp: now - 48 * 3600_000,
    },
  ],
});
mockWindows("tray");
mockIPC((command, args) => {
  if (command === "tray_popover_snapshot") {
    calls.push({ command, phase });
    if (phase === 1) throw Error("synthetic disconnected");
    return snap(phase + 1, phase === 0);
  }
  if (command === "tray_popover_action") {
    const a = args as { action?: string; generation?: number; index?: number };
    calls.push({ command, args: structuredClone(a) });
    if (a.action === "refresh") {
      phase++;
      return undefined;
    }
    if (a.action === "worktree" && a.generation === 3 && a.index === 2)
      return undefined;
    throw Error("unexpected action");
  }
  throw Error("unexpected command " + command);
});
Object.defineProperty(window, "geTraySemantic", {
  value: () => ({ phase, calls: structuredClone(calls) }),
});
createRoot(document.getElementById("root")!).render(<TrayPopoverWindow />);
