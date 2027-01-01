import { MAX_DEFINITION_WORKSPACE_MANIFESTS } from "./definition/review-definition-types";

export type ImportResolutionLimit =
  | "manifest_limit"
  | "file_limit"
  | "char_limit"
  | "workspace_package_unavailable"
  | "external_source_unavailable";

export interface PrImportResolutionOptions {
  sourcePath: string;
  specifier: string;
  paths: ReadonlySet<string>;
  readText: (path: string) => Promise<string | null>;
  onLimit?: (reason: ImportResolutionLimit) => void;
  onExternalPackage?: (packageName: string) => void;
}

const MAX_READS = MAX_DEFINITION_WORKSPACE_MANIFESTS + 32;
const MAX_METADATA_CHARS = 1_500_000;
const MAX_CONFIG_DEPTH = 8;
const MAX_PACKAGE_MANIFESTS = MAX_DEFINITION_WORKSPACE_MANIFESTS;
const MAX_JSON_CHARS = 256_000;
const EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".vue",
  ".json",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".styl",
];
const BUILTINS = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "inspector",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "sqlite",
  "stream",
  "string_decoder",
  "test",
  "timers",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
]);
type JsonObject = Record<string, unknown>;
type Config = {
  baseUrl?: string;
  aliases?: { origin: string; entries: [string, string[]][] };
};

function object(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function excludedPath(path: string): boolean {
  return path
    .split("/")
    .some((part) => part === "node_modules" || part === ".git");
}

/** Git paths use forward slashes; normalization never leaves the snapshot root. */
function normalize(path: string): string | null {
  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    /^[\w+.-]+:/.test(path)
  )
    return null;
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

const directory = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));
const join = (base: string, path: string) =>
  path.startsWith("/") || /^[\w+.-]+:/.test(path)
    ? null
    : normalize(base ? `${base}/${path}` : path);

/** Two lexical passes preserve quoted URLs, escaped quotes, and comma characters. */
function parseJsonc(text: string): JsonObject | null {
  if (text.length > MAX_JSON_CHARS) return null;
  let clean = "";
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      clean += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') {
      quoted = true;
      clean += char;
    } else if (char === "/" && text[index + 1] === "/") {
      while (index + 1 < text.length && text[index + 1] !== "\n") index++;
      clean += " ";
    } else if (char === "/" && text[index + 1] === "*") {
      const end = text.indexOf("*/", index + 2);
      if (end === -1) return null;
      index = end + 1;
      clean += " ";
    } else clean += char;
  }
  let strict = "";
  quoted = false;
  escaped = false;
  for (let index = 0; index < clean.length; index++) {
    const char = clean[index];
    if (!quoted && char === ",") {
      let next = index + 1;
      while (/\s/.test(clean[next] ?? "") && next < clean.length) next++;
      if (clean[next] === "}" || clean[next] === "]") continue;
    }
    strict += char;
    if (quoted && escaped) escaped = false;
    else if (quoted && char === "\\") escaped = true;
    else if (char === '"') quoted = !quoted;
  }
  try {
    return object(JSON.parse(strict.replace(/^\uFEFF/, "")));
  } catch {
    return null;
  }
}

function matchPattern(pattern: string, value: string): string | null {
  const star = pattern.indexOf("*");
  if (star === -1) return pattern === value ? "" : null;
  if (pattern.indexOf("*", star + 1) !== -1) return null;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  return value.startsWith(prefix) &&
    value.endsWith(suffix) &&
    value.length >= prefix.length + suffix.length
    ? value.slice(prefix.length, value.length - suffix.length)
    : null;
}

function specificity(a: string, b: string): number {
  const first = a.indexOf("*");
  const second = b.indexOf("*");
  if (first === -1 || second === -1)
    return Number(second === -1) - Number(first === -1);
  return second - first || b.length - a.length;
}

function workspaceGlob(pattern: string, value: string): boolean {
  let expression = "^";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    if (char === "*" && pattern[index + 1] === "*") {
      expression += ".*";
      index++;
    } else if (char === "*") expression += "[^/]*";
    else if (char === "?") expression += "[^/]";
    else expression += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`${expression}$`).test(value);
}

export async function resolvePrImport({
  sourcePath,
  specifier,
  paths,
  readText,
  onLimit,
  onExternalPackage,
}: PrImportResolutionOptions): Promise<string | null> {
  const source = normalize(sourcePath);
  if (
    !source ||
    !specifier ||
    specifier.includes("\\") ||
    specifier.includes("\0") ||
    /^[\w+.-]+:/.test(specifier) ||
    specifier.startsWith("//")
  )
    return null;

  function resolvePath(path: string | null): string | null {
    if (path === null || excludedPath(path)) return null;
    if (paths.has(path)) return path;
    const substitution = path.match(/\.(js|mjs|cjs)$/);
    if (substitution) {
      const variants =
        substitution[1] === "mjs"
          ? [".mts", ".d.mts"]
          : substitution[1] === "cjs"
            ? [".cts", ".d.cts"]
            : [".ts", ".tsx", ".d.ts"];
      for (const extension of variants) {
        const candidate = path.slice(0, -substitution[0].length) + extension;
        if (paths.has(candidate)) return candidate;
      }
    }
    if (EXTENSIONS.some((extension) => path.endsWith(extension))) return null;
    if (path)
      for (const extension of EXTENSIONS) {
        if (paths.has(path + extension)) return path + extension;
      }
    for (const extension of EXTENSIONS) {
      const index = `${path ? `${path}/` : ""}index${extension}`;
      if (paths.has(index)) return index;
    }
    return null;
  }

  if (specifier.startsWith("./") || specifier.startsWith("../"))
    return resolvePath(join(directory(source), specifier));
  if (specifier.startsWith("/"))
    return resolvePath(normalize(specifier.slice(1)));
  const segments = specifier.split("/");
  const scoped = specifier.startsWith("@");
  const packageName = segments.slice(0, scoped ? 2 : 1).join("/");
  if (BUILTINS.has(packageName)) return null;

  let reads = 0;
  let metadataChars = 0;
  const metadata = new Map<string, string>();
  const jsonCache = new Map<string, Promise<JsonObject | null>>();
  function readJson(path: string): Promise<JsonObject | null> {
    const cached = jsonCache.get(path);
    if (cached) return cached;
    if (!paths.has(path) || excludedPath(path)) return Promise.resolve(null);
    if (reads >= MAX_READS) {
      onLimit?.("file_limit");
      return Promise.resolve(null);
    }
    reads++;
    const pending = (async () => {
      try {
        const text = await readText(path);
        if (text === null) return null;
        if (
          text.length > MAX_JSON_CHARS ||
          metadataChars + text.length > MAX_METADATA_CHARS
        ) {
          onLimit?.("char_limit");
          return null;
        }
        metadataChars += text.length;
        metadata.set(path, text);
        return parseJsonc(text);
      } catch {
        return null;
      }
    })();
    jsonCache.set(path, pending);
    return pending;
  }

  type PackageEntry = { path: string; body: JsonObject };
  let catalogPromise: Promise<Map<string, PackageEntry[]> | null> | undefined;
  function catalog() {
    catalogPromise ??= (async () => {
      const root = await readJson("package.json");
      const workspaces = root?.workspaces;
      const declared = Array.isArray(workspaces)
        ? workspaces
        : object(workspaces)?.packages;
      const patterns = Array.isArray(declared)
        ? declared
            .filter((entry): entry is string => typeof entry === "string")
            .slice(0, 64)
        : null;
      const manifests = [...paths]
        .filter((path) => {
          if (path !== "package.json" && !path.endsWith("/package.json"))
            return false;
          if (excludedPath(path)) return false;
          if (!patterns || path === "package.json") return true;
          const dir = directory(path);
          return (
            patterns.some(
              (pattern) =>
                !pattern.startsWith("!") && workspaceGlob(pattern, dir),
            ) &&
            !patterns.some(
              (pattern) =>
                pattern.startsWith("!") && workspaceGlob(pattern.slice(1), dir),
            )
          );
        })
        .sort();
      if (manifests.length > MAX_PACKAGE_MANIFESTS) {
        onLimit?.("manifest_limit");
        return null;
      }
      if (
        manifests.length >
        MAX_READS - reads + Number(jsonCache.has("package.json"))
      ) {
        onLimit?.("file_limit");
        return null;
      }
      const result = new Map<string, PackageEntry[]>();
      for (let index = 0; index < manifests.length; index += 8) {
        const batch = manifests.slice(index, index + 8);
        const bodies = await Promise.all(batch.map(readJson));
        for (let offset = 0; offset < batch.length; offset++) {
          const body = bodies[offset];
          if (!body) {
            onLimit?.("workspace_package_unavailable");
            return null;
          }
          if (typeof body.name !== "string") continue;
          const entries = result.get(body.name) ?? [];
          entries.push({ path: batch[offset], body });
          result.set(body.name, entries);
        }
      }
      return result;
    })();
    return catalogPromise;
  }

  async function configTarget(
    origin: string,
    ref: string,
  ): Promise<string | undefined> {
    let target: string | null = null;
    if (ref.startsWith(".")) target = join(origin, ref);
    else if (!ref.startsWith("/")) {
      const match = /^(@[^/]+\/[^/]+|[^@./][^/]*)(?:\/(.*))?$/.exec(ref);
      if (match) {
        const entries = (await catalog())?.get(match[1]);
        if (entries?.length === 1) {
          const root = directory(entries[0].path);
          const entry =
            match[2] ||
            (typeof entries[0].body.tsconfig === "string"
              ? entries[0].body.tsconfig
              : "tsconfig.json");
          target = join(root, entry);
          if (target !== null && root && !target.startsWith(`${root}/`))
            target = null;
        }
      }
    }
    return target === null
      ? undefined
      : [target, `${target}.json`, `${target}/tsconfig.json`].find(
          (candidate) => paths.has(candidate) && !excludedPath(candidate),
        );
  }

  async function config(
    path: string,
    depth = 0,
    seen = new Set<string>(),
  ): Promise<Config> {
    if (depth >= MAX_CONFIG_DEPTH || seen.has(path)) return {};
    const body = await readJson(path);
    if (!body) return {};
    const branch = new Set(seen).add(path);
    const origin = directory(path);
    let inherited: Config = {};
    for (const ref of (Array.isArray(body.extends)
      ? body.extends
      : [body.extends]
    ).slice(0, MAX_CONFIG_DEPTH)) {
      if (typeof ref !== "string") continue;
      const found = await configTarget(origin, ref);
      if (found)
        inherited = {
          ...inherited,
          ...(await config(found, depth + 1, branch)),
        };
    }
    const options = object(body.compilerOptions);
    if (!options) return inherited;
    const result = { ...inherited };
    if (typeof options.baseUrl === "string") {
      const base = join(origin, options.baseUrl);
      if (base !== null) result.baseUrl = base;
    }
    const aliases = object(options.paths);
    if (aliases)
      result.aliases = {
        origin,
        entries: Object.entries(aliases)
          .slice(0, 128)
          .flatMap(([pattern, targets]) =>
            Array.isArray(targets)
              ? [
                  [
                    pattern,
                    targets
                      .filter(
                        (target): target is string =>
                          typeof target === "string",
                      )
                      .slice(0, 16),
                  ] as [string, string[]],
                ]
              : [],
          ),
      };
    return result;
  }

  for (let dir = directory(source); ; dir = directory(dir)) {
    const primary = ["tsconfig.json", "jsconfig.json"]
      .map((name) => (dir ? `${dir}/${name}` : name))
      .find((path) => paths.has(path));
    const app = dir ? `${dir}/tsconfig.app.json` : "tsconfig.app.json";
    if (primary || paths.has(app)) {
      for (const path of [primary, paths.has(app) ? app : undefined]) {
        if (!path) continue;
        const settings = await config(path);
        const alias = settings.aliases?.entries
          .filter(([pattern]) => matchPattern(pattern, specifier) !== null)
          .sort(([a], [b]) => specificity(a, b))[0];
        if (alias) {
          const captured = matchPattern(alias[0], specifier) ?? "";
          for (const target of alias[1]) {
            const substituted = target.replace("*", captured);
            if (substituted.startsWith("/") || /^[\w+.-]+:/.test(substituted))
              continue;
            const resolved = resolvePath(
              join(
                settings.baseUrl ?? settings.aliases?.origin ?? "",
                substituted,
              ),
            );
            if (resolved) return resolved;
          }
        }
        if (settings.baseUrl !== undefined) {
          const resolved = resolvePath(join(settings.baseUrl, specifier));
          if (resolved) return resolved;
        }
      }
      break;
    }
    if (dir === "") break;
  }

  if (scoped && (segments.length < 2 || segments[0].length < 2 || !segments[1]))
    return null;
  const workspace = await catalog();
  const matches = workspace?.get(packageName);
  if (!workspace || matches?.length !== 1) {
    if (matches && matches.length > 1)
      onLimit?.("workspace_package_unavailable");
    else if (
      workspace &&
      !matches &&
      /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/.test(packageName)
    )
      onExternalPackage?.(packageName);
    return null;
  }
  const verifiedWorkspace = workspace;
  const manifest = matches[0];
  const packageRoot = directory(manifest.path);
  const subpath = segments.slice(scoped ? 2 : 1).join("/");
  if (subpath.split("/").some((part) => part === ".." || part === "."))
    return null;
  // Reuse the same snapshot-only TypeScript output-to-source mapper used
  // by Go to Definition and Find References. Only config metadata is fetched;
  // the source listing proves project membership without loading its bodies.
  const rootPrefix = "/snapshot/";
  let tracked: string[] | undefined;
  const dirs = new Set<string>();
  let mapper:
    | ReturnType<
        typeof import("./definition/review-source-mapping").createSourceMapping
      >
    | undefined;
  let wanted = new Set<string>();
  async function mapping() {
    const { createSourceMapping } = await import(
      "./definition/review-source-mapping"
    );
    wanted = new Set();
    if (!tracked) {
      tracked = [...paths].filter((path) => !excludedPath(path));
      for (const path of tracked)
        for (let parent = directory(path); ; parent = directory(parent)) {
          dirs.add(rootPrefix + parent);
          if (!parent) break;
        }
    }
    return createSourceMapping(
      tracked,
      {
        fileExists: (path) =>
          path.startsWith(rootPrefix) &&
          paths.has(path.slice(rootPrefix.length)) &&
          !excludedPath(path),
        directoryExists: (path) =>
          path === "/snapshot" ||
          dirs.has(path.replace(/\/$/, "")) ||
          dirs.has(path),
        readFile: (path) => {
          if (!path.startsWith(rootPrefix)) return undefined;
          const relative = path.slice(rootPrefix.length);
          if (
            relative.endsWith(".json") &&
            paths.has(relative) &&
            !excludedPath(relative) &&
            !jsonCache.has(relative)
          )
            wanted.add(relative);
          return metadata.get(relative);
        },
        useCaseSensitiveFileNames: () => true,
      },
      (name) =>
        (verifiedWorkspace.get(name) ?? []).map(
          ({ path }) =>
            rootPrefix + (directory(path) ? `${directory(path)}/` : ""),
        ),
    );
  }
  async function packagePath(path: string | null): Promise<string | null> {
    if (
      path === null ||
      excludedPath(path) ||
      (packageRoot &&
        path !== packageRoot &&
        !path.startsWith(`${packageRoot}/`))
    )
      return null;
    const direct = resolvePath(path);
    if (direct) return direct;
    for (let round = 0; round <= MAX_CONFIG_DEPTH; round++) {
      mapper ??= await mapping();
      const emittedJs = path.match(/\.([cm]?)js$/);
      const outputPaths = emittedJs
        ? [path, path.replace(/\.[cm]?js$/, `.d.${emittedJs[1]}ts`)]
        : EXTENSIONS.some((extension) => path.endsWith(extension)) ||
            /\.d\.[cm]?ts$/.test(path)
          ? [path]
          : [path, `${path}/index`].flatMap((stem) =>
              [".js", ".mjs", ".cjs", ".d.ts", ".d.mts", ".d.cts"].map(
                (extension) => stem + extension,
              ),
            );
      const sources = [
        ...new Set(
          outputPaths
            .map((output) => mapper?.sourceFor(rootPrefix + output))
            .filter((source): source is string => !!source),
        ),
      ];
      if (wanted.size) {
        await Promise.all(
          [...wanted].slice(0, Math.max(0, MAX_READS - reads)).map(readJson),
        );
        if (
          reads >= MAX_READS &&
          [...wanted].some((name) => !jsonCache.has(name))
        ) {
          onLimit?.("file_limit");
          return null;
        }
        mapper = undefined;
        continue;
      }
      if (sources.length !== 1 || !sources[0].startsWith(rootPrefix)) {
        if (mapper.missingConfigPackages.size)
          onLimit?.("external_source_unavailable");
        return null;
      }
      return sources[0].slice(rootPrefix.length);
    }
    return null;
  }
  const entry = (value: unknown) =>
    typeof value === "string" &&
    !value.startsWith("/") &&
    !/^[\w+.-]+:/.test(value)
      ? packagePath(join(packageRoot, value))
      : Promise.resolve(null);
  if (!subpath) {
    const sourceEntry = await entry(manifest.body.source);
    if (sourceEntry) return sourceEntry;
  }

  async function exportTarget(
    value: unknown,
    captured: string,
    depth = 0,
  ): Promise<string | null> {
    if (depth >= MAX_CONFIG_DEPTH) return null;
    if (typeof value === "string") {
      if (!value.startsWith("./")) return null;
      return packagePath(join(packageRoot, value.replace("*", captured)));
    }
    if (Array.isArray(value)) {
      for (const candidate of value.slice(0, 16)) {
        const target = await exportTarget(candidate, captured, depth + 1);
        if (target) return target;
      }
    } else {
      const conditions = object(value);
      if (conditions)
        for (const condition of [
          "source",
          "development",
          "import",
          "module",
          "browser",
          "default",
          "require",
          "types",
        ]) {
          const target = await exportTarget(
            conditions[condition],
            captured,
            depth + 1,
          );
          if (target) return target;
        }
    }
    return null;
  }

  if (Object.hasOwn(manifest.body, "exports")) {
    const exports = manifest.body.exports;
    const mapping = object(exports);
    if (mapping && Object.keys(mapping).some((key) => key.startsWith("."))) {
      const name = subpath ? `./${subpath}` : ".";
      const pattern = Object.keys(mapping)
        .filter((key) => matchPattern(key, name) !== null)
        .sort(specificity)[0];
      return pattern
        ? exportTarget(mapping[pattern], matchPattern(pattern, name) ?? "")
        : null;
    }
    return subpath ? null : exportTarget(exports, "");
  }
  if (subpath) return packagePath(join(packageRoot, subpath));
  return (
    (await entry(manifest.body.module)) ??
    (await entry(manifest.body.main)) ??
    (await entry(manifest.body.types)) ??
    (await entry(manifest.body.typings)) ??
    resolvePath(join(packageRoot, "index"))
  );
}
