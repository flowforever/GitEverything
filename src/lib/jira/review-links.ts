import { createContext } from "react";
import {
  hostWorkItemLinks,
  JIRA_LINK_PROVIDER_ID,
  type WorkItemTextSegment,
} from "@/lib/extensions/work-item-link-adapter";
import { jiraBrowserUrl } from "./connection";

export interface ReviewJiraContext {
  resolveSite: (key: string) => string | undefined;
  preview: (
    key: string,
    anchor: HTMLAnchorElement,
    mode: "pointer" | "focus",
  ) => void;
  leave: (anchor: HTMLAnchorElement, mode: "pointer" | "focus") => void;
  openInBrowser: (url: string) => void;
}
export const ReviewJiraLinks = createContext<ReviewJiraContext | null>(null);
/** Compatibility entry point; the host provider owns recognition policy,
 * while the caller owns the current exact project/credential resolver. */
export function jiraPlainTextSegments(
  text: string,
  project: string | ((key: string) => string | undefined),
): WorkItemTextSegment[] {
  return hostWorkItemLinks.reviewText(
    JIRA_LINK_PROVIDER_ID,
    text,
    project,
    "plain",
  );
}

/** Runs only on already sanitized Markdown. Existing links and code spans are
 * not candidates. Strip any user-supplied marker before inserting new links. */
export function linkifyReviewJiraHtml(
  html: string,
  resolveSite: (key: string) => string | undefined,
): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  for (const element of root.querySelectorAll("[data-review-jira-key]"))
    element.removeAttribute("data-review-jira-key");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
  for (const node of textNodes) {
    if (
      node.parentElement?.closest(
        "a, code, pre, kbd, samp, button, style, script, textarea",
      )
    )
      continue;
    const parts = hostWorkItemLinks.reviewText(
      JIRA_LINK_PROVIDER_ID,
      node.data,
      resolveSite,
      "sanitized-text-node",
    );
    if (!parts.some((part) => part.key)) continue;
    const replacement = document.createDocumentFragment();
    for (const part of parts) {
      const site = part.key ? resolveSite(part.key) : undefined;
      if (!part.key || !site) {
        replacement.append(document.createTextNode(part.text));
        continue;
      }
      const anchor = document.createElement("a");
      anchor.href = jiraBrowserUrl(site, part.key);
      anchor.dataset.reviewJiraKey = part.key;
      anchor.textContent = part.text;
      replacement.append(anchor);
    }
    node.replaceWith(replacement);
  }
  return template.innerHTML;
}
