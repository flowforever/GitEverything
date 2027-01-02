import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ClipboardTextIcon,
  CopyIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SplitHorizontalIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { writeClipboard } from "@/lib/clipboard";
import { useT } from "@/lib/i18n/runtime";
import { useIsDark } from "@/lib/use-is-dark";
import {
  activeShell,
  MAX_TERMINALS,
  type TerminalProfile,
} from "./session-model";
import {
  type TerminalWorkspaceController,
  terminalController,
} from "./workspace-controller";

function Screen({
  controller,
  sessionKey,
  focused,
}: {
  controller: TerminalWorkspaceController;
  sessionKey: string;
  focused: boolean;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const dark = useIsDark();
  useEffect(() => {
    if (mount.current)
      return controller.attach(sessionKey, mount.current, dark, focused);
  }, [controller, sessionKey, dark, focused]);
  return (
    <div
      ref={mount}
      className="min-h-0 min-w-0 flex-1 overflow-hidden p-2 bg-[#f8f9fa] dark:bg-[#16181c]"
      aria-label="Interactive terminal"
    />
  );
}
const PROFILES: readonly TerminalProfile[] = navigator.userAgent.includes(
  "Windows",
)
  ? ["default", "powershell", "cmd"]
  : ["default", "bash", "zsh", "fish"];
export function WorkspaceTerminalPanel({
  checkout,
  onOpenTasks,
  taskOutput,
}: {
  checkout: string;
  onOpenTasks?: () => void;
  taskOutput?: ReactNode;
}) {
  const t = useT(),
    dark = useIsDark(),
    controller = terminalController(checkout);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const [profile, setProfile] = useState<TerminalProfile>("default");
  const [closeKey, setCloseKey] = useState<string | null>(null);
  const [renameKey, setRenameKey] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [showTaskOutput, setShowTaskOutput] = useState(false);
  const dragKey = useRef<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const selected = state.sessions.find((s) => s.key === state.selected);
  const selectedIndex = state.sessions.findIndex(
    (s) => s.key === state.selected,
  );
  const close = (key: string) => {
    const shell = state.sessions.find((s) => s.key === key);
    if (shell && activeShell(shell.phase)) setCloseKey(key);
    else void controller.close(key, false);
  };
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 min-w-0 items-center gap-1 px-2 py-1">
        <div
          role="tablist"
          aria-label={t("Terminal sessions")}
          className="flex min-w-0 items-center gap-1 overflow-x-auto"
        >
          {state.sessions.map((s, index) => (
            <ContextMenu key={s.key}>
              <ContextMenuTrigger
                render={
                  <div
                    draggable
                    data-terminal-session={s.key}
                    data-phase={s.phase}
                    className={`flex shrink-0 items-center gap-0.5 rounded-md ${dropKey === s.key ? "bg-muted/50" : ""}`}
                    onDragStart={(event) => {
                      dragKey.current = s.key;
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(
                        "application/x-ge-terminal-session",
                        s.key,
                      );
                    }}
                    onDragEnd={() => {
                      dragKey.current = null;
                      setDropKey(null);
                    }}
                    onDragOver={(event) => {
                      if (dragKey.current && dragKey.current !== s.key) {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                        setDropKey(s.key);
                      }
                    }}
                    onDragLeave={() =>
                      setDropKey((current) =>
                        current === s.key ? null : current,
                      )
                    }
                    onDrop={(event) => {
                      const key = dragKey.current;
                      if (
                        !key ||
                        event.dataTransfer.getData(
                          "application/x-ge-terminal-session",
                        ) !== key
                      )
                        return;
                      event.preventDefault();
                      controller.reorder(key, index);
                      dragKey.current = null;
                      setDropKey(null);
                    }}
                  />
                }
              >
                <Button
                  type="button"
                  role="tab"
                  aria-selected={!showTaskOutput && s.key === state.selected}
                  aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                  variant="ghost"
                  size="sm"
                  className="ge-repo-segment h-7 gap-1 rounded-md aria-selected:bg-muted/60 aria-selected:text-foreground"
                  onClick={() => {
                    setShowTaskOutput(false);
                    controller.select(s.key);
                  }}
                  onDoubleClick={() => {
                    setRenameKey(s.key);
                    setTitle(s.title);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.altKey &&
                      (event.key === "ArrowLeft" || event.key === "ArrowRight")
                    ) {
                      event.preventDefault();
                      controller.reorder(
                        s.key,
                        index + (event.key === "ArrowLeft" ? -1 : 1),
                      );
                    }
                  }}
                  title={s.title + " · " + s.phase}
                >
                  <span
                    aria-hidden
                    className={
                      s.phase === "running"
                        ? "size-1.5 rounded-full bg-green-600"
                        : "size-1.5 rounded-full bg-muted-foreground"
                    }
                  />
                  {s.title}
                  {s.phase === "opening" && (
                    <span className="text-xs">{t("Starting…")}</span>
                  )}
                  {s.phase === "exited" && (
                    <span className="text-xs">{s.exitCode ?? "—"}</span>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-6"
                  aria-label={t("Close terminal") + " " + s.title}
                  onClick={() => close(s.key)}
                >
                  <XIcon />
                </Button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem
                  onClick={() => {
                    setRenameKey(s.key);
                    setTitle(s.title);
                  }}
                >
                  {t("Rename")}
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={state.sessions.length < 2}
                  onClick={() => {
                    setShowTaskOutput(false);
                    if (s.key !== state.selected) controller.split(s.key);
                    else
                      controller.split(
                        state.sessions.find((other) => other.key !== s.key)
                          ?.key ?? null,
                      );
                  }}
                >
                  {t("Split terminal")}
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index === 0}
                  onClick={() => controller.reorder(s.key, index - 1)}
                >
                  {t("Move terminal left")}
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index === state.sessions.length - 1}
                  onClick={() => controller.reorder(s.key, index + 1)}
                >
                  {t("Move terminal right")}
                </ContextMenuItem>
                <ContextMenuItem
                  variant="destructive"
                  onClick={() => close(s.key)}
                >
                  {t("Close terminal")}
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
          {taskOutput && (
            <Button
              type="button"
              role="tab"
              aria-selected={showTaskOutput}
              size="sm"
              variant="ghost"
              className="ge-repo-segment h-7 rounded-md aria-selected:bg-muted/60"
              onClick={() => setShowTaskOutput(true)}
            >
              {t("Task output")}
            </Button>
          )}
        </div>
        <select
          aria-label={t("Shell profile")}
          value={profile}
          onChange={(e) => setProfile(e.currentTarget.value as TerminalProfile)}
          className="h-8 shrink-0 rounded-md bg-background px-2 text-xs"
        >
          {PROFILES.map((p) => (
            <option key={p} value={p}>
              {p === "default" ? t("Default shell") : p}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t("New terminal")}
          disabled={state.sessions.length >= MAX_TERMINALS}
          onClick={() => {
            setShowTaskOutput(false);
            void controller.start(profile, dark);
          }}
        >
          <PlusIcon />
        </Button>
        {onOpenTasks && (
          <Button size="sm" variant="ghost" onClick={onOpenTasks}>
            {t("Project tasks")}
          </Button>
        )}
        {selected && !showTaskOutput && (
          <>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("Move terminal left")}
              disabled={selectedIndex === 0}
              onClick={() =>
                controller.reorder(selected.key, selectedIndex - 1)
              }
            >
              <ArrowLeftIcon />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("Move terminal right")}
              disabled={selectedIndex === state.sessions.length - 1}
              onClick={() =>
                controller.reorder(selected.key, selectedIndex + 1)
              }
            >
              <ArrowRightIcon />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setRenameKey(selected.key);
                setTitle(selected.title);
              }}
            >
              {t("Rename")}
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("Split terminal")}
              aria-pressed={!!state.split}
              disabled={state.sessions.length < 2}
              onClick={() =>
                controller.split(
                  state.split
                    ? null
                    : (state.sessions.find((s) => s.key !== selected.key)
                        ?.key ?? null),
                )
              }
            >
              <SplitHorizontalIcon />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("Copy terminal selection")}
              onClick={() => {
                const value = controller.selection(selected.key);
                if (value)
                  void writeClipboard(value).catch(() =>
                    setMessage(t("Copy unavailable")),
                  );
              }}
            >
              <CopyIcon />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("Paste into terminal")}
              disabled={selected.phase !== "running"}
              onClick={() =>
                void navigator.clipboard
                  .readText()
                  .then((text) => controller.paste(selected.key, text))
                  .catch(() => setMessage(t("Use the system Paste shortcut")))
              }
            >
              <ClipboardTextIcon />
            </Button>
            <Input
              aria-label={t("Search terminal history")}
              placeholder={t("Find")}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setMessage(
                    controller.find(selected.key, query, e.shiftKey)
                      ? ""
                      : t("No match"),
                  );
                }
              }}
              className="h-8 w-28"
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("Find terminal text")}
              onClick={() =>
                setMessage(
                  controller.find(selected.key, query) ? "" : t("No match"),
                )
              }
            >
              <MagnifyingGlassIcon />
            </Button>
          </>
        )}
      </div>
      <div
        className="shrink-0 truncate px-3 py-1 text-xs text-muted-foreground"
        title={checkout}
      >
        {checkout} {selected && " · " + selected.phase}{" "}
        {message && " · " + message}
      </div>
      {showTaskOutput && taskOutput ? (
        <div className="min-h-0 flex-1 overflow-auto">{taskOutput}</div>
      ) : selected ? (
        <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden gap-1">
          <Screen
            key={selected.key}
            controller={controller}
            sessionKey={selected.key}
            focused
          />
          {state.split && (
            <Screen
              key={state.split}
              controller={controller}
              sessionKey={state.split}
              focused={false}
            />
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <span>
            {t(
              "Start a shell in this checkout. Terminal sessions are not started automatically.",
            )}
          </span>
          <Button
            onClick={() => {
              setShowTaskOutput(false);
              void controller.start(profile, dark);
            }}
          >
            {t("New terminal")}
          </Button>
        </div>
      )}
      <Dialog
        open={closeKey !== null}
        onOpenChange={(open) => {
          if (!open) setCloseKey(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Close running terminal?")}</DialogTitle>
            <DialogDescription>
              {t(
                "Closing the terminal stops its shell and discards this session’s scrollback.",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseKey(null)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (closeKey) void controller.close(closeKey, true);
                setCloseKey(null);
              }}
            >
              {t("Close terminal")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={renameKey !== null}
        onOpenChange={(open) => {
          if (!open) setRenameKey(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Rename terminal")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (renameKey) controller.rename(renameKey, title);
              setRenameKey(null);
            }}
          >
            <Input
              aria-label={t("Terminal name")}
              value={title}
              onChange={(e) => setTitle(e.currentTarget.value)}
              maxLength={64}
            />
            <DialogFooter className="mt-3">
              <Button type="submit" disabled={!title.trim()}>
                {t("Rename")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
