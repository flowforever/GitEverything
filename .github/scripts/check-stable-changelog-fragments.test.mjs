import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkChangedStableFragments } from "./check-stable-changelog-fragments.mjs";
import { automaticNotes,releasePlan } from "./fork-stable-release.mjs";

function fixture(run) {
  const cwd = mkdtempSync(join(tmpdir(), "ge-stable-fragment-"));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const put = (path, text) => writeFileSync(join(cwd,path),text);
  const commit = () => { git("add","-A");git("-c","user.name=Fixture","-c","user.email=fixture@example.test","commit","-qm","fixture");return git("rev-parse","HEAD"); };
  try {
    git("init","-q");mkdirSync(join(cwd,"changelog.d"));mkdirSync(join(cwd,"src"));
    put("changelog.d/fixed-historical.md","- Old bullet one.\n- Old bullet two.\n");put("src/App.tsx","old\n");
    const base=commit();git("tag","fork-v0.15.10",base);
    run({cwd,git,put,commit,base});
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

test("the exact stable formatter rejects newly changed multiple bullets and accepts wrapped one-bullet correction without redefining unchanged history", () => fixture(({cwd,put,commit,base}) => {
  put("src/App.tsx","new\n");put("changelog.d/fixed-feature.md","- First correction.\n- Second correction.\n- Third correction.\n");
  const bad=commit();
  assert.throws(()=>checkChangedStableFragments(base,bad,cwd), /Invalid release bullet in changelog\.d\/fixed-feature\.md/);
  assert.throws(()=>automaticNotes(releasePlan("fork-v0.15.10",bad,cwd),cwd), /Invalid release bullet/);
  put("changelog.d/fixed-feature.md","- First correction.\n  Second correction.\n  Third correction.\n");
  const repaired=commit();
  assert.deepEqual(checkChangedStableFragments(bad,repaired,cwd),["changelog.d/fixed-feature.md"]);
  const plan=releasePlan("fork-v0.15.10",repaired,cwd);
  assert.deepEqual(plan.fragments,["changelog.d/fixed-feature.md"]);
  assert.match(automaticNotes(plan,cwd), /First correction\.\n  Second correction\.\n  Third correction\./);
}));

test("deleted historical fragments and README are not release inputs; invalid changed filenames are rejected", () => fixture(({cwd,put,commit,base}) => {
  rmSync(join(cwd,"changelog.d/fixed-historical.md"));put("changelog.d/README.md","Documentation only.\n");
  const head=commit();assert.deepEqual(checkChangedStableFragments(base,head,cwd),[]);
  put("changelog.d/Fixed-Invalid.md","- Valid text, invalid stable filename.\n");
  const bad=commit();assert.throws(()=>checkChangedStableFragments(head,bad,cwd), /Invalid release fragment path/);
  assert.throws(()=>checkChangedStableFragments("invalid",bad,cwd));
}));
