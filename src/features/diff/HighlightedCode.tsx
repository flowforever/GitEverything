import hljs from "highlight.js/lib/common";
import cmake from "highlight.js/lib/languages/cmake";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import elixir from "highlight.js/lib/languages/elixir";
import erlang from "highlight.js/lib/languages/erlang";
import gradle from "highlight.js/lib/languages/gradle";
import haskell from "highlight.js/lib/languages/haskell";
import powershell from "highlight.js/lib/languages/powershell";
import protobuf from "highlight.js/lib/languages/protobuf";
import scala from "highlight.js/lib/languages/scala";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import "./code-highlight.css";
import { diffLang } from "./diff-lang";
import { useSourceCaret } from "./source-caret";
import "./source-caret.css";
import {
  ensureBuiltinShikiLang,
  highlightShikiSource,
  isBuiltinShikiLang,
  isShikiLang,
} from "./shiki-highlighter";

// The common bundle covers most languages; register the remaining mainstream
// formats in this source-view chunk rather than auto-detecting arbitrary files.
for (const [id, grammar] of Object.entries({
  dart,
  scala,
  powershell,
  dos,
  dockerfile,
  cmake,
  protobuf,
  elixir,
  erlang,
  haskell,
  gradle,
})) {
  if (!hljs.getLanguage(id)) hljs.registerLanguage(id, grammar);
}

/**
 * A read-only, syntax-highlighted view of a whole file's text. Highlights the
 * full content in one pass (so multi-line strings/comments keep their context,
 * unlike per-line highlighting) via highlight.js. Falls back to plain,
 * still-readable text for languages highlight.js doesn't recognize.
 */
export function HighlightedCode({
  path,
  content,
  className,
  htmlFallback = false,
  findSource = false,
  lineNumbers = false,
  lineAnnotations,
  language = diffLang(path),
}: {
  path: string;
  content: string;
  className?: string;
  language?: string | null;
  /** Keep escaped plain text in an HTML island for read-only link decoration. */
  htmlFallback?: boolean;
  findSource?: boolean;
  /** Opt-in for read-only source views, not chat or conflict previews. */
  lineNumbers?: boolean;
  /** Optional read-only sibling of the number gutter; never part of selectable source. */
  lineAnnotations?: ReactNode;
}) {
  const lang = language;
  // Source uses the same TextMate grammars as Diff for TSX, Rust, Vue, etc.
  // Keep immediate plain/highlight.js fallback and never let an old file's
  // asynchronous grammar completion repaint the new file.
  const useShiki = lineNumbers && !!lang && isBuiltinShikiLang(lang);
  const [loadedShiki, setLoadedShiki] = useState<string | null>(null);
  useEffect(() => {
    if (!useShiki || !lang || isShikiLang(lang)) return;
    let cancelled = false;
    void ensureBuiltinShikiLang(lang).then((ok) => {
      if (!cancelled && ok) setLoadedShiki(lang);
    });
    return () => {
      cancelled = true;
    };
  }, [lang, useShiki]);
  const shikiReady =
    useShiki && !!lang && (loadedShiki === lang || isShikiLang(lang));
  // Memoized so re-renders don't re-run hljs.highlight over the whole file;
  // keeping the wrapper object stable is also the ≤19.2 backstop (those
  // react-doms re-apply dangerouslySetInnerHTML on wrapper identity; 19.3+
  // compares the __html string first).
  const markup = useMemo(() => {
    if (shikiReady && lang) {
      const html = highlightShikiSource(content, lang);
      if (html !== null) return { __html: html };
    }
    if (!lang || !hljs.getLanguage(lang))
      return htmlFallback
        ? {
            __html: (content || " ")
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;"),
          }
        : null;
    const html = hljs.highlight(content, {
      language: lang,
      ignoreIllegals: true,
    }).value;
    return { __html: html };
  }, [lang, content, htmlFallback, shikiReady]);
  // A single text gutter (rather than one DOM node per line) keeps the
  // original highlighted HTML island intact for search and symbol coordinates.
  const lineLabels = useMemo(() => {
    if (!lineNumbers) return "";
    let count = 1;
    for (let i = 0; i < content.length; i++) {
      if (
        content[i] === "\n" ||
        (content[i] === "\r" && content[i + 1] !== "\n")
      )
        count++;
    }
    return Array.from({ length: count }, (_, index) => index + 1).join("\n");
  }, [content, lineNumbers]);
  const caret = useSourceCaret(lineNumbers, path, content);
  const caretProps = lineNumbers
    ? {
        ref: caret.preRef,
        tabIndex: 0,
        "data-source-trailing-newline": /[\r\n]$/.test(content)
          ? ""
          : undefined,
        onFocus: caret.onFocus,
        onBlur: caret.onBlur,
        onMouseDown: caret.onMouseDown,
        onMouseUp: caret.onMouseUp,
        onKeyDown: caret.onKeyDown,
      }
    : {};
  const base = lineNumbers
    ? "gd-numbered-source-code min-w-max flex-1 py-3 pr-3 pl-2 font-mono text-xs leading-relaxed whitespace-pre"
    : "p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-break-word";
  const code =
    markup === null ? (
      <pre
        {...caretProps}
        className={cn(base, className)}
        data-find-source={findSource ? "" : undefined}
      >
        {content || " "}
      </pre>
    ) : (
      // highlight.js output of a local file's text, themed + scoped to .gd-code.
      <pre
        {...caretProps}
        className={cn("gd-code", base, className)}
        data-find-source={findSource ? "" : undefined}
        dangerouslySetInnerHTML={markup}
      />
    );
  return lineNumbers ? (
    <div
      ref={caret.containerRef}
      className="relative flex min-w-max items-stretch"
    >
      <div
        aria-hidden="true"
        data-source-line-numbers=""
        className="sticky left-0 z-10 shrink-0 select-none border-r bg-background py-3 px-2 text-right font-mono text-xs leading-relaxed whitespace-pre text-muted-foreground"
      >
        {lineLabels}
      </div>
      {lineAnnotations}
      {code}
      <span
        ref={caret.caretRef}
        data-source-caret=""
        className="gd-source-caret"
        aria-hidden="true"
        hidden
      />
    </div>
  ) : (
    code
  );
}
