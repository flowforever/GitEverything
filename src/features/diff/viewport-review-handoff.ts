import { type DiffFile, SplitSide } from "@git-diff-view/react";
import type { RemoteLens } from "@/lib/git/types";
import type {
  ViewportLineReceipt,
  ViewportRowAccess,
  ViewportSide,
} from "./viewport-row-access";

/** The actual MR ReviewComposer owner, not an editable generic widget. */
export interface ViewportReviewOwner {
  repoPath: string;
  lens: RemoteLens;
  number: number;
  path: string;
  comparisonKey: string;
}
export function sameViewportReviewOwner(
  a: ViewportReviewOwner | undefined,
  b: ViewportReviewOwner | undefined,
) {
  return (
    !!a &&
    !!b &&
    Number.isSafeInteger(a.number) &&
    a.number > 0 &&
    !!a.comparisonKey &&
    !!a.repoPath &&
    !!a.path &&
    a.repoPath === b.repoPath &&
    a.lens === b.lens &&
    a.number === b.number &&
    a.path === b.path &&
    a.comparisonKey === b.comparisonKey
  );
}
export interface ViewportCommentRequest {
  target: ViewportLineReceipt;
  range: { side: ViewportSide; from: number; to: number };
  /** Complete exact selected source identities, not just the endpoints. */
  selected: readonly ViewportLineReceipt[];
}
/** Vendor offers a widget only on patch lines; unified common context owns
 * its single plus on the new side. Never invent an expanded-plain action. */
export function canRequestViewportComment(
  model: ViewportRowAccess,
  target: ViewportLineReceipt,
) {
  if (!model.owns(target) || target.line.hunk === undefined) return false;
  if (
    model.layout === "unified" &&
    target.line.change === "context" &&
    target.line.side === "old"
  )
    return false;
  return true;
}
export function viewportCommentRequest(
  model: ViewportRowAccess,
  target: ViewportLineReceipt,
  selection?: { anchor: ViewportLineReceipt; end: ViewportLineReceipt } | null,
): ViewportCommentRequest | null {
  if (!canRequestViewportComment(model, target)) return null;
  if (selection) {
    const range = model.range(selection.anchor, selection.end);
    if (!range) return null;
    const side = selection.anchor.line.side;
    const counterpart = model.rows[target.line.row][side];
    const sameSide = side === target.line.side;
    if (
      (sameSide ||
        (model.layout === "unified" && target.line.change === "context")) &&
      counterpart &&
      range.some((r) => r.line.line === counterpart.line)
    )
      return {
        target,
        range: {
          side,
          from: range[0].line.line,
          to: range[range.length - 1].line.line,
        },
        selected: range,
      };
  }
  return {
    target,
    range: {
      side: target.line.side,
      from: target.line.line,
      to: target.line.line,
    },
    selected: [target],
  };
}
/** Current vendor clone must have the exact source line on the exact side, for
 * every selected source identity. No stale display-index or partial match. */
export function vendorCommentMatches(
  file: DiffFile,
  model: ViewportRowAccess,
  request: ViewportCommentRequest,
) {
  if (!canRequestViewportComment(model, request.target)) return false;
  for (const receipt of [request.target, ...request.selected]) {
    if (!model.owns(receipt)) return false;
    const line = receipt.line,
      side = line.side === "old" ? SplitSide.old : SplitSide.new;
    if (model.layout === "split") {
      const item = file.getSplitLineByLineNumber(line.line, side);
      if (
        item?.lineNumber !== line.line ||
        item.value !== line.raw ||
        item.isHidden
      )
        return false;
    } else {
      const item = file.getUnifiedLineByLineNumber(line.line, side);
      if (
        (line.side === "old" ? item?.oldLineNumber : item?.newLineNumber) !==
          line.line ||
        item?.value !== line.raw ||
        item.isHidden
      )
        return false;
    }
  }
  return true;
}
/** Locate only the existing vendor widget control for the exact physical line
 * after the vendor body mounted. No querying outside this file or opening a
 * nearby row. This is an open-editor action, not a comment submission. */
export function findVendorCommentTrigger(
  root: HTMLElement,
  request: ViewportCommentRequest,
) {
  const { side, line } = request.target.line;
  const marker = `[data-line-${side}-num="${line}"],.diff-line-${side}-num [data-line-num="${line}"]`;
  const buttons = new Set<HTMLButtonElement>();
  for (const node of root.querySelectorAll(marker)) {
    const cell = node.closest("td"),
      row = node.closest("tr.diff-line[data-state=diff]");
    if (!cell || !row || cell.closest('[inert],[hidden],[aria-hidden="true"]'))
      continue;
    for (const button of cell.querySelectorAll<HTMLButtonElement>(
      `[data-add-widget="${side}"] button.diff-add-widget`,
    ))
      if (!button.disabled) buttons.add(button);
  }
  return buttons.size === 1 ? [...buttons][0] : undefined;
}
