import ts from "typescript";

type Route = { exportName: string; specifier: string };

function keepStatement(
  text: string,
  file: ts.SourceFile,
  statement: ts.Statement,
) {
  const blank = (value: string) => value.replace(/[^\r\n]/g, " ");
  const start = statement.getStart(file);
  return (
    blank(text.slice(0, start)) +
    text.slice(start, statement.end) +
    blank(text.slice(statement.end))
  );
}

/**
 * In an explicit ESM re-export barrel, a named export takes precedence over
 * star exports. Narrow only a pure barrel and only an unambiguous, non-type-
 * only named re-export. Keep every offset and newline so even the synthetic
 * resolver never changes target coordinates. Fall back to ordinary TS
 * resolution for star-only, mixed, invalid, or ambiguous modules.
 */
export function focusExplicitReExport(
  path: string,
  text: string,
  exportName: string,
): { text: string; next: Route } | undefined {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  if (
    file.referencedFiles.length ||
    file.typeReferenceDirectives.length ||
    file.libReferenceDirectives.length
  )
    return undefined;
  let selected: { statement: ts.ExportDeclaration; next: Route } | undefined;
  for (const statement of file.statements) {
    if (ts.isEmptyStatement(statement)) continue;
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.moduleSpecifier ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      return undefined;
    const clause = statement.exportClause;
    if (!clause) continue;
    if (ts.isNamespaceExport(clause)) {
      if (clause.name.text === exportName) return undefined;
      continue;
    }
    for (const item of clause.elements) {
      if (item.name.text !== exportName) continue;
      if (selected || statement.isTypeOnly || item.isTypeOnly) return undefined;
      selected = {
        statement,
        next: {
          exportName: (item.propertyName ?? item.name).text,
          specifier: statement.moduleSpecifier.text,
        },
      };
    }
  }
  if (!selected) return undefined;
  // Preserve the complete selected declaration and its source coordinates.
  return {
    text: keepStatement(text, file, selected.statement),
    next: selected.next,
  };
}

/** Resolve unique, directly exported declarations without loading unrelated
 * imports for a whole module. This is a definition location only, never
 * used for references or inferred object/member type resolution. Invalid or
 * merged declarations and local export aliases use the complete program.
 */
export function focusDeclaredExport(
  path: string,
  text: string,
  exportName: string,
): string | undefined {
  if (exportName === "default") return undefined;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  if (
    file.referencedFiles.length ||
    file.typeReferenceDirectives.length ||
    file.libReferenceDirectives.length
  )
    return undefined;
  let selected: ts.Statement | undefined;
  for (const statement of file.statements) {
    if (ts.isExportAssignment(statement)) return undefined;
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (
        clause &&
        (ts.isNamespaceExport(clause)
          ? clause.name.text === exportName
          : clause.elements.some((item) => item.name.text === exportName))
      )
        return undefined;
      continue;
    }
    // A complete lexical proof is required; a declared namespace or overload
    // of this name could merge declarations. Do not prune in these cases.
    if (ts.isVariableStatement(statement)) {
      const declarations = statement.declarationList.declarations;
      if (declarations.some((item) => !ts.isIdentifier(item.name)))
        return undefined;
      if (
        declarations.some(
          (item) => ts.isIdentifier(item.name) && item.name.text === exportName,
        )
      ) {
        if (
          selected ||
          declarations.length !== 1 ||
          !statement.modifiers?.some(
            (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
          )
        )
          return undefined;
        selected = statement;
      }
      continue;
    }
    if (
      ts.isImportDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement)
    ) {
      const name = ts.isImportEqualsDeclaration(statement)
        ? statement.name
        : statement.importClause?.name;
      if (name?.text === exportName) return undefined;
      if (ts.isImportDeclaration(statement)) {
        const bindings = statement.importClause?.namedBindings;
        if (
          bindings &&
          (ts.isNamespaceImport(bindings)
            ? bindings.name.text === exportName
            : bindings.elements.some((item) => item.name.text === exportName))
        )
          return undefined;
      }
    }
    const name = (statement as ts.Statement & { name?: ts.Node }).name;
    if (!name || !ts.isIdentifier(name) || name.text !== exportName) continue;
    if (
      selected ||
      !(
        ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)
      ) ||
      !statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      ) ||
      statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword,
      )
    )
      return undefined;
    selected = statement;
  }
  return selected ? keepStatement(text, file, selected) : undefined;
}

const MAX_STAR_MODULES = 96;
const MAX_STAR_EDGES = 96;
const MAX_STAR_DEPTH = 32;

type StarProof =
  | { kind: "absent" | "unknown" }
  | { kind: "found"; binding: string; statement?: ts.ExportDeclaration };

type ResolveExport = (
  file: ts.SourceFile,
  specifier: ts.StringLiteral,
) => string | undefined;

function isStar(statement: ts.Statement): boolean {
  return ts.isExportDeclaration(statement) && !statement.exportClause;
}

function mentionsCommonJsExports(file: ts.SourceFile): boolean {
  const pending: ts.Node[] = [file];
  while (pending.length) {
    const node = pending.pop()!;
    if (
      (ts.isIdentifier(node) && /^(?:module|exports)$/.test(node.text)) ||
      (ts.isStringLiteral(node) &&
        ts.isElementAccessExpression(node.parent) &&
        /^(?:module|exports)$/.test(node.text))
    )
      return true;
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return false;
}

/**
 * A star export can hide a second provider of the selected name. Inspect each
 * reachable export surface, never its implementation imports. Only a unique
 * proven binding allows pruning. Unknown or unreadable surfaces, cycles,
 * ambiguous bindings and exhausted bounds cannot supply a provisional target.
 * Ordinary non-star modules still use the existing language-service path.
 */
export function focusStarReExport(
  path: string,
  text: string,
  exportName: string,
  load: (path: string) => string | undefined,
  resolve: ResolveExport,
):
  | { kind: "blocked" }
  | { kind: "focused"; text: string; next: Route }
  | undefined {
  const root = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  if (!root.statements.some(isStar)) return undefined;
  const memo = new Map<string, StarProof>();
  const active = new Set<string>();
  let modules = 0;
  let edges = 0;
  const unknown: StarProof = { kind: "unknown" };
  const absent: StarProof = { kind: "absent" };

  function visit(file: ts.SourceFile, name: string, depth: number): StarProof {
    const key = JSON.stringify([file.fileName, name]);
    const cached = memo.get(key);
    if (cached) return cached;
    if (
      active.has(key) ||
      depth > MAX_STAR_DEPTH ||
      ++modules > MAX_STAR_MODULES
    )
      return unknown;
    active.add(key);
    try {
      const proof = inspect(file, name, depth);
      memo.set(key, proof);
      return proof;
    } finally {
      active.delete(key);
    }
  }

  function follow(
    file: ts.SourceFile,
    statement: ts.ExportDeclaration,
    name: string,
    depth: number,
  ): StarProof {
    const specifier = statement.moduleSpecifier;
    if (
      !specifier ||
      !ts.isStringLiteral(specifier) ||
      statement.attributes ||
      statement.isTypeOnly ||
      ++edges > MAX_STAR_EDGES
    )
      return unknown;
    const target = resolve(file, specifier);
    if (!target) return unknown;
    const key = JSON.stringify([target, name]);
    const cached = memo.get(key);
    if (cached) return cached;
    if (
      active.has(key) ||
      depth >= MAX_STAR_DEPTH ||
      modules >= MAX_STAR_MODULES
    )
      return unknown;
    const body = load(target);
    if (body === undefined) return unknown;
    return visit(
      ts.createSourceFile(target, body, ts.ScriptTarget.Latest, true),
      name,
      depth + 1,
    );
  }

  function inspect(
    file: ts.SourceFile,
    name: string,
    depth: number,
  ): StarProof {
    // Negative export evidence must come from a static ESM source module.
    // CommonJS interop, ambient augmentation and syntactically invalid modules
    // can expose names beyond this local export surface.
    const diagnostics = (
      file as ts.SourceFile & {
        parseDiagnostics?: readonly ts.Diagnostic[];
      }
    ).parseDiagnostics;
    if (
      !/\.(?:m?[jt]s|[jt]sx)$/i.test(file.fileName) ||
      !ts.isExternalModule(file) ||
      !diagnostics ||
      diagnostics.length ||
      file.referencedFiles.length ||
      file.typeReferenceDirectives.length ||
      file.libReferenceDirectives.length ||
      mentionsCommonJsExports(file)
    )
      return unknown;

    const stars: ts.ExportDeclaration[] = [];
    const matching: ts.ExportDeclaration[] = [];
    let direct = false;
    for (const statement of file.statements) {
      if (ts.isExportDeclaration(statement)) {
        if (isStar(statement)) stars.push(statement);
        else if (
          statement.exportClause &&
          (ts.isNamespaceExport(statement.exportClause)
            ? statement.exportClause.name.text === name
            : statement.exportClause.elements.some(
                (item) => item.name.text === name,
              ))
        )
          matching.push(statement);
        continue;
      }
      if (ts.isImportDeclaration(statement) || ts.isEmptyStatement(statement))
        continue;
      // Global/external augmentation has no closed local export surface.
      if (ts.isModuleDeclaration(statement)) return unknown;
      if (ts.isExportAssignment(statement)) {
        if (statement.isExportEquals || name === "default") return unknown;
        continue; // export default expression never contributes a named star.
      }
      const modifiers = ts.canHaveModifiers(statement)
        ? ts.getModifiers(statement)
        : undefined;
      const exported = modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      );
      const isDefault = modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.DefaultKeyword,
      );
      if (!exported) continue;
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name)) return unknown;
          if (declaration.name.text === name) direct = true;
        }
      } else if (
        ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)
      ) {
        if (isDefault ? name === "default" : statement.name?.text === name)
          direct = true;
      } else {
        // Unsupported exported declarations cannot prove name absence.
        return unknown;
      }
    }

    // An explicit export wins over stars. A terminal declaration must still
    // satisfy the same exact focusing proof as an ordinary named export.
    if (direct || matching.length) {
      if (
        direct &&
        !matching.length &&
        focusDeclaredExport(file.fileName, file.text, name) !== undefined
      )
        return {
          kind: "found",
          binding: JSON.stringify([file.fileName, name]),
        };
      if (!direct && matching.length === 1) {
        const explicit = focusExplicitReExport(file.fileName, file.text, name);
        if (!explicit) return unknown;
        return follow(file, matching[0], explicit.next.exportName, depth);
      }
      return unknown;
    }
    if (name === "default") return absent; // bare stars exclude default
    let found: Extract<StarProof, { kind: "found" }> | undefined;
    let incomplete = false;
    for (const statement of stars) {
      const branch = follow(file, statement, name, depth);
      if (branch.kind === "unknown") incomplete = true;
      else if (branch.kind === "found") {
        if (found && found.binding !== branch.binding) incomplete = true;
        else if (!found) found = { ...branch, statement };
      }
    }
    return incomplete ? unknown : (found ?? absent);
  }

  const result = visit(root, exportName, 0);
  if (
    result.kind !== "found" ||
    !result.statement?.moduleSpecifier ||
    !ts.isStringLiteral(result.statement.moduleSpecifier)
  )
    return { kind: "blocked" };
  return {
    kind: "focused",
    text: keepStatement(text, root, result.statement),
    next: { exportName, specifier: result.statement.moduleSpecifier.text },
  };
}
