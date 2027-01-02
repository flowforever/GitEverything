"""Offline observer pure validation; never runtime evidence."""
import copy
import json
import pathlib
import runpy
import unittest

M = runpy.run_path(str(pathlib.Path(__file__).with_name("e2e-published-migration-offline.py")))
PAIR = {"publishedSmoke":True, "candidate":False, "caseAdmitted":False, "layer":"packaged-published-smoke",
        "platform":"linux", "oldVersion":M["OLD"], "candidateVersion":M["NEW"],
        "releasePins":{v:dict(zip(("tag","commit","releaseId"), r)) for v,r in M["IDENTITIES"].items()},
        "testSourceSha":"a"*40, "runId":"12", "attempt":"1"}
ENV = dict(GE_PACKAGE_PAIR=json.dumps(PAIR), GE_PACKAGED_ROUTE="published-smoke",
           GE_PACKAGED_CONTAINER="offline-fixture", GITHUB_REPOSITORY="flowforever/GitEverything",
           GITHUB_REPOSITORY_ID="1460836179", GITHUB_REF="refs/heads/master",
           GITHUB_EVENT_NAME="workflow_dispatch", RUNNER_ENVIRONMENT="github-hosted", GITHUB_JOB="smoke",
           GITHUB_SHA="a"*40, GITHUB_RUN_ID="12", GITHUB_RUN_ATTEMPT="1")
PENDING = {"versionHistory":{"lastRunVersion":M["NEW"],"pending":M["RANGE"],"acknowledgedVersion":None,
                             "lastAcknowledgedRange":None,"cached":None}}
MODAL = "\n".join(("What's New", "0.15.117 → 1.7.18 Update installed", M["NOTICE"],
                   "Retry loading release notes", "Later"))

class OfflineMigration(unittest.TestCase):
    def test_canonical_pair(self):
        self.assertTrue(M["enabled"](ENV))
        for key, value in (("GITHUB_REF","refs/heads/test"),("GITHUB_EVENT_NAME","pull_request"),
                           ("GITHUB_REPOSITORY","other/repo"),("GITHUB_REPOSITORY_ID","99"),
                           ("GE_PACKAGED_ROUTE","candidate"),("GE_PACKAGED_CONTAINER",""),
                           ("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_JOB","other"),
                           ("GITHUB_SHA","b"*40),("GITHUB_RUN_ID","13"),("GITHUB_RUN_ATTEMPT","2")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                M["enabled"](dict(ENV,**{key:value}))
    def test_pair_mutations_fail_closed(self):
        for changes in ({"candidate":True},{"caseAdmitted":True},{"layer":"packaged"},{"platform":"macos"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                M["enabled"](dict(ENV,GE_PACKAGE_PAIR=json.dumps(dict(PAIR,**changes))))
        for key,value in (("tag","fork-v1.7.17"),("releaseId",1),("commit","a"*40)):
            p=copy.deepcopy(PAIR);p["releasePins"][M["NEW"]][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):
                M["enabled"](dict(ENV,GE_PACKAGE_PAIR=json.dumps(p)))
        self.assertFalse(M["enabled"](dict(ENV,GE_PACKAGE_PAIR=json.dumps(dict(PAIR,candidateVersion="0.15.113")))))
        self.assertFalse(M["enabled"](dict(ENV,GE_PACKAGE_PAIR=json.dumps(dict(PAIR,publishedSmoke=False)))))
    def test_actual_legacy_not_seeded(self):
        self.assertIsNone(M["validate_legacy"]({"settings":{}},"pre-old",False)["legacyLastSeenVersion"])
        self.assertEqual(M["validate_legacy"]({"settings":{"lastSeenVersion":M["OLD"]}},"old",False)["legacyLastSeenVersion"],M["OLD"])
        for phase,version,history in (("pre-old",M["OLD"],False),("old",None,False),("old",M["NEW"],False),
                                      ("old",M["OLD"],True),("pre-old",None,True),("unknown",M["OLD"],False)):
            with self.subTest(phase=phase,version=version,history=history), self.assertRaises(ValueError):
                M["validate_legacy"]({"settings":{"lastSeenVersion":version}},phase,history)
    def test_pending_and_no_ack_exact(self):
        self.assertEqual(M["validate_pending"](PENDING),PENDING["versionHistory"])
        for changes in ({"lastRunVersion":M["OLD"]},{"pending":None},{"pending":{"from":"0.15.116","to":M["NEW"]}},
                        {"acknowledgedVersion":M["NEW"]},{"lastAcknowledgedRange":M["RANGE"]},{"cached":{"notes":[]}}):
            with self.subTest(changes=changes),self.assertRaises(ValueError):
                M["validate_pending"]({"versionHistory":dict(PENDING["versionHistory"],**changes)})
    def test_exact_visible_range_and_only_later(self):
        self.assertTrue(M["check_modal"](MODAL)["visibleLater"])
        for modified in (MODAL.replace("0.15.117","015.117"), MODAL.replace("1.7.18","1.7.8"),
                         MODAL.replace("1.7.18","11.7.18"), MODAL.replace("0.15.117","0.15.1170"),
                         MODAL.replace("Later","Continue"), MODAL.replace(M["NOTICE"],"Other notice"),
                         MODAL.replace("What's New",""), MODAL+"\nLater", MODAL+"\nContinue",
                         MODAL.replace("0.15.117 → 1.7.18","1.7.18 → 0.15.117"), MODAL+"\n1.7.18",
                         MODAL.replace("Retry loading release notes","Retry")):
            with self.subTest(modified=modified),self.assertRaises(ValueError):
                M["check_modal"](modified)

if __name__ == "__main__":
    unittest.main()
