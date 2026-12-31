import { Button } from "@/components/ui/button";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";
import { CommitDetailView } from "./CommitDetailView";
import { HistoryCommitOverview } from "./HistoryCommitOverview";

export type HistoryChangesSelection = {
  repo: string;
  hash: string;
  path?: string;
};

export function HistoryWorkspaceDetail({
  repoPath,
  hash,
  currentHash,
  changes,
  onChange,
}: {
  repoPath: string;
  hash: string;
  currentHash: string | null;
  changes: HistoryChangesSelection | null;
  onChange: (next: HistoryChangesSelection | null) => void;
}) {
  const t = useT();
  if (changes && changes.repo === repoPath && changes.hash === currentHash) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="ge-repo-library-toolbar flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              recordDiagnostic("history_overview_return_started");
              onChange(null);
              recordDiagnostic("history_overview_return_requested");
            }}
          >
            {t("Back to commit details")}
          </Button>
        </div>
        <CommitDetailView
          key={changes.hash}
          repoPath={repoPath}
          hash={changes.hash}
          initialPath={changes.path}
        />
      </div>
    );
  }
  return (
    <HistoryCommitOverview
      repoPath={repoPath}
      hash={hash}
      current={hash === currentHash}
      onOpen={(path) => {
        if (hash === currentHash) onChange({ repo: repoPath, hash, path });
      }}
    />
  );
}
