import { createRoot } from "react-dom/client";
import { TrayPopoverWindow } from "@/features/agent-progress/TrayPopover";
import { initTheme } from "@/lib/theme";
import "./App.css";

// This lightweight window does not mount the workspace, telemetry, repository
// queries or settings store. The main renderer's theme mirror applies directly.
initTheme();
window.addEventListener("focus", initTheme);
window.addEventListener("storage", (event) => {
  if (event.key === "gd-theme") initTheme();
});
createRoot(document.getElementById("root")!).render(<TrayPopoverWindow />);
