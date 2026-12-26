import { recordDiagnostic } from "@/lib/diagnostics";
import { invoke } from "@/lib/tauri/invoke";
import type { MyWorkPage } from "../types/forge-repos";
import type {
  GitLabWorkSection,
  MrListStatus,
  WatchedMergeRequest,
  WorkMergeRequestStatus,
  WorkTodoPage,
} from "../types/gitlab-work";

export const gitlabWorkHosts = () => invoke<string[]>("gitlab_work_hosts");
export const gitlabWorkAccounts = () =>
  invoke<{ host: string; login: string | null; accountId?: string | null }[]>(
    "gitlab_work_accounts",
  );
export const gitlabWorkItems = async (
  section: GitLabWorkSection,
  labels: string[],
  status: MrListStatus = "open",
  watchedUrls: string[] = [],
) => {
  const scope =
    section === "assigned" || section === "reviewing" || section === "authored";
  if (scope) recordDiagnostic("work_overview_api_started");
  try {
    const result = await invoke<MyWorkPage>("gitlab_work_items", {
      section,
      labels,
      status,
      watchedUrls,
    });
    if (scope) recordDiagnostic("work_overview_api_loaded");
    return result;
  } catch (error) {
    if (scope) recordDiagnostic("work_overview_api_failed");
    throw error;
  }
};
export const gitlabClipboardMergeRequestUrl = () =>
  invoke<string | null>("gitlab_work_clipboard_url");
// This command fetches an exact MR; Watch MR persists its result separately.
export const gitlabResolveMergeRequest = (
  url: string,
  checkParticipation = false,
) =>
  invoke<WatchedMergeRequest>(
    "gitlab_work_watch_mr",
    checkParticipation ? { url, checkParticipation } : { url },
  );
export const gitlabWatchMergeRequest = gitlabResolveMergeRequest;
export const gitlabWorkTodos = () => invoke<WorkTodoPage>("gitlab_work_todos");
export const gitlabWorkTodoDone = (host: string, id: string) =>
  invoke<void>("gitlab_work_todo_done", { host, id });

export const gitlabWorkMrStatuses = (urls: string[]) =>
  invoke<WorkMergeRequestStatus[]>("gitlab_work_mr_statuses", { urls });
