import { createContext, useContext, useMemo } from "react";
import { usePanelActive } from "@/components/panel-portal";
import type { PrSnapshotComparison } from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";
import type { RemoteLens } from "@/lib/git/types";
import { useDiffPaneHold } from "./diff-pane-hold";
import type { ViewportQualification } from "./viewport-qualification";

export type HeldMrPairPermit = Readonly<{
  repoPath: string;
  number: number;
  lens: RemoteLens;
  baseSha: string;
  headSha: string;
  paths: ReadonlyMap<string, string>;
}>;
// Internal, test-only opt-in; no production provider, environment variable,
// persisted setting, or unverified remote identity can enable this context.
export const HeldMrPairPermitContext = createContext<HeldMrPairPermit | null>(
  null,
);
type ActualPair = Readonly<{
  repoPath: string;
  number: number;
  lens: RemoteLens;
  path: string;
  headSha: string;
  data: PrSnapshotComparison | undefined;
  ready: boolean;
  held: boolean;
  comparisonBase?: string;
  comparisonHead?: string;
}>;
let generation = 0;
export function heldMrPairReceipt(
  permit: HeldMrPairPermit | null,
  actual: ActualPair,
): Omit<ViewportQualification, "generation"> | null {
  const data = actual.data;
  if (
    !permit ||
    !data ||
    !actual.ready ||
    actual.held ||
    actual.repoPath !== permit.repoPath ||
    actual.number !== permit.number ||
    !Number.isSafeInteger(actual.number) ||
    actual.number <= 0 ||
    actual.lens !== permit.lens ||
    actual.headSha !== permit.headSha ||
    !FULL_OID_RE.test(permit.baseSha) ||
    !FULL_OID_RE.test(permit.headSha) ||
    data.baseSha !== permit.baseSha ||
    data.headSha !== permit.headSha ||
    data.oldPath === null ||
    data.newPath !== actual.path ||
    permit.paths.get(actual.path) !== data.oldPath ||
    actual.comparisonBase !== permit.baseSha ||
    actual.comparisonHead !== permit.headSha
  )
    return null;
  return {
    repoPath: actual.repoPath,
    path: actual.path,
    oldPath: data.oldPath,
    oldRevision: data.baseSha,
    newRevision: data.headSha,
  };
}
/** Authoritative prepared native pair in the real MR Full file owner. The
 * existing pane lifecycle keeps non-current/held cards inert. A generation
 * belongs to this exact native read, not a selected path or fixture guess. */
export function useHeldMrPairQualification(
  actual: ActualPair,
): ViewportQualification | null {
  const permit = useContext(HeldMrPairPermitContext);
  const active = usePanelActive();
  const phase = useDiffPaneHold().phase;
  const usable = active && phase !== "held";
  const {
    repoPath,
    number,
    lens,
    path,
    headSha,
    data,
    ready,
    held,
    comparisonBase,
    comparisonHead,
  } = actual;
  return useMemo(() => {
    if (!usable) return null;
    const receipt = heldMrPairReceipt(permit, {
      repoPath,
      number,
      lens,
      path,
      headSha,
      data,
      ready,
      held,
      comparisonBase,
      comparisonHead,
    });
    return receipt ? { ...receipt, generation: ++generation } : null;
  }, [
    permit,
    usable,
    repoPath,
    number,
    lens,
    path,
    headSha,
    data,
    ready,
    held,
    comparisonBase,
    comparisonHead,
  ]);
}
