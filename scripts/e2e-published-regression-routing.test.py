"""Stage B routing regression; checks local workflow topology, not test results."""
import pathlib
import re
import unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
MAIN=(ROOT/".github/workflows/e2e-regression.yml").read_text()
PUBLIC=(ROOT/".github/workflows/e2e-published-regression.yml").read_text()
def block(name):
    return re.search(r"^  "+re.escape(name)+r":\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)",MAIN,re.M|re.S).group(1)
class Routes(unittest.TestCase):
    def test_schedule_dispatch_and_guard(self):
        self.assertIn("workflow_call:",PUBLIC)
        self.assertIn("workflow_dispatch:",PUBLIC)
        self.assertNotIn("pull_request:",PUBLIC)
        self.assertIn("refs/heads/master",PUBLIC)
        self.assertIn("github.repository_id == '1460836179'",PUBLIC)
        self.assertNotIn("pnpm tauri build",PUBLIC)
        self.assertNotIn("secrets.",PUBLIC)
        self.assertIn("caseAdmitted",PUBLIC)
        self.assertIn("stableUpdaterSignaturesVerified",PUBLIC)
        self.assertIn("uses: ./.github/workflows/e2e-published-regression.yml",block("published-packages"))
        self.assertIn("github.event_name == 'schedule'",block("published-packages"))
    def test_pr_and_frozen_package_slots_retained(self):
        for platform in ("linux","windows","macos"):
            candidate=block("packaged-"+platform)
            self.assertIn("if: ${{ github.event_name != 'schedule' && always()",candidate)
            self.assertIn("needs: [successor_retention]",candidate)
            self.assertIn("e2e-pr-package-candidate.mjs route",candidate)
            self.assertIn("e2e-packaged-download.mjs "+platform,candidate)
            self.assertIn("e2e-pr-package-candidate.sh "+platform,candidate)
            self.assertIn("steps.package-source.outputs.mode == 'candidate'",candidate)
            self.assertIn("steps.package-source.outputs.mode == 'frozen'",candidate)
        gate=block("baseline-readiness")
        self.assertIn("github.event_name != 'pull_request' && github.event_name != 'schedule'",gate)
        self.assertIn("node scripts/e2e-source-identity.mjs",gate)
        self.assertIn("node scripts/check-e2e-catalog.mjs --require-complete",gate)
        self.assertNotIn("published-packages",gate)
    def test_current_schedule_cannot_mask_skipped_job(self):
        gate=block("scheduled-regression-readiness")
        for job in ("renderer","contract","native-linux","native-windows","native-macos","published-packages"):
            self.assertIn("needs."+job+".result",gate)
        self.assertIn('test "$result" = success',gate)
        self.assertNotIn("continue-on-error",gate)
if __name__=="__main__":unittest.main()
