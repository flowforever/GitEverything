import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../src-tauri/src/extensions/broker/", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const plan = read("project_task_plan/polyglot_plan.rs"),
  supervisor = read("project_task_plan/supervisor.rs"),
  windows = read("project_task_plan/supervisor/windows_task.rs"),
  owner = read("project_context/native_issuer/polyglot/runner.rs");
test("direct runner closed Cargo, Go, Python and JVM selectors; unsupported manager not admitted", () => {
  assert.ok(plan.includes("ProjectProvider::Cargo=>Some(Self::Cargo)"));
  assert.ok(plan.includes("ProjectProvider::Go=>Some(Self::Go)"));
  assert.ok(plan.includes("ProjectProvider::Python=>Some(Self::Python)"));
  assert.ok(
    plan.includes(
      'Self::PythonUnittest=>&["-I","-m","unittest","discover","-s","."]',
    ),
  );
  assert.ok(plan.includes('"GOTOOLCHAIN","local".into()'));
  assert.ok(!plan.includes("Command::new("));
  assert.ok(plan.includes("ProjectProvider::Maven=>Some(Self::Maven)"));
  assert.ok(plan.includes("ProjectProvider::Gradle=>Some(Self::Gradle)"));
  assert.ok(!plan.includes("ProjectProvider::Composer=>Some"));
});
test("same owned POSIX process group and Windows suspended assignment before resume", () => {
  assert.ok(
    supervisor.includes("Launch::Direct(v)=>direct_profile(v,home.path())?"),
  );
  assert.ok(supervisor.includes(".process_group(0)"));
  assert.ok(supervisor.includes("PR_SET_PDEATHSIG"));
  assert.ok(
    supervisor.includes("ready.verify(&mut ||live()&&!handle.cancelled())"),
  );
  assert.ok(
    windows.indexOf("AssignProcessToJobObject(job.as_raw_handle()") <
      windows.indexOf("ResumeThread(pending.thread.as_raw_handle())"),
  );
  assert.ok(
    windows.includes("Launch::Direct(v)=>args.extend(v.args(&env.home)"),
  );
  assert.ok(
    windows.includes(
      "verify_local_child_process(process,proc.dwProcessId,ready.exe())",
    ),
  );
  assert.ok(windows.includes("ready.verify_before_resume(&mut live)"));
});
test("native scope, exact observation and explicit trust/consent gate before launch", () => {
  assert.ok(
    owner.includes("scope(window,lease.id(),provider_id,receipt,epoch)?"),
  );
  assert.ok(
    owner.includes(
      "o.identity.revision==revision&&o.files.get(&manifest_path)==Some(&manifest_digest)",
    ),
  );
  assert.ok(owner.includes("DirectTool::inspect(profile,root,&selected"));
  assert.ok(
    owner.indexOf("Trust this project task") <
      owner.indexOf("supervisor::run_direct"),
  );
  assert.ok(
    owner.includes(
      "book.handle(exact_id(&lease_id)?,exact_id(&scope_id)?,exact_id(&run_id)?)?.stop()",
    ),
  );
  assert.ok(plan.includes("observed(&snapshot).as_ref()!=Some(&self.files)"));
});

test("JVM launcher profiles pin selected distribution entry and never execute wrapper or auto-detect", () => {
  const jvm = read("project_task_plan/polyglot_plan/jvm.rs");
  assert.ok(jvm.includes("org.codehaus.plexus.classworlds.launcher.Launcher"));
  assert.ok(jvm.includes("org.gradle.launcher.GradleMain"));
  assert.ok(jvm.includes("classpath_ok(&fields,&tree)"));
  assert.ok(jvm.includes("Distribution::read(&self.root,live)?!=self.tree"));
  assert.ok(
    jvm.includes("-Dorg.gradle.java.installations.auto-download=false"),
  );
  assert.ok(!jvm.includes("Command::new("));
  assert.ok(
    owner.includes(
      "book.discovered.get(&(current.receipt,consent.path.clone()))",
    ),
  );
  assert.ok(owner.includes("d.seed.source==consent.source"));
  assert.ok(
    owner.includes("status.phase==RunPhase::Succeeded&&!status.truncated"),
  );
});
