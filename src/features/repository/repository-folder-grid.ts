import type { RecentRepo } from "@/lib/settings/api";
import { compareGroupedRepos } from "@/lib/settings/review-checkouts";

const PREFERENCE_KEY = "gitdesktop:repositories-layout-v1";
export type RepositoryLayout = "grid" | "list";
export interface RepositoryLayoutPreference {
  layout: RepositoryLayout;
  collapsedFolders: string[];
}

export function readRepositoryLayout(): RepositoryLayoutPreference {
  try {
    const state = JSON.parse(localStorage.getItem(PREFERENCE_KEY) ?? "null");
    return {
      layout: state?.layout === "list" ? "list" : "grid",
      collapsedFolders: Array.isArray(state?.collapsedFolders)
        ? state.collapsedFolders.filter(
            (key: unknown): key is string => typeof key === "string",
          )
        : [],
    };
  } catch {
    return { layout: "grid", collapsedFolders: [] };
  }
}

export function saveRepositoryLayout(state: RepositoryLayoutPreference) {
  try {
    localStorage.setItem(PREFERENCE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function repositoryParentFolder(path: string) {
  const windows = /^(?:[a-z]:[/\\]|[/\\]{2}[^/\\])/i.test(path);
  const spelling = windows ? path.replace(/\\/g, "/") : path;
  const clean = spelling.replace(/\/+$/, "");
  const split = clean.lastIndexOf("/");
  const parent = split < 0 ? "." : split === 0 ? "/" : clean.slice(0, split);
  const display = /^[a-z]:$/i.test(parent) ? parent + "/" : parent;
  return {
    key: windows ? display.toLowerCase() : display,
    path: display,
    name: display.replace(/\/+$/, "").split("/").at(-1) || display,
  };
}

export function repositoryFolderGroups(repos: readonly RecentRepo[]) {
  const groups = new Map<
    string,
    ReturnType<typeof repositoryParentFolder> & { repos: RecentRepo[] }
  >();
  for (const repo of repos) {
    const folder = repositoryParentFolder(repo.path);
    const group = groups.get(folder.key);
    if (group) group.repos.push(repo);
    else groups.set(folder.key, { ...folder, repos: [repo] });
  }
  return [...groups.values()]
    .sort((a, b) =>
      a.path.localeCompare(b.path, undefined, { sensitivity: "base" }),
    )
    .map((group) => ({
      ...group,
      repos: group.repos.sort(compareGroupedRepos),
    }));
}

/** Layout-aware arrow navigation: nearest next row and closest column across
 * folder boundaries. The DOM's actual rectangles handle responsive wrapping. */
export function gridArrowTarget(
  rects: readonly Pick<DOMRect, "left" | "top" | "width" | "height">[],
  active: number,
  key: string,
): number {
  if (!rects.length) return -1;
  if (active < 0 || !rects[active]) return 0;
  const current = rects[active];
  if (key === "ArrowLeft" || key === "ArrowRight") {
    return Math.min(
      rects.length - 1,
      Math.max(0, active + (key === "ArrowLeft" ? -1 : 1)),
    );
  }
  const direction = key === "ArrowUp" ? -1 : 1;
  const x = current.left + current.width / 2;
  const rows = rects
    .map((rect, index) => ({
      index,
      y: direction * (rect.top - current.top),
      x: Math.abs(rect.left + rect.width / 2 - x),
    }))
    .filter((candidate) => candidate.y > 2)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  return rows[0]?.index ?? active;
}
