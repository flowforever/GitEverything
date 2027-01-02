import { PlayIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/i18n/runtime";
import { useProjectTools } from "./ProjectToolsRail";
import type { InlineProjectTask, ProjectCatalog } from "./project-model";
import { projectTasksForVisibleManifest } from "./project-model";

const MAX_TEXT_BYTES = 256 * 1024;
export type ReadSnapshot = Readonly<{
  repoPath: string;
  path: string;
  revision: string | null;
  base64: string | null | undefined;
  source: string | undefined;
  readRevision: number;
  fresh: boolean;
  numbered: boolean;
}>;
type VerifiedRead = {
  catalog: ProjectCatalog;
  read: ReadSnapshot;
  tasks: readonly InlineProjectTask[];
};
export const sameRead = (left: ReadSnapshot, right: ReadSnapshot) =>
  left.repoPath === right.repoPath &&
  left.path === right.path &&
  left.revision === right.revision &&
  left.base64 === right.base64 &&
  left.source === right.source &&
  left.readRevision === right.readRevision &&
  left.fresh === right.fresh &&
  left.numbered === right.numbered;

export async function visibleDigest(
  base64: string,
  source: string,
): Promise<string | null> {
  if (
    !globalThis.crypto?.subtle ||
    base64.length > Math.ceil(MAX_TEXT_BYTES / 3) * 4
  )
    return null;
  try {
    const binary = atob(base64);
    if (binary.length > MAX_TEXT_BYTES) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    // Hash the native bytes actually shown, not JSON reserialization or a
    // potentially normalized text response. Never interpret manifest code.
    if (new TextDecoder("utf-8", { fatal: true }).decode(bytes) !== source)
      return null;
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(hash)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

/** Shared catalog and exact current read-only source proof. No new activation,
 * network, native scan, Git checkout, or task execution occurs in this hook. */
export function useVisibleProjectTasks(read: ReadSnapshot): {
  tasks: readonly InlineProjectTask[];
  unavailable: boolean;
} {
  const view = useProjectTools();
  const catalog =
    view?.repoPath === read.repoPath && view.result.status === "ready"
      ? view.result.catalog
      : null;
  const known =
    catalog?.projects.some(
      (project) =>
        project.manifestPath === read.path && project.tasks.length > 0,
    ) ?? false;
  const live =
    read.revision === null &&
    read.fresh &&
    read.numbered &&
    catalog?.complete === true;
  const [proof, setProof] = useState<VerifiedRead | null>(null);
  // Depend on exact scalar visible read identity and catalog object, not an
  // unstable argument object. Stale proofs are rejected synchronously below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read's scalar fields are all listed explicitly
  useEffect(() => {
    let cancelled = false;
    if (
      !catalog ||
      !known ||
      !live ||
      read.base64 == null ||
      read.source === undefined
    ) {
      setProof(null);
      return;
    }
    const actualRead = { ...read };
    void visibleDigest(read.base64, read.source).then((digest) => {
      if (cancelled) return;
      const tasks = digest
        ? projectTasksForVisibleManifest(catalog, {
            identity: catalog.identity,
            manifestPath: actualRead.path,
            manifestDigest: digest,
            source: "worktree",
          })
        : [];
      setProof({ catalog, read: actualRead, tasks });
    });
    return () => {
      cancelled = true;
    };
  }, [
    catalog,
    known,
    live,
    read.repoPath,
    read.path,
    read.revision,
    read.base64,
    read.source,
    read.readRevision,
    read.fresh,
    read.numbered,
  ]);

  if (!known || !catalog) return { tasks: [], unavailable: false };
  if (!live || read.source === undefined || read.base64 == null)
    return { tasks: [], unavailable: true };
  if (proof?.catalog !== catalog || !sameRead(proof.read, read))
    return { tasks: [], unavailable: false };
  return { tasks: proof.tasks, unavailable: proof.tasks.length === 0 };
}

/** Adjacent line-aligned status column: it is not a source editor, diff
 * comment gutter, selectable code or fake task button. Exact task IDs retain
 * row/gutter identity even when several minified script keys share one line. */
export function ProjectTaskGutter({
  tasks,
}: {
  tasks: readonly InlineProjectTask[];
}) {
  const t = useT();
  const view = useProjectTools();
  if (!tasks.length) return null;
  const byLine = new Map<number, InlineProjectTask[]>();
  for (const task of tasks) {
    const line = task.task.location.keyRange.start.line;
    const current = byLine.get(line) ?? [];
    current.push(task);
    byLine.set(line, current);
  }
  return (
    <div
      data-project-task-gutter=""
      className="relative shrink-0 select-none border-r bg-background px-1 font-mono text-xs leading-relaxed text-muted-foreground"
      role="group"
      aria-label={t("Project task locations")}
    >
      {/* Intrinsic width is independent of code content and fixed for every
          line. Top and line-height match HighlightedCode's py-3/leading-relaxed. */}
      <span
        aria-hidden
        className="invisible inline-flex items-center gap-1 whitespace-nowrap"
      >
        <PlayIcon size={12} />
        {t("Run unavailable")} (99+)
      </span>
      {[...byLine.entries()].map(([line, items]) => (
        <div
          key={line}
          data-project-task-line={line}
          className="absolute right-1 left-1 flex items-center gap-1 whitespace-nowrap"
          style={{
            top: `calc(0.75rem + ${(line - 1) * 1.625}em)`,
            height: "1.625em",
          }}
        >
          {items.length === 1 && view?.canRun(items[0].task) ? (
            <Button
              variant="ghost"
              size="xs"
              className="h-full gap-1"
              aria-label={`${t("Run")} ${items[0].task.title}`}
              onClick={() => view.requestRun(items[0].task)}
            >
              <PlayIcon size={12} />
              {t("Run")}
            </Button>
          ) : items.length > 1 &&
            items.some(({ task }) => view?.canRun(task)) ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="xs" className="h-full gap-1" />
                }
              >
                <PlayIcon size={12} />
                {t("Run")} ({items.length > 99 ? "99+" : items.length})
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {items.map(({ task }) => (
                  <DropdownMenuItem
                    key={task.id}
                    disabled={!view?.canRun(task)}
                    onClick={() => view?.requestRun(task)}
                  >
                    {task.title}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span aria-hidden className="inline-flex items-center gap-1">
              <PlayIcon size={12} />
              {t("Run unavailable")}
              {items.length > 1
                ? ` (${items.length > 99 ? "99+" : items.length})`
                : ""}
            </span>
          )}
          {items.map(({ task }) => (
            <span
              key={task.id}
              role="note"
              data-project-task-id={task.id}
              className="sr-only"
            >
              {task.title} · {t(view?.canRun(task) ? "Run" : "Run unavailable")}{" "}
              · {t("Line")} {line}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
