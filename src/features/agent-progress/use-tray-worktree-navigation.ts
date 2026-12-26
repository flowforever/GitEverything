import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useEffectEvent } from "react";
import { useOpenWorktree } from "@/features/repository/useOpenRepoByPath";
import { emitNotification } from "@/lib/notifications/emit";

const EVENT = "tray-open-worktree";

/** Native menu selections carry a local checkout, not a repository URL. */
export function useTrayWorktreeNavigation(enabled: boolean) {
  const openWorktree = useOpenWorktree();
  const onSelect = useEffectEvent((path: unknown) => {
    if (
      !enabled ||
      typeof path !== "string" ||
      !/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(path) ||
      path.includes("\0")
    ) {
      return;
    }
    void openWorktree(path, undefined, { tab: "changes" });
  });

  const onEdit = useEffectEvent((payload: unknown) => {
    if (!enabled || !payload || typeof payload !== "object") return;
    const row = payload as Record<string, unknown>;
    if (
      typeof row.path !== "string" ||
      !/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(row.path) ||
      row.path.includes("\0") ||
      typeof row.project !== "string" ||
      typeof row.worktree !== "string" ||
      typeof row.wave !== "number" ||
      !Number.isSafeInteger(row.wave)
    )
      return;
    const title = "Agent editing worktree";
    const subtitle = `${row.project} · ${row.worktree}`;
    emitNotification({
      source: "agents",
      row: {
        kind: "agent-editing",
        tone: "info",
        title,
        subtitle,
        repoPath: row.path,
        repoName: row.project,
        target: { type: "repo", tab: "changes" },
        dedupeKey: `tray-edit:${row.wave}`,
      },
      os: { title, body: subtitle, focus: "unfocused" },
    });
  });
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const subscription = listen<unknown>(EVENT, ({ payload }) => {
      if (!cancelled) onSelect(payload);
    }).catch(() => () => undefined);
    const activity = listen<unknown>(
      "tray-worktree-edit-started",
      ({ payload }) => {
        if (!cancelled) onEdit(payload);
      },
    ).catch(() => () => undefined);
    return () => {
      cancelled = true;
      void activity.then((off) => off());
      void subscription.then((off) => off()).catch(() => undefined);
    };
  }, []);
}
