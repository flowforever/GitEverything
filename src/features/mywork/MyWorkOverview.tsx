import { recordDiagnostic } from "@/lib/diagnostics";
import type { WorkQueueId } from "@/lib/git/types/gitlab-work";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";

type PersonalScope = "mine" | "assigned" | "reviewing" | "authored";
const SCOPES = [
  ["mine", "All my work"],
  ["assigned", "Assigned to me"],
  ["reviewing", "Reviewing"],
  ["authored", "My MRs"],
  ["team", "Team"],
] as const;

export function MyWorkOverview({
  personalScope,
  category,
  onScope,
  onTeam,
}: {
  personalScope: PersonalScope;
  category: WorkQueueId;
  onScope: (scope: PersonalScope) => void;
  onTeam: () => void;
}) {
  const t = useT();
  const select = (scope: PersonalScope | "team") => {
    recordDiagnostic("work_overview_scope_started");
    if (scope === "team") onTeam();
    else onScope(scope);
    recordDiagnostic("work_overview_scope_requested");
  };
  return (
    <div
      className="ge-work-overview-scopes shrink-0"
      data-workspace-toolbar-align=""
      role="group"
      aria-label={t("Personal merge request scope")}
    >
      {SCOPES.map(([scope, label]) => (
        <button
          type="button"
          key={scope}
          className={cn(
            "ge-overview-scope",
            ((category === "mine" && personalScope === scope) ||
              (category === "team" && scope === "team")) &&
              "is-current",
          )}
          aria-pressed={
            (category === "mine" && personalScope === scope) ||
            (category === "team" && scope === "team")
          }
          onClick={() => select(scope)}
        >
          {t(label)}
        </button>
      ))}
    </div>
  );
}
