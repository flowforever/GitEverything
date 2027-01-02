import "@xterm/xterm/css/xterm.css";
import { Channel } from "@tauri-apps/api/core";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { PtyEvent } from "@/lib/pty";
import { useUiStore } from "@/lib/stores/ui";
import { errorMessage, invoke } from "@/lib/tauri/invoke";
import {
  activeShell,
  addShell,
  beginShellClose,
  closeFailed,
  EMPTY_TERMINAL_WORKSPACE,
  finishShellClose,
  renameShell,
  reorderShell,
  selectShell,
  shellExited,
  shellFailed,
  shellOpened,
  splitShell,
  type TerminalProfile,
  type TerminalWorkspace,
} from "./session-model";
import {
  registerTerminalDocumentClose,
  registerWorkspaceTerminalRetirement,
} from "./terminal-lifecycle";

type TerminalScope = {
  profile: TerminalProfile;
  term: Terminal;
  fit: FitAddon;
  nativeId?: string;
  attachment?: HTMLElement;
  resize?: ResizeObserver;
  inputEnabled: boolean;
  closed: boolean;
  inputChain: Promise<unknown>;
  lastSize?: string;
};
const workspaceId =
  /^ge-workspace-terminal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const decode = (data: string) =>
  Uint8Array.from(atob(data), (x) => x.charCodeAt(0));
const light = {
  background: "#f8f9fa",
  foreground: "#20242a",
  cursor: "#3c4654",
  selectionBackground: "#d6e5fa",
  black: "#191d22",
  brightBlack: "#56606b",
  red: "#b22b35",
  green: "#166d44",
  yellow: "#805b0c",
  blue: "#2257a5",
  magenta: "#854496",
  cyan: "#116e7d",
  white: "#e3e6e9",
};
const dark = {
  background: "#16181c",
  foreground: "#e5e7eb",
  cursor: "#d9dce1",
  selectionBackground: "#3b4658",
  black: "#20242a",
  brightBlack: "#a0a7b0",
  red: "#ff8791",
  green: "#85d7a4",
  yellow: "#f6cc7c",
  blue: "#8fb9ff",
  magenta: "#db9fed",
  cyan: "#7dd4e3",
  white: "#f3f5f7",
};
/** Retained document controller. React Activity detaches and reconnects effects
 * when a tab is hidden. Detaching the xterm DOM is NOT closing its process. */
export class TerminalWorkspaceController {
  private state: TerminalWorkspace = EMPTY_TERMINAL_WORKSPACE;
  private scopes = new Map<string, TerminalScope>();
  private listeners = new Set<() => void>();
  private retired = false;
  private closingDocument = false;
  readonly checkout: string;
  constructor(checkout: string) {
    this.checkout = checkout;
  }
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private publish(state: TerminalWorkspace) {
    if (this.state === state) return;
    this.state = state;
    for (const listener of this.listeners) listener();
  }
  select(key: string) {
    this.publish(selectShell(this.state, key));
  }
  split(key: string | null) {
    this.publish(splitShell(this.state, key));
  }
  rename(key: string, title: string) {
    this.publish(renameShell(this.state, key, title));
  }
  reorder(key: string, to: number) {
    this.publish(reorderShell(this.state, key, to));
  }

  /** The only process-start entry point; called from explicit UI click. */
  async start(profile: TerminalProfile, isDark: boolean) {
    if (this.retired || this.closingDocument) return;
    const key = crypto.randomUUID();
    const next = addShell(this.state, key, profile);
    if (next === this.state) return;
    const term = new Terminal({
      fontFamily: "ui-monospace, Menlo, Consolas, monospace",
      fontSize: 12,
      scrollback: 10000,
      cursorBlink: true,
      theme: isDark ? dark : light,
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const scope: TerminalScope = {
      profile,
      term,
      fit,
      inputEnabled: false,
      closed: false,
      inputChain: Promise.resolve(),
    };
    this.scopes.set(key, scope);
    this.publish(next);
    term.onData((data) => {
      const id = scope.nativeId;
      if (
        !scope.closed &&
        scope.inputEnabled &&
        scope.attachment?.isConnected &&
        id
      ) {
        // Preserve actual keystroke / paste order across asynchronous IPC.
        scope.inputChain = scope.inputChain
          .then(async () => {
            if (scope.closed || scope.nativeId !== id || !scope.inputEnabled)
              return;
            await invoke<void>("workspace_terminal_write", { id, data });
          })
          .catch((err) => {
            if (!scope.closed)
              term.write(
                "\r\n[terminal input unavailable: " +
                  errorMessage(err) +
                  "]\r\n",
              );
          });
      }
    });
    const channel = new Channel<PtyEvent>();
    channel.onmessage = (e) => {
      if (scope.closed) return;
      if (e.type === "output") {
        try {
          term.write(decode(e.data));
        } catch {
          /* invalid stream does not execute commands */
        }
      } else {
        scope.inputEnabled = false;
        this.publish(shellExited(this.state, key, e.code));
        term.write(
          "\r\n[process exited" +
            (e.code == null ? "" : " (" + e.code + ")") +
            "]\r\n",
        );
      }
    };
    try {
      const id = await invoke<string>("workspace_terminal_open", {
        requestId: key,
        expectedRepoPath: this.checkout,
        profile,
        cols: term.cols,
        rows: term.rows,
        onEvent: channel,
      });
      if (!workspaceId.test(id))
        throw Error("Invalid native terminal identity");
      if (scope.closed || this.retired) {
        await invoke<void>("workspace_terminal_close", { id });
        return;
      }
      scope.nativeId = id;
      this.publish(shellOpened(this.state, key, id));
      scope.inputEnabled =
        this.state.sessions.find((s) => s.key === key)?.phase === "running";
      this.refit(scope);
    } catch (err) {
      if (!scope.closed) {
        scope.inputEnabled = false;
        this.publish(shellFailed(this.state, key, errorMessage(err)));
        term.write("\r\n" + errorMessage(err) + "\r\n");
      }
    }
  }
  private refit(scope: TerminalScope) {
    if (
      scope.closed ||
      !scope.attachment?.isConnected ||
      !scope.attachment.clientWidth ||
      !scope.attachment.clientHeight
    )
      return;
    scope.fit.fit();
    const id = scope.nativeId,
      size = scope.term.cols + ":" + scope.term.rows;
    if (id && scope.inputEnabled && scope.lastSize !== size) {
      scope.lastSize = size;
      void invoke<void>("workspace_terminal_resize", {
        id,
        cols: scope.term.cols,
        rows: scope.term.rows,
      }).catch(() => {
        scope.lastSize = undefined;
      });
    }
  }
  attach(
    key: string,
    host: HTMLElement,
    isDark: boolean,
    focus: boolean,
  ): () => void {
    const scope = this.scopes.get(key);
    if (!scope || scope.closed) return () => {};
    scope.resize?.disconnect();
    scope.attachment = host;
    scope.term.options.theme = isDark ? dark : light;
    if (scope.term.element) host.appendChild(scope.term.element);
    else scope.term.open(host);
    const resize = new ResizeObserver(() => this.refit(scope));
    scope.resize = resize;
    resize.observe(host);
    this.refit(scope);
    if (focus) scope.term.focus();
    return () => {
      resize.disconnect();
      if (scope.attachment === host) {
        scope.attachment = undefined;
        scope.resize = undefined;
        if (scope.term.element?.parentElement === host)
          scope.term.element.remove();
      }
    };
  }
  selection(key: string) {
    return this.scopes.get(key)?.term.getSelection() ?? "";
  }
  paste(key: string, text: string) {
    const scope = this.scopes.get(key);
    if (scope?.inputEnabled && scope.attachment?.isConnected)
      scope.term.paste(text);
  }
  /** Search literal terminal scrollback by cell coordinates, including wide
   * and combining glyphs. Search never writes to PTY or invokes a shell. */
  find(key: string, query: string, backward = false) {
    const term = this.scopes.get(key)?.term;
    if (!term || !query || query.length > 256) return false;
    const b = term.buffer.active;
    const start = backward ? b.length - 1 : 0,
      step = backward ? -1 : 1;
    for (let row = start; row >= 0 && row < b.length; row += step) {
      const line = b.getLine(row);
      if (!line) continue;
      let text = "";
      const columns: number[] = [];
      for (let col = 0; col < line.length; col++) {
        const cell = line.getCell(col);
        if (!cell || cell.getWidth() === 0) continue;
        const value = cell.getChars() || " ";
        text += value;
        for (let i = 0; i < value.length; i++) columns.push(col);
      }
      const at = backward ? text.lastIndexOf(query) : text.indexOf(query);
      if (at >= 0) {
        const from = columns[at],
          last = columns[at + query.length - 1];
        if (from === undefined || last === undefined) continue;
        term.select(
          from,
          row,
          last - from + (line.getCell(last)?.getWidth() ?? 1),
        );
        term.scrollToLine(row);
        return true;
      }
    }
    return false;
  }
  async close(key: string, confirmed: boolean) {
    const before = this.state.sessions.find((s) => s.key === key);
    if (!before) return;
    const next = beginShellClose(this.state, key, confirmed);
    const session = next.sessions.find((s) => s.key === key);
    if (session?.phase !== "closing") return;
    this.publish(next);
    const scope = this.scopes.get(key);
    if (!scope) return;
    // Opening session may still await a native user dialog; the resolution
    // path closes any eventual process, rather than leaving an orphan.
    const id = scope.nativeId;
    scope.inputEnabled = false;
    try {
      if (id) await invoke<void>("workspace_terminal_close", { id });
      else await invoke<void>("workspace_terminal_cancel", { requestId: key });
      this.dispose(key, scope);
      this.publish(finishShellClose(this.state, key));
    } catch (err) {
      scope.inputEnabled = before.phase === "running";
      this.publish(
        closeFailed(this.state, key, errorMessage(err), before.phase),
      );
    }
  }
  private dispose(key: string, scope: TerminalScope) {
    scope.closed = true;
    scope.resize?.disconnect();
    scope.term.dispose();
    this.scopes.delete(key);
  }
  interceptDocumentClose(proceed: () => void): boolean {
    if (this.closingDocument) return true;
    if (!this.state.sessions.some((s) => activeShell(s.phase))) return false;
    this.closingDocument = true;
    void invoke<boolean>("workspace_terminal_confirm_checkout_close", {
      expectedRepoPath: this.checkout,
    })
      .then((approved) => {
        if (!approved) return;
        this.retire();
        proceed();
      })
      .catch(() => undefined)
      .finally(() => {
        this.closingDocument = false;
      });
    return true;
  }
  /** Native plugin disable/window teardown is a second independent fence.
   * No shell is restored after restarting the application. */
  retire() {
    if (this.retired) return;
    this.retired = true;
    void invoke<void>("workspace_terminal_retire_checkout", {
      expectedRepoPath: this.checkout,
    }).catch(() => undefined);
    for (const [key, scope] of this.scopes) {
      if (scope.nativeId)
        void invoke<void>("workspace_terminal_close", {
          id: scope.nativeId,
        }).catch(() => undefined);
      else
        void invoke<void>("workspace_terminal_cancel", {
          requestId: key,
        }).catch(() => undefined);
      this.dispose(key, scope);
    }
    this.publish(EMPTY_TERMINAL_WORKSPACE);
  }
}
const controllers = new Map<string, TerminalWorkspaceController>();
export function terminalController(checkout: string) {
  let controller = controllers.get(checkout);
  if (!controller) {
    controller = new TerminalWorkspaceController(checkout);
    controllers.set(checkout, controller);
  }
  return controller;
}
export function retireTerminalControllers(
  keep: (path: string) => boolean = () => false,
) {
  for (const [path, controller] of controllers)
    if (!keep(path)) {
      controller.retire();
      controllers.delete(path);
    }
}

registerWorkspaceTerminalRetirement(() => retireTerminalControllers());
registerTerminalDocumentClose(
  (path, proceed) =>
    controllers.get(path)?.interceptDocumentClose(proceed) ?? false,
);
// Store subscription outlives React Activity. Closing a whole Repo/Worktree
// document terminates its shell sessions; ordinary page/tab switches do not.
useUiStore.subscribe((next) => {
  const open = new Set(
    (next.workDocuments.repositories ?? []).map((d) => d.repoPath),
  );
  if (next.view === "repo" && next.workDocuments.activeId && next.repoPath)
    open.add(next.repoPath);
  retireTerminalControllers((path) => open.has(path));
});
