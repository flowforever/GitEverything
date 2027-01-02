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
