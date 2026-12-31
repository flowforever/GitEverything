// Position is load-bearing: this independent renderer must install IPC
// before any imported module can reach the registry or native commands.
import "@/lib/transport/install-desktop";
import { createRoot } from "react-dom/client";
import { TrayPopoverWindow } from "@/features/agent-progress/TrayPopover";
import { initExternalThemeHost } from "@/lib/extensions/external-theme-host";
import { initTheme } from "@/lib/theme";
import "./App.css";

// This lightweight window does not mount the workspace, telemetry, repository
// queries or settings store. The main renderer's theme mirror applies directly.
initTheme();
initExternalThemeHost();
window.addEventListener("focus", initTheme);
window.addEventListener("storage", (event) => {
  if (event.key === "gd-theme") initTheme();
});
createRoot(document.getElementById("root")!).render(<TrayPopoverWindow />);
