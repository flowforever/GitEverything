import type {
  WorkCategory,
  WorkCustomFilter,
  WorkQueueId,
} from "@/lib/git/types/gitlab-work";

export const WORK_CATEGORIES = [
  { value: "mine", label: "My Merge Requests" },
  { value: "watched", label: "Watched" },
  { value: "team", label: "Team Merge Requests" },
  { value: "mentioned", label: "Mentioned Me" },
  { value: "todos", label: "Todos" },
  { value: "issues", label: "Issues" },
] as const satisfies readonly { value: WorkCategory; label: string }[];

export const NO_CUSTOM_WORK_FILTERS: readonly WorkCustomFilter[] = [];

export function workQueueItems(filters: readonly WorkCustomFilter[]) {
  return WORK_CATEGORIES.flatMap<{
    value: WorkQueueId;
    label: string;
    icon: WorkCategory;
    custom?: boolean;
  }>((entry) => [
    { ...entry, icon: entry.value },
    ...(entry.value === "team"
      ? filters.map((filter) => ({
          value: filter.id,
          label: filter.name,
          icon: "team" as const,
          custom: true,
        }))
      : []),
  ]);
}

/** The list schema belongs to the selected queue, not to expanded or filtered
 * rows. In particular, collapsing all repositories must never turn an MR
 * queue (including Mentioned Me) into an issue list. */
export type WorkListPresentation = {
  title: "Issue" | "Merge request" | "Pull / merge request";
  pipeline: boolean;
};

export function workListPresentation(
  category: WorkQueueId,
  sources: { gitlab: boolean; github: boolean },
): WorkListPresentation {
  return category === "issues"
    ? { title: "Issue", pipeline: false }
    : {
        title: sources.github ? "Pull / merge request" : "Merge request",
        pipeline: sources.gitlab,
      };
}
