import ts from "typescript";
import { resolveReviewDefinition } from "./review-definition-engine";
import {
  DEFINITION_FILE_RE,
  isSourceConfig,
  type ReviewDefinitionInput,
  type ReviewDefinitionTarget,
} from "./review-definition-types";
import { createSourceMapping } from "./review-source-mapping";

import {
  bareWorkspacePackage,
  isWorkspaceManifest,
  resolveWorkspaceModule,
} from "./review-workspace-resolution";

const ROOT = "/snapshot/";
const CONFIG = /(?:^|\/)(?:ts|js)config\.json$/;
const PACKAGE = /(?:^|\/)package\.json$/;
const parent = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

export type ReviewReferenceResult = {
  targets: ReviewDefinitionTarget[];
  partial: boolean;
  resolved: boolean;
  read?: string[];
  missingConfigPackages?: string[];
};

export function resolveReviewReferences(
  input: ReviewDefinitionInput,
): ReviewReferenceResult {
  const snapshot = new Map(
    Object.entries(input.files)
      .filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      )
      .map(([path, text]) => [ROOT + path, text]),
  );
  const selected = ROOT + input.path;
  const text = snapshot.get(selected);
  const targets = new Map<string, ReviewDefinitionTarget>();
  let partial = input.paths.some(
    (path) =>
      (DEFINITION_FILE_RE.test(path) ||
        CONFIG.test(path) ||
        PACKAGE.test(path)) &&
      !snapshot.has(ROOT + path),
  );
  const empty = () => ({ targets: [], partial, resolved: false });
  if (text === undefined || !DEFINITION_FILE_RE.test(input.path))
    return empty();
  const source = ts.createSourceFile(selected, text, ts.ScriptTarget.Latest);
  const starts = source.getLineStarts();
  const start = starts[input.line - 1];
  const line = text
    .slice(start, starts[input.line] ?? text.length)
    .replace(/\r?\n$/, "");
  if (
    start === undefined ||
    input.column < 0 ||
    input.column >= line.length ||
    input.lineText !== line
  )
    return empty();

  const dirs = new Set(["/", "/snapshot"]);
  const packages = new Map<string, string[]>();
  for (const [path, value] of snapshot) {
    for (let dir = parent(path); dir !== "/"; dir = parent(dir.slice(0, -1)))
      dirs.add(dir.slice(0, -1));
    if (!isWorkspaceManifest(path)) continue;
    try {
      const manifest = JSON.parse(value);
      if (typeof manifest?.name === "string") {
        const roots = packages.get(manifest.name) ?? [];
        roots.push(parent(path));
        packages.set(manifest.name, roots);
      }
    } catch {
      partial = true;
    }
  }
  const requestedConfigs = new Set<string>();
  const knownPaths = new Set(input.paths.map((path) => ROOT + path));
  const host = {
    fileExists: (path: string) => snapshot.has(path),
    readFile: (path: string) => {
      if (
        isSourceConfig(path) &&
        knownPaths.has(path) &&
        !Object.hasOwn(input.files, path.slice(ROOT.length))
      )
        requestedConfigs.add(path.slice(ROOT.length));
      return snapshot.get(path);
    },
    directoryExists: (path: string) => dirs.has(path.replace(/\/$/, "") || "/"),
    useCaseSensitiveFileNames: () => true,
  };
  const mapping = createSourceMapping(
    input.paths,
    { ...host, fileExists: (path) => knownPaths.has(path) },
    (name) => packages.get(name) ?? [],
  );
  const groups = new Map<string, string[]>();
  const configFor = (path: string) => {
    for (let dir = parent(path); dir !== "/"; dir = parent(dir.slice(0, -1))) {
      for (const name of ["tsconfig.json", "jsconfig.json"]) {
        const candidate = dir + name;
        if (snapshot.has(candidate)) return candidate;
      }
    }
    return "";
  };
  for (const path of snapshot.keys()) {
    if (
      !DEFINITION_FILE_RE.test(path) ||
      path.startsWith(ROOT + "node_modules/")
    )
      continue;
    const config = configFor(path);
    const group = groups.get(config) ?? [];
    group.push(path);
    groups.set(config, group);
  }
  const defaults: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.Latest,
    allowJs: true,
  };
  // Keep TypeScript's inclusion rules, including inherited include/exclude,
  // without asking its filesystem host to read the actual machine. The pinned
  // compiler exports the matcher used by its own sys.readDirectory. If that
  // helper changes or disappears, declaration mapping fails closed.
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
  const matchFiles = (ts as typeof ts & { matchFiles?: MatchFiles }).matchFiles;
  const directoryEntries = new Map<string, DirectoryEntries>();
  const entriesAt = (dir: string) => {
    const key = dir.replace(/\/$/, "") || "/";
    let entries = directoryEntries.get(key);
    if (!entries) {
      entries = { files: [], directories: [] };
      directoryEntries.set(key, entries);
    }
    return entries;
  };
  for (const path of snapshot.keys()) {
    entriesAt(parent(path)).files.push(path.slice(parent(path).length));
    for (let dir = parent(path); dir !== "/"; dir = parent(dir.slice(0, -1))) {
      const base = dir.slice(0, -1);
      const containing = parent(base);
      const entries = entriesAt(containing);
      const name = base.slice(containing.length);
      if (!entries.directories.includes(name)) entries.directories.push(name);
    }
  }
  const projectInputs = new Map<string, string[]>();
  const projectOptions = new Map<string, ts.CompilerOptions>();
  const invalidConfigs = new Set<string>();
  for (const config of groups.keys()) {
    let compilerOptions = defaults;
    if (config) {
      const parsed = ts.readConfigFile(config, host.readFile);
      if (parsed.error) {
        partial = true;
        invalidConfigs.add(config);
      } else {
        const settings = mapping.parseConfig(config, defaults);
        if (!settings) {
          partial = true;
          invalidConfigs.add(config);
          continue;
        }
        projectInputs.set(config, settings.fileNames);
        if (settings.errors.some((error) => error.code !== 18003)) {
          partial = true;
          invalidConfigs.add(config);
        }
        compilerOptions = settings.options;
      }
    }
    projectOptions.set(config, compilerOptions);
  }
  // A project's explicit declaration output layout can identify the source
  // without relying on similarly named symbols or files elsewhere.
  const declarations = new Map<string, string | null>();
  const outputCandidates = new Set<string>();
  const known = new Set(input.paths.map((path) => ROOT + path));
  const isDeclaration = (path: string) => /\.d\.[cm]?ts$/i.test(path);
  for (const config of groups.keys()) {
    const options = projectOptions.get(config) ?? defaults;
    const outputDir = options.declarationDir ?? options.outDir;
    if (
      !matchFiles ||
      invalidConfigs.has(config) ||
      !options.rootDir ||
      !outputDir ||
      !(options.declaration || options.composite) ||
      options.outFile ||
      options.noEmit
    )
      continue;
    const sourceDir = options.rootDir.replace(/\/$/, "") + "/";
    const destinationDir = outputDir.replace(/\/$/, "") + "/";
    if (
      !sourceDir.startsWith(ROOT) ||
      !destinationDir.startsWith(ROOT) ||
      sourceDir === destinationDir
    )
      continue;
    const rootNames = projectInputs.get(config) ?? [];
    if (!rootNames.length) continue;
    // A source may be a compiler root or reached through an included root's
    // import graph (including files excluded only as roots). A directory
    // alone is not proof that this project would emit its declaration.
    const project = ts.createProgram({
      rootNames,
      options: {
        ...options,
        noEmit: true,
        noLib: true,
        types: [],
        plugins: [],
      },
      host: {
        ...host,
        getCurrentDirectory: () => ROOT,
        getCanonicalFileName: (name) => name,
        getNewLine: () => "\n",
        getDefaultLibFileName: () => "/lib.d.ts",
        writeFile: () => undefined,
        getDirectories: (path) => entriesAt(path).directories,
        getSourceFile: (path, languageVersion) => {
          const code = snapshot.get(path);
          return code === undefined
            ? undefined
            : ts.createSourceFile(path, code, languageVersion);
        },
      },
    });
    for (const { fileName: path } of project.getSourceFiles()) {
      if (
        !path.startsWith(sourceDir) ||
        path.includes("/node_modules/") ||
        !/\.[cm]?tsx?$/i.test(path) ||
        isDeclaration(path)
      )
        continue;
      const target =
        destinationDir +
        path.slice(sourceDir.length).replace(/\.([cm]?)tsx?$/i, ".d.$1ts");
      if (outputCandidates.has(target)) {
        declarations.set(target, null);
        partial = true;
        continue;
      }
      outputCandidates.add(target);
      if (known.has(target) && !snapshot.has(target)) continue;
      const emitted = snapshot.get(target);
      if (emitted !== undefined) {
        // A checked-in declaration may be stale or generated by a different
        // build. Redirect only if the isolated declaration emit agrees.
        const code = snapshot.get(path);
        if (code === undefined) continue;
        const result = ts.transpileDeclaration(code, {
          fileName: path,
          compilerOptions: {
            ...options,
            allowJs: false,
            declarationMap: false,
            removeComments: true,
          },
          reportDiagnostics: true,
        });
        const normalize = (body: string) =>
          ts
            .createPrinter({ removeComments: true })
            .printFile(
              ts.createSourceFile(target, body, ts.ScriptTarget.Latest),
            );
        if (
          result.diagnostics?.some(
            (d) => d.category === ts.DiagnosticCategory.Error,
          ) ||
          normalize(result.outputText) !== normalize(emitted)
        ) {
          partial = true;
          continue;
        }
      }
      declarations.set(target, path);
    }
  }
  const declarationDirs = new Set<string>();
  for (const [path, source] of declarations) {
    if (!source) continue;
    for (let dir = parent(path); dir !== "/"; dir = parent(dir.slice(0, -1)))
      declarationDirs.add(dir.slice(0, -1));
  }
  const resolutionHost = {
    ...mapping.host,
    fileExists: (path: string) =>
      mapping.host.fileExists(path) || !!declarations.get(path),
    directoryExists: (path: string) =>
      mapping.host.directoryExists?.(path) ||
      declarationDirs.has(path.replace(/\/$/, "")),
  };
  function redirect(result: ts.ResolvedModuleWithFailedLookupLocations) {
    result = mapping.redirect(result);
    const module = result.resolvedModule;
    const source = module && declarations.get(module.resolvedFileName);
    if (!module || !source) return result;
    return {
      ...result,
      resolvedModule: {
        ...module,
        resolvedFileName: source,
        extension: source.endsWith(".mts")
          ? ts.Extension.Mts
          : source.endsWith(".cts")
            ? ts.Extension.Cts
            : source.endsWith(".tsx")
              ? ts.Extension.Tsx
              : ts.Extension.Ts,
      },
    } as ts.ResolvedModuleWithFailedLookupLocations;
  }
  function serviceFor(config: string, roots: string[]) {
    const compilerOptions = projectOptions.get(config) ?? defaults;
    // The analysis has no filesystem fallback and never runs project plugins,
    // scripts or code. Only immutable blobs explicitly supplied by the caller.
    const options = {
      ...compilerOptions,
      allowJs: true,
      noLib: true,
      noEmit: true,
      plugins: [],
      types: [],
    };
    return ts.createLanguageService({
      ...host,
      getCompilationSettings: () => options,
      getCurrentDirectory: () => ROOT,
      getDefaultLibFileName: () => "/lib.d.ts",
      getScriptFileNames: () => roots,
      getScriptVersion: () => "0",
      getScriptSnapshot: (path) => {
        const code = host.readFile(path);
        return code === undefined
          ? undefined
          : ts.ScriptSnapshot.fromString(code);
      },
      resolveModuleNameLiterals: (
        literals,
        containing,
        _redirect,
        opts,
        file,
      ) =>
        literals.map((literal) => {
          const name = literal.text;
          const mode = ts.getModeForUsageLocation(file, literal, opts);
          const direct = mapping.redirect(
            ts.resolveModuleName(
              name,
              containing,
              opts,
              resolutionHost,
              undefined,
              undefined,
              mode,
            ),
          );
          const pkg = bareWorkspacePackage(name);
          if (
            !pkg ||
            (direct.resolvedModule &&
              !direct.resolvedModule.resolvedFileName.includes(
                "/node_modules/",
              ))
          ) {
            if (!direct.resolvedModule) partial = true;
            if (
              direct.resolvedModule &&
              isDeclaration(direct.resolvedModule.resolvedFileName) &&
              !declarations.get(direct.resolvedModule.resolvedFileName)
            )
              partial = true;
            return redirect(direct);
          }
          const rawWorkspace = resolveWorkspaceModule(
            name,
            ROOT,
            packages.get(pkg) ?? [],
            opts,
            resolutionHost,
            mode,
          );
          const workspace = rawWorkspace && mapping.redirect(rawWorkspace);
          if (
            workspace?.resolvedModule &&
            resolutionHost.fileExists(workspace.resolvedModule.resolvedFileName)
          ) {
            if (
              isDeclaration(workspace.resolvedModule.resolvedFileName) &&
              !declarations.get(workspace.resolvedModule.resolvedFileName)
            )
              partial = true;
            return redirect(workspace);
          }
          if (!direct.resolvedModule) partial = true;
          return redirect(direct);
        }),
    });
  }

  const pendingConfig = () => ({
    ...(requestedConfigs.size ? { read: [...requestedConfigs] } : {}),
    ...(mapping.missingConfigPackages.size
      ? { missingConfigPackages: [...mapping.missingConfigPackages] }
      : {}),
  });
  const ownConfig = configFor(selected);
  const own = serviceFor(ownConfig, groups.get(ownConfig) ?? [selected]);
  const point = start + input.column;
  const anchors: { path: string; offset: number }[] = [];
  const name = own.getQuickInfoAtPosition(selected, point);
  function collect(service: ts.LanguageService, path: string, offset: number) {
    for (const ref of service.getReferencesAtPosition(path, offset) ?? []) {
      const document = service.getProgram()?.getSourceFile(ref.fileName);
      if (
        !document ||
        !snapshot.has(ref.fileName) ||
        ref.fileName.startsWith(ROOT + "node_modules/")
      )
        continue;
      if ("isDefinition" in ref && ref.isDefinition) continue;
      const position = document.getLineAndCharacterOfPosition(
        ref.textSpan.start,
      );
      const filePath = ref.fileName.slice(ROOT.length);
      const key = [filePath, position.line, position.character].join(":");
      if (targets.size >= 500 && !targets.has(key)) {
        partial = true;
        break;
      }
      targets.set(key, {
        path: filePath,
        line: position.line + 1,
        column: position.character,
        name: document.text.slice(
          ref.textSpan.start,
          ref.textSpan.start + ref.textSpan.length,
        ),
      });
    }
  }
  try {
    if (!name) return { ...empty(), ...pendingConfig() };
    for (const def of own.getDefinitionAtPosition(selected, point) ?? []) {
      if (snapshot.has(def.fileName))
        anchors.push({ path: def.fileName, offset: def.textSpan.start });
    }
    // A compiler can report the import alias itself for an unresolved module.
    const program = own.getProgram();
    const checker = program?.getTypeChecker();
    const doc = program?.getSourceFile(selected);
    if (checker && doc) {
      const token = (function find(node: ts.Node): ts.Node {
        return (
          node.forEachChild((child) =>
            point >= child.getStart(doc) && point < child.getEnd()
              ? find(child)
              : undefined,
          ) ?? node
        );
      })(doc);
      const symbol = checker.getSymbolAtLocation(token);
      if (!symbol) return { ...empty(), ...pendingConfig() };
      if (symbol.flags & ts.SymbolFlags.Alias) {
        const actual = checker.getAliasedSymbol(symbol);
        if (!actual.declarations?.length)
          return { ...empty(), partial: true, ...pendingConfig() };
      }
    }
    collect(own, selected, point);
  } finally {
    own.dispose();
  }
  for (const [config, roots] of groups) {
    if (config === ownConfig || !anchors.length) continue;
    const service = serviceFor(config, roots);
    try {
      // Only query a declaration actually pulled into the consumer project.
      // Matching spellings in disconnected packages are not references.
      for (const anchor of anchors) {
        if (service.getProgram()?.getSourceFile(anchor.path))
          collect(service, anchor.path, anchor.offset);
      }
    } finally {
      service.dispose();
    }
  }
  return {
    targets: [...targets.values()],
    partial,
    resolved: true,
    ...pendingConfig(),
  };
}

export function resolveReviewReferenceRequest(input: ReviewDefinitionInput) {
  const refs = resolveReviewReferences(input);
  if (!refs.resolved && !refs.read?.length) {
    const definition = resolveReviewDefinition(input);
    return {
      read: [],
      ...refs,
      ...(definition.read.length ? { read: definition.read } : {}),
      ...(definition.unresolvedPackageImport
        ? { unresolvedPackageImport: definition.unresolvedPackageImport }
        : {}),
      ...(definition.missingConfigPackages?.length ||
      refs.missingConfigPackages?.length
        ? {
            missingConfigPackages: [
              ...new Set([
                ...(definition.missingConfigPackages ?? []),
                ...(refs.missingConfigPackages ?? []),
              ]),
            ],
          }
        : {}),
    };
  }
  return { read: [], ...refs };
}
