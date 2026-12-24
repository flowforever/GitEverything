import { marked } from "marked";

/** Both cells are still Markdown, never assembled HTML. The existing safe
 * renderer owns parsing, sanitizing, links, images and flowcharts. */
export interface MarkdownUnit {
  kind: string;
  source: string;
  tableBody?: boolean;
}
interface MarkdownRow {
  old: MarkdownUnit | null;
  next: MarkdownUnit | null;
  changed: boolean;
}
const MAX_UNITS = 100;
const MAX_EXPANDED_CHARS = 400_000;
function units(text: string): MarkdownUnit[] {
  const whole = [{ kind: "document", source: text }];
  // Multiple image-bearing fragments would each have their own byte budget.
  if (
    (text.match(/!\[/g)?.length ?? 0) > 1 ||
    /<(?:img|picture|source)\b/i.test(text)
  )
    return whole;
  const tokens = marked.lexer(text, { gfm: true });
  // References need document scope, raw HTML may span several blocks.
  if (Object.keys(tokens.links).length || tokens.some((t) => t.type === "html"))
    return whole;
  const out: MarkdownUnit[] = [];
  for (const token of tokens) {
    if (token.type === "space") continue;
    if (
      token.type === "list" &&
      "items" in token &&
      Array.isArray(token.items)
    ) {
      const items = token.items as { raw: string }[];
      if (items.every((item) => !item.raw.trimEnd().includes("\n"))) {
        for (const item of items)
          out.push({ kind: "list-item", source: item.raw.trimEnd() });
      } else out.push({ kind: "list", source: token.raw });
    } else if (
      token.type === "table" &&
      "rows" in token &&
      Array.isArray(token.rows)
    ) {
      const [header, delimiter, ...body] = token.raw.trimEnd().split(/\r?\n/);
      if (
        header &&
        delimiter &&
        !header.includes("![") &&
        body.length === token.rows.length
      ) {
        const prefix = `${header}\n${delimiter}`;
        out.push({ kind: "table-header", source: prefix });
        for (const row of body)
          out.push({
            kind: "table-row",
            source: `${prefix}\n${row}`,
            tableBody: true,
          });
      } else out.push({ kind: "table", source: token.raw });
    } else out.push({ kind: token.type, source: token.raw.trimEnd() });
    if (out.length > MAX_UNITS) return whole;
  }
  return out.reduce((sum, unit) => sum + unit.source.length, 0) >
    MAX_EXPANDED_CHARS
    ? whole
    : out;
}
function same(a: MarkdownUnit, b: MarkdownUnit) {
  return a.kind === b.kind && a.source === b.source;
}
/** Bounded LCS anchors unchanged blocks. Pair replacements of like kind; fill
 * only unmatched runs, and compare complex/large blocks whole. */
export function alignMarkdown(oldText: string, newText: string): MarkdownRow[] {
  let old = units(oldText),
    next = units(newText);
  if (
    old.some((u) => u.kind === "document") ||
    next.some((u) => u.kind === "document")
  ) {
    old = oldText.trim() ? [{ kind: "document", source: oldText }] : [];
    next = newText.trim() ? [{ kind: "document", source: newText }] : [];
  }
  const n = old.length,
    m = next.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = same(old[i], next[j])
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const rows: MarkdownRow[] = [];
  let i = 0,
    j = 0;
  const pushGap = (oi: number, nj: number) => {
    while (i < oi || j < nj) {
      if (i < oi && j < nj && old[i].kind === next[j].kind)
        rows.push({ old: old[i++], next: next[j++], changed: true });
      else if (i < oi) rows.push({ old: old[i++], next: null, changed: true });
      else rows.push({ old: null, next: next[j++], changed: true });
    }
  };
  let a = 0,
    b = 0;
  while (a < n && b < m) {
    if (same(old[a], next[b])) {
      pushGap(a, b);
      rows.push({ old: old[i++], next: next[j++], changed: false });
      a++;
      b++;
    } else if (dp[a + 1][b] >= dp[a][b + 1]) a++;
    else b++;
  }
  pushGap(n, m);
  return rows;
}
