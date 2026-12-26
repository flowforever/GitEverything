import type { ReactNode } from "react";
import { DetailRailRow, DetailRailSkeleton } from "@/components/detail-rail";
import { GlassSelection } from "@/components/glass-motion";
import {
  LoadingBlock,
  LoadingCodeRows,
  LoadingRegion,
} from "@/components/workspace-loading";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import { useT } from "@/lib/i18n/runtime";
import type { PrSection } from "@/lib/pulls/pr-section";
import { useSettings } from "@/lib/settings/queries";
import "./review-center.css";

/** The cold MR body uses the same surfaces as the loaded section, but never
 * claims unread permissions/state, a pipeline, a merge action or actual code. */
export function PrLoadingFrame({
  noun,
  title,
  number,
  mark,
  section,
  tabs,
  titlebarHost,
  showComposer,
}: {
  noun: string;
  title?: string;
  number: number;
  mark: string;
  section: PrSection;
  tabs: ReactNode;
  titlebarHost?: HTMLElement | null;
  showComposer: boolean;
}) {
  const t = useT();
  const split = useSettings().data?.diffViewMode === "split";
  return (
    <>
      <WorkspaceToolbar host={titlebarHost}>
        <nav
          aria-label={t("Review sections")}
          data-review-loading-nav=""
          className="review-workbench-nav"
        >
          <div className="review-workbench-nav-tabs" data-glass-group="review">
            <GlassSelection
              selector='.review-workbench-tab[aria-pressed="true"]'
              selection={section}
            />
            {tabs}
          </div>
          <LoadingBlock className="size-6 shrink-0" />
          <div aria-hidden className="review-workbench-nav-meta">
            <LoadingBlock className="h-3 w-16 max-w-[20%]" />
            <LoadingBlock className="h-5 w-48 max-w-[45%]" />
            <LoadingBlock className="h-5 w-16 max-w-[20%]" />
          </div>
          <div aria-hidden className="review-workbench-nav-actions">
            <LoadingBlock className="size-6" />
            <LoadingBlock className="h-6 w-12" />
            <LoadingBlock className="size-6" />
          </div>
        </nav>
      </WorkspaceToolbar>
      <LoadingRegion
        name={`this ${noun}`}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {section === "conversation" ? (
          <div
            data-review-loading-section="conversation"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="review-workbench-conversation-summary">
              <header className="review-workbench-header shrink-0 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
                <div className="review-workbench-heading-toolbar">
                  <div className="review-workbench-crumb flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                    <LoadingBlock className="h-3 w-32" />
                    <span className="shrink-0 font-mono">
                      {mark}
                      {number}
                    </span>
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                    <LoadingBlock className="h-6 w-20 shrink-0" />
                    <LoadingBlock className="h-6 w-16 shrink-0" />
                    <LoadingBlock className="h-6 w-24 shrink-0" />
                    <LoadingBlock className="h-6 w-16 shrink-0" />
                  </div>
                </div>
                {title ? (
                  <h2 className="review-workbench-title min-w-0 text-xl font-bold tracking-tight sm:text-[28px]/9">
                    {title}
                  </h2>
                ) : (
                  <LoadingBlock className="my-2 h-6 w-3/5 sm:h-7" />
                )}
                <div className="review-workbench-meta flex min-w-0 flex-wrap items-center gap-2">
                  <LoadingBlock className="h-5 w-12" />
                  <LoadingBlock className="h-3 w-24" />
                  <LoadingBlock className="h-5 w-40" />
                  <LoadingBlock className="h-5 w-14" />
                </div>
                <div className="grid max-w-xl grid-cols-2 gap-x-6 gap-y-4 py-3">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center gap-2">
                      <LoadingBlock className="h-3 w-16" />
                      <LoadingBlock className="h-3 w-28" />
                    </div>
                  ))}
                </div>
              </header>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-hidden px-4 py-3 sm:px-6">
              <div className="ge-loading-conversation-card">
                <LoadingBlock className="mb-4 h-4 w-28" />
                <LoadingBlock className="h-3 w-4/5" />
                <LoadingBlock className="mt-2 h-3 w-3/5" />
                <LoadingBlock className="mt-2 h-3 w-2/3" />
              </div>
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="ge-loading-conversation-card flex gap-3"
                >
                  <LoadingBlock className="size-7 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <LoadingBlock className="h-3 w-36" />
                    <LoadingBlock className="h-3 w-3/4" />
                  </div>
                </div>
              ))}
            </div>
            {showComposer && (
              <div className="ge-loading-conversation-composer flex items-center justify-between gap-2 px-4 py-3">
                <LoadingBlock className="h-3 w-32" />
                <LoadingBlock className="h-5 w-20" />
              </div>
            )}
          </div>
        ) : section === "files" ? (
          <div
            data-review-loading-section="files"
            className="flex min-h-0 flex-1 flex-col"
          >
            <DetailRailRow>
              <DetailRailSkeleton defaultWidth={258} />
              <main className="review-workbench-diff flex min-h-0 min-w-0 flex-1 flex-col">
                <div
                  data-diff-path-row
                  className="flex h-8 shrink-0 items-center justify-between gap-2"
                >
                  <LoadingBlock className="h-3 w-48 max-w-[50%]" />
                  <div className="flex items-center gap-1">
                    <LoadingBlock className="h-5 w-14" />
                    <LoadingBlock className="h-5 w-16" />
                    <LoadingBlock className="h-5 w-16" />
                  </div>
                </div>
                <LoadingCodeRows split={split} />
              </main>
            </DetailRailRow>
          </div>
        ) : section === "commits" ? (
          <div
            data-review-loading-section="commits"
            className="ge-loading-commit-panel mx-2 mb-2 min-h-0 flex-1 overflow-hidden"
          >
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="ge-loading-grid-row px-4 py-2">
                <LoadingBlock className="h-4 w-3/5" />
                <LoadingBlock className="mt-1 h-3 w-1/4" />
              </div>
            ))}
          </div>
        ) : (
          <div data-review-loading-section="review" className="review-center">
            <div className="review-center-grid">
              <section className="review-center-card space-y-3 p-4">
                <LoadingBlock className="h-5 w-40" />
                <LoadingBlock className="h-3 w-3/4" />
                <div className="flex gap-2">
                  <LoadingBlock className="h-8 w-1/2" />
                  <LoadingBlock className="h-8 w-1/2" />
                </div>
                <LoadingBlock className="h-20 w-full" />
                <LoadingBlock className="h-7 w-32" />
              </section>
              <section className="review-center-card space-y-3 p-4">
                <LoadingBlock className="h-5 w-32" />
                <LoadingBlock className="h-3 w-3/4" />
                <LoadingBlock className="h-3 w-2/3" />
              </section>
            </div>
          </div>
        )}
      </LoadingRegion>
    </>
  );
}
