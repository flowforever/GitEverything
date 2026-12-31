import { PuzzlePieceIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import type { ExtensionState } from "./api";
import {
  HostContextProjection,
  type HostContextSnapshot,
} from "./HostContextProjection";
import { contributionKey, type RegisteredDashboard } from "./registry";
import {
  type StructuredHostContext,
  StructuredViewHost,
} from "./StructuredViewHost";

/** Host-owned rendering of only supported plain-text dashboard declarations.
 * Plugin data cannot create a component, action, URL, or executable context. */
export function ExtensionDashboardPanel({
  dashboards,
  verifying,
  selection,
  surface = "repo",
  actionContext,
  hostRegistry,
  hostSnapshot,
}: {
  dashboards: readonly RegisteredDashboard[];
  verifying: boolean;
  selection?: { key: string | null; onSelect: (key: string) => void };
  surface?: "repo" | "myWork";
  actionContext?: StructuredHostContext;
  hostRegistry?: ExtensionState;
  hostSnapshot?: HostContextSnapshot;
}) {
  const t = useT();
  const heading =
    surface === "repo"
      ? t("Repository extensions")
      : t("My Work extension dashboards");
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = selection ? selection.key : chosen;
  // The host surface also checks the exact slot, independently of registry
  // partitioning. A future caller passing mixed views cannot mount the wrong one.
  const allowed = dashboards.filter(
    (entry) =>
      entry.view.location ===
      (surface === "repo" ? "repo.tab" : "myWork.queue"),
  );
  const active =
    allowed.find((entry) => contributionKey(entry.identity) === selected) ??
    allowed[0];
  if (verifying)
    return (
      <div
        role="status"
        className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"
      >
        <Spinner aria-hidden="true" />
        {t("Checking extension registry…")}
      </div>
    );
  if (!active)
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {surface === "repo"
          ? t("No enabled repository dashboards.")
          : t("No enabled My Work dashboards.")}
      </div>
    );
  return (
    <section
      aria-label={heading}
      className="min-h-0 min-w-0 flex-1 overflow-auto px-4 py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <PuzzlePieceIcon aria-hidden className="size-4 text-primary" />
            {heading}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {surface === "repo"
              ? t(
                  "Static extension dashboards. They do not read repository data or run code.",
                )
              : t(
                  "Static informational dashboards. They do not read work queues, accounts or repository data, or run code.",
                )}
          </p>
        </div>
        <span className="rounded-full border bg-muted/40 px-2 py-1 text-xs text-muted-foreground">
          {t("Declarative")}
        </span>
      </div>
      {allowed.length > 1 && (
        <div
          role="group"
          aria-label={t("Extension dashboards")}
          className="mt-4 flex flex-wrap gap-1"
        >
          {allowed.map((entry) => {
            const key = contributionKey(entry.identity);
            return (
              <Button
                key={key}
                variant="ghost"
                size="sm"
                aria-pressed={contributionKey(active.identity) === key}
                className={cn(
                  "max-w-full justify-start",
                  contributionKey(active.identity) === key &&
                    "bg-accent text-accent-foreground",
                )}
                onClick={() =>
                  selection ? selection.onSelect(key) : setChosen(key)
                }
              >
                <span className="truncate">{entry.view.title}</span>
                <span className="ml-1 truncate text-muted-foreground">
                  {entry.owner.displayName}
                </span>
              </Button>
            );
          })}
        </div>
      )}
      <article
        key={contributionKey(active.identity)}
        className="mt-4 min-w-0 space-y-3 rounded-xl border bg-card p-4"
        aria-label={active.view.title}
      >
        <div>
          <h3 className="break-words text-sm font-semibold">
            {active.view.title}
          </h3>
          <p className="break-words text-xs text-muted-foreground">
            {active.owner.displayName} · {active.owner.version}
          </p>
          {active.view.description && (
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {active.view.description}
            </p>
          )}
        </div>
        {actionContext && (
          <HostContextProjection
            registry={hostRegistry}
            target={{
              identity: active.identity,
              kind: actionContext.kind,
              scope:
                actionContext.kind === "repo"
                  ? actionContext.repoPath
                  : actionContext.queue,
            }}
            snapshot={hostSnapshot}
          />
        )}
        {active.view.kind === "structured" ? (
          <StructuredViewHost entry={active} context={actionContext} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {active.view.sections.map((section, index) => (
              <section
                key={`${section.title}:${index}`}
                className="min-w-0 space-y-2 rounded-lg border bg-background/50 p-3"
              >
                <h4 className="break-words text-xs font-semibold">
                  {section.title}
                </h4>
                <dl className="divide-y">
                  {section.items.map((item, itemIndex) => (
                    <div
                      key={`${item.label}:${itemIndex}`}
                      className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 py-2 text-sm"
                    >
                      <dt className="break-words text-muted-foreground">
                        {item.label}
                      </dt>
                      <dd className="break-words text-right font-medium">
                        {item.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        )}
      </article>
    </section>
  );
}
