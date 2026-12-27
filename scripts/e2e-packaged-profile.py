"""Strict synthetic old-profile fixture and preservation check for published binaries.
Never read or write a developer profile. Parent hosted harness proves it owns
the fresh profile before calling seed. These are disk-preservation checks; they
do not pretend that UI loaded Review/Session/Watch or actual Updater ran.
"""
import argparse
import hashlib
import json
import os
import pathlib
import subprocess

PROFILE_NAME = "io.github.flowforever.gitdesktop"
WATCH = "https://git.example.invalid/fixture/project/-/merge_requests/271"
SESSION = "e2e-fixture-kept-session"
DRAFT_ID = "e2e-fixture-draft-271"
REVIEW_ID = "e2e-fixture-review-271"
PREFS = {
    "analyticsEnabled": False, "recordReplay": False, "seenAnalyticsNotice": True,
    "autoCheckUpdates": False, "autoFetch": False, "closeToTray": False,
    "theme": "light", "uiLanguage": "en", "diffViewMode": "split",
    "changesViewMode": "tree", "editHistoryOrder": "oldest-first",
    "myWorkWatchedMergeRequests": [WATCH],
}
STAMP = 1798156800000
SESSION_HEADER = {"t": "session", "v": 1, "id": SESSION, "createdAt": STAMP,
                  "branch": "gd/session/" + SESSION, "claudeSessionId": "",
                  "model": "synthetic-model", "agent": "codex"}
DRAFT = {"id": DRAFT_ID, "path": "fixture.ts", "line": 3, "side": "new",
         "body": "synthetic unsent review comment that must survive",
         "createdAt": "2026-12-25T00:00:00Z"}
def digest(data):
    return hashlib.sha256(data).hexdigest()

def guard(root, profile, repo, evidence):
    root, profile, repo, evidence = (pathlib.Path(p).absolute() for p in (root,profile,repo,evidence))
    assert root.is_dir() and not root.is_symlink()
    assert repo.is_dir() and not repo.is_symlink() and repo.resolve() == (root / "FixtureRepo").resolve()
    assert (repo / ".git").is_dir()
    assert profile.name == PROFILE_NAME and profile.is_dir() and not profile.is_symlink()
    assert (profile / "settings.json").is_file() and not (profile / "settings.json").is_symlink()
    assert evidence.is_dir() and not evidence.is_symlink()
    return root,profile,repo,evidence

def json_read(p):
    assert p.is_file() and not p.is_symlink()
    return json.loads(p.read_text(encoding="utf-8-sig"))

def json_write_new(p, value):
    with p.open("x", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.write("\n")

def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], text=True, timeout=30).strip()

def repo_record(settings, repo):
    found = [r for r in settings.get("recentRepos", []) if os.path.normcase(os.path.abspath(r["path"])) == os.path.normcase(str(repo))]
    assert len(found) == 1, "Exact synthetic checkout must exist exactly once"
    return found[0]

def seed(root, profile, repo, evidence):
    root, profile, repo, evidence = guard(root, profile, repo, evidence)
    for file in ["pr-review-drafts.json","pr-reviews.json","sessions"]:
        assert not (profile/file).exists(), "Refuse to overwrite existing profile payload"
    settings_path = profile/"settings.json"
    data = json_read(settings_path)
    settings = data["settings"]
    assert settings.get("analyticsEnabled") is False and settings.get("autoFetch") is False
    assert settings.get("recentRepos") == [] or len(settings["recentRepos"]) == 1
    settings.update(PREFS)
    if settings["recentRepos"]:
        r=repo_record(settings,repo)
        r.update({"alias":"FixtureRepo Atlas","pinned":True})
    settings_path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    head=git(repo,"rev-parse","HEAD")
    assert len(head)==40 and git(repo,"remote")==""
    # Old data uses a legacy raw checkout key and bare-number draft key.
    json_write_new(profile/"pr-review-drafts.json",{str(repo):{"271":[DRAFT]}})
    review={"schemaVersion":1,"id":REVIEW_ID,"kind":"remote","ref":"271","mode":"general",
            "model":"synthetic-model","title":"Synthetic saved review","text":"Private synthetic review text",
            "headSha":head,"startedAt":STAMP,"finishedAt":STAMP+1}
    json_write_new(profile/"pr-reviews.json",{str(repo):[review]})
    # A genuine throwaway linked checkout for a kept session, never resumed.
    linked=root/"FixtureSessionWorktree"
    assert not linked.exists()
    subprocess.run(["git","-C",str(repo),"worktree","add","-b",SESSION_HEADER["branch"],str(linked)], check=True, timeout=30,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    assert linked.is_dir() and linked.resolve()==(root/"FixtureSessionWorktree").resolve()
    assert git(linked,"rev-parse","HEAD")==head
    sessions=profile/"sessions"; sessions.mkdir()
    transcript=[
        {**SESSION_HEADER,"repoPath":str(repo),"worktreePath":str(linked),"base":head},
        {"t":"turn","seq":1,"ts":STAMP+1,"prompt":"Synthetic historical prompt","model":"synthetic-model"},
        {"t":"result","seq":1,"ts":STAMP+2,"status":"done","narration":"Synthetic historical narration","commitHash":head,"costUsd":0.0,"error":None},
        {"t":"status","ts":STAMP+3,"status":"kept"}
    ]
    p=sessions/(SESSION+".jsonl")
    p.write_text("".join(json.dumps(x,ensure_ascii=False,separators=(",",":"))+"\n" for x in transcript),encoding="utf-8")
    expected={"head":head,"draft":DRAFT,"review":review,"sessionSha256":digest(p.read_bytes()),"repoPath":str(repo)}
    json_write_new(root/"profile-fixture-expected.json",expected)
    print("Seeded isolated old data; no account, active session or real MR.")

def mark_old_repo(root, profile, repo, evidence):
    root, profile, repo, evidence=guard(root,profile,repo,evidence)
    # Old Windows app actually writes recentRepos via shell entry. Only once
    # closed, decorate that proven exact synthetic entry for the upgrade.
    data=json_read(profile/"settings.json")
    r=repo_record(data["settings"],repo)
    r.update({"alias":"FixtureRepo Atlas","pinned":True})
    (profile/"settings.json").write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

def verify(root, profile, repo, evidence, phase):
    root,profile,repo,evidence=guard(root,profile,repo,evidence)
    assert phase in {"old","upgrade","rollback"}
    expected=json_read(root/"profile-fixture-expected.json")
    settings=json_read(profile/"settings.json")["settings"]
    for k,v in PREFS.items():
        assert settings.get(k)==v, "Preference not retained: "+k
    r=repo_record(settings,repo)
    assert r.get("name")=="FixtureRepo" and r.get("pinned") is True and r.get("alias")=="FixtureRepo Atlas"
    drafts=json_read(profile/"pr-review-drafts.json")
    found=[d for by_pr in drafts.values() if isinstance(by_pr,dict) for ds in by_pr.values() if isinstance(ds,list)
           for d in ds if isinstance(d,dict) and d.get("id")==DRAFT_ID]
    assert found==[expected["draft"]], "Draft missing, changed or duplicated"
    reviews=json_read(profile/"pr-reviews.json")
    found=[r for records in reviews.values() if isinstance(records,list) for r in records if isinstance(r,dict) and r.get("id")==REVIEW_ID]
    assert found==[expected["review"]], "Review missing, changed or duplicated"
    p=profile/"sessions"/(SESSION+".jsonl")
    assert p.is_file() and not p.is_symlink()
    assert digest(p.read_bytes())==expected["sessionSha256"], "Historical session transcript altered"
    assert git(repo,"rev-parse","HEAD")==expected["head"] and git(repo,"status","--porcelain")==""
    assert git(root/"FixtureSessionWorktree","rev-parse","HEAD")==expected["head"]
    report={"phase":phase,"scope":"synthetic storage preservation, not UI rendering or automatic updater",
            "settingsRetained":True,"exactRepoAliasPinRetained":True,"watchRetained":True,
            "reviewDraftRetainedExactlyOnce":True,"reviewHistoryRetainedExactlyOnce":True,
            "sessionTranscriptExact":True,"repoHeadUnchanged":True,"sessionSha256":expected["sessionSha256"]}
    json_write_new(evidence/("profile-preservation-"+phase+".json"),report)
    print("Verified profile storage:",phase)

def main():
    assert os.environ.get("GITHUB_ACTIONS")=="true" or os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture", "Hosted fixture only"
    ap=argparse.ArgumentParser()
    ap.add_argument("action",choices=["seed","mark-old","verify"])
    ap.add_argument("root");ap.add_argument("profile");ap.add_argument("repo");ap.add_argument("evidence")
    ap.add_argument("phase",nargs="?")
    a=ap.parse_args()
    if a.action=="seed":seed(a.root,a.profile,a.repo,a.evidence)
    elif a.action=="mark-old":mark_old_repo(a.root,a.profile,a.repo,a.evidence)
    else:verify(a.root,a.profile,a.repo,a.evidence,a.phase)
if __name__=="__main__":main()
