# Held Mac-only upgraded native comparison
Run only reviewed standalone separate branch. 
```
python3 verify_manifest.py
cargo generate-lockfile
python3 verify_engine.py
cargo metadata --locked --format-version 1
cargo test --locked --bin ge464-native-embedded-fixture
cargo build --locked --bin ge464-native-embedded-fixture
node --test fault-task.test.mjs
python3 -m unittest mac_bundle_test
python3 run_fixture.py
```
Actual native Mac regular .app and real trusted OS input required. No TCC
bypass, fake event, old-source resurrection or product signing secrets.
No stale lock or native output admission. Exact independent old-engine
Linux/Win fixture remains unchanged. See EMBEDDED_PLAN.md for scope.

New isolated directory qualification/ge464-native-crossover, exact actual
generated Cargo.lock reused (verify manifest and verify_engine.py, no
generate-lockfile step in this candidate).
```
cargo test --locked --bin ge464-native-embedded-fixture
cargo build --locked --bin ge464-native-embedded-fixture
node --test fault-task.test.mjs crossover-state.test.mjs
python3 -m unittest mac_bundle_test process_family_test
python3 run_fixture.py
python3 run_native_crossover.py --pilot
```
Pilot actual 40 steps, paired 0/1 spare, bounded 900s; full separate explicit
scenario `--full --scenario locality20` (or roundrobin20, scale1, scale5, scale10, scale20),
100 switches ×5 paired reps and 120s each rest phase. No product release
or native process attribution beyond stated evidence.
