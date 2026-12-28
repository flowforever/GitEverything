import type { WorkQueueId } from "@/lib/git/types/gitlab-work";
import type { RepoStatus } from "@/lib/git/types/repo";
import { useT } from "@/lib/i18n/runtime";
import { useUiStore } from "@/lib/stores/ui";
import type { ExtensionState } from "./api";
import {
  type ContributionIdentity,
  contributionKey,
  deriveContributions,
} from "./registry";

// These snapshots come ONLY from the existing, mounted Core screens. No
// plugin-defined labels, worker messages, commands, paths or account IDs
// are projected into the UI. The plugin receives none of these values.
export type HostContextSnapshot =
  | {
      kind: "repo";
      scope: string;
      changedFiles: number;
      staged: number;
      unstaged: number;
    }
  | { kind: "myWork"; scope: WorkQueueId; visibleItems: number }
  | { kind: "mr"; scope: string; changedFiles: number };

type HostContextTarget = {
  kind: HostContextSnapshot["kind"];
  scope: string;
  identity: ContributionIdentity;
};

type Metric = { label: string; count: number };
const boundedCount = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000;

/** Recompute from the current authority on every render, never retain the
 * previous context's data or accept a callback from a plugin session. */
export function projectHostContext(
  registry: ExtensionState | undefined,
  target: HostContextTarget,
  snapshot: HostContextSnapshot | undefined,
): Metric[] | null {
  if (
    !snapshot ||
    !target.scope ||
    snapshot.kind !== target.kind ||
    snapshot.scope !== target.scope
  )
    return null;
  const entries = deriveContributions(registry);
  const allowed =
    target.kind === "repo"
      ? entries.dashboards
      : target.kind === "myWork"
        ? entries.workDashboards
        : entries.reviews;
  if (
    !allowed.some(
      (entry) =>
        contributionKey(entry.identity) === contributionKey(target.identity),
    )
  )
    return null;
  if (snapshot.kind === "myWork")
    return boundedCount(snapshot.visibleItems)
      ? [{ label: "Visible work items", count: snapshot.visibleItems }]
      : null;
  if (snapshot.kind === "mr")
    return boundedCount(snapshot.changedFiles)
      ? [{ label: "Changed files", count: snapshot.changedFiles }]
      : null;
  return boundedCount(snapshot.changedFiles) &&
    boundedCount(snapshot.staged) &&
    boundedCount(snapshot.unstaged) &&
    snapshot.staged <= snapshot.changedFiles &&
    snapshot.unstaged <= snapshot.changedFiles
    ? [
        { label: "Changed files", count: snapshot.changedFiles },
        { label: "Staged", count: snapshot.staged },
        { label: "Unstaged", count: snapshot.unstaged },
      ]
    : null;
}

/** Reduce the exact current Core Git status before passing data to the visual
 * bridge. File names, branch names, paths and individual row data stay in Core. */
export function repoStatusProjection(
  scope: string,
  status: RepoStatus,
): HostContextSnapshot | undefined {
  const rows = status.entries;
  if (!Array.isArray(rows) || !boundedCount(rows.length)) return undefined;
  let staged = 0;
  let unstaged = 0;
  const kinds = [
    "added",
    "modified",
    "deleted",
    "renamed",
    "copied",
    "typechange",
    "conflicted",
    "untracked",
  ];
  for (const row of rows) {
    if (
      !row ||
      typeof row !== "object" ||
      (row.staged !== null && !kinds.includes(row.staged)) ||
      (row.unstaged !== null && !kinds.includes(row.unstaged)) ||
      (row.staged === null && row.unstaged === null)
    )
      return undefined;
    if (row.staged !== null) staged++;
    if (row.unstaged !== null) unstaged++;
  }
  return { kind: "repo", scope, changedFiles: rows.length, staged, unstaged };
}

/** Host-owned read-only contextual summary, separated from manifest content.
 * No state, new queries, external listener, callback or data transfer. */
export function HostContextProjection({
  registry,
  target,
  snapshot,
}: {
  registry: ExtensionState | undefined;
  target: HostContextTarget;
  snapshot?: HostContextSnapshot;
}) {
  const t = useT();
  const active = useUiStore(
    (ui) =>
      target.kind === "repo"
        ? ui.view === "repo" &&
          ui.repoPath === target.scope &&
          ui.repoTab === "extensions"
        : target.kind === "myWork"
          ? ui.view === "mywork" && ui.workCategory === target.scope
          : true /* review workbench supplies the exact selected comparison lease */,
  );
  const metrics = active
    ? projectHostContext(registry, target, snapshot)
    : null;
  if (!metrics) return null;
  return (
    <section
      aria-label={t("Host context")}
      className="space-y-1 rounded-md border bg-muted/30 px-3 py-2"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="text-xs font-medium">{t("Host context")}</h4>
        <span className="text-xs text-muted-foreground">
          {t("Shown only to you, not shared with the extension.")}
        </span>
      </div>
      <dl className="flex flex-wrap gap-x-5 gap-y-1">
        {metrics.map(({ label, count }) => (
          <div key={label} className="flex items-baseline gap-2 text-xs">
            <dt className="text-muted-foreground">{t(label)}</dt>
            <dd className="font-medium tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
