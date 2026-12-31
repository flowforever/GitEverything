// Exact next host-bound dynamic ViewModel, Pi/OpenCode reference and first-party
// Worktree reference build producer. Actual consumer parity needs future pins.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="d9b34bab5f7dd784b5c17b427a9d79ef38c0f782";
export const PARENT_TREE="1924f586b7f82fdd8b6adec5046237290fef82b2";
export const MODE="dynamic-worktree-adapters-producer";
export const GUARDS=["scripts/plugin-dynamic-worktree-adapters-scope.mjs","scripts/plugin-dynamic-worktree-adapters-scope.test.mjs"];
export const PRIOR=Object.freeze({runId:52262664927,sourceSha:PARENT,sourceTree:PARENT_TREE,resultJob:161636535699,
  frontend:{jobId:161620304438,artifactId:18037470935,sha256:"4bbb564b73723b5562726fbc158e537f2caee9df48f2cbb0f70c00371f823c94",componentPassed:121,sdkCliPassed:60},
  native:[
    {platform:"linux",jobId:161620304607,artifactId:18037592046,sha256:"f9be9bbcda9a45cca188dbbf3384cd7659b64e013aecf76fa3f0f1f275fcdc3e",passed:43},
    {platform:"windows",jobId:161620304671,artifactId:18037356714,sha256:"b86a2d3499218d9aef5740466e47d6460b5afca59efac3c65026b2d5df5c47e1",passed:41},
    {platform:"macos-intel",jobId:161620304726,artifactId:18036659436,sha256:"6356cdd7b7c1cb395bf1c04127b82504e52b101b844b4180cc0996103ea15c62",passed:43}],
  historicalRetiredPythonFixture:{artifactId:18038360988,sha256:"0191fe5b0aefd7c666745be03c9060eeff36932df589e97d8983a9b24a165540",passed:3,removedFromCurrent:true,productHarness:false},
  worker:{jobId:161620304513,artifactId:18036837235,sha256:"da4901fe4ac29b63c6cc10963d48b8a93a130cd18e0a811a2452c57a7e0f2bd7",cases:5,installedSandboxVerified:false}});
export const SOURCE_ONLY_TREE="d04e17203ab5b9fd172e749d10d1e49f51483e49";
export const PINNED_ENTRIES={
  ".github/workflows/e2e-regression.yml": "100644 blob fda5dc13e61265f428cb7d6194865b34775eead8\t.github/workflows/e2e-regression.yml",
  "docs/quality/E2E-MASTER-TEST-PLAN.md": "100644 blob a8cea844afb05bfbbc115c197d68acee45cc28d3\tdocs/quality/E2E-MASTER-TEST-PLAN.md",
  "examples/plugins/rust-worktree-status-reference/Cargo.lock": "100644 blob 627613b2cfd7bfe66c2592faa44c6bb9a1c98d0c\texamples/plugins/rust-worktree-status-reference/Cargo.lock",
  "examples/plugins/rust-worktree-status-reference/Cargo.toml": "100644 blob a06a5c15dca037bdf5709f73d8a91fea627ec349\texamples/plugins/rust-worktree-status-reference/Cargo.toml",
  "examples/plugins/rust-worktree-status-reference/README.md": "100644 blob 61bbe4105e25ec28a82817680cd4758b2c23cff3\texamples/plugins/rust-worktree-status-reference/README.md",
  "examples/plugins/rust-worktree-status-reference/contract/Cargo.toml": "100644 blob aac5e138d35c563fd18cafe5bf886c2a6bb3b11f\texamples/plugins/rust-worktree-status-reference/contract/Cargo.toml",
  "examples/plugins/rust-worktree-status-reference/contract/src/lib.rs": "100644 blob 652d246bbd8219a06421959194472e45ccd6aeae\texamples/plugins/rust-worktree-status-reference/contract/src/lib.rs",
  "examples/plugins/rust-worktree-status-reference/guest/Cargo.toml": "100644 blob d48764ae8bc2e5fa80049fb0211e2e296e4a7648\texamples/plugins/rust-worktree-status-reference/guest/Cargo.toml",
  "examples/plugins/rust-worktree-status-reference/guest/src/lib.rs": "100644 blob 4b49ca5fb21050c534031d06d348ce73d0af8d28\texamples/plugins/rust-worktree-status-reference/guest/src/lib.rs",
  "examples/plugins/rust-worktree-status-reference/host/Cargo.toml": "100644 blob dcf72a5113b23304442b0ec96230735037d6b301\texamples/plugins/rust-worktree-status-reference/host/Cargo.toml",
  "examples/plugins/rust-worktree-status-reference/host/src/bin/export_fixture.rs": "100644 blob 09a66a9932dd601243c06c913af9da0c3569aa6b\texamples/plugins/rust-worktree-status-reference/host/src/bin/export_fixture.rs",
  "examples/plugins/rust-worktree-status-reference/host/src/lib.rs": "100644 blob e9179319491c00e5d0260481bfdbd67fa88d544d\texamples/plugins/rust-worktree-status-reference/host/src/lib.rs",
  "examples/plugins/rust-worktree-status-reference/reference-proof.py": "100644 blob 3457412ac37acd62c7ec87761521f62f8379579c\texamples/plugins/rust-worktree-status-reference/reference-proof.py",
  "examples/plugins/rust-worktree-status-reference/reference-proof.test.py": "100644 blob b7d95e0430c95f90e9cb2302b69fb849c6de6ed4\texamples/plugins/rust-worktree-status-reference/reference-proof.test.py",
  "examples/plugins/rust-worktree-status-reference/reference-runner.py": "100644 blob a8a01d8a79c9dda90cd21528736bf2e74bb13cc8\texamples/plugins/rust-worktree-status-reference/reference-runner.py",
  "examples/plugins/rust-worktree-status-reference/sidecar/Cargo.toml": "100644 blob 552dfe9fe68816d2b16922b8ad6db9025453e5d5\texamples/plugins/rust-worktree-status-reference/sidecar/Cargo.toml",
  "examples/plugins/rust-worktree-status-reference/sidecar/src/main.rs": "100644 blob 365cdec893bc24e071b452059ad1cb6a465287f3\texamples/plugins/rust-worktree-status-reference/sidecar/src/main.rs",
  "examples/plugins/rust-worktree-status-reference/sidecar/tests/reference.rs": "100644 blob b2f7e569802f2c149100587750e1b241f5ce782a\texamples/plugins/rust-worktree-status-reference/sidecar/tests/reference.rs",
  "packages/plugin-api/index.d.mts": "100644 blob 74fb9a71d24cd72d96d6451eb6c605eed269661c\tpackages/plugin-api/index.d.mts",
  "packages/plugin-api/manifest.schema.json": "100644 blob 6d632fa94faa59f9e37f860e2a6fc1506e110767\tpackages/plugin-api/manifest.schema.json",
  "packages/plugin-cli/cli.test.mjs": "100644 blob 2735652959040fdb29681aae905b5cf371883175\tpackages/plugin-cli/cli.test.mjs",
  "packages/plugin-sdk/HARNESS-ADAPTER-CONFORMANCE.md": "100644 blob b84b3e82b4ea96a1cfb9a4b3f4d8d70e9ffc0012\tpackages/plugin-sdk/HARNESS-ADAPTER-CONFORMANCE.md",
  "packages/plugin-sdk/HARNESS-TRUST.md": "100644 blob f9b11201a085718380766d5044aab0e4e9c26ae3\tpackages/plugin-sdk/HARNESS-TRUST.md",
  "packages/plugin-sdk/OPENCODE-V2-REFERENCE.md": "100644 blob e09f278cff77442508e1e3eafcc76dcf0e47f871\tpackages/plugin-sdk/OPENCODE-V2-REFERENCE.md",
  "packages/plugin-sdk/PI-RPC-REFERENCE.md": "100644 blob 9843e557e3a20ecf14cc52091aa8a2246d9b3c63\tpackages/plugin-sdk/PI-RPC-REFERENCE.md",
  "packages/plugin-sdk/README.md": "100644 blob 80c251e24cca8996a2cd958c706224baef8a3800\tpackages/plugin-sdk/README.md",
  "packages/plugin-sdk/harness-reference-conformance.d.mts": "100644 blob d000d0783bc63ede9b2004c5436f3104b7379dcb\tpackages/plugin-sdk/harness-reference-conformance.d.mts",
  "packages/plugin-sdk/harness-reference-conformance.mjs": "100644 blob 616e40d82b1069ebb551e8b14411aef0baf4f45f\tpackages/plugin-sdk/harness-reference-conformance.mjs",
  "packages/plugin-sdk/harness-reference-fixture.mjs": "100644 blob bfbd51d013f284965adaa11e78410483cb73bc38\tpackages/plugin-sdk/harness-reference-fixture.mjs",
  "packages/plugin-sdk/harness-reference-fixture.test.mjs": "100644 blob d9a7b3b6088bb6b7b86bb9ae8a05fd6a3de5ad7f\tpackages/plugin-sdk/harness-reference-fixture.test.mjs",
  "packages/plugin-sdk/harness-reference.d.mts": "100644 blob bde2801650dd19b9d70b757bac1150a86eb75688\tpackages/plugin-sdk/harness-reference.d.mts",
  "packages/plugin-sdk/harness-reference.mjs": "100644 blob e0f518667b8278bbb5e6cc9ce857516e2929891b\tpackages/plugin-sdk/harness-reference.mjs",
  "packages/plugin-sdk/harness-reference.test.mjs": "100644 blob 5c13049201f013bd8cf83911dff94a92413977e9\tpackages/plugin-sdk/harness-reference.test.mjs",
  "packages/plugin-sdk/harness-release-cli.test.mjs": "100644 blob d64319496670fe87fe30e70b0eb1131c0efde7b4\tpackages/plugin-sdk/harness-release-cli.test.mjs",
  "packages/plugin-sdk/harness-release.d.mts": "100644 blob cb86e24084a7f9068efcc61d9b5f5c1cf6c8e935\tpackages/plugin-sdk/harness-release.d.mts",
  "packages/plugin-sdk/harness-release.mjs": "100644 blob aaa4db4b469b049d1a7172986a239df31c7052ee\tpackages/plugin-sdk/harness-release.mjs",
  "packages/plugin-sdk/harness-release.test.mjs": "100644 blob 789b8c32d6893b033e805bb6ccd2c110ba054fbf\tpackages/plugin-sdk/harness-release.test.mjs",
  "packages/plugin-sdk/harness-trust.d.mts": "100644 blob 467a17e710de0b28c2f71e34a78f4634e3c65ad2\tpackages/plugin-sdk/harness-trust.d.mts",
  "packages/plugin-sdk/harness-trust.mjs": "100644 blob 10007ca303b785fa34d9e50976a001c3a0c94784\tpackages/plugin-sdk/harness-trust.mjs",
  "packages/plugin-sdk/harness-trust.schema.json": "100644 blob 8703be2ac2d1610171f3a4060be900ed1fc49813\tpackages/plugin-sdk/harness-trust.schema.json",
  "packages/plugin-sdk/harness-trust.test.mjs": "100644 blob 5d3ad9631623241d2ffddc061c8ef664185081fe\tpackages/plugin-sdk/harness-trust.test.mjs",
  "packages/plugin-sdk/opencode-v2-reference-demo.mjs": "100644 blob 7e1893ae3259d2b587702f55e37feb8b1f6174ab\tpackages/plugin-sdk/opencode-v2-reference-demo.mjs",
  "packages/plugin-sdk/opencode-v2-reference.d.mts": "100644 blob 00825059f7d699c098a66ea0451106e6273aaaa2\tpackages/plugin-sdk/opencode-v2-reference.d.mts",
  "packages/plugin-sdk/opencode-v2-reference.mjs": "100644 blob 95adc79d2a263922e6c354d9b747b5a6d38df7a5\tpackages/plugin-sdk/opencode-v2-reference.mjs",
  "packages/plugin-sdk/opencode-v2-reference.test.mjs": "100644 blob 48f3ed1c31b6da2ad2604c8f79ec24a4376a5e21\tpackages/plugin-sdk/opencode-v2-reference.test.mjs",
  "packages/plugin-sdk/opencode-v2-reference.typecheck.mts": "100644 blob 29c057c3c5567387d42754f45af0ba8e3f1a1732\tpackages/plugin-sdk/opencode-v2-reference.typecheck.mts",
  "packages/plugin-sdk/package.json": "100644 blob f4a6de419354938eb789426f227de65f6f5954d1\tpackages/plugin-sdk/package.json",
  "packages/plugin-sdk/pi-rpc-reference-demo.mjs": "100644 blob fce762878a06df09632454dd377993479af5ad60\tpackages/plugin-sdk/pi-rpc-reference-demo.mjs",
  "packages/plugin-sdk/pi-rpc-reference.d.mts": "100644 blob 7b5e9036a1f5fd542f051bc5ea1fb33913d14873\tpackages/plugin-sdk/pi-rpc-reference.d.mts",
  "packages/plugin-sdk/pi-rpc-reference.fixture.mjs": "100644 blob cfa1c9edefe9205af64004ed6acadb4424a413c0\tpackages/plugin-sdk/pi-rpc-reference.fixture.mjs",
  "packages/plugin-sdk/pi-rpc-reference.mjs": "100644 blob b11580d0d6badf4d7f032bf2b63f20f1382fd992\tpackages/plugin-sdk/pi-rpc-reference.mjs",
  "packages/plugin-sdk/pi-rpc-reference.test.mjs": "100644 blob d475bbee3b37d3899cfc5490acb2844601638bf7\tpackages/plugin-sdk/pi-rpc-reference.test.mjs",
  "plugin-host/examples/worktree-status-component.rs": "100644 blob 6bd15af05c4b60bec08ccb25eb38c9f81238c102\tplugin-host/examples/worktree-status-component.rs",
  "scripts/plugin-worktree-reference-producer.py": "100644 blob 926e20f81d825869f0038a62085d0845d5564157\tscripts/plugin-worktree-reference-producer.py",
  "scripts/plugin-worktree-reference-producer.sh": "100644 blob 75d8ae6010c3099976963324e21843b3a81b7008\tscripts/plugin-worktree-reference-producer.sh",
  "scripts/plugin-worktree-reference-producer.test.py": "100644 blob 318032a1dd433dea768c268b900d684fcd8d6847\tscripts/plugin-worktree-reference-producer.test.py",
  "src-tauri/src/extensions/acquisition/mod.rs": "100644 blob 8d9e57c6f0bfecd33eb7734d789e7eb15ab739e9\tsrc-tauri/src/extensions/acquisition/mod.rs",
  "src-tauri/src/extensions/acquisition/tests.rs": "100644 blob f942697de1b51609b21678041c84f804eee20ca7\tsrc-tauri/src/extensions/acquisition/tests.rs",
  "src-tauri/src/extensions/broker/component_snapshot.rs": "100644 blob d7313587fce642ed8509b43417a87c2d13d047ab\tsrc-tauri/src/extensions/broker/component_snapshot.rs",
  "src-tauri/src/extensions/broker/component_snapshot/acquisition.md": "100644 blob a1410a29f6a5af6885eb91430e049a14ef3c9d6d\tsrc-tauri/src/extensions/broker/component_snapshot/acquisition.md",
  "src-tauri/src/extensions/broker/component_snapshot/acquisition_fixture.rs": "100644 blob b6c4d4fa74884263b1a1b92f00c19b1d2caf101d\tsrc-tauri/src/extensions/broker/component_snapshot/acquisition_fixture.rs",
  "src-tauri/src/extensions/broker/harness-process.md": "100644 blob 5815b6b9a3a2f4f0bb23389ef6917fd8683788a0\tsrc-tauri/src/extensions/broker/harness-process.md",
  "src-tauri/src/extensions/broker/harness-selection.md": "100644 blob 752fd9be3e1b20edbfdffd4d811403a97dc1964b\tsrc-tauri/src/extensions/broker/harness-selection.md",
  "src-tauri/src/extensions/broker/harness_process.rs": "100644 blob 6708d7b1fc8e3033e13230698e906379852b3481\tsrc-tauri/src/extensions/broker/harness_process.rs",
  "src-tauri/src/extensions/broker/harness_process/peer.rs": "100644 blob 62db10b327a7a45c9ea1c6c3a3a55b0ab5b36e50\tsrc-tauri/src/extensions/broker/harness_process/peer.rs",
  "src-tauri/src/extensions/broker/harness_process/peer/fixture_bridge.rs": "100644 blob 4c46c6c581c3c4eeb1341ec57f7b234afb54a42e\tsrc-tauri/src/extensions/broker/harness_process/peer/fixture_bridge.rs",
  "src-tauri/src/extensions/broker/harness_selection.rs": "100644 blob bb93aaa6eb752470c0f925fb8d192064b9bdf5ea\tsrc-tauri/src/extensions/broker/harness_selection.rs",
  "src-tauri/src/extensions/broker/harness_selection/external-trust-test-vectors.json": "100644 blob e81f4df57dc597941bca8e7508452c12fa0dbe7b\tsrc-tauri/src/extensions/broker/harness_selection/external-trust-test-vectors.json",
  "src-tauri/src/extensions/broker/harness_selection/external_trust.rs": "100644 blob a0d4676f837dba9915e07c29a726b4c691cc6b19\tsrc-tauri/src/extensions/broker/harness_selection/external_trust.rs",
  "src-tauri/src/extensions/broker/harness_selection/external_trust/developer_enrollment.rs": "100644 blob 72d76c0a37a9559e3a5ef28d676197f512163edb\tsrc-tauri/src/extensions/broker/harness_selection/external_trust/developer_enrollment.rs",
  "src-tauri/src/extensions/broker/native_run.rs": "100644 blob 53ae90487a857842d919cdb897c6651c9d2310fc\tsrc-tauri/src/extensions/broker/native_run.rs",
  "src-tauri/src/extensions/broker/passive-session.md": "100644 blob e047a0bcfd34e70fc8b886731eb22795ca0a78a3\tsrc-tauri/src/extensions/broker/passive-session.md",
  "src-tauri/src/extensions/broker/passive_session.rs": "100644 blob f424cde1a0007d76803ef461d16edcf5ac507f29\tsrc-tauri/src/extensions/broker/passive_session.rs",
  "src-tauri/src/extensions/broker/worker_activation.rs": "100644 blob fc4f8315b210b918db9b436286f7824e83f0b89d\tsrc-tauri/src/extensions/broker/worker_activation.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable.md": "100644 blob 01ed05b9c1ea8e081841951e01d11c772b659233\tsrc-tauri/src/extensions/broker/worker_activation/executable.md",
  "src-tauri/src/extensions/broker/worker_activation/executable.rs": "100644 blob e72fe9922ae1452e6f5a3550815a0260099e20ee\tsrc-tauri/src/extensions/broker/worker_activation/executable.rs",
  "src-tauri/src/extensions/manifest.rs": "100644 blob 56254a3c267d4481ba4c15d6d0fdc419f18dbe67\tsrc-tauri/src/extensions/manifest.rs",
  "src-tauri/src/extensions/package.rs": "100644 blob c4c95011b25161bb4e99e9c16230ef84bf3bcfc7\tsrc-tauri/src/extensions/package.rs",
  "src-tauri/src/extensions/registry.rs": "100644 blob 7797317261aab7b530790586c5b92a8a5b4909e0\tsrc-tauri/src/extensions/registry.rs",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob 331545904e2d58dfef3fecd419905cf0f3f90998\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/StructuredViewContent.tsx": "100644 blob ca03ab38f9c67d274020c135fa33f3568e36a86c\tsrc/features/extensions/StructuredViewContent.tsx",
  "src/features/extensions/api.ts": "100644 blob 034b76ded78e4e023950aab5e8a6d7c41f7dc117\tsrc/features/extensions/api.ts",
  "src/features/extensions/dynamic-view-session.ts": "100644 blob a443086bb6373d3c79651b685251e06872447ecd\tsrc/features/extensions/dynamic-view-session.ts",
  "src/features/extensions/install-preview.ts": "100644 blob e4a011a6a93a9ace6cbbb22674b853dc2f4912d7\tsrc/features/extensions/install-preview.ts",
  "src/features/extensions/worktree-status-view.ts": "100644 blob 8ba2015f3ed90a8ee174533ff848d15d9b556387\tsrc/features/extensions/worktree-status-view.ts",
  "src/lib/extensions/agent-harness-builtin.ts": "100644 blob fb0f6dfb7a2c834de992d51d65b84ead9e13b7c6\tsrc/lib/extensions/agent-harness-builtin.ts",
  "src/lib/extensions/agent-harness-passive-adapter.md": "100644 blob d4819e5dd2cff5da0de414a0723e3e9af9fb7015\tsrc/lib/extensions/agent-harness-passive-adapter.md",
  "src/lib/extensions/agent-harness-passive-adapter.ts": "100644 blob a5915da6bb9df7419069f570ffeb0be698cc6504\tsrc/lib/extensions/agent-harness-passive-adapter.ts",
  "src/lib/extensions/agent-harness-preview.md": "100644 blob 44682a28e1f47a949f0c19a1d744a38f64a05cc4\tsrc/lib/extensions/agent-harness-preview.md",
  "src/lib/extensions/agent-harness-reference.jsonl": "100644 blob 39abd23fd98b0b52ed2cacb1ca4f34d850d187b1\tsrc/lib/extensions/agent-harness-reference.jsonl",
  "src/lib/extensions/agent-provider-adapter.md": "100644 blob b818fbde5ac055cf61ba1f32b2dc2b2a1d4feb5d\tsrc/lib/extensions/agent-provider-adapter.md",
  "src/lib/i18n/zh-CN.ts": "100644 blob 70fbdb2f5d5d45cf3a142a839dd7caf7c7e267b6\tsrc/lib/i18n/zh-CN.ts",
  "src/test/agent-harness-adapter-conformance.test.ts": "100644 blob 610438778458cf7a3ae43a0538ff69dbf95829ba\tsrc/test/agent-harness-adapter-conformance.test.ts",
  "src/test/agent-harness-passive-adapter.test.ts": "100644 blob d42106f76b3f2d5bfe706382a380db9d88c056b4\tsrc/test/agent-harness-passive-adapter.test.ts",
  "src/test/agent-harness-preview.test.ts": "100644 blob 76f4e486f7abf6ef4543b21125f1d551d046ddc4\tsrc/test/agent-harness-preview.test.ts",
  "src/test/dynamic-view-session.test.tsx": "100644 blob 2052b446d37598a5254f56304201eb09a5da5e24\tsrc/test/dynamic-view-session.test.tsx",
  "src/test/extensions-settings.test.tsx": "100644 blob a092ddc79bb64cccb1e51798773f8e6d65d50c9c\tsrc/test/extensions-settings.test.tsx",
  "src/test/harness-reference-fixture-sdk.test.ts": "100644 blob 6831f704cb499acece57d602933ed1cb4161e18a\tsrc/test/harness-reference-fixture-sdk.test.ts",
  "src/test/worktree-status-view.test.tsx": "100644 blob 68ac925ec4826dbd3704bf972323fa02902bf9b7\tsrc/test/worktree-status-view.test.tsx",
  "test/e2e/catalog/cases.json": "100644 blob 280028e17564f05020517086cc0cee6d30c21c10\ttest/e2e/catalog/cases.json"
};
export const DELETED=[
  "packages/plugin-sdk/PYTHON-NATIVE-REFERENCE.md",
  "packages/plugin-sdk/harness-reference-cross-language.test.mjs",
  "packages/plugin-sdk/harness-reference-python.test.py",
  "packages/plugin-sdk/harness-reference.py",
  "packages/plugin-sdk/python-native-reference.py",
  "packages/plugin-sdk/python-native-reference.test.mjs",
  "scripts/agent-harness-stdio-reference.mjs",
  "scripts/agent-harness-stdio-reference.test.mjs",
  "scripts/plugin-python-native-reference-hosted.sh",
  "src/lib/extensions/agent-harness-reference.py",
  "src/test/harness-reference-python-sdk.test.ts"
];
export const UNCHANGED={
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src/lib.rs": "9beab58309e7ff7adac4e3f007a050d60390dbf9",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/extensions/mod.rs": "e143156a6ac143019248e3c7a632b90054fd1e09",
  "src-tauri/src/extensions/source_ipc.rs": "e0b6a73d65a8603bd71b6071da9444cd3a9b764f",
  "packages/plugin-api/index.mjs": "87fda3789a21d0f6f8b7f398c6eab0adfee345aa",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host/src": "65544a5d19cb358ddf272763846b6fe8fa426d23",
  "plugin-host/wit": "19faf91540e4b3b7696a7f74e0da5de209077e5a",
  "plugin-host/Cargo.toml": "40b304a341b04d072d570c121a92542a8be79415",
  "plugin-host/Cargo.lock": "788e04341693eb7a0866280982882b38169ad361",
  "plugin-host/ci/confined_scope.py": "deb7f15f4707bc1d06a70e88071f2d1314092a80",
  "scripts/plugin-structured-worker-python-scope.mjs": "4a5e6e8843a4debdfa57c14534b615c73b9a868f",
  "scripts/plugin-structured-worker-python-scope.test.mjs": "488e14ba9fd9524cc16bf320e3a2d0a0c429e6c3",
  "scripts/check-dead-surface.mjs": "7e159650981731a14255828a8cfcf471a148c70a",
  "scripts/check-e2e-catalog.mjs": "f566bf9dced24d2f792c959ae2ee236b0f31169d"
};
export const TREES={
  "src-tauri": "8f79b15ac5ff3ef4a326a7b758384380c507759e",
  "packages/plugin-api": "f0d26e050339f34ea342911cd4dbb61c1023fc49",
  "packages/plugin-cli": "97ea1e57612370e2530984ad8fea95306f6f719c",
  "packages/plugin-sdk": "7d04554c3dd7956865e04013287a089201ff74ee",
  "plugin-host": "f1b69e83ed1da227c454949a9fc50719ce27d38e",
  "examples/plugins/rust-worktree-status-reference": "ae0d381987ac9585ae8af994dfcb0e8daec104ab"
};
export const COMPONENT_ROSTER={
  "agent-harness-adapter-conformance.test.ts": [
    "fixed Harness provider references use the existing Core v1 registration and ledger pi actual offline fixture transcript -> exact real Core parser and lifecycle (completed)",
    "fixed Harness provider references use the existing Core v1 registration and ledger pi actual offline fixture transcript -> exact real Core parser and lifecycle (cancelled)",
    "fixed Harness provider references use the existing Core v1 registration and ledger pi actual offline fixture transcript -> exact real Core parser and lifecycle (failed)",
    "fixed Harness provider references use the existing Core v1 registration and ledger opencode actual offline fixture transcript -> exact real Core parser and lifecycle (completed)",
    "fixed Harness provider references use the existing Core v1 registration and ledger opencode actual offline fixture transcript -> exact real Core parser and lifecycle (cancelled)",
    "fixed Harness provider references use the existing Core v1 registration and ledger opencode actual offline fixture transcript -> exact real Core parser and lifecycle (failed)",
    "fixed Harness provider references use the existing Core v1 registration and ledger registration is a declaration, not a grant; unsupported providers/features cannot expand it",
    "fixed Harness provider references use the existing Core v1 registration and ledger Codex continues existing native callback mirror without inventing external identity or protocol sequence"
  ],
  "agent-harness-native-route.test.ts": [
    "trusted opt-in existing native Harness route legacy Review without opt-in uses one original invocation and no new identity read",
    "trusted opt-in existing native Harness route one opt-in real Review entry observes exact native event and known cost, never prompt or raw transcript",
    "trusted opt-in existing native Harness route active Codex metadata is passive: exact approval cannot invoke reusable-id control",
    "trusted opt-in existing native Harness route existing explicit legacy control commands retain their exact IPC shape",
    "trusted opt-in existing native Harness route Review captures every IPC field and original callback before delayed identity validation",
    "trusted opt-in existing native Harness route Session deep-copies every IPC field and nested MCP/image payload before delayed identity validation",
    "trusted opt-in existing native Harness route wrong checkout, provider, expired grant and same-route concurrent use cannot start a second native invocation",
    "trusted opt-in existing native Harness route stale active scope or wrong account/ref never reaches native control and legacy user event still delivers"
  ],
  "agent-harness-passive-adapter.test.ts": [
    "offline passive provider projection (no real provider transport) advertises no actual provider capability for OpenCode or Pi; retired Python is rejected",
    "offline passive provider projection (no real provider transport) OpenCode inbox/idle is not terminal; explicit same execution interruption is",
    "offline passive provider projection (no real provider transport) Pi prompt response and agent_end do not settle retries/follow-up",
    "offline passive provider projection (no real provider transport) OpenCode explicit fixture terminal is accepted, duplicate and foreign run are not new work",
    "offline passive provider projection (no real provider transport) rejects non-provider signals, extra fields and invented terminal outcomes"
  ],
  "agent-harness-preview.test.ts": [
    "Agent Harness preview contract strict UTF-8 JSONL accepts chunked frames and refuses malformed/ambiguous/truncated input",
    "Agent Harness preview contract host authorization intersects capabilities and refuses transport/account/repo/worktree/generation mismatches",
    "Agent Harness preview contract exact two sessions don't cross-talk; duplicates, sequence gaps, stale events and reconnect require exact cursor",
    "Agent Harness preview contract cancel receipt is not terminal; exact idempotency and actual terminal prevent late old-run events",
    "Agent Harness preview contract usage retains missing fields and separates estimated snapshots, request attempts and subagent availability",
    "Agent Harness preview contract binds message approval to an exact draft digest and keeps private host extras out of adapter-visible identity",
    "Agent Harness preview contract separate authenticated account/worktree connections cannot reuse session IDs or late event authority",
    "Agent Harness preview contract exposes bounded edit signals, never Git-confirmed by adapter, and fails closed at connection memory budget",
    "Agent Harness preview contract no agent event can authorize an arbitrary path, operation or reconnect after revoke/expiry",
    "Agent Harness preview contract runs identical language-neutral synthetic JSONL reference trace without launching backend or claiming external sessions",
    "existing native Hook read-only adapter only claimed metadata supported; absent OpenCode/Pi integration not misrepresented",
    "existing native Hook read-only adapter normalizes exact native Hook snapshot, avoids usage/session state inference, rejects foreign checkout and ambiguous duplicate",
    "existing native Hook read-only adapter real existing production invoke route reads only exact scoped repository and revalidates identity",
    "passive existing native run channel adapter observes the actual existing channel gate, native session ID and terminal only; no raw transcript or cost invention",
    "passive existing native run channel adapter Claude reported cost remains reported; wrong run, wrong identity, cancellation ack, and revoked preview cannot affect another turn"
  ],
  "dynamic-view-session.test.tsx": [
    "host dynamic structured view session (trusted fixture ingress only) renders bounded full replacements in the real static host renderer and retires atomically",
    "host dynamic structured view session (trusted fixture ingress only) rejects every forged authority field, stale or skipped sequence and malformed payload without replacing the last accepted snapshot",
    "host dynamic structured view session (trusted fixture ingress only) prevents old generation delivery after A→B→A context, same id run restart, cancellation and exact immutable replacement",
    "host dynamic structured view session (trusted fixture ingress only) distinguishes remote source locks even for same package bytes and revokes before notifying subscribers",
    "host dynamic structured view session (trusted fixture ingress only) scopes exact MR and Worktree bindings, and rejects unavailable or disabled declaration"
  ],
  "extension-contribution-host.test.tsx": [
    "declarative extension host mounts only enabled valid declarative zero-permission contributions, keyed by immutable identity",
    "declarative extension host mounts an enabled remote contribution only with matching immutable source lock and no permissions",
    "declarative extension host distinguishes local and remote snapshots with identical package bytes by immutable source identity",
    "declarative extension host does not retain a selected repository dashboard across a same-package origin replacement",
    "declarative extension host rejects stale remote-to-different-remote review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host rejects stale local-to-remote review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host rejects stale remote-to-local review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host partitions exact My Work and repository slots and never mounts the other slot even with mixed host input",
    "declarative extension host renders dashboard data as text only and removes revoked or verifying content",
    "declarative extension host loads an editable profile without running, then revalidates exact digest before an explicit user run",
    "declarative extension host invalidates the host registry on a Core change event and removes contributions",
    "declarative extension host refuses stale selected profiles when the fresh registry disables or replaces them",
    "host declarative review profile parity legacy built-in MR suggestion remains byte-identical and explicit even when extension loading fails",
    "host declarative review profile parity legacy saved profile requires explicit opt-in, preserves recency and feedback, and never runs when selected",
    "host declarative review profile parity refuses delayed external profile validation after exact comparison changes in a retained component",
    "host declarative review profile parity refuses delayed external profile validation after exact provider changes in a retained component"
  ],
  "extension-snapshot-lifecycle.test.tsx": [
    "enables and deactivates exact installed declarative contributions only from authoritative state and explicitly uninstalls with bound local identity",
    "rejects an old same-ID confirmation after another window refreshes a replacement snapshot and leaves its contribution active",
    "binds remote source lock in an explicit uninstall and never removes a same-package replacement racing the cached confirmation"
  ],
  "extensions-settings.test.tsx": [
    "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
    "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate host without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign identity without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unknown runtime without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unexpected path without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses inexact provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings never turns Developer Mode or an enabled declarative extension into a grant",
    "Extensions Settings native transport contract is off by default, requires explicit folder selection and confirms digest-bound disabled install",
    "Extensions Settings native transport contract previews the exact My Work dashboard slot distinctly from the repository slot without installing or granting",
    "Extensions Settings native transport contract permission requests are visible and never enabled; cancel and failed previews do not install",
    "Extensions Settings native transport contract explicit enable, deactivate and confirmed uninstall consume authoritative returned state",
    "Extensions Settings native transport contract keeps the exact pending mutation identity and waits for authoritative error refresh before another write",
    "Remote extension source consent validates exact remote lock bindings and refuses invalid previews",
    "Remote extension source consent requires explicit network preview and exact second consent for https://github.com/fixture/review",
    "Remote extension source consent requires explicit network preview and exact second consent for npm:@fixture/review@1.0.0",
    "Remote extension source consent discards canceled late native receipt without installing or reopening",
    "Remote extension source consent requires a new explicit preview after a rejected installation",
    "Installed snapshot conflict preview keeps exact package and provenance identity separate from same-ID conflicts",
    "Installed snapshot conflict preview already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state",
    "Installed snapshot conflict preview remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced",
    "Installed snapshot conflict preview blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry",
    "Versioned separate Harness descriptors in actual Extensions Settings preserves a native-marked retired descriptor for exact removal only, without exposing capabilities or blocking other installs",
    "Versioned separate Harness descriptors in actual Extensions Settings refuses a retired descriptor masquerading as a directory preview",
    "Versioned separate Harness descriptors in actual Extensions Settings installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest",
    "Versioned separate Harness descriptors in actual Extensions Settings installs https://github.com/fixture/review metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings installs npm:@fixture/review@1.0.0 metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions",
    "Versioned separate Harness descriptors in actual Extensions Settings rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing",
    "previews a structured view with native controls but all package navigation buttons disabled before installation"
  ],
  "harness-reference-fixture-sdk.test.ts": [
    "actual fixed generic Node fixture enters the Core v1 JSONL decoder and scoped host ledger"
  ],
  "harness-reference-sdk.test.ts": [
    "Developer SDK reference interoperates with actual Core v1 parser and ledger exact declaration roster and frames through real JSONL parser, host intersection, scoped request, cancel receipt and terminal",
    "Developer SDK reference interoperates with actual Core v1 parser and ledger encoder cannot register actual host session or grant capabilities; Core still rejects foreign transport or no host grant"
  ],
  "myworks-home.test.tsx": [
    "GitLab work home creates, edits, and removes a custom queue without changing Team labels",
    "GitLab work home loads connected GitLab queues without showing a connection footer",
    "GitLab work home keeps the work category and filter when the Repositories tab is opened",
    "GitLab work home clears fresh home pages when reconnecting without any repository status query",
    "GitLab work home detects a CLI account change independently and clears inactive personal pages",
    "GitLab work home does not reopen a canceled MR when an unmounted clone finishes later",
    "GitLab work home seeds an MR clone and uses GitLab authentication before continuing to detail",
    "GitLab work home loads only the selected category and leaves the team query disabled until labels are configured",
    "GitLab work home completes one host's Todo without removing another host's identically numbered Todo",
    "GitLab work home retains a Todo after completion fails",
    "declarative My Work static dashboard host opens a static guide alongside unchanged work queues and filters (vertical=false)",
    "declarative My Work static dashboard host opens a static guide alongside unchanged work queues and filters (vertical=true)",
    "declarative My Work static dashboard host hides static content during native verification, removes it on revocation and requires a new explicit open",
    "declarative My Work static dashboard host does not mount repo-only, ungranted, disabled, or inactive contributions in My Work",
    "opens the exact existing My Work queue only through an explicit structured button and a fresh native declaration",
    "rejects a late structured My Work click after the user selected a different queue",
    "retiring a pending structured action is irreversible when the work queue changes away and back"
  ],
  "repo-global-search.test.tsx": [
    "searches actual Repo Changes, preserving staged and unstaged sides and opening unchanged files only on opt-in",
    "opens an exact unchanged Markdown search result in Source despite Preview default",
    "lands an exact staged line in the actual worktree staging renderer",
    "does not navigate a stale mutable worktree match",
    "uses exact commit file reads and retires old search sessions when commit changes",
    "opens global keyword search from the actual RepositoryView header",
    "places the repository collapse control in the file toolbar in both file scopes, and restores focus on expansion",
    "keeps the actual repository file tree toolbar in a hover popover, with its retained commit form",
    "opens the exact enabled plugin dashboard from the real repository command palette, with duplicate titles scoped by plugin",
    "removes a revoked dashboard palette action while open and keeps the other plugin and Core actions",
    "denies deferred dashboard selection if repository identity changes as the palette closes",
    "denies deferred dashboard selection when the registry is invalidated before the dispatch",
    "does not register extension dashboard actions from a detached detail-only repository surface",
    "denies a deferred dashboard command after exact same package is replaced with a different source lock",
    "keeps dashboard selection scoped to a mounted checkout without reviving the previous repo selection",
    "opens the real structured Repo view, searches/sorts local cells and uses a fresh exact explicit host navigation",
    "rejects a structured action after native fresh same-package origin replacement or read failure without navigating",
    "denies an in-flight structured Repo route after actual checkout changes"
  ],
  "structured-view-validator.test.tsx": [
    "structured view renderer safety refuses hostile shape, unsupported route, ambiguous IDs, row width and bounds before mounting",
    "structured view renderer safety keeps requested permissions, disabled and wrong developer-mode views unmounted"
  ],
  "worktree-status-view.test.tsx": [
    "normalized Core Worktree status to structured host fixture projects only independently verified bounded status/counts into the real read-only structured renderer",
    "normalized Core Worktree status to structured host fixture refuses any full executable, native context, exact request, status, epoch, session, run or sequence mismatch",
    "normalized Core Worktree status to structured host fixture retires before notification, refuses old leased delivery even for byte-identical rebind and denies disabled UI registration",
    "normalized Core Worktree status to structured host fixture validates exact SHA width, decimal u64 without precision loss and bounded count sum before binding, and derives clean/conflict independently"
  ]
};
export const SDK_ROSTER=[
  "all committed declarative example directories pass the actual CLI",
  "template init creates only an inert manifest and refuses overwrite",
  "no unimplemented commands pretend to install, run, sign or publish",
  "root symlink and nested symlink, JS entries, executable files, malformed UTF8 refused",
  "manifest text is bounded, strict JSON duplicate (including escaped keys), no invalid Unicode",
  "strict publisher identity, stable versions, Unicode byte lengths, no controls",
  "compatible exact, caret incl zero-major and bounded pair; no wildcard or prerelease manifest",
  "recognized requested permissions are metadata only and block preview enabling",
  "runtime and executable/DOM action injection rejected, never execute prompt",
  "documentation files inert and no live status claim in dashboard",
  "versioned inert Harness descriptor validates through actual CLI without enable eligibility",
  "My Work dashboard template and exact contribution slot stay inert",
  "structured view template validates exact host nodes, bounds, surface routes and refuses executable/ambiguous input",
  "actual fixed generic reference process preserves exact protocol vector and distinct cancellation terminal",
  "fixed reference verifier rejects foreign stale malformed duplicate truncated extra and oversized bytes",
  "complete capability roster, closed unsupported declarations and no implicit capabilities",
  "exact identity and handshake, each foreign session field, run and transport denied",
  "event output copies and exact payloads; malformed, oversized, stale or unsupported events consume no sequence",
  "request/draft identity, cancellation acknowledgment remains working until exact terminal event",
  "all terminal outcomes distinct, revocation is disconnected not completed/cancelled",
  "immutable offline exact comparison, no review capability, no mutable branch or extra context",
  "existing Core tool lifecycle permits only exact scoped ID/category, no payload or replay authority",
  "actual local reference artifact bytes, real subprocess transcript and three external signatures through CLI prepare/verify across providers",
  "CLI fails closed on extra files, malformed config, capability escalation, changed byte artifacts and signature mismatch",
  "single-link regular inputs only, no symlink/hardlink path substitution",
  "currently expired correctly signed dual metadata cannot prepare a release request",
  "actual fixed generic reference process emits and verifies exact negotiated trace, all unsupported operations remain unavailable",
  "both supported descriptor provider names preserve exact version but never imply actual provider support",
  "real Ed25519 third role signed dossier binds dual artifact, exact executable/source/recipe and synthetic proof across provider families",
  "mismatched artifact/source/recipe/dual profile or forged expanded claims never retain signature consistency",
  "builder role cannot reuse provider or publisher identity/key, detached provenance never grants authority",
  "independent 12 signed provider/package pairs bind exact inert package and remain authority-free",
  "all 60 independently valid Ed25519 signatures over forbidden body policy deny",
  "separate signer roles, byte pins, signatures and epochs are not interchangeable",
  "descriptor byte or docs changes and foreign provider/context cannot retain binding",
  "detached artifacts never enter a package whose digest is being signed",
  "provider profile can prepare a narrower descriptor without authorizing the old package binding",
  "actual loopback HTTP+SSE completes exact fresh OpenCode synthetic session, streams and tools",
  "actual interrupt HTTP acknowledgement is nonterminal before distinct interrupted event and readback",
  "actual execution failure is distinct, sanitized and verified inactive with no provider error leakage",
  "actual HTTP/SSE rejects foreign location, replay, unreconciled text and false terminal readback",
  "strict context/version/capability/foreign admission and stale event refusal",
  "SSE byte fragments, invalid UTF8, duplicated JSON fields, truncation and unknown field are closed",
  "actual fixed subprocess negotiates exact synthetic session, stream, queue-clear, abort, recheck and terminal",
  "actual fixed subprocess reports completed versus provider-shaped failed without cancellation or fake usage",
  "actual fixed subprocess denies foreign session, queued prompt, retry, late events, wrong abort and foreign queued work",
  "version and source pinned exactly; synthetic capability subset copied; all other contexts denied",
  "prompt response and low-level agent_end are nonterminal; abort acknowledgment plus settled still require same idle session",
  "foreign/stale response, busy or queued session, duplicate start and unverified events permanently disconnect",
  "LF decoder handles byte fragments, CRLF and Unicode separators; duplicate/oversize/truncation/invalid UTF8 denied",
  "actual Pi-shaped child multi-turn tool lifecycle maps only scoped Core status, with no argument/result leakage",
  "actual Pi-shaped child denies foreign/misordered tool, mismatched arguments/result, late tool and dirty fresh session",
  "actual fixed child quarantines returned unsent text once, never aborts or replays an unapproved queue",
  "unsupported switch responses, including successful cancelled switch, never change a binding or admit a new run",
  "malformed and stale clear_queue replies never enable abort or expose a purported draft",
  "source grammar rejects host, userinfo, traversal, range/slash ambiguity, arbitrary URLs",
  "GitHub default branch and pinned directory yield identical exact SHA256 package lock",
  "GitHub exact tree modes, path and blobs, no metadata-supplied URI followed",
  "npm exact dist-tag pin, SHA512, same Core-compatible digest; scripts remain inert",
  "npm integrity mismatch, registry host confusion and manifest mismatch fail closed",
  "tar rejects links, traversal, duplicate case-folded, exec, invalid checksum and excess data",
  "strict ZIP validates stored and deflate, rejects links, scripts, traversal, duplicate paths and byte tampering",
  "GitHub release immutable asset ID plus SHA256, not unverified tag or guessed signature",
  "credential-free bounded transport rejects redirects except exact allowlisted asset host",
  "duplicate metadata keys and arbitrary redirect allowlists fail closed",
  "real source resolver accepts exact inert v2 descriptor across GitHub/npm, never enables it"
];
export const NATIVE_COMMON_ROSTER=[
  "extensions::acquisition::tests::actual_host_preview_cancel_clear_and_late_result_are_isolated",
  "extensions::acquisition::tests::actual_host_preview_token_binds_exact_source_window_action_and_single_use",
  "extensions::acquisition::tests::archives_fail_closed_on_traversal_executable_special_duplicate_tamper_and_trailing",
  "extensions::acquisition::tests::github_bad_tree_blob_and_unapproved_network_fail_before_install",
  "extensions::acquisition::tests::github_exact_tree_blob_framing_and_source_lock_consent",
  "extensions::acquisition::tests::github_harness_descriptor_crlf_bytes_are_not_lf_approval",
  "extensions::acquisition::tests::github_harness_descriptor_exact_source_token_and_install",
  "extensions::acquisition::tests::github_release_asset_exact_id_archive_integrity_and_lock",
  "extensions::acquisition::tests::npm_harness_descriptor_exact_preview_consent_and_separate_install",
  "extensions::acquisition::tests::npm_pinned_tarball_sri_identity_and_no_lifecycle_execution",
  "extensions::acquisition::tests::remote_declarative_lifecycle_requires_exact_source_lock_not_local_or_other_origin",
  "extensions::acquisition::tests::sources_reject_untrusted_hosts_ambiguous_refs_and_unsafe_names",
  "extensions::broker::component_snapshot::acquisition_fixture::executable_acquisition_github_exact_bytes_and_one_shot_approval",
  "extensions::broker::component_snapshot::acquisition_fixture::executable_acquisition_github_rejects_archive_mismatch_and_nonregular_entries",
  "extensions::broker::component_snapshot::acquisition_fixture::executable_acquisition_npm_integrity_identity_and_no_lifecycle",
  "extensions::broker::component_snapshot::tests::ambiguous_entries_extra_native_traversal_duplicates_and_nonregular_modes_refused",
  "extensions::broker::component_snapshot::tests::bounded_length_digest_header_reject_native_core_wasm_wat_and_truncated_bytes",
  "extensions::broker::component_snapshot::tests::exact_immutable_snapshot_retains_owned_bytes_but_worker_validation_remains_pending",
  "extensions::broker::component_snapshot::tests::independently_pinned_manifest_component_package_and_lock_detect_tamper",
  "extensions::broker::component_snapshot::tests::independently_pinned_source_lock_cannot_claim_other_origin_material_version_or_package",
  "extensions::broker::component_snapshot::tests::manifest_unknown_duplicate_and_omitted_import_fields_are_not_ambiguous",
  "extensions::broker::component_snapshot::tests::production_unavailable_and_current_declarative_manifest_schema_unchanged",
  "extensions::broker::component_snapshot::tests::versions_exact_identity_world_abi_and_manifest_declarations_cannot_expand_scope",
  "extensions::broker::harness_process::peer::tests::private_peer_authenticated_foreign_session_and_timeout_never_terminal",
  "extensions::broker::harness_process::peer::tests::private_peer_exact_hmac_interoperability_vector",
  "extensions::broker::harness_process::peer::tests::private_peer_exact_profile_authentication_cancel_terminal_and_close",
  "extensions::broker::harness_process::peer::tests::private_peer_replay_direction_transcript_and_bounded_wire_refuse",
  "extensions::broker::harness_process::peer::tests::private_peer_wrong_secret_version_profile_capabilities_and_scope_deny",
  "extensions::broker::harness_process::tests::harness_frame_bounds_exact_sequence_and_no_fabricated_terminal",
  "extensions::broker::harness_process::tests::harness_frame_exact_interoperability_and_run_data_budgets",
  "extensions::broker::harness_process::tests::real_synthetic_harness_process_cancel_receipt_then_terminal_same_session_followup",
  "extensions::broker::harness_process::tests::real_synthetic_harness_stall_timeout_kills_reaps_without_terminal",
  "extensions::broker::harness_process::tests::real_synthetic_harness_two_processes_foreign_events_and_unsupported_capabilities",
  "extensions::broker::harness_selection::external_trust::tests::developer_enrollment_distinct_keys_and_immutable_candidate_artifacts",
  "extensions::broker::harness_selection::external_trust::tests::developer_enrollment_exact_native_decision_once_never_release_catalog",
  "extensions::broker::harness_selection::external_trust::tests::developer_enrollment_revocation_expiry_registry_epoch_and_no_epoch_deny",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_capability_intersection_allows_narrower_declaration_never_expansion",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_exact_two_artifact_registry_and_retained_executable_metadata_all_families",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_foreign_provider_platform_installed_digest_and_requested_capabilities_deny",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_independent_catalog_epochs_revocation_and_validity_intersection",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_native_consent_real_authenticated_peer_exact_binding_or_denial",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_native_consent_revocation_registry_or_foreign_context_never_obtains_peer",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_real_descriptor_epochs_revoke_uninstall_reinstall_and_dev_change",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_rejects_role_swap_shared_keys_domains_tamper_and_wrong_pins",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_same_bytes_other_selection_and_rotation_never_revalidate",
  "extensions::broker::harness_selection::external_trust::tests::external_trust_valid_signatures_cannot_expand_profile_or_detached_package_binding",
  "extensions::broker::harness_selection::tests::harness_selection_content_and_checkout_replacement_expiry_latch_closed",
  "extensions::broker::harness_selection::tests::harness_selection_exact_scope_consent_only_proves_readiness_never_launch",
  "extensions::broker::harness_selection::tests::harness_selection_missing_expired_or_mismatched_review_consent_denies",
  "extensions::broker::harness_selection::tests::harness_selection_same_bytes_replacement_and_hardlink_alias_deny",
  "extensions::broker::native_run::tests::entries_and_counter_bounded_fail_closed",
  "extensions::broker::native_run::tests::expiry_and_capability_rechecked_at_use_and_event_boundary",
  "extensions::broker::native_run::tests::nonce_collision_and_duplicate_session_never_alias_native_generation",
  "extensions::broker::native_run::tests::passive_generation_grants_no_native_control_and_never_crosses_provider",
  "extensions::broker::native_run::tests::steer_checks_exact_turn_capability_consent_and_draft",
  "extensions::broker::native_run::tests::terminal_revoke_and_old_raii_cannot_remove_successor",
  "extensions::broker::native_run::tests::threaded_cancel_completion_linearize_without_cross_generation_signal",
  "extensions::broker::native_run::tests::unknown_foreign_wrong_scope_never_create_tombstones",
  "extensions::broker::passive_session::tests::passive_fixture_exact_install_consent_scope_sequence_and_terminal",
  "extensions::broker::passive_session::tests::passive_fixture_expiry_aggregate_budget_and_app_update_are_closed",
  "extensions::broker::passive_session::tests::passive_foreign_identity_bounds_and_concurrent_terminal_isolation",
  "extensions::broker::passive_session::tests::passive_registry_replacement_revokes_even_identical_digest_and_reenable",
  "extensions::broker::worker_activation::executable::tests::executable_acquisition_fixture_epoch_atomic_install_and_stale_confirmation",
  "extensions::broker::worker_activation::executable::tests::executable_active_bound_and_one_native_operation_registration",
  "extensions::broker::worker_activation::executable::tests::executable_exact_installed_component_owns_request_and_host_result",
  "extensions::broker::worker_activation::executable::tests::executable_expiry_foreign_operation_malformed_result_fail_closed",
  "extensions::broker::worker_activation::executable::tests::executable_foreign_registry_context_and_launch_are_denied",
  "extensions::broker::worker_activation::executable::tests::executable_pre_dispatch_cancel_and_early_terminal_require_cleanup",
  "extensions::broker::worker_activation::executable::tests::executable_registry_removed_during_run_and_before_publication_revokes",
  "extensions::broker::worker_activation::executable::tests::executable_registry_separates_origin_and_stale_identical_reinstall",
  "extensions::broker::worker_activation::executable::tests::executable_revocation_requires_exact_cleanup_discards_late_result",
  "extensions::broker::worker_activation::tests::fixture_activation_requires_affine_exact_approval_and_independent_launch_binding",
  "extensions::broker::worker_activation::tests::host_worker_wire_exact_independent_vector_and_bounds",
  "extensions::broker::worker_activation::tests::invalid_frame_or_pre_dispatch_response_latches_revoked",
  "extensions::broker::worker_activation::tests::one_shot_request_private_pipe_and_terminal_consumption",
  "extensions::broker::worker_activation::tests::production_activation_requests_real_store_and_never_create_epoch_or_permit",
  "extensions::broker::worker_activation::tests::registry_revocation_and_current_context_or_deadline_clear_unpublished_result",
  "extensions::broker::worker_activation::tests::terminal_race_cannot_deliver_twice_and_revocation_clears",
  "extensions::manifest::tests::manifest_v1_support_and_bounds",
  "extensions::manifest::tests::mywork_static_dashboard_location_is_exact_and_inert",
  "extensions::manifest::tests::structured_view_nodes_and_routes_are_exact_and_bounded",
  "extensions::manifest::tests::versioned_harness_descriptor_is_inert_and_strict",
  "extensions::registry::tests::corrupt_harness_descriptor_registry_does_not_poison_legacy_operations_or_grant_new_install",
  "extensions::registry::tests::cross_namespace_collision_after_older_v1_write_is_reported_and_only_exact_descriptor_removed",
  "extensions::registry::tests::curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry",
  "extensions::registry::tests::declarative_lifecycle_requires_explicit_nullable_source_lock_and_complete_identity",
  "extensions::registry::tests::declarative_lifecycle_stale_identity_cannot_mutate_replacement_in_other_store",
  "extensions::registry::tests::dev_directory_snapshot_enable_revoke_uninstall",
  "extensions::registry::tests::harness_descriptor_install_is_separate_downgrade_safe_and_exact_uninstall",
  "extensions::registry::tests::harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation",
  "extensions::registry::tests::harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize",
  "extensions::registry::tests::harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption",
  "extensions::registry::tests::harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch",
  "extensions::registry::tests::harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic",
  "extensions::registry::tests::mywork_static_dashboard_installs_disabled_and_revokes_exact_snapshot",
  "extensions::registry::tests::passive_epoch_busy_linked_missing_and_new_explicit_admission",
  "extensions::registry::tests::passive_epoch_observation_and_mutation_serialize_with_real_store_lock",
  "extensions::registry::tests::passive_epoch_preinvalidate_persist_failure_and_write_failure_are_closed",
  "extensions::registry::tests::passive_epoch_preserves_no_sidecar_registry_schema_and_rotates_noop_unrelated",
  "extensions::registry::tests::permissions_and_untrusted_files_fail_closed",
  "extensions::registry::tests::retired_harness_descriptor_is_removable_never_acquirable_or_authoritative",
  "extensions::registry::tests::retired_remote_descriptor_preserves_exact_source_lock_and_refuses_acquisition",
  "extensions::registry::tests::structured_views_preserve_exact_immutable_snapshot_and_do_not_grant_authority",
  "extensions::registry::tests::worker_readiness_tracks_exact_registry_lifecycle_and_never_activates"
];
export const NATIVE_UNIX_ROSTER=[
  "extensions::broker::component_snapshot::acquisition_fixture::executable_acquisition_local_owned_bytes_links_extra_and_no_live_reload",
  "extensions::broker::component_snapshot::tests::real_synthetic_link_and_executable_metadata_cannot_be_mislabeled_regular",
  "extensions::broker::harness_selection::tests::harness_selection_symlink_and_redirected_parent_deny",
  "extensions::package::ancestor_tests::opened_directory_rejects_intermediate_symlink_even_after_prior_validation",
  "extensions::registry::tests::denied_symlink_hardlink_exec_and_changed_digest",
  "extensions::registry::tests::passive_epoch_unlocks_transaction_even_with_inherited_open_description"
];
const eq=(a,b,code)=>{if(a!==b)throw Error("dynamic-worktree-adapters-scope:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;
const COMPONENT_COUNT=Object.values(COMPONENT_ROSTER).reduce((sum,tests)=>sum+tests.length,0);
export const COMPONENT_FILES=Object.keys(COMPONENT_ROSTER).sort();
export const SDK_COUNT=SDK_ROSTER.length;
export function nativeRoster(platform){
  eq(["linux","windows","macos-intel"].includes(platform),true,"native-platform");
  const names=[...NATIVE_COMMON_ROSTER,...(platform==="windows"?[]:NATIVE_UNIX_ROSTER)].sort();
  eq(new Set(names).size,names.length,"native-duplicate-roster");
  return names;
}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");eq(o.head,e.GITHUB_SHA,"source-sha");
  eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...DELETED,...GUARDS];eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of DELETED)eq(o.entries[p],"","deleted:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  for(const [p,v] of Object.entries(TREES))eq(o.trees[p],v,"tree:"+p);
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,base:PARENT,baseTree:PARENT_TREE,sourceOnlyTree:SOURCE_ONLY_TREE,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,deletedPaths:DELETED,trees:TREES,
    priorStructuredWorkerEvidence:PRIOR,priorProofReusedAsCurrent:false,expectedFreshNativeTests:Object.fromEntries(["linux","windows","macos-intel"].map(p=>[p,nativeRoster(p).length])),
    expectedFreshSdkCliTests:SDK_COUNT,componentTests:COMPONENT_COUNT,componentSuiteCount:COMPONENT_FILES.length,expectedNativeAppLibtestBuilds:3,
    expectedStandaloneProducerTargets:["x86_64-unknown-linux-gnu","x86_64-pc-windows-msvc","x86_64-apple-darwin"],
    expectedStandaloneReferenceRustTestsPerTarget:8,expectedSharedWasmComponentProducer:"linux",actualConsumerParityCases:0,consumerRequiresIndependentlyAuthenticatedProducerPins:true,
    retiredPythonHarness:true,productionAuthority:false,providerExecution:false,nativeLauncherExecution:false,actualBrowserE2E:0,actualNativeModalCases:0,packageBuild:false,installedSandboxVerified:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,
    entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...DELETED,...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),
    unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)])),trees:Object.fromEntries(Object.keys(TREES).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component,deadSurfaceLog,sdkLog){
  const rows=sdkLog.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(SDK_ROSTER),"sdk-roster");
  for(const marker of ["ℹ tests "+SDK_COUNT,"ℹ pass "+SDK_COUNT,"ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(rows.filter(l=>l===marker).length,1,"sdk-summary:"+marker);
  eq(deadSurfaceLog.replaceAll("\r","").trim(),"738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.","exact-ipc-static-equality");
  for(const [k,v] of Object.entries({success:true,numTotalTests:COMPONENT_COUNT,numPassedTests:COMPONENT_COUNT,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,COMPONENT_FILES.length,"component-files");
  const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(COMPONENT_FILES),"component-exact-files");
  return {componentTests:COMPONENT_COUNT,componentSuites:COMPONENT_FILES.length,sdkCliTests:SDK_COUNT,componentSyntheticTransport:true,
    dynamicHostViewFixture:true,typedWorktreeProjectionFixture:true,piOpenCodeFixedProtocolConformance:true,actualInstalledPiProvider:false,actualInstalledOpenCodeProvider:false,retiredPythonHarness:true,
    ipcStaticRegistered:738,ipcStaticInvoked:738,productionAuthority:false,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false};
}
export function validateNative(platform,raw){
  const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native-roster");
  eq(JSON.stringify(rows.filter(l=>/^running \d+ tests?$/.test(l))),JSON.stringify(["running "+count+" tests"]),"native-start");
  const end=rows.filter(l=>l.startsWith("test result: "));
  eq(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),true,"native-summary");
  return {platform,passed:count,names,syntheticExecutableAcquisitionAndCoreLifecycle:true,retiredPythonHarness:true,providerExecution:false,actualNativeModalCases:0,installedSandboxVerified:false,productionAuthority:false,packageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
