import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/runtime";
import type { StructuredView, ViewNode } from "./api";
import { type ViewButton, validStructuredView } from "./structured-view";

function TableNode({ node }: { node: Extract<ViewNode, { type: "table" }> }) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{
    columnId: string;
    descending: boolean;
  } | null>(null);
  const needle = search.trim().toLocaleLowerCase();
  const rows = node.rows.filter(
    (row) =>
      !needle ||
      row.cells.some((cell) => cell.toLocaleLowerCase().includes(needle)),
  );
  const sortIndex = sort
    ? node.columns.findIndex((column) => column.id === sort.columnId)
    : -1;
  if (sort && sortIndex >= 0)
    rows.sort((a, b) => {
      const cmp = a.cells[sortIndex]!.localeCompare(
        b.cells[sortIndex]!,
        undefined,
        { numeric: true },
      );
      return sort.descending ? -cmp : cmp;
    });
  return (
    <section className="min-w-0 space-y-2">
      <h4 className="text-sm font-semibold break-words">{node.label}</h4>
      <Input
        aria-label={`${t("Search table")}: ${node.label}`}
        maxLength={120}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t("Search table")}
      />
      <div className="overflow-auto rounded-md border">
        <table className="w-full text-xs" aria-label={node.label}>
          <thead>
            <tr>
              {node.columns.map((column) => (
                <th
                  scope="col"
                  key={column.id}
                  aria-sort={
                    sort?.columnId === column.id
                      ? sort.descending
                        ? "descending"
                        : "ascending"
                      : "none"
                  }
                  className="border-b text-left"
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setSort((old) => ({
                        columnId: column.id,
                        descending:
                          old?.columnId === column.id ? !old.descending : false,
                      }))
                    }
                  >
                    {column.label}
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b last:border-0">
                {row.cells.map((cell, index) => (
                  <td
                    key={node.columns[index]!.id}
                    className="p-2 align-top break-words"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p role="status" className="p-3 text-muted-foreground text-xs">
            {t("No matching rows.")}
          </p>
        )}
      </div>
    </section>
  );
}

/** Direct host components only. Inputs and sorting stay in local renderer
 * memory, never sent to a package, process, provider or other origin. */
export function StructuredViewContent({
  view,
  onAction,
  busy = false,
}: {
  view: StructuredView;
  onAction?: (node: ViewButton) => void;
  busy?: boolean;
}) {
  const t = useT();
  if (!validStructuredView(view))
    return <p role="status">{t("Unsupported extension view.")}</p>;
  return (
    <div className="min-w-0 space-y-4">
      <p className="text-xs text-muted-foreground">
        {t(
          "Package-provided data. Search and sort locally; buttons can only open permitted host views.",
        )}
      </p>
      {view.nodes.map((node) => {
        switch (node.type) {
          case "table":
            return <TableNode key={node.id} node={node} />;
          case "progress":
            return (
              <section key={node.id} className="space-y-1">
                <div className="flex justify-between gap-2 text-xs">
                  <span>{node.label}</span>
                  <span>{node.value}%</span>
                </div>
                <progress
                  className="h-2 w-full accent-primary"
                  aria-label={node.label}
                  max={100}
                  value={node.value}
                />
              </section>
            );
          case "button": {
            // The package label is untrusted. The actual Host target is
            // independently disclosed, not an arbitrary executable name.
            const targets = {
              "repo.changes": t("Repository Changes"),
              "repo.history": t("Repository History"),
              "repo.worktrees": t("Repository Worktrees"),
              "myWork.mine": t("My merge requests"),
              "myWork.mentioned": t("Mentioned Me"),
              "myWork.watched": t("Watched merge requests"),
              "myWork.issues": t("Issues"),
              "myWork.todos": t("To-dos"),
            } as const;
            return (
              <div key={node.id} className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!node.enabled || !onAction || busy}
                  onClick={() => onAction?.(node)}
                >
                  {node.label}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {t("Host destination")}: {targets[node.commandId]}
                </span>
              </div>
            );
          }
        }
      })}
    </div>
  );
}
