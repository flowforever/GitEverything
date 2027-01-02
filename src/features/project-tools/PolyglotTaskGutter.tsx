import { PlayIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/runtime";
import { usePolyglotTools } from "./PolyglotToolsRail";
import {
  type ReadSnapshot,
  sameRead,
  visibleDigest,
} from "./ProjectTaskGutter";
import type {
  PolyglotCatalog,
  PolyglotTaskDescriptor,
} from "./polyglot-project-model";

type Proof = {
  catalog: PolyglotCatalog;
  read: ReadSnapshot;
  tasks: readonly PolyglotTaskDescriptor[];
};
/** Only exact Composer JSON key locations are currently supplied. Static JVM,
 * Cargo, Python and Go task declarations never invent code positions. */
export function useVisiblePolyglotTasks(
  read: ReadSnapshot,
): readonly PolyglotTaskDescriptor[] {
  const view = usePolyglotTools();
  const catalog =
    view?.repoPath === read.repoPath
      ? view.result.catalogs.find(
          (c) =>
            c.complete &&
            c.projects.some(
              (p) =>
                p.manifestPath === read.path &&
                p.tasks.some((t) => t.location !== null),
            ),
        )
      : undefined;
  const live =
    !!catalog &&
    read.revision === null &&
    read.fresh &&
    read.numbered &&
    read.base64 != null &&
    read.source !== undefined;
  const [proof, setProof] = useState<Proof | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: exact scalar source read identity is listed, no unstable object dependency.
  useEffect(() => {
    let cancelled = false;
    if (!catalog || !live || read.base64 == null || read.source === undefined) {
      setProof(null);
      return;
    }
    const actual = { ...read };
    void visibleDigest(read.base64, read.source).then((digest) => {
      if (cancelled) return;
      const tasks = digest
        ? catalog.projects
            .flatMap((p) => p.tasks)
            .filter(
              (t) =>
                t.manifestPath === actual.path &&
                t.manifestDigest === digest &&
                t.location !== null,
            )
        : [];
      setProof({ catalog, read: actual, tasks });
    });
    return () => {
      cancelled = true;
    };
  }, [
    catalog,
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
  return live &&
    proof &&
    proof.catalog === catalog &&
    sameRead(proof.read, read)
    ? proof.tasks
    : [];
}
export function PolyglotTaskGutter({
  tasks,
}: {
  tasks: readonly PolyglotTaskDescriptor[];
}) {
  const t = useT();
  const byLine = new Map<number, PolyglotTaskDescriptor[]>();
  for (const task of tasks) {
    const line = task.location?.keyRange.start.line;
    if (line === undefined) continue;
    const row = byLine.get(line) ?? [];
    row.push(task);
    byLine.set(line, row);
  }
  if (!byLine.size) return null;
  return (
    <div
      data-project-task-gutter=""
      className="relative shrink-0 select-none border-r bg-background px-1 font-mono text-xs leading-relaxed text-muted-foreground"
      role="group"
      aria-label={t("Project task locations")}
    >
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
          <span aria-hidden className="inline-flex items-center gap-1">
            <PlayIcon size={12} />
            {t("Run unavailable")}
            {items.length > 1
              ? ` (${Math.min(items.length, 99)}${items.length > 99 ? "+" : ""})`
              : ""}
          </span>
          {items.map((task) => (
            <span
              key={task.id}
              data-project-task-id={task.id}
              role="note"
              className="sr-only"
            >
              {task.title} · {t("Run unavailable")} · {t("Line")} {line}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
