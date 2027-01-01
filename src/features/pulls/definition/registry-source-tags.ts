const PACKAGE_NAME = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/;
const VERSION =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

type NpmEntry = {
  name?: unknown;
  version?: unknown;
  resolved?: unknown;
  link?: unknown;
};

/** An exact registry version is only a hint for local tags, never provenance. */
export function lockedRegistryVersion(
  lockfile: string,
  name: string,
): string | null {
  if (!PACKAGE_NAME.test(name)) return null;
  try {
    const { packages } = JSON.parse(lockfile);
    if (!packages || typeof packages !== "object") return null;
    const suffix = `node_modules/${name}`;
    let version: string | null = null;
    for (const [path, entry] of Object.entries(packages)) {
      if (path !== suffix && !path.endsWith(`/${suffix}`)) continue;
      const data = entry as NpmEntry | null;
      if (
        !data ||
        data.link ||
        (data.name != null && data.name !== name) ||
        typeof data.version !== "string" ||
        data.version.length > 128 ||
        !VERSION.test(data.version) ||
        typeof data.resolved !== "string"
      )
        return null;
      const resolved = new URL(data.resolved);
      if (
        !["http:", "https:"].includes(resolved.protocol) ||
        !resolved.pathname.endsWith(".tgz") ||
        resolved.hash ||
        (version && version !== data.version)
      )
        return null;
      version = data.version;
    }
    return version;
  } catch {
    return null;
  }
}

export function registryVersionTagNames(
  name: string,
  version: string,
): string[] {
  if (
    !PACKAGE_NAME.test(name) ||
    version.length > 128 ||
    !VERSION.test(version)
  )
    return [];
  return [`${name}@${version}`, `v${version}`, version];
}

/** Yarn v1 lockfiles can supply a version hint for an explicitly selected
 * repository. Do not treat the version as provenance or query a registry.
 * Unsupported/ambiguous lock formats stay on manual source selection. */
export function lockedYarnVersion(
  lockfile: string,
  name: string,
): string | null {
  if (!PACKAGE_NAME.test(name) || !/^# yarn lockfile v1\s*$/m.test(lockfile))
    return null;
  const lines = lockfile.split(/\r?\n/);
  let wanted = false;
  let entry: { version?: string; resolved?: string } = {};
  let result: string | null = null;
  let resolved: string | null = null;
  function finish() {
    if (!wanted) return true;
    if (
      !entry.version ||
      entry.version.length > 128 ||
      !VERSION.test(entry.version) ||
      !entry.resolved
    )
      return false;
    try {
      const url = new URL(entry.resolved);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        !url.pathname.endsWith(".tgz") ||
        (url.hash && !/^#[0-9a-f]{40}$/i.test(url.hash)) ||
        (result !== null &&
          (result !== entry.version || resolved !== entry.resolved))
      )
        return false;
    } catch {
      return false;
    }
    result = entry.version;
    resolved = entry.resolved;
    return true;
  }
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      if (!finish()) return null;
      // Classic lockfile groups selectors with comma-space. Decode quoted
      // strings exactly; anything else needs explicit manual selection.
      const header =
        /^((?:"(?:[^"\\]|\\.)+"|[^":,\s]+)(?:, (?:"(?:[^"\\]|\\.)+"|[^":,\s]+))*):$/.exec(
          line,
        );
      if (!header) return null;
      const tokens = header[1].match(/"(?:[^"\\]|\\.)+"|[^",\s]+/g) ?? [];
      let selectors: string[];
      try {
        selectors = tokens.map((token) =>
          token.startsWith('"') ? JSON.parse(token) : token,
        );
      } catch {
        return null;
      }
      const matching = selectors.filter((selector) =>
        selector.startsWith(name + "@"),
      );
      wanted = matching.length > 0;
      if (
        wanted &&
        (matching.length !== selectors.length ||
          matching.some(
            (selector) =>
              !/^[0-9*^~<>=| .xX+-]+$/.test(selector.slice(name.length + 1)),
          ))
      )
        return null;
      entry = {};
    } else if (wanted) {
      const field = /^ {2}(version|resolved) "([^"\\]+)"$/.exec(line);
      if (field) {
        const key = field[1] as keyof typeof entry;
        if (entry[key] !== undefined) return null;
        entry[key] = field[2];
      } else if (/^ {2}(version|resolved)\b/.test(line)) return null;
    }
  }
  return finish() ? result : null;
}
