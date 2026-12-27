import type { AiSettings } from "@/lib/ai/types";
import {
  feedbackPromptHint,
  type ReviewFeedback,
  type SavedReviewPrompt,
} from "@/lib/pulls/review-workbench";
import type { ReviewContext } from "@/lib/stores/reviews";
import type { RegisteredReviewProfile } from "./registry";

type Translate = (text: string) => string;

// Host-owned built-ins are not installed third-party packages. Their stable IDs
// cannot be supplied by the registry or disabled with Developer Mode.
export const BUILTIN_REVIEW_PROFILE_IDS = {
  mr: "core.review.from-mr",
  habits: "core.review.from-saved-prompts",
} as const;
export type BuiltinReviewProfileId =
  (typeof BUILTIN_REVIEW_PROFILE_IDS)[keyof typeof BUILTIN_REVIEW_PROFILE_IDS];

type BuiltinProfileRequest =
  | {
      source: "builtin";
      id: typeof BUILTIN_REVIEW_PROFILE_IDS.mr;
      title: string;
    }
  | {
      source: "builtin";
      id: typeof BUILTIN_REVIEW_PROFILE_IDS.habits;
      optedIn: boolean;
      saved: readonly SavedReviewPrompt[];
      feedback: ReviewFeedback;
    };
type ExtensionProfileRequest = {
  source: "extension";
  profile: RegisteredReviewProfile;
};
type ProfileRequest = BuiltinProfileRequest | ExtensionProfileRequest;

export type ReviewProfileDraft =
  | {
      source: "builtin";
      id: BuiltinReviewProfileId;
      name: string;
      text: string;
    }
  | {
      source: "extension";
      profile: RegisteredReviewProfile;
      name: string;
      text: string;
    };

export function localReviewSuggestion(title: string, t: Translate) {
  const emphasis = /auth|permission|security/i.test(title)
    ? t(" Pay extra attention to authentication and authorization boundaries.")
    : /test|coverage/i.test(title)
      ? t(" Pay extra attention to assertions and missing regression cases.")
      : /perf|cache|latency/i.test(title)
        ? t(" Pay extra attention to performance regressions and stale state.")
        : "";
  return (
    t(
      "Review this MR for correctness, edge cases, regressions and missing tests. Check changed behavior against the stated intent. Report concrete findings with evidence and exact file and line.",
    ) + emphasis
  );
}

/** Common host draft adapter. No provider calls, storage writes, file reads or
 * network. External entries are already derived from the native registry; this
 * only copies bounded declaration text and retains their immutable identity.
 * The built-in habit profile requires explicit existing opt-in. */
export function resolveReviewProfileDraft(
  request: ProfileRequest,
  t: Translate,
): ReviewProfileDraft | null {
  if (request.source === "extension") {
    const { profile } = request;
    if (!profile.profile.prompt.trim() || profile.profile.prompt.length > 4000)
      return null;
    return {
      source: "extension",
      profile,
      name: profile.profile.title,
      text: profile.profile.prompt,
    };
  }
  if (request.id === BUILTIN_REVIEW_PROFILE_IDS.mr)
    return {
      source: "builtin",
      id: request.id,
      name: t("MR review"),
      text: localReviewSuggestion(request.title, t),
    };
  if (!request.optedIn || !request.saved.length) return null;
  const latest = [...request.saved].sort(
    (a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0),
  )[0];
  const hint = feedbackPromptHint(request.feedback);
  return {
    source: "builtin",
    id: request.id,
    name: t("My review checklist"),
    text: (latest?.text ?? "") + (hint ? "\n" + t(hint) : ""),
  };
}

/** Exact in-memory scope for an external profile draft. The existing host
 * provider still owns execution. Never log or persist this tuple. */
export function reviewProfileScope({
  context,
  prRef,
  agent,
  providerName,
  promptAi,
}: {
  context: ReviewContext;
  prRef: string;
  agent?: string | null;
  providerName?: string;
  promptAi?: AiSettings;
}): string | null {
  if (!context.headSha || !context.comparisonKey || !context.repoPath)
    return null;
  return JSON.stringify([
    context.repoPath,
    context.lens,
    context.provider ?? null,
    context.headSha,
    context.comparisonKey,
    prRef,
    agent ?? null,
    providerName ?? null,
    promptAi?.provider ?? null,
    promptAi?.model ?? null,
    promptAi?.cliPath ?? null,
    promptAi?.ollamaBaseUrl ?? null,
    promptAi?.openaiCompatibleBaseUrl ?? null,
    promptAi?.cliRepoAware ?? null,
  ]);
}
