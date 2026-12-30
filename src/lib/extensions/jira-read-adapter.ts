import {
  jiraIssueList,
  jiraIssueView,
  jiraProjectCatalog,
} from "@/lib/jira/api";
import {
  type jiraCredentialScope,
  withJiraCredentialScope,
} from "@/lib/jira/credential-scope";
import type { JiraIssueState } from "@/lib/jira/types";
import { JIRA_LINK_PROVIDER_ID } from "./work-item-link-adapter";

type CredentialScope = ReturnType<typeof jiraCredentialScope>;

/** Fixed trusted host read contribution for the existing Jira integration.
 * Core resolves the linked site/project, owns the credential revision, cache,
 * native IPC and account selection. Neither a manifest nor a caller-supplied
 * callback can register an alternate provider or acquire any write authority. */
export const hostJiraReads = Object.freeze({
  id: JIRA_LINK_PROVIDER_ID,
  authority: "host-current-jira-credential-generation" as const,
  contributes: Object.freeze([
    "repo.jira.issueQueue",
    "repo.jira.issueDetail",
    "review.jira.issuePreview",
    "review.jira.projectCatalog",
  ] as const),
  issueQueue(
    site: string,
    scope: CredentialScope,
    projectKey: string,
    state: JiraIssueState,
  ) {
    return withJiraCredentialScope(site, scope, () =>
      jiraIssueList(site, projectKey, state),
    );
  },
  issueDetail(site: string, scope: CredentialScope, key: string) {
    return withJiraCredentialScope(site, scope, () => jiraIssueView(site, key));
  },
  projectCatalog(site: string, scope: CredentialScope) {
    return withJiraCredentialScope(site, scope, () => jiraProjectCatalog(site));
  },
});
