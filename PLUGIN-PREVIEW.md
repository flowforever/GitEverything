# Extension platform preview safety contract

The experimental branch is `experiment/plugin-refactor-preview`. It is an
independent test channel for the plugin architecture, not a stable release.
The 0.15.111 product regression baseline and the full platform acceptance
criteria remain unchanged. Development and isolated preview packaging can
proceed concurrently with baseline tests; promotion to `master` and the
stable updater cannot.

## Required isolation before offering a preview build

- Bundle identifier: `io.github.flowforever.giteverything.refactor-preview`.
  Display name: `GitEverything Refactor Preview`. Keep unrelated preview
  workflows and the stable bundle identifier unchanged.
- Use distinct application-owned settings, caches, session state, logs and
  stores. Never copy or migrate the existing profile automatically. A user
  may explicitly open a disposable checkout but never silently share storage.
- No stable updater endpoint/channel. No installation or refresh of stable
  agent hooks, native browser host registrations, shell/IDE integration or
  Finder services. Installation and uninstall cannot remove the stable app.
- No production signing keys, release tags or stable release assets are
  changed by an experiment. Label the artifact's actual signing status.
- An experimental manifest is untrusted data. An installed package is initially
  disabled, permissions are not granted implicitly, and unsupported execution
  modes must fail closed. Existing built-in behavior remains available.
- Apply the same exact source/commit and binary hash discipline to the test
  installer as the E2E baseline. Build once for each changed product source
  and platform; reuse the output for reruns.

## Acceptance and disclosure

For each platform, verify installer identity, fresh launch, separate settings
and logs, absence of stable update and integration side effects, and removal
of only the experimental app. Use synthetic repository and plugin fixtures.
Record explicit unavailable native or physical checks. The preview must list
which extension operations are actually implemented and separately identify
unimplemented acquisition sources, runtimes, provider APIs and capabilities.
Do not represent a validated manifest or a registered contribution as a
successfully executed plugin. The full v1.1 implementation and regression,
security, migration, performance and release gates apply before a stable
version can ship.

## 中文说明

测试版只用于提前体验插件平台，与现有正式版并行安装；使用独立的应用标识、
配置和本地数据，不使用正式自动更新，也不注册正式版的 Agent Hook、浏览器通信
或系统集成。只允许已经实现并通过验证的操作；未完成的运行时、安装来源、
Provider API 和权限明确标为不支持。只有完整 E2E、安全、迁移、性能和正式
发布验收通过后，才可以合并到 master 及正式发布。

## Native runtime and adapter release gates

The candidate must publish a capability inventory, with separate results for
manifest/UI contributions, native broker commands, real signed deployment,
isolated Worker execution, and provider runtime integration. The product
must not advertise a capability until the real runtime has supplied the
required authority and evidence.

- Linux Worker: exact sealed image and process ownership, private transport,
  host-death cleanup, deny-by-default post-exec filesystem/network/signal
  restrictions and delegated aggregate resource limits. Unsupported kernel
  primitives fail closed.
- Windows Worker: independently signed installed image, owner-bound restricted
  profile, LPAC AppContainer and Job Object with exact handle ownership,
  resource limits and bounded cleanup. Reject any weaker fallback.
- macOS Worker: separately signed and sandboxed XPC helper, per-message native
  code identity and exact entitlements, native owner/installation authority,
  bounded private frame, watchdog, and host-death cleanup. Do not treat an
  Intel cross-build as Apple Silicon runtime verification.
- External Agent Adapters: verify a separately signed compiled catalog, the
  provider and package role signatures, exact native executable/context and
  private HMAC channel before querying provider state. Require individual
  native consent before sending or canceling each operation. Explicitly
  report unsupported event, resume, tool, and usage capabilities.
- Run the full frontend, SDK and native test suites against the integrated
  source. Build each changed product version/platform at most once and reuse
  it. Synthetic and source-level tests are not genuine provider or physical
  device results.

See [release catalog and native authority](docs/quality/refactor-native-release-authority.md).
