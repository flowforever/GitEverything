import ts from "typescript";
import {
  focusDeclaredExport,
  focusExplicitReExport,
  focusStarReExport,
} from "./focus-export";
import { focusImportedSymbol, type ImportRoute } from "./focus-import";
import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionResult,
} from "./review-definition-types";
import { createSourceMapping } from "./review-source-mapping";

import {
  bareWorkspacePackage,
  isWorkspaceManifest,
  MAX_DEFINITION_WORKSPACE_MANIFESTS,
  resolveWorkspaceModule,
} from "./review-workspace-resolution";

const root = "/snapshot/";
const absolute = (path: string) => root + path;
const relative = (path: string) =>
  path.startsWith(root) ? path.slice(root.length) : null;

function isImportAlias(file: ts.SourceFile, offset: number) {
  function visit(node: ts.Node): boolean {
    if (offset < node.getFullStart() || offset >= node.getEnd()) return false;
    if (
      ts.isImportDeclaration(node) ||
      ts.isImportEqualsDeclaration(node) ||
      ts.isExportDeclaration(node)
    )
      return true;
    return node.forEachChild((child) => visit(child) || undefined) === true;
  }
  return visit(file);
}

/**
 * Offer a package source only when the selected identifier actually binds to
 * a static import. A same-named local or a string is not evidence of provenance.
 */
function packageImportAt(
  program: ts.Program | undefined,
  filePath: string,
  offset: number,
): ReviewDefinitionResult["unresolvedPackageImport"] {
  const file = program?.getSourceFile(filePath);
  if (!program || !file) return undefined;
  const checker = program.getTypeChecker();
  function identifierAt(node: ts.Node): ts.Identifier | undefined {
    if (offset < node.getStart(file) || offset >= node.getEnd())
      return undefined;
    return ts.isIdentifier(node) ? node : node.forEachChild(identifierAt);
  }
  const identifier = identifierAt(file);
  if (!identifier) return undefined;
  const property =
    ts.isPropertyAccessExpression(identifier.parent) &&
    identifier.parent.name === identifier &&
    ts.isIdentifier(identifier.parent.expression);
  const binding = property
    ? (identifier.parent as ts.PropertyAccessExpression).expression
    : identifier;
  const declarations = checker.getSymbolAtLocation(binding)?.declarations ?? [];
  if (declarations.length !== 1) return undefined;
  let cursor: ts.Node | undefined = declarations[0];
  if (property && !ts.isNamespaceImport(cursor)) return undefined;
  if (
    !ts.isImportSpecifier(cursor) &&
    !ts.isImportClause(cursor) &&
    !ts.isNamespaceImport(cursor)
  )
    return undefined;
  while (cursor && !ts.isImportDeclaration(cursor)) cursor = cursor.parent;
  if (!cursor || !ts.isStringLiteral(cursor.moduleSpecifier)) return undefined;
  const specifier = cursor.moduleSpecifier.text;
  const packageName = bareWorkspacePackage(specifier);
  if (!packageName || specifier.startsWith("node:")) return undefined;
  return { packageName, specifier };
}

/**
 * The checker can establish a lexical binding or an explicitly declared
 * this-member without resolving unrelated imports. Only accept a unique
 * declaration in this exact file that agrees with the language-service target.
 */
function provenLocalTarget(
  program: ts.Program | undefined,
  filePath: string,
  offset: number,
  targets: ReviewDefinitionResult["targets"],
) {
  const file = program?.getSourceFile(filePath);
  if (!program || !file || targets.length !== 1) return false;
  function identifierAt(node: ts.Node): ts.Identifier | undefined {
    if (offset < node.getStart(file) || offset >= node.getEnd())
      return undefined;
    return ts.isIdentifier(node) ? node : node.forEachChild(identifierAt);
  }
  const identifier = identifierAt(file);
  if (!identifier) return false;
  const symbol = program.getTypeChecker().getSymbolAtLocation(identifier);
  const declarations = symbol?.declarations;
  if (!declarations || declarations.length !== 1) return false;
  const declaration = declarations[0];
  if (declaration.getSourceFile() !== file) return false;
  const name = (declaration as ts.NamedDeclaration).name;
  if (!name || !ts.isIdentifier(name)) return false;
  const target = targets[0];
  const pos = file.getLineAndCharacterOfPosition(name.getStart(file));
  if (
    target.path !== relative(filePath) ||
    target.line !== pos.line + 1 ||
    target.column !== pos.character
  )
    return false;

  if (
    ts.isPropertyAccessExpression(identifier.parent) &&
    identifier.parent.name === identifier
  ) {
    // A property reached through an inferred/imported object is provisional.
    // Only a direct member of the enclosing class on this is independent of
    // unresolved heritage; inherited members still take the complete path.
    if (identifier.parent.expression.kind !== ts.SyntaxKind.ThisKeyword)
      return false;
    if (
      !ts.isPropertyDeclaration(declaration) &&
      !ts.isMethodDeclaration(declaration)
    )
      return false;
    let scope: ts.Node | undefined = identifier.parent;
    while (scope && !ts.isClassLike(scope)) scope = scope.parent;
    return !!scope && declaration.parent === scope;
  }

  if (
    !ts.isVariableDeclaration(declaration) &&
    !ts.isParameter(declaration) &&
    !ts.isBindingElement(declaration) &&
    !ts.isFunctionDeclaration(declaration)
  )
    return false;
  if (ts.isQualifiedName(identifier.parent)) return false;
  // File-level declarations in scripts can merge with other scripts. Limit
  // the shortcut to function scopes and external modules.
  let scope: ts.Node | undefined = declaration.parent;
  while (scope && scope !== file) {
    if (ts.isFunctionLike(scope)) return true;
    scope = scope.parent;
  }
  return ts.isExternalModule(file);
}

export function resolveReviewDefinition(
  input: ReviewDefinitionInput,
): ReviewDefinitionResult {
  const focused = focusImportedSymbol(input);
  if (focused) {
    const { starPathDecided, ...result } = resolveSnapshotDefinition(
      focused,
      focused.importedExport,
    );
    // The narrowed consumer never supplies a target in its synthetic source.
    // On uncertainty, do not substitute a different package: fall back to
    // the complete immutable snapshot program unless a star proof already
    // concluded that the candidate is ambiguous or its inventory incomplete.
    const targets = result.targets.filter(
      (target) => target.path !== input.path,
    );
    if (
      focused.importedExport.moduleOnly ||
      starPathDecided ||
      result.read.length ||
      targets.length ||
      result.missingConfigPackages?.length ||
      result.workspacePackageUnavailable ||
      result.unresolvedPackageImport
    )
      return {
        ...result,
        targets,
      };
  }
  return resolveSnapshotDefinition(input);
}

function resolveSnapshotDefinition(
  input: ReviewDefinitionInput,
  focusedImport?: ImportRoute,
): ReviewDefinitionResult & { starPathDecided?: true } {
  const read = new Set<string>();
  const targets: ReviewDefinitionResult["targets"] = [];
  const paths = new Set(input.paths);
  const directories = new Set(["/", "/snapshot"]);
  for (const file of paths) {
    for (let i = file.indexOf("/"); i !== -1; i = file.indexOf("/", i + 1))
      directories.add(absolute(file.slice(0, i)));
  }
  function load(path: string) {
    const name = relative(path);
    if (name === null || !paths.has(name)) return undefined;
    if (!Object.hasOwn(input.files, name)) read.add(name);
    return input.files[name] ?? undefined;
  }
  const fileExists = (path: string) => {
    const name = relative(path);
    return name !== null && paths.has(name);
  };
  if (!DEFINITION_FILE_RE.test(input.path)) return { read: [], targets };
  const source = load(absolute(input.path));
  if (source === undefined) return { read: [...read], targets };
  const sourceFile = ts.createSourceFile(
    input.path,
    source,
    ts.ScriptTarget.Latest,
  );
  const starts = sourceFile.getLineStarts();
  if (input.line < 1 || input.line > starts.length || input.column < 0)
    return { read: [], targets };
  const start = starts[input.line - 1];
  const end = starts[input.line] ?? source.length;
  const line = source.slice(start, end).replace(/\r?\n$/, "");
  if (line !== input.lineText || input.column >= line.length)
    return { read: [], targets };

  const host = {
    directoryExists: (path: string) =>
      directories.has(path.replace(/\/$/, "") || "/"),
    fileExists,
    readFile: load,
    useCaseSensitiveFileNames: () => true,
  };
  let packageCatalog:
    | { roots: Map<string, string[]>; complete: boolean }
    | undefined;
  function workspaceCatalog() {
    if (packageCatalog) return packageCatalog;
    const roots = new Map<string, string[]>();
    const manifests = input.paths.filter(isWorkspaceManifest);
    let complete = manifests.length <= MAX_DEFINITION_WORKSPACE_MANIFESTS;
    if (complete) {
      for (const path of manifests) {
        const body = load(absolute(path));
        if (body === undefined) {
          complete = false;
          continue;
        }
        try {
          const name = JSON.parse(body)?.name;
          if (typeof name !== "string") continue;
          const locations = roots.get(name) ?? [];
          locations.push(absolute(path.slice(0, path.lastIndexOf("/") + 1)));
          roots.set(name, locations);
        } catch {
          complete = false;
        }
      }
    }
    packageCatalog = { roots, complete };
    return packageCatalog;
  }
  const sourceMapping = createSourceMapping(input.paths, host, (name) => {
    const catalog = workspaceCatalog();
    return catalog.complete ? (catalog.roots.get(name) ?? []) : [];
  });
  const defaults: ts.CompilerOptions = {
    allowJs: true,
    jsx: ts.JsxEmit.Preserve,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
  };
  let configPath: string | undefined;
  for (
    let dir = input.path.lastIndexOf("/");
    ;
    dir = input.path.lastIndexOf("/", dir - 1)
  ) {
    const prefix = dir < 0 ? "" : input.path.slice(0, dir + 1);
    configPath = [`${prefix}tsconfig.json`, `${prefix}jsconfig.json`].find(
      (name) => paths.has(name),
    );
    if (configPath || dir < 0) break;
  }
  let options = defaults;
  if (configPath !== undefined) {
    const config = absolute(configPath);
    const result = sourceMapping.parseConfig(config, defaults);
    if (result) options = result.options;
  }
  // This is a read-only in-memory project. Do not load plugins, typings from the
  // developer machine, or default-library files not tracked in this snapshot.
  const compilerOptions = {
    ...options,
    allowJs: true,
    noLib: true,
    types: [],
    plugins: [],
    noEmit: true,
  };
  let starPathDecided: true | undefined;
  let starBlocked = false;
  const requestedExports = new Map<string, string>();
  const focusedRoutes = new Map<string, ImportRoute>();
  let moduleTarget: string | undefined;
  if (focusedImport) focusedRoutes.set(absolute(input.path), focusedImport);
  function followFocusedRoute(
    result: ts.ResolvedModuleWithFailedLookupLocations,
    containing: string,
    specifier: string,
  ) {
    const route = focusedRoutes.get(containing);
    const next = result.resolvedModule?.resolvedFileName;
    // A reached module is only narrowed for this single exact symbol chain.
    if (
      route?.specifier === specifier &&
      next &&
      next !== absolute(input.path)
    ) {
      if (route.moduleOnly) moduleTarget = next;
      else requestedExports.set(next, route.exportName);
    }
    return result;
  }
  function resolveSnapshotModule(
    name: string,
    containing: string,
    opts: ts.CompilerOptions,
    mode: ts.ResolutionMode,
  ) {
    const direct = ts.resolveModuleName(
      name,
      containing,
      opts,
      sourceMapping.host,
      undefined,
      undefined,
      mode,
    );
    const pkg = bareWorkspacePackage(name);
    if (
      !pkg ||
      (direct.resolvedModule &&
        !direct.resolvedModule.resolvedFileName.includes("/node_modules/"))
    )
      return sourceMapping.redirect(direct);
    const catalog = workspaceCatalog();
    const locations = catalog.roots.get(pkg);
    // An internal package with missing source (or an incomplete inventory)
    // must not fall back to an identically named, unrelated checkout.
    if (!catalog.complete) return { resolvedModule: undefined };
    if (!locations) return sourceMapping.redirect(direct);
    const workspace = resolveWorkspaceModule(
      name,
      root,
      locations,
      opts,
      sourceMapping.host,
      mode,
    );
    return sourceMapping.redirect(workspace ?? { resolvedModule: undefined });
  }
  const service = ts.createLanguageService({
    ...host,
    getCompilationSettings: () => compilerOptions,
    getScriptFileNames: () => [absolute(input.path)],
    getScriptVersion: () => "0",
    getScriptSnapshot: (path) => {
      const text = load(path);
      if (text === undefined) return undefined;
      // Module navigation needs the exact resolved blob, not its dependencies.
      // The target text is still read and displayed unmodified.
      if (path === moduleTarget)
        return ts.ScriptSnapshot.fromString("export {};");
      const requested = requestedExports.get(path);
      if (requested !== undefined) {
        const narrowed = focusExplicitReExport(path, text, requested);
        if (narrowed) {
          focusedRoutes.set(path, narrowed.next);
          return ts.ScriptSnapshot.fromString(narrowed.text);
        }
        const declared = focusDeclaredExport(path, text, requested);
        if (declared !== undefined)
          return ts.ScriptSnapshot.fromString(declared);
        const star = focusStarReExport(
          path,
          text,
          requested,
          load,
          (file, literal) => {
            file.impliedNodeFormat = ts.getImpliedNodeFormatForFile(
              file.fileName,
              undefined,
              sourceMapping.host,
              compilerOptions,
            );
            const mode = ts.getModeForUsageLocation(
              file,
              literal,
              compilerOptions,
            );
            return resolveSnapshotModule(
              literal.text,
              file.fileName,
              compilerOptions,
              mode,
            ).resolvedModule?.resolvedFileName;
          },
        );
        if (star) {
          starPathDecided = true;
          if (star.kind === "focused") {
            focusedRoutes.set(path, star.next);
            return ts.ScriptSnapshot.fromString(star.text);
          }
          starBlocked = true;
          return ts.ScriptSnapshot.fromString("export {};");
        }
      }
      return ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getDefaultLibFileName: () => "/lib.d.ts",
    resolveModuleNameLiterals: (literals, containing, _redirect, opts, file) =>
      literals.map((literal) =>
        followFocusedRoute(
          resolveSnapshotModule(
            literal.text,
            containing,
            opts,
            ts.getModeForUsageLocation(file, literal, opts),
          ),
          containing,
          literal.text,
        ),
      ),
  });
  let unresolvedPackageImport: ReviewDefinitionResult["unresolvedPackageImport"];
  let workspacePackageUnavailable: ReviewDefinitionResult["workspacePackageUnavailable"];
  try {
    const definitions =
      service.getDefinitionAtPosition(
        absolute(input.path),
        start + input.column,
      ) ?? [];
    if (focusedImport?.moduleOnly) {
      if (moduleTarget) {
        const path = relative(moduleTarget);
        const text = path === null ? undefined : load(moduleTarget);
        if (path !== null && text !== undefined) {
          targets.push({
            path,
            line: 1,
            column: 0,
            name: focusedImport.specifier,
          });
        }
      } else if (!read.size) {
        const packageName = bareWorkspacePackage(focusedImport.specifier);
        if (packageName && !focusedImport.specifier.startsWith("node:")) {
          const catalog = workspaceCatalog();
          if (catalog.roots.has(packageName))
            workspacePackageUnavailable = "internal";
          else if (!catalog.complete)
            workspacePackageUnavailable = "incomplete";
          else
            unresolvedPackageImport = {
              packageName,
              specifier: focusedImport.specifier,
            };
        }
      }
      return {
        read: [...read],
        targets: read.size ? [] : targets,
        ...(sourceMapping.missingConfigPackages.size
          ? { missingConfigPackages: [...sourceMapping.missingConfigPackages] }
          : {}),
        ...(workspacePackageUnavailable ? { workspacePackageUnavailable } : {}),
        ...(unresolvedPackageImport ? { unresolvedPackageImport } : {}),
      };
    }
    if (starBlocked)
      return {
        read: [...read],
        targets: [],
        starPathDecided: true,
        ...(sourceMapping.missingConfigPackages.size
          ? { missingConfigPackages: [...sourceMapping.missingConfigPackages] }
          : {}),
      };
    for (const def of definitions) {
      const path = relative(def.fileName);
      if (path === null || !paths.has(path)) continue;
      const text = load(def.fileName);
      if (text === undefined) continue;
      const document = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
      // For unresolved imports, TS may return the local import binding itself.
      // Do not present that fallback stub as a definition.
      if (isImportAlias(document, def.textSpan.start)) continue;
      const pos = document.getLineAndCharacterOfPosition(def.textSpan.start);
      targets.push({
        path,
        line: pos.line + 1,
        column: pos.character,
        name: def.name,
      });
    }
    if (
      read.size &&
      provenLocalTarget(
        service.getProgram(),
        absolute(input.path),
        start + input.column,
        targets,
      )
    )
      return { read: [], targets };
    if (!targets.length && !read.size && !starPathDecided) {
      const imported = packageImportAt(
        service.getProgram(),
        absolute(input.path),
        start + input.column,
      );
      if (imported) {
        const catalog = workspaceCatalog();
        if (catalog.roots.has(imported.packageName))
          workspacePackageUnavailable = "internal";
        else if (!catalog.complete) workspacePackageUnavailable = "incomplete";
        else unresolvedPackageImport = imported;
      }
    }
  } finally {
    service.dispose();
  }
  // Retry with missing immutable blobs before using any provisional answer.
  return {
    read: [...read],
    targets: read.size ? [] : targets,
    ...(starPathDecided ? { starPathDecided } : {}),
    ...(sourceMapping.missingConfigPackages.size
      ? { missingConfigPackages: [...sourceMapping.missingConfigPackages] }
      : {}),
    ...(workspacePackageUnavailable ? { workspacePackageUnavailable } : {}),
    ...(unresolvedPackageImport ? { unresolvedPackageImport } : {}),
  };
}

export function readReviewSymbols(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const symbols: { name: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    if (symbols.length >= 10000) return;
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isVariableDeclaration(node)
    ) {
      const name = node.name;
      if (name && ts.isIdentifier(name)) {
        symbols.push({
          name: name.text,
          line:
            file.getLineAndCharacterOfPosition(name.getStart(file)).line + 1,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return symbols;
}
