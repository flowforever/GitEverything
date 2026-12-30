export const PLUGIN_API_VERSION = "1.0.0";
export const MANIFEST_LIMIT_BYTES = 128 * 1024;
export const SCHEMA_VERSION = 1;
export const HARNESS_DESCRIPTOR_SCHEMA_VERSION = 2;

export const CAPABILITIES = Object.freeze([
  "ui.contribute",
  "command.register",
  "snapshot.read",
  "diff.read",
  "worktree.read",
  "repo.crossRead",
  "forge.read",
  "checks.read",
  "draft.create",
  "findings.createDraft",
  "forge.comment",
  "forge.approve",
  "forge.merge",
  "git.stage",
  "git.commit",
  "git.destructive",
  "ai.run",
  "ai.sendContext",
  "http.request",
  "process.launch",
  "native.adapter",
  "background.events",
  "notification",
  "storage.own"
]);

const versionPattern = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
export function parseVersion(value) {
  if (typeof value !== "string" || value.length > 64 || !versionPattern.test(value) || /\s/u.test(value)) return null;
  const parts = value.split(".").map(Number);
  return parts.every(n => Number.isSafeInteger(n) && n <= 0xffffffff) ? parts : null;
}
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
export function versionSatisfies(version, range) {
  const p = parseVersion(version);
  if (!p || typeof range !== "string" || range.length > 64) return false;
  if (range.startsWith("^")) {
    const min = parseVersion(range.slice(1));
    if (!min) return false;
    const upper = min[0] ? [min[0]+1,0,0] : min[1] ? [0,min[1]+1,0] : [0,0,min[2]+1];
    return upper.every(n => Number.isSafeInteger(n) && n <= 0xffffffff) && compare(p,min) >= 0 && compare(p,upper) < 0;
  }
  const interval = /^>=(\S+) <(\S+)$/.exec(range);
  if (interval) {
    const lo = parseVersion(interval[1]), hi = parseVersion(interval[2]);
    return !!lo && !!hi && compare(lo,hi)<0 && compare(p,lo)>=0 && compare(p,hi)<0;
  }
  const exact = parseVersion(range);
  return !!exact && compare(p,exact) === 0;
}
