"""Test-only filesystem guards for one hosted Mac binary and sequential profiles."""
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys

SCENARIOS = ("core", "desktop-branch-history")
MARKER = ".mac-pilot-owner"


def owned_dir(path):
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or path.resolve() != path:
        raise RuntimeError(f"Expected exact owned directory: {path}")
    return path


def owned_file(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or path.resolve() != path:
        raise RuntimeError(f"Expected exact owned file: {path}")
    return path


def check_root(root, temporary):
    owned_dir(root)
    if root.parent != temporary.resolve() or not re.fullmatch(r"ge-native-mac\.[A-Za-z0-9]{6}", root.name):
        raise RuntimeError("Unrecognized isolated Mac fixture root")
    if root.stat().st_mode & 0o077:
        raise RuntimeError("Fixture root not private")


def initialize(root, temporary, output):
    check_root(root, temporary)
    owned_dir(output)
    if output.parent != temporary.resolve() or output.name != "ge-native-mac-single-build-pilot":
        raise RuntimeError("Unexpected pilot evidence root")
    if list(root.iterdir()) or list(output.iterdir()):
        raise RuntimeError("Pilot roots must initially be empty")
    (root / MARKER).write_text(json.dumps({"root": str(root), "output": str(output)}))
    (root / "archive").mkdir(mode=0o700)
    for part in ("home", "profile"):
        (root / part).mkdir(mode=0o700)


def validate(root, temporary, output, scenario, scenario_output):
    check_root(root, temporary)
    owned_dir(output)
    if scenario not in SCENARIOS or scenario_output != output / scenario:
        raise RuntimeError("Unexpected fixed scenario/evidence destination")
    owned_dir(scenario_output)
    marker = json.loads(owned_file(root / MARKER).read_text())
    if marker != {"root": str(root), "output": str(output)}:
        raise RuntimeError("Fixture ownership marker changed")
    owned_dir(root / "archive")
    if scenario == SCENARIOS[1]:
        owned_dir(root / "archive" / SCENARIOS[0])
    if (root / "archive" / scenario).exists() or (root / "archive" / scenario).is_symlink():
        raise RuntimeError("Scenario already archived")
    config = json.loads(owned_file(root / "test-config.json").read_text())
    if config["app"]["appDirectoriesOverride"] != str(root / "profile"):
        raise RuntimeError("Compiled private profile path changed")
    owned_file(root / "gitdesktop")


def prepare(root, temporary, output, scenario, scenario_output):
    validate(root, temporary, output, scenario, scenario_output)
    if list(scenario_output.iterdir()):
        raise RuntimeError("Scenario evidence directory not fresh")
    for part in ("home", "profile"):
        directory = root / part
        if scenario == SCENARIOS[1]:
            directory.mkdir(mode=0o700)  # exists/symlink fails closed
        elif list(owned_dir(directory).iterdir()):
            raise RuntimeError("Fresh scenario profile/home already populated")
    (root / "home" / "FixtureCheckout").mkdir(mode=0o700)
    identity = secrets.token_hex(16)
    if scenario == SCENARIOS[1]:
        old = owned_file(output / SCENARIOS[0] / "test-webview-id.txt").read_text().strip()
        if not re.fullmatch(r"[0-9a-f]{32}", old) or old == identity:
            raise RuntimeError("WKWebView identity is not independently randomized")
    with (scenario_output / "test-webview-id.txt").open("x") as file:
        file.write(identity + "\n")


def archive(root, temporary, output, scenario, scenario_output):
    validate(root, temporary, output, scenario, scenario_output)
    # Never delete/reinitialize checkout contents in place, and never follow a
    # symlink. Move both top-level owned fixture directories into private archive
    # only after the shell has stopped/reaped the exact child process.
    for part in ("home", "profile"):
        owned_dir(root / part)
    destination = root / "archive" / scenario
    destination.mkdir(mode=0o700)
    for part in ("home", "profile"):
        (root / part).rename(destination / part)


def main():
    env = os.environ
    if env.get("GITHUB_ACTIONS") != "true" or env.get("RUNNER_OS") != "macOS" or env.get("GE_MAC_SINGLE_BUILD_PILOT") != "true":
        raise RuntimeError("Explicit hosted Mac pilot only")
    root, temp, out = map(Path, (env["GE_NATIVE_DIR"], env["RUNNER_TEMP"], env["GE_MAC_PILOT_OUTPUT"]))
    if env["GE_NATIVE_PROFILE"] != str(root / "profile") or env["GE_NATIVE_REPO"] != str(root / "home" / "FixtureCheckout") or env["GE_NATIVE_BIN"] != str(root / "gitdesktop"):
        raise RuntimeError("Fixture path substitutions are not allowed")
    phase = sys.argv[1]
    if phase == "initial":
        initialize(root, temp, out)
    elif phase in ("scenario", "archive"):
        (prepare if phase == "scenario" else archive)(
            root, temp, out, env["GE_MAC_PILOT_SCENARIO"], Path(env["GE_E2E_OUTPUT_DIR"]))
    else:
        raise RuntimeError("Unknown pilot stage")


if __name__ == "__main__":
    main()
