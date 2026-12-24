import hljs from "highlight.js/lib/common";
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import type { SourceFindRange } from "./text-search";
import "./code-highlight.css";

/** Decorate only highlight.js output (or escaped plain text), without changing
 * the source characters or syntax-token boundaries. The marks are rendered
 * by React, not inserted into the live code DOM. */
function markLine(
  content: string,
  html: string | null,
  ranges: SourceFindRange[],
) {
  const template = document.createElement("template");
  if (html === null) template.content.textContent = content;
  else template.innerHTML = html;
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT,
  );
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    nodes.push(node as Text);
  let offset = 0;
  for (const node of nodes) {
    const value = node.data;
    const start = offset;
    offset += value.length;
    let cursor = 0;
    const fragment = document.createDocumentFragment();
    for (const range of ranges) {
      if (range.to <= start) continue;
      if (range.from >= offset) break;
      const from = Math.max(0, range.from - start);
      const to = Math.min(value.length, range.to - start);
      fragment.append(value.slice(cursor, from));
      const mark = document.createElement("mark");
      mark.className = range.active
        ? "gd-file-find-editor-current"
        : "gd-file-find-editor-match";
      if (range.active) mark.dataset.sourceFindActive = "";
      mark.textContent = value.slice(from, to);
      fragment.append(mark);
      cursor = to;
    }
    if (cursor) {
      fragment.append(value.slice(cursor));
      node.replaceWith(fragment);
    }
  }
  return template.innerHTML;
}

/**
 * One code line, syntax-highlighted when highlight.js recognizes `language`,
 * otherwise plain text. The single-line sibling of `HighlightedCode`.
 */
export function HighlightedLine({
  content,
  language,
  className,
  findRanges,
}: {
  content: string;
  language: string | null | undefined;
  className?: string;
  findRanges?: SourceFindRange[];
}) {
  // A stable wrapper object is the ≤19.2 backstop: those react-doms re-apply
  // dangerouslySetInnerHTML on wrapper identity (19.3+ compares the string).
  const markup = useMemo(() => {
    const html =
      language && hljs.getLanguage(language)
        ? hljs.highlight(content, { language, ignoreIllegals: true }).value
        : null;
    if (findRanges?.length)
      return { __html: markLine(content, html, findRanges) };
    return html === null ? null : { __html: html || " " };
  }, [content, language, findRanges]);
  const base = "px-2 whitespace-pre-wrap";
  if (markup === null) {
    return <span className={cn(base, className)}>{content || " "}</span>;
  }
  return (
    // highlight.js output of local file text, themed + scoped to .gd-code.
    <span
      className={cn("gd-code", base, className)}
      dangerouslySetInnerHTML={markup}
    />
  );
}
