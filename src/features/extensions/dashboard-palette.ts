import { useQueryClient } from "@tanstack/react-query";
import { useEffectEvent, useLayoutEffect, useSyncExternalStore } from "react";
import { useUiStore } from "@/lib/stores/ui";
import { type ExtensionState, extensionKey } from "./api";
import {
  contributionKey,
  deriveContributions,
  type RegisteredDashboard,
} from "./registry";

// A closed, host-owned contribution action. The package supplies only validated
// title and immutable identity; it never supplies a command, callback or URL.
export interface DashboardPaletteEntry {
  key: string;
  title: string;
  owner: string;
  pluginId: string;
}
interface Registration {
  repo: string;
  entries: readonly DashboardPaletteEntry[];
  open: (entry: DashboardPaletteEntry) => boolean;
}
const registrations = new Set<Registration>();
const listeners = new Set<() => void>();
const EMPTY: readonly DashboardPaletteEntry[] = [];
let current: Registration | null = null;
function notify() {
  // If two visible surfaces claim the palette simultaneously, neither wins.
  current = registrations.size === 1 ? [...registrations][0]! : null;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function snapshot() {
  return current;
}

export function useDashboardPaletteEntries() {
  const registration = useSyncExternalStore(subscribe, snapshot);
  const view = useUiStore((s) => s.view);
  const repo = useUiStore((s) => s.repoPath);
  return view === "repo" && registration?.repo === repo
    ? registration.entries
    : EMPTY;
}

export function dispatchDashboardPaletteEntry(entry: DashboardPaletteEntry) {
  const registration = current;
  const ui = useUiStore.getState();
  // An actual selected row carries its particular registration lifetime. The
  // deferred command-palette close callback cannot silently target a new repo,
  // a rebuilt row, or an identical package from a different source.
  if (
    !registration ||
    ui.view !== "repo" ||
    ui.repoPath !== registration.repo ||
    !registration.entries.includes(entry)
  )
    return false;
  return registration.open(entry);
}

export function useRepositoryDashboardPalette({
  repo,
  enabled,
  dashboards,
  open,
}: {
  repo: string | null;
  enabled: boolean;
  dashboards: readonly RegisteredDashboard[];
  open: (key: string) => void;
}) {
  const client = useQueryClient();
  const openCurrent = useEffectEvent((entry: DashboardPaletteEntry) => {
    const ui = useUiStore.getState();
    const state = client.getQueryState<ExtensionState>(extensionKey);
    if (
      !enabled ||
      !repo ||
      ui.view !== "repo" ||
      ui.repoPath !== repo ||
      state?.status !== "success" ||
      state.fetchStatus !== "idle" ||
      state.isInvalidated ||
      !deriveContributions(state.data).dashboards.some(
        (dashboard) => contributionKey(dashboard.identity) === entry.key,
      )
    )
      return false;
    open(entry.key);
    return true;
  });
  // Activity removes layout effects for hidden repo surfaces. Register only
  // this mounted owner, and remove precisely its registration on cleanup.
  useLayoutEffect(() => {
    if (!enabled || !repo || !dashboards.length) return;
    const registration: Registration = {
      repo,
      entries: dashboards.map((entry) => ({
        key: contributionKey(entry.identity),
        title: entry.view.title,
        owner: entry.owner.displayName,
        pluginId: entry.owner.pluginId,
      })),
      open: openCurrent,
    };
    registrations.add(registration);
    notify();
    return () => {
      registrations.delete(registration);
      notify();
    };
  }, [enabled, repo, dashboards]);
}
