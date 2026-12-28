import type {
  ExtensionSummary,
  StructuredView,
} from "@/features/extensions/api";

export function structuredPlugin(
  location: StructuredView["location"] = "repo.tab",
): ExtensionSummary {
  return {
    id: "fixture.structured",
    displayName: "Fixture structured",
    publisher: "fixture",
    version: "1.0.0",
    runtimeKind: "declarative",
    source: "local-directory",
    digest: "a".repeat(64),
    enabled: true,
    builtIn: false,
    permissions: [],
    contributes: {
      views: [
        {
          id: "structured",
          title: "Fixture structured view",
          location,
          kind: "structured",
          nodes: [
            {
              type: "table",
              id: "rows",
              label: "Fixture records",
              columns: [
                { id: "name", label: "Name" },
                { id: "state", label: "State" },
              ],
              rows: [
                { id: "zeta", cells: ["Zeta", "Ready"] },
                { id: "alpha", cells: ["Alpha", "Pending"] },
                {
                  id: "literal",
                  cells: ["<img src=x onerror=alert(1)>", "Literal"],
                },
              ],
            },
            {
              type: "progress",
              id: "progress",
              label: "Fixture progress",
              value: 45,
            },
            {
              type: "button",
              id: "navigate",
              label:
                location === "repo.tab"
                  ? "Open fixture History"
                  : "Open fixture Mentioned",
              commandId:
                location === "repo.tab" ? "repo.history" : "myWork.mentioned",
              enabled: true,
            },
            {
              type: "button",
              id: "disabled",
              label: "Disabled fixture action",
              commandId:
                location === "repo.tab" ? "repo.worktrees" : "myWork.todos",
              enabled: false,
            },
          ],
        },
      ],
    },
  };
}
