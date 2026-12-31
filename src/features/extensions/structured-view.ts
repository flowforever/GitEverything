export const PASSIVE_VIEW_LOCATIONS = [
  "repo.changes",
  "repo.history",
  "repo.worktrees",
  "mr.conversation",
  "mr.diff",
  "mr.review",
  "myWork.issues",
] as const;
export type PassiveViewLocation = (typeof PASSIVE_VIEW_LOCATIONS)[number];
export function passiveViewLocation(
  value: unknown,
): value is PassiveViewLocation {
  return (
    typeof value === "string" &&
    (PASSIVE_VIEW_LOCATIONS as readonly string[]).includes(value)
  );
}

import type { StructuredView, ViewNode, ViewRoute } from "./api";

export type RepoViewRoute = "repo.changes" | "repo.history" | "repo.worktrees";
export type WorkViewRoute = Exclude<ViewRoute, RepoViewRoute>;
export function repoRoute(route: unknown): route is RepoViewRoute {
  return (
    route === "repo.changes" ||
    route === "repo.history" ||
    route === "repo.worktrees"
  );
}
export function workRoute(route: unknown): route is WorkViewRoute {
  return (
    route === "myWork.mine" ||
    route === "myWork.mentioned" ||
    route === "myWork.watched" ||
    route === "myWork.issues" ||
    route === "myWork.todos"
  );
}
function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Array.from(value).every((ch) => {
      const code = ch.codePointAt(0)!;
      return !(
        code <= 31 ||
        (code >= 127 && code <= 159) ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069) ||
        (code >= 0xd800 && code <= 0xdfff)
      );
    }) &&
    new TextEncoder().encode(value).length <= max
  );
}
function id(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() === value &&
    /^[a-z0-9][a-z0-9-]{0,62}$/.test(value) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(value)
  );
}
type RecordValue = Record<string, unknown>;
function shape(
  value: unknown,
  required: string[],
  optional: string[] = [],
): value is RecordValue {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      required.every((k) => Object.hasOwn(value, k)) &&
      Object.keys(value).every(
        (k) => required.includes(k) || optional.includes(k),
      ),
  );
}
/** Passive slots repeat the exact bounded shape before mounting.
 * Only package-provided text/table/progress are accepted; no host action.
 */
export function validPassiveView(
  value: unknown,
): value is import("./api").ExtensionView {
  if (
    !shape(
      value,
      ["id", "title", "location", "kind"],
      ["description", "nodes", "sections"],
    ) ||
    !passiveViewLocation(value.location)
  )
    return false;
  if (value.kind === "structured")
    return (
      validStructuredView(value) &&
      value.nodes.every(
        (node) => node.type !== "button" && node.type !== "checklist",
      )
    );
  return (
    value.kind === "dashboard" &&
    shape(
      value,
      ["id", "title", "location", "kind", "sections"],
      ["description"],
    ) &&
    id(value.id) &&
    text(value.title, 120) &&
    (!Object.hasOwn(value, "description") ||
      value.description === "" ||
      text(value.description, 512)) &&
    Array.isArray(value.sections) &&
    value.sections.length > 0 &&
    value.sections.length <= 8 &&
    value.sections.every(
      (section) =>
        shape(section, ["title", "items"]) &&
        text(section.title, 120) &&
        Array.isArray(section.items) &&
        section.items.length > 0 &&
        section.items.length <= 16 &&
        section.items.every(
          (item) =>
            shape(item, ["label", "value"]) &&
            text(item.label, 120) &&
            text(item.value, 512),
        ),
    )
  );
}

function unique(
  items: unknown[],
  check: (value: unknown) => value is { id: string },
) {
  return (
    items.every(check) &&
    new Set((items as { id: string }[]).map((item) => item.id)).size ===
      items.length
  );
}
const nodeId = (v: unknown): v is { id: string } =>
  Boolean(v && typeof v === "object" && "id" in v && id(v.id));

/** Native is the install authority; the actual renderer repeats the limited
 * structural checks before mounting any structured declaration. No callbacks,
 * arbitrary URLs, host data reads, HTML or component names beyond this set. */
export function validStructuredView(value: unknown): value is StructuredView {
  if (
    !shape(
      value,
      ["id", "title", "location", "kind", "nodes"],
      ["description"],
    ) ||
    !id(value.id) ||
    !text(value.title, 120) ||
    value.kind !== "structured" ||
    (value.location !== "repo.tab" &&
      value.location !== "myWork.queue" &&
      !passiveViewLocation(value.location)) ||
    (Object.hasOwn(value, "description") &&
      value.description !== "" &&
      !text(value.description, 512)) ||
    !Array.isArray(value.nodes) ||
    value.nodes.length < 1 ||
    value.nodes.length > 16 ||
    !unique(value.nodes, nodeId)
  )
    return false;
  const location = value.location;
  const ids = new Set<string>();
  const validNode = (node: unknown, child = false): boolean => {
    if (
      !shape(
        node,
        ["id", "type", "label"],
        [
          "columns",
          "rows",
          "value",
          "commandId",
          "enabled",
          "content",
          "children",
          "items",
        ],
      ) ||
      !id(node.id) ||
      !text(node.label, 120) ||
      ids.has(node.id) ||
      ids.size >= 16
    )
      return false;
    ids.add(node.id);
    switch (node.type) {
      case "progress":
        return (
          shape(node, ["id", "type", "label", "value"]) &&
          typeof node.value === "number" &&
          Number.isInteger(node.value) &&
          node.value >= 0 &&
          node.value <= 100
        );
      case "button":
        return (
          !child &&
          shape(node, ["id", "type", "label", "commandId", "enabled"]) &&
          typeof node.enabled === "boolean" &&
          (location === "repo.tab"
            ? repoRoute(node.commandId)
            : location === "myWork.queue" && workRoute(node.commandId))
        );
      case "checklist":
        return (
          !child &&
          (location === "repo.tab" || location === "myWork.queue") &&
          shape(node, ["id", "type", "label", "items"]) &&
          Array.isArray(node.items) &&
          node.items.length >= 1 &&
          node.items.length <= 16 &&
          unique(node.items, nodeId) &&
          node.items.every(
            (item) =>
              shape(item, ["id", "label", "checked"]) &&
              text(item.label, 120) &&
              typeof item.checked === "boolean",
          )
        );
      case "markdown": {
        if (
          !shape(node, ["id", "type", "label", "content"]) ||
          typeof node.content !== "string"
        )
          return false;
        const content = node.content;
        const lines = content.split("\n");
        return (
          content.trim().length > 0 &&
          new TextEncoder().encode(content).length <= 4096 &&
          lines.length <= 64 &&
          lines.every((line) => {
            // Allow empty lines, but never CR/tab, control, bidi, or broken UTF-16.
            return (
              new TextEncoder().encode(line).length <= 512 &&
              Array.from(line).every((ch) => {
                const code = ch.codePointAt(0)!;
                return !(
                  code <= 31 ||
                  (code >= 127 && code <= 159) ||
                  (code >= 0x202a && code <= 0x202e) ||
                  (code >= 0x2066 && code <= 0x2069) ||
                  code === 0xfeff ||
                  code === 0x061c ||
                  code === 0x200e ||
                  code === 0x200f ||
                  code === 0x2028 ||
                  code === 0x2029 ||
                  (code >= 0xd800 && code <= 0xdfff)
                );
              })
            );
          })
        );
      }
      case "stack":
        return (
          !child &&
          shape(node, ["id", "type", "label", "children"]) &&
          Array.isArray(node.children) &&
          node.children.length >= 1 &&
          node.children.length <= 8 &&
          node.children.every((entry) => validNode(entry, true))
        );
      case "table": {
        if (!shape(node, ["id", "type", "label", "columns", "rows"]))
          return false;
        const columns = node.columns,
          rows = node.rows;
        if (
          !Array.isArray(columns) ||
          columns.length < 1 ||
          columns.length > 8 ||
          !unique(columns, nodeId) ||
          !Array.isArray(rows) ||
          rows.length > 64 ||
          !unique(rows, nodeId)
        )
          return false;
        return (
          columns.every(
            (c) => shape(c, ["id", "label"]) && text(c.label, 120),
          ) &&
          rows.every(
            (r) =>
              shape(r, ["id", "cells"]) &&
              Array.isArray(r.cells) &&
              r.cells.length === columns.length &&
              r.cells.every((cell) => text(cell, 512)),
          )
        );
      }
      default:
        return false;
    }
  };
  return value.nodes.every((node) => validNode(node));
}
export type ViewButton = Extract<ViewNode, { type: "button" }>;
