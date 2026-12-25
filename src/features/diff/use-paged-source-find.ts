import { type RefObject, useLayoutEffect, useMemo, useState } from "react";
import { registerFindSource, type SourceFindRange } from "./text-search";

const EMPTY: SourceFindRange[] = [];

/** Share full-file Find with the read-only paged source viewers. A match
 * may be outside the mounted lines; only explicit navigation changes pages. */
export function usePagedSourceFind(
  host: RefObject<HTMLDivElement | null>,
  lines: string[] | null,
  pageSize: number,
  page: number,
  setPage: (page: number) => void,
) {
  const document = useMemo(() => {
    if (!lines) return null;
    let offset = 0;
    const starts = lines.map((line) => {
      const start = offset;
      offset += line.length + 1;
      return start;
    });
    return { text: lines.join("\n"), starts };
  }, [lines]);
  const [paint, setPaint] = useState<{
    text: string;
    ranges: SourceFindRange[];
  } | null>(null);
  const [jump, setJump] = useState<{ text: string; line: number } | null>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element || !document) return;
    return registerFindSource(element, {
      text: document.text,
      highlight: (ranges) => setPaint({ text: document.text, ranges }),
      reveal(from, _to, scroll) {
        if (!scroll) return;
        let lo = 0;
        let hi = document.starts.length;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >>> 1;
          if (document.starts[mid] <= from) lo = mid;
          else hi = mid;
        }
        setPage(Math.floor(lo / pageSize));
        setJump({ text: document.text, line: lo });
      },
    });
  }, [host, document, pageSize, setPage]);
  useLayoutEffect(() => {
    if (
      !jump ||
      jump.text !== document?.text ||
      Math.floor(jump.line / pageSize) !== page
    )
      return;
    const element = host.current;
    const row = element?.querySelector<HTMLElement>(
      `[data-paged-source-line="${jump.line}"]`,
    );
    if (row && element) {
      const rect = row.getBoundingClientRect();
      const viewport = element.getBoundingClientRect();
      element.scrollTop +=
        rect.top - viewport.top - (element.clientHeight - rect.height) / 2;
      const mark = row.querySelector<HTMLElement>("[data-source-find-active]");
      if (mark) {
        const bounds = mark.getBoundingClientRect();
        if (bounds.left < viewport.left || bounds.right > viewport.right)
          element.scrollLeft +=
            bounds.left - viewport.left - element.clientWidth / 2;
      }
    }
    setJump(null);
  }, [host, jump, document, page, pageSize]);

  // Split matched ranges into offsets only for the mounted page.
  return useMemo(() => {
    const byLine = new Map<number, SourceFindRange[]>();
    if (!document || paint?.text !== document.text || !lines) return byLine;
    const first = page * pageSize;
    const end = Math.min(first + pageSize, lines.length);
    const ranges = paint?.ranges ?? EMPTY;
    let cursor = 0;
    for (let i = first; i < end; i++) {
      const start = document.starts[i];
      const stop = start + lines[i].length;
      while (ranges[cursor] && ranges[cursor].to <= start) cursor++;
      for (let j = cursor; ranges[j] && ranges[j].from < stop; j++) {
        const range = ranges[j];
        const from = Math.max(start, range.from) - start;
        const to = Math.min(stop, range.to) - start;
        if (to <= from) continue;
        const row = byLine.get(i) ?? [];
        row.push({ from, to, active: range.active });
        byLine.set(i, row);
      }
    }
    return byLine;
  }, [document, lines, page, pageSize, paint]);
}
