import type { ReviewMode } from "@/lib/ai/types";
import {
  AUTOMATION_RULES_ID,
  hostAutomationRules,
  RULE_BRANCH_MATCH_MODES,
  RULE_LIFECYCLE_EVENTS,
} from "@/lib/extensions/automation-rules-adapter";

const rules = hostAutomationRules.resolve(AUTOMATION_RULES_ID);

/** The moments an automation can fire on. */
export const LIFECYCLE_EVENTS = RULE_LIFECYCLE_EVENTS;
export type LifecycleEvent = (typeof LIFECYCLE_EVENTS)[number];

/** What an automation runs — the same modes as the manual Review tab. */
export type ActionId = ReviewMode;

export const BRANCH_MATCH_MODES = RULE_BRANCH_MATCH_MODES;

/**
 * Which branches an action applies to. `include`/`exclude` are fnmatch-style
 * globs; an empty `include` means "all branches", and
 * `exclude` always wins over `include`. `match` chooses which branch a PR event
 * is tested against (a commit event only ever has one branch, so it's ignored).
 */
export interface BranchConditions {
  /** Globs; empty = all branches. */
  include: string[];
  /** Globs; a matching exclude beats any include. */
  exclude: string[];
  /** PR events only; ignored for commit. */
  match: (typeof BRANCH_MATCH_MODES)[number];
}

/** One action cell: whether it fires, and the branches it's scoped to. */
export interface ActionConfig {
  enabled: boolean;
  conditions?: BranchConditions;
}

/** The actions configured for one lifecycle event. A missing action cell = off. */
export interface LifecycleConfig {
  actions: Partial<Record<ActionId, ActionConfig>>;
}

/** A repo's override of one action cell; `undefined` fields inherit the global. */
export interface RepoActionOverride {
  enabled?: boolean;
  conditions?: BranchConditions;
}

/** A repo's adjustments on top of the global lifecycle config. */
export interface RepoOverride {
  lifecycles: Partial<
    Record<LifecycleEvent, Partial<Record<ActionId, RepoActionOverride>>>
  >;
}

/**
 * The automations config, v2. Lifecycle-keyed rather than a flat rule list, so a
 * given lifecycle×action cell exists at most once — duplicates are structurally
 * unrepresentable.
 */
export interface AutomationsConfigV2 {
  schemaVersion: 2;
  lifecycles: Partial<Record<LifecycleEvent, LifecycleConfig>>;
  /** Keyed by the repo's worktree-stable identity (its common git dir), so a
   *  repo's overrides apply the same from the main checkout and every worktree.
   *  Older entries may still be keyed by a checkout path until the next save
   *  folds them onto the identity (see `repoEntry` / `repoAutomationsFor`). */
  repos: Record<string, RepoOverride>;
}

export const EMPTY_AUTOMATIONS_V2: AutomationsConfigV2 = {
  schemaVersion: 2,
  lifecycles: {},
  repos: {},
};

/** Compatibility exports. Core callers use the fixed internal rule provider. */
export const LIFECYCLE_LABELS = rules.lifecycleLabels;
export const ACTION_LABELS = rules.actionLabels;
export const ALL_ACTION_IDS: ActionId[] = [...rules.actions];

/** Pure worktree-stable override lookup, with the existing legacy path fallback. */
export const repoEntry = rules.repoEntry;
/** Pure lifecycle eligibility after global + repo override; no execution authority. */
export const effectiveActions = rules.effectiveActions;
/** Whether any known stored rule is enabled; not an execution predicate. */
export const anyAutomationEnabled = rules.anyAutomationEnabled;
/** Exact existing include/exclude / commit vs PR branch matching. */
export const branchConditionsPass = rules.branchConditionsPass;
