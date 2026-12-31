import type { PrDiffSearchMatch } from "@/features/pulls/pr-diff-search";
import type { RepoSearchSnapshot } from "@/features/repository/repo-keyword-search";
import type { MyWorkItem } from "@/lib/git/types";
import { queryTokens } from "@/lib/hotkeys/search";
import type { SettingsPanel } from "@/lib/stores/ui";

export type SearchDestination =
  | { kind: "settings"; panel: SettingsPanel; anchor?: string }
  | { kind: "help"; section: string }
  | { kind: "doc"; id: string }
  | { kind: "repo"; path: string }
  | { kind: "worktree"; path: string; repo: string }
  | { kind: "branch"; repo: string; ref: string }
  | { kind: "commit"; repo: string; hash: string }
  | {
      kind: "source";
      repo: string;
      commit: string;
      path: string;
      line: number;
      column: number;
    }
  | { kind: "diff"; snapshot: RepoSearchSnapshot; match: PrDiffSearchMatch }
  | { kind: "work"; item: MyWorkItem }
  | { kind: "session"; repo: string; id: string; turn?: number; query?: string }
  | { kind: "extension"; id: string; digest: string };
export type SearchGroup =
  | "Settings"
  | "Repositories"
  | "Worktrees"
  | "Branches"
  | "Commits"
  | "Files"
  | "Content"
  | "Changes"
  | "MR / PR"
  | "Issues"
  | "Agent sessions"
  | "Extensions"
  | "Help";
export interface GlobalResult {
  key: string;
  label: string;
  detail: string;
  keywords?: string;
  category: SearchGroup;
  target: SearchDestination;
}

// The query never contains provider syntax or becomes an executable action.
// All targets are host-owned closed navigation shapes, not manifest callbacks.
export function scoreResult(
  tokens: string[],
  entry: Pick<GlobalResult, "label" | "detail" | "category" | "keywords">,
): number | null {
  if (!tokens.length) return null;
  const norm = (s: string) => s.toLowerCase().replaceAll("-", "");
  const label = norm(entry.label);
  const all = norm(
    `${entry.label} ${entry.detail} ${entry.category} ${entry.keywords ?? ""}`,
  );
  if (!tokens.every((t) => all.includes(t))) return null;
  const exact = tokens.join(" ");
  return (
    (label === exact ? 1000 : label.startsWith(exact) ? 500 : 0) +
    tokens.reduce(
      (score, token) =>
        score +
        (label.startsWith(token) ? 100 : label.includes(token) ? 50 : 10),
      0,
    )
  );
}
export function rankResults(
  query: string,
  entries: readonly GlobalResult[],
  groupLimit = 50,
): GlobalResult[] {
  const tokens = queryTokens(query);
  const unique = new Map<string, { result: GlobalResult; score: number }>();
  for (const entry of entries) {
    const score = scoreResult(tokens, entry);
    if (score === null) continue;
    const previous = unique.get(entry.key);
    if (!previous || previous.score < score)
      unique.set(entry.key, { result: entry, score });
  }
  const groups = new Map<
    SearchGroup,
    { items: { result: GlobalResult; score: number }[]; score: number }
  >();
  for (const item of unique.values()) {
    const group = groups.get(item.result.category);
    if (group) {
      group.items.push(item);
      group.score = Math.max(item.score, group.score);
    } else
      groups.set(item.result.category, { items: [item], score: item.score });
  }
  return [...groups.values()]
    .sort((a, b) => b.score - a.score)
    .flatMap((group) =>
      group.items
        .sort(
          (a, b) =>
            b.score - a.score || a.result.key.localeCompare(b.result.key),
        )
        .slice(0, groupLimit)
        .map((item) => item.result),
    );
}

// Avoid presenting credential material in global results. The committed-tree
// provider retains only path/line/column, never matched source text. Exclude
// common credential/config key files from this surface (users can open them
// through the existing repository file browser).
export function searchablePath(path: string): boolean {
  return (
    !!path &&
    !/(?:^|\/)(?:\.env(?:\.[^/]*)?|\.git|\.npmrc|\.netrc|\.pypirc|\.aws|\.ssh|credentials(?:\.[^/]*)?|[^/]+\.(?:pem|key|p12|pfx)|id_(?:rsa|ed25519|ecdsa|dsa))(?:\/|$)/i.test(
      path,
    )
  );
}

export function grepLocations(
  output: string,
  paths: ReadonlySet<string>,
  query: string,
) {
  const results: { path: string; line: number; column: number }[] = [];
  let partial = false;
  for (const raw of output.split("\n")) {
    if (!raw) continue;
    if (raw.startsWith("[...")) {
      partial = true;
      continue;
    }
    // File and content can both contain colons. Accept only a unique split
    // whose path was independently enumerated from the same immutable tree.
    const splits = [...raw.matchAll(/:(\d+):/g)].flatMap((match) => {
      const path = raw.slice(0, match.index);
      const line = Number(match[1]);
      if (!paths.has(path) || !Number.isSafeInteger(line) || line < 1)
        return [];
      const text = raw.slice(match.index + match[0].length);
      const column = text.indexOf(query) + 1;
      return column > 0 ? [{ path, line, column }] : [];
    });
    if (splits.length === 1) {
      if (searchablePath(splits[0].path)) results.push(splits[0]);
    } else partial = true;
  }
  return { results, partial };
}
