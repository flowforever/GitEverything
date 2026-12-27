// Fixed full contract layers. Raw Vitest archive, source tree, run and job
// verification remain independent; renderer and native are not inferred.
import assert from "node:assert/strict";

const titles = (path, names) =>
  names.map((title) => Object.freeze([path, title]));
export const MR_METADATA_CONTRACT_POLICIES = Object.freeze({
  "GE-MR-001": Object.freeze([
    ...titles("src/test/review-mr-link-tabs.test.tsx", [
      "opens a different project by its verified clone, not by the MR number alone",
      "uses the selected default Review clone across projects",
      "opens a discussion permalink in the target Review tab",
      "passes only the canonical MR URL when resolving links from another configured host",
      "does not open a late result after leaving the review",
    ]),
    ...titles("src/test/browser-mr-handoff.test.tsx", [
      "records failed lookups without opening any tab",
      "adds one verified background tab without changing active view",
    ]),
    ...titles("src/test/mr-notification-navigation.test.tsx", [
      "opens a notification in a Review tab, closes the menu and reuses the tab",
      "keeps the notification's destination and cannot confuse equal numbers in different projects",
      "does not land an older notification after the user navigates away",
    ]),
    ...titles("src/test/mywork-existing-checkout.test.tsx", [
      "opens and reuses the exact My Work MR document from its live verified checkout",
    ]),
    ...titles("src/test/pr-list-state-tabs.test.tsx", [
      "opens the exact Repo MR row as one host-repository-iid document and deduplicates a repeated selection",
    ]),
  ]),
  "GE-MR-002": Object.freeze([
    ...titles("src/test/review-nav-metadata.test.tsx", [
      "preserves full branch names for tooltips and copy, while source takes the shrinkable slot",
      "discloses full metadata and both copy actions in narrow allocated space, then restores inline",
    ]),
    ...titles("src/test/review-branch-copy.test.tsx", [
      "copies the full source and target branch names independently",
    ]),
    ...titles("src/test/labels-popover.test.tsx", [
      "finds a long label at the end of the list without losing checked drafts",
    ]),
    ...titles("src/test/attachment-pr-view.test.tsx", [
      "copies the full MR URL without opening the browser",
      "distinguishes my review from unmet approval requirements in MR Detail",
      "renders exact MR description author participants labels and formal approvals without confusing known failure and empty checks",
      "discloses unknown reviewer and approval reads and never treats unknown pipeline as success or known empty",
      "opens checks from the standalone pipeline status row",
      "keeps metadata visible and updates it when a different MR loads",
    ]),
  ]),
});
export function verifyMrMetadataContractCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Object.hasOwn(MR_METADATA_CONTRACT_POLICIES, id),
    "Unsupported full contract case",
  );
  const expected = MR_METADATA_CONTRACT_POLICIES[id];
  assert.ok(
    Number.isSafeInteger(report.actualTests?.total) &&
      report.actualTests.total >= expected.length,
  );
  assert.equal(report.actualTests.passed, report.actualTests.total);
  assert.equal(report.actualTests.failed, 0);
  assert.equal(report.actualTests.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1, "Missing/duplicate Case");
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(
    c.assertions.length,
    expected.length,
    "Missing/extra named tests",
  );
  for (const [path, title] of expected) {
    const found = c.assertions.filter(
      (a) => a.path === path && a.title === title,
    );
    assert.equal(found.length, 1, "Missing/duplicate named test " + title);
    assert.equal(found[0].status, "passed");
    assert.ok(found[0].fullName?.endsWith(title));
  }
}
