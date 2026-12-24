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
