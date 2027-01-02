import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { lazy, Suspense, useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LazyPanelFallback } from "@/components/lazy-panel-fallback";
import { Button } from "@/components/ui/button";
import { DiffFilePath } from "@/features/diff/DiffFilePath";
import { DiffPathControlsHost } from "@/features/diff/DiffPathRow";
import {
  type DiffFindHandle,
  DiffTextSearch,
} from "@/features/diff/DiffTextSearch";
import { diffLang } from "@/features/diff/diff-lang";
import { HighlightedCode } from "@/features/diff/HighlightedCode";
import { SvgViewToggle } from "@/features/diff/ImageDiff";
import { MarkdownSourcePreview } from "@/features/diff/MarkdownSourcePreview";
import { isMarkdownPath } from "@/features/diff/markdown-preview";
import { SourceImagePreview } from "@/features/diff/SourceImagePreview";
import { GoSourceNavigation } from "@/features/project-tools/GoSourceNavigation";
import {
  PolyglotTaskGutter,
  useVisiblePolyglotTasks,
} from "@/features/project-tools/PolyglotTaskGutter";
import {
  ProjectTaskGutter,
  useVisibleProjectTasks,
} from "@/features/project-tools/ProjectTaskGutter";
import type { PolyglotTaskDescriptor } from "@/features/project-tools/polyglot-project-model";
import type { InlineProjectTask } from "@/features/project-tools/project-model";
import { ReviewDefinitionNavigation } from "@/features/pulls/definition/ReviewDefinitionNavigation";
import { DEFINITION_FILE_RE } from "@/features/pulls/definition/review-definition-types";
import { useDefinitionSourceLanding } from "@/features/pulls/definition/use-definition-source-landing";
import type { FileBytes } from "@/lib/git/api";
import { useFileAtRev } from "@/lib/git/queries/workingtree";
import { useT } from "@/lib/i18n/runtime";
import { isAppError } from "@/lib/tauri/invoke";
import { useIsDark } from "@/lib/use-is-dark";

const RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);
// The native read already limits bytes to 20 MB and checks raster dimensions.
// Keep syntax highlighting bounded independently to protect the webview.
const MAX_HIGHLIGHT_CHARS = 200_000;
const SourceEditor = lazy(() => import("@/features/pulls/PrSourceEditor"));
function needsVirtualSource(text: string) {
  if (text.length > MAX_HIGHLIGHT_CHARS) return true;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n" && ++lines > 2000) return true;
  }
  return false;
}

function toPreview(data: FileBytes | null | undefined, path: string) {
  if (data?.base64 == null || data.tooLarge) return null;
  if (data.mime !== null && RASTER_MIMES.has(data.mime))
    return {
      kind: "image" as const,
      src: `data:${data.mime};base64,${data.base64}`,
    };
  // For raster images only trust MIME sniffed and dimension-checked by the
  // native read. SVG is the exception: always load it as an inert <img>, not
  // as inline markup, a frame, or a navigable document.
  if (data.mime !== null) return null;
  try {
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    if (bytes.includes(0)) return null;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/\.svg$/i.test(path) && text.trim()) {
      return {
        kind: "image" as const,
        src: `data:image/svg+xml;base64,${data.base64}`,
        source: text,
      };
    }
    return { kind: "text" as const, text };
  } catch {
    return null;
  }
}

function sourceLanguage(path: string, text: string) {
  if (text.length > MAX_HIGHLIGHT_CHARS) return null;
  const lang = diffLang(path);
  return lang ?? null;
}

function FileSource({
  path,
  text,
  tasks = [],
  polyglotTasks = [],
}: {
  path: string;
  text: string;
  tasks?: readonly InlineProjectTask[];
  polyglotTasks?: readonly PolyglotTaskDescriptor[];
}) {
  const t = useT();
  const isDark = useIsDark();
  const large = useMemo(() => needsVirtualSource(text), [text]);
  if (large)
    return (
      <div className="h-[65vh] min-h-40">
        <Suspense fallback={<LazyPanelFallback name="file source" />}>
          <SourceEditor
            path={path}
            text={text}
            importLinks={false}
            isDark={isDark}
            onReady={() => undefined}
          />
        </Suspense>
      </div>
    );
  return text.length ? (
    <HighlightedCode
      path={path}
      content={text}
      language={sourceLanguage(path, text)}
      lineNumbers
      lineAnnotations={
        tasks.length ? (
          <ProjectTaskGutter tasks={tasks} />
        ) : polyglotTasks.length ? (
          <PolyglotTaskGutter tasks={polyglotTasks} />
        ) : undefined
      }
      findSource
    />
  ) : (
    <p role="status" className="p-4 text-xs text-muted-foreground">
      {t("This file is empty.")}
    </p>
  );
}

export function WorktreeFilePreview({
  repoPath,
  path,
  embedded = false,
  revision = null,
  symbolChangedPaths,
}: {
  repoPath: string;
  path: string;
  embedded?: boolean;
  revision?: string | null;
  symbolChangedPaths?: readonly string[];
}) {
  const t = useT();
  const file = useFileAtRev(repoPath, revision, path, true);
  const { data } = file;
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const preview = useMemo(() => toPreview(data, path), [data, path]);
  const svg = preview?.kind === "image" && preview.source !== undefined;
  const [svgTextPath, setSvgTextPath] = useState<string | null>(null);
  const svgText = svg && svgTextPath === path;
  const image =
    preview?.kind === "image" && failedImage !== preview.src && !svgText
      ? preview
      : null;
  const source = preview?.kind === "text" ? preview.text : preview?.source;
  const taskRead = {
    repoPath,
    path,
    revision,
    base64: data?.base64,
    source: preview?.kind === "text" ? preview.text : undefined,
    readRevision: file.dataUpdatedAt,
    fresh: file.isSuccess && !file.isPlaceholderData && !file.isFetching,
    numbered:
      preview?.kind === "text" &&
      !needsVirtualSource(preview.text) &&
      (preview.text.match(/\r\n|\r|\n/g)?.length ?? 0) < 2000,
  };
  const taskLocations = useVisibleProjectTasks(taskRead);
  const polyglotTasks = useVisiblePolyglotTasks(taskRead);
  const contentRef = useRef<HTMLDivElement>(null);
  useDefinitionSourceLanding(
    contentRef,
    repoPath,
    path,
    revision,
    source,
    file.isSuccess && !file.isPlaceholderData && !file.isFetching,
  );
  const find = useRef<DiffFindHandle>(null);
  const headerHost = useContext(DiffPathControlsHost);
  const [markdownHost, setMarkdownHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const symbolSource =
    symbolChangedPaths !== undefined && DEFINITION_FILE_RE.test(path);
  const searchable = !image && Boolean(source?.length);
  const firstRead = file.isPending && file.errorUpdateCount === 0;
  const readFailed = file.errorUpdateCount > 0 || file.isError;
  const refused =
    isAppError(file.error) && file.error.kind === "invalidArgument";
  const status = firstRead
    ? "Loading file…"
    : readFailed
      ? "Couldn’t read this file."
      : data?.tooLarge
        ? "This file is too large to preview."
        : data === null
          ? "This file is no longer in this worktree."
          : "Preview unavailable for this file type.";
  const controls = (
    <div className="flex shrink-0 items-center gap-1">
      {svg && (
        <SvgViewToggle
          image={!!image}
          scope={[repoPath, path, revision, file.dataUpdatedAt]}
          disabled={file.isPlaceholderData}
          onChange={(next) => {
            setSvgTextPath(next ? null : path);
            if (next) setFailedImage(null);
          }}
        />
      )}
      {searchable && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("Find in file")}
          title={t("Find in file")}
          onClick={() => find.current?.show()}
        >
          <MagnifyingGlassIcon aria-hidden />
        </Button>
      )}
      {preview?.kind === "text" && isMarkdownPath(path) && (
        <span ref={setMarkdownHost} className="flex items-center" />
      )}
    </div>
  );
  return (
    <section
      aria-label={t("Read-only file preview")}
      className={
        embedded
          ? "min-w-0"
          : "flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
      }
    >
      {headerHost ? (
        createPortal(controls, headerHost)
      ) : (
        <header
          data-diff-path-row
          className="flex min-w-0 shrink-0 items-center gap-2 border-b px-3 py-1"
        >
          <DiffFilePath path={path} />
          {controls}
        </header>
      )}
      {searchable && (
        <DiffTextSearch
          key={JSON.stringify([repoPath, path])}
          ref={find}
          scope="source"
          contentRef={contentRef}
        />
      )}
      {revision === null && path.endsWith(".go") && (
        <GoSourceNavigation read={taskRead} contentRef={contentRef} />
      )}
      {symbolSource && (
        <ReviewDefinitionNavigation
          contentRef={contentRef}
          changedPaths={symbolChangedPaths}
          scope={{
            repoPath,
            number: 0,
            headSha: JSON.stringify([revision, file.dataUpdatedAt, path]),
            lens: "origin",
            path,
            enabled:
              file.isSuccess && !file.isPlaceholderData && !!source && !image,
            comparisonSupported: false,
            local: { new: revision ?? "worktree" },
          }}
        />
      )}
      <div
        ref={contentRef}
        data-diff-file-path={
          !file.isFetching && !file.isPlaceholderData ? path : undefined
        }
        data-diff-head-sha={revision ?? undefined}
        data-diff-content-side={symbolSource ? "new" : undefined}
        className={embedded ? "min-w-0" : "min-h-0 flex-1 overflow-auto"}
      >
        {image ? (
          <SourceImagePreview
            key={image.src}
            alt={path}
            src={image.src}
            onError={() => setFailedImage(image.src)}
          />
        ) : preview?.kind === "text" && isMarkdownPath(path) ? (
          <MarkdownSourcePreview
            key={JSON.stringify([repoPath, path])}
            path={path}
            text={preview.text}
            repoPath={repoPath}
            rev={revision}
            refreshKey={file.dataUpdatedAt}
            toolbarHost={markdownHost}
          >
            <FileSource path={path} text={preview.text} />
          </MarkdownSourcePreview>
        ) : source !== undefined ? (
          <>
            {taskLocations.unavailable && (
              <p
                role="status"
                className="px-3 pt-2 text-xs text-muted-foreground"
              >
                {t(
                  "Project task locations unavailable for this source revision.",
                )}
              </p>
            )}
            <FileSource
              path={path}
              text={source}
              tasks={taskLocations.tasks}
              polyglotTasks={polyglotTasks}
            />
          </>
        ) : (
          <div className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
            <p role="status">{t(status)}</p>
            {readFailed && !refused && (
              <Button
                variant="outline"
                size="xs"
                disabled={file.isFetching}
                onClick={() => void file.refetch()}
              >
                {t("Retry")}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
