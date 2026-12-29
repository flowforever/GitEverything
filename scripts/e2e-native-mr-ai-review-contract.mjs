// Exact synthetic result/body contract for the native MR Review lane only.
export const NATIVE_REVIEW_SKILL="FixtureReviewSkill";
export const NATIVE_REVIEW_PROMPT_NAME="Fixture native review prompt";
export const NATIVE_REVIEW_PROMPT="FIXTURE_NATIVE_REVIEW_PROMPT";
export const NATIVE_REVIEW_SKILL_RESULT="### [LOW] [NEW] fixture.txt:1 — Fixture native skill result\nEvidence: synthetic after text.\nImpact: synthetic review only.";
export const NATIVE_REVIEW_PROMPT_RESULT="### [LOW] [NEW] fixture.txt:1 — Fixture native prompt result\nEvidence: synthetic after text. Reference !272 is synthetic.";
export const NATIVE_AI_REVIEW_POST_BODY="🤖 **GitDesktop AI review** · `fixture-model`\n\n---\n\n"+NATIVE_REVIEW_PROMPT_RESULT+"\n\n---\n\n_Posted by [GitDesktop](https://gitdesktop.app) — AI output, verify before acting on it._";
