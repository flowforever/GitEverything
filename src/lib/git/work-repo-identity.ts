import type { MyWorkItem, RepoOrigin } from "@/lib/git/types";

export type WorkRepoIdentity = Pick<
  MyWorkItem,
  "host" | "repoFullName" | "provider" | "url"
>;

/** A stored row is a hint; every axis of its live origin must agree. */
export function workRepoOriginMatches(
  item: WorkRepoIdentity,
  origin: RepoOrigin,
): boolean {
  let authority: string;
  try {
    const url = new URL(item.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    authority = url.host.toLowerCase();
  } catch {
    return false;
  }
  return (
    origin.host !== "" &&
    origin.authority !== "" &&
    origin.path !== "" &&
    origin.provider !== "" &&
    origin.host.toLowerCase() === item.host.toLowerCase() &&
    origin.authority.toLowerCase() === authority &&
    origin.path.toLowerCase() === item.repoFullName.toLowerCase() &&
    origin.provider === item.provider
  );
}
