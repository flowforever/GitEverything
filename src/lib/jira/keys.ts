import {
  hostWorkItemLinks,
  JIRA_LINK_PROVIDER_ID,
} from "@/lib/extensions/work-item-link-adapter";

/** Compatibility entry point for existing branch/commit/PR reference consumers.
 * The host-owned Jira contribution preserves the original linked-project-only
 * grammar and first-occurrence ordering. */
export function extractJiraKeys(
  text: string | null | undefined,
  projectKey: string,
): string[] {
  return hostWorkItemLinks.projectKeys(JIRA_LINK_PROVIDER_ID, text, projectKey);
}
