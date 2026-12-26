import { createRoot } from "react-dom/client";
import {
  TrayPopover,
  type TraySnapshot,
} from "../../src/features/agent-progress/TrayPopover";
import "../../src/App.css";
import { commitTheme } from "../../src/lib/theme";

const now = Date.now();
const dark = new URLSearchParams(location.search).get("theme") === "dark";
commitTheme({
  theme: dark ? "dark" : "light",
  lightTheme: "light",
  darkTheme: "dark",
});
document.documentElement.dataset.appBrand = "giteverything";
localStorage.setItem("giteverything.tray-worktree-range", "4h");
const snapshot: TraySnapshot = {
  generation: 1,
  days: 3,
  historyHours: 72,
  worktrees: [
    {
      project: "workspace-tools",
      worktree: "codex/feat-source-mapping",
      fileCount: 4,
      editing: true,
      timestamp: now,
    },
    {
      project: "api-gateway",
      worktree: "codex/fix-cache",
      fileCount: 2,
      editing: false,
      timestamp: now - 42 * 60_000,
    },
  ],
  mine: [
    {
      number: 142,
      title: "Improve workspace navigation",
      project: "demo/orbit-ui",
      author: "alex.lee",
      createdAt: now - 28 * 60_000,
      isDraft: true,
    },
    {
      number: 138,
      title: "Fix package entry resolution",
      project: "demo/api-gateway",
      author: "alex.lee",
      createdAt: now - 2 * 3_600_000,
      isDraft: false,
    },
  ],
  team: [
    {
      number: 96,
      title: "Improve request tracing",
      project: "demo/api-gateway",
      author: "maya.chen",
      createdAt: now - 3 * 3_600_000,
      isDraft: false,
    },
    {
      number: 31,
      title: "Refine focus states",
      project: "demo/design-system",
      author: "sam.miller",
      createdAt: now - 25 * 3_600_000,
      isDraft: false,
    },
  ],
};
createRoot(document.querySelector("#root")!).render(
  <TrayPopover
    snapshot={snapshot}
    onAction={() => {
      /* fixture only */
    }}
  />,
);
