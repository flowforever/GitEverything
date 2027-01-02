const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const phases = [
  "preparing",
  "running",
  "succeeded",
  "failed",
  "stopped",
  "unavailable",
] as const;
type RunPhase = (typeof phases)[number];
export type ProjectRunStatus = Readonly<{
  phase: RunPhase;
  output: string;
  truncated: boolean;
  exitCode: number | null;
}>;
export function decodeProjectRunStatus(
  value: unknown,
): ProjectRunStatus | null {
  if (
    !record(value) ||
    !phases.includes(value.phase as RunPhase) ||
    typeof value.output !== "string" ||
    value.output.length > 256 * 1024 ||
    typeof value.truncated !== "boolean" ||
    (value.exitCode !== null &&
      (!Number.isSafeInteger(value.exitCode) ||
        (value.exitCode as number) < -2147483648 ||
        (value.exitCode as number) > 2147483647))
  )
    return null;
  return {
    phase: value.phase as RunPhase,
    output: value.output,
    truncated: value.truncated,
    exitCode: value.exitCode as number | null,
  };
}

export type ProjectRunCapability = Readonly<{
  platformAvailable: boolean;
  available: boolean;
  toolchainLabel: string | null;
  manager: "npm" | "pnpm" | "yarn" | null;
}>;

export function decodeProjectRunCapability(
  value: unknown,
): ProjectRunCapability | null {
  if (
    !record(value) ||
    typeof value.platformAvailable !== "boolean" ||
    typeof value.available !== "boolean" ||
    (value.manager !== null &&
      value.manager !== "npm" &&
      value.manager !== "pnpm" &&
      value.manager !== "yarn") ||
    (value.toolchainLabel !== null &&
      (typeof value.toolchainLabel !== "string" ||
        value.toolchainLabel.length > 64)) ||
    (value.manager === null) !== (value.toolchainLabel === null) ||
    (value.available && (!value.platformAvailable || value.manager === null))
  )
    return null;
  if (
    value.manager !== null &&
    !(value.toolchainLabel as string).startsWith(value.manager + " ")
  )
    return null;
  return {
    platformAvailable: value.platformAvailable,
    available: value.available,
    toolchainLabel: value.toolchainLabel as string | null,
    manager: value.manager,
  };
}
