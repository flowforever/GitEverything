import type { DiffFile } from "@git-diff-view/core";
import { createContext, useContext } from "react";
import type { DiffSources } from "./diff-presentation-source";
import type { ViewportReviewOwner } from "./viewport-review-handoff";
import {
  createViewportRowAccess,
  type ViewportRowAccess,
} from "./viewport-row-access";
/** Internal qualification only. No production provider, saved setting, user action or environment variable enables it. */
export type ViewportQualification = Readonly<{
  repoPath: string;
  path: string;
  oldPath: string;
  oldRevision: string;
  newRevision: string;
  generation: number;
  reviewOwner?: ViewportReviewOwner;
}>;
export const ViewportQualificationContext =
  createContext<ViewportQualification | null>(null);
export function useViewportQualification() {
  return useContext(ViewportQualificationContext);
}
export function qualifiedPairRows({
  qualification,
  file,
  patch,
  content,
  sources,
  mode,
  wrap,
  full,
  eligible,
}: {
  qualification: ViewportQualification | null;
  file: DiffFile | null;
  patch: string;
  content: { old: string | null; new: string | null } | null | undefined;
  sources: DiffSources;
  mode: "split" | "unified";
  wrap: boolean;
  full: boolean;
  eligible: boolean;
}): ViewportRowAccess | null {
  const q = qualification,
    old = sources.old,
    next = sources.new;
  if (
    !q ||
    !eligible ||
    !full ||
    !file ||
    typeof content?.old !== "string" ||
    typeof content.new !== "string" ||
    !old ||
    !next ||
    old.source !== "commit" ||
    next.source !== "commit" ||
    old.repoPath !== q.repoPath ||
    next.repoPath !== q.repoPath ||
    old.path !== q.oldPath ||
    next.path !== q.path ||
    old.revision !== q.oldRevision ||
    next.revision !== q.newRevision ||
    old.text !== content.old ||
    next.text !== content.new
  )
    return null;
  try {
    const model = createViewportRowAccess({
      file,
      patch,
      oldSource: content.old,
      newSource: content.new,
      scope: {
        comparison: q.repoPath,
        generation: q.generation,
        path: q.path,
        oldRevision: q.oldRevision,
        newRevision: q.newRevision,
      },
      layout: mode,
      wrap,
      full: true,
    });
    // Qualification cannot silently drop existing syntax decoration. The
    // untouched vendor renderer remains authoritative for unfamiliar tokens.
    for (const row of model.rows) {
      for (const side of ["old", "new"] as const) {
        const line = row[side];
        if (!line) continue;
        const syntax =
          side === "old"
            ? file.getOldSyntaxLine(line.line)
            : file.getNewSyntaxLine(line.line);
        if (
          syntax?.nodeList?.length &&
          !model.syntax(model.resolve(side, line.line)!)
        )
          return null;
      }
    }
    return model;
  } catch {
    return null;
  }
}
