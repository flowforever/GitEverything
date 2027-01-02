// Fixed compiled host catalog. Unknown/missing metadata never enables a native
// contribution. Browser-only fixtures can render their original pure features.
export const BUILTIN_CONTRIBUTIONS = Object.freeze({
  "ge.code-navigation.typescript": Object.freeze([
    "diff.goToDefinition",
    "diff.findReferences",
    "diff.peekSymbols",
  ] as const),
  "ge.repo-tasks": Object.freeze([
    "repo.tools.tasks",
    "app.palette.runTask",
  ] as const),
  "ge.project.node": Object.freeze(["project.node.discover"] as const),
  "ge.project.maven": Object.freeze(["project.maven.discover"] as const),
  "ge.project.gradle": Object.freeze(["project.gradle.discover"] as const),
  "ge.project.cargo": Object.freeze(["project.cargo.discover"] as const),
  "ge.project.python": Object.freeze(["project.python.discover"] as const),
  "ge.project.go": Object.freeze(["project.go.discover"] as const),
  "ge.project.dotnet": Object.freeze(["project.dotnet.discover"] as const),
  "ge.project.swift": Object.freeze(["project.swift.discover"] as const),
  "ge.project.composer": Object.freeze(["project.composer.discover"] as const),
  "ge.project.ruby": Object.freeze(["project.ruby.discover"] as const),
  "ge.project.cmake": Object.freeze(["project.cmake.discover"] as const),
  "ge.project.make": Object.freeze(["project.make.discover"] as const),
  "ge.repo-terminal": Object.freeze(["repo.terminal.interactive"] as const),
});
export type BuiltinId = keyof typeof BUILTIN_CONTRIBUTIONS;
export type BuiltinEntry = {
  id: BuiltinId;
  displayName: string;
  version: string;
  digest: string;
  source: "builtin";
  builtIn: true;
  enabled: boolean;
  epoch: number;
  capabilities: readonly string[];
};

export function builtinEntries(value: unknown): BuiltinEntry[] | null {
  if (
    !Array.isArray(value) ||
    value.length !== Object.keys(BUILTIN_CONTRIBUTIONS).length
  )
    return null;
  const ids = new Set<string>();
  let epoch: number | undefined;
  const result: BuiltinEntry[] = [];
  for (const row of value) {
    if (
      !row ||
      typeof row !== "object" ||
      !Object.hasOwn(BUILTIN_CONTRIBUTIONS, row.id) ||
      ids.has(row.id) ||
      typeof row.displayName !== "string" ||
      !row.displayName ||
      typeof row.version !== "string" ||
      !row.version ||
      typeof row.digest !== "string" ||
      !/^[0-9a-f]{64}$/.test(row.digest) ||
      row.source !== "builtin" ||
      row.builtIn !== true ||
      typeof row.enabled !== "boolean" ||
      !Number.isSafeInteger(row.epoch) ||
      row.epoch < 0 ||
      (epoch !== undefined && epoch !== row.epoch) ||
      !Array.isArray(row.capabilities)
    )
      return null;
    const id = row.id as BuiltinId;
    const expected = BUILTIN_CONTRIBUTIONS[id];
    if (
      row.capabilities.length !== expected.length ||
      expected.some((cap, index) => row.capabilities[index] !== cap)
    )
      return null;
    ids.add(id);
    epoch = row.epoch;
    result.push({
      id,
      displayName: row.displayName,
      version: row.version,
      digest: row.digest,
      source: "builtin",
      builtIn: true,
      enabled: row.enabled,
      epoch: row.epoch,
      capabilities: [...expected],
    });
  }
  return result;
}

export function builtinEnabled(value: unknown, id: BuiltinId): boolean {
  return (
    builtinEntries(value)?.find((entry) => entry.id === id)?.enabled === true
  );
}
