// Production paths under the system temp dir must be created through tempfile,
// except for the closed, counted exclusions below: guessable names in a shared
// temp dir can be planted or swapped before their consumer opens them.
// The checker is a pure function over source text, fed real files and in-memory
// mutants. Invalid UTF-8, empty input, unreadable lexing and stale exclusions
// fail closed.
// Out of reach: non-literal env keys, another crate's temp-root API, macro-built
// paths, fragment-built temp paths ("/t" + "mp", concat! or format! pieces),
// further paths derived from an excluded call's value, dirs::cache_dir() and
// other shared roots, other shared-temp literals ("/var/tmp", "/dev/shm",
// %TEMP%/%TMP% script text), and code outside src-tauri/src (including
// build.rs). Attribute-gated test items outside a mod are scanned as
// production, and env-key literals match in any case (a bare lowercase "tmp"
// only as an env call's key or the first element of a parenthesized list, so
// any call's first argument too), both deliberately over-reporting in the safe
// direction.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import {
  enclosingFn,
  lexRust,
  testModuleSpans,
} from "./check-rust-invariants.mjs";

const EXCLUDED = [
  {
    file: "git/compare.rs",
    fn: "ephemeral_review_worktree",
    count: 1,
    reason:
      "Mints the guessable review-worktree path temp_dir()/gd-review-{short}-{nanos}; remove this entry when ephemeral_review_worktree moves to a private temp dir.",
  },
  {
    file: "git/compare.rs",
    fn: "is_review_worktree_temp_path",
    count: 1,
    reason:
      "This fn only compares a path's parent with temp_dir() to confirm it is a review worktree the app handed out; it creates nothing.",
  },
  {
    file: "git/compare.rs",
    fn: "sweep_review_worktree_husks",
    count: 1,
    reason:
      "This fn only passes temp_dir() to sweep_review_husks_in, which deletes empty review-worktree husks; it creates nothing.",
  },
  {
    file: "oplog.rs",
    fn: "resolve_test_store",
    count: 1,
    reason:
      "This fn resolves the oplog's test-only store; its one call canonicalizes temp_dir() to check that a repo lives under it. Its only callers are store_path's cfg!(test) arm and resolve_store_base's is_test arm, which store_path calls with is_test = false, so release builds never reach it.",
  },
  {
    file: "oplog.rs",
    fn: "test_fallback_dir_for",
    count: 1,
    reason:
      "This fn joins a store's cfg!(test) fallback dir, suffixed with the process id so each test process gets its own; the oplog, review-notes, local-PR and local-issue stores each resolve theirs through it. Its only caller is test_fallback_dir. In cfg(test) builds, that fn's first call per store name also removes a leftover dir with this process's pid and, outside nextest's process-per-test mode, sweeps other processes' day-old dirs; both take the returned dir's parent as their base, so they add no temp_dir() call. test_fallback_dir is reached only from resolve_test_store and the is_test arms of local_prs::resolve_store_dir, local_issues::resolve_store_dir and review_notes::resolve_store_base, which callers take only under cfg!(test), so release builds never build this path.",
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/user_local_open_code/bridge_ipc.rs",
    "fn": "create",
    "line": "#[cfg(windows)]let tmp=map(fs::canonicalize(std::env::temp_dir()))?;",
    "count": 1,
    "reason": "Windows OpenCode bridge only canonicalizes the OS temp parent before tempfile::Builder creates an exclusive random directory; root ownership and ACL are checked and captured before any child, file or pipe is created."
  },
];

// Exact counted literal sites, limited to dedicated synthetic test/feature
// code and explicitly verified private runtime sites. No general /tmp\n// exception, no path prefix, no whole-file exemption.
const LITERAL_EXCLUDED = [
  {
    "file": "extensions/broker/harness_selection/native_fixture.rs",
    "line": "let temp=tempfile::Builder::new().prefix(\"ge-native-companion-fixture-\").permissions(fs::Permissions::from_mode(0o700)).tempdir_in(\"/tmp\").map_err(|_|\"fixture temp root failed\")?;",
    "fn": "new",
    "literal": "\"/tmp\"",
    "reason": "Dedicated feature-only native fixture creates random exclusive 0700 directory under pinned Linux /tmp, no arbitrary path."
  },
  {
    "file": "extensions/broker/harness_selection/native_fixture.rs",
    "line": "if root.parent()!=Some(Path::new(\"/tmp\"))||!meta.is_dir()||meta.mode()&0o777!=0o700||",
    "fn": "new",
    "literal": "\"/tmp\"",
    "reason": "Dedicated feature-only fixture compares canonical private root parent; does not create a path."
  },
  {
    "file": "extensions/broker/linux_companion_identity.rs",
    "line": "if path.parent()!=Some(Path::new(\"/tmp\"))||!path.file_name().and_then(|n|n.to_str()).is_some_and(|s|s.starts_with(ROOT_PREFIX))||",
    "fn": "private_root",
    "literal": "\"/tmp\"",
    "reason": "Feature-only fixture checks actual canonical root/UID/mode/name before kernel peer operations; does not mint a path."
  },
  {
    "file": "extensions/confinement_fixture.rs",
    "line": "assert_eq!(root.parent(),Some(Path::new(\"/tmp\")),\"GE_FIXTURE_PRECHECK root-parent\");",
    "fn": "exact_fixture",
    "literal": "\"/tmp\"",
    "reason": "Libtest-only fixture validates exact private root parent and owner/name before confinement."
  },
  {
    "file": "extensions/confinement_fixture.rs",
    "line": "let tmp=tempfile::Builder::new().prefix(\"ge-native-confinement-\").permissions(fs::Permissions::from_mode(0o700)).tempdir_in(\"/tmp\").unwrap();",
    "fn": "trusted_synthetic_child_only_confines_fixture_and_reaps",
    "literal": "\"/tmp\"",
    "reason": "Libtest-only fixture creates random exclusive 0700 root using tempfile::Builder; fixed Linux test scope."
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/user_local_open_code/bridge_ipc.rs",
    "fn": "create",
    "line": "#[cfg(unix)]let tmp=map(fs::canonicalize(\"/tmp\"))?;",
    "literal": "\"/tmp\"",
    "reason": "Unix OpenCode bridge uses the canonical short AF_UNIX temp parent; tempfile::Builder creates an exclusive random root, which is owner-only checked and held before constructing private socket and files."
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/user_local_open_code/owned_child.rs",
    "fn": "launch_scoped",
    "line": ".env(\"HOME\",home.path()).env(\"TMPDIR\",&tmp).env(\"TMP\",&tmp).env(\"TEMP\",&tmp)",
    "literal": "\"TMPDIR\"",
    "reason": "Owned OpenCode child clears inherited environment and sets this key only to a fresh private tempfile::Builder home/tmp; the home and child directory are both checked for owner-only mode or Windows ACL before spawn."
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/user_local_open_code/owned_child.rs",
    "fn": "launch_scoped",
    "line": ".env(\"HOME\",home.path()).env(\"TMPDIR\",&tmp).env(\"TMP\",&tmp).env(\"TEMP\",&tmp)",
    "literal": "\"TMP\"",
    "reason": "Owned OpenCode child clears inherited environment and sets this key only to a fresh private tempfile::Builder home/tmp; the home and child directory are both checked for owner-only mode or Windows ACL before spawn."
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/user_local_open_code/owned_child.rs",
    "fn": "launch_scoped",
    "line": ".env(\"HOME\",home.path()).env(\"TMPDIR\",&tmp).env(\"TMP\",&tmp).env(\"TEMP\",&tmp)",
    "literal": "\"TEMP\"",
    "reason": "Owned OpenCode child clears inherited environment and sets this key only to a fresh private tempfile::Builder home/tmp; the home and child directory are both checked for owner-only mode or Windows ACL before spawn."
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/local_user_pi/windows_child.rs",
    "fn": "environment",
    "literal": "\"TEMP\"",
    "line": "(\"SystemRoot\",windows.clone().into_os_string()),(\"TEMP\",temp.clone().into_os_string()),",
    "reason": "Owned Pi child-only native environment maps the Windows standard key to an exclusive private child directory under the held per-session tempfile; current principal ACL, root and directory identity are verified before each spawn. It never inherits an ambient temp path."
  },
  {
    "file": "extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/local_user_pi/windows_child.rs",
    "fn": "environment",
    "literal": "\"TMP\"",
    "line": "(\"TERM\",OsString::from(\"dumb\")),(\"TMP\",temp.into_os_string()),(\"USERPROFILE\",home.into_os_string()),",
    "reason": "Owned Pi child-only native environment maps the Windows standard key to an exclusive private child directory under the held per-session tempfile; current principal ACL, root and directory identity are verified before each spawn. It never inherits an ambient temp path."
  }
];
const REMEDY =
  "create it with tempfile::Builder (random name, exclusive create, owner-only on unix), as agent_sandbox::private_temp_dir / write_temp_script do";

const SHARED_TEMP_LITERALS = [
  /"\/tmp(?:\/[^"]*)?"/g,
  /"(?:TMPDIR|TEMP|TMP)"/gi,
];
// A bare lowercase "tmp" is also a file-name word (temp-file suffixes), so it is
// refused only where it can be an env key: the first argument of an env read or
// write, or a tuple's first element (`("tmp", dir)` pairs feed `.envs(…)`, and
// Windows env names ignore case). Every other spelling of the keys is refused
// anywhere.
const TMP_KEY_ARMS = [
  {
    before: /\b(?:var|var_os|set_var|remove_var|env|env_remove)\s*\(\s*$/,
    after: /^/,
  },
  { before: /\(\s*$/, after: /^\s*,/ },
];

function checkTempPaths(
  sources,
  literals = SHARED_TEMP_LITERALS,
  tmpKeyArms = TMP_KEY_ARMS,
) {
  const problems = [];
  const counts = new Map(EXCLUDED.map((entry) => [entry, 0]));
  const literalCounts = new Map(LITERAL_EXCLUDED.map((entry) => [entry, 0]));
  if (Object.keys(sources).length === 0) problems.push("empty corpus");
  for (const [file, text] of Object.entries(sources)) {
    if (typeof text !== "string") {
      problems.push(`could not scan ${file}`);
      continue;
    }
    const v = lexRust(text);
    if (v.unterminated >= 0) {
      problems.push(`could not scan ${file}`);
      continue;
    }
    const spans = testModuleSpans(v.masked);
    const inTest = (index) =>
      spans.some(([start, end]) => index >= start && index <= end);
    const codeLines = v.code.split("\n");
    const sourceLines = text.split(/\r?\n/);
    const lineAt = (index) => v.code.slice(0, index).split("\n").length;
    for (const match of v.masked.matchAll(/\btemp_dir\b/g)) {
      if (inTest(match.index)) continue;
      const line = lineAt(match.index);
      if (!/^\s*\(/.test(v.masked.slice(match.index + match[0].length))) {
        problems.push(
          `${file}:${line} references temp_dir without calling it (an import, alias or fn pointer); the check can't follow it — create the path with tempfile::Builder instead`,
        );
        continue;
      }
      const fn = enclosingFn(codeLines, line - 1);
      const excluded = EXCLUDED.find(
        (entry) => entry.file === file && entry.fn === fn &&
          (entry.line === undefined || entry.line === sourceLines[line - 1]?.trim()),
      );
      if (excluded) counts.set(excluded, counts.get(excluded) + 1);
      else
        problems.push(
          `${file}:${line} (${fn}) builds a path under std::env::temp_dir(); ${REMEDY}`,
        );
    }
    for (const pattern of literals) {
      for (const match of v.code.matchAll(pattern)) {
        if (inTest(match.index)) continue;
        if (match[0] === '"tmp"') {
          const before = v.code.slice(
            Math.max(0, match.index - 64),
            match.index,
          );
          const end = match.index + match[0].length;
          const after = v.code.slice(end, end + 64);
          if (
            !tmpKeyArms.some(
              (arm) => arm.before.test(before) && arm.after.test(after),
            )
          )
            continue;
        }
        const line = lineAt(match.index);
        const excluded = LITERAL_EXCLUDED.find((entry) =>
          entry.file === file && entry.literal === match[0] &&
          entry.fn === enclosingFn(codeLines, line - 1) &&
          entry.line === sourceLines[line - 1]?.trim()
        );
        if (excluded) literalCounts.set(excluded, literalCounts.get(excluded) + 1);
        else problems.push(
          `${file}:${line} uses shared-temp literal ${match[0]}; ${REMEDY}`,
        );
      }
    }
  }
  for (const entry of EXCLUDED) {
    const missing = !Object.hasOwn(sources, entry.file);
    const count = counts.get(entry);
    if (missing || count !== entry.count)
      problems.push(
        `stale exclusion ${entry.file}/${entry.fn}: expected ${entry.count}, saw ${count}${missing ? " (missing file)" : ""}`,
      );
  }
  for (const entry of LITERAL_EXCLUDED) {
    const count = literalCounts.get(entry);
    if (count !== 1)
      problems.push(`stale literal exclusion ${entry.file}/${entry.fn}: ${entry.line}; expected 1, saw ${count}`);
  }
  return problems;
}

function decodeSource(file, bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true })
      .decode(bytes)
      .replaceAll("\r\n", "\n");
  } catch {
    return { problem: `could not scan ${file}` };
  }
}

function realSources() {
  const root = new URL("../src-tauri/src/", import.meta.url);
  const sources = {};
  function walk(relative) {
    for (const name of readdirSync(new URL(relative, root)).sort()) {
      const file = `${relative}${name}`;
      const url = new URL(file, root);
      if (statSync(url).isDirectory()) walk(`${file}/`);
      else if (file.endsWith(".rs"))
        sources[file] = decodeSource(file, readFileSync(url));
    }
  }
  walk("");
  return sources;
}

function mutate(sources, file, edit) {
  const next = edit(sources[file]);
  assert.notEqual(next, sources[file], `mutant of ${file} changed nothing`);
  return { ...sources, [file]: next };
}

function mutateReviewBody(sources, edit) {
  return mutate(sources, "git/compare.rs", (text) => {
    const { masked } = lexRust(text);
    const header = /\bfn ephemeral_review_worktree\b[^{}]*\{/.exec(masked);
    assert.ok(header, "ephemeral_review_worktree not found");
    const start = header.index + header[0].length;
    let end = start;
    let depth = 1;
    while (end < masked.length && depth > 0) {
      if (masked[end] === "{") depth++;
      if (masked[end] === "}") depth--;
      end++;
    }
    assert.equal(depth, 0, "ephemeral_review_worktree body not closed");
    return (
      text.slice(0, start) +
      edit(text.slice(start, end - 1)) +
      text.slice(end - 1)
    );
  });
}

const sources = realSources();
const planted =
  'fn planted() { let _ = std::env::temp_dir().join(format!("gd-x-{}", std::process::id())); }';

test("T1: real production sources use private temp paths", () => {
  const problems = checkTempPaths(sources);
  assert.ok(!problems.some((problem) => problem.includes("could not scan")));
  assert.deepEqual(problems, []);
});

test("T2: a production temp_dir mint is refused", () => {
  const problems = checkTempPaths(
    mutate(sources, "agent_sandbox.rs", (text) => `${text}\n${planted}\n`),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /agent_sandbox\.rs:\d+ \(planted\)/);
});

test("T3: a mint inside a test module is ignored", () => {
  assert.deepEqual(
    checkTempPaths(
      mutate(
        sources,
        "agent_sandbox.rs",
        (text) => `${text}\n#[cfg(test)]\nmod planted_tests {\n${planted}\n}\n`,
      ),
    ),
    [],
  );
});

test("T4: comments and string contents do not mint paths", () => {
  assert.deepEqual(
    checkTempPaths(
      mutate(
        sources,
        "agent_sandbox.rs",
        (text) =>
          `${text}\n// ${planted}\nconst PLANTED: &str = r#"${planted}"#;\n`,
      ),
    ),
    [],
  );
});

test("T5: imported aliases cannot bypass the check", () => {
  const problems = checkTempPaths(
    mutate(
      sources,
      "pty.rs",
      (text) => `${text}\nuse std::env::temp_dir as td;\n`,
    ),
  );
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /pty\.rs:\d+ references temp_dir without calling it/,
  );
});

test("T6: another call in an excluded function is refused", () => {
  const problems = checkTempPaths(
    mutateReviewBody(sources, (body) => `\nstd::env::temp_dir();\n${body}`),
  );
  assert.deepEqual(problems, [
    "stale exclusion git/compare.rs/ephemeral_review_worktree: expected 1, saw 2",
  ]);
});

test("T7: a retired call makes its exclusion stale", () => {
  const problems = checkTempPaths(
    mutateReviewBody(sources, (body) =>
      body.replaceAll("temp_dir", "private_dir"),
    ),
  );
  assert.deepEqual(problems, [
    "stale exclusion git/compare.rs/ephemeral_review_worktree: expected 1, saw 0",
  ]);
});

test("T8: shared-temp path and environment literals are refused", () => {
  const problems = checkTempPaths(
    mutate(
      sources,
      "pty.rs",
      (text) =>
        `${text}\nfn planted() { let _ = "/tmp/gd-x"; let _ = "TMPDIR"; }\n`,
    ),
  );
  assert.equal(problems.length, 2);
  assert.ok(
    problems.some((problem) => problem.includes('literal "/tmp/gd-x"')),
  );
  assert.ok(problems.some((problem) => problem.includes('literal "TMPDIR"')));
});

test("T9: unreadable, empty and missing input fails closed", () => {
  const problems = checkTempPaths({
    "pty.rs": `${sources["pty.rs"]}\n"unfinished`,
  });
  assert.ok(problems.includes("could not scan pty.rs"));
  assert.ok(checkTempPaths({}).includes("empty corpus"));
  const missing = { ...sources };
  delete missing["git/compare.rs"];
  assert.ok(
    checkTempPaths(missing).includes(
      "stale exclusion git/compare.rs/ephemeral_review_worktree: expected 1, saw 0 (missing file)",
    ),
  );
});

test("T10: clean lexing still scans production calls", () => {
  const problems = checkTempPaths({ "agent_sandbox.rs": `${planted}\n` });
  assert.ok(
    problems.some((problem) => /agent_sandbox\.rs:1 \(planted\)/.test(problem)),
  );
  assert.ok(!problems.some((problem) => problem.includes("could not scan")));
});

test("T11: a call after the rulesets test module remains production", () => {
  const problems = checkTempPaths(
    mutate(sources, "github/rulesets.rs", (text) => `${text}\n${planted}\n`),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /github\/rulesets\.rs:\d+ \(planted\)/);
});

test("T12: invalid UTF-8 fails closed before scanning", () => {
  const decoded = decodeSource("pty.rs", new Uint8Array([0xff]));
  assert.deepEqual(decoded, { problem: "could not scan pty.rs" });
  assert.ok(
    checkTempPaths({ ...sources, "pty.rs": decoded }).includes(
      "could not scan pty.rs",
    ),
  );
});

test("T13: lowercase and mixed-case env-key literals are refused", () => {
  const planted = mutate(
    sources,
    "pty.rs",
    (text) =>
      `${text}\nfn planted() { let _ = "tmpdir"; let _ = "Temp"; let _ = "tMp"; let _ = std::env::var_os("tmp"); cmd.env_remove( "tmp"); }\n`,
  );
  const refusesEveryCase = (literals) => {
    const problems = checkTempPaths(planted, literals);
    assert.equal(problems.length, 5);
    for (const key of ["tmpdir", "Temp", "tMp"])
      assert.ok(problems.some((problem) => problem.includes(`"${key}"`)));
    assert.equal(
      problems.filter((problem) => problem.includes('"tmp"')).length,
      2,
    );
  };
  refusesEveryCase(SHARED_TEMP_LITERALS);
  const caseSensitive = SHARED_TEMP_LITERALS.map(
    (re) => new RegExp(re.source, re.flags.replace("i", "")),
  );
  assert.throws(() => refusesEveryCase(caseSensitive));
});

test("T14: a lowercase tmp outside an env call's key stays a file-name word", () => {
  assert.deepEqual(
    checkTempPaths(
      mutate(
        sources,
        "pty.rs",
        (text) =>
          `${text}\nfn planted() { let _ = unique_sibling(dest, "tmp"); let _ = name.unwrap_or("tmp"); let _ = ("tmp"); }\n`,
      ),
    ),
    [],
  );
});

test("T15: a lowercase tmp as a tuple's first element is refused", () => {
  const planted = mutate(
    sources,
    "pty.rs",
    (text) =>
      `${text}\nfn planted() { let mut env = Vec::new(); env.push(("tmp", dir)); cmd.envs([( "tmp" ,\n dir)]); }\n`,
  );
  const refusesBothTuples = (arms) => {
    const problems = checkTempPaths(planted, SHARED_TEMP_LITERALS, arms);
    assert.equal(problems.length, 2);
    assert.ok(problems.every((problem) => problem.includes('literal "tmp"')));
  };
  refusesBothTuples(TMP_KEY_ARMS);
  // The env-call arm alone lets both tuples through.
  assert.throws(() => refusesBothTuples(TMP_KEY_ARMS.slice(0, 1)));
});

test("T16: exact synthetic /tmp literal exceptions neither cover new lines nor silently retire", () => {
  const sources = realSources();
  const first = LITERAL_EXCLUDED[0];
  const added = mutate(sources, first.file, (text) =>
    text.replace(first.line, `${first.line}\n        let unexpected = Path::new("/tmp");`)
  );
  const problems = checkTempPaths(added);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /uses shared-temp literal "\/tmp"/);
  const changed = mutate(sources, first.file, (text) =>
    text.replace(first.line, first.line.replace('"/tmp"', '"/not-the-fixture-root"'))
  );
  assert.equal(checkTempPaths(changed).length, 1);
  assert.match(checkTempPaths(changed)[0], /stale literal exclusion/);
});

test("T17: verified private provider temp entries are exact, counted and fail closed on mutation", () => {
  const exact = [
    ...EXCLUDED.filter(entry => entry.line !== undefined),
    ...LITERAL_EXCLUDED.filter(entry =>
      entry.file.endsWith("/user_local_open_code/bridge_ipc.rs") ||
      entry.file.endsWith("/user_local_open_code/owned_child.rs") ||
      entry.file.endsWith("/local_user_pi/windows_child.rs")
    ),
  ];
  assert.equal(exact.length, 7);
  const lines = new Map();
  for (const entry of exact) {
    const key = JSON.stringify([entry.file, entry.line]);
    lines.set(key, entry);
  }
  function editAll(edit) {
    let next = sources;
    for (const entry of lines.values()) {
      next = mutate(next, entry.file, text => {
        assert.equal(text.split(entry.line).length, 2);
        return text.replace(entry.line, edit(entry.line));
      });
    }
    return next;
  }
  const duplicate = checkTempPaths(editAll(line => line + "\n" + line));
  assert.equal(duplicate.length, exact.length);
  assert.ok(duplicate.every(problem =>
    problem.startsWith("stale ") && problem.includes("expected 1, saw 2")
  ));
  const changed = checkTempPaths(editAll(line => line + " // changed site"));
  assert.equal(changed.length, exact.length * 2);
  assert.equal(changed.filter(problem =>
    problem.startsWith("stale ") && problem.includes("expected 1, saw 0")
  ).length, exact.length);
  assert.equal(changed.filter(problem =>
    problem.includes("uses shared-temp literal") ||
    problem.includes("builds a path under std::env::temp_dir()")
  ).length, exact.length);
});
