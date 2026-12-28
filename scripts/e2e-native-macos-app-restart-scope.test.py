import copy,runpy,subprocess,sys,unittest,re
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name("e2e-native-macos-app-restart-scope.py")))
class Scope(unittest.TestCase):
    def test_exact_roster_parent_platform_and_plan_refusal(self):
        roster={p:f"100644 blob {b}\t{p}" for p,b in m["SOURCE_BLOBS"].items()}
        roster.update({p:f"100644 blob {'0'*40}\t{p}" for p in m["SCOPE_FILES"]})
        ctx={"source":"a"*40};plan=m["desktop"]["read_plan"]()
        args=[ctx,ctx["source"],m["PARENT"],m["TREE"],"",roster,None,"Linux",plan,None,None]
        m["scope"](*args)
        good=copy.deepcopy(args);good[6]=good[9]=m["SCENARIO"];good[7]="macOS";m["scope"](*good)
        win=copy.deepcopy(args);win[6]=win[9]="desktop-repo-edge-native";win[7]="Windows";win[10]="1";m["scope"](*win)
        for i,v in [(6,"desktop-app-restart"),(7,"macOS"),(9,"desktop-app-restart"),(10,None),(10,"0")]:
            bad=copy.deepcopy(win);bad[i]=v
            with self.assertRaises(ValueError):m["scope"](*bad)
        for i,v in [(1,"b"*40),(2,"c"*40),(3,"d"*40),(4," M foreign"),(5,{**roster,"src/App.tsx":"foreign"}),(5,{k:v for k,v in roster.items() if k!=".github/workflows/e2e-regression.yml"}),(6,"desktop-repo-edge-native"),(7,"Windows"),(8,{**plan,"macos":{"mode":"produce-once"}}),(9,"desktop-repo-edge-native")]:
            bad=copy.deepcopy(good);bad[i]=v
            with self.assertRaises(ValueError):m["scope"](*bad)
        for i,v in [(6,"forge-gui-review-default-account"),(9,m["SCENARIO"])]:
            bad=copy.deepcopy(args);bad[i]=v
            with self.assertRaises(ValueError):m["scope"](*bad)
    def test_actual_preflight_no_bytecode_cache(self):
        self.assertTrue(sys.dont_write_bytecode)
        cache=Path("scripts/__pycache__");self.assertFalse(cache.exists())
        for name in ("scripts/e2e-native-frozen-desktop.test.py","scripts/e2e-native-frozen-reuse.test.py"):
            p=subprocess.run([sys.executable,"-B",name],text=True,capture_output=True,timeout=120)
            self.assertEqual(p.returncode,0,p.stdout+p.stderr);self.assertFalse(cache.exists())
    def test_exact_single_mac_matrix_no_other_actual_or_build(self):
        w=Path(".github/workflows/e2e-regression.yml").read_text()
        jobs=re.findall(r"^  ([a-z-]+):$",w.split("jobs:\n",1)[1],re.M)
        self.assertEqual(jobs,["scope","native-functional","desktop-build-windows","desktop-functional-windows","desktop-build-macos","desktop-functional-macos","receipt"])
        for i,job in enumerate(jobs[1:],1):
            block=w.split("  "+job+":\n",1)[1]
            if i+1<len(jobs):block=block.split("  "+jobs[i+1]+":\n",1)[0]
            condition=next(x.strip() for x in block.splitlines() if x.strip().startswith("if:"))
            if job not in ("desktop-functional-macos","desktop-functional-windows"):
                self.assertTrue(condition.startswith("if: ${{ false"),job)
            elif job=="desktop-functional-windows":
                self.assertEqual(condition,"if: ${{ always() && !cancelled() && needs.scope.result == 'success' && needs.scope.outputs.windows_build == 'false' && needs.desktop-build-windows.result == 'skipped' }}")
                matrix=next(x.strip().split("[",1)[1].rstrip("]").split(", ") for x in block.splitlines() if x.strip().startswith("scenario: ["))
                excluded=[x.strip().removeprefix("- scenario: ") for x in block.splitlines() if x.strip().startswith("- scenario: ")]
                self.assertEqual(len(matrix),len(set(matrix)));self.assertEqual(len(excluded),len(set(excluded)))
                self.assertEqual(set(matrix)-set(excluded),{"desktop-repo-edge-native"})
                self.assertIn('GE_OWNED_EDGE_COAST_ONLY: "1"',block)
                self.assertIn("python -B scripts/e2e-native-macos-app-restart-scope.py source",block)
                self.assertIn("e2e-native-owned-edge-windows-plan.test.ps1",block)
                self.assertIn("e2e-native-owned-edge-coast-raw.mjs windows",block)
                self.assertNotIn("e2e-native-owned-edge-raw.mjs windows",block)
                self.assertEqual(block.count("GH_TOKEN:"),1)
            else:
                self.assertEqual(condition,"if: ${{ always() && !cancelled() && needs.scope.result == 'success' && needs.scope.outputs.macos_build == 'false' && needs.desktop-build-macos.result == 'skipped' }}")
                matrix=next(x.strip().split("[",1)[1].rstrip("]").split(", ") for x in block.splitlines() if x.strip().startswith("scenario: ["))
                excluded=[x.strip().removeprefix("- scenario: ") for x in block.splitlines() if x.strip().startswith("- scenario: ")]
                self.assertEqual(len(matrix),len(set(matrix)));self.assertEqual(len(excluded),len(set(excluded)))
                self.assertEqual(set(matrix)-set(excluded),{m["SCENARIO"]})
                self.assertIn('PYTHONDONTWRITEBYTECODE: "1"',block)
                self.assertIn("python -B scripts/e2e-native-macos-app-restart-scope.py source",block)
                self.assertIn('python3 -B scripts/e2e-native-macos-app-restart-frozen.py fetch "$RUNNER_TEMP/ge-frozen-desktop-input-macos"',block)
                self.assertIn("bash scripts/e2e-native-macos-app-restart.sh",block)
                self.assertIn("python3 -B scripts/e2e-native-macos-app-restart-raw.py",block)
                for bad in ("e2e-native-owned-edge-raw.mjs","e2e-native-macos-frozen.sh","first-build-guard","tauri build","cargo install","continue-on-error"):
                    self.assertNotIn(bad,block)
                self.assertEqual(block.count("GH_TOKEN:"),1)
        for bad in ("  pull_request:","  schedule:","continue-on-error:","signed-package-consumer-"):self.assertNotIn(bad,w)
if __name__=="__main__":unittest.main()
