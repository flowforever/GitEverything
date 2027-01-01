import {
  type DisabledExecutableExact,
  decodeDisabledExecutableExact,
  sameDisabledExecutable,
} from "./executable-quarantine-inspection";

export type UserModeActionSurface =
  | "form"
  | "palette"
  | "repo"
  | "mr"
  | "myWork"
  | "settings"
  | "contextMenu";
const surfaces: readonly UserModeActionSurface[] = [
  "form",
  "palette",
  "repo",
  "mr",
  "myWork",
  "settings",
  "contextMenu",
];
type FieldBase = Readonly<{ id: string; label: string }>;
export type UserModeActionField = FieldBase &
  (
    | { kind: "text" | "textarea"; maxBytes: number }
    | { kind: "boolean" }
    | { kind: "integer"; minimum: number; maximum: number }
    | { kind: "choice"; options: readonly string[] }
  );
export type UserModeActionDeclaration = Readonly<{
  id: string;
  title: string;
  surfaces: readonly UserModeActionSurface[];
  fields: readonly UserModeActionField[];
  shortcut?: string;
}>;
export type UserModeActionEntry = Readonly<{
  exact: DisabledExecutableExact;
  action: UserModeActionDeclaration;
}>;
export type MrActionScope = Readonly<{ repoPath: string; headSha: string }>;
export type UserModeActionCatalog = Readonly<{
  kind: "user-mode-actions";
  targetPrepared: boolean;
  workerAvailable: boolean;
  expiresInMs?: number;
  actions: readonly UserModeActionEntry[];
}>;
export type UserModeActionValue = Readonly<{
  fieldId: string;
  value: string | boolean | number;
}>;
export type UserModeActionTable = Readonly<{
  columns: readonly Readonly<{ id: string; title: string }>[];
  rows: readonly Readonly<{ id: string; cells: readonly string[] }>[];
}>;
export type UserModeActionResult = Readonly<{
  kind: "user-mode-action";
  exact: DisabledExecutableExact;
  actionId: string;
  requestId: string;
  revision: string;
  generation: string;
  title: string;
  summary: string;
  tone: "info" | "success" | "warning";
  rows: readonly Readonly<{ label: string; value: string }>[];
  table?: UserModeActionTable;
  languageSandbox: true;
  osContainment: false;
  protectedMode: false;
}>;
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function shape(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  const row = record(value);
  return row &&
    required.every((key) => Object.hasOwn(row, key)) &&
    Object.keys(row).every(
      (key) => required.includes(key) || optional.includes(key),
    )
    ? row
    : null;
}
function id(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 40 &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)
  );
}
function plain(
  value: unknown,
  maxBytes: number,
  multiline = false,
): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxBytes &&
    new TextEncoder().encode(value).length <= maxBytes &&
    Array.from(value).every((ch) => {
      const n = ch.codePointAt(0)!;
      return !(
        (n < 32 && !(multiline && n === 10)) ||
        (n >= 127 && n <= 159) ||
        (n >= 0x202a && n <= 0x202e) ||
        (n >= 0x2066 && n <= 0x2069) ||
        n === 0x061c ||
        n === 0x200e ||
        n === 0x200f ||
        n === 0xfeff ||
        (n >= 0xd800 && n <= 0xdfff)
      );
    })
  );
}
function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}
function field(raw: unknown): UserModeActionField | null {
  const row = record(raw);
  if (!row || !id(row.id) || !plain(row.label, 80)) return null;
  const base = { id: row.id, label: row.label };
  switch (row.kind) {
    case "text":
    case "textarea":
      return shape(row, ["id", "label", "kind", "maxBytes"]) &&
        integer(row.maxBytes) &&
        row.maxBytes >= 1 &&
        row.maxBytes <= (row.kind === "text" ? 256 : 1024)
        ? { ...base, kind: row.kind, maxBytes: row.maxBytes }
        : null;
    case "boolean":
      return shape(row, ["id", "label", "kind"])
        ? { ...base, kind: "boolean" }
        : null;
    case "integer":
      return shape(row, ["id", "label", "kind", "minimum", "maximum"]) &&
        integer(row.minimum) &&
        integer(row.maximum) &&
        row.minimum >= -1000000 &&
        row.maximum <= 1000000 &&
        row.minimum <= row.maximum
        ? {
            ...base,
            kind: "integer",
            minimum: row.minimum,
            maximum: row.maximum,
          }
        : null;
    case "choice":
      return shape(row, ["id", "label", "kind", "options"]) &&
        Array.isArray(row.options) &&
        row.options.length >= 2 &&
        row.options.length <= 8 &&
        new Set(row.options).size === row.options.length &&
        row.options.every((option) => plain(option, 64))
        ? { ...base, kind: "choice", options: [...row.options] }
        : null;
    default:
      return null;
  }
}
export function decodeUserModeAction(
  raw: unknown,
): UserModeActionDeclaration | null {
  const row = shape(raw, ["id", "title", "surfaces", "fields"], ["shortcut"]);
  if (
    !row ||
    !id(row.id) ||
    !plain(row.title, 80) ||
    !Array.isArray(row.surfaces) ||
    !row.surfaces.length ||
    row.surfaces.length > surfaces.length ||
    new Set(row.surfaces).size !== row.surfaces.length ||
    !row.surfaces.every((surface) => surfaces.includes(surface)) ||
    !Array.isArray(row.fields) ||
    row.fields.length > 8 ||
    (row.fields.length > 0 && !row.surfaces.includes("form")) ||
    (Object.hasOwn(row, "shortcut") &&
      (typeof row.shortcut !== "string" ||
        !/^alt\+[1-9]$/.test(row.shortcut) ||
        !row.surfaces.includes("form")))
  )
    return null;
  const fields = row.fields.map(field);
  if (fields.some((value) => value === null)) return null;
  const exactFields = fields.filter(
    (value): value is UserModeActionField => value !== null,
  );
  if (new Set(exactFields.map((value) => value.id)).size !== exactFields.length)
    return null;
  return {
    id: row.id,
    title: row.title,
    surfaces: [...row.surfaces],
    fields: exactFields,
    ...(typeof row.shortcut === "string" ? { shortcut: row.shortcut } : {}),
  };
}
export function userModeActionKey(entry: UserModeActionEntry): string {
  return JSON.stringify([
    entry.exact.identity.id,
    entry.exact.identity.version,
    entry.exact.identity.packageSha256,
    entry.exact.identity.sourceLockSha256,
    entry.exact.incarnation,
    entry.exact.epoch,
    entry.action.id,
  ]);
}
export function sameUserModeAction(
  a: UserModeActionEntry,
  b: UserModeActionEntry,
): boolean {
  return (
    sameDisabledExecutable(a.exact, b.exact) &&
    JSON.stringify(a.action) === JSON.stringify(b.action)
  );
}
export function decodeUserModeActionCatalog(
  raw: unknown,
): UserModeActionCatalog | null {
  const row = shape(
    raw,
    ["kind", "targetPrepared", "workerAvailable", "actions"],
    ["expiresInMs"],
  );
  if (
    !row ||
    row.kind !== "user-mode-actions" ||
    typeof row.targetPrepared !== "boolean" ||
    typeof row.workerAvailable !== "boolean" ||
    (row.expiresInMs !== undefined &&
      (!integer(row.expiresInMs) ||
        row.expiresInMs < 0 ||
        row.expiresInMs > 600000)) ||
    !Array.isArray(row.actions) ||
    row.actions.length > 128
  )
    return null;
  const actions: UserModeActionEntry[] = [];
  const keys = new Set<string>(),
    owners = new Map<string, number>();
  for (const rawEntry of row.actions) {
    const candidate = shape(rawEntry, ["exact", "action"]);
    const exact = candidate
      ? decodeDisabledExecutableExact(candidate.exact)
      : null;
    const action = candidate ? decodeUserModeAction(candidate.action) : null;
    if (!exact || !action) return null;
    const entry = { exact, action };
    const key = userModeActionKey(entry);
    const owner = JSON.stringify([
      exact.identity.id,
      exact.incarnation,
      exact.epoch,
    ]);
    const count = (owners.get(owner) ?? 0) + 1;
    if (keys.has(key) || count > 8) return null;
    keys.add(key);
    owners.set(owner, count);
    actions.push(entry);
  }
  return {
    kind: "user-mode-actions",
    targetPrepared: row.targetPrepared,
    workerAvailable: row.workerAvailable,
    ...(typeof row.expiresInMs === "number"
      ? { expiresInMs: row.expiresInMs }
      : {}),
    actions,
  };
}
export function userModeActionValues(
  action: UserModeActionDeclaration,
  input: Readonly<Record<string, string | boolean>>,
): UserModeActionValue[] | null {
  if (
    Object.keys(input).some((key) => !action.fields.some((f) => f.id === key))
  )
    return null;
  const values: UserModeActionValue[] = [];
  for (const f of action.fields) {
    let value: string | boolean | number | undefined = input[f.id];
    switch (f.kind) {
      case "text":
      case "textarea":
        if (!plain(value, f.maxBytes, f.kind === "textarea")) return null;
        break;
      case "boolean":
        if (typeof value !== "boolean") return null;
        break;
      case "integer":
        if (typeof value !== "string" || !/^[-]?(?:0|[1-9][0-9]*)$/.test(value))
          return null;
        value = Number(value);
        if (!integer(value) || value < f.minimum || value > f.maximum)
          return null;
        break;
      case "choice":
        if (typeof value !== "string" || !f.options.includes(value))
          return null;
        break;
    }
    values.push({ fieldId: f.id, value });
  }
  return new TextEncoder().encode(
    JSON.stringify(
      Object.fromEntries(values.map(({ fieldId, value }) => [fieldId, value])),
    ),
  ).length <= 4096
    ? values
    : null;
}
function table(raw: unknown): UserModeActionTable | null {
  const value = shape(raw, ["columns", "rows"]);
  if (
    !value ||
    !Array.isArray(value.columns) ||
    value.columns.length < 1 ||
    value.columns.length > 8 ||
    !Array.isArray(value.rows) ||
    value.rows.length > 64
  )
    return null;
  const columns: { id: string; title: string }[] = [];
  const rows: { id: string; cells: string[] }[] = [];
  const columnIds = new Set<string>(),
    rowIds = new Set<string>();
  for (const rawColumn of value.columns) {
    const col = shape(rawColumn, ["id", "title"]);
    if (!col || !id(col.id) || !plain(col.title, 80) || columnIds.has(col.id))
      return null;
    columnIds.add(col.id);
    columns.push({ id: col.id, title: col.title });
  }
  for (const rawRow of value.rows) {
    const row = shape(rawRow, ["id", "cells"]);
    if (
      !row ||
      !id(row.id) ||
      rowIds.has(row.id) ||
      !Array.isArray(row.cells) ||
      row.cells.length !== columns.length ||
      !row.cells.every((cell) => cell === "" || plain(cell, 256))
    )
      return null;
    rowIds.add(row.id);
    rows.push({ id: row.id, cells: [...row.cells] });
  }
  return { columns, rows };
}
export function decodeUserModeActionResult(
  raw: unknown,
  expected: UserModeActionEntry,
  requestId: string,
): UserModeActionResult | null {
  const row = shape(
    raw,
    [
      "kind",
      "exact",
      "actionId",
      "requestId",
      "revision",
      "generation",
      "title",
      "summary",
      "tone",
      "rows",
      "languageSandbox",
      "osContainment",
      "protectedMode",
    ],
    ["table"],
  );
  const exact = row ? decodeDisabledExecutableExact(row.exact) : null;
  if (
    !row ||
    !exact ||
    !sameDisabledExecutable(exact, expected.exact) ||
    row.kind !== "user-mode-action" ||
    row.actionId !== expected.action.id ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      requestId,
    ) ||
    row.requestId !== requestId ||
    typeof row.revision !== "string" ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(row.revision) ||
    typeof row.generation !== "string" ||
    !/^[1-9][0-9]{0,19}$/.test(row.generation) ||
    BigInt(row.generation) > 18446744073709551615n ||
    !plain(row.title, 80) ||
    !plain(row.summary, 512) ||
    !(
      row.tone === "info" ||
      row.tone === "success" ||
      row.tone === "warning"
    ) ||
    row.languageSandbox !== true ||
    row.osContainment !== false ||
    row.protectedMode !== false ||
    !Array.isArray(row.rows) ||
    row.rows.length > 8
  )
    return null;
  const rows: { label: string; value: string }[] = [];
  for (const rawRow of row.rows) {
    const item = shape(rawRow, ["label", "value"]);
    if (!item || !plain(item.label, 80) || !plain(item.value, 512)) return null;
    rows.push({ label: item.label, value: item.value });
  }
  const model = Object.hasOwn(row, "table") ? table(row.table) : undefined;
  if (model === null) return null;
  if (
    new TextEncoder().encode(
      JSON.stringify({
        title: row.title,
        summary: row.summary,
        tone: row.tone,
        rows,
        ...(model ? { table: model } : {}),
      }),
    ).length > 8192
  )
    return null;
  return {
    kind: "user-mode-action",
    exact,
    actionId: expected.action.id,
    requestId,
    revision: row.revision,
    generation: row.generation,
    title: row.title,
    summary: row.summary,
    tone: row.tone,
    rows,
    ...(model ? { table: model } : {}),
    languageSandbox: true,
    osContainment: false,
    protectedMode: false,
  };
}

export function decodeUserModeActionCancel(raw: unknown): boolean | null {
  const row = shape(raw, ["kind", "requested"]);
  return row?.kind === "cancel-requested" && typeof row.requested === "boolean"
    ? row.requested
    : null;
}
