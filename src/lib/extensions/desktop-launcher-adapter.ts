import { invoke } from "@/lib/tauri/invoke";

export interface DetectedEditor {
  name: string;
  path: string;
}

export interface DetectedTerminal {
  /** Known native kind id, e.g. "powershell". */
  id: string;
  name: string;
  path: string;
}

/** These fixed internal providers are reachable only from the existing
 * trusted host application. Core supplies the actual selection and user
 * settings. Native desktop code owns argument parsing, program execution,
 * directory validation and environment scrubbing. No manifest, external
 * plugin, callback, arbitrary command name or new IPC is accepted here. */
const editor = Object.freeze({
  id: "ge.desktop.editor",
  contributes: Object.freeze([
    "settings.detectEditors",
    "desktop.openEditor",
  ] as const),
  detect: () => invoke<DetectedEditor[]>("detect_editors"),
  open: (program: string, path: string) =>
    invoke<void>("open_with_program", { program, path }),
});

const terminal = Object.freeze({
  id: "ge.desktop.terminal",
  contributes: Object.freeze([
    "settings.detectTerminals",
    "desktop.openTerminal",
  ] as const),
  detect: () => invoke<DetectedTerminal[]>("detect_terminals"),
  open: (path: string, terminal?: string, program?: string, command?: string) =>
    invoke<void>("open_in_terminal", {
      path,
      terminal: terminal || null,
      program: program || null,
      command: command || null,
    }),
});

export const hostDesktopLaunchers = Object.freeze({
  authority: "host-explicit-user-action-and-personal-settings" as const,
  editor,
  terminal,
});
