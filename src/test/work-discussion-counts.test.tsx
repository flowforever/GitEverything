import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkDiscussionCount } from "@/features/mywork/WorkItemMetadata";
import { workDiscussionBatches } from "@/lib/git/queries/work-discussion-counts";
import type { MyWorkItem } from "@/lib/git/types";

const row = (
  provider: MyWorkItem["provider"],
  url: string,
  updatedAt = "1",
) => ({
  provider,
  url,
  updatedAt,
  isPullRequest: true,
});
const gh = "https://github.example.test/team/demo/pull/42";
const gl = "https://git.example.test/group/demo/-/merge_requests/42";
const bb = "https://bitbucket.org/team/demo/pull-requests/42";
const accounts = {
  github: [{ host: "github.example.test", login: "reviewer" }],
  gitlab: [{ host: "git.example.test", login: "reviewer", accountId: "42" }],
};

describe("MR discussion metadata", () => {
  it("batches only known MR viewer/host pairs and enables visible batches", () => {
    const rows = [
      row("github", gh),
      row("gitlab", gl),
      row("bitbucket", bb),
      row("gitlab", "https://unconfigured.test/group/demo/-/merge_requests/42"),
      {
        ...row("github", "https://github.example.test/team/demo/issues/42"),
        isPullRequest: false,
      },
      row("github", "https://someone@github.example.test/team/demo/pull/99"),
      row("github", gh),
    ];
    const batches = workDiscussionBatches(rows, new Set([gh, bb]), accounts);
    expect(batches).toMatchObject([
      { provider: "github", login: "reviewer", urls: [gh], enabled: true },
      { provider: "gitlab", accountId: "42", urls: [gl], enabled: false },
    ]);
  });
  it("deduplicates URLs, bounds requests and changes cache identity on newer updates", () => {
    const rows = Array.from({ length: 21 }, (_, i) =>
      row("github", `https://github.example.test/team/demo/pull/${i + 1}`),
    );
    const before = workDiscussionBatches(
      rows,
      new Set(rows.map((r) => r.url)),
      accounts,
    );
    expect(before).toHaveLength(3);
    expect(before.every((batch) => batch.urls.length <= 8)).toBe(true);
    const updated = rows.map((r, i) =>
      i === 0 ? { ...r, updatedAt: "2" } : r,
    );
    const after = workDiscussionBatches(
      updated,
      new Set(rows.map((r) => r.url)),
      accounts,
    );
    expect(after[0].batch).not.toEqual(before[0].batch);
    expect(
      workDiscussionBatches([row("gitlab", gl)], new Set([gl]), {
        ...accounts,
        gitlab: [{ host: "git.example.test", login: "reviewer" }],
      }),
    ).toEqual([]);
  });
  it("keeps actual Cloud rows unknown until the viewer and exact raw revision source is wired", () => {
    const cloud = row("bitbucket", bb, "2026-01-01T12:00:00.123Z");
    expect(workDiscussionBatches([cloud], new Set([bb]), accounts)).toEqual([]);
  });
  it("renders a verified zero differently from an unknown count", () => {
    const { rerender } = render(<WorkDiscussionCount count={0} />);
    expect(
      screen.getByRole("img", { name: "0 discussion threads" }),
    ).toHaveTextContent("0");
    rerender(<WorkDiscussionCount />);
    expect(
      screen.getByRole("img", { name: "Discussion threads: Not available" }),
    ).toHaveTextContent("—");
    rerender(<WorkDiscussionCount count={1} />);
    expect(
      screen.getByRole("img", { name: "1 discussion thread" }),
    ).toHaveTextContent("1");
  });
});
