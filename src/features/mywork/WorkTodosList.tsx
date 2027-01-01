import { CheckIcon } from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { ListRowSkeletons } from "@/components/list-row-skeleton";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import { presentError } from "@/lib/error-summary";
import type { useGitLabWorkTodos } from "@/lib/git/queries/gitlab-work";
import { useWorkDiscussionCounts } from "@/lib/git/queries/work-discussion-counts";
import type { WorkTodo } from "@/lib/git/types/gitlab-work";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { parseableDate } from "@/lib/time";
import { WorkDiscussionCount, WorkItemMetadata } from "./WorkItemMetadata";

const TODO_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_5rem] @min-[40rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,15%)_5rem]";

const keyOf = (todo: WorkTodo) => `${todo.host}:${todo.id}`;
const rowId = (todo: WorkTodo) =>
  `work-todo-${encodeURIComponent(keyOf(todo))}`;

export function WorkTodosList({
  query,
  connected,
  sourcesPending,
  filter,
  completing,
  completionNotice,
  onComplete,
  onRetry,
  onOpen,
}: {
  query: ReturnType<typeof useGitLabWorkTodos>;
  connected: boolean;
  sourcesPending: boolean;
  filter: string;
  completing: boolean;
  completionNotice: string | null;
  onComplete: (todo: WorkTodo) => void;
  onRetry: () => void;
  onOpen: (todo: WorkTodo) => void;
}) {
  const t = useT();
  const [active, setActive] = useState<string | null>(null);
  const q = filter.trim().toLowerCase();
  const rows = (query.data?.items ?? []).filter((todo) =>
    `${todo.title} ${todo.item?.repoFullName ?? ""} ${todo.host} ${todo.item?.number ?? ""}`
      .toLowerCase()
      .includes(q),
  );
  const mrRows = rows.flatMap((todo) =>
    todo.item?.isPullRequest ? [todo.item] : [],
  );
  const discussionCounts = useWorkDiscussionCounts(
    connected ? mrRows : [],
    new Set(mrRows.map((item) => item.url)),
  );
  const index = rows.findIndex((todo) => keyOf(todo) === active);
  useHotkeyAction(
    "work-open-selected",
    () => {
      if (rows[index]) onOpen(rows[index]);
    },
    index >= 0,
  );
  useHotkeyAction(
    "work-complete-todo",
    () => {
      if (rows[index]) onComplete(rows[index]);
    },
    index >= 0 && !completing && !query.isPaused,
  );
  const arrows = listKeyboardNav({
    items: rows,
    activeIndex: index,
    ignoreTextEntry: true,
    onActivate: (todo) => {
      setActive(keyOf(todo));
      document.getElementById(rowId(todo))?.focus();
    },
  });
  // Match the MR list's panel, header typography and independent scroll
  // region, including loading and empty states. Todos retain their own
  // semantics and actions rather than borrowing MR-only status columns.
  const table = (content: ReactNode) => (
    <div
      data-work-todo-table=""
      className="work-list @container/work-list flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border"
    >
      <div
        aria-hidden
        className={`${TODO_COLUMNS} min-h-8 shrink-0 items-center gap-2 border-b bg-muted/50 px-3 py-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase`}
      >
        <span>{t("To-dos")}</span>
        <span className="hidden @min-[40rem]/work-list:inline">
          {t("Updated")}
        </span>
        <span className="text-end">{t("Actions")}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>
    </div>
  );
  if (sourcesPending || (connected && query.isPending && !query.isPaused))
    return table(<ListRowSkeletons rows={8} lines={1} name="to-dos" />);
  if (!connected)
    return table(
      <p className="p-6 text-center text-xs text-muted-foreground">
        Connect GitLab in Settings → Accounts to see your to-dos.
      </p>,
    );
  if (query.isError && !query.data)
    return table(
      <div className="grid justify-items-center gap-3 p-6 text-xs">
        <p>{presentError(query.error).summary}</p>
        <Button size="sm" onClick={onRetry}>
          {t("Retry")}
        </Button>
      </div>,
    );
  if (query.isPaused && !query.data)
    return table(
      <p className="p-6 text-center text-xs text-muted-foreground">
        Your to-dos will load when the connection returns.
      </p>,
    );
  return table(
    <>
      {completionNotice && (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          {completionNotice}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="p-6 text-center text-xs text-muted-foreground">
          {q
            ? "No to-dos match."
            : query.data?.truncated
              ? "Some to-dos could not be loaded."
              : "No pending to-dos."}
        </p>
      ) : (
        <div role="list" aria-label="GitLab to-dos" onKeyDown={arrows}>
          {rows.map((todo) => (
            <div
              role="listitem"
              key={keyOf(todo)}
              data-work-todo-row=""
              className={`${TODO_COLUMNS} min-h-[52px] items-center gap-x-2 gap-y-1 border-b px-3 py-1.5 text-xs hover:bg-muted/60`}
            >
              <button
                type="button"
                id={rowId(todo)}
                onClick={() => {
                  setActive(keyOf(todo));
                  onOpen(todo);
                }}
                className="col-start-1 row-start-1 min-w-0 text-left text-xs focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="block truncate text-sm font-bold">
                  {todo.title}
                </span>
                {todo.item && (
                  <span className="mt-1 block">
                    <WorkItemMetadata item={todo.item} />
                  </span>
                )}
                <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span>{todo.action.replaceAll("_", " ")}</span>
                  <span className="min-w-0 truncate">{todo.host}</span>
                  <span>{todo.targetType}</span>
                  {(todo.item?.isPullRequest ||
                    todo.targetType === "MergeRequest") && (
                    <WorkDiscussionCount
                      count={discussionCounts.get(todo.item?.url ?? todo.url)}
                    />
                  )}
                </span>
              </button>
              <span className="col-start-1 row-start-2 min-w-0 truncate text-[11px] text-muted-foreground @min-[40rem]/work-list:col-start-2 @min-[40rem]/work-list:row-start-1">
                {parseableDate(todo.updatedAt) && (
                  <RelativeTime date={todo.updatedAt} />
                )}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={completing || query.isPaused}
                aria-label={`Mark complete: ${todo.title}`}
                className="col-start-2 row-span-2 row-start-1 justify-self-end @min-[40rem]/work-list:col-start-3 @min-[40rem]/work-list:row-span-1"
                onClick={() => onComplete(todo)}
              >
                <CheckIcon />
                {t("Done")}
              </Button>
            </div>
          ))}
        </div>
      )}
    </>,
  );
}
