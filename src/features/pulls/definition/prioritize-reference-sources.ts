// Prioritize projects declaring a dependency on the selected package. This is
// only a read order: undeclared and indirect references remain eligible and
// the worker still resolves every candidate semantically.
export function prioritizeReferenceSources(
  path: string,
  sources: readonly string[],
  files: Readonly<Record<string, string | null>>,
): string[] {
  const packages: {
    root: string;
    name: string;
    dependencies: Set<string>;
  }[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (
      !/(?:^|\/)package\.json$/.test(file) ||
      /(?:^|\/)node_modules\//.test(file) ||
      !text
    )
      continue;
    try {
      const value = JSON.parse(text);
      if (typeof value?.name !== "string") continue;
      const dependencies = new Set<string>();
      for (const field of [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
      ]) {
        const entries = value[field];
        if (entries && typeof entries === "object")
          for (const name of Object.keys(entries)) dependencies.add(name);
      }
      packages.push({
        root: file.slice(0, -"package.json".length),
        name: value.name,
        dependencies,
      });
    } catch {
      // The worker reports malformed/incomplete manifests separately.
    }
  }
  packages.sort((a, b) => b.root.length - a.root.length);
  const owner = (file: string) =>
    packages.find(({ root }) => file.startsWith(root));
  const selected = owner(path);
  if (!selected) return [...sources];
  const related = new Set([selected.name]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const pkg of packages) {
      if (
        !related.has(pkg.name) &&
        [...pkg.dependencies].some((name) => related.has(name))
      ) {
        related.add(pkg.name);
        changed = true;
      }
    }
  }
  const lanes = new Map<string, string[]>();
  const remainder: string[] = [];
  for (const source of sources) {
    const pkg = owner(source);
    if (!pkg || !related.has(pkg.name)) {
      remainder.push(source);
      continue;
    }
    const lane = lanes.get(pkg.root) ?? [];
    lane.push(source);
    lanes.set(pkg.root, lane);
  }
  // Round-robin avoids one large dependent project monopolizing the budget.
  const active = [...lanes.values()];
  const ordered: string[] = [];
  for (let i = 0; active.some((lane) => lane.length > i); i++)
    for (const lane of active) if (i < lane.length) ordered.push(lane[i]);
  return [...ordered, ...remainder];
}
