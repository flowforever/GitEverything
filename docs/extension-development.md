# Extension developer guide / 插件开发指南

This guide describes the developer surface of the **Refactor Preview source**, not a promise about every released installer. The reference implementation for this **next-source developer guide** is the experimental product source [`d57a7285`](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf) (the exact source commit, not a release tag). The integrated source contains the declarative package, SDK/CLI, theme resource and typed host-route surfaces described below. It also contains newer closed broker and native-session state-machine source; they do not confer production readiness. The already-delivered V5 Preview does **not** imply these additions are installed. Native/resource/installer authority remains gated; this source guide is not evidence of a newly shipped binary. The host engine in that checkout is **0.14.0**, Plugin API **1.0.0**, and the private developer SDK package is **1.0.0-preview.1**. Preview bundle versioning is separate; check the exact installed build and its availability status, not its bundle number alone.

**Language / 文档语言：** This is an English-first full reference, with Chinese overview, navigation labels and a translated quickstart below; it is not a complete bilingual translation.

**中文摘要：** 现在可以编写声明式插件（Review Prompt、Repo/My Work 界面、MR/Repo/Issues 信息区、主题），通过本地目录、公开 GitHub 或 npm 获取并安装不可变快照。插件没有默认权限、不运行安装脚本。开发者可在对应的新源码中使用 SDK/CLI 验证、离线 `pack` 和 `test`，以及声明式 Markdown/Stack 与 Repo Command Palette 入口；这些新增能力不表示已在现有 V5 安装包中发布，正式版也不会因此获得执行权限。Rust/WASM 有独立的类型契约、示例、Worker 和禁用隔离安装入口；当前不能把任意外部代码当作受信任插件执行。OpenCode/Pi Agent 有适配协议参考、元数据观察和原生边界，真实第三方 Harness 执行仍需独立可信部署、账号、授权及隔离验证。既有 Codex/Claude/OpenCode 功能继续由 Core 提供。请先从可见的声明式示例开发，而不是从一个未授权的运行时开始。

## 1. What can I build today?

| Surface | Developer capability in this source | Actual authority/status |
| --- | --- | --- |
| Review profiles | Schema 1, own title and editable prompt preset | Host displays the preset; explicit existing Review Run remains a Core action, not plugin AI execution |
| Repo/My Work dashboard | Schema 1 bounded text, table, progress, literal Markdown, read-only Stack, host-local Checklist, closed route buttons | Host-rendered; search/sort/checklist local, explicit navigation only; Markdown/Stack/Checklist require the newer source-compatible host |
| Repo Command Palette | Existing enabled top-level `repo.tab` buttons with three closed route IDs | Newer source projects an exact row; explicit Host navigation only; no new shortcut, command registration, or executable callback |
| MR/Repo/Issues workflow shelf | Schema 1 passive view slots | Static read-only guidance, no command button, no real context supplied to plugin |
| Appearance | Schema 1 resource-only themes, four color tokens | Explicit install, enable, and Appearance selection; no CSS/code injection |
| Harness descriptor | Schema 2, metadata-only one adapter | Disabled, not paired, not a provider connection |
| Executable Component | Separate schema 2 WASM package, two exact files, native acquisition and disabled quarantine | Implemented installation/readiness source; enable request returns unavailable; no successful production invocation |
| SDK / CLI | Local validation, deterministic unsigned `.geplugin` pack, read-only offline package contract test, private SDK distribution | Developer tooling only; no install/run/sign/publish or permission issuer |
| Rust Component/Sidecar | Standalone pure-transform authoring reference and isolated Worker contracts | Synthetic stand-alone development/test route, not registered installed Sidecar execution |
| Existing Codex, Claude, OpenCode | Ordinary Core integrations | Preserved; the extension adapter does not confer or replace existing execution privileges |

The declarative rows describe intended user-visible behavior on a host that actually supports those fields. The new Markdown/Stack and Repo palette rows are source capabilities, not claims about installed V5 or stable packages. Source tests exercise the validators, UI, and native storage boundaries; check actual platform/package evidence separately. The executable and third-party Harness rows are deliberately unavailable for **authorized production execution**. Successful tests of a synthetic worker, a blocked permission, or an offline adapter do not certify real provider or desktop deployment. Arbitrary custom React pages, JavaScript execution, HTML/CSS injection, arbitrary menus, background handlers, host shell execution, live Git/Forge/account API access and plugin-defined RPC imports are not current developer APIs.

## 2. Quickstart: create and see an extension

Requirements: a checkout of this source, Node 24 for the CLI/SDK, and a compatible independent GitEverything Refactor Preview for the app step. See [Preview installation/coexistence precautions](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/docs/preview/refactor-preview.md) (the older document describes the first preview, not every feature in this source). Do not import the stable profile wholesale. Use a disposable checkout and synthetic data; Preview's profile separation is not repository or account isolation.

### 2.1 Create a working static dashboard

Run from the repository root, using a **new** output directory. On Windows, choose a new local absolute directory as appropriate; the CLI also accepts a relative new directory from the current checkout.

```sh
node packages/plugin-cli/cli.mjs init example.my-dashboard --template structured-dashboard --directory ./my-dashboard
node packages/plugin-cli/cli.mjs validate ./my-dashboard --app-version 0.14.0
```

The initializer writes only `manifest.json`; it refuses an existing directory. `validate` reads files, checks schema and engine compatibility and returns JSON (including `enableEligible`). It does not install, activate, launch, contact a provider, or sign a package. Templates: `review-skill`, `repo-dashboard`, `mywork-dashboard`, `structured-dashboard`. The exact CLI supports `init`, `validate`, `pack`, and offline `test` in the cited checkout. There is no `ge-plugin install`, `sign`, `publish`, `watch`, `run`, or hot-reload command. Use the real compatible app for install; use the offline CLI and separate SDK distribution script for developer artifacts.

For a ready-made checked-in example instead of a generated folder:

```sh
node packages/plugin-cli/cli.mjs validate examples/plugins/structured-dashboard --app-version 0.14.0
```

### 2.2 Install and view

1. Start the compatible Refactor Preview, open **Settings → Extensions**, enable **Developer mode**.
2. Click **Install from folder** and select the generated `my-dashboard` directory, or `examples/plugins/structured-dashboard` (choose the plugin directory itself, not `examples/plugins` or the SDK).
3. Review ID, version, requested permissions, contribution, package digest and source lock; click **Install disabled**. Nothing runs during installation.
4. Find it in **Installed extensions** and click **Enable**. Open a disposable Repo tab and My Work, when the compatible host exposes those slots. The structured dashboard example adds a Repo guide and My Work guide with a table, package-provided progress, and closed host-navigation buttons. The settings detail also shows the static contribution. A disabled button stays disabled.
5. Edit the source manifest, bump the stable version, validate again, and explicitly preview/install the update against the old exact installed snapshot. The app uses a stored immutable snapshot, not your live folder; change the source alone and the installed view does not change. The updated package remains disabled until independently enabled.
6. Disable or uninstall from Extensions; uninstall removes the installed snapshot, not the source directory or its files. Turning off Developer mode disables local extensions. For passive workflow slots, enable again each app session or registry change as described below.

### 2.3 Example index

| Example directory | Where to look | Expected behavior |
| --- | --- | --- |
| [`review-skill-pack`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/review-skill-pack/manifest.json) | MR Review → Quick Run profile selection, Settings detail | Editable prompt; explicit host Run only, not imported executable Skill |
| [`repo-dashboard`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/repo-dashboard/manifest.json) | Repo extension tab/view | Static information, branch/worktree/CI live data unavailable |
| [`mywork-dashboard`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/mywork-dashboard/manifest.json) | My Work alongside existing Work Queues | Static information, not a new queue or provider |
| [`structured-dashboard`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard/manifest.json) | Repo / My Work | Static table with local search/sort, progress, allowed route buttons |
| [`markdown-stack-guide`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/markdown-stack-guide/manifest.json) | Repo / My Work / MR Review passive shelf (newer source-compatible host only) | Literal Markdown and one-level read-only Stack, static guidance without live context |
| [`passive-workflow-guide`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/passive-workflow-guide/manifest.json) | Repo Changes/History/Worktrees, MR Conversation/Changes/Review, My Work Issues | Host-owned collapsed shelves, static checklist, no buttons or live context |
| [`theme-resource`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/theme-resource/manifest.json) | Settings → Appearance after enabling | Separate explicit selection of an enabled theme |
| [`harness-descriptor`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/harness-descriptor/manifest.json) | Settings → Installed Harness descriptors | Metadata review, not paired/enableable |
| [`pi-harness-descriptor`](https://github.com/flowforever/GitEverything/blob/cdc30bbe873618882fc6b1ab662c10cd0606edeb/examples/plugins/pi-harness-descriptor/manifest.json) | Settings → Installed Harness descriptors | Added documentation example, inert Pi metadata with synthetic profile digest; no execution or pairing |
| [`rust-worktree-status-reference`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/rust-worktree-status-reference/README.md) | Standalone source/test fixtures | Rust Component and native Sidecar pure-transform example, not an installable declaration |

### 2.4 中文快速开始

1. 在 GitEverything 源码目录中安装可用的 Node 24，复制本页 2.1 的两条命令，生成 `my-dashboard` 并验证。也可以直接验证 `examples/plugins/structured-dashboard`。CLI 只创建、检查或离线打包文件；不能安装或启动插件。现有 V5 若不含新增 CLI/界面功能，请使用本页指向的确切源码进行开发，不要把源码功能当成已发布的安装包。
2. 打开兼容的独立 Refactor Preview。进入 **Settings → Extensions**，开启 **Developer mode**。点击 **Install from folder**，选择刚生成的 `my-dashboard` 或完整的 `structured-dashboard` 示例目录，而不是上层 `examples/plugins` 目录。
3. 检查版本、来源、权限、SHA-256 和贡献点，点击 **Install disabled**；安装完成后在列表中单独点击 **Enable**。打开 Repo 或 My Work 验证 Host 渲染的静态 table、progress 和导航按钮。没有真实数据、外部命令或自动 AI 执行权限。
4. 修改 manifest 后增加稳定版本，再重新验证、预览并安装更新；原安装使用不可变快照，修改源码文件不会热更新。更新保持禁用，须重新 Enable。
5. 关闭或卸载插件使用 Extensions 管理界面；不影响原本插件源码目录。正式版与 Preview 使用独立配置，但共享所选 Git 仓库或 CLI 账号仍有风险，请用临时仓库测试。


在新版源码目录中可补充运行 `node packages/plugin-cli/cli.mjs test ./my-dashboard --app-version 0.14.0`（只检查、不写归档），以及 `node packages/plugin-cli/cli.mjs pack ./my-dashboard --app-version 0.14.0 --out ./my-dashboard-1.0.0.geplugin`（只生成新的未签名归档）。输出须在源目录之外，不覆盖已有文件。`test` 成功不代表 App、原生运行时或 Provider 已测试。

## 3. Manifest and compatibility

The normal plugin files are `manifest.json`, optionally `README.md`, and one of `LICENSE` or `LICENSE.txt`. No executables, nested files, symlinks, hardlinks, scripts, duplicate/case-colliding entries or unknown manifest keys. The ordinary manifest limit is 128 KiB; local documentation files are limited to 64 KiB each. Text must be valid UTF-8, with additional schema and semantic restrictions. Source formats (Git tree or npm archive) add their own integrity and size restrictions. The [JSON Schema](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/manifest.schema.json) and [types](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/index.d.mts) are authoritative for normal declarative/Harness descriptor manifests; [SDK validation](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/index.mjs) and native Core both enforce semantic rules. The Rust host makes the final install decision.

A minimal useful `manifest.json`:

```json
{
  "schemaVersion": 1,
  "id": "example.review-guide",
  "publisher": "example",
  "displayName": "Review Guide",
  "version": "1.0.0",
  "engines": { "gitEverything": ">=0.14.0 <1.0.0", "pluginApi": "^1.0.0" },
  "runtime": { "kind": "declarative" },
  "activationEvents": [],
  "permissions": [],
  "contributes": {
    "reviewProfiles": [{ "id": "security-review", "title": "Security review", "prompt": "Inspect the selected changes for security regressions." }]
  }
}
```

- `id` is `publisher.name`, lowercase alphanumeric/hyphen segments; namespace must match `publisher`. The `giteverything` publisher is reserved for Core. Keep stable contribution IDs unique. Titles, descriptions, prompts, nodes and arrays have bounded limits; use the schema/validator rather than relying on truncation.
- `version`: exact stable numeric `x.y.z`; no prerelease in the manifest/engine ranges, no leading zeros. `engines`: exact stable, caret or a bounded `>=x.y.z <x.y.z` range. No wildcard, tilde or OR. The actual host compares its numeric source engine compatibility (0.14.0 here, not the Preview installer number).
- For v1, `runtime.kind: "declarative"`, empty activation events. `permissions: []` is required to enable. `contributes` must be meaningful; themes are resource-only, and schema 2 Harness descriptors cannot be mixed with ordinary contributions. The validator can accept a recognized permission **request** but it is not granted; the current relevant package cannot enable if it requests one.
- Check host slot compatibility as well as engine range. Different experimental builds may expose different slots despite sharing source numeric version. v1 legacy snapshots, schema 2 metadata and the executable quarantine have distinct compatibility rules.

## 4. Build UI without arbitrary frontend code

Use declarative view data, not a React component, browser extension, iframe or WebView API. GitEverything owns typography, focus, themes, keyboard navigation, view layout and route validation; preserve readable text in both themes.

Two view kinds:

- `dashboard`: bounded `sections` containing text data; do not also set `nodes`. Look at the [Repo dashboard manifest](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/repo-dashboard/manifest.json).
- `structured`: 1–16 total `nodes`, counting both every Stack and its children; do not set `sections`. Unique node IDs throughout the view. `table`: stable node/column/row IDs, 1–8 columns, at most 64 rows, exactly matching cell counts, bounded plain text. Filtering/sorting is transient host UI only. `progress`: ID,label, integer 0–100 explicitly package-provided, not measured live progress. `button`: ID,label, enabled boolean, narrow `commandId` only. `markdown`: ID, label, bounded literal content. `stack`: ID, label, 1–8 read-only table/progress/Markdown children; no nested Stack, checklist or button. `checklist`: 1–16 bounded, unique boolean items, top-level active views only; no callback.

| Exact `location` | UI patterns | Button routes |
| --- | --- | --- |
| `repo.tab` | dashboard, structured | `repo.changes`, `repo.history`, `repo.worktrees` |
| `myWork.queue` | dashboard, structured | `myWork.mine`, `myWork.mentioned`, `myWork.watched`, `myWork.issues`, `myWork.todos` |
| `repo.changes`, `repo.history`, `repo.worktrees` | passive dashboard/table/progress/Markdown/Stack | None |
| `mr.conversation`, `mr.diff`, `mr.review`, `myWork.issues` | passive dashboard/table/progress/Markdown/Stack | None |

Example view in `contributes.views` (schema 1):

```json
{
  "id": "guide",
  "title": "Repository guide",
  "location": "repo.tab",
  "kind": "structured",
  "nodes": [
    { "id": "tasks", "type": "table", "label": "Checklist", "columns": [{ "id": "task", "label": "Task" }], "rows": [{ "id": "review", "cells": ["Review changes"] }] },
    { "id": "progress", "type": "progress", "label": "Example progress", "value": 25 },
    { "id": "history", "type": "button", "label": "Open History", "commandId": "repo.history", "enabled": true }
  ]
}
```

Install-preview buttons are disabled. In the installed view the user must click a permitted route, and the host rechecks current context and exact immutable installation before navigating. It never calls a guest event handler; there is no arbitrary route argument, action callback, input form, chart or live model update API. In passive slots **all button nodes are forbidden**, even disabled ones. Host does not pass MR/repo/issue/account/selected Diff content into passive views. A passive extension may expose an information shelf, not replace the Review editor or Git operation.

### Local checklist (newer source only)

A top-level `checklist` in `repo.tab` or `myWork.queue` provides a host-rendered workflow checklist. Each item requires a unique item ID, bounded plain-text label (120 UTF-8 bytes), and a boolean initial `checked` value. One to 16 items per node, within the existing 16-node view limit. The host displays accessible checkboxes, a live completion count, and a Reset button. Changes stay in memory for the current mounted view and checkout/queue; switching context, replacing the installed package, or unmounting resets them. They are not stored, shared, submitted, or delivered to plugin code. Settings previews are read-only; passive shelves and Stack children cannot contain checklists. No events, executable handlers, form submissions, custom CSS, network, account or repository privileges are introduced.

```json
{"type":"checklist","id":"review-steps","label":"Review steps","items":[{"id":"compare","label":"Confirm comparison","checked":false},{"id":"draft","label":"Inspect draft","checked":true}]}
```

Install the folder `examples/plugins/local-checklist` using a compatible source host and enable it as a zero-permission declarative extension. This is not a claim that existing published versions support the new node.

**中文：** 声明式插件可在 Repo/My Work 主面板显示本地勾选清单；勾选、计数和重置由 Host 处理，不保存、不提交、不进入插件运行时。切换视图/仓库/队列会重置。被动信息区和 Stack 不允许交互清单。

### Markdown and Stack (newer source only)

Use `markdown.content` for static text: headings `#` through `###`, `-` bullets, inline `**bold**` and backtick code. Unsupported syntax is shown as literal text; raw HTML, links and images do **not** render as active elements or initiate requests. Content must be nonblank valid UTF-8, LF-only (no CR or tab), at most 4096 UTF-8 bytes, 64 lines, and 512 UTF-8 bytes per line. Control and bidi-format characters, BOM and Unicode line/paragraph separators are rejected by the strict shared schema/host validator. `stack.children` contains 1–8 read-only leaves; no nested Stack or buttons. Node IDs must be unique across the view, including children; the flattened budget stays 16. The [complete Markdown/Stack example](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/markdown-stack-guide/manifest.json) shows Repo, My Work and MR Review surfaces. These are static package values, not live repository results or guest-rendered HTML.

```json
{
  "id": "notes",
  "type": "stack",
  "label": "Review checklist",
  "children": [
    { "id": "guide-markdown", "type": "markdown", "label": "Notes", "content": "# Review\n- Check **the comparison**\n- Read the `README.md`" },
    { "id": "guide-progress", "type": "progress", "label": "Example", "value": 25 }
  ]
}
```

### Repo Command Palette (newer source only)

The same top-level `repo.tab` enabled button from the preceding example may appear in the active Repository's built-in **Command Palette**. No additional `commands`, shortcut or permission declaration is needed or accepted. Only `repo.changes`, `repo.history` and `repo.worktrees` can be projected; `enabled: false`, unavailable or hidden destinations, duplicate/ambiguous owners, passive slots and My Work commands do not create eligible rows. Select the row explicitly. The Host displays the package identity and destination, rechecks the exact mounted owner/checkout/tab/document/source focus, current enabled immutable package and fresh native registry before navigation. A changed/retired row cannot run or replay. The button cannot execute arbitrary Git commands, access repository data, override built-ins, or dispatch a guest callback. See the [palette projection source](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/repository-route-palette.ts) and [structured dashboard sample](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard/manifest.json).

**中文：** 新版源码支持仅显示固定文本的 Markdown 和只读 Stack，不执行 HTML、脚本、链接或图片，也不访问 Repo/MR 数据。Repo 可将已启用的三种固定导航按钮显示到现有 Command Palette；必须由用户选择，Host 重新校验当前 Repo 和安装版本。不是任意命令、快捷键或数据权限接口。

Theme-only plugins contribute 1–8 `themes` with `resourceVersion: 1`, `id`, `title`, `mode: "light"|"dark"`, exactly `primary`, `primaryForeground`, `accent`, `ring` canonical opaque `#RRGGBB` tokens. The host validates text/accent/ring contrast on neutral surfaces. No CSS, URL, alpha, semantic/diff colors, other contribution types or permission requests. Refer to the [theme manifest](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/theme-resource/manifest.json) and [theme decoder](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/theme-resource.mjs). Enable then select in Appearance; invalidation restores remembered built-in theme.

### Review profiles versus actual commands

A review profile only contributes a prompt that the host can turn into an editable draft. Existing MR identity, immutable comparison, provider selection and confirmation still govern explicit Run, and Core rechecks them against the installed package generation. No action is performed merely by previewing or choosing a profile. An extension cannot invoke an AI provider, submit a comment/finding or access private review habits. The [Review profile adapter contract](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/review-profile-adapter.md) describes the host-side behavior.

## 5. Acquisition, installation and distribution

The native Extensions installer resolves public sources only on an explicit preview/acquisition action. The offline Node [source resolver](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/source-resolver.mjs) is a separate reference: it returns inert verified bytes, manifest and source lock, not a native installed plugin. Never use it as approval or execute downloaded contents.

| Route | Input / package shape | What happens |
| --- | --- | --- |
| Local | Real canonical directory, ordinary allowlisted files | Native folder picker and reviewed snapshot; no live folder execution |
| GitHub | `https://github.com/owner/repo`, exact ref or explicit subdirectory; prefer pinned full commit | Resolve verified commit/tree/blob and allowlisted regular files; no repository scripts |
| GitHub release | Actual `.geplugin` release asset URL | Exact release/asset identity, size and GitHub SHA-256; archive validation, not signed publisher or proof of compilation from tag |
| npm | `npm:@scope/name@1.0.0`, name or dist-tag | Exact resolved version, tarball SHA-512 integrity and strict archive/metadata; package.json is data, not instructions; no `npm install` by the host |

Normal remote archive bounds: at most 4 MiB compressed, 8 MiB expanded, 512 entries; strict USTAR tgz or conventional supported ZIP (stored/deflated, no ZIP64, comments, extra fields or data descriptors). Unallowlisted contents fail closed. npm versions must be exact stable or resolved dist-tag (no semver-range selection). For npm, optional `gitEverything.manifest` points at a relative package directory; package.json and the selected inert package files are interpreted as data. See [native acquisition](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/acquisition/mod.rs) and [SDK resolver documentation](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/README.md#remote-source-resolver-reference-private-sdk-transport) for exact parsing and source rules. Private GitHub/npm repositories, credentials in URLs, arbitrary registries, ambiguous multi-segment ref input, lifecycle/install scripts and arbitrary native binaries are not supported.

Concrete example GitHub source in this reference checkout (use your own exact published commit for distribution):

```text
https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard
```

In Settings use **Install from GitHub or npm**, then review the exact manifest, package SHA-256 and source lock. Install disabled, enable separately if eligible. Do not assume GitHub directory resolution works against an arbitrary commit without inspecting its allowed files. The corresponding private example npm names are **not published**; a real public npm route needs a developer-controlled registry package conforming to the allowlist. The example `npm:@giteverything/example-structured-dashboard@1.0.0` is for synthetic tests only, not a live install instruction.

Package digest binds exact name and bytes; a source lock binds origin/resolved version/commit and digest. Integrity is not signature trust. Same bytes acquired from different sources can have distinct locks. An old approval cannot authorize a replaced package. Review updates against exact installed ID/version/digest and source lock, and enable again; do not manually edit registry or copy a working approval across profiles.

### Pack and test your own declaration (offline, newer source)

Use Node 24 at the exact checkout. `--app-version 0.14.0` is this host's source engine, not the separate Preview installer version. Use your actual target engine when developing for another host.

```sh
node packages/plugin-cli/cli.mjs validate ./my-dashboard --app-version 0.14.0
node packages/plugin-cli/cli.mjs test ./my-dashboard --app-version 0.14.0
node packages/plugin-cli/cli.mjs pack ./my-dashboard --app-version 0.14.0 --out ./my-dashboard-1.0.0.geplugin
```

- [`test`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-cli/test-contract.mjs) captures the same allowlisted immutable local file bytes, validates schema/engine, builds two deterministic archives in memory (including reversed file enumeration), and independently strict-reads both for identical content, archive SHA-256 and Core content digest. It does not write an archive or run the plugin. Success lists four checks (`packageLayout`, `manifestAndCompatibility`, `deterministicArchive`, `archiveReadback`), `runtimeTests: "not-run"`, `nativeAppTests: "not-run"`, `runtimeAuthority: false`, `enableEligible`, warnings, and the archive/digest receipt. Requested permissions and metadata-only Harness descriptors are not enable-eligible even if this offline test passes. Failures are nonzero, with bounded schema field/code diagnostics, not raw package values. Executable WASM/native/Sidecar materials are intentionally outside this command.
- [`pack`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-cli/pack.mjs) writes a deterministic unsigned stored ZIP32 `.geplugin` with `manifest.json`, optional `README.md` and at most one of `LICENSE` or `LICENSE.txt`. Its destination must be a new `.geplugin` file outside the source directory, with an existing canonical parent. No overwrite. Failed exclusive writes may leave an incomplete new file without a successful receipt; inspect/remove it yourself before using a new destination. Identical captured input bytes produce identical archive bytes. The receipt includes the exact SHA-256 plus Core content digest; neither is a signer or grant.
- For actual distribution, a developer may choose to publish the successfully validated `.geplugin` as a GitHub Release asset through their own authorized release workflow. The native app supports acquisition from the exact real asset URL with immutable asset metadata/digest validation. `pack` itself never publishes, signs, installs, enables or executes. Direct local archive installation is **not** implied; local installation uses the canonical declaration folder. Public npm acquisition is a separate validated tarball format, not a `.geplugin` uploaded to npm.

Neither `pack` nor `test` exists in the older published guide's original `f7c9e501` CLI; check that the actual checkout/installer supports the newer features. The compatible app still performs independent source verification, starts installed snapshots disabled, and requires explicit enablement where eligible.

### Make developer artifacts (offline)

From repository root, Node 24; choose a new absolute output directory. On POSIX shells for example:

```sh
node packages/plugin-sdk/distribution.mjs --out /tmp/ge-sdk-dist
node --test packages/plugin-sdk/distribution.test.mjs
```

Outputs: private `giteverything-plugin-sdk-1.0.0-preview.1.tgz`, three inert example npm-compatible tarballs (`structured-dashboard`, `harness-descriptor`, `passive-workflow-guide`), and `distribution-receipt.json` with member hashes, archive SHA-256/SHA-512 and no publication/runtime authority. The example packages are data; the SDK tarball contains Node developer code and **must not be installed into the app**. The SDK is private and has no public npm release.

In a separate disposable Node project, install only the SDK tarball locally (not the app plugin):

```sh
npm install --offline --ignore-scripts --no-audit --no-fund /tmp/ge-sdk-dist/giteverything-plugin-sdk-1.0.0-preview.1.tgz
```

```ts
import { validateManifestText } from "@giteverything/plugin-sdk";
import type { PluginManifest, StructuredView } from "@giteverything/plugin-sdk";
// Load your own local manifest text; appVersion is the host source engine.
const checked = validateManifestText(manifestText, { appVersion: "0.14.0" });
if (!checked.ok) console.error(checked.issues);
```

The quoted workflow creates private artifacts and tests synthetic package resolution; it neither publishes to GitHub/npm nor signs a release. To prepare your own distribution, keep only the supported manifest and allowed data files, publish via your independently approved release workflow, and install via the exact public source version. Do not remove `private: true` from GitEverything's example/SDK artifact just to publish it. No extension marketplace, auto-update or automatic third-party npm registry publication is provided.

## 6. Host permissions, data and lifecycle

The API's capability vocabulary groups requests for UI/commands, snapshot/diff/worktree/cross-repo/Forge/check reads, drafts/findings, Forge writes, Git stage/commit/destructive operations, AI/context, HTTP, native process/adapter, background events, notifications and own storage. Exact names and scopes are in [`CAPABILITIES`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/index.mjs) and the JSON Schema. **These are request names, not callable APIs or permission grants.** Today declarative enablement requires no requests at all; the executable quarantine requires empty permissions/imports/activation events. No plugin gets a raw repo path, filesystem handle, account token, process handle or live network through a view or a manifest.

| Lifecycle operation | Current host behavior |
| --- | --- |
| Preview/acquire | Exact material/digest and request review; no execution or hidden writes to source |
| Install | Copy immutable validated snapshot, disabled first |
| Enable | Exact ordinary zero-permission package only; metadata descriptor never eligible; executable separate Request enable returns unavailable |
| Update | Compare old exact identity and new material; explicit approval, disabled replacement; no inherited grants |
| Disable/revoke | Invalidate relevant installed generation/choice, no successor authority |
| Uninstall | Remove stored snapshot only; do not delete developer sources |
| Restart/downgrade | Ordinary registry separate from Harness descriptors, new passive slots and executable quarantine; no silently repaired corruption |

Current passive slot packages that use the new locations are in their own `extensions-passive-slots-v1` store. They require per-session enablement, invalidated by registry change. Cross-namespace update is refused: explicitly uninstall/reinstall if moving between legacy and passive slots. Legacy snapshots remain separate (`extensions-v1`); schema 2 descriptor store (`extensions-harness-v1`) and executable quarantine (`executable-plugins-quarantine-v1`) remain isolated. An older build might not see newer stores. This improvement does not promise arbitrary rollback compatibility, and a corrupt namespace must not be hand-repaired or silently overwritten. See [passive lifecycle source](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/registry/passive_slots.rs). Use a separate Preview profile for downgrade testing and never share stable user data. For quarantine state/epoch integrity failures, preserve evidence; a protected crash mismatch fails closed rather than automatically recovering untrusted state.

## 7. Rust and WASM: write a pure transform, not a privileged process

The separate [Worker crate](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/plugin-host/Cargo.toml) is Rust 1.98.0, Wasmtime pinned 52.0.1, with a locked standalone dependency graph. The public authoring boundary is the [WIT](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/plugin-host/wit/isolated-transform.wit):

```wit
package giteverything:plugin-transform@1.0.0;
world isolated-transform {
  export abi-version: func() -> u32;
  export run: func(request: list<u8>) -> list<u8>;
}
```

There are **no imports**, including WASI, filesystem, environment, network, clocks, random, process, broker callbacks. Input is a bounded immutable copy approved by Core; output is untrusted bytes until Core separately verifies its typed meaning, exact context, generation, permission and one-shot publication. Component max 1 MiB, input/output 64 KiB, one 16 MiB guest memory, two tables ≤4096 entries each, eight core instances, 512 KiB guest stack, 10M fuel, 1s epoch, outer deadline ≤10s. Guest linear memory is not total process RSS. Process-level confinement, resource quotas, verified binary, exact launch and cleanup are separate necessary OS conditions rather than inferred from Wasmtime. The standalone Worker is not an arbitrary executable plugin host.

The [Rust Worktree status authoring reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/rust-worktree-status-reference/README.md) implements both:

- `contract/src/lib.rs`: typed binary 81-byte input (call/generation, exact 20/32-byte HEAD, bounded staged/unstaged/untracked/conflicted counts) and 82-byte result (exact input + Clean/Dirty/Conflicted), max total 4096. Pure function, no Git or filesystem access.
- `guest/src/lib.rs`: compile first-party Component using pinned toolchain and exact componentizer; no WASI. Reuse one verified Component across consumers.
- `sidecar/src/main.rs`: same pure contract via fixed stdin/stdout; synthetic native fixture safety tests. It is **not** a supported arbitrary user-installed native binary format. Build each native architecture independently; never infer real execution from a matching filename.

Run the existing standalone locked tests without building the full desktop application:

```sh
cargo +1.98.0 test --locked --manifest-path plugin-host/Cargo.toml --jobs 2
cargo +1.98.0 test --locked --manifest-path examples/plugins/rust-worktree-status-reference/Cargo.toml
python3 -B examples/plugins/rust-worktree-status-reference/reference-proof.test.py
```

Follow the exact checked-in Component build/encoder commands in the reference README. These are developer tests, not installed extension execution or a production security certificate. A fixed real Linux OCI synthetic Worker fixture has separate historical proof; platform launch/reaper and typed broker code do not mean real signed deployment/owner provisioning is present. Windows/macOS native confinement and installation require their own evidence, not a copy of Linux results. No generic C ABI, Rust dynamic library, Python adapter, arbitrary command, JS runtime or Sidecar launcher is exposed to plugins.

### Executable package quarantine (separate schema from Harness metadata)

Current integrated Refactor Preview source provides **Settings → Extensions → Executable plugins**, only in that Preview. The separate schema 2 executable package has exactly `manifest.json` (16 KiB max) and `component.wasm` (1 MiB max), regular non-executable files. It is **not** the schema 2 inert Harness manifest and does not validate through the ordinary CLI/SDK `validateManifestText`. The native Rust parser is [component_snapshot.rs](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/broker/component_snapshot.rs), acquisition [executable.rs](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/acquisition/executable.rs), and [quarantine IPC](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/executable_ipc.rs). Exact manifest shape, with `componentBytes` and `componentSha256` calculated from the actual binary Component (not the placeholder strings):

```json
{
  "schemaVersion": 2,
  "id": "example.worktree-status",
  "publisher": "example",
  "version": "1.0.0",
  "pluginApiVersion": "1.0.0",
  "runtime": {
    "kind": "wasm-component",
    "abi": "1.0.0",
    "world": "giteverything:plugin-transform/isolated-transform@1.0.0",
    "entry": "component.wasm",
    "componentBytes": 0,
    "componentSha256": "REPLACE_WITH_REAL_LOWERCASE_SHA256",
    "imports": [],
    "exports": ["abi-version", "run"]
  },
  "permissions": [],
  "activationEvents": []
}
```

The above is a **shape**, not a valid ready-to-install example; replace the two placeholders with actual verified bytes/count. The native acquisition path checks package byte identity, Component header, exact stable version and complete source lock. Header check is not full Wasmtime type/import validation. Choose **Choose local directory** or enter a public GitHub/npm source and click **Acquire**; accept the native fetch/picker and the distinct native **Install disabled** dialog. The store retains immutable bytes, version, package/source-lock/origin digests, and epoch/incarnation. A same-source exact upgrade must explicitly replace the current row and remains disabled. **Request enable** returns the exact unavailable state (publisher, independent owner issuer, signed installed Worker deployment, confinement and output authority missing); it does not persist a future grant. Removal uses exact current snapshot and native confirmation. Never pass an SDK tarball, arbitrary exe/dylib/so, source tree or Sidecar to this panel.

The SDK [`worker-invocation`](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/WORKER-INVOCATION.md) only decodes typed availability and fixed ABI limits; the current no-input main-window native availability command returns unavailable. Host-side broker source includes exact immutable package, signed release/owner roles, native target generation and HEAD binding, operation consent, deadlines, reaper, platform confinement prerequisites and one-shot typed output gate. The fixed broker input for its HEAD-only operation differs from the independent Worktree status authoring reference. The status projection requires an actual current host-owned status receipt; there is no renderer-supplied path/counts or arbitrary guest command. A real authorized invocation requires provisioned independent trust/owner state and verified platform launch/resource/termination evidence. Do not bypass the unavailable state or treat a source digest, compilation success, synthetic result, developer mode or ad-hoc installer signature as authority.


At this exact source, [native Worker readiness](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/worker_readiness.rs) deliberately has no successful readiness/callable execution path. Installed Worker provenance, launch identity, OS confinement, hard resource limits, independent consent and lifecycle publication are missing production boundaries. Disabled installation is a real quarantine state, not a feature waiting only for physical-device testing. Do not present an installable declaration, a reference Component or a native availability diagnostic as a runnable external extension.


### User-mode WASM sandbox (newer source; verified native host only)

A separate user-approved language-sandbox lane does not activate the protected Worker catalog. In a matching current build, open **Settings → Extensions → User-mode executable plugins**, separate from the protected Preview quarantine. Native availability depends on the exact packaged Worker pin and verified current host owner. The ordinary stable UI may be visible but cannot enable or run if the native route is unavailable. Public GitHub/npm user-mode packages use the separate native-confirmed **Acquire user-mode package** action; Developer Mode is not required for public acquisition. The local directory picker still requires Developer Mode. Use **Refresh user-mode status**, and **Prepare exact checkout** when the native target is not prepared. This separate native selection is not an execution grant. Review the installed plugin ID/version and package/source-lock/origin fingerprints, use **Inspect package** to review the current exact runtime and declarations, then **Enable user-mode** and accept the distinct native approval. The protected quarantine record remains disabled; a user-mode toggle rotates the exact native registry identity. The UI refreshes the exact row after a toggle and requires a fresh inspection before a subsequent run; never reuse an old row.

**Run worktree status** requires a separate native approval for that run. The native host, not the plugin or renderer, selects the current prepared checkout and supplies the fixed bounded Worktree status snapshot. The ABI1 Component has no guest imports or declared permissions; the operation is `giteverything.worktree-status`. The returned summary is untrusted plugin text, shown literally with the actual native revision/generation; it is not a proof of a privileged Git operation or of a clean worktree. Use **Cancel run** to request cancellation of an active user-mode invocation; a request is not a stopped/reaped proof. Wait for the native invocation to settle. Use **Revoke user-mode** to retire the separate grant, even when Developer Mode is off. **Revoke prepared checkout** separately retires its native context; **Remove user-mode package** asks native confirmation and removes the exact installation. Local-directory enable/run require Developer Mode. No arbitrary input, path, command, callback, provider account, network or guest navigation is supplied by this UI.

The distinct schema 5 user-mode Host profile uses `runtime.kind: "user-mode-wasm"`, ABI `user-mode-host-v1`, world `giteverything:extension/user-mode-host@1.0.0`, exactly one `giteverything:extension/host-operations@1.0.0` import and the same `abi-version`/`run` exports. It is not the private protected ABI2 format. The declaration has one to four unique exact permission/scope pairs: `snapshot.read` / `selected-immutable-files`, `diff.read` / `selected-immutable-comparison`, `storage.own` / `own-install-provenance`, `platform.capability` / `approved-platform-contracts`. Inspect the actual package labels before enabling. Declarations do not grant access. Native selection and per-run approval bind the exact file/comparison or own installation provenance; the current platform route is the compiled approved Repo-context contract, not arbitrary provider dispatch. The host interprets typed operations; the plugin does not receive arbitrary native paths, ambient filesystem, account or provider credentials. For a typed consumer, **Refresh compatible providers** shows only current exact native-compatible request contracts. **Select and approve provider** invokes the native paired approval for that specific provider identity, contract version, operation and schema digest; **Revoke provider binding** removes it. Binding is app-session scoped and invalidated by native registry/identity/mode changes. A pure provider is not directly runnable; it runs only for a specifically bound, approved consumer request. No events, recursive consumes, general write grants or silent provider fallback. Output remains the bounded untrusted summary with the native revision/generation.

The available status explicitly distinguishes **language sandbox** from **OS confinement** and **protected execution**. User mode is not independently signed publisher/Worker deployment, hard process-memory containment, a protected-system launcher or a production security certificate. The independent protected route below remains unavailable unless its own native authority is provisioned. Unsupported or unavailable native status must fail closed. This is newer source behavior only; do not infer that an older published build supports it.

**中文摘要：** 新版本 Settings → Extensions → User-mode executable plugins 独立于受保护 Preview 隔离区。原生必须验证当前 Host 和实际打包的 Worker；界面可见不代表可执行。公开 GitHub/npm 通过原生确认获取 User-mode WASM；本地目录仍需 Developer Mode。可独立启用或撤销，使用当前原生准备的 checkout 执行固定 Worktree status；每次运行都需原生确认，结果是未受信任的插件纯文本摘要及明确的 revision/generation。可独立撤销。Schema 5 的独立 Host profile 可以声明精确的 Snapshot/Diff/Own Storage/Platform Capability；实际访问仍需原生选择和逐次授权，当前平台能力仅为编译进 Core 的 Repo-context，不能任意调用其他插件。此能力是语言级 Sandbox，不是 OS 级隔离、Publisher 签名信任或受保护执行权限。

### Read-only executable package inspection (newer Preview source)

In a Preview that includes the Inspector, go to **Settings → Extensions → Executable plugins**, with Developer Mode enabled. Install an immutable ABI1 package from the existing GitHub, npm or native local-directory acquisition flow. Choose **Inspect package** on its current disabled row. This verifies the exact installed immutable material again; the report is not a new trust grant. Its UI shows the plugin ID/version, source kind, runtime/ABI, plugin API/schema, world, component filename/size, component and manifest SHA-256, declared imports/exports/permissions/activation events, and whether its App/version lock matches. A different App version remains disabled. The exact current owner and installation are checked; a replaced installation, changed registry/Developer Mode or stale response cannot be shown as a current report. Refreshing/removing the package clears the old details.

The Inspector validates immutable package material and the Component header only. It does **not** validate Component runtime types, publisher trust, execution or provider credentials, reveal raw package/guest bytes, return native paths or issue Host permissions. **Request enable** remains a separate unavailable authority path. See the [Inspector UI](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src/features/extensions/ExecutableQuarantinePanel.tsx), [report decoder](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src/lib/extensions/executable-quarantine-inspection.ts), and [native exact-material inspection](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src-tauri/src/extensions/registry/executable_quarantine.rs).

### Private authorized-snapshot ABI2 compatibility (not an installable public API)

Public executable acquisition and Developer Mode inspection remain ABI1-only. The newer source has a private, separately typed schema 3 / ABI 2.0.0 compatibility contract, with exactly one versioned `giteverything:extension/authorized-snapshot@1.0.0` import and a one-use read of a bounded immutable snapshot (at most 64 KiB), with empty request input. It requires an independently provisioned native signed compatibility policy and the exact held Worker attestation. The default ABI1 path still rejects imports; the private ABI2 format cannot be selected by an old package, a renderer, a frame or Developer Mode. Private native transport checks owner, generation, lease, cancellation, deadline and reaped pipe; typed publication checks exact native status and owner and constructs verified native metadata only; a live owner-delivery route is not wired. Raw guest output is not a renderer API.

These are implementation/fixture boundaries, not a public permission or production execution grant. There is no publicly callable ABI2 install/launch route, no external process invocation and no automatic provider account, credential, sandbox or filesystem access. The independently protected production signer, owner consent, authentic platform launcher/confinement and live owner delivery still require real deployment and validation. See [private ABI2 Worker fixtures](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/plugin-host/authorized-snapshot.md), [signed compatibility policy](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src-tauri/src/extensions/broker/component_snapshot/abi2-catalog.md), and [native typed publication](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src-tauri/src/extensions/broker/worker_activation/executable/snapshot_transport/typed_publication.rs). Do not publish an ABI2 package as a working third-party runtime merely because the fixture compiles.

**中文摘要：** 新 Preview 中可通过 **Executable plugins → Inspect package** 对当前禁用的 ABI1 安装记录重新核验不可变元数据；不会获得 Publisher 信任或执行权限。私有 ABI2 的签名兼容、单次 Snapshot 读取、精确 Owner/Lease 和结果验证属于尚未公开启用的原生契约，不是 npm/GitHub/local 安装后即可运行的 SDK。

## 8. Agent Harness adapters: Codex, OpenCode and Pi Agent

The following legacy/protected extension mechanism is distinct from the separate user-local approval lane described later. The unified protocol is language-neutral normalized JSONL v1, [Core contract](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/lib/extensions/agent-harness-contract.ts), [SDK reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/harness-reference.d.mts), [provider mappings](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/lib/extensions/agent-harness-provider-mapping.ts). It can describe capabilities rather than claiming all Harness implementations have Codex parity.

| Provider/adapter | Existing or implemented reference | Explicitly not proven by the extension mechanism |
| --- | --- | --- |
| Codex | Existing Core integrations and session features preserved | Third-party manifest cannot impersonate or inherit them |
| Claude | Existing Core integration preserved | Not a generic external Harness grant |
| OpenCode | Existing Core route stays; offline V2 reference pinned 2.3.2, one fresh exclusive session/run, exact SSE and interruption evidence; separate native observe-only candidate UX | External installed adapter, actual authenticated OpenCode server, reconnect, arbitrary queue/steering, real provider usage or launch |
| Pi Agent | Offline RPC reference pinned 1.12.0, fixed synthetic subprocess demos, private lifecycle/queue state-machine reference; Preview native observe-only candidate UX | Real Pi executable/dependency closure, account binding, arbitrary session attach, execution and full Codex parity |
| Other Harness | Generic typed protocol/descriptor/reference may describe supported subset | No Python-specific adapter, no arbitrary shell or generic external-process permission |

A manifest schema 2 **descriptor** declares only one `contributes.agentAdapters` element: ID, provider (`pi` or `opencode`), exact stable version, `protocolVersion: 1`, `transport: "local-companion"`, lowercase SHA-256 `declaredProfileSha256`, and bounded unique capabilities; no other contributions or permissions, runtime declarative. Use the [example](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/harness-descriptor/manifest.json). The companion [Pi-only inert descriptor example](https://github.com/flowforever/GitEverything/blob/cdc30bbe873618882fc6b1ab662c10cd0606edeb/examples/plugins/pi-harness-descriptor/manifest.json) uses the offline reference version with a clearly synthetic profile digest; neither example establishes actor identity or runtime authority. A declaration is metadata; install through ordinary Extensions and inspect Not paired/activation unavailable. It cannot enable or start a process. The declaration's profile digest is not signing evidence.

The fixed built-in catalog IDs are reserved. Preview Pi/OpenCode observation UI asks to prepare local native context then use the picker and explicit **Observe only**; it observes exact held file identity (not execution). The TTL, window/checkout/generation and provider-specific revoke protect stale callbacks. The renderer receives limited boolean status, not raw executable path, account, signature or permission. Revoking observation does not cancel an actual provider run. See [curated Harness boundary](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/curated-harness.md).


**Protected implementation boundary (not just hardware verification):** the exact [provider mapping](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/lib/extensions/agent-harness-provider-mapping.ts) declares an empty supported capability list for both external Pi and OpenCode. The [native session-manager contract](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/session-manager.md) explicitly says that external process creation/start is not implemented; attach is closed because account/owner/catalog and actual authenticated peer deadline issuers are missing. Send, Cancel, Stream, Completion and Resume are closed until those authority boundaries exist. Production endpoint/Pin/NativePeerInput issuers remain uninhabited, and native normalized session projection delivery to the exact UI owner is not wired. These are actual implementation/authority gaps. Offline adapter references, Pi official protocol fixtures, the observe-only panel and SDK tests do not establish real Codex-equivalent integration or a provider session. Legacy Core OpenCode behavior is not changed by this descriptor mechanism.

### Local Pi developer profile observation (newer Preview source only)

In a matching Preview build, open **Settings → Extensions**, enable Developer Mode, prepare the local checkout context, then use **Host-managed Harness integrations → Pi Agent → Local Pi developer profile → Select local profile**. The native folder picker and separate **Observe only** confirmation own the candidate. The renderer supplies no path, executable hash, credentials, session ID or launch argument. Use **Revoke local profile observation** to discard metadata. Developer Mode, native window or checkout-generation changes also invalidate it.

On macOS/Linux select a dedicated folder owned by your current OS user with mode `0700`. Its only direct regular files must be those listed in `giteverything-local-profile.json` plus the JSON file itself. Flat ASCII basenames only; no symlinks, hardlinks, extra files, foreign-writable files or duplicate names. Limits: manifest 64 KiB, at most 64 pinned files and 512 MiB aggregate. The executable candidate must have executable permission. Every file needs exact lowercase SHA-256 and byte count.

```json
{
  "schemaVersion": 1,
  "provider": "pi",
  "providerVersion": "1.12.0",
  "profileKind": "isolated-local-dev",
  "executable": {"path": "node", "sha256": "<actual SHA-256>", "bytes": 123},
  "entrypoint": {"path": "entry.mjs", "sha256": "<actual SHA-256>", "bytes": 123},
  "dependencies": [{"path": "deps.bin", "sha256": "<actual SHA-256>", "bytes": 123}],
  "permissions": []
}
```

The hashes and sizes above are illustrative placeholders, intentionally invalid until replaced. Use `shasum -a 256` (macOS) or `sha256sum` (Linux), and `wc -c`, on each file. The pinned inventory does not prove a working Pi installation, runtime dependency closure, a provider account, an isolated runtime or permission. Windows observation stays unavailable until a native private-directory ACL verifier exists. No process is launched and the separate native issuer/Attach/real Session transport remains unavailable.

### User-local Pi and OpenCode adapters (newer source; verified native host only)

In a matching current build, open **Settings → Extensions → User-local Harness adapters**. This separate native approval lane does not require Developer Mode. Use **Check native Harness availability**; the main-window owner and actual compiled native channel must be eligible. **Prepare local Harness checkout** uses a native picker and separate context approval without granting execution. Revoke it independently with **Revoke local Harness checkout**. Choose **Pi Agent** or **OpenCode** only after the current context is prepared. The native selection flow chooses the local software/profile and checkout, verifies the fixed supported version and held executable identity, then separately asks for user approval. The UI does not submit paths, shell arguments, a PID, port, provider token or arbitrary session ID. The exact receipt displays the native session ID, supported version (Pi 1.12.0 / OpenCode 2.3.2), executable SHA-256 (and Pi entrypoint SHA-256), the validated non-secret model provider/ID, and bounded session lifetime. Pi model choice is observed and separately confirmed in native UI; the renderer does not supply a model/credential. This is a user-local, not independently signed or account-verified, adapter. Platform availability depends on the native selection and exact runtime proof in the current host; unsupported platforms fail closed.

**Request coding tools** is off by default. Pi also offers an independent default-off **Request read-only Repo-context bridge** option; it excludes ordinary coding tools. The separate native bridge eligibility check must first verify the actual supported platform and exact bundled bridge bytes, then native must separately confirm the current checkout's compiled read-only Repo-context operation before returning an enabled receipt. This is only native metadata (not file contents or generic Host/cross-plugin authority), and approved metadata may be sent to the selected model; do not infer a successful grant from the checkbox. An unsupported or failed bridge request does not silently downgrade. If explicitly selected and approved through native UI, the local adapter may act with your OS user's rights; selected checkout is the Host request scope, **not** OS filesystem containment. Review the native consent and use a dedicated local checkout/profile. The renderer never collects provider credentials. The native owned OpenCode service may require the selected supported official sign-in in the user's browser (a separate native device-code flow); the device code and credentials stay out of the renderer. The current source pins GitHub Copilot device sign-in (`github-copilot/auto`) and OpenAI Codex device sign-in (`openai/gpt-5.6-sol`) for the owned OpenCode 2.3.2 flow. The UI presents the exact selected method from the native receipt, not a provider entitlement or account proof. Actual sign-in, model availability and provider usage still require the user's live approval/interaction. The service uses a fresh in-memory session; no persisted account, other model provider, or cross-restart login is implied.

**Send** accepts a bounded plain prompt (up to 4096 UTF-8 bytes, no slash commands/control characters). Native returns the exact run identity. The UI accepts only owner/session/run-correlated, contiguous bounded native frames, renders cumulative assistant text literally, and acknowledges each running/terminal mailbox frame after its actual UI commit. A best-effort disconnected notice is not an acknowledged mailbox frame. **Cancel run** asks the native actor to cancel; that acknowledgement alone does not mean cancellation completed. Wait for the actual terminal event. **Disconnect local session** retires the native-owned session; the actor also retires on owner/context loss, expiry or delivery failure. A disconnection without a terminal event is unverified. After a completed, acknowledged terminal event, **Resume same live session** requires a separate native approval and verifies the exact continuing provider session before another Send. Failed or cancelled runs are delivered as terminal results and then disconnected; no automatic resume. Same-live continuation is distinct from reconnecting arbitrary previous processes or sessions; no cross-restart resume or provider-account proof is implied. Legacy Core integration and the protected Host catalog remain independent.

**中文摘要：** 新版本 Settings 中的 User-local Harness adapters 独立授权，不需 Developer Mode。先检查原生可用性并由原生选择、确认 checkout；再选择 Pi/OpenCode 和实际支持的登录方式，由原生选择软件并确认；显示真实版本、可执行文件 SHA-256、Session ID、有效期。Coding tools 默认关闭，开启后使用当前 OS 用户权限，不等于 OS 文件隔离。界面只接受精确 Session/Run/Sequence 的原生事件，文本按纯文本展示；Cancel 请求不代表已取消，必须等终态；Disconnect 不能证明之前运行结果。成功终态后必须另行原生确认 Resume same live session 才能继续发送；失败或取消后会断开。不会在渲染层收集凭据或接受任意启动参数。旧 Core 与受保护插件目录独立。

### Adapter authoring protocol

```sh
node packages/plugin-sdk/harness-reference.example.mjs
node packages/plugin-sdk/harness-reference-fixture.mjs --emit-fixture | node packages/plugin-sdk/harness-reference-fixture.mjs --verify-fixture
node packages/plugin-sdk/pi-rpc-reference-demo.mjs cancel
node packages/plugin-sdk/pi-rpc-reference-demo.mjs complete
node packages/plugin-sdk/pi-rpc-reference-demo.mjs error
node --test packages/plugin-sdk/opencode-v2-reference.test.mjs
```

Use an explicit capability roster. The normalized protocol includes discover/start/open/read/reconnect Session, event subscription, edit activity, send/steer/queue/cancel, review, skills, usage/subagent usage. The offline generic reference supports only the subsets in its typed declaration; unsupported features are explicit with a reason. Do not map an unsupported event to fake success. Correlate exact adapter/connection/account/repo/Worktree/generation/session/transport/run and sequence, reject stale/foreign/duplicate/late frames. Register every authorized request and distinguish acceptance (`received`/`queued`/`started`/`handled`/`rejected`/`unsupported`) from actual verified terminal run. A handled cancel acknowledgement does not prove a stopped run, queue settlement or an authorized successor. Review needs separately verified immutable base/head and host review authorization; the generic v1 reference has no finding/result wire event. OpenCode and Pi have exact narrow source-pinned protocol references, not a generic capability promise.

Read [OpenCode V2](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/OPENCODE-V2-REFERENCE.md), [Pi RPC](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/PI-RPC-REFERENCE.md), [shared conformance](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-ADAPTER-CONFORMANCE.md), [private lifecycle](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-LIFECYCLE-REFERENCE.md) and [private Pi queue](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-EXCLUSIVE-PI-QUEUE-REFERENCE.md). Lifecycle/queue modules are checkout references, not public package export subpaths. For the independent acyclic signed-profile/installed-package binding, read [Harness trust](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-TRUST.md); the offline `ge-harness-release prepare|verify <dossier-directory>` CLI works only on the exact development dossier and separately supplied signatures. It does not create keys, sign or authorize a provider; no production trust root is supplied.

A future real external adapter launch requires validated independently signed provider/profile/package binding (not a digest/hash cycle), real approved native owner/account/checkout/session/transport proof, exact capability intersection and one-use consent, OS resource/confinement/cleanup, revocation/late result isolation and real provider interoperability. Never use the fixture or metadata path as a production workaround.


### Platform Capability Provider / Consumer (separate schema 4)

GitEverything's private platform capability contract allows a consumer to depend on a stable **Capability ID**, not another plugin's identity or private code. A provider declares an implementation under `provides`: exact `capabilityId`, stable version, `schemaDigest` and typed operations. A consumer declares `consumes`: Capability ID, exact or canonical caret version range, explicit optional/required flag and operation names/kinds. There is no consumer-facing `providerId`, no import of another package's private module, and no automatic replacement provider.

The separate schema 4 manifest is `runtime: { "kind": "capability-descriptor" }`, with empty permissions, activation events and contributions. Use the standalone SDK validation path; it is intentionally not accepted by existing schema 1/2 ordinary installation or the schema 3 executable ABI. The current source supports inert declarations, strict closed JSON schema/size limits, a private native catalog/registry fixture and an SDK host adapter contract. It does not silently migrate an old registry or give a schema 4 package a callable runtime. A new immutable managed admission and independently trusted active provider remain prerequisites.

Contract IDs are publisher-scoped (for example `example.repo-summary`), stable versions use exact or caret ranges, and `giteverything.*` names are reserved to native Core catalog authority. A foreign publisher may implement a trusted contract only after the host authenticates its endorsement and exact matching digest; it cannot define the other publisher's schema. Matching ID/version with a conflicting digest fails closed. Multiple compatible providers require an explicit host configuration or user/context binding; discovery does not silently choose, fall back after revocation, or allow dependency cycles. An unavailable optional capability is returned explicitly; required availability is not inferred.

Schemas are closed recursive JSON values: null/boolean, bounded safe integer, UTF-8 byte-limited string, bounded array and exact object with declared properties/required keys. The manifest is bounded, schemas depth ≤4, provider/consumer contracts and operations ≤16, arrays ≤64 entries, object fields ≤16, request/response ≤64 KiB and timeout ≤10 seconds. A stable digest covers the exact capability ID/version/operation contracts and limits, canonical sorted keys/operations/required fields and the domain `giteverything.capability-contract.v1` followed by NUL. Strict signed/installed identity and native catalog membership are different from syntactic digest validation.

```ts
import { validateCapabilityManifestText } from "@giteverything/plugin-api/capability-manifest";
import { createCapabilityClient } from "@giteverything/plugin-sdk/capability-services";

const result = await validateCapabilityManifestText(manifestText, { appVersion: "3.44.1" });
if (!result.ok) throw new Error(result.issues[0].code);

// hostTransport is supplied only by the authenticated native host adapter.
// There is intentionally no SDK factory for obtaining a live production bridge.
const client = createCapabilityClient(hostTransport, result.manifest.consumes ?? []);
const selection = await client.discover("example.repo-summary", "^1.0.0");
if (selection.status === "available") {
  const summary = await client.invoke(selection.reference, "read-summary", null);
  const sub = await client.subscribe(selection.reference, "changes", null, event => {
    console.log(event);
  });
  await sub.unsubscribe();
}
```

The SDK checks declared operations, bounded JSON requests and responses and exact subscription ID/monotonic contiguous sequence. The reference is opaque, native-owned and context/version-bound; no provider identity, principal, credential, scope, risk category or claimed approval comes from the caller. Native Core independently enforces the exact installed identities, active catalog, current registry/window/checkout/session, revocation, bounded deadline and the separate consumer **and** provider grants. A consumer cannot borrow the provider's wider permissions, launder a restricted operation or turn a declarative package into executable code. The trusted catalog classifies read, write and destructive operations; existing native authorization and exact per-operation approval still apply. No broad Git stage/commit/delete/merge/write permission is inherited or automatically approved.

Plugin, Core and Agent are distinct host-bound consumer principals of the same contract. A future authenticated Codex/Pi/OpenCode/MCP/Harness adapter uses the same catalog and invocation path, not a plugin impersonation or duplicate permission system. `projectCapabilityToolCatalog` turns an already host-filtered catalog into deterministic tool/event metadata (closed `payload` input and `value` output objects, risk hints, limits). It is not a tool executor or a live MCP server and does not determine trust. A native adapter must authenticate the Agent account/session/context, enforce existing approvals and expose only its permitted contracts. The private read-only native `giteverything.repo-context@1.0.0` / `read-context` fixture illustrates an exact checkout-bound capability: only opaque repository, worktree, base, head and generation metadata, not ambient paths, file contents, credentials or unrestricted writes. The actual native fixture and issuer boundaries require independent validation. The intent is that other GitEverything contracts can be exposed through the same platform, not that every API is already callable by an Agent.

Offline examples: `examples/capability-platform/provider/manifest.json`, `alternate-provider/manifest.json` and `consumer/manifest.json` show two interchangeable providers with the same contract/digest, and a consumer that names neither provider. Run `node --test scripts/plugin-capability-services.test.mjs scripts/plugin-capability-types.test.mjs` for deterministic schema/digest, binding/ambiguity, stale reference, event and Agent metadata tests. Synthetic SDK transports and native fixtures are not production grants or actual external Agent access. A real provider still requires independently approved trusted deployment and an authenticated managed host bridge.

**中文摘要：** 插件通过 Capability ID 声明提供与消费，不直接依赖其他插件 ID；多 Provider 需由平台明确绑定，不能自行 fallback。插件、Core、Agent 使用同一原生授权模型；SDK 的类型校验与工具目录投影并不代表已开放实际运行、任意 Git 写入或外部 Harness 的生产权限。

## 9. Test, debug and ship safely

From the exact checkout, Node 24 (no app package rebuild):

```sh
node --test packages/plugin-cli/cli.test.mjs packages/plugin-sdk/*.test.mjs
node packages/plugin-cli/cli.mjs validate examples/plugins/review-skill-pack --app-version 0.14.0
node packages/plugin-cli/cli.mjs validate examples/plugins/passive-workflow-guide --app-version 0.14.0
node packages/plugin-cli/cli.mjs validate examples/plugins/theme-resource --app-version 0.14.0
node packages/plugin-cli/cli.mjs validate examples/plugins/harness-descriptor --app-version 0.14.0
```

These SDK/CLI tests exercise local file/manifest rules, synthetic GitHub/npm transports, private distribution, typed protocol and negative cases without real provider or credentials. SDK declarations can be used from the private local tarball; follow [SDK README](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/README.md) for the exact export names. Native/Renderer tests separately validate actual UI/IPC/storage and host boundaries: inspect tests alongside [`src/features/extensions`](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions) and [`src-tauri/src/extensions`](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions), run only needed focused tests during development, then exact appropriate CI. Use the existing immutable build for black-box test-case-only changes; package/build only when product code or packaging inputs change. A signed formal package is a different evidence lane from an instrumented WebDriver or unsigned Preview. Physical-device coexistence, real account/provider interoperability, signed trust deployment and platform confinement are separate gates.

For debugging:

- Start with the CLI validation error (schema field, compatibility, disallowed file), exact current app/source/SDK version and manifest digest. Folder updates need re-preview and exact install; do not hand-edit the store to make it appear enabled. Unknown slot or unavailable status is not an error to bypass.
- Examine Extensions status: default disabled, requested permissions, conflicts, unavailable descriptor/worker/authority. For passive extension after restart, enable again. Separate namespace corruption remains unavailable without hiding unaffected ordinary extensions. Incompatible/retired snapshots require explicit user action.
- Before reporting, open **Settings → About → Diagnostic logs** and use the smallest relevant time range. Inspect/redact local logs and screenshots before sharing; never share keys, access tokens, provider credentials, real repository paths/content or prompt/session traces. There is no arbitrary extension log pipe, remote debugger, hot-reload or plugin console API in this Preview. SDK/worker fixed diagnostics are bounded and must not expose guest input or private provider errors.
- Maintain positive and negative tests: version/engine ranges, wrong publisher, duplicate manifest keys, malformed/path-traversal/symlink archive, digest mismatch, revoked/stale identity, enable with permission, local disabled buttons, namespace/downgrade. For runtime or Harness research, additionally prove timeout, cancellation vs terminal receipt, no unauthorized imports/I/O/egress, process-tree cleanup and exact one-shot output. A deliberate refusal is a valid security result, not a successful execution. The new developer CLI `test` is a bounded archive/contract check only; native/protected service tests, real provider sessions, package installation and physical device evidence remain separately required.

### Release checklist

1. Use unique own publisher and stable contribution IDs; target the exact engine/API and declare only actual supported features. Add license/doc and validate on clean data.
2. Package only the format's exact allowed files, record version/integrity/member digest; fetch/inspect the immutable exact artifact, not an unpinned mutable source when publishing release evidence.
3. Run local validators/UT/IT and native app UI steps in the compatible isolated Preview. Test disable/update/uninstall and restart. Do not mix actual production package coverage with unsigned Preview or synthetic fixtures.
4. Review source locks and claims, provide installation instructions for local/real GitHub/public npm, record unsupported capabilities. Publish your own package only through your independently approved release mechanism. No automatic signing/registry publication or extension auto-install is provided.
5. Do not advertise executable runtime or third-party provider parity until the real signed/owner/OS/protocol gate passes on that platform. Keep device/provider-specific evidence distinct and preserve consumer data on removal.

## 10. Source map / deeper documentation

- [Plugin API and schema](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/README.md), [SDK exports and examples](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/README.md), [CLI implementation](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-cli/cli.mjs), [Examples README](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/README.md).
- [Extensions UI](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/ExtensionsSection.tsx), [static rendering](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/ExtensionDashboardPanel.tsx), [passive shelves](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/PassiveExtensionShelf.tsx), [native registry](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/registry.rs), [host manifest validator](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/manifest.rs).
- [Standalone Worker crate](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/plugin-host/README.md), [WIT ABI](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/plugin-host/wit/isolated-transform.wit), [typed invocation availability](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/WORKER-INVOCATION.md), [Rust authoring example](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/rust-worktree-status-reference/README.md), [native executable quarantine panel](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/ExecutableQuarantinePanel.tsx).
- [Harness SDK reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/README.md#agent-harness-v1-reference-offline-typed-developer-api), [trust artifacts](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-TRUST.md), [protocol conformance](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-ADAPTER-CONFORMANCE.md), [curated observation](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/features/extensions/curated-harness.md).

Older README, developer portal and first Preview descriptions may reflect earlier source; this guide does not establish a new GitHub Pages deployment or a new installer. The `d57a7285` experimental source reference here does not upgrade a downloaded build; wait for the matching release and independently verify its actual supported surface. For current source behavior use the exact host validator, UI and API linked here; if a previously downloaded build lacks a control, do not try to unlock it manually. Verify its release and compatibility first.


## User-mode declarative actions and views

Schema 5 can declare up to eight named actions. The host owns all UI and uses the native action catalog only after exact enabled package, Worker, and prepared checkout verification. Form, Palette, Repository, MR, My Work, Settings and Context-menu placements in the explicit host Extension actions menu (not a global right-click hook) are presentation choices, not grants. A field-bearing action must declare the form surface. Opening the form does not run plugin code.

```json
{
  "id": "summarize",
  "title": "Summarize selected revision",
  "surfaces": ["form", "palette", "repo", "mr", "myWork", "settings", "contextMenu"],
  "shortcut": "alt+1",
  "fields": [
    {"id": "note", "label": "Note", "kind": "textarea", "maxBytes": 512},
    {"id": "detail", "label": "Detail", "kind": "choice", "options": ["Brief", "Detailed"]},
    {"id": "include", "label": "Include summary", "kind": "boolean"}
  ]
}
```

The host validates every field, rejects unknown/missing/duplicate fields and caps the submission JSON at 4 KiB. A native confirmation shows exact package, checkout, revision, action and submitted values before a one-time context-only Worker call. No arbitrary host callback, DOM, markup, script, file contents, network, Git write, storage or extra capability grant is implied. Pure providers cannot declare actions. The scoped optional Alt+1–9 key only operates inside the focused extension actions menu, never while editing and never across Core/user or extension-key conflicts.

The result is bounded plain text with an optional table (8 columns, 64 rows). The host displays tone, summary, rows and revision/generation, and filters/paginates only the returned table locally. Result data never becomes HTML or an executable command. The native owner-scoped invalidation signal only clears stale host UI and triggers a bounded current catalog requery; it does not execute guest actions or deliver arbitrary plugin data. Refresh/reopen remains an explicit fallback. On close, the renderer retires its local request or requests cancellation of its exact package/action/request UUID. A UUID is correlation, never an authorization token; only actual native completion establishes settlement. A package/checkout change is rechecked by the native host before invoking. This source contract is not a statement that a particular stable installer has the verified Worker, nor that OS-level confinement is provided.

The Settings action menu also exposes form-only actions so they have an explicit host-owned entry point even without another declared surface.


## Offline developer CLI (Preview.2 source)

The new private development package `@giteverything/plugin-cli` exposes `ge-plugin`. Its source supports offline `init`, `validate`, `test` and `pack` operations against the supported extension schema; these inspect or produce local developer artifacts, not runtime grants. The SDK keeps `ge-harness-release` for the distinct Harness verification/release-status workflow. The intended Preview.2 artifact names are `giteverything-plugin-cli-1.0.0-preview.2.tgz` and `giteverything-plugin-sdk-1.0.0-preview.2.tgz`.

Read the [SDK distribution guide](https://github.com/flowforever/GitEverything/blob/master/packages/plugin-sdk/DISTRIBUTION.md) and check the [canonical Worker CI artifacts](https://github.com/flowforever/GitEverything/actions/workflows/plugin-worker-tests.yml) for the matching reviewed master commit and actual build receipt. These links describe the intended canonical distribution route; registry publication, an actual artifact for the current reviewed source, and a verified stable App runtime are separate checks. Do not assume these new tarballs exist from a historical Preview.1 artifact or use an unverified package.

For the local user Harness, the optional read-only Repo-context bridge uses separate exact native provider-specific eligibility checks for Pi and OpenCode. Switching providers clears opt-in; native approval and the exact returned bridge status remain mandatory. It does not authorize ordinary coding tools, provide credentials, or assert actual model/provider account verification.


## Compiled Core platform operations (current source)

User-mode packages declare the exact versioned capability operations they consume under scoped `platform.capability`; native approval remains mandatory for the actual prepared owner and checkout. The current compiled Core contracts are:

- `giteverything.repo-context@1.0.0/read-context`: opaque selected repository/worktree IDs, revisions and generation, no file content.
- `giteverything.worktree-status@1.0.0/read-status`: actual staged, unstaged, untracked and conflict counts at the verified revision, no file names, raw Git output or submodule internals.
- `giteverything.commit-history@1.0.0/read-first-parent-history`: actual immutable first-parent HEAD chain, limit 1–8, bounded first-line subject, IDs/parents/time; no author email, raw commit body or arbitrary ref.
- `giteverything.worktree-status@1.0.0/status-changed`: one bounded native status-count event subscription scoped to the running invocation and exact target. Explicit next/unsubscribe calls read the current bounded projection; no background publisher, guest callback, persistent watch or automation authority.
- `giteverything.review-note@1.0.0/read-note`: exact selected local branch Notes for reviewers. `propose-create` accepts one bounded plain-text body, but performs no mutation during Worker execution. Only an actual successful current run may return an opaque proposal. The host UI offers Create proposed review note or Dismiss; a separate native confirmation shows the exact text/checkout/branch/revision/package. Creation is absent-only under native lock and current proof; no overwrite, clear, Git change or remote submission. A stale/dismissed/cancelled offer never grants permission, and an uncertain result must be checked rather than retried.

Authenticated remote MR, Issue, Review and Forge reads/writes remain unsupported by this user-mode contract. They require separately implemented exact native account/target selection and operation-specific approval; these local contracts never expose raw Git/Forge RPC, arbitrary remote URLs, credential input or ambient accounts. See the exact SDK Core descriptors and typed payload fixtures in the SDK source for the matching reviewed build. This is a source contract, not released-runtime or end-to-end evidence.


## Fixed native Sidecar reference (current source)

In Extensions Settings under **User-local Harness adapters**, prepare the native checkout and use **Check native Sidecar availability**. A true native response only establishes availability of the fixed first-party Worktree status reference; it is not execution approval. **Run read-only Worktree Sidecar** requests a separate native dialog with the exact checkout/revision and package SHA, then receives only the fixed bounded status result. The renderer supplies no executable path, command, Git arguments, credentials or provider inputs.

This is a distinct Linux x86_64 native reference lane with verified startup and syscall confinement, not generic native plugin installation, protected mode, or protection against a compromised OS account. A missing verified package, unsupported host, revoked checkout or failed native check remains unavailable; use Rust WASM for supported user-mode components. The source/UI contract is not independent proof that a particular released installer includes or successfully executes the reference.
