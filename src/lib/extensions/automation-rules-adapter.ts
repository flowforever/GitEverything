import { REVIEW_MODES } from "@/lib/ai/types";
import type {
  ActionConfig,
  ActionId,
  AutomationsConfigV2,
  BranchConditions,
  LifecycleEvent,
  RepoActionOverride,
  RepoOverride,
} from "@/lib/automations/types";
import { matchesGlob } from "@/lib/branch-rules/match";

export const AUTOMATION_RULES_ID = "ge.automation-rules" as const;
export const AUTOMATION_RULES_CONTRIBUTION = Object.freeze({
  id: AUTOMATION_RULES_ID,
  contributes: Object.freeze([
    "automation.lifecycle.grid",
    "automation.rule.eligibility",
  ] as const),
  authority: "host-owned-rule-data-only" as const,
});
export const RULE_LIFECYCLE_EVENTS = Object.freeze([
  "commit",
  "pr-open",
  "pr-sync",
] as const);
export const RULE_BRANCH_MATCH_MODES = Object.freeze([
  "head",
  "base",
  "either",
] as const);
const ACTIONS = Object.freeze([...REVIEW_MODES]);
const LIFECYCLE_LABELS: Readonly<Record<LifecycleEvent, string>> =
  Object.freeze({
    commit: "On commit",
    "pr-open": "On pull request opened",
    "pr-sync": "On new commits to a reviewed PR",
  });
const ACTION_LABELS: Readonly<Record<ActionId, string>> = Object.freeze({
  general: "AI code review",
  security: "AI security audit",
});
const LIFECYCLE_HELP: Readonly<Record<LifecycleEvent, string>> = Object.freeze({
  commit: "Runs after you commit on a branch that meets the conditions.",
  "pr-open": "Runs once when a pull request is opened.",
  "pr-sync":
    "Re-reviews a pull request when new commits arrive — only PRs already reviewed in that mode.",
});
const MATCH_LABELS: Readonly<Record<BranchConditions["match"], string>> =
  Object.freeze({
    head: "Source branch",
    base: "Target branch",
    either: "Either branch",
  });

function isLifecycle(value: unknown): value is LifecycleEvent {
  return RULE_LIFECYCLE_EVENTS.some((event) => event === value);
}
function isAction(value: unknown): value is ActionId {
  return ACTIONS.some((action) => action === value);
}
function own<T extends object, K extends keyof T>(
  value: T | undefined,
  key: K,
): T[K] | undefined {
  return value && Object.hasOwn(value, key) ? value[key] : undefined;
}
function knownConditions(value: unknown): value is BranchConditions {
  if (!value || typeof value !== "object") return false;
  const v = value as BranchConditions;
  return (
    Object.hasOwn(v, "match") &&
    Object.hasOwn(v, "include") &&
    Object.hasOwn(v, "exclude") &&
    RULE_BRANCH_MATCH_MODES.some((match) => match === v.match) &&
    Array.isArray(v.include) &&
    v.include.every((item) => typeof item === "string") &&
    Array.isArray(v.exclude) &&
    v.exclude.every((item) => typeof item === "string")
  );
}
type RulePatch = { enabled?: boolean; conditions?: BranchConditions };
/** Draft edits only, not a process command, runtime or trigger. */
function allowsPatch(
  lifecycle: unknown,
  action: unknown,
  patch: unknown,
): patch is RulePatch {
  if (
    !isLifecycle(lifecycle) ||
    !isAction(action) ||
    !patch ||
    typeof patch !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(patch))
  )
    return false;
  const row = patch as RulePatch,
    keys = Reflect.ownKeys(row);
  return (
    keys.length > 0 &&
    keys.every((key) => key === "enabled" || key === "conditions") &&
    (!Object.hasOwn(row, "enabled") || typeof row.enabled === "boolean") &&
    (!Object.hasOwn(row, "conditions") ||
      row.conditions === undefined ||
      knownConditions(row.conditions))
  );
}
function resolveCell(
  base: ActionConfig | undefined,
  override?: RepoActionOverride,
) {
  return {
    enabled:
      (own(override, "enabled") ?? own(base, "enabled") ?? false) === true,
    conditions: own(override, "conditions") ?? own(base, "conditions"),
    overridden: override !== undefined && override !== null,
  };
}
function repoEntry(
  config: AutomationsConfigV2,
  identity: string,
  repoPath: string,
): RepoOverride | undefined {
  return (
    own(config.repos, identity) ??
    (identity === repoPath ? undefined : own(config.repos, repoPath))
  );
}
function effectiveActions(
  config: AutomationsConfigV2,
  repo: RepoOverride | undefined,
  lifecycle: LifecycleEvent,
): { action: ActionId; conditions?: BranchConditions }[] {
  if (!isLifecycle(lifecycle)) return [];
  const global = own(config.lifecycles, lifecycle)?.actions,
    overrides = own(repo?.lifecycles, lifecycle);
  const result: { action: ActionId; conditions?: BranchConditions }[] = [];
  for (const action of ACTIONS) {
    const cell = resolveCell(own(global, action), own(overrides, action));
    if (!cell.enabled) continue;
    // Normalized Core conditions retain their original exact semantics;
    // invalid direct input cannot expand rule eligibility.
    if (cell.conditions !== undefined && !knownConditions(cell.conditions))
      continue;
    result.push({ action, conditions: cell.conditions });
  }
  return result;
}
function anyAutomationEnabled(config: AutomationsConfigV2): boolean {
  // Stored enabled cells, not effective-run authorization.
  for (const lifecycle of RULE_LIFECYCLE_EVENTS) {
    const global = own(config.lifecycles, lifecycle)?.actions;
    if (ACTIONS.some((action) => own(own(global, action), "enabled") === true))
      return true;
    for (const repo of Object.values(config.repos)) {
      const overrides = own(repo?.lifecycles, lifecycle);
      if (
        ACTIONS.some(
          (action) => own(own(overrides, action), "enabled") === true,
        )
      )
        return true;
    }
  }
  return false;
}
function branchConditionsPass(
  conditions: BranchConditions | undefined,
  event: {
    kind: LifecycleEvent;
    branch?: string;
    head?: string;
    base?: string;
  },
): boolean {
  if (!isLifecycle(event.kind)) return false;
  if (!conditions) return conditions === undefined;
  if (!knownConditions(conditions)) return false;
  const branches =
    event.kind === "commit"
      ? [event.branch ?? ""]
      : conditions.match === "head"
        ? [event.head ?? ""]
        : conditions.match === "base"
          ? [event.base ?? ""]
          : [event.head ?? "", event.base ?? ""];
  const matchesAny = (globs: string[]) =>
    globs.some((g) => {
      const glob = g.trim();
      return (
        glob !== "" && branches.some((b) => b !== "" && matchesGlob(glob, b))
      );
    });
  if (conditions.exclude.length > 0 && matchesAny(conditions.exclude))
    return false;
  if (conditions.include.length === 0) return true;
  return matchesAny(conditions.include);
}
const provider = Object.freeze({
  lifecycleEvents: RULE_LIFECYCLE_EVENTS,
  actions: ACTIONS,
  branchMatchModes: RULE_BRANCH_MATCH_MODES,
  lifecycleLabels: LIFECYCLE_LABELS,
  lifecycleHelp: LIFECYCLE_HELP,
  actionLabels: ACTION_LABELS,
  matchLabels: MATCH_LABELS,
  isLifecycle,
  isAction,
  allowsPatch,
  resolveCell,
  repoEntry,
  effectiveActions,
  anyAutomationEnabled,
  branchConditionsPass,
});
export const hostAutomationRules = Object.freeze({
  resolve(id: typeof AUTOMATION_RULES_ID) {
    if (id !== AUTOMATION_RULES_ID)
      throw new Error("Unsupported host automation contribution");
    return provider;
  },
});
