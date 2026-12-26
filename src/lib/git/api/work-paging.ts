import { recordDiagnostic } from "@/lib/diagnostics";
import { invoke } from "@/lib/tauri/invoke";
import type { ForgeProvider, MyWorkItem, MyWorkPage } from "../types";
import type { GitLabWorkSection, MrListStatus } from "../types/gitlab-work";

export type WorkAccount = { host: string; login: string | null };
export type PersonalWorkScope = "mine" | "assigned" | "reviewing" | "authored";

export interface WorkRepoPageRequest {
  provider: ForgeProvider;
  host: string;
  repoFullName: string;
  login: string | null;
  section: GitLabWorkSection;
  status: MrListStatus;
  labels: string[];
  watchedUrls: string[];
  query: string;
  author: string | null;
  label: string | null;
  knownUrls: string[];
  cursor: string | null;
  /** Remaining rows for a single 200-row UI action. */
  limit?: number;
}
export interface WorkRepoPage {
  items: MyWorkItem[];
  nextCursor: string | null;
}

export async function githubWorkAccounts() {
  recordDiagnostic("github_work_accounts_started");
  try {
    const result = await invoke<WorkAccount[]>("github_work_accounts");
    recordDiagnostic("github_work_accounts_loaded");
    return result;
  } catch (error) {
    recordDiagnostic("github_work_accounts_failed");
    throw error;
  }
}
export async function githubWorkItems(
  accounts: WorkAccount[],
  section: PersonalWorkScope,
  status: MrListStatus,
) {
  recordDiagnostic("github_work_items_started");
  try {
    const result = await invoke<MyWorkPage>("github_work_items", {
      accounts,
      section,
      status,
    });
    recordDiagnostic("github_work_items_loaded");
    return result;
  } catch (error) {
    recordDiagnostic("github_work_items_failed");
    throw error;
  }
}
export async function workRepoPage(request: WorkRepoPageRequest) {
  recordDiagnostic("work_repo_page_started");
  try {
    const result = await invoke<WorkRepoPage>("work_repo_page", { request });
    recordDiagnostic("work_repo_page_loaded");
    return result;
  } catch (error) {
    recordDiagnostic("work_repo_page_failed");
    throw error;
  }
}
