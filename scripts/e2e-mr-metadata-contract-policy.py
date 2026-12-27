"""Fixed complete Linux contract checks; actual raw archive remains required."""
from types import MappingProxyType
def _titles(path,names):
    return frozenset((path,name) for name in names)
MR_METADATA_CONTRACT_POLICY=MappingProxyType({
    "GE-MR-001": (
        _titles("src/test/review-mr-link-tabs.test.tsx",(
            "opens a different project by its verified clone, not by the MR number alone",
            "uses the selected default Review clone across projects",
            "opens a discussion permalink in the target Review tab",
            "passes only the canonical MR URL when resolving links from another configured host",
            "does not open a late result after leaving the review",
        )) |
        _titles("src/test/browser-mr-handoff.test.tsx",(
            "records failed lookups without opening any tab",
            "adds one verified background tab without changing active view",
        )) |
        _titles("src/test/mr-notification-navigation.test.tsx",(
            "opens a notification in a Review tab, closes the menu and reuses the tab",
            "keeps the notification's destination and cannot confuse equal numbers in different projects",
            "does not land an older notification after the user navigates away",
        )) |
        _titles("src/test/mywork-existing-checkout.test.tsx",(
            "opens and reuses the exact My Work MR document from its live verified checkout",
        )) |
        _titles("src/test/pr-list-state-tabs.test.tsx",(
            "opens the exact Repo MR row as one host-repository-iid document and deduplicates a repeated selection",
        ))
    ),
    "GE-MR-002": (
        _titles("src/test/review-nav-metadata.test.tsx",(
            "preserves full branch names for tooltips and copy, while source takes the shrinkable slot",
            "discloses full metadata and both copy actions in narrow allocated space, then restores inline",
        )) |
        _titles("src/test/review-branch-copy.test.tsx",(
            "copies the full source and target branch names independently",
        )) |
        _titles("src/test/labels-popover.test.tsx",(
            "finds a long label at the end of the list without losing checked drafts",
        )) |
        _titles("src/test/attachment-pr-view.test.tsx",(
            "copies the full MR URL without opening the browser",
            "distinguishes my review from unmet approval requirements in MR Detail",
            "renders exact MR description author participants labels and formal approvals without confusing known failure and empty checks",
            "discloses unknown reviewer and approval reads and never treats unknown pipeline as success or known empty",
            "opens checks from the standalone pipeline status row",
            "keeps metadata visible and updates it when a different MR loads",
        ))
    ),
})
def mr_metadata_contract_policy(env):
    if env.get("level")!="contract" or env.get("platform")!="linux":
        return None
    return MR_METADATA_CONTRACT_POLICY.get(env.get("caseId"))
