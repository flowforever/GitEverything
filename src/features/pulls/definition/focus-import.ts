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
type Focus = Pick<ReviewDefinitionInput, "line" | "column" | "lineText"> & {
  text: string;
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
): ReviewDefinitionInput | null {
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
  const { text, ...position } = last.focus;
  return {
    ...input,
    ...position,
    files: { ...input.files, [input.path]: text },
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
  };
}
