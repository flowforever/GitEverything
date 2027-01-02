import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../src-tauri/src/extensions/broker/", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
test("JDK and distribution native pickers, full distribution pin and direct Gradle proof", () => {
  const owner = read("project_context/native_issuer/polyglot/runner.rs"),
    jvm = read("project_task_plan/polyglot_plan/jvm.rs"),
    plan = read("project_task_plan/polyglot_plan.rs");
  assert.ok(owner.includes("Choose installed JDK 17 or 21 root"));
  assert.ok(
    owner.includes("DirectTool::inspect_jvm(profile,root,&selected,&dist"),
  );
  assert.ok(jvm.includes('for rel in ["release","lib/modules",jvm]'));
  assert.ok(jvm.includes("Distribution::read(&self.root,live)?!=self.tree"));
  assert.ok(
    jvm.includes("-Dorg.gradle.java.installations.auto-download=false"),
  );
  assert.ok(
    plan.includes(
      "hash_gradle(&self.root,&self.files,live)?!=self.gradle_hashes",
    ),
  );
  assert.ok(plan.includes("Ok(Event::Decl(_)) if !root"));
  assert.ok(owner.includes("d.seed.source==consent.source"));
});
