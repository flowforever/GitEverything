import {
  jiraProviderPlainTextSegments,
  jiraProviderProjectKeys,
  jiraTextSegments,
} from "@/lib/jira/link-provider";

/** Deliberately internal host contract. A manifest cannot register a provider
 * or supply a matcher/function; only trusted built-in implementations appear
 * in this registry. Account selection, link URL construction, preview/read
 * permissions and navigation remain in the existing Core surfaces. */
export const JIRA_LINK_PROVIDER_ID = "ge.jira" as const;

export type WorkItemTextSegment = { text: string; key?: string };
export interface WorkItemRefSource {
  label: string;
  text: string | null | undefined;
}
export interface WorkItemReference {
  providerId: typeof JIRA_LINK_PROVIDER_ID;
  kind: "jira";
  key: string;
  sourceLabel: string;
}

type ReviewProject = string | ((key: string) => string | undefined);
type ReviewTextSurface = "plain" | "sanitized-text-node";

type HostWorkItemLinkProvider = {
  id: typeof JIRA_LINK_PROVIDER_ID;
  kind: "jira";
  contributes: readonly [
    "repo.linkedReferences",
    "review.plainTextLinks",
    "review.sanitizedMarkdownLinks",
  ];
  authority: "host-current-linked-project-or-resolver";
  projectKeys: (
    text: string | null | undefined,
    projectKey: string,
  ) => string[];
  plainReviewText: (
    text: string,
    project: ReviewProject,
  ) => WorkItemTextSegment[];
  sanitizedReviewText: (
    text: string,
    project: ReviewProject,
  ) => WorkItemTextSegment[];
};

const jira: HostWorkItemLinkProvider = Object.freeze({
  id: JIRA_LINK_PROVIDER_ID,
  kind: "jira",
  contributes: Object.freeze([
    "repo.linkedReferences",
    "review.plainTextLinks",
    "review.sanitizedMarkdownLinks",
  ] as const),
  authority: "host-current-linked-project-or-resolver",
  projectKeys: jiraProviderProjectKeys,
  plainReviewText: jiraProviderPlainTextSegments,
  sanitizedReviewText: jiraTextSegments,
});

function provider(id: string): HostWorkItemLinkProvider | null {
  return id === jira.id ? jira : null;
}

/** The only observable outputs are pure link candidates. No arbitrary URL,
 * command or provider callbacks can be injected by third-party packages. */
export const hostWorkItemLinks = Object.freeze({
  projectKeys(
    id: string,
    text: string | null | undefined,
    projectKey: string,
  ): string[] {
    const registered = provider(id);
    return registered?.contributes.includes("repo.linkedReferences")
      ? registered.projectKeys(text, projectKey)
      : [];
  },
  projectReferences(
    id: string,
    projectKey: string | null | undefined,
    sources: readonly WorkItemRefSource[],
  ): WorkItemReference[] {
    const registered = provider(id);
    if (
      !registered?.contributes.includes("repo.linkedReferences") ||
      !projectKey
    )
      return [];
    const seen = new Set<string>();
    const result: WorkItemReference[] = [];
    for (const source of sources) {
      for (const key of registered.projectKeys(source.text, projectKey)) {
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({
          providerId: registered.id,
          kind: registered.kind,
          key,
          sourceLabel: source.label,
        });
      }
    }
    return result;
  },
  reviewText(
    id: string,
    text: string,
    project: ReviewProject,
    surface: ReviewTextSurface,
  ): WorkItemTextSegment[] {
    const registered = provider(id);
    if (registered) {
      if (
        surface === "plain" &&
        registered.contributes.includes("review.plainTextLinks")
      )
        return registered.plainReviewText(text, project);
      if (
        surface === "sanitized-text-node" &&
        registered.contributes.includes("review.sanitizedMarkdownLinks")
      )
        return registered.sanitizedReviewText(text, project);
    }
    // An unsupported provider/surface leaves the original text available.
    return text ? [{ text }] : [];
  },
});
