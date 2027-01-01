import ts from "typescript";
import type { ReviewDefinitionInput } from "./review-definition-types";

/**
 * A direct import binding can be resolved without loading the consumer's
 * unrelated imports. Bind the exact displayed source with noResolve first:
 * a shadowed name, arbitrary object property, string, or inherited member
 * must still go through the complete language-service path.
 *
 * The reduced source is used only in the private resolver, never displayed
 * or saved. Use the same file path (and hence same config and package mode).
 */
export type ImportRoute =
  | { specifier: string; exportName: string; moduleOnly?: false }
  | { specifier: string; moduleOnly: true };

type Focus = Pick<ReviewDefinitionInput, "line" | "column" | "lineText"> & {
  text: string;
  route: ImportRoute;
};

export type FocusedImport = ReviewDefinitionInput & {
  importedExport: ImportRoute;
};
// A worker is dedicated to one operation. Retain only the most recent
// exact input's binding proof, never cache a resolved target or path by name.
let last:
  | {
      path: string;
      source: string;
      line: number;
      column: number;
      lineText: string;
      focus: Focus | null;
    }
  | undefined;

export function focusImportedSymbol(
  input: ReviewDefinitionInput,
): FocusedImport | null {
  if (input.mode) return null;
  const source = input.files[input.path];
  if (!source || !source.includes("import")) return null;
  if (
    !last ||
    last.path !== input.path ||
    last.source !== source ||
    last.line !== input.line ||
    last.column !== input.column ||
    last.lineText !== input.lineText
  ) {
    last = {
      path: input.path,
      source,
      line: input.line,
      column: input.column,
      lineText: input.lineText,
      focus: deriveFocus(input, source),
    };
  }
  if (!last.focus) return null;
  const { text, route, ...position } = last.focus;
  return {
    ...input,
    ...position,
    importedExport: route,
    files: { ...input.files, [input.path]: text },
  };
}

/** Re-prove a decorated import link in the immutable head, not the DOM. */
export function staticImportPosition(
  path: string,
  source: string,
  specifier: string,
): Pick<ReviewDefinitionInput, "line" | "column" | "lineText"> | null {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path)) return null;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const matches = file.statements.filter(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === specifier,
  );
  // Identical literals may have different import modes. Do not pick one.
  if (matches.length !== 1) return null;
  const literal = matches[0].moduleSpecifier;
  const position = file.getLineAndCharacterOfPosition(
    literal.getStart(file) + 1,
  );
  return {
    line: position.line + 1,
    column: position.character,
    lineText: source.split(/\r?\n/)[position.line],
  };
}

function deriveFocus(
  input: ReviewDefinitionInput,
  source: string,
): Focus | null {
  const path = "/snapshot/" + input.path;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const starts = file.getLineStarts();
  const start = starts[input.line - 1];
  if (start === undefined || input.column < 0) return null;
  const end = starts[input.line] ?? source.length;
  if (
    source.slice(start, end).replace(/\r?\n$/, "") !== input.lineText ||
    input.column >= input.lineText.length
  )
    return null;
  const offset = start + input.column;
  // A click in the literal itself addresses the module, not an arbitrarily
  // chosen symbol exported from it. Narrow the consumer to that exact import.
  for (const statement of file.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      continue;
    const module = statement.moduleSpecifier;
    if (offset >= module.getStart(file) && offset < module.end) {
      const text = statement.getText(file);
      const prefix = text
        .slice(0, offset - statement.getStart(file))
        .split(/\r?\n/);
      const line = prefix.length;
      return {
        text,
        line,
        column: prefix.at(-1)?.length ?? 0,
        lineText: text.split(/\r?\n/)[line - 1],
        route: { specifier: module.text, moduleOnly: true },
      };
    }
  }
  function identifierAt(node: ts.Node): ts.Identifier | undefined {
    if (offset < node.getStart(file) || offset >= node.end) return undefined;
    return ts.isIdentifier(node) ? node : node.forEachChild(identifierAt);
  }
  const identifier = identifierAt(file);
  if (!identifier) return null;

  const property =
    ts.isPropertyAccessExpression(identifier.parent) &&
    identifier.parent.name === identifier &&
    ts.isIdentifier(identifier.parent.expression);
  const binding = property
    ? (identifier.parent as ts.PropertyAccessExpression).expression
    : ts.isImportSpecifier(identifier.parent) &&
        identifier.parent.propertyName === identifier
      ? identifier.parent.name
      : identifier;

  // Avoid a second program for ordinary lexical variables and class members.
  const hasImport = file.statements.some((statement) => {
    if (!ts.isImportDeclaration(statement)) return false;
    const clause = statement.importClause;
    const named = clause?.namedBindings;
    return (
      clause?.name?.text === binding.getText(file) ||
      (named &&
        (ts.isNamespaceImport(named)
          ? named.name.text === binding.getText(file)
          : named.elements.some(
              (element) => element.name.text === binding.getText(file),
            )))
    );
  });
  if (!hasImport) return null;

  // A single in-memory source only; never let TS read the user's filesystem.
  const program = ts.createProgram(
    [path],
    { noResolve: true, noLib: true, types: [], module: ts.ModuleKind.ESNext },
    {
      getSourceFile: (name) => (name === path ? file : undefined),
      getDefaultLibFileName: () => "/lib.d.ts",
      writeFile: () => undefined,
      getCurrentDirectory: () => "/snapshot",
      getDirectories: () => [],
      fileExists: (name) => name === path,
      readFile: (name) => (name === path ? source : undefined),
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
    },
  );
  const declarations = program
    .getTypeChecker()
    .getSymbolAtLocation(binding)?.declarations;
  if (declarations?.length !== 1) return null;
  const declaration = declarations[0];
  if (
    property
      ? !ts.isNamespaceImport(declaration)
      : !ts.isImportSpecifier(declaration) && !ts.isImportClause(declaration)
  )
    return null;
  let cursor: ts.Node | undefined = declaration;
  while (cursor && !ts.isImportDeclaration(cursor)) cursor = cursor.parent;
  if (!cursor || !ts.isStringLiteral(cursor.moduleSpecifier)) return null;
  // Use the actual import text (including an explicit type modifier) and the
  // bound identifier, not a guessed package path or a same-named export.
  const usage = property
    ? `${binding.getText(file)}.${identifier.getText(file)};`
    : `${binding.getText(file)};`;
  const text = cursor.getText(file) + "\n" + usage;
  return {
    text,
    line: text.split("\n").length,
    column: property ? binding.getText(file).length + 1 : 0,
    lineText: usage,
    route: {
      exportName: property
        ? identifier.text
        : ts.isImportSpecifier(declaration)
          ? (declaration.propertyName ?? declaration.name).text
          : "default",
      specifier: cursor.moduleSpecifier.text,
    },
  };
}
