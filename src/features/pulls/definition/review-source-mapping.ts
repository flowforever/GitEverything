import ts from "typescript";
import { DEFINITION_FILE_RE, isSourceConfig } from "./review-definition-types";
import { bareWorkspacePackage } from "./review-workspace-resolution";

const ROOT = "/snapshot/";
const parent = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const isOutput = /(?:\.d\.[cm]?ts|\.[cm]?jsx?)$/i;
const isSource = /\.[cm]?tsx?$|\.[cm]?jsx?$/i;
const directory = (path: string) => path.replace(/\/$/, "") + "/";

/** JSON configuration is read as data from the immutable snapshot, never from
 * the machine. TypeScript resolves inherited options at their declaring path. */

type DirectoryEntries = { files: string[]; directories: string[] };
type MatchFiles = (
  path: string,
  extensions: readonly string[] | undefined,
  excludes: readonly string[] | undefined,
  includes: readonly string[] | undefined,
  caseSensitive: boolean,
  currentDirectory: string,
  depth: number | undefined,
  entries: (path: string) => DirectoryEntries,
  realpath: (path: string) => string,
) => string[];

export function createSourceMapping(
  paths: readonly string[],
  host: ts.ModuleResolutionHost,
  workspaceRoots: (name: string) => readonly string[],
) {
  const known = new Set(paths.map((path) => ROOT + path));
  const entries = new Map<string, DirectoryEntries>();
  const missingConfigPackages = new Set<string>();
  const outputCache = new Map<string, Map<string, string | null>>();
  const matchFiles = (ts as typeof ts & { matchFiles?: MatchFiles }).matchFiles;
  function entriesAt(path: string) {
    const dir = directory(path);
    let result = entries.get(dir);
    if (!result) {
      result = { files: [], directories: [] };
      entries.set(dir, result);
    }
    return result;
  }
  for (const path of known) {
    entriesAt(parent(path)).files.push(path.slice(parent(path).length));
    for (
      let dir = parent(path);
      dir.startsWith(ROOT);
      dir = parent(dir.slice(0, -1))
    ) {
      if (dir === ROOT) break;
      const containing = parent(dir.slice(0, -1));
      const name = dir.slice(containing.length, -1);
      const children = entriesAt(containing).directories;
      if (!children.includes(name)) children.push(name);
    }
  }
  // Aliases only for resolving tsconfig extends. Normal module resolution
  // still consults package exports/conditions via TypeScript.
  function configRead(path: string) {
    const text = host.readFile(path);
    if (!text || !isSourceConfig(path)) return text;
    const parsed = ts.parseConfigFileTextToJson(path, text);
    const value = parsed.config;
    if (parsed.error || !value || !value.extends) return text;
    const translate = (ref: unknown) => {
      if (typeof ref !== "string") return ref;
      const pkg = bareWorkspacePackage(ref);
      if (!pkg || ref.startsWith(".") || ref.startsWith("/")) return ref;
      const locations = workspaceRoots(pkg);
      if (locations.length === 1) {
        const base = locations[0];
        const suffix = ref.slice(pkg.length).replace(/^\//, "");
        let candidate = base + (suffix || "tsconfig.json");
        if (!suffix) {
          const manifest = host.readFile(base + "package.json");
          try {
            const entry = manifest && JSON.parse(manifest).tsconfig;
            if (typeof entry === "string")
              candidate = base + entry.replace(/^\.\//, "");
          } catch {
            /* retain the standard config entry */
          }
        }
        const exact = [
          candidate,
          candidate + ".json",
          candidate.replace(/\/$/, "") + "/tsconfig.json",
        ].find((file) => known.has(file));
        if (exact) return exact;
      }
      if (
        !known.has(ROOT + `node_modules/${pkg}/package.json`) &&
        locations.length === 0
      )
        missingConfigPackages.add(pkg);
      return ref;
    };
    const extended = Array.isArray(value.extends)
      ? value.extends.map(translate)
      : translate(value.extends);
    return JSON.stringify({ ...value, extends: extended });
  }
  const configHost: ts.ParseConfigHost = {
    ...host,
    readFile: configRead,
    useCaseSensitiveFileNames: true,
    readDirectory: (path, extensions, excludes, includes, depth) =>
      matchFiles?.(
        path,
        extensions,
        excludes,
        includes,
        true,
        ROOT,
        depth,
        entriesAt,
        (file) => file,
      ) ?? [],
  };
  function parseConfig(path: string, defaults?: ts.CompilerOptions) {
    const text = configRead(path);
    if (text === undefined) return undefined;
    const parsed = ts.parseConfigFileTextToJson(path, text);
    if (parsed.error) return undefined;
    return ts.parseJsonConfigFileContent(
      parsed.config,
      configHost,
      parent(path),
      defaults,
      path,
    );
  }
  // A declaration-only child can specify its complete source/output layout
  // without its shared build-config package. This is a navigation fallback,
  // not a claim that the missing parent was resolved or a build would succeed.
  // Do not infer inclusion from an inherited/missing include or exclude.
  function explicitDeclarationLayout(path: string) {
    const text = host.readFile(path);
    if (text === undefined) return undefined;
    const parsed = ts.parseConfigFileTextToJson(path, text);
    const own = parsed.config;
    if (parsed.error || !own || typeof own.extends !== "string")
      return undefined;
    const pkg = bareWorkspacePackage(own.extends);
    if (
      !pkg ||
      own.extends.startsWith(".") ||
      own.extends.startsWith("/") ||
      workspaceRoots(pkg).length !== 0 ||
      known.has(ROOT + `node_modules/${pkg}/package.json`) ||
      !missingConfigPackages.has(pkg)
    )
      return undefined;
    const options = own.compilerOptions;
    if (
      !options ||
      typeof options.rootDir !== "string" ||
      typeof options.declarationDir !== "string" ||
      options.declaration !== true ||
      options.emitDeclarationOnly !== true ||
      (!Array.isArray(own.files) &&
        (!Array.isArray(own.include) || !Array.isArray(own.exclude)))
    )
      return undefined;
    const { extends: _missingParent, ...local } = own;
    return ts.parseJsonConfigFileContent(
      local,
      configHost,
      parent(path),
      undefined,
      path,
    );
  }
  function packageRoot(path: string) {
    for (
      let dir = parent(path);
      dir.startsWith(ROOT);
      dir = parent(dir.slice(0, -1))
    ) {
      if (known.has(dir + "package.json")) return dir;
      if (dir === ROOT) break;
    }
    return undefined;
  }
  function outputs(root: string) {
    const prior = outputCache.get(root);
    if (prior) return prior;
    const map = new Map<string, string | null>();
    outputCache.set(root, map);
    const config = root + "tsconfig.json";
    const visited = new Set<string>();
    function visit(path: string) {
      if (
        visited.has(path) ||
        visited.size >= 32 ||
        !path.startsWith(root) ||
        !known.has(path)
      )
        return;
      visited.add(path);
      let settings = parseConfig(path);
      if (!settings) return;
      if (settings.errors.some((error) => error.code !== 18003)) {
        settings = explicitDeclarationLayout(path);
        if (!settings || settings.errors.some((error) => error.code !== 18003))
          return;
      }
      for (const reference of settings.projectReferences ?? []) {
        const ref = reference.path;
        visit(known.has(ref) ? ref : directory(ref) + "tsconfig.json");
      }
      if (
        !matchFiles ||
        settings.options.noEmit ||
        settings.options.outFile ||
        !(
          settings.options.rootDir ||
          settings.options.outDir ||
          settings.options.declarationDir
        )
      )
        return;
      for (const source of settings.fileNames) {
        if (
          !source.startsWith(root) ||
          source.slice(root.length).includes("/node_modules/") ||
          !isSource.test(source) ||
          /\.d\.[cm]?ts$/i.test(source) ||
          !known.has(source)
        )
          continue;
        // The actual compiler determines emitted extensions, directory and
        // declaration-only behavior. No emit or build is performed.
        let names: readonly string[];
        try {
          names = ts.getOutputFileNames(settings, source, false);
        } catch {
          continue;
        }
        for (const name of names) {
          if (name === source || !name.startsWith(root) || !isOutput.test(name))
            continue;
          const previous = map.get(name);
          map.set(
            name,
            previous === undefined || previous === source ? source : null,
          );
        }
      }
    }
    if (known.has(config)) visit(config);
    else {
      // No TS project config: only infer a missing package output from a
      // unique, same-relative-path source in the conventional src directory.
      // TypeScript must still resolve the public entry/export to this path.
      for (const source of known) {
        if (
          !source.startsWith(root + "src/") ||
          !DEFINITION_FILE_RE.test(source) ||
          /\.d\.[cm]?ts$/i.test(source)
        )
          continue;
        const relative = source.slice((root + "src/").length);
        const stem = relative.replace(/\.[cm]?[jt]sx?$/i, "");
        const extensions = /\.[cm][jt]s$/i.test(relative)
          ? [
              relative.endsWith("mts") || relative.endsWith("mjs")
                ? ".mjs"
                : ".cjs",
              relative.endsWith("mts") || relative.endsWith("mjs")
                ? ".d.mts"
                : ".d.cts",
            ]
          : [".js", ".d.ts"];
        for (const dir of ["es", "lib", "dist"])
          for (const extension of extensions) {
            const target = root + dir + "/" + stem + extension;
            const previous = map.get(target);
            map.set(
              target,
              previous === undefined || previous === source ? source : null,
            );
          }
      }
    }
    // A package-level source entry is explicit intent, unlike a guessed
    // subpath. Respect exports (which define their own conditional entries).
    try {
      const manifest = JSON.parse(
        host.readFile(root + "package.json") ?? "null",
      );
      const source =
        typeof manifest?.source === "string"
          ? root + manifest.source.replace(/^\.\//, "")
          : "";
      if (
        !manifest?.exports &&
        source &&
        known.has(source) &&
        DEFINITION_FILE_RE.test(source)
      ) {
        for (const entry of [
          manifest.types,
          manifest.typings,
          manifest.main,
          manifest.module,
        ]) {
          if (typeof entry === "string") {
            const target = root + entry.replace(/^\.\//, "");
            if (isOutput.test(target)) map.set(target, source);
          }
        }
      }
    } catch {
      /* invalid metadata cannot establish an entry */
    }
    return map;
  }
  function sourceFor(path: string) {
    // Never replace a real checked-in output (including unreadable blobs).
    if (known.has(path) || !isOutput.test(path)) return undefined;
    const root = packageRoot(path);
    if (!root) return undefined;
    return outputs(root).get(path) ?? undefined;
  }
  const resolutionHost: ts.ModuleResolutionHost = {
    ...host,
    fileExists: (path) => host.fileExists(path) || !!sourceFor(path),
    directoryExists: (path) => {
      if (host.directoryExists?.(path)) return true;
      const root = packageRoot(directory(path));
      if (!root) return false;
      return [...outputs(root)].some(
        ([output, source]) => !!source && output.startsWith(directory(path)),
      );
    },
  };
  function redirect(result: ts.ResolvedModuleWithFailedLookupLocations) {
    const module = result.resolvedModule;
    const source = module && sourceFor(module.resolvedFileName);
    if (!module || !source) return result;
    const extension = source.endsWith(".mts")
      ? ts.Extension.Mts
      : source.endsWith(".cts")
        ? ts.Extension.Cts
        : source.endsWith(".tsx")
          ? ts.Extension.Tsx
          : source.endsWith(".jsx")
            ? ts.Extension.Jsx
            : source.endsWith(".mjs")
              ? ts.Extension.Mjs
              : source.endsWith(".cjs")
                ? ts.Extension.Cjs
                : source.endsWith(".js")
                  ? ts.Extension.Js
                  : ts.Extension.Ts;
    return {
      ...result,
      resolvedModule: { ...module, resolvedFileName: source, extension },
    };
  }
  return {
    host: resolutionHost,
    parseConfig,
    redirect,
    sourceFor,
    missingConfigPackages,
  };
}
