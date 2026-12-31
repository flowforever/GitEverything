import { describe, expect, it } from "vitest";
import type { RegisteredReviewProfile } from "@/features/extensions/registry";
import {
  BUILTIN_REVIEW_PROFILE_IDS,
  localReviewSuggestion,
  resolveReviewProfileDraft,
  reviewProfileScope,
} from "@/features/extensions/review-profile-adapter";

const t = (value: string) => value;
const base =
  "Review this MR for correctness, edge cases, regressions and missing tests. Check changed behavior against the stated intent. Report concrete findings with evidence and exact file and line.";

describe("host-owned declarative Review Profile adapter", () => {
  it.each([
    [
      "auth test cache",
      " Pay extra attention to authentication and authorization boundaries.",
    ],
    [
      "coverage latency",
      " Pay extra attention to assertions and missing regression cases.",
    ],
    [
      "perf issue",
      " Pay extra attention to performance regressions and stale state.",
    ],
    ["<script>never echo untrusted prose</script>", ""],
  ])(
    "preserves the exact existing deterministic suggestion for %s",
    (title, suffix) => {
      expect(localReviewSuggestion(title, t)).toBe(base + suffix);
      expect(
        resolveReviewProfileDraft(
          { source: "builtin", id: BUILTIN_REVIEW_PROFILE_IDS.mr, title },
          t,
        ),
      ).toEqual({
        source: "builtin",
        id: BUILTIN_REVIEW_PROFILE_IDS.mr,
        name: "MR review",
        text: base + suffix,
      });
    },
  );

  it("local habits remain opt-in, deterministic recency only, and never mutate input", () => {
    const saved = Object.freeze([
      Object.freeze({ id: "one", name: "old", text: "Old", usedAt: 0 }),
      Object.freeze({ id: "two", name: "current", text: "Recent", usedAt: 10 }),
    ]);
    const input = {
      source: "builtin" as const,
      id: BUILTIN_REVIEW_PROFILE_IDS.habits,
      optedIn: false,
      saved,
      feedback: { acceptedDraft: 1, dismissedFinding: 2, editedPrompt: 0 },
    };
    expect(resolveReviewProfileDraft(input, t)).toBeNull();
    expect(
      resolveReviewProfileDraft({ ...input, optedIn: true, saved: [] }, t),
    ).toBeNull();
    expect(
      resolveReviewProfileDraft({ ...input, optedIn: true }, t)?.text,
    ).toBe(
      "Recent\nPrioritize concrete evidence and reduce false positives; state uncertainty when verification is incomplete.",
    );
    expect(
      resolveReviewProfileDraft(
        {
          ...input,
          optedIn: true,
          feedback: { acceptedDraft: 2, dismissedFinding: 2, editedPrompt: 0 },
        },
        t,
      )?.text,
    ).toBe("Recent");
    expect(saved.map((row) => row.id)).toEqual(["one", "two"]);
  });

  it("an external profile with a matching display id cannot acquire built-in authority", () => {
    const owner = {
      pluginId: "fixture.profile",
      displayName: "Fixture",
      version: "1.0.0",
      digest: "a".repeat(64),
    };
    const profile: RegisteredReviewProfile = {
      owner,
      identity: {
        ...owner,
        lockDigest: null,
        contributionId: BUILTIN_REVIEW_PROFILE_IDS.mr,
      },
      profile: {
        id: BUILTIN_REVIEW_PROFILE_IDS.mr,
        title: "MR review",
        prompt: "External text",
      },
    };
    expect(
      resolveReviewProfileDraft({ source: "extension", profile }, t),
    ).toEqual({
      source: "extension",
      profile,
      name: "MR review",
      text: "External text",
    });
    for (const prompt of [" ", "a".repeat(4001)]) {
      expect(
        resolveReviewProfileDraft(
          {
            source: "extension",
            profile: { ...profile, profile: { ...profile.profile, prompt } },
          },
          t,
        ),
      ).toBeNull();
    }
  });

  it("scope changes across repo, revision, comparison, provider and agent without reading Diff", () => {
    const context = {
      title: "Synthetic title",
      body: "Synthetic body",
      commitSubjects: [],
      repoPath: "/fixture",
      lens: "origin" as const,
      provider: "gitlab" as const,
      headSha: "a".repeat(40),
      comparisonKey: "base-head",
      loadDiff: async () => {
        throw Error("Scope must not read Git");
      },
    };
    const input = {
      context,
      prRef: "4",
      agent: "codex",
      providerName: "model",
    };
    const expected = reviewProfileScope(input);
    expect(expected).not.toBeNull();
    for (const change of [
      { context: { ...context, repoPath: "/another" } },
      { context: { ...context, headSha: "b".repeat(40) } },
      { context: { ...context, comparisonKey: "other" } },
      { context: { ...context, provider: "github" as const } },
      { agent: "different" },
      { providerName: "different model" },
      { prRef: "5" },
    ])
      expect(reviewProfileScope({ ...input, ...change })).not.toBe(expected);
    expect(
      reviewProfileScope({
        ...input,
        context: { ...context, headSha: undefined },
      }),
    ).toBeNull();
    expect(
      reviewProfileScope({
        ...input,
        context: { ...context, comparisonKey: undefined },
      }),
    ).toBeNull();
  });
});
