# Held GE464 actual same-native-window embedded probe (not production)
Read EMBEDDED_PLAN.md for exact current production source audit,
security gating, process/ownership architecture, prior verified native
separate-window evidence and further gates. This fixture derives ONLY
from exact successful standalone source120b214547151867fa7b07371d6de63de836fe16.
No change to that successful source or product. New identifier
test.giteverything.ge464.embeddedqual and binary ge464-native-embedded-fixture;
same native host window title solely to reuse verified external OS input
driver. Tauri unstable enabled only in this standalone manifest.

Reproduce after reviewed dedicated branch placement:
qualification/ge464-native-embedded and .github/workflows/ge464-native-embedded-qualification.yml
python3 verify_manifest.py
cargo generate-lockfile
python3 verify_engine.py
cargo test --locked --bin ge464-native-embedded-fixture
cargo build --locked --bin ge464-native-embedded-fixture
node --test fault-task.test.mjs
python3 -m unittest mac_bundle_test (POSIX only)
python3 -m unittest windows_native_input_test (logic/ABI; actual Windows GUI still required)
Linux: xvfb-run -a -s '-screen 0 1280x900x24' sh -c 'openbox >/tmp/ge464-openbox.log 2>&1 & python3 run_fixture.py'
macOS or Windows with actual interactive native desktop: python3 run_fixture.py.
No permission bypass or fallback. Parent host geometry exact, actual OS
menu and second trusted focus key must reach B during bounded real fault,
then actual liveness PASS. Linux/Windows additionally require independently
observed native child destroy, new generation and actual restored key with
exact synthetic text/scroll, unchanged peer and retained resource. macOS
explicitly stays lifecycle-blocked pending compatible upstream fix. Unique
renderer process mapping, memory reclaim, full native recovery and
product/signed E2E remain NOT qualified. No historical admission.
See EMBEDDED_PLAN.md for expected failure/next decisions.
