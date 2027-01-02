/** Presentation state belongs to an exact owning document/comparison, never a
 * filename or a global current selection. Keep it bounded for long sessions. */
export type DiffSide = "old" | "new";
export type DiffSideMode = "split" | DiffSide;
export type DiffPresentation = {
  side: DiffSideMode;
  blame: boolean;
  gutterOnly: boolean;
};
export const defaultDiffPresentation: DiffPresentation = Object.freeze({
  side: "split",
  blame: false,
  gutterOnly: false,
});
export type DiffChangeLine = { line: number; content: string };
export type DiffChangeBlock = {
  old: DiffChangeLine[];
  new: DiffChangeLine[];
  /** Boundary is the number of existing lines above a pure insertion/deletion.
   * 0 is start of file; length is EOF. Never invent a counterpart line. */
  oldBoundary: number;
  newBoundary: number;
};
export type DiffChangeIndex = {
  blocks: DiffChangeBlock[];
  old: Map<number, DiffChangeBlock>;
  new: Map<number, DiffChangeBlock>;
  oldBoundaries: DiffChangeBlock[];
  newBoundaries: DiffChangeBlock[];
};
const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const maxPatchChars = 4_000_000;
const maxLines = 100_000;
/** Strict single-file unified patch. Count every context/change line and
 * reject truncated/invalid hunks instead of displaying mis-associated code. */
export function diffChangeIndex(patch: string): DiffChangeIndex | null {
  if (patch.length > maxPatchChars) return null;
  const lines = patch.split("\n");
  if (lines.length > maxLines) return null;
  const index: DiffChangeIndex = {
    blocks: [],
    old: new Map(),
    new: new Map(),
    oldBoundaries: [],
    newBoundaries: [],
  };
  let oldLine = 0,
    newLine = 0,
    oldLeft = 0,
    newLeft = 0;
  let inside = false;
  let block: DiffChangeBlock | null = null;
  let seenHeader = false;
  const flush = () => {
    if (!block) return;
    if (
      block.old.some((x) => index.old.has(x.line)) ||
      block.new.some((x) => index.new.has(x.line))
    )
      return false;
    index.blocks.push(block);
    for (const x of block.old) index.old.set(x.line, block);
    for (const x of block.new) index.new.set(x.line, block);
    if (!block.old.length) index.oldBoundaries.push(block);
    if (!block.new.length) index.newBoundaries.push(block);
    block = null;
    return true;
  };
  for (const [i, raw] of lines.entries()) {
    const m = raw.match(header);
    if (m) {
      if (inside && (oldLeft !== 0 || newLeft !== 0)) return null;
      if (flush() === false) return null;
      oldLeft = m[2] === undefined ? 1 : Number(m[2]);
      newLeft = m[4] === undefined ? 1 : Number(m[4]);
      // In zero-length hunk ranges the start is preceding line, not first.
      oldLine = Number(m[1]) + (oldLeft === 0 ? 1 : 0);
      newLine = Number(m[3]) + (newLeft === 0 ? 1 : 0);
      if (
        ![oldLine, newLine, oldLeft, newLeft].every(Number.isSafeInteger) ||
        oldLine < 1 ||
        newLine < 1 ||
        oldLeft > maxLines ||
        newLeft > maxLines
      )
        return null;
      inside = true;
      seenHeader = true;
      continue;
    }
    if (!inside) continue;
    if (raw === "\\ No newline at end of file") continue;
    if (i === lines.length - 1 && raw === "") break;
    if (raw.startsWith("diff --git ")) return null;
    const c = raw[0];
    if (c === " ") {
      if (oldLeft <= 0 || newLeft <= 0 || flush() === false) return null;
      oldLeft--;
      newLeft--;
      oldLine++;
      newLine++;
      continue;
    }
    if (c !== "-" && c !== "+") return null;
    block ??= {
      old: [],
      new: [],
      oldBoundary: oldLine - 1,
      newBoundary: newLine - 1,
    };
    if (c === "-") {
      if (oldLeft <= 0) return null;
      block.old.push({ line: oldLine++, content: raw.slice(1) });
      oldLeft--;
    } else {
      if (newLeft <= 0) return null;
      block.new.push({ line: newLine++, content: raw.slice(1) });
      newLeft--;
    }
  }
  if (!seenHeader || oldLeft !== 0 || newLeft !== 0 || flush() === false)
    return null;
  return index;
}
export function oppositeChange(block: DiffChangeBlock, side: DiffSide) {
  return side === "old" ? block.new : block.old;
}
/** Git text count excludes final newline terminator, including empty lines. */
export function sourceLines(text: string): string[] {
  if (text === "") return [];
  const parts = text.split("\n");
  // Only remove CR paired with a newline, not an actual standalone final CR.
  const lines = parts.map((line, i) =>
    i < parts.length - 1 && line.endsWith("\r") ? line.slice(0, -1) : line,
  );
  if (lines.at(-1) === "") lines.pop();
  return lines;
}
export function blameWindow(
  visible: readonly number[],
  full: readonly string[],
) {
  if (!visible.length || !full.length) return [];
  const first = Math.min(...visible),
    start = Math.floor((first - 1) / 100) * 100;
  return full
    .slice(start, start + 200)
    .map((expectedContent, i) => ({ lineNo: start + i + 1, expectedContent }));
}

export function contextKey(
  repoPath: string | undefined,
  oldRev: string | null | undefined,
  newRev: string | null | undefined,
  explicit?: string,
) {
  if (explicit) return explicit;
  if (!repoPath) return null;
  const live = (v: string | null | undefined) =>
    v === null || v === ":0" || v === "index" || v === "worktree";
  if (live(oldRev) || live(newRev))
    return JSON.stringify(["worktree", repoPath]);
  if (oldRev !== undefined || newRev !== undefined)
    return JSON.stringify(["comparison", repoPath, oldRev, newRev]);
  return null;
}
