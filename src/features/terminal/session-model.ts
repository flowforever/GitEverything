// Built-in terminal workspace state. No process launch is implicit in a state
// transition: users must explicitly request a shell from the trusted native host.
export const MAX_TERMINALS = 12;
export type TerminalProfile =
  | "default"
  | "bash"
  | "zsh"
  | "fish"
  | "powershell"
  | "cmd";
export type ShellPhase =
  | "opening"
  | "running"
  | "exited"
  | "failed"
  | "closing";
export type ShellSession = Readonly<{
  key: string;
  profile: TerminalProfile;
  title: string;
  phase: ShellPhase;
  nativeId?: string;
  exitCode?: number | null;
  error?: string;
}>;
export type TerminalWorkspace = Readonly<{
  sessions: readonly ShellSession[];
  selected: string | null;
  split: string | null;
}>;
export const EMPTY_TERMINAL_WORKSPACE: TerminalWorkspace = Object.freeze({
  sessions: [],
  selected: null,
  split: null,
});
export function activeShell(phase: ShellPhase) {
  return phase === "opening" || phase === "running" || phase === "closing";
}
function update(
  w: TerminalWorkspace,
  key: string,
  mapper: (s: ShellSession) => ShellSession,
): TerminalWorkspace {
  if (!w.sessions.some((s) => s.key === key)) return w;
  const sessions = w.sessions.map((s) => (s.key === key ? mapper(s) : s));
  return { ...w, sessions };
}
export function addShell(
  w: TerminalWorkspace,
  key: string,
  profile: TerminalProfile,
): TerminalWorkspace {
  if (
    !key ||
    w.sessions.length >= MAX_TERMINALS ||
    w.sessions.some((s) => s.key === key)
  )
    return w;
  return {
    ...w,
    sessions: [
      ...w.sessions,
      {
        key,
        profile,
        title: profile === "default" ? "Shell" : profile,
        phase: "opening",
      },
    ],
    selected: key,
    split: w.split === key ? null : w.split,
  };
}
export function shellOpened(
  w: TerminalWorkspace,
  key: string,
  nativeId: string,
): TerminalWorkspace {
  return update(w, key, (s) =>
    (s.phase === "opening" || s.phase === "exited" || s.phase === "closing") &&
    nativeId &&
    !w.sessions.some(
      (other) => other.key !== key && other.nativeId === nativeId,
    )
      ? { ...s, nativeId, phase: s.phase === "opening" ? "running" : s.phase }
      : s,
  );
}
export function shellExited(
  w: TerminalWorkspace,
  key: string,
  exitCode: number | null,
) {
  return update(w, key, (s) =>
    s.phase === "failed"
      ? s
      : { ...s, phase: s.phase === "closing" ? "closing" : "exited", exitCode },
  );
}
export function shellFailed(w: TerminalWorkspace, key: string, error: string) {
  return update(w, key, (s) =>
    s.phase === "opening" ? { ...s, phase: "failed", error } : s,
  );
}
export function selectShell(
  w: TerminalWorkspace,
  key: string,
): TerminalWorkspace {
  if (!w.sessions.some((s) => s.key === key)) return w;
  return key === w.split
    ? { ...w, selected: key, split: w.selected }
    : { ...w, selected: key };
}
export function splitShell(
  w: TerminalWorkspace,
  key: string | null,
): TerminalWorkspace {
  if (key === null) return { ...w, split: null };
  if (key === w.selected || !w.sessions.some((s) => s.key === key)) return w;
  return { ...w, split: key };
}
export function renameShell(
  w: TerminalWorkspace,
  key: string,
  title: string,
): TerminalWorkspace {
  const trimmed = title.trim();
  if (!trimmed || trimmed.length > 64 || /[\u0000-\u001f\u007f]/u.test(trimmed))
    return w;
  return update(w, key, (s) => ({ ...s, title: trimmed }));
}
export function reorderShell(
  w: TerminalWorkspace,
  key: string,
  to: number,
): TerminalWorkspace {
  const from = w.sessions.findIndex((s) => s.key === key);
  if (
    from < 0 ||
    !Number.isInteger(to) ||
    to < 0 ||
    to >= w.sessions.length ||
    to === from
  )
    return w;
  const sessions = [...w.sessions];
  const [item] = sessions.splice(from, 1);
  sessions.splice(to, 0, item);
  return { ...w, sessions };
}
export function beginShellClose(
  w: TerminalWorkspace,
  key: string,
  confirmed: boolean,
): TerminalWorkspace {
  return update(w, key, (s) =>
    !activeShell(s.phase) || confirmed ? { ...s, phase: "closing" } : s,
  );
}
// Await native termination/close before removing. Exited/failed shells still
// have readable scrollback until explicitly closed.
export function finishShellClose(
  w: TerminalWorkspace,
  key: string,
): TerminalWorkspace {
  const i = w.sessions.findIndex((s) => s.key === key && s.phase === "closing");
  if (i < 0) return w;
  const sessions = w.sessions.filter((s) => s.key !== key);
  const selected =
    w.selected === key
      ? (sessions[Math.min(i, sessions.length - 1)]?.key ?? null)
      : w.selected;
  return {
    sessions,
    selected,
    split: w.split === key || w.split === selected ? null : w.split,
  };
}
export function closeFailed(
  w: TerminalWorkspace,
  key: string,
  error: string,
  previous: ShellPhase = "failed",
): TerminalWorkspace {
  return update(w, key, (s) =>
    s.phase === "closing"
      ? { ...s, phase: previous === "closing" ? "failed" : previous, error }
      : s,
  );
}
