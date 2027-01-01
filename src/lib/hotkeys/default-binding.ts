import { isMac } from "./binding";
import {
  ACTIONS,
  type ActionId,
  defaultAliases,
  orderContextualCandidates,
  resolveDefaultBinding,
} from "./registry";

/** THE default for an action on this platform; every reader of a default goes
 *  through it (the `raw-default-binding-read` guard bans a member read). */
export function defaultBindingOf(action: {
  id: string;
  defaultBinding: string | null;
}): string | null {
  return resolveDefaultBinding(action, isMac);
}

/**
 * The binding every action answers to under `overrides`, on this platform: THE
 * one place an override is resolved against a default. An action's own
 * override wins (null = explicitly unbound); otherwise its default, except that
 * a default yields, reading as unassigned, when another current action's
 * non-null override holds the same chord. An override stored under an id that
 * is no current action shadows nothing.
 */
export function effectiveBindings(
  overrides: Readonly<Record<string, string | null>> | undefined,
): Map<ActionId, string | null> {
  const own = (id: string): string | null | undefined =>
    overrides !== undefined && Object.hasOwn(overrides, id)
      ? overrides[id]
      : undefined;
  const overridden = new Set<string>();
  for (const action of ACTIONS) {
    const override = own(action.id);
    if (typeof override === "string") overridden.add(override);
  }
  const map = new Map<ActionId, string | null>();
  for (const action of ACTIONS) {
    const override = own(action.id);
    if (override !== undefined) {
      map.set(action.id, override);
      continue;
    }
    const def = defaultBindingOf(action);
    // Old macOS settings recorded physical Control as "mod". An explicit
    // legacy claim continues owning that chord unless the user records a
    // separate Control-specific override; never silently reassign its key.
    const legacyControlClaim =
      isMac &&
      def?.startsWith("ctrl+") &&
      overridden.has(def.replace(/^ctrl/, "mod"));
    map.set(
      action.id,
      def !== null && (overridden.has(def) || legacyControlClaim) ? null : def,
    );
  }
  return map;
}

/** Effective aliases never outlive a custom or Unbound override. An explicit
 * binding can still steal an alias, just as it steals a primary default. */
export function effectiveAliases(
  overrides: Readonly<Record<string, string | null>> | undefined,
  action: ActionId,
): string[] {
  if (Object.hasOwn(overrides ?? {}, action)) return [];
  const claimed = new Set(
    ACTIONS.map((a) =>
      overrides && Object.hasOwn(overrides, a.id) ? overrides[a.id] : null,
    ).filter((v): v is string => typeof v === "string"),
  );
  return defaultAliases(action, isMac).filter((b) => !claimed.has(b));
}
export function bindingCandidates(
  overrides: Readonly<Record<string, string | null>> | undefined,
): Map<string, ActionId[]> {
  const map = new Map<string, ActionId[]>();
  for (const [id, binding] of effectiveBindings(overrides)) {
    for (const key of [binding, ...effectiveAliases(overrides, id)])
      if (key) map.set(key, [...new Set([...(map.get(key) ?? []), id])]);
  }
  for (const [key, ids] of map) map.set(key, orderContextualCandidates(ids));
  return map;
}
