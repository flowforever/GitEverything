import { Button } from "@/components/ui/button";
import { useSessionsStore } from "./store";

/** Persistent recovery notice, never a reset or an automatic retry. */
export function SessionHistoryNotice() {
  const message = useSessionsStore((s) => s.historyError);
  const loading = useSessionsStore((s) => s.historyLoading);
  const retry = useSessionsStore((s) => s.retryHistory);
  if (!message) return null;
  return (
    <div
      role="alert"
      className="m-2 flex shrink-0 flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2 text-xs"
    >
      <span className="min-w-0 flex-1">
        {message} Existing history has not been reset. New Agent sessions and
        replies are blocked until history can be loaded.
      </span>
      <Button
        size="xs"
        variant="outline"
        disabled={loading}
        onClick={() => void retry()}
      >
        {loading ? "Loading history…" : "Retry load"}
      </Button>
    </div>
  );
}
