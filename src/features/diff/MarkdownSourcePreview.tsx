import {
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { InfoNote } from "@/components/info-note";
import { Markdown } from "@/components/markdown/markdown";
import { repoDocBaseDir } from "@/components/markdown/markdown-images";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { recordMarkdownPreviewDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import {
  cleanMarkdownForPreview,
  isMdxPath,
  MARKDOWN_SOURCE_REQUEST,
  PREVIEW_MAX_CHARS,
} from "./markdown-preview";
import { MarkdownTextCaret } from "./rendered-text-caret";
import "./diff-toolbar.css";

/** The file viewers supply already-read text, so switching views cannot change
 *  the selected worktree or MR revision, or fetch a different copy of the file. */
export function MarkdownSourcePreview({
  path,
  text,
  repoPath,
  rev,
  refreshKey,
  fill = false,
  toolbarHost,
  children,
}: {
  path: string;
  text: string;
  repoPath: string;
  rev: string | null;
  refreshKey: number;
  fill?: boolean;
  toolbarHost?: HTMLElement | null;
  children: ReactNode;
}) {
  const t = useT();
  const overLimit = text.length > PREVIEW_MAX_CHARS;
  const [preview, setPreview] = useState(() => !overLimit);
  const root = useRef<HTMLDivElement>(null);
  const changeMode = (next: boolean) => {
    const mode = next ? "preview" : "raw";
    recordMarkdownPreviewDiagnostic("switch", mode, "started");
    setPreview(next);
    recordMarkdownPreviewDiagnostic("switch", mode, "success");
  };
  useLayoutEffect(() => {
    const node = root.current;
    if (!node || !preview) return;
    const revealSource = () => {
      recordMarkdownPreviewDiagnostic("switch", "raw", "started");
      setPreview(false);
      recordMarkdownPreviewDiagnostic("switch", "raw", "success");
    };
    node.addEventListener(MARKDOWN_SOURCE_REQUEST, revealSource, {
      once: true,
    });
    return () =>
      node.removeEventListener(MARKDOWN_SOURCE_REQUEST, revealSource);
  }, [preview]);
  const cleaned = useMemo(
    () => (preview && !overLimit ? cleanMarkdownForPreview(text, path) : null),
    [overLimit, path, preview, text],
  );
  const controls = (
    <ButtonGroup
      aria-label={t("Markdown view")}
      className="diff-toolbar-source-segments"
    >
      <Button
        size="xs"
        variant="ghost"
        className="diff-toolbar-segment"
        aria-pressed={!preview}
        onClick={() => changeMode(false)}
      >
        {t("Source")}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        className="diff-toolbar-segment"
        aria-pressed={preview}
        onClick={() => changeMode(true)}
      >
        {t("Preview")}
      </Button>
    </ButtonGroup>
  );
  return (
    <div
      ref={root}
      data-markdown-source-mode={preview ? "preview" : "source"}
      className={cn("min-w-0", fill && "flex h-full min-h-0 flex-col")}
    >
      {toolbarHost === undefined ? (
        <div className="flex shrink-0 justify-end border-b px-3 py-1">
          {controls}
        </div>
      ) : toolbarHost ? (
        createPortal(controls, toolbarHost)
      ) : null}
      <div
        className={cn(
          "min-w-0",
          fill && "min-h-0 flex-1",
          fill && preview && "overflow-auto",
        )}
      >
        {!preview ? (
          children
        ) : !cleaned?.trim() ? (
          <p role="status" className="p-4 text-xs text-muted-foreground">
            {t(
              overLimit
                ? "This file is too large to preview."
                : "Nothing to preview",
            )}
          </p>
        ) : (
          <div className="w-full min-w-0 px-4 py-3">
            {isMdxPath(path) && (
              <InfoNote>
                {t(
                  "Approximate preview: MDX components and expressions render as plain text.",
                )}
              </InfoNote>
            )}
            <div data-find-source="rendered">
              <MarkdownTextCaret
                identity={JSON.stringify([repoPath, rev, path])}
              >
                <Markdown
                  flowcharts={{
                    diagramLabel: t("Mermaid flowchart"),
                    sourceNotice: t(
                      "This diagram could not be rendered. Showing source.",
                    ),
                  }}
                  repoImages={{
                    repoPath,
                    rev,
                    baseDir: repoDocBaseDir(path),
                    refreshKey,
                  }}
                >
                  {cleaned}
                </Markdown>
              </MarkdownTextCaret>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
