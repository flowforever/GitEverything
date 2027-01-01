import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { Markdown } from "@/components/markdown/markdown";
import { NavRail } from "@/components/NavRail";
import { ScrollArea } from "@/components/ui/scroll-area";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import { useSearchHelpLanding } from "@/features/global-search/deep-links";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useAiEnabled } from "@/lib/settings/queries";
import { GUIDE_SECTIONS } from "./content";
import { resolveBody } from "./resolve-body";

const groups = [
  {
    label: "Getting started",
    ids: ["getting-started", "repositories", "explore", "my-work"],
  },
  {
    label: "Repository workflow",
    ids: [
      "changes",
      "history",
      "branches",
      "syncing",
      "worktrees",
      "repo-settings",
      "code-todos",
      "hooks",
    ],
  },
  {
    label: "Code review & navigation",
    ids: ["pull-requests", "code-navigation", "global-search", "findings"],
  },
  {
    label: "Project collaboration",
    ids: [
      "issues",
      "projects",
      "discussions",
      "releases",
      "actions",
      "bitbucket",
      "insights",
      "tasks",
    ],
  },
  { label: "AI workspace", ids: ["agent", "ai"] },
  {
    label: "Settings & support",
    ids: ["integrations", "keyboard", "settings", "troubleshooting"],
  },
] as const;

const knownIds = new Set(groups.flatMap<string>((group) => [...group.ids]));

export function HelpScreen({
  titlebarHost,
}: {
  titlebarHost?: HTMLElement | null;
} = {}) {
  const t = useT();
  const aiEnabled = useAiEnabled();
  const bindings = useEffectiveBindings();
  const [sectionId, setSectionId] = useState(GUIDE_SECTIONS[0].id);
  const [query, setQuery] = useState("");
  useSearchHelpLanding((id) => {
    setQuery("");
    setSectionId(id);
  });
  const search = query.trim().toLocaleLowerCase();

  // Search only the visible, resolved guide, including current key bindings.
  // Neither AI-only sections nor AI-only paragraphs leak through search.
  const sections = useMemo(
    () =>
      GUIDE_SECTIONS.filter((s) => aiEnabled || !s.ai).map((section) => ({
        ...section,
        resolved: resolveBody(section.body, aiEnabled, bindings),
      })),
    [aiEnabled, bindings],
  );
  const matches = useMemo(
    () =>
      sections.filter(
        (section) =>
          !search ||
          [section.label, t(section.label), section.resolved].some((value) =>
            value.toLocaleLowerCase().includes(search),
          ),
      ),
    [sections, search, t],
  );
  const active = matches.find((s) => s.id === sectionId) ?? matches[0];
  const railGroups = useMemo(() => {
    const makeItems = (ids: readonly string[]) =>
      ids.flatMap((id) => {
        const section = matches.find((s) => s.id === id);
        return section ? [{ id, label: t(section.label) }] : [];
      });
    return [
      ...groups.map((group) => ({
        label: t(group.label),
        items: makeItems(group.ids),
      })),
      {
        label: t("More topics"),
        items: makeItems(
          matches.filter((s) => !knownIds.has(s.id)).map((s) => s.id),
        ),
      },
    ].filter((group) => group.items.length > 0);
  }, [matches, t]);

  // Coalesce typing into a single bounded outcome, never log the query itself.
  useEffect(() => {
    if (!search) return;
    const timer = window.setTimeout(() => {
      recordDiagnostic(
        matches.length ? "help_search_results" : "help_search_empty",
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, matches.length]);

  const select = (id: string) => {
    setSectionId(id);
    recordDiagnostic("help_section_selected");
  };
  const changeQuery = (value: string) => {
    if (!query.trim() && value.trim()) recordDiagnostic("help_search_started");
    if (query.trim() && !value.trim()) recordDiagnostic("help_search_cleared");
    setQuery(value);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col font-sans">
      <h1 className="sr-only">{t("User guide")}</h1>
      <WorkspaceToolbar host={titlebarHost}>
        <div
          className="gd-workspace-toolbar ge-workbench-toolbar ge-help-toolbar flex min-w-0 flex-1 items-center gap-2 px-2"
          aria-label={t("User guide")}
          role="group"
        >
          <div className="ge-workbench-control flex min-w-0 w-full max-w-[24rem] items-center gap-1.5 border bg-background px-2 focus-within:ring-1 focus-within:ring-ring">
            <MagnifyingGlassIcon
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              aria-label={t("Search help")}
              placeholder={t("Search help")}
              onChange={(event) => changeQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  changeQuery("");
                }
              }}
              className="min-w-0 flex-1 text-xs outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label={t("Clear help search")}
                onClick={() => changeQuery("")}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
          <span
            className="ml-auto shrink-0 text-xs text-muted-foreground"
            aria-live="polite"
          >
            {search
              ? `${matches.length} ${t("matching topics")}`
              : t("User guide")}
          </span>
        </div>
      </WorkspaceToolbar>
      <div className="flex min-h-0 min-w-0 flex-1 gap-2 px-2 pb-2">
        <aside
          className="gd-section-rail flex w-[clamp(10rem,25%,15rem)] min-h-0 shrink-0 flex-col overflow-hidden"
          data-workspace-toolbar-align=""
        >
          <NavRail
            ariaLabel={t("Guide sections")}
            activeId={active?.id ?? ""}
            groups={railGroups}
            onSelect={select}
            variant="settings"
            className="min-h-0 flex-1 overflow-y-auto px-2 pb-4"
          />
        </aside>
        {active ? (
          <div className="gd-help-surface ge-rounded-scroll-shell min-h-0 min-w-0 flex-1">
            <ScrollArea key={active.id}>
              <main className="w-full min-w-0 px-5 py-5 md:px-8 md:py-7">
                <div className="mb-4 text-xs font-medium text-muted-foreground">
                  {t(
                    groups.find((group) =>
                      (group.ids as readonly string[]).includes(active.id),
                    )?.label ?? "More topics",
                  )}
                </div>
                <Markdown className="font-sans text-sm/relaxed [&_h1]:font-sans [&_h1]:text-2xl [&_h1]:leading-tight [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans [&_h5]:font-sans [&_h6]:font-sans [&_blockquote]:rounded-r [&_blockquote]:border-primary/50 [&_blockquote]:bg-muted/40 [&_blockquote]:py-2 [&_blockquote]:pr-3 [&_pre]:rounded-md">
                  {active.resolved}
                </Markdown>
              </main>
            </ScrollArea>
          </div>
        ) : (
          <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 p-5 text-center">
            <MagnifyingGlassIcon
              className="mb-1 size-7 text-muted-foreground"
              aria-hidden
            />
            <h2 className="text-sm font-semibold">
              {t("No matching help topics")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("Try a different keyword or browse all topics.")}
            </p>
            <button
              type="button"
              onClick={() => changeQuery("")}
              className="mt-2 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              {t("Clear help search")}
            </button>
          </main>
        )}
      </div>
    </div>
  );
}
