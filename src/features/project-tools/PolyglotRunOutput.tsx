import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { usePolyglotTools } from "./PolyglotToolsRail";
export function PolyglotRunOutput() {
  const t = useT();
  const view = usePolyglotTools();
  const run = view?.run;
  if (!run || !view) return null;
  const active =
    run.status.phase === "preparing" || run.status.phase === "running";
  const labels = {
    preparing: "Preparing project task…",
    running: "Running",
    succeeded: "Project task succeeded",
    failed: "Project task failed",
    stopped: "Stopped",
    unavailable: "Project task execution is unavailable",
  } as const;
  return (
    <section
      aria-label={t("Language project task output")}
      className="flex max-h-[60%] min-h-24 shrink-0 flex-col border-b"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 text-xs">
        <span className="font-medium">{run.task.title}</span>
        <span className="truncate text-muted-foreground">
          {run.task.manifestPath}
        </span>
        <span role="status">
          {t(labels[run.status.phase])}
          {run.status.exitCode !== null ? ` · ${run.status.exitCode}` : ""}
        </span>
        <span className="flex-1" />
        {active ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={!run.id || run.stopping}
            onClick={view.stop}
          >
            {t("Stop")}
          </Button>
        ) : (
          <>
            <Button
              size="xs"
              variant="ghost"
              disabled={!view.canRun(run.task)}
              onClick={() => view.requestRun(run.task)}
            >
              {t("Rerun")}
            </Button>
            <Button size="xs" variant="ghost" onClick={view.clearRun}>
              {t("Clear project task output")}
            </Button>
          </>
        )}
      </div>
      {run.status.truncated && (
        <div className="px-3 text-xs text-muted-foreground">
          {t("Project task output truncated")}
        </div>
      )}
      <pre
        className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all px-3 pb-2 font-mono text-xs"
        aria-label={t("Project task output")}
      >
        {run.status.output}
      </pre>
    </section>
  );
}
