// Exact versioned Worker invocation contract. This release provides status
// only. An SDK object is data, never a native launch/consent capability.
const blockers = Object.freeze([
  "signed-deployment-unavailable",
  "native-owner-issuer-unavailable",
  "installed-executable-unavailable",
  "os-enforcement-unavailable",
  "hard-resource-limits-unavailable",
  "output-publication-unavailable",
]);
export const workerInvocationContract = Object.freeze({
  schemaVersion: 1,
  purpose: "immutable-head-transform",
  abi: "1.0.0",
  maxInputBytes: 65536,
  maxOutputBytes: 65536,
  maxWallMillis: 10000,
});
export const workerInvocationAvailabilityCommand =
  "preview_worker_invocation_availability";
const keys = Object.freeze([
  ...Object.keys(workerInvocationContract), "kind", "blockers",
].sort());
// Accept only plain JSON data, canonical strict field roster and the exact
// unavailable release. Do not convert unknown/ready/partial output into
// execution permission, and never return caller-supplied extra fields.
export function decodeWorkerInvocationAvailability(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype) return undefined;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(value).length !== keys.length ||
      Object.keys(descriptors).sort().join("\0") !== keys.join("\0") ||
      Object.values(descriptors).some(d => !Object.hasOwn(d, "value") || !d.enumerable)) return undefined;
  for (const [key, expected] of Object.entries(workerInvocationContract))
    if (descriptors[key].value !== expected) return undefined;
  if (descriptors.kind.value !== "unavailable") return undefined;
  const list = descriptors.blockers.value;
  if (!Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype ||
      list.length !== blockers.length || Reflect.ownKeys(list).length !== blockers.length + 1)
    return undefined;
  const fields = Object.getOwnPropertyDescriptors(list);
  for (let i = 0; i < blockers.length; i++)
    if (!fields[i] || !Object.hasOwn(fields[i], "value") || !fields[i].enumerable ||
        fields[i].value !== blockers[i]) return undefined;
  return Object.freeze({...workerInvocationContract, kind: "unavailable", blockers});
}
