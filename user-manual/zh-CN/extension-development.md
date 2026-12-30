# GitEverything 扩展开发者指南

**这是 Refactor Preview 源码能力说明，不是正式版功能承诺。** 本页对应已核对的集成源码 [d57a7285](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf)。该源码 Host 版本为 0.14.0、Plugin API 为 1.0.0、私有 SDK 为 1.0.0-preview.1。已下载的 Preview 可能缺少部分功能；请核对具体构建和界面可用状态。不要覆盖正式版或绕开系统安全机制，先使用临时仓库和模拟数据测试。

## 当前可以开发什么

| 扩展入口 | 当前开发契约 |
| --- | --- |
| Repo / My Work | Host 渲染的静态 Dashboard、Table、Progress、本地筛选排序、受限 Markdown / 只读 Stack 和固定导航按钮 |
| MR Review | 可编辑的 Review Prompt 预设；用户显式触发 Core 的既有 Run |
| MR / Repo / Issues | 预定义位置的只读 Workflow 信息区，不提供实时仓库或账号数据 |
| Appearance | 声明式浅色/深色主题资源，四个受限颜色 Token，用户显式选择 |
| Repo Command Palette | 符合条件的已启用 Repo 顶层导航按钮映射为固定 Host 导航，不执行自定义回调 |
| Agent Adapter | Pi / OpenCode 的只读 Descriptor 元数据和离线协议参考，生产执行不可用 |
| Rust / WASM | 独立纯转换参考和单独的禁用 Component 隔离包，不提供可调用的已安装 Worker |

不支持任意 React/JavaScript、HTML/CSS、Shell、后台处理器、Git 写操作或实时 Git/Forge/账号读取。权限名称不等于授权或可调用 API。Core 保有执行和授权边界。

## 快速开始

使用 Node.js 24，在[确切源码目录](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf)运行：

```sh
node packages/plugin-cli/cli.mjs init example.my-dashboard --template structured-dashboard --directory ./my-dashboard
node packages/plugin-cli/cli.mjs validate ./my-dashboard --app-version 0.14.0
node packages/plugin-cli/cli.mjs test ./my-dashboard --app-version 0.14.0
node packages/plugin-cli/cli.mjs pack ./my-dashboard --app-version 0.14.0 --out ./my-dashboard-1.0.0.geplugin
```

输出目录和归档必须是新路径，归档放在源码目录之外。CLI 仅创建、校验、打包惰性文件。Test 检查包契约、归档确定性和读取一致性，不测试 App 安装、插件执行或 Provider。Pack 不会安装、签名或发布；本地也不因此支持直接安装归档。

在兼容的独立 Refactor Preview 中：

1. 打开 **Settings → Extensions**，开启 **Developer mode**。
2. 选择 **Install from folder**，定位生成的插件目录本身，或下方示例的目录。
3. 检查身份、版本、贡献点、权限和包/来源摘要，点击 **Install disabled**。
4. 对符合条件的声明式插件单独点击 **Enable**，打开测试 Repo 或 My Work 看 Host 渲染效果。主题还需在 Settings → Appearance 显式选择。
5. 修改 manifest 后提升版本，重新校验、预览确切替换包并重新启用。没有热更新；卸载只移除已安装快照，不删除源码。

## 通过 GitHub、npm 或本地目录安装

| 来源 | 使用方式 |
| --- | --- |
| 本地目录 | 选择符合约束的惰性扩展目录，不选上层目录或 SDK 压缩包 |
| GitHub | 使用指向实际 commit 的公开目录 URL，例如[Structured Dashboard 示例](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard)；也支持符合校验要求的公开 Release asset |
| npm | 在原生 GitHub/npm 安装器输入真实公开包名称和确切版本或解析后的 dist-tag，例如格式 `npm:@publisher/example@1.0.0`。这是语法示例，不是已存在的包 |

原生 Source Preview 解析不可变快照，安装需要独立确认。GitHub/npm 是公开获取方式，不执行安装脚本。SDK 与私有示例 tarball 未发布到 npm registry，不能作为 SDK 包安装进 App。参考[确切获取契约](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/acquisition/mod.rs)和[离线解析参考](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/source-resolver.mjs)。

## 可直接查看的真实示例

| 示例 | 查看位置 |
| --- | --- |
| [Repo Dashboard](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/repo-dashboard) | Repo 扩展 Tab，静态信息 |
| [Structured Dashboard](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard) | Repo/My Work，Table、Progress、固定导航 |
| [My Work Dashboard](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/mywork-dashboard) | My Work 队列区，不读取实时队列 |
| [Review Prompt](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/review-skill-pack) | MR Review Profile，显式 Core Run |
| [Passive Workflow](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/passive-workflow-guide) | Repo/MR/Issues 信息区 |
| [Markdown/Stack](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/markdown-stack-guide) | 当前兼容源码 Host 的只读结构化 UI |
| [Theme Resource](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/theme-resource) | Appearance 浅色/深色主题 |
| [Harness Descriptor](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/harness-descriptor) | 惰性元数据、Not paired，不可启用执行 |
| [Pi Harness Descriptor（文档示例）](https://github.com/flowforever/GitEverything/tree/master/examples/plugins/pi-harness-descriptor) | 仅惰性 Pi 元数据，不含执行或已验证 Provider |
| [Rust Reference](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/rust-worktree-status-reference) | 独立开发与测试源码，不是可安装运行时 |

## 外部 Harness 与可执行扩展边界

当前外部 Pi 与 OpenCode 的[能力映射](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/lib/extensions/agent-harness-provider-mapping.ts)均为空。外部进程 Create/Start 尚未实现；Attach、Send、Cancel、Stream、Completion 和 Resume 在独立原生账号、Owner、Catalog、已认证 Peer 权限就绪之前均关闭。[Session Manager 契约](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/session-manager.md)还明确生产 issuer 与 UI 投递边界未完成。离线 Pi RPC / OpenCode V2 协议参考和 Observe only 不是实际 Provider 连接，也不是 Codex 同等集成。既有 Core 集成是独立的；Python 不属于支持的 Harness Adapter。

独立 Executable Component Schema 当前仅支持禁用隔离安装。[Worker Readiness](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/worker_readiness.rs)明确不可用；独立签名部署、启动身份、系统隔离、硬资源限制、同意和生命周期发布等生产边界未完成。不允许任意外部 native binary、Guest Runtime 或 Host Shell API。


### 在新 Preview 中检查不可变禁用安装包

开启 Developer Mode 后进入 **Settings → Extensions → Executable plugins**。通过现有 GitHub、npm 或原生本地目录入口获取 ABI1 包，在当前禁用记录上点击 **Inspect package**。它重新核验该安装记录对应的不可变材料，显示插件 ID/版本、来源类型、Runtime/ABI、Schema/API、World、大小、Component/Manifest SHA-256、声明的 Imports/Exports/Permissions/Events 和 App 版本锁。被替换的记录或过期结果会被拒绝，刷新或移除会清除旧详情。包始终处于禁用状态。这里验证的是材料与 Component Header 元数据，不代表 Runtime 类型校验、Publisher 信任、Host 授权或执行成功，也不会暴露原始包字节、原生路径或凭据。

新源码另有**私有 ABI2 签名兼容与单次 Snapshot 契约**。公开获取、Developer Mode 检查仍仅接受 ABI1；独立的原生 ABI2 Fixture 将签名包与 Worker 的精确兼容性、限量不可变 Snapshot 单次读取和 Owner/Lease 绑定的类型化结果联系起来，Guest 原始字节不会进入 Renderer。这还不是公开的可执行安装、启动、Provider 或权限 API。实际生产仍需要独立保护的签名策略、原生同意、启动隔离和可信 Owner 结果交付。可阅读 [Inspector 源码文档](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src/features/extensions/executable-quarantine-inspection.md) 与 [私有 ABI2 兼容文档](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src-tauri/src/extensions/broker/component_snapshot/abi2-catalog.md)。

### 本地 Pi 开发者 Profile 观察（仅适用于包含此功能的新 Preview）

在对应 Preview 中进入 **Settings → Extensions**，开启 Developer Mode，准备本地 Checkout Context，再选择 **Pi Agent → Local Pi developer profile → Select local profile**。必须通过原生文件夹选择器和单独的 **Observe only** 确认。使用 **Revoke local profile observation** 撤销观察；Developer Mode、窗口或 Checkout Generation 变化时旧观察也失效。

macOS/Linux 要求专用文件夹属于当前系统用户且权限为 `0700`。根目录仅允许 `giteverything-local-profile.json` 与其中逐项声明 SHA-256 和大小的普通文件（直接 ASCII 文件名、不得有符号链接、硬链接、额外文件、外部可写文件或重名）。清单固定 Pi `1.12.0`，类型 `isolated-local-dev`，包含 executable、entrypoint、dependencies，权限必须为 `[]`。清单最大 64 KiB，其余最多 64 个文件、总计 512 MiB。详见 [开发者指南](https://github.com/flowforever/GitEverything/blob/master/docs/extension-development.md)。

这是元数据和实际文件身份观察，不验证运行时依赖闭包、Provider 账号、沙箱或执行权限，不启动进程。Windows 等待原生私有目录 ACL 验证，暂不可用。正式签名权限、Attach 和真实 Session 仍关闭。


### 平台 Capability Provider / Consumer（独立 Schema 4）

新私有源码定义独立、默认未启用的 Schema 4 能力描述文件。Consumer 声明稳定的 Publisher 范围 Capability ID、精确／Caret 版本要求、可选／必需依赖和操作名称；Provider 声明相同 Contract ID／Version、类型化操作 Schema 与规范化 SHA-256 Digest。不直接调用或依赖其他插件 ID。若多方实现同一个受信任契约，必须由原生平台明确绑定；缺失、不兼容、冲突或已撤销时不能悄悄切换 Provider，Core 保留的契约不可伪造。

开发 SDK 通过 Host 中介提供 `discover`、`invoke`、`subscribe`，使用不透明 Reference、受限 JSON Payload 与精确事件序列。Provider 和 Consumer 均需独立原生授权；插件不能自行声明授权或借用对方更大的权限。Plugin、Core、Agent 属于同一目录中的不同原生身份。`projectCapabilityToolCatalog` 只投影已经由 Host 筛选的 MCP／Harness 类型化工具元数据；原生 Agent Adapter 仍须认证 Account／Session／Checkout、使用现有审批并检查撤销。Read、Write、Destructive 风险分类由可信目录决定，不由调用方指定；不会因此开放任意 Git 写入、删除或合并。

具体原生参考：`giteverything.repo-context@1.0.0/read-context` 重新校验已经原生授权的 Git Checkout，只返回不透明 Repository／Worktree 标识、不可变 Base／Head 和 Generation，不暴露文件路径或内容。私有原生 Fixture 通过独立授权的 Agent 身份调用此只读契约；生产 Agent Transport 和 Provider 激活尚不可用。

Schema 4 不走现有普通插件安装路径。既有 GitHub、npm、原生本地目录声明式安装方式保持不变；新源码和受控 Fixture 尚不代表生产 Provider、Launcher、真实 Agent Bridge 或广泛权限。可参考独立的 `examples/capability-platform/` 离线 Manifest，并运行 `node --test scripts/plugin-capability-services.test.mjs scripts/plugin-capability-types.test.mjs`。

## API 参考与测试

- [完整开发者文档](https://github.com/flowforever/GitEverything/blob/master/docs/extension-development.md)：manifest、UI Schema、分发、权限、Rust 和 Harness 参考。文档描述源码能力，不表示已发布。
- [Plugin API 与 Schema](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/README.md) · [JSON Schema](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/manifest.schema.json) · [SDK](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/README.md) · [CLI](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-cli/README.md)
- [Pi RPC Reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/PI-RPC-REFERENCE.md) · [OpenCode V2 Reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/OPENCODE-V2-REFERENCE.md) · [Harness Trust](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-TRUST.md) · [Worker Invocation](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/WORKER-INVOCATION.md)
- [示例](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/README.md) · [Preview 安全说明](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/docs/preview/refactor-preview.md) · [App 设置](settings.md)

开发时使用固定本地 SDK/CLI 测试；实际原生安装、真实 Provider Session、平台隔离、正式包回归需要独立证据。被拒绝或不可用的操作不等于执行成功。
