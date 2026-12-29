import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { getZoomState, setZoomLevel, resetZoom } from "@/lib/zoom/zoom";

// Only the native zoom command is substituted: use a real CSS layout scale in
// Chromium as a deterministic renderer seam, not a native WebView or OS claim.
const zoomCalls: number[] = [];
let stored: unknown = null;
const commands:string[]=[];
mockWindows("main");
mockIPC((cmd, args) => {
  commands.push(cmd);document.documentElement.dataset.commands=JSON.stringify(commands);
  if (cmd === "plugin:webview|set_webview_zoom") {
    const {label,value} = args as {label:string;value:number};
    if (label !== "main" || typeof value !== "number") throw Error("unexpected zoom target");
    zoomCalls.push(value);
    document.documentElement.style.zoom = String(value);
    document.documentElement.dataset.zoomCalls = JSON.stringify(zoomCalls);
    return null;
  }
  if (cmd === "plugin:store|load") return 1;
  if (cmd === "plugin:store|entries") return stored===null?[]:[["settings",stored]];
  if (cmd === "plugin:store|get") return [stored,stored!==null];
  if (cmd === "plugin:store|reload") return null;
  if (cmd === "app_store_lock_acquire") return "fixture-lock";
  if (cmd === "app_store_lock_release") return null;
  if (cmd === "plugin:store|set") { stored=(args as {value:unknown}).value;return null; }
  if (cmd === "plugin:store|save") return null;
  throw Error("unexpected IPC " + cmd);
});
function App() {
  const [open,setOpen] = useState(false);
  return <main aria-label="Repository settings fixture">
    <div data-testid="chrome" style={{zoom:"var(--gd-chrome-zoom,1)",width:100,height:25}}>
      <Button onClick={()=>setOpen(true)}>Open confirmation</Button>
    </div>
    <div data-testid="body" style={{width:100,height:25}}>Body content</div>
    <Button onClick={()=>setZoomLevel(1.5,"settings")}>Zoom 150 percent</Button>
    <Button onClick={()=>resetZoom("settings")}>Reset zoom</Button>
    <output data-testid="zoom-state">{getZoomState().level}</output>
    <ConfirmDialog open={open} onCancel={()=>{document.documentElement.dataset.decision="cancel";setOpen(false);}} onConfirm={()=>{document.documentElement.dataset.decision="confirm";setOpen(false);}} title="Remove repository?" body="This only removes the registration." confirmLabel="Remove" />
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
