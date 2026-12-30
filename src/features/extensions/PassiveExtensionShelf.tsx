import { PuzzlePieceIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT } from "@/lib/i18n/runtime";
import {
  contributionKey,
  type RegisteredDashboard,
  useExtensionContributions,
} from "./registry";
import { StructuredViewContent } from "./StructuredViewContent";
import {
  type PassiveViewLocation,
  passiveViewLocation,
  validPassiveView,
} from "./structured-view";

/** Fixed host-owned slots. New passive extension surfaces have no host
 * action context, no provider/repo data, and no externally supplied control
 * callbacks. Nothing renders when the authoritative registry has no entry.
 */
export function PassiveExtensionShelf({
  slot,
  dashboards,
}: {
  slot: PassiveViewLocation;
  dashboards: readonly RegisteredDashboard[];
}) {
  if (!passiveViewLocation(slot)) return null;
  const entries = dashboards.filter(
    (entry) => entry.view.location === slot && validPassiveView(entry.view),
  );
  if (!entries.length) return null;
  return (
    <PassiveShelfContent
      key={JSON.stringify([
        slot,
        ...entries.map((entry) => contributionKey(entry.identity)),
      ])}
      entries={entries}
    />
  );
}

function PassiveShelfContent({
  entries,
}: {
  entries: readonly RegisteredDashboard[];
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="min-w-0 shrink-0 border-b border-border bg-background px-3 py-1"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
        <PuzzlePieceIcon className="mr-1 inline size-3.5" aria-hidden="true" />
        {t("Extension dashboards")} ({entries.length})
      </summary>
      {expanded && (
        <div className="max-h-[30vh] min-w-0 space-y-2 overflow-auto py-2">
          {entries.map(({ identity, owner, view }) => (
            <article
              key={contributionKey(identity)}
              aria-label={view.title}
              className="rounded-lg border border-border bg-card p-3"
            >
              <h3 className="break-words text-sm font-medium">{view.title}</h3>
              <p className="break-words text-xs text-muted-foreground">
                {owner.displayName} · {owner.version} · {t("Declarative")}
              </p>
              {view.description && (
                <p className="mt-1 break-words text-xs">{view.description}</p>
              )}
              {view.kind === "structured" ? (
                <div className="mt-2">
                  <StructuredViewContent view={view} />
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  {view.sections.map((section, index) => (
                    <section key={`${section.title}:${index}`}>
                      <h4 className="break-words text-xs font-medium">
                        {section.title}
                      </h4>
                      <dl>
                        {section.items.map((item, itemIndex) => (
                          <div
                            className="flex flex-wrap gap-x-2 text-xs"
                            key={itemIndex}
                          >
                            <dt className="break-words text-muted-foreground">
                              {item.label}
                            </dt>
                            <dd className="min-w-0 break-words">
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
          ))}
        </div>
      )}
    </details>
  );
}

/** Common MR detail host. The read-only registry may be used by attached
 * or detached views, while all package-management commands remain main-only.
 */
export function LivePassiveExtensionShelf({
  slot,
}: {
  slot: PassiveViewLocation;
}) {
  const { passiveDashboards } = useExtensionContributions();
  return <PassiveExtensionShelf slot={slot} dashboards={passiveDashboards} />;
}
