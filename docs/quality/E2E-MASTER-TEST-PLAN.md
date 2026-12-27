# GitEverything E2E Master Test Plan（全产品长期回归测试规范）

**Layer classification and immutable Build reuse:** see [dual-track testing policy](E2E-DUAL-TRACK.md). Historical coverage IDs stay unchanged; UT/IT, native WebDriver E2E and signed production core are reported separately.

**版本：1.0 · 2026-12-26 · 实施计划（未部署或执行全部 Case）**

适用 macOS、Windows、Linux；与插件平台实施文档配套，但独立于插件项目持续维护，所有未来功能和 Bug Fix 都受其约束。本文件应在开发时纳入仓库 docs/quality/E2E-MASTER-TEST-PLAN.md，并由机器可读 catalog 带动持续更新。GitHub Actions 是唯一 CI 编排平台，不使用 Jenkins。

## 1. 发布目标及基线

- 插件化 Refactor 开始前，冻结 #340 实际合并后的完整 master SHA 与 tree，待稳定版发布后记录 tag、包 hash、OS、WebView、测试 fixture、工具链版本。不能把尚未合并或发布的候选当成正式基线。
- 已集成候选树 6b3cc91a5db58b86e63eff37908050b54305bb93 此前通过 5,682 Vitest、4,855 静态检查、TypeScript、五套真实 Chromium fixture 测试。这是已有资产，不代表本计划所有 native、物理设备和异常场景均已通过。
- 在任何重构前建立 Characterization Test（现有真实行为）、Contract Test（接口和状态）、全产品 E2E（真实入口）、Visual Regression、Data Migration、Performance。不能靠增加测试量掩盖 coverage 缺失。
- 现有正式版不受重构过程影响，旧逻辑继续正常运行。新旧双实现对照只在隔离 fixture/独立 Worktree 中，最终插件平台完整验收后一次性发布。
- 每个功能、错误和安全行为具备唯一稳定 Case ID、模块/owner、前置条件、操作、可观察结果、fixture、平台、优先级、覆盖状态与证据。

## 2. 已有资产与测试分层

现有 package scripts: pnpm test、pnpm test:vitest:full、pnpm test:rust:full、pnpm test:all:full、pnpm checks、pnpm build；frontend.yml 已运行生产构建、真实 Chromium fixture 与 Vitest 分片。保留现有 test/modal-layout-browser、test/desktop-layout-browser、test/apple-repo-browser、test/apple-review-browser 以及 Preferences/Review 实例中的模式、键位和懒加载测试。保留 Rust、preview-updater-check/native/windows、AppImage 等检查。这些测试需要注册到统一 catalog，并实际核验其覆盖；不另起一套互相漂移的脚本。

| 层 | 方法 | 执行策略 |
|---|---|---|
| L0 | TypeScript/Rust 构建、静态 guard、unit/component tests | 每 PR / 既有 CI |
| L1 | Contract/Integration：真实 Git 状态、模拟 Forge/Agent/AI、权限和数据 | 每 PR，daily 全量 |
| L2 | Playwright/Chromium 生产 bundle，真实用户 UI 入口、交互、截图、跨页 | 每 PR 核心/影响域；daily 全量 |
| L3 | Tauri 实际 Native test build/WebView、真实 bridge、独立 profile | 三平台 native smoke，daily；weekly 更全 |
| L4 | 真正打包安装、升级、卸载、签名与健康检查 | 每周 / release candidate |
| L5 | 物理设备/OS 原生验收（Mac 触控板、Finder、Windows Explorer 等） | 影响功能的版本发布前，尽可能每周 |

L2 mock invoke 不是 Rust/OS 真实交互验证。Native 选择 Tauri 官方 WebDriver 方案或经过实测的适配器：直接 tauri-driver 与跨平台嵌入式 test-only WebDriver 能力不同，特别是 macOS。测试专用 instrumentation 不能进入正式包，正式 installer E2E 独立验证。没有 runner、未实测 OS 原生 UI 或物理触控板时明确 blocked/partial，不能算 pass。参考 [Tauri WebDriver](https://v2.tauri.app/develop/tests/webdriver/)。 Windows 原生测试由 GitHub hosted runner 上的官方 tauri-driver 与匹配 WebView2 的 Microsoft Edge WebDriver 驱动，原生目录选择器通过 UI Automation 操作真实可见控件，测试仅允许专用临时 checkout 并核验 Git index、working file 和 HEAD。参考 [Tauri WebDriver CI](https://v2.tauri.app/develop/tests/webdriver/ci/)。macOS 原生测试另用独立测试专用嵌入式 WebDriver，须明确隔离测试 plugin 与正式安装包。

## 3. Fixture 与隔离环境

| Fixture | 数据覆盖 |
|---|---|
| git-basic | staged/unstaged/untracked、rename/delete、新/旧/binary、冲突、stash、branch/tag、Unicode 与空格路径 |
| multi-clone | 同名 Repo/不同 host、同 branch 不同 repo、多 Worktree、detached HEAD、partial clone |
| monorepo | TypeScript ESM、workspace、缺未 build 声明、tsconfig extends、alias、精确 snapshot、cross-repo |
| diff-large | 100+ 文件、Markdown/TSX/JSON/图片/SVG、大文件、LF/CRLF、慢加载与空版本 |
| forge-fake | 本地模拟 GitHub/GitLab/Bitbucket HTTP，身份、权限、MR/PR/Issue、200+ 分页、Labels、Pipeline、LGTM/Approve、401/403/429/5xx、Watch |
| ai-fake | 确定性模型响应、流式输出、Skill、tool calls、usage、取消、失败、超时、权限 |
| agent-fake | Codex/Claude/OpenCode/Pi/Python 合成 Session/事件，真实隔离 Worktree 修改，重复/乱序/断连 |
| migration-old | 脱敏合成旧 config、Repo aliases、Watch、Review/Chat/Session、Tab/Layout、Saved Prompt、Updater |
| security-negative | 恶意 ZIP/schema/path/HTML/Prompt、superseded revision、越权、死循环/慢 Host call |

Case 必须使用隔离 profile、临时目录、唯一端口及确定 fixture commit；使用真实用户入口，执行后检查 UI、模拟远端 HTTP trace、真实 Git refs/index/tree/file 和持久化状态。只清理本次测试创建的资源；不接触真实私人 Repo、用户凭证或签名 secret，不将公司数据放入 public Actions Artifact。Playwright 使用稳定可访问角色/test-id，不能直接改 Zustand state 或用隐藏按钮伪造成功。

## 4. 首版全产品 Case Catalog

下面每行是必须在基线建立时映射/补齐的 Case，不是声称已经全部实现。P0 核心/数据安全及发布硬门槛；P1 重要/每日回归；P2 性能、组合与每周专项。平台矩阵由 catalog 单独记录；涉及 native 行为必须增加 L3/L4/L5 证据。

### A. Workspace / 应用 / 全局交互

| Case | 级别 | 用户操作和可核验预期 |
|---|---|---|
| GE-APP-001 | P0 | 新 profile 启动、Welcome、打开 Repo、退出重启：无 crash，状态恢复，不重复实例 |
| GE-APP-002 | P0 | 升级旧配置、可选记录缺失/损坏：保留原数据，清楚错误，不自动清空 |
| GE-APP-003 | P1 | horizontal、vertical expanded、compact 切换、拖宽、缩放：布局和偏好持久 |
| GE-APP-004 | P1 | Workspace Tab 打开/切换/关闭/恢复 My Work、Repo/MR、Repositories、Settings、Help：去重、active 跟内容、inactive 无特殊背景 |
| GE-APP-005 | P1 | Hover Popover、My Work queues、快速切换、Pin、Esc：焦点恢复，不误切 Tab |
| GE-APP-006 | P0 | Detached MR/Repo、Move to Main、关闭窗口：原 revision/选区/草稿/Session 保留 |
| GE-APP-007 | P1 | 全部 Light/Dark 主题，逐页视觉断言（My Work、MR/Repo Detail、Repositories 等）、Liquid Glass、reduced motion |
| GE-APP-008 | P1 | 快捷键和 Command Palette，输入框/菜单/代码焦点：最终已配置键位正确、不劫持输入/冲突 |
| GE-APP-009 | P1 | Skeleton/empty/error/retry、慢请求：几何和最终布局一致、不伪造状态、不闪旧数据 |
| GE-APP-010 | P1 | English/中文、窗口宽度、缩放、Help 搜索、文档跳转：可读无裁切、内容同步 |

### B. Repositories / Git / Worktree

| Case | 级别 | 用户操作和可核验预期 |
|---|---|---|
| GE-REP-001 | P0 | Open Repo/Clone 隔离 Git remote，身份、path、branch 正确，失败不留无效 Repo |
| GE-REP-002 | P0 | Auto Scan 父目录、nested repo、main Worktree、选择批量加入：不误扫、误 clone |
| GE-REP-003 | P1 | Folder Grid/List 默认和记忆、搜索输入位置与无额外文本、重启恢复 |
| GE-REP-004 | P1 | Pinned 顶部 collapse group、Pin/Unpin、Expand/Collapse All：不重复、持久、非独立 Tab |
| GE-REP-005 | P1 | Grid 空间方向键、键盘 focus、Enter/Shift+Enter、hover/右键：打开准确 checkout |
| GE-REP-006 | P1 | Copy name/path、alias、默认 Review clone、菜单 IDE/Terminal/Explorer：完整动作及准确目标 |
| GE-REP-007 | P0 | 多 clone 同名 repo、跨 host 和账户、MR 默认 review repo：精确 identity |
| GE-GIT-001 | P0 | Stage/Unstage/Commit、Index/working files/commit SHA 精确验证 |
| GE-GIT-002 | P0 | Fetch/Pull/Push 真实隔离 remote，冲突、离线、失败：refs 正确，不覆写用户未提交内容 |
| GE-GIT-003 | P0 | Checkout/branch switch/dirty/detached：保护未提交变更，取消无写入 |
| GE-GIT-004 | P0 | Stash create/apply/pop、Discard：正确状态及确认，失败不误删 |
| GE-GIT-005 | P1 | History、Tags、Branches、Compare、Blame、搜索/Copy：exact commit/分页 |
| GE-WT-001 | P0 | Create/Open Worktree、同名 branch 不同 repo、切换：真实 Git metadata 对齐 |
| GE-WT-002 | P0 | All Worktrees 查找/排序/打开/Remove clean/dirty：仅 linked，主 workspace 不删，确认预览 |
| GE-WT-003 | P0 | Agent 修改多个文件，Follow Latest、观察开关关闭：每个 Git 确认变化准确显示、不抢焦点 |
| GE-WT-004 | P1 | 活动开始/结束/暂停、重连、时间筛选/刷新：无虚构 Editing now |

### C. My Work、MR/PR、Issues、Activity

| Case | 级别 | 用户操作和可核验预期 |
|---|---|---|
| GE-MY-001 | P0 | GitLab/GitHub 多账户 My/Team/Mentioned/Todos：统一列表、来源、计数/状态正确 |
| GE-MY-002 | P0 | 200+ Repo 分页、同 iid 不同 host：无遗漏重复、显式 partial |
| GE-MY-003 | P1 | Open/Merged/Closed、Author/Label、搜索、Saved Filter：正确语义与状态持久 |
| GE-MY-004 | P0 | My Work Issues 打开正确 Repo Tab/Issue、无 checkout fallback，不自动 clone |
| GE-MY-005 | P0 | Watched MR 独立列表、Add Popup、remove，merged/closed 正确 |
| GE-MY-006 | P0 | MR 剪贴板角色判定：Author/Reviewer/Assignee/非本人/未知/重复/账号与 A/B 竞态；只在资格明确时询问，绝不自动 Watch |
| GE-MY-007 | P1 | 顶栏通知数量/mark read、打开 MR/Repo，静默刷新不重刷全页 |
| GE-MR-001 | P0 | MR 从 My Work、Repo、URL、通知进入：host/repo/iid 正确、Tab 去重 |
| GE-MR-002 | P0 | Conversation Description、作者、分支、reviewers、assignees、labels、pipeline、approval、Copy：数据准确、not unknown-as-success |
| GE-MR-003 | P0 | Draft/Post/Reply/Edit Comment（fake Forge）与确认取消：私有 draft，远端调用一次且目标准确 |
| GE-MR-004 | P0 | Approve/LGTM/Withdraw/Close/Merge：用户 reviewed 与正式审批区分，权限和 revision gate |
| GE-MR-005 | P0 | 新 Commit 静默刷新、当前 Diff 有草稿/选区：精确旧版本或明确 reload/stale，不贴错行 |
| GE-MR-006 | P0 | 唯一/模糊/无匹配 Local Changes：真实 source repo/branch 精确关联，远程 Diff 不被更改 |
| GE-MR-007 | P1 | Conversation 大图/链接/Discussion/折叠/焦点、三布局：正确尺寸和可复制 |
| GE-MR-008 | P1 | Commit/Changes/Review 切换、MR 搜索、独立窗口：保留 context 和 toolbar 功能 |
| GE-MR-009 | P0 | 401/403/429/5xx、断网、切账户、撤销登录：错误/unknown/empty区分，无跨账户数据 |
| GE-MR-010 | P1 | Repo 内 MR/Issue 打开/过滤/新建/分页：模拟服务实际状态一致，写入须确认 |

### D. Diff / 文件预览 / 代码导航

| Case | 级别 | 用户操作和可核验预期 |
|---|---|---|
| GE-DIF-001 | P0 | MR/Repo/Commit Diff 的 add/delete/rename/modify、+/−/hunk/行号 exact revision |
| GE-DIF-002 | P0 | Split/Inline、Diff/Full File、跨所有文件和重启记忆、不可用时合理 fallback |
| GE-DIF-003 | P0 | All Files、递归改动目录计数、默认折叠、筛选、打开定位只展开祖先 |
| GE-DIF-004 | P1 | Files button、Popover、Opened Files、Pin、Resize：filter/selection/scroll 保留，无多余竖线 |
| GE-DIF-005 | P0 | Unchanged file 精确 snapshot 预览、目录定位、无冗余空行 |
| GE-DIF-006 | P0 | Continuous/Single File、多文件慢加载、lazy rendering：视区优先，取消 stale，保持 anchor |
| GE-DIF-007 | P0 | Space/Shift+Space hunk、上下文件、左右历史按最终键位；Markdown Diff 同样支持、输入不抢键 |
| GE-DIF-008 | P0 | Split Diff 左/右与普通代码、Markdown 只读 caret、选择/Copy、Unicode/CRLF（不能编辑） |
| GE-DIF-009 | P0 | Markdown Raw/New/Old/Diff 默认及选择记忆、hydrate 异步位置稳定 |
| GE-DIF-010 | P1 | PNG/SVG/其它类型/大文件/编码异常，安全 preview、Raw fallback、提示 |
| GE-DIF-011 | P0 | Cmd/Ctrl hover 下划线、same-file/local-var/this/Monorepo Definition：精确 symbol/位置，松键消失 |
| GE-DIF-012 | P0 | Find References/Peek、unchanged/cross-repo 版本：准确 commit 或明确 partial/unsupported |
| GE-DIF-013 | P0 | file edge gesture：惯性/coasting 不切；重新推动仅一次、反向取消；物理 Mac 另验 |
| GE-DIF-014 | P1 | Quick Open、全 MR 搜索、Copy path、syntax/options、跳转/回退：目标正确 |
| GE-DIF-015 | P1 | 100+ 文件、大 Full File 连续滚动：bounded DOM/read 请求、不全量 render |

### E. AI、Agent、Review、集成

| Case | 级别 | 用户操作和可核验预期 |
|---|---|---|
| GE-AI-001 | P0 | Review Quick Run 用户 Skill/最近 Skill/无 Skill 的 MR Prompt，一键运行且显示真实来源 |
| GE-AI-002 | P0 | Review progress/流式/取消/失败/结果、切 Tab/重启：真实状态、历史、partial、stale |
| GE-AI-003 | P0 | Finding severity/evidence/side/path/line、recheck/Open Session：精确 anchor、真实原会话 |
| GE-AI-004 | P0 | Review draft→Post Comment：默认私有、用户确认后向正确 MR 发送一次 |
| GE-AI-005 | P0 | Chat 当前 MR/Repo/file/selection context、Skill/slash：受控数据、exact revision |
| GE-AI-006 | P0 | Chat send/补充消息/Copy/取消/恢复：实际 session、先后次序及 queued/steer/unsupported 明确 |
| GE-AG-001 | P0 | Codex/Claude session discovery、Hook、隔离真实 Worktree 修改、Open Session |
| GE-AG-002 | P0 | 多 Agent 同 repo/branch/多 worktree、重复/丢失/乱序/断连事件：准确认领、去重/resync |
| GE-AG-003 | P0 | 原 Session 发 Review Comment/Followup：明确目标确认、失败不创建新 session，不重复 |
| GE-AG-004 | P1 | Token、Main/SubAgent、费用：真实 usage 与估算/unknown 区分、重试不重复计数 |
| GE-AG-005 | P1 | Tray/Repositories 活动、时间过滤、状态更新、多窗口：单一状态、不重复通知 |
| GE-AG-006 | P0 | 插件平台新增 OpenCode、Pi、Python Adapter 对照 Codex：统一体验、能力不足明确降级、不改 Core |
| GE-INT-001 | P0 | Jira link/hover/字段、不同 host/account、未授权失败；不误发送敏感信息 |
| GE-INT-002 | P0 | Chrome/Edge extension→GitEverything：授权 URL 自动前台打开 exact MR；拒绝未允许 host |
| GE-INT-003 | P1 | Tools/Scripts/Research/Terminal/Automation：用户确认命令/范围与实际结果、无隐式写入 |
| GE-INT-004 | P1 | Security Findings、Code TODO、Pipeline、CI Artifacts：来源、状态、分页、partial/error 真实 |

### F. 系统、原生、升级、数据、性能、安全

| Case | 级别 | 用户操作和可核验预期 |
|---|---|---|
| GE-NAT-001 | P0 | macOS Finder / Windows Explorer Open in GitEverything 实际菜单、准确目录、卸载自己的入口 |
| GE-NAT-002 | P0 | Tray macOS 向下、Windows 向上；active Worktrees first、独立时间筛选、点击精确定位 |
| GE-NAT-003 | P1 | 休眠/唤醒、前后台、离线恢复：准确状态、无高频轮询或重复 Session |
| GE-NAT-004 | P0 | 三平台实际安装、启动、升级、卸载，签名、版本、旧配置数据均核对 |
| GE-NAT-005 | P0 | Updater 无更新/更新/下载失败/取消/错误签名：拒绝错签、保留原版、manifest 一致 |
| GE-NAT-006 | P0 | 旧 Config 迁移、回滚、并发窗口：保留 Repo/Review/Watch/Session/Tab/Pref、不重复写入 |
| GE-NAT-007 | P1 | 日志导出、保留策略、敏感值：范围准确、无 token/private payload |
| GE-NAT-008 | P1 | Native 读屏（VoiceOver/NVDA/Orca）、窗口/dialog、键盘/zoom：正确焦点、可读标签 |
| GE-SEC-001 | P0 | 路径 traversal/symlink、跨账号/repo/host、stale revision、恶意 MR/Repo 文本：拒绝越权、不动数据 |
| GE-SEC-002 | P0 | 未许可网络目的地、secret、日志与 Artifact：无泄漏、误动作被拒绝 |
| GE-SEC-003 | P0 | 插件平台：恶意 ZIP/Manifest/签名/越权/死循环/慢 Host operation/disable 后晚结果：独立超时、取消、Core 不受影响 |
| GE-PERF-001 | P1 | cold start、idle、100+ repos/文件：同机 P50/P95/CPU/RSS 比对、无超预算退化 |
| GE-PERF-002 | P1 | 多窗口/MR/Repo/Agent 并发、可视区滚动：不重复运行/泄漏、不显示 stale 响应 |

**全模块查漏**：accounts、actions、activity、agent-progress、app-menu、automations、branch-rules、code-todos、commit、compare、conversations、diff、discussions、errors、explore、help、history、hooks、issues、mywork、notifications、plan、projects、pulls、repo-settings、repo-windows、repository、research、review-windows、scripts、security-findings、sessions、settings、shortcuts、tags、terminal、updates、welcome。对应实际代码目录逐个审查 route、用户操作和状态，区分未启用/实验能力；例如 branch-rules、explore、projects、plan 的真实可用入口需要补专用 Case，不能因目录存在假定已覆盖。0 个未分类的可见功能是基线准入条件。

## 5. Case 管理、维护机制与 PR 质量 Gate

仓库建议结构（可复用既有 test 目录，不强求重建）：

    test/e2e/catalog/cases.yml       # 单一机器可读 Case catalog
    test/e2e/fixtures/               # synthetic forge / agent / git repos
    test/e2e/{contract,web,native,package,migration,parity,visual}/
    test/e2e/helpers/
    docs/quality/E2E-MASTER-TEST-PLAN.md
    docs/quality/baseline/manifest.json
    docs/quality/manual-acceptance.md
    docs/quality/known-issues.md
    .github/workflows/{e2e-pr,e2e-regression,e2e-reusable,e2e-schedule-audit}.yml

Case schema 示例：

    id: GE-MR-006
    title: Associate MR with its Local Changes Worktree
    area: mr
    priority: P0
    owner: mr-review
    source_issue: '#317'
    tags: [core, MR, worktree]
    platforms: [linux, windows, macos]
    levels: [contract, renderer-e2e, native]
    fixture: multi-clone@v1
    preconditions: [verified source identity, unique worktree]
    steps: [Open MR, Select Changes, Open Local Changes, Open file]
    expected: [exact Worktree files, remote snapshot unchanged, no implicit mutation]
    automation:
      contract: test/e2e/contract/mr-worktree.spec.ts
      renderer: test/e2e/web/mr-worktree.spec.ts
      native: test/e2e/native/mr-worktree.spec.ts
    state: planned  # verified 必须有实际证据

开发每个新功能/修复的 PR 必须：
1. Issue 描述清楚可用情景、失败/权限/竞态、实际入口，ID 对应已有 Case 或新增 Case。
2. 新用户可见功能至少一条真实 UI E2E；核心/权限/数据操作有 contract negative 与真实 state；新 UI 提供浅/深色实际 renderer 截图；native 变化须相应原生 Case。
3. 已有缺陷 fix 必须有失败可复现的 regression Case，保留修复前后证据；不能通过修改断言或删除原 Case 过关。
4. Catalog 是唯一测试登记来源；新增 Case 写 owner/fixtures/预期、运行 profile。提供 lint-e2e-catalog guard 检查唯一 ID、路径、runner discovery、必要 coverage、PR 关联、未实现/孤儿/skip。
5. 仅在用户明确有意改变产品行为时更新 expectation/golden，并记录改变范围与截图；不能批量重生成 baseline 掩盖其他 regression。
6. 所有测试使用同一 team convention 与固定 data；新插件将 provider capability、UI、权限、安全、迁移列为 Case；每 PR 保持相应原有 CI。
7. Case status: planned/implemented/verified/failing/flaky/blocked/quarantined/retired。每个 OS/engine/theme 有独立实际结果。退役需关联功能移除，不复用 ID；临时例外必须有 owner、Issue、风险/复验期限。P0 不可静默 quarantine。

测试报告不是只计总 case 数，而是按 feature×OS×层×布局/主题矩阵，覆盖率分子为实际通过、分母为应执行 Case。每周审查覆盖缺口、flaky、慢测试和长期阻塞。功能 新增→case 注册→test→merge→daily/weekly 回归→正式版验证。Catalog 和此 Markdown 自动一致性校验，Help/README/design.md/双语手册/实际截图一起更新。

## 6. GitHub Actions：实时 PR + 每日/每周持续回归

| Workflow | Trigger / 时段 | 内容 | Gate |
|---|---|---|---|
| e2e-pr | pull_request，支持 merge_group 时同时启用 | P0 smoke、变更影响域 E2E/Contract；Core/插件 Refactor PR 必须 full profile，保留现有 CI | required aggregate |
| e2e-regression daily | master 每日 02:17 北京（18:17 UTC） | 全量 L1/L2、全部 P0/P1、Light/Dark 三布局、三 OS native P0 smoke、迁移与安全 | nightly health + release gate |
| e2e-regression weekly | 周日 03:47 北京（周六 19:47 UTC） | L1–L4 全量、所有支持 OS/架构/主题、P2/性能/可访问性/包安装、必要物理验收 | weekly report |
| e2e-manual | workflow_dispatch | 选择允许的 exact source SHA、profile 或 Case tag；记录复验原因 | 可随时重跑 |
| e2e-schedule-audit | daily due 后约 2h + PR/Push | 记录实际预期 run 是否存在/异常状态/超时；不得无 run 当 success，明确补跑 | 健康检查 |
| release-candidate | 现有 signed-release workflow 的预发布 Gate 或 exact-SHA valid run reuse | planner 选中的精确 commit；全量 required 测试、三平台、必要 physical case，验证证据与 source SHA | 不修改既有四小时签名发版规则 |

GitHub 官方说明 cron 在高负载时可能延迟甚至丢失，默认分支缺 workflow 文件也不能运行，公开仓库长期不活跃会停用。故选择非整点，保留 manual dispatch 并核验实际 run。独立 Actions audit + PR/Push 查最近状态；首次部署（#343，2026-12-26 13:21:19 UTC）之前的预期时段标记 not-due，而非 missing 或 passed；首个有效时段超过宽限期后仍无实际 Run 必须报错；如果 Actions 整体不触发，内部 audit 无法保证及时报警，因此发布前必须再次核对近期证据，漏跑需明确补跑，不能默认为绿。[GitHub schedule 事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。

建议 YAML 入口（实现示意，不是已经部署的代码）：

    name: E2E Regression
    on:
      schedule:
        - cron: '17 18 * * *'   # BJT daily 02:17
        - cron: '47 19 * * 6'   # BJT Sunday 03:47
      workflow_dispatch:
        inputs:
          profile:
            type: choice
            required: true
            default: daily
            options: [daily, weekly, refactor-baseline]
          source_sha:
            type: string
            required: false
    permissions:
      contents: read
      actions: read
    concurrency:
      group: git-everything-e2e-regression
      cancel-in-progress: false
    jobs:
      # plan: resolve/validate permitted exact source_sha; emit profile,
      # expected cases and expected platform matrix
      # run: reuse e2e-reusable; production bundle/test-only native build,
      # isolated fixture; upload trace/JUnit/screenshots/report
      # verify: if always; verify all expected jobs & case IDs; fail missing,
      # skipped, cancelled, failing, unresolved flaky, stale evidence
      # summary: link artifacts and discrepancy list

开发时补全实际 steps、固定 Node/pnpm/Rust/Tauri/WebView 版本与 Action SHA、native runner dependency 并验证真实 workflow；不存在的 runner 不得标为已部署。复用现有 repo scripts，新增建议命令 pnpm e2e:catalog / smoke / full / native / parity / report（实施后实际存在才可调用）。通过 shard/matrix 缩短 PR 与 nightly 时间；执行 profile 由可信 plan 生成，不允许插件/PR 随意禁用测试。

安全：不可信 PR 只用 pull_request 最小 permissions；不在 pull_request_target 中执行不可信 PR 代码或注入 production tokens/签名 keys。self-hosted 物理设备必须专用隔离 test runner、有授权、采用干净镜像，不能把用户个人日常电脑交给未审查 PR。自动化使用测试凭据/本地模拟，禁止在真实 MR/仓库上执行 Merge/Delete/Push 测试。所有 test-only bridge 和 fixtures 均不得进入生产包。

## 7. Test Report 与可核验运行证据

- 每次记录 run id、source SHA/tree、fixture commit、Case catalog digest、OS/架构/WebView/font/toolchain、profile、时间、预计 job 与 Case IDs。
- 汇总 actual pass/fail/flaky/skip/blocked/missing；按 feature×platform×layer×theme/layout 分组，包含首个失败、trace 链接、delta、耗时、覆盖率和异常说明。
- Artifact 保存 JUnit/JSON/HTML、失败截图与 expected/actual/diff、sanitized trace、server/Git assert、native smoke 证据。成功报告建议 14–30 天，失败/重大基线 30–90 天（服从 Repository 策略）；关键基线 SHA/hash/case catalog 放 Git，不能依赖过期 Artifact。参考 [Workflow artifacts](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts)。
- 首次失败保留证据，仅允许诊断性重试，首次 fail 后 retry pass 判定 flaky，不当作正常绿。P0 flaky/skip/blocked/missing 禁止自动合并/发版。P1 exception 必有明确 issue、owner、到期复验，实际报告仍标非 pass。
- 以 GitHub run conclusion + 各 Case expected report 双重校验。aggregate 无论上游成功/取消/skipped 均执行，检查实际报告数量和 SHA，而非单个 job green。
- Visual baseline 固定 OS/renderer/version/viewport/font/DPR，比较相同环境；人工审查 intentional delta，只更新受影响 case，不全量 regenerate。参考 [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots) 与 [Trace Viewer](https://playwright.dev/docs/trace-viewer)。

## 8. 插件化 Refactor START GATE（现有功能零退化目标）

必须先完成：
- [ ] 以真实已合并的完整 #340 后 master/release 冻结基准，生成 manifest、包/测试证据索引。
- [ ] 逐 Case 映射旧有测试，补齐所有现有 P0、P1 的明确入口与期望，0 个未分类的可见功能；任何未测物理场景有清楚证据计划。
- [ ] daily/weekly/pr workflow 落地并各实际跑出首轮报告；需要全部平台能力与可复现证据。
- [ ] 获得基准所有 required E2E 及原有单元和 Rust/CI 全部绿，覆盖缺口和 native physical 验收已处理；未知风险没有假装通过。
- [ ] 同机记录 cold/idle、P95、memory、100+ file 滚动、active Worktree latency。定义预算并验证不因 runner 噪声无效。
- [ ] 旧配置升级/原有 Session/Review 保留、旧路径 rollback 演练通过。

在独立 Worktree/分支做重构；默认旧 Core 行为，新增 Adapter 时接入同一测试合约。在相同隔离 fixture 和固定 revision 上 Legacy vs New 跑同一套行为，比较 UI、exact API result、Git index/refs、持久化、事件、权限、错误、性能、视觉截图。只在用户批准的明确行为变化时调整 oracle。对写操作、AI 请求、审批、评论或进程执行**不得真实 shadow 双执行**；用隔离 fixture 或 dry-run 比较预期 action/target，实际有副作用操作只执行一次。feature flag 仅内部迁移保护，新能力完整验收后一次切换正式发行；旧版可恢复，基础 Core 不依赖第三方插件存活。

插件新增特有负测：签名与旧版/撤销、registry/version/provider conflict、permission scope、WASM guest 无限循环独立于允许的 host API stall、Native Adapter 超时与权限真实验证、取消/disable 后 late result 丢弃、所有窗口不重复 activation、插件崩溃 Raw Diff/Core 仍可操作、迁移后原用户配置和已保存 Review/Agent Session 不丢、第三方 GitHub/npm/local 安装不执行不可信脚本。

**最终交付准入：** 复用同一整套长期 E2E 计划；所有新增插件和现有功能经过真实入口、全量回归、完整 CI、跨平台 native、升级/回滚、物理必要验证和性能对照，才发布完整插件平台。从第一项新功能开始，每次开发持续维护这套规范，而不是项目结束时再补。


### Windows hosted native driver evidence (2026-12-26)

- #346 的首次真实 Windows Actions（run 51953948439）成功编译原生应用，但启动 WebDriver session 失败（DevToolsActivePort 不存在，0 个 native 子断言通过）；这一日志不能单独证明产品启动故障。上游 [Wry #1782](https://github.com/tauri-apps/wry/issues/1782) 与 [runner-images #14738](https://github.com/actions/runner-images/issues/14738) 记录了相似 WebView2 自动化限制。
- 另建不带签名、独立标识及测试 profile 的临时 Git Worktree，采用 [Tauri 官方支持的嵌入式 W3C WebDriver](https://tauri.app/develop/tests/webdriver/)，仅注入固定版本的 WebDriver crate、注册点及 ACL manifest；验证旧依赖身份不被替换，记录 exact SHA、差异、依赖及测试二进制摘要，原产品 checkout 不可被改动。验证测试服务器仅在 fixture app 的本机 loopback 监听。
- 不降级系统 WebView2，不修改系统安全策略，不把调试服务器、Mock 功能或其权限带入实际发布包。即使真实 GUI + Git index 子断言通过，也仅属于 instrumented native subcheck，不能替代正式签名安装包/真实设备回归。


- 第二次 Windows 托管验证（run 51957450756）证实嵌入式驱动与固定依赖能正常编译；但 app 启动时 HTTP plugin 初始化报 unknown path（exit 101），仍未获得 native 子断言通过证据。测试运行器改用 Tauri 自带的专用 appDirectoriesOverride，保留 Windows 原 Known Folder 环境；从实际 Path API 读回隔离路径再继续。没有改动正式产品或系统目录设置。
- 同次 Linux 托管测试发现 GTK Home 过渡动画使 OCR 文件夹行坐标在两帧间移动约 19px，旧坐标点击到标题；修复为验证文字和窗口几何坐标稳定后才操作，并保留实际 breadcrumb 与 Git 元数据断言。

- Windows run 51960635399 已真实启动 WebView2 并验证隔离 appData（GE-APP-001 partial passed）。实际失败截图明确显示系统 Open repository 文件夹选择器已经打开，但 UI Automation desktop-root Children 探测未找到窗口；这不是产品未打开 picker 的证据。改为按已证明 loopback server 对应的精确原生进程 PID/可执行文件、可见 HWND、对话框 class 与标题筛选，然后从该 HWND 获取真实 UIA 控件。仍验证实际输入的 fixture 路径、对话框关闭以及真实 checkout/index/HEAD；保留窗口与控件诊断。Linux 同一 run 的实际 GTK picker 和 Git 子断言已经通过。Windows picker 尚须下一次实际运行证明。

- Windows run 51962913713 的真实文件选择器 HWND 和进程已正确识别；实际控件日志显示 Folder 的原生 Edit HWND（UIA 1152 被报告为 Pane）、Select Folder 的原生 Button HWND（UIA 1 同样被报告为 Pane）。UIA 类型过滤导致等待输入框失败；不计为完整 picker/checkout 通过。测试改为选择唯一、真实、可见启用、同进程且属于同一验证对话框的 native Edit ID 1152 和 Button ID 1；通过有超时的真实 Windows 控件消息输入并核对 exact fixture 路径，然后触发原生按钮，仍须真实窗口关闭、正确 checkout/Changes、真实 index/HEAD/工作文件一致。保留截图及真实控件诊断，未改产品、系统安全或实际用户数据。


### macOS hosted native smoke scope

使用相同固定版本且独立 Worktree 内的嵌入式 WebDriver。两次真实启动：第一次验证空 profile（实际 appData 路径须等于隔离目录），第二次仅写入合成 checkout 的已保存 recentRepos 条目，再在实际 Repositories 页面点击该条目、查看 Changes、Stage/Unstage 并分别验证真实 Git index、HEAD 和 working file。两次分别保存 WKWebView 截图、原生运行结果、架构、源代码/构建摘要。此路径未执行原生文件选择器；禁止改变 TCC/Accessibility 设置来取得“通过”。仍需真实原生 picker、签名 DMG 安装、物理 Trackpad 及完整 Case 证据；这些子断言不填充完整 matrix cell。

### Contract coverage expansion (85 existing Cases, partial only)

新增 19 个具名子断言，覆盖剩余 5 个现有 Case：GE-AG-004 仅验证已记录的 Agent cost 计入与未知/历史均值估算，不声称存在 Main/SubAgent token 或 retry 去重统计；GE-NAT-001 仅验证 shell 路径交接（mock bridge），不代表 Finder/Explorer 实际菜单安装或卸载；GE-NAT-003 验证睡眠时钟跳跃、恢复/离线与重复触发的 updater 合约，不代表真实 OS 休眠或 Agent Session 重连；GE-NAT-004 验证更新候选、签名限制及显式下载授权的 UI 合约，不等同真实安装、升级、卸载；GE-PERF-001 验证 320 Worktree 分批和 101 文件懒渲染，不等同 cold start、CPU/RSS、性能预算或真实帧率。现在 85/85 现有 Case 都有至少一项具名 contract 子断言（345 个）；两个未来插件 Case 尚未开始，所有完整 matrix cell 继续按独立实测证据判定。不得通过复用这些子断言降低完整 Case 的验收要求。

### Separate PR audit contracts from live schedule health

修复 E2E 缺口的 PR 必须通过独立的 `verify-audit-contract`（真实执行审计 evaluator 单测、包括 missing/late/pending/failed、错误来源和重复运行的边界），但不会因之前一次 nightly 失败而陷入无法合并修复的死锁。实际 `verify-actual-runs` 继续在 master push、独立 05:53 审计 cron 和手动触发审计中严格检查真实 daily/weekly schedule 记录；missing、late、pending、failed、API 不可用仍然 fail。PR 未执行实际审计不等于通过；手动启动 E2E 不算 schedule。任何历史失败仍是失败，完整 E2E readiness 与 refactor START GATE 继续要求真实成功调度、完整 exact-source Case 矩阵及签名版本证据。这仅分离两种不同证据、没有降低准入要求。

### Explicit renderer subcheck evidence

现有 Chromium desktop fixture 在真实断言完成点输出 10 个 Case 的 39 个具名 variant 子断言（Watched 添加/筛选/删除与 clipboard 部分角色、Issue 精确路由、Grid/List/Pin/方向键及 hover、队列 popover、Tab 内容宽度、Mentioned Me 布局及加载稳定性）。注册表固定 Case、测试 suite、check 和 variant；自动校验缺失、重复、未知、错误 suite、格式错误或 suite 未通过均失败。每次 runner 生成独立 `renderer-case-evidence.json`，记录 exact SHA/tree/run ID、fixture service boundary 与实际结果；不是从普通日志或整个 suite 绿色推断单 Case 通过。仍只为 partial subcheck，不能填完整 matrix cell，也不代替 native/physical 或真实 Forge 请求。

### Native Commit journey

三平台原生 Stage/Unstage 测试后增加真实 Commit 入口：仅允许独立 `FixtureCheckout`、无 remote、原 HEAD/index/branch 与预期完全相符。通过真实 UI 再次 Stage、展开 Commit form、WebDriver 输入 title 并点击准确 Commit 按钮。独立 Git 校验只新增一个精确 parent 的 commit、message/tree/文件内容与 staging 一致、HEAD/ref/index 正确、working file 未被改动、最终 GUI Changes 清空；保留 Commit draft/完成截图和准确 SHA。禁止通过 CLI commit 或模拟 IPC 代替。现为测试实现，需 Linux/Windows/macOS 真实复验才能授予 GE-GIT-001 对应的完整 Case 证据。

### 0.15.111 verified Windows and Linux smoke (23:36)

#346 已通过全部六个对应 CI workflow，合并到 master `d26c6c55a0d1fffbf11e9a93f26aff226e55f076`，与已测 merge ref `0f019ea5843c04eb203205b6788d35cd2b7822cc` 精确 tree 一致且仅有测试/文档变化。真实 Windows WebView2 和 Linux WebKit 各 4/4 原生子断言通过：fresh profile、原生 picker 打开准确 checkout、Stage/Unstage 的独立真实 Git index/HEAD 检验。Windows 实际控件日志确认 Edit ID 1152、Select Folder ID 1，截图与 artifact SHA 均核验。5682/5682 Vitest、80/326 具名 partial contract、五个 renderer suite 通过。更新 baseline manifest 的精确 proof index。没有声称所有 Case、macOS、正式安装包及物理设备通过；#342 继续保持开放。E2E 环境明确将 VITE_POSTHOG_KEY/HOST 置空，避免测试构建访问生产 analytics（不是对用户设置或产品版本的更改）。

- #347 macOS hosted ARM64 `macos-26` job 在同一 exact CI run 51969701625 两次尝试 (160681547645、160690647979) 均在未实际执行任何 step 前取消，没有日志或运行证据；这不是产品运行失败，原因尚未确认。改用已在正式发布流程实际运行过、GitHub 官方支持的 `macos-26-intel`，真实记录架构与 WKWebView 证据。Intel 测试不能代替真实 ARM64 或物理设备验证，ARM64 仍需补齐。其余 Linux/Windows native Commit、Contract 及 Renderer 结果实际通过；新 exact head 重新验证。

- #347 Intel attempt 2（run 51974976419/job 160719378712）实际构建失败，Rust E0308：`tauri::generate_context!()` 对测试 JSON 中的 dataStoreIdentifier 生成 Vec<u8>，但 pinned tauri-utils 2.10.1 的 WindowConfig 需要 `[u8; 16]`。Artifact 17926130558 为构建失败诊断（0 native checks），并非产品缺陷或通过。修复只作用于测试 overlay：删除错误生成宏的 JSON 字段，构建/启动使用同一个随机 16 字节值，通过现有 `context.config_mut()` 在创建窗口之前以固定数组赋值，启动前校验唯一 main Window、无旧数据标识；两次实际启动均强制记录相同测试标识，再验证实际隔离 profile 及全部原有 GUI/Git 断言。保留私有 app identifier、原依赖、loopback driver 与测试边界，不改变正式产品；没有降低任何测试要求。

### Published package runtime and upgrade-profile proof

固定正式 0.15.110 → 0.15.111 的 tag、commit、安装包/签名/BUILD.json/updater manifest byte size 与 SHA256（实际公开 GitHub Release metadata，0.15.111 与已验证发布 manifest 完全一致）。下载只允许 canonical GitHub HTTPS asset 跳转，逐字节长度/摘要、BUILD 内的 commit/version/文件摘要不一致即失败，不执行污染的包；这不是重新执行 updater 签名算法的证据。Linux 使用全新 Fedora 44 容器（记录实际 image、OS/arch），获取依赖后用 `--network none` 启动原封不动的两个已发布 AppImage payload（AppImage extract + AppRun，宿主无 FUSE）；真实原生窗口/PID/WebKit process、持续运行、EGL 错误检测、操作实际 Repositories 并 OCR 验证合成旧资料可见，保留真实截图和精确报告。复用一次合成 profile，确认新旧版本均保留 repo 与 analytics opt-out。测试仅针对 disposable 容器，绝不触及用户本机或远端数据。不是实际 updater、FUSE、全部旧数据类型或物理设备完整 Case 证据。Windows/macOS 安装/升级/卸载、实际 updater 签名拒绝及完整数据迁移仍需独立真机/hosted 验证。

Windows/macOS package 测试接续同一 immutable release pins：Windows 仅在确认没有已装 app、真实 profile 与 shell verb 的 GitHub-hosted disposable runner，执行真实 NSIS 旧版静默安装、同目录升级、实际 native WebView2 启动与正常关闭、核对安装 binary 版本、实际 Explorer verb registry 指向准确路径、旧版真实 shell checkout 写入并在新版保留、执行实际 uninstall 后确认 binary/verb 移除。不是实体 Windows Explorer 菜单操作/完整 updater 验证。macOS 仅在干净 hosted runner 将两个真实 DMG 只读挂载、copy/replace 私有 .app bundle，核对 Info.plist 版本和 bundle codesign integrity（不等同 Gatekeeper/notarization）、启动实际 executable、核对其真实可见 native window owner 并截图、保留合成旧资料与最后移除 bundle。绝不操作 TCC、移除 quarantine 或真实用户数据。三个 package 测试都加入 regression/readiness；只有真实运行通过才赋予相应部分证据。

### Real Worktree create/open and dirty removal confirmation

三平台实际 Commit 完成后，在已验证的独立 FixtureCheckout、无 remote、main clean/index/HEAD 固定的条件下，通过真实 Worktrees New worktree 对话框填写 branch/base/path，创建仅位于临时根目录下的 FixtureLinked；独立只读 Git 元数据确认两个 checkout、linked branch/HEAD/状态及主 checkout 不变。实际点击该精确路径的 Open worktree 按钮，核对选中的是 checkout identity 对应的 Repo Tab。仅在此新建测试目录中生成合成 untracked 文件，回到主 checkout，实际 Remove dialog 必须列出该文件；Cancel 保留数据后再打开并明确确认 Force remove，核对只删除临时 linked checkout、保留 branch 和主 checkout HEAD/index/content，保存真实截图。无 CLI 删除代替；不能操作真实用户 worktree。测试实现尚需三平台真实 CI 验证。GE-WT-001/002 的其他 Case 场景仍独立验收。

### Full Case admission: from subchecks to verified matrix cells

不允许仅填 Case `passed`、source SHA 与 run URL 就算覆盖。已实现首个严格完整 Case/layer admission 合约：GE-GIT-001 native 的 Stage（实际 exact index、HEAD、working file、branch 不变）、Unstage（实际 index 恢复、HEAD、working file、branch 不变）、Commit（实际唯一 commit、准确 parent/message/tree/file，clean working/index，原 branch 不变、无 remote）都须在同一真实成功的原生 job 内具备明确证据。Mac 必须 seeded phase；Windows/Mac 的 test instrumentation 需证明依赖身份和实际源不变。旧 partial 结果不补造字段，因此仍不登记 full Case。普通新功能 PR 原生测试照常运行并记录实际 source relation，不能因冻结 baseline 不同而拒绝测试；只有此 baseline 的完整 Case admission 要求 product-equivalent。

完整证据使用原始报告文本与 SHA256、真实 artifact archive SHA、actual run/job/attempt ID/source SHA/tested tree/landed SHA，独立核对已发布 baseline tree 和最终合并 tree 的 test-only delta；保留实际测试 SHA，不把发布 SHA 冒充运行 SHA。新增或变更的 admission 在 PR CI 使用只读 Actions API 下载真实 artifact，验证 job/run 成功、归属、触发类型、exact tested commit 与 tree、artifact digest 和原始报告字节，失败/过期/错误 artifact 不可获得新覆盖分。已合并的经过真实校验的证据可长期保留（不会因 GitHub artifact retention 到期丢失）。暂时只允许 GE-GIT-001 native 通过这种合约，其他 Case 必须补齐专属核验后才可登记。所有 288 个 required cell 当前仍未完整验收；仅增加 admission 机制和测试断言，不能开启插件重构。

### Explicit MR/Repo Diff and Markdown renderer journey expansion

新增 44 个具名 Chromium fixture variant 子断言（总计 83、20 个现有 Case）。实际 MR 的 Single File synthetic WheelEvent fling/armed/reversal（不声称物理 Trackpad）、All Files 改动目录计数、unchanged file preview/close、保留真实 File Tree hover/pin、加载 skeleton 无伪造状态及 toolbar 稳定；现有真实 100+ 文件连续视区 CDP wheel、4x CPU 慢 hydration/锚点、bounded DOM/比较请求、Full File 全局偏好/reload、Markdown Diff 默认/慢树定位、Space 变化导航和两侧只读 caret/select 断言都在完成点登记真实变体。额外独立 Markdown 流程清除仅 synthetic 浏览器的初始偏好，真实打开 README，确认默认 Diff、Raw 双侧文本、New/Old 各自准确 synthetic rev 内容、Old 跨实际 reload 保留、切回 Diff；与之前慢渲染测试分开，防止切换模式影响旧断言。实际新 marker 和新四模式流程均待 GitHub Chromium CI，仍只计 partial renderer subcheck，非完整 Case 或 native/physical 证据。

- Repository renderer 进一步将既有真实 Chromium 行为中的 35 个 variant 登记为独立具名证据：三个布局的 Liquid Glass tabs、嵌套 select 与 Escape/pointer release、四种 Repo 页面宽度、Worktree 自动分页、全局 Activity、白色工作区主题、Loading 及 Detached frame/Move to Main。仅在各原有真实断言结束后发出 marker；缺失、重复、suite 失败皆不计通过。当前登记共 118 variants / 24 Cases；不是完整 Case 或原生窗口迁移证据，需实际 hosted CI 运行。

- GE-DIF-009 的 renderer 层新增独立完整 Case 准入合约：三个布局各要求默认 Markdown Diff + 慢加载树定位、Raw/New/Old/Diff 精确文本 + reload 记忆两项真实完整 journey，共 6 个唯一成功 marker。新准入必须独立下载实际 renderer Artifact，核对 source/landed tree、report hash、真实 job/run、preferences 原始日志的完整唯一 marker 集及实际 browser suite conclusion；缺失、重复、错源、伪造或失败均拒绝。只覆盖此 Case 的 renderer 层，Contract 和其他所有 Case 仍须独立准入；没有提前记入任何通过结果。

- GE-DIF-009 Contract 独立准入合约补齐：真实 preference Hook 的四个模式逐一保存并重新挂载恢复；两个 exact revision 异步读取先完成 New 时比较仍等待，Old 完成后才显示真实两侧差异；保留原有失败重试、rename 与可用侧 fallback。两份真实组件测试本地 12/12 通过，7/7 注册具名断言匹配实际 Vitest JSON。正式准入仍必须是 exact product-equivalent hosted 全量 Vitest 的 7 个实际通过条目，核验原始 report digest、真实 GitHub job/源代码和 archive；与 renderer 独立，不以本地 synthetic 验证器代替正式证据，当前不增加已通过矩阵单元。

- #347 已于 2026-12-26 18:21:21 UTC 合并，exact tree e3718b7ffeeb281cf36a7fa4cfc6983ab353b8e5，六项 CI 全过。macOS Intel 26.7.3（x86_64）实际 fresh WKWebView 启动与第二次 seeded checkout、Stage/Unstage/Commit 5 个 partial checks 通过；两个启动日志均核对独立随机 identifier，真实 Commit 完成截图显示 working tree clean 和实际提交 toast。Windows/Linux 同 run 五项 partial 各通过，5,685/5,685 Vitest、345 named contract 和 39 个真实 renderer variants 均通过。未声称 macOS native folder picker、ARM64、物理或完整 Case 测试；实际证据摘要见 manifest。

- #348 首轮 run 51989521119 实际发现测试边界问题：Linux AppImage 0.15.110 真实原生窗口、WebKit 与 Repositories 已打开，失败 Artifact 17927979459 的截图清楚显示 FixtureRepo，但原始 OCR 误为 FirtureRepo；用同一截图 300% 像素缩放后实际 Tesseract 识别出精确名称。保留原截图和放大 OCR 图及严格匹配，重新跑两版本，不放宽为模糊匹配。Windows Artifact 17928825342 已证明两版本 NSIS 安装、在位升级、WebView2 及旧 profile 保留，但调用卸载器返回立即检查仍见 executable，可能是 NSIS 临时子进程尚未结束，原因待复验。增加 60 秒有界等待真实 binary/registry verb 自行消失、保留最终状态，不由测试删除冒充成功。Renderer 失败明确发生在新独立 Markdown journey 的 README active-flow 定位：上一轮恢复 Single 模式，必须通过真实 Continuous 控件切换后才能断言 active card；保留完整四模式/重载断言，并增加失败截图及当前路径/状态诊断。首轮未通过者均不计 complete Case。
- 同一 run 的 Linux 原生真实 Worktree 7/7 partial（创建、打开精确 checkout、dirty 确认取消保留、明确删除且保留 main HEAD/index/branch），Mac Intel 两版发布 DMG 实际启动/替换/移除及旧 synthetic profile 保留 2/2 partial，分别由 Artifact 17927609181、17928530531 验证；完整 CI 与正式 Case 准入仍待最新 exact revision。

- 同一轮 Windows native job 160744261984 真实 7/7 partial 通过，Artifact 17929186155 下载核对 SHA256 `3b834c5b393b95aa0c757cd756ca6339757c60f9883f488d168d1b0a8b7565fd`，报告 exact source `4a60d9541e2eee6e745f9634705f79ed1ad9d051`、tree `05ea9122ceaea137b2160465cbc4aad4f4016654`。实际 Commit `6c7e16e055121c59751bcf1fb062a51c2ff1c0c2` → `b270aa31ef2677fd941c1d84213975b7a16eb244`，staged tree `942bfc1855f0a2bfe7e278d7756d7149da45057d`；实际创建 branch e2e-native-linked，打开准确 checkout，取消移除保留 dirty file，明确 force remove 只移除 linked checkout、main HEAD/index 和 branch 保留。仍是 test-instrumented native 子断言，不是已发布包或完整 Case。Frontend checks job 160744261328 同样在真实 README mode controls 定位超时，确认使用同一修正，保留所有其它 geometry assertions。

- 同轮 macOS native job 160744262265 实际 WKWebView test step 和 artifact 上传均成功，Artifact 17930530574 实际下载 SHA256 `9857c3c7bf88ca3fb190bb6ded59be944068231605aaba79e3b733e869e0082b`；hosted macOS 26.7.3 x86_64，fresh 1/1、seeded 6/6，均记录独立 runtime data store identity，准确 source/tree 与 Windows 一致。实际 Commit `1c80ec7b039977c2db48153629608cb066cb92ae` → `a5cab057c48bfe8c2524bfa025f4a1dd84dc949e`，准确 staged tree `942bfc1855f0a2bfe7e278d7756d7149da45057d`，真实 linked checkout 创建、打开、dirty cancel 保留、明确 force remove 且主 checkout/branch 保留。这是 Intel hosted native 部分证据，不是 ARM64/物理或 macOS 原生 folder picker。首轮 E2E 仍整体失败，不登记 full Case，等待修正后的完整 exact CI。
### Next native Worktree clean path

在已通过的真实 dirty create/open/cancel/force-remove 流程之外，追加独立 synthetic clean linked checkout 的原生 GUI 运行：准确 primary path 的 Remove action 必须 disabled 且有真实无障碍原因；通过同一个 New worktree UI 创建另一条只用于测试的 branch 和独立 fixture path；在 Repo Worktrees 的真实搜索输入精确 branch，验证唯一准确 path，搜索不存在的 branch 时无伪造/残留 row，清空恢复准确 row；Open 对应 checkout，切回 main 后选择其真实 Remove worktree（不是 Force remove），等待实际 clean status，核对不显示 dirty preview、真实 Git clean 状态及路径；明确删除只允许该临时 linked path，确认 main HEAD/index/content、branch 保留。Dirty 断言、原始 marker 与截图独立保留；此扩展仅是 GE-WT-002 新 partial，All Worktrees 全局排序、跨 Repo 相同 branch、真实三平台证据仍未宣称完成。仅在 #348 修复通过后提交下一批。

### Next Git mutation contract and real renderer path

扩充 GE-GIT-001：不替换 production Stage/Unstage/Commit hooks，只在隔离 Vitest 中安装严格 synthetic IPC transport。六个独立具名测试覆盖真实 hooks 在 offline 状态下向正确 checkout 转发精确 pathspec、仅刷新 mutable working tree/cache、Stage/Unstage 后从真实 query 路径重新读取并保留其他 unstaged 文件、切换 checkout 后旧 mutation 只能影响原 checkout、Commit 精确 title/body/SHA 且等待 working-tree fresh status 才成功、慢 history 只在成功后异步刷新、失败无错误 success/跨仓库失效。三份相关测试实际本地 68/68，10/10 对应具名条目在真实 Vitest JSON 被核对通过；尚无此扩展的 hosted 正式证据。

独立 Chromium fixture 只接受真实 UI Stage/Unstage 的精确 literal pathspec 与 Commit 参数，分别在 1440/light、1024/dark 通过实际 CDP 鼠标/键盘执行 ChangesPanel + CommitBox：两文件均有改动，Stage 正确一项，Unstage 恢复，重新 Stage，输入 Commit title 并确认只清除该 staged 文件，第二文件继续 unstaged，message 清空，wire trace 无重复或错误 path。初次本地实际运行发现 mock incorrectly expected raw path，而真实 UI 正确发送 `:(literal)`；按实际生产 pathspec 协议精确修正 fixture 而非放宽。官方 Chrome for Testing headless 159.0.8154.112 两个真实浏览器 mutation variants 局部通过；完整 repo geometry suite 随后实际本地通过，全部 37 个登记 repo variants 精确匹配，无缺项或重复；仍需 hosted CI。该 renderer 测试只证明实际生产 UI/IPC 契约，真实 Git index、filesystem 和 commit history 仍以 native 的独立 Git assertions 为准。新增 6 contract / 2 renderer variant 登记，只计 partial，不能绕过专属完整 Case admission。

- GE-GIT-001 增加 contract/renderer 各自完整 Case 准入策略：contract 必须同一个真实完整 Vitest run 的固定 10 个具名 UI/IPC assertion 全过（不是从可随意修改的注册表派生准入标准）；renderer 必须同一个真实 repo browser suite 的两项精确光/暗变体、原始 repo.log 唯一 marker 与 browser-suite-result 源身份匹配。两层同样要求已发布 baseline、准确 landed tree、实际 GitHub API/run attempt/job/artifact SHA、原始报告；独立 audit 明确检查 job.run_attempt 与 evidence attempt 一致，保留先前成功重跑项的真实 attempt。旧 Markdown、native 合约不降低。27/27 Node +7/7 Python validator 实际本地 tests 通过，并从原始 #348 已下载真实档案重验旧两 Markdown 层和 Linux/Windows native 兼容；新 Git 两层实际 hosted、landed 与独立 live proof 尚未执行，不登记新通过矩阵单元。

### Next native isolated remote synchronization journey

独立扩展 GE-GIT-002：先完成所有既有 remote-free native Git/Worktree 断言，再在同一个 disposable runner 的准确 FixtureCheckout 邻目录创建全新的 bare FixtureRemote.git 和 FixturePublisher。启动 test app 前固定 `GIT_ALLOW_PROTOCOL=file` 且使用隔离 Git config；每次真实 GUI 写操作前检查两个 checkout 的真实路径、唯一 origin URL 和 push URL 都是同一 file:// fixture、main branch 与 scope；禁止访问任何真实远程仓库。CLI 仅准备初始 fixture、独立 publisher 提交和待 push 的 local seed commit，与用户操作无关。实际 GUI 先 baseline Fetch 消除 on-open auto-fetch 时间竞态，再证明 remote tracking ref 在下一次真实 Fetch 前未改变，点击 Fetch 后只更新准确 tracking ref、不改变 main HEAD/index/working data；真实 Pull fast-forward 至确切 remote SHA；真实 Push 使 bare remote 的对应 main ref/content 等于确切 local SHA。随后独立 publisher 再推进，生成一次与 incoming 文件冲突的 synthetic uncommitted 本地内容，真实 Pull 必须展示 stash/reapply recovery，Cancel 后 HEAD/index/dirty 文件内容、另一文件及无 stash 状态均不变。仅记 actual native partial，不把 fixture CLI seed 当 GUI 证据；offline 拒绝/多 remote/divergence 等其余 Case 场景另行验证。独立本地真实 Git fixture seed & 拒绝错误 checkout/非 file protocol/已存在路径/错误 push URL 2/2，Node/bash syntax 与 Biome 通过；真实三平台 WebView/native journey 尚未 hosted 执行，无 full Case admission。

### Next released package profile preservation and rollback launch

对 0.15.110（实际旧版本 source 0bb96913c5fab7bff92aeb100b486742067f3d68）与 0.15.111 的共同已存在数据结构扩展 GE-NAT-006：仍使用已固定下载摘要的实际公开安装包/便携包，只操作 hosted runner 的新 fixture profile；关闭自动检查更新、自动 Fetch 和 analytics，仅 file Git 协议。写入旧 schema 的 synthetic Watch、未发送 Review Draft（旧 raw checkout/裸 MR number key）、AI Review history、明确 kept 的历史 Session JSONL（独立真实 local linked checkout、不会恢复/运行 Agent）、Repo alias/pin 和 split/tree/oldest-first 偏好。Windows 仍要求旧版真实 shell checkout 写入 recentRepos，旧版退出后才给它真实已存在记录配置 alias/pin；不通过 seed 冒充 shell proof。独立校验旧版运行后、新版升级后、旧版再次运行后三阶段每个所需 field、exact record id/content 唯一、session transcript SHA256、主 repo 和 session HEAD 均不变。额外真实旧版运行：Linux 使用同一个已验证旧 AppImage payload，新版与旧版均在隔离容器 actual Repositories OCR 验证；macOS 保留旧签名 bundle，新版退出后重新启动旧 bundle；Windows 将旧版安装目录复制到 fixture backup 并核对 binary SHA，原安装目录真实在位更新后启动已验证旧副本，最后仍实际卸载新版并核对 registry/executable 消失。此是实际旧 binary fallback launch 与 synthetic storage preservation，不是 Windows NSIS downgrade、自动 Updater、物理设备，也不声称 Review/Watch/Session/Tab UI 实际加载或完整迁移/回滚并发 Case。四个独立本地 Python fixture/拒绝错误 scope、重复 draft、变更 session 或丢 Watch 的 tests 4/4 实际通过，Linux/macOS bash syntax 及 catalog 通过；Windows PowerShell 及三平台实际 package journey 须 hosted 验证。后续每阶段产生独立 profile-preservation JSON，不制造全量通过记录。

### 首次 daily schedule 运行健康记录（2026-12-27 04:21 北京时间）

在 workflow 469074850 实际启用后，2026-12-26 18:17 UTC 首次 daily slot 到预先定义的 20:17 UTC 宽限结束仍无 `event=schedule`。20:20 UTC 通过 authenticated GitHub run history 与明确 workflow/branch/schedule public API 两个独立查询，实际 schedule 记录 0；不是 PR 同名 daily。20:21:24 UTC 由已授权 owner 1191872 通过 GitHub Actions UI 触发一次 daily profile 的 compensation run **52003416058**，exact `master` head `42e790b74abeb7ba2f9c903514b3d6479089e64b`，API event 明确为 `workflow_dispatch`、状态 queued。该补跑仅补充真实回归 evidence，不能把首次 cron 漏跑计为健康、不能替代完整 Case 或开启 refactor。Weekly slot 19:47 UTC 的宽限至 21:47 UTC；仍须验证其真实触发与独立审计 21:53 UTC。

### Renderer performance paired baseline (GE-PERF-001, partial)

在既有真实 Chromium preference/distant-wheel 断言全部通过以后，E2E renderer job 以同一份 104 文件真实 UI fixture 在 Vertical/light、Compact/dark、Horizontal/light 分别执行 5 次 cache-disabled navigation/真实 controls ready、continuous/full-file readiness、500ms idle、真实 distant wheel 直到正确可见已加载 code row。保留逐 sample elapsed ms、CDP main-thread TaskDuration/ScriptDuration、JS heap / Nodes、已启动 Chrome 进程树 RSS（共享页重复计数，非 PSS）、实际 mounted bodies / comparison reads，按每个一致视区独立计算 nearest-rank P50/P95（5 项样本时 P95 为最大值）。只采集 renderer warm-browser navigation baseline，不冒充原生冷启动/物理 CPU 或完整 Case。报告保留 exact source SHA/tree/dirty 标志、浏览器版本、机型逻辑 CPU/RAM/OS、固定 harness bytes SHA 和 profile，归档 renderer-performance-baseline.json。

完整 refactor 验收必须在同一 runner 同一工作流、相同 harness/Cpu throttle/viewport/浏览器版本下各加载 baseline 与 candidate（不同真实无 dirty SHA），为两组设置同一个随机 pair ID；不得比较不同 hosted runner 的绝对值。严格比较器由原始 5 个 samples 重算统计，乱序、缺样本、假统计、不同机器或 pair/harness、同 SHA、超 mounted/read budget 均拒绝。临时预算（需基线验收后固定、不能为让候选过关而调整）：P50/P95 renderer ready/full ready +15% 或 100/50ms 较大容差、wheel ready +20% 或 50ms；idle task +20% 或 5ms；wheel task/script +15% 或 15/10ms；heap/RSS +15% 或 8/32MiB；Nodes +10% 或 500；mounted/reads 最多 +1 且绝对上限仍为 10/20。任一超预算 fail。此 policy 仅覆盖该 renderer fixture；原生启动、idle CPU/RSS、100+ repo、真实跨平台窗口与 Agent 并发及同机 refactor paired evidence 仍未验收。单位验证三项实际通过，不登记完整 Case。

- 实际本地官方 Chrome for Testing 159.0.8154.112 首次新 benchmark（开发中 sourceDirty=true，不能当冻结 baseline）完整原有 preferences suite 和 3×5 个实际样本成功：vertical/compact/horizontal wheel ready P50 825/756/688ms，P95 917/833/718ms，均只挂载 2 个 file bodies、总 comparison reads 9/8/8。数值仅记录本机与 fixture，不与 hosted 或其他机器直接比较；最终 clean source/hosted 样本另验。

- Clean-source local benchmark on test-only commit bc1a7b76620bb57b2a6817f3b49e01c83ad0a79f 实际 15 samples 成功、sourceDirty=false，报告 SHA256 816a132fbc039f34042a979ca2b5d18e6a03ce932fbb1e9bef6705348d35fd17；wheel P50 722/600/713ms、P95 820/682/791ms（Vertical/Compact/Horizontal），均只挂载 2 个 bodies / 9/8/8 reads。不同本地运行 CPU/heap 尾部有显著噪音，故正式配对将每布局扩为 20 个样本（nearest-rank P95 第 19 项），显式 GC 后等待 500ms 再采 idle，轮询完成后记录轮询 CPU time、再 GC 采 retained heap/DOM；不用偶然 GC 峰作为配对基准。Daily 仍是 5 个 samples 的观察记录。新增 GitHub Actions `e2e-performance-pair.yml`（仅 master 手工触发、需明确 refactor candidate SHA），read-only permissions、同一 runner 同一随机 pair ID；固定 published baseline SHA/tree、候选必须 descendant 且实际产品变化，分別创建 disposable worktrees、仅复制五个固定工具/fixture paths，独立核对 overlay changed paths、product SHA/tree 与实际 overlay SHA/tree/hash，保留两套原始报告、provenance 与预算判定。不能使用单独 daily 报告、旧 harness 或同一产品两个测试 commit 冒充配对。该 workflow 初始未运行（候选 refactor 未开始）；配对和 native 冷启动等完整 gate 仍 pending。

### Packaged native startup and settled idle observations (GE-PERF-001, partial)

在现有三平台真实已发布安装包 old / upgrade / rollback 旅程中，记录 exact app process launch 到既有匹配 native window 首次可见的单调时间（250–500ms polling；不是页面可交互或 OS cache-cold latency）。保留 Linux X11 确认的实际窗口 PID、Windows 安装程序启动后的实际 PID、macOS 已签名复制 bundle PID，在原有 15–20 秒稳定等待结束后采前后两个 exact PID/birth identity 的主进程 CPU 累计时间和 RSS/WorkingSet（至少五秒；不包含 WebView/helper 子进程）；记录 raw snapshots、实际 elapsed、版本/phase、runner architecture、测试 source SHA/run ID。观察结果单独归档 package-performance-*.json，不能作为完整 Case、真实 cold boot、全部进程树资源、P50/P95 或 refactor 同机对比验收。原有窗口、Git、profile、卸载谓词不放松；身份不一致、CPU 回退、不足五秒、无进程/时间或采样失败均不允许伪造观察值。

本地三项测量工具验证（CPU 时间格式、真实 Python 进程 snapshot、身份和窗口时间错误拒绝）成功；Windows/macOS/实际发布包新观察尚待 hosted E2E。正式 native refactor 性能需冻结同等 fixture、相同已发布基线与候选、同机多样本比较；child-process/OS cold cache/100+ repo 与多窗口压力仍有缺口。

首个 daily manual compensation run 52003416058（master 42e790b74abeb7ba2f9c903514b3d6479089e64b, workflow_dispatch）实际结束：contract、renderer、native-linux、native-windows、native-macos 五个执行 job全部 success；baseline-readiness job 160804713886 在 Require actual complete exact-source baseline evidence 步骤 failure。该次 run 的 overall failure 是完整覆盖证据尚未达标，不能记为 scheduled success 或完整 baseline。05:05 时仍无对应 schedule event；weekly grace 至 05:47（北京时间）。#348 已合并（48325adb3d692bb47a002abd2eb78b9e3c75bfcb），#349 独立审核五份完整 Case 层级证据，待实际审核结束。

### Native Stash / Apply / Pop / tracked Discard (GE-GIT-004, partial)

三平台 hosted native GUI 旅程在已提交的 remote-free disposable 主 checkout 中，仅写入一个已跟踪 synthetic 文件触发实际 watcher，真实 Branch 菜单 Stash all 取消/确认；独立 Git 验证 HEAD/index、单一 stash SHA/parent 和完整内容。实际 Stashes 对话框选择精确 SHA/slot，Apply 确认后保留 stash 并验证工作文件，Discard all 取消保持该文件/stack、显式确认后仅还原该 tracked 文件，随后 Pop 精确 stash 再验证内容及空 stack。最后由真实 UI 确认还原，保持随后 Worktree / Git sync 测试的 clean fixture。操作前逐次检查 exact repo realpath、branch main、无 remote、单 tracked 文件且无其它 staged/untracked 变更；拒绝 symlink substitution。保存原生截图。防护工具使用真实 synthetic Git repo 本地测试（clean/dirty、staged、untracked、remote、wrong branch/path、symlink 拒绝）通过；hosted 实际控件旅程待跑。尚未覆盖 untracked recycle/HW trash、mixed staged/unstaged、冲突失败与 stale stash 列表跨进程竞态，故不登记完整 Case。

#349 first exact E2E run 52009041304：Linux/Windows native、renderer、contract、三平台 packaged 均 success；macOS fresh phase WebDriver 首次 read-only execute 30s 超时，失败 artifact 17936882358（SHA256 d1b4d619da7e98ed17bfbdeb6e23d681bd90340cd6541d56fc5e008fa5ef7ee4）真实截图显示产品 My Work UI，0 个 Case subchecks 完成，未进入 Git mutation；禁止称为 native pass。仅扩展 WKWebView readiness predicate 的有界观察窗口（120 秒，记录每次 attempt），所有真实操作和 Git 谓词保持。各 E2E artifact 命名增加 attempt identity，保留失败归档不覆盖，严格 live validator 核对实际 job.run_attempt 和对应 artifact name；旧 #348 已确证的单一 run 保留旧文件名兼容。修正 head584ca018，待全新精确 CI。

首个 weekly cron（2026-12-27 03:47 北京时间，UTC 19:47）超过 05:47 grace 仍无实际 schedule event；05:50 authenticated history / public exact workflow query 均确认未触发，实际 evaluator daily/weekly 两项缺失。已于 05:51 通过 owner UI 手工补跑 weekly profile（GitHub Actions，只触发一次），run 52013909487 (event=workflow_dispatch, master 48325adb3d692bb47a002abd2eb78b9e3c75bfcb, actor 1191872)。此为独立补偿 run，不能当作 cron 成功或完整基线。保留实际 missing audit，之后继续观察真正的 schedule 事件。

#349 revised CI run52012328867 native-linux160817369440 的 7 项实际 native 检查均通过（artifact17937806630，SHA256 e0638b04f0d6b4be04e10acbc4308193a3d02da543260d3dd6545e9c00a033f8，真实 exact source99c9d2fc/tree1ca08556）；job 最终因 fixture 清理时 xdg document portal mount 尚存在导致 rm 失败而红。不得将红 job 计作通过。新增 test-only cleanup：仅精确 disposable runtime/doc mountpoint，验证 FUSE portal 类型后有界等待/本用户卸载（无 sudo），不得递归穿越 mount，拒绝陌生文件系统或仍未卸载的 mount，保留原测试失败退出码，清理失败仍失败。新修正需实际 hosted 验证。

### Native branch switch with tracked dirty changes (GE-GIT-003, partial)

三平台 hosted native journey 复用实际 Worktree 创建及删除后保留下来的 synthetic 同 HEAD branch e2e-native-linked-clean（无外部 remote/第二 checkout）。真实 branch selector clean switch/back；仅修改一个 tracked fixture 文件，等待实际 watcher，选择目标 branch 后确认对话框命中 exact target，Cancel 验证原 branch、HEAD、index、文件字节、空 stash 保持，明确 Bring changes 切换/back，独立 Git 校验 branch 及完整 dirty 文件，最后真实确认 Discard 恢复原始 clean fixture供后续 sync。严格 guard 仅允许两个恰同一 tip 的 fixture branches、一个 checkout、无其它 staged/untracked/remote、空 stash，保留实际截图。代码语法和 catalog 检查通过，hosted 新 journey 尚待实测。未覆盖不同 commit 的 checkout、失败/冲突、detached、stash-and-switch、自动 reapply 或完整 Case。

06:05 北京时间复查，GitHub 首次实际 schedule event 终于出现：daily run 52013989816，event=schedule, workflow469074850, master48325adb，created 05:52:07（UTC 21:52:07），比 02:17 应执行时间晚 3h35m07s，且晚于 grace 1h35m07s；在 weekly 补跑之后进入 pending（同一 master concurrency）。保留真正 schedule run，不取消、不再重复 daily 手动补偿；即使后续执行绿，此 slot 仍标 late。weekly 与独立 audit schedule event 截至此次检查仍未观察到，不能宣称定时健康。

### Repositories Grid/List persistence and stable search (GE-REP-003, admission policy)

为完整 GE-REP-003 两个 Linux 层建立固定独立准入谓词：contract 四项实际测试（默认 Grid 及 layout/fold 存储、真实 RepoList 切换持久、折叠搜索展开/清除恢复及重新挂载、输入旁不额外显示提示而保持 aria-describedby/title；原有 Grid 底部键盘说明仍允许），renderer 13 个严格 unique actual marker（1 次 Grid/List reload、9 种响应/主题布局、3 种布局的 skeleton settle 与输入/清空时 geometry 不动、可访问 hint 实际宽高不超过1 CSS px）。新增 horizontal 真实浏览器搜索，更新注册表，同时保持既有其他 Case 的精确证据约束。15 Node + 8 Python validator checks 及19项实际 Vitest、TypeScript 已本地通过，真实 Chromium 全 layout 复测进行中；不得在 hosted exact source + 原始 report/log + 独立 evidence PR 合并前标记 Case verified。

#349 Linux-only retry 52012328867 attempt 2 / job160832994276 再次因 post-test document portal 清理失败（实际日志 ENOTCONN: runtime/doc/by-app，artifact17939905211，SHA256 038447803e4710afd5163061bf236a9cc30fa08bc0d581016b2e822e13c303d0）。不能把失败 job 当通过。修正升级为直接读取内核 /proc/self/mountinfo 的精确 fixture 路径（断开的 FUSE 上 stat/mountpoint 不可靠）、只对 fuse.portal 允许本用户有界 lazy detach、确认 mount table 已无该项后清理；遇未知类型或无法卸载仍失败。#349 新 head e77bf1a84402b1d6287f65c32d774b825c730ffc / tree6f7d900b612483ff0408ce50aabb98e06a89b1e5，真实 hosted CI 待验证。

首次 weekly 补跑 run52013909487 在 2026-12-27 06:39 北京时间完成：8 个真实回归 job 全绿（contract、renderer、三平台 native、三平台 packaged），readiness job160840113788 严格失败，原始日志验证 master48325adb/tree1cef00ac 与正式 release baseline product-equivalent，而 288 cells 尚未获得精确证据验收。不能把手动补跑当真实 cron 或完整基线。随后真实但迟到的 daily run52013989816 已开始运行。

GE-REP-004：新增实际 Chromium Pin/Unpin 旅程。通过真实 Grid/List 共用 context menu、生产 settings API 写入隔离的 synthetic native store；确认 Pin 后顶部 Pinned group 5 项、24 个唯一 repo 无重复，页面重载保留；List 中 Unpin 后回到非 Pinned 原组，重复重载仍保留，恢复 Grid。旧同组折叠 / 重载 / Expand All / Collapse All 场景仍执行。两项真实 desktop marker 全通过（完整浏览器 suite exit0），16/16 真实 Vitest component tests，其中三个固定 Pin 契约通过；JS/Python 独立验证器拒绝漏项、重复、错误 variant 或失败结果。此为本地测试，不是完整 Case 证据入库；仅在确切合并树 hosted run 的原始 artifact 审核通过后才允许独立 proof PR 计入。

2026-12-27 07:04:35 北京时间第一次真实 weekly event 已触发：run52022261074，标题 E2E regression (weekly)，workflow469074850，actor1191872、repo1460836179、master48325adb，event=schedule；较 03:47 slot 晚 3h17m35s，超过 2h grace 1h17m35s，等待同 master daily 执行。独立 evaluator 实际读取 daily52013989816 和 weekly52022261074 均判为 late。此前的手动补跑不可冒充 cron 成功；保留迟到事件，不取消、不重复补跑。真实 daily 在旧 master 的 Linux fixture 清理失败，已由 #349 新 source 的 Linux native 真实 CI 修复验证，但旧失败不得计入成功。

GE-REP-005：真实 Chromium Grid focus 空间移动、hover 共用菜单；新增三次独立冷页面实际键盘/指针操作，真实 remember-record store 仅在 synthetic native IPC 存档预置同一 repo identity、main 和 linked checkout；Enter 打开记住的 linked checkout，Shift+Enter 明确打开 main，右键菜单 Open in main workspace 打开精确 main；真实导航 store 的 landing 与实际 WorkDocumentBar 的选中 tab 及保留原独立 repo tab 完全一致。首次本地 run 因测试误将 worktree 名放在 aria-describedby（真实 UI 名在 branch title、说明仅快捷键）而失败，修正断言分别验证两个真实位置，未改任何产品代码；最终 full desktop suite exit0，4 个固定 marker 实测全绿。60/60 实际 component/contract tests，后续增强左箭头 3/3 测试通过；JS/Python 固定 6 个契约与 4 个 renderer pair，拒绝缺失、重复、错误 checkout/variant 和失败。尚不是 hosted 完整 Case 验收。

#349 六个精确 workflow 已全部通过，2026-12-27 07:23 合并为 master2d051d3b9750e404b929670fa7f24848d979964a，tree6f7d900b612483ff0408ce50aabb98e06a89b1e5 与 CI 合并树一致。独立 admission 精确入库 GE-GIT-001 三平台 native、GE-DIF-009 contract/renderer 两项，共五个 matrix cells，剩余 283；没有新的产品改动，不发包。首次实际 daily run52013989816 7/8 测试 job 通过而旧 Linux fixture 清理失败，readiness 失败，不计准时或全通过；真实 weekly run52022261074 已执行，待结果。

GE-REP-007：真实 My Work 列表的同名 Repo、相同 MR number、两个 synthetic host/account、嵌套 namespace、web port 与 stale/explicit/automatic Review clone 的六个独立操作，production openItem/proveWorkRepoCheckout 实际读取 synthetic Git origin，逐项验证准确 checkout、URL、激活的实际 WorkDocumentBar tab 的完整身份；所有真实 Chromium marker 通过，完整 desktop suite exit0。64/64 真实 Vitest tests，十项固定 contract 原始标题确证；14 Node/11 Python admission validator tests 通过，拒绝遗漏/重复/错误 authority variant 或失败证据。尚未 hosted exact source 验收，不能抢先入库。

#350 首轮 hosted regression52024955872 contract job160857711157 在执行前因 registry 中 GE-REP-005/007 新命名源未注册 candidate_evidence 而失败；quality52024955887 guard160857710431 发现测试 QueryClient 上不必要的 mutation defaults，changelog52024955915 因此 test-only PR 标题缺 skip-changelog 而失败。修正注册候选文件与对应真实断言路径，移除测试 mutation defaults（无重试行为改动，默认本来就是 0），使用 test-only 标题 skip-changelog；没有跳过任何真实测试或弱化 guard。新精确 hosted CI 必须通过后才能验收。

#350 second-head quality52026133763 守卫因测试参数名 useMutation 被静态扫描误认为直接构建 React Query mutation（实际是 useStage/useUnstage 的参数化测试）。改用明示 useStageOrUnstage 名称，原生产 hooks、networkMode 和测试行为保持不变；17/17 networkmode guard 和上述 6 项真实 Git contract 复跑已通过。首次修正后的实际 mapped-only contract 367/367 命名断言、85 个现有 Case 部分映射全通过，非完整 Case 证据；catalog 新增对真实 registry 和候选文件的快速校验。以最终 exact hosted CI 为准。

#350 首轮 Linux native160857711404 失败：已验证 exact source1cd83f3a/tree5f2c1e3b、artifact17942486513 SHA256 2ed2b150b1c11d893fb77fe980b41c8b749a748245adfa11821be0e6fd65d69a，真实报告只完成 5 个原生 subchecks（启动、picker、Stage/Unstage/Commit）；Stash 新旅程在 seeded tracked file 后 WebDriver click intercepted，失败截图显示实际 Changes 和单 tracked dirty file，尚未完成 stash 操作。测试新增同一 selector 的真实 DOM hit-test 等待与拦截错误有界重试（只有 driver 明确未分派 click 才重试，最多 3 次，每次验证同一安全 fixture；不使用 JS click 或跳过操作），记录 selector、hit、attempt 和错误。需要 hosted 实测，不能将失败 job 当通过。

#350 首轮 Windows native160857711385 失败于 actual New worktree dialog timeout；独立 raw artifact17942891740 SHA256 81be5351dc7c3152dcc8f8e61268b281754a8f76411971d5fdaf44dfb52a8379 exact source1cd83f3a/tree5f2c1e3b，报告实际完成 9 个 subchecks，其中独立真实 Stash cancellation/create/Apply/tracked Discard/Pop 四组均通过。失败图明确显示仍是 Changes tab、clean checkout；React Activity 保留的隐藏 Worktrees DOM 不能证明实际当前显示。修正两个 Worktrees 入口检测为真实非零布局/可见 page，New worktree 点击前要求实际 visible hit target；保留真实 WebDriver click 与 exact Git 谓词，未完成 worktree 不能计通过。下一 exact hosted CI 验证。

#350 第三 head Linux native160873164676：实际 source b4ff6e17/tree8d00f48b、原始 artifact17944421265 SHA256 fcd14036b8e0dc174dd7a71aeccf134fe748de24e84fbb50a16ac0f3b120c5f0；真实 native report 9 项通过（包括原先失败的完整四项 Stash/Apply/Discard/Pop），后续 Worktrees 入口 click 被拦截。失败截图显示真实 clean Changes 和刚关闭的 Discard 操作通知；未创建 Worktree。为共用 Worktree 实际点击以及后续 Branch/Sync 旅程统一同一精确 selector DOM hit test，真正 WebDriver click，只允许明确结构化 driver error 为 element click intercepted 时最多三次；每次 guard 验证原 checkout 身份与干净 HEAD/index、许可的 exact linked checkout/branch/内容或 file-only remote。拒绝任意网络/driver failure 重试，不 JS click，不跳过实际操作和 Git 判定；限定打开 dialog selector。6/6 实际 Node guard/fixture tests 与语法通过，等 next exact hosted CI。

#350 第三 head Windows native160873164672：原始 artifact17944691962 SHA256 5b36fa326539ff9fa786c891dd8faf13f55eb3ed41e93db4404c8220f563d77d exact b4ff6e17/tree8d00f48b；实际通过 13 项 native subchecks，包括 dirty/clean Worktree create/open/remove、primary disabled、search 和真实 clean branch switch/back。随后 45s `actual watched tracked row` predicate超时，失败截图时真实 Changes 已出现 `e2e-file.txt +2`，仍不计 dirty branch 通过。此前 Git HEAD 已到位即写入 fixture，未等真实 branch toolbar/current checkout 和 Changes clean state 稳定。测试修正：在写 synthetic dirty file 之前等 actual visible selected Repo/branch trigger、document foreground/focus、clean Changes (300 ms 连续稳定)，保持 45s 界限、不加延迟后放行、不做 reload/refetch 或 edit 后导航；精确 visible `unstaged:e2e-file.txt` 并记录按阶段的真实 DOM row keys、branch ready/focus/visibility 和 elapsed 以区分没有更新还是 selector/runner 竞态。Bring changes 后双向检查实际 visible dirty row，最终 clean 后再次检查。源代码不变，真实 native 仍需重跑；若再次超时按实际诊断区分产品刷新缺陷与测试 fixture，不得放宽真实功能断言。

- #350 fifth actual Linux attempt (run 52032859364/job 160887543150) passed seven native subchecks including exact Stage/Unstage/Commit, Stash and Apply, then timed out after the confirmed tracked Discard. Raw artifact 17945268876 SHA256 `5cb4be66be1a0cf469537d2db88f86eefc228169c1fa88d64f576a2f1cb45792` exact source `bb8cba99a9196be4777539c83358fd47dc2517d4`, tree `2f328d7459326e8840c6ad10e34980bfabfc4c88`; screenshot shows dirty tracked row and closed dialog. The cause is unproven, not a passed test. Cancel and reopening previously followed within ~0.24s, while the old driver only awaited absence of data-open. Wait for a settled non-visible exact dialog title and 200ms stable closure before opening the next operation; retain genuine hit-tested clicks, exact file/index/HEAD guards, actual 60s clean requirement, no automatic mutation retry. Add read-only before/after confirmation observations of toast messages, dialog titles, dirty row, focus and independent Git status; failure still fails and produces evidence to distinguish lifecycle race from a product error. This is a test-only correction, not a product fix or proof of success.

- CI acceleration: separate regression concurrency groups by exact PR head SHA so a corrected candidate can start before an older failed candidate's slow native job finishes. Scheduled/manual runs stay serial on their ref. Keep every actual per-platform job and independent exact-source admission requirement. On macOS restore only Cargo registry downloads through the existing Rust cache action (no target artifacts, installed tools or app binary); each test-instrumented WKWebView binary still builds and is measured from the actual checkout and pinned dependency identities. No current runtime speed or cache-hit claim until hosted runs demonstrate it.

- #350 fifth Windows actual native run 52032859364/job 160887543502 failed before the branch journey's first tracked edit: 30s waiting for clean Changes-only UI. Raw artifact 17946396577 SHA256 `fe2e9932c44e5e377f39be0c35768d9c8f416de7f6de4b4fbb1824c5a4b030e4` contains visible branch/main active tab, actual focus and `rows:[]` but `clean:false`; screenshot confirms All Files inventory with unchanged `e2e-file.txt` and "No changes to review", not the actual Changes-only `No local changes` surface. This diagnosis explains why earlier watcher assertions looked for unstaged row keys absent in the inventory. Actual branch test now explicitly selects the visible All files switch off while checkout is clean, verifies real Changes-only scope and clean/active/focused state before edits, and records scope in all observations. Keeps the same dirty-row 45s requirement with exact unstaged key; no refresh or scope mutation after file write and no weakening of Git status/index/branch assertions. Actual hosted verification pending.

- #350 seventh Linux run 52036404993 and eighth 52036828178 both passed the previously failing genuine Stash/Discard/Pop and initial Worktree operations (11 actual subchecks), then failed the search clear before the next linked checkout open. Actual raw artifacts 17947450588 SHA256 `95e727d9583898994ec20d482010c2578fadece510f49d4634f9125aa4f7f814` and 17946489378 SHA256 `6cccd893ba2d8099a668881771b4fe26dfcc8218ac0602b811c2249eaf3649af` show the exact no-match fixture value remained visibly in the controlled input after WebDriver /clear; it is not evidence that an emptied search returned incorrect rows. For that exact unchanged value only, click the real input, independently verify active document focus/input, and use ordinary select-all/backspace (Linux actual isolated X11 xdotool, existing test runner only; other native drivers W3C keys). No DOM value assignment, no state injection, no Git mutation. Continue requiring the actual visibly empty input and exact linked row restoration; retain actual before/after observations and failures. No full Case admission before corrected real CI.

- #350 eighth Windows actual run 52036828178/job160896129688 provided 17 real native subchecks, including the corrected clean/dirty branch switch and Bring changes, exact Fetch and fast-forward Pull. Timed out awaiting enabled Push after a fixture-CLI local commit; raw artifact17947621388 SHA256 `2c466723a0f41855b894435e999f3f0023b9788819e772f7df4fae284bd8ee6d` exact eighth source/tree and screenshot shows Pull (no reflected local-ahead count), although independent fixture Git confirmed new local commit and exact old remote. Instead of relying on external commit refresh as Push setup, use actual app Changes-only scope, independently watched newly created synthetic untracked file, real Stage and Commit controls, verify exact file/tree/parent/message/clean index and remote old SHA, then wait for actual enabled Push and independently verify destination. No direct Git add/commit for this local push preparation. Existing prior branch watcher and all safety invariants retained; bounded read-only toolbar label/disabled/HEAD/tracking/remote/status samples saved on timeouts. No auto-refresh or bypass, this is a stronger real user journey and still needs actual CI verification.

GE-REP-006：真实 Chromium Repositories 共享菜单对两个同名 clone 中准确目标操作。实际 clipboard API 读回 repo name、完整 path（alias 存在时仍复制真实 repo name）；真实菜单 IDE、Terminal、Explorer 产生准确 synthetic IPC args（只捕获，不启动外部程序）。真实 settings store 保存/重载默认 Review clone，显式 reset 回第一 clone，创建 alias、页面重载、清除 alias，确认不影响另一同名 checkout，List 也可复制准确 path。真实完整 desktop suite exit0；83/83 实际 Vitest，9 个固定 contract 验证通过，包括 alias 准确写入、clipboard 路径、编辑器与终端 contract。15 Node/12 Python 独立证据 validator 验证，真实 renderer/contract 可以在将来 exact hosted 通过后入库；三平台 native 外部程序/真实 OS clipboard 尚未覆盖，不兼称 native 完成。

GE-REP-006 native clipboard 候选：三平台 hosted disposable fixture 中仅在真实 native Git Commit 后 clean checkout，使用实际 Repositories tab 和准确 row 的 menu Copy repo name/path；每次先将 CI OS clipboard 替换为独立 synthetic sentinel 再读回，Linux private Xvfb xclip、Windows PowerShell Get/Set-Clipboard、macOS pbcopy/pbpaste，逐字比对实际 checkout 名/row path，再恢复原 repo tab 和可见 clean Changes，验证 HEAD/index/status 不变。严格 GITHUB_ACTIONS/Runner OS/fixture path 和 remote-free Git guard；不读取原剪贴板，不输出未匹配内容，不访问用户真实桌面。2 个 command/guard 单元测试通过、三平台调用语法通过；本地未运行 OS clipboard 流程，等待真实 native CI，external IDE/Terminal/Explorer 启动和 settings persistence native 仍待，绝不将该候选冒充 full native Case。

2026-12-27 08:07 北京时间：第一次真实 weekly schedule 52022261074 已结束，全部八项实际 regression jobs（contract、renderer、三个 native、三个 packaged）成功，baseline-readiness 160868769314 失败；由于实际 schedule 事件较 03:47 晚 3h17m35s，仍非健康调度。独立 audit 的 05:53 slot 超过 07:53 grace 未出现实际 schedule 记录，经真实 GitHub workflow 列表及 API 检查，08:06:50 单次 manual compensation 52029221041（workflow469075513，event=workflow_dispatch，actor1191872，master2d051d3b）已完成，verify-audit-contract 160871363787 成功而 verify-actual-runs 160871513515 失败（实际 evaluator exit1）。补跑不计作定时成功；后续继续观察实际 schedule 记录。

GE-MY-004：补充真实 Chromium My Work Issues 的 remote-only 与同名但实际 origin host 不匹配两个 fallback。孤立 synthetic fixture 不预开任何 Repo/MR Tab；实际点击准确 807 row，截获生产 opener 插件调用，与 exact synthetic URL 逐字比对且只调用一次，仍停留在队列、不新增任何 Repo Tab、不加载错误 Issue、不调用 clone；错 host 场景必须确实读取原 checkout 的 live origin。既有 on/off first-page exact Issue detail 仍实际执行；contract 注册 remote-only 与迟到 origin 不覆写后续选择两个已有断言。首次本地运行发现测试 fixture 预开了缺失 repo 的 MR，修正只在两个 fallback fixture 中取消预开；没有产品改动。全部仍为候选，不能当 hosted 完整证据。

GE-MY-004 真实第二轮完整 Chromium desktop suite exit0，四个精确 marker 均通过，35/35 focused Vitest、9/9 contract/renderer registry checks、最终 TypeScript 通过。本地验证仅支持提出 candidate evidence，独立固定 admission policy 和精确 hosted evidence 尚待。

GE-MY-004 独立准入策略：JS 与独立 Python raw artifact 审计固定契约六项及 desktop 原始四 marker（on/off first page、remote-only、wrong-host），遗漏、重复、错误文件/variant、失败状态或错误 suite/platform 均拒绝。20/20 Node（含 catalog）、13/13 Python tests 通过；待 exact hosted CI 与单独 evidence PR 才可计入两个 matrix cells。

#350 首轮 macOS native160857711500 已终止，实际执行通过 fresh profile 与 seeded Repo/Stage/Unstage/Commit、四项 Stash 旅程（9 个真实 subchecks），失败于 New worktree dialog。raw artifact17943248736 SHA256 2abd9a57511b27d6966634ecc5eedac19cb14acba9c44adf14a9b977bc6fdcfd exact source1cd83f3ad0f969cd47b7ba46fa7d3625887a882e tree5f2c1e3bbdde53b007759b1177ddaf5d3f9b37f6；失败图实际显示 clean Changes tab，与 Windows 同一隐藏 Activity panel 误判。修正已在第三 head8c70db9c 的共用 native-worktree 旅程中覆盖三平台；不另打断已开始的更正 CI，不将失败 job 计入成功。

GE-MY-005：扩展真实桌面 Chromium Watched journey，专用 synthetic store 预置三条分别 Open/Merged/Closed 的 exact URL；真实状态键切换后验证选中状态、实际列表完整 identity 和生产 IPC 的 status/完整 saved URL set；已有 Closed watch 仅在 Closed 状态显示，新的 Closed URL 验证后拒绝、无写入；Merged 新 watch 预览无写入、显式确认一次写入、确切四条 URL 跨 reload 保留，切状态不触发额外保存。原有 vertical/light 与 compact/dark add/remove/filter/reload 仍执行。首轮候选因 React Query 缓存返回已有 Merged 数据时错误要求最新 IPC 必须刚刚重新发起而失败，修正为按状态保存已观察过的真实请求集合，同时严格核对当下选中状态及 rows 和完整 URL set。第二轮实际完整 Chromium suite exit0；新增实际 WatchDialog 组件 contract：merged 明确确认前不得保存、必须重新验证来源，11/11 Vitest passed。真实 Forge backend 的 Rust watched state parsing 已有测试，待精确 hosted 后端与 case admission 独立核验；当前 renderer/contract 候选均非正式证据。

### Full backend Rust contract evidence (candidate)

在独立 E2E regression job `backend-contract`（Ubuntu 24.04，仅 GitHub hosted；同原 Rust CI 依赖与 stub dist）实际执行 `cargo test --locked` 全量 Rust backend tests，而不是仅在 Rust 文件改动时才跑 Rust gate。使用隔离 HOME/XDG、无用户 Git 配置、checkout 无持久 credentials，保存真实 stdout/stderr hash + exact source identity。固定初始 10 个真实 backend tests（GE-MY-005 5 项真实 GitLab Watch path/identity/state/filter/dedup/limit；GE-MY-006 role/account + bounded configured clipboard；GE-MR-004 LGTM 与 formal approval；GE-MR-009 identity/partial/unknown statuses）的全名，拒绝漏项、重复、ignored/failed、过滤测试、失败退出码或不足 summary。独立 Node 防虚假通过测试和 workflow YAML 验证通过；hosted Rust 实际结果尚未取得，不能当作完整 backend 或 Case proof。与已有八个 regression jobs 并行、加入 baseline-readiness 必须成功依赖，不替代原 Rust CI 或真实 native 验证。后续逐项扩展固定 backend tests，原始日志及源身份单独独立审计。

GE-MY-005 建立严格 paired contract 准入：固定实际 Vitest 七项及三条 Chromium marker（两布局原 Watch add/filter/reload/remove、真实状态切换和 merged/closed）、同源同 workflow 独立 backend-contract job 的五项 Rust Forge fixture 测试。仅有前端 mock 不代表真实 Rust adapter 可通过；contract envelope 必须含独立 backend job/attempt/artifact/report digest，与主 evidence run、exact commit/tree、发布基线匹配，不得复用前端 artifact 或伪造状态。JS 在 catalog 验收时逐项检查 report 完整性、固定 backend 名称与全量 cargo summary；Python proof PR 再通过只读 GitHub API 确认实际 backend job/attempt/artifact、读取 raw cargo harness 日志、独立确认每个唯一测试确实成功并全量无失败/过滤，核对实际原始报告与 hash。21/21 JS admission+catalog、15/15 Python 独立审计单测、11 项 backend source registration/catalog/contract registry 检查通过；精确 hosted backend 未跑，仍只是候选，不能提前准入。GE-MY-005/006、GE-MR-004/009 增加实际 Rust module 与 backend runner 候选链接；其他 Case 保持原约束。

- GE-MR-006 renderer: seven new real Chromium variants traverse production MR Changes, independently select the remote comparison and local staged/unstaged content, verify exact checkout/path/stage on synthetic bridge requests, and assert the remote snapshot and selection remain intact. Three layouts/themes exercise a uniquely matched source Worktree. Negative cases distinguish missing checkout, wrong host, ambiguous clones, and branch change during the actual status poll (local tree and selected local diff are removed, exact remote selection restored). The fixture records settled production query outcomes and observed bridge reads, not injected app state. Full local MR browser suite and all seven named markers passed after correcting a document-navigation readiness race; an earlier full retry also exposed an unrelated transient glass assertion, which passed on rerun without weakening it. These are renderer subchecks only: actual native Git/Forge behavior and hosted exact-source admission remain separate.

- GE-MR-006 admission contracts bind all seven exact renderer variants and 13 exact contract tests (including each wrong authority/host/provider/repository, aliases, ambiguity, unreadable list and stale status) independently to the raw hosted suite artifacts and exact tested/landed source. Local contract 13/13 and validator tests pass; no full layer evidence is credited until actual coherent hosted CI, independent archive audit and admission PR merge. Native admission remains separate.

- Parallel renderer expansion: actual Settings → About diagnostics uses real UI for exact 2h/day/custom ranges, invalid-range refusal, error redaction, explicit real browser clipboard copy and synthetic save boundary, with zero network requests or unintended writes. Production Markdown tests reject malicious content, forged reference and authority/scheme inputs, opt-out network, and only dispatch explicit safe opener via synthetic bridge; six variants passed locally. Production MR navigation tests real Ctrl-hover token discovery, old/new same-file exact immutable source line, context-menu reference drawer + exact changed/unchanged Peek excluding namesakes, and Quick Open unchanged exact file/line then Back; four variants passed locally and existing focused navigation contract 134/134. Both new standalone browser suites are registered in E2E regression and raw evidence evaluation; no claim of native, real external service or complete Case proof.

- GE-WT-003/004: six real Chromium variants on ChangesPanel/DiffViewer across vertical/light and compact/dark use synthetic Agent pending/reported events followed by independent Git-status responses. Verify editing pulse clears without inventing Git changes, two unique files follow only after Git evidence with exact content/line and original focus, disabling Follow Latest retains selection, re-enabling never replays old events and follows a new batch only. Actual full repo browser passed 43 registered markers and 34/34 focused existing contract tests. Still partial renderer; real native filesystem watcher, actual harness and reconnect/time behavior remain distinct.

- GE-DIF-014 additional live renderer journey: scoped find opens Search entire MR; an unchanged-file term returns no results or blob reads until explicit Include unchanged. Exact head snapshot read then result opens the correct path/line in the source pane, with Back/Forward retaining exact original and source selection. Five registered navigation variants in the full standalone browser suite passed locally; hosted actual CI remains necessary.

- Second parallel renderer expansion: GE-DIF-011 now checks actual old/new tracked workspace manifest and source revision for unbuilt workspace packages, nested tsconfig alias → re-export → leaf, and visible duplicate-package ambiguity refusal; eight total navigation markers passed. GE-GIT-005 actual 205-commit history exact pagination, normalized SHA prefix beyond initial page, full-hash clipboard/revision-specific Diff, Load more then local filter, and Tags exact target/retained selection; six new markers and focused 63/63 contracts pass. GE-NAT-005 actual stable updater UI: passive Later/explicit recheck, stale handle closure, offline error recovery, lazy exact release range with no credential data over synthetic intercepted GET, duplicate resource disposal, explicit download failures and retry without restart, unsupported app identity; nine renderer variants and existing 33/33 contracts passed, but no real cryptographic verification or install claimed. AI Review actual retained GitLab MR: one-click global/recent skill, missing pinned skill refusal, no-skill editable local and explicit metadata-only suggested prompt, stream survives section switch, exact active cancellation, failed partial persistence, current exact finding and private recheck without modifying original, stale result refused; ten actual Chromium variants and seven existing focused contracts passed. Synthetic local provider/HTTP/IPC only; each required native and provider layer still independent. All suites and named checks registered in the existing E2E regression runner.

- GE-GIT-005 additionally opens actual historical file Blame from its context menu with exact selected commit/path, verifies distinct author/source lines and Escape returning the original selected Diff. Both themes/layouts actual Chromium passed (51 total repo marker lines). The independently integrated AI renderer rerun completed ten behavioral markers but failed the owned Chromium temp-profile cleanup race; it now waits for browser exit before bounded scratch-only removal retries, retaining failure on exhaustion. Re-run entire suite before marking the corrected execution passed.

- GE-DIF-012 actual cross-Repo source picker disambiguates two same-named repos on different hosts and selects an explicit local tag, verifies immutable commit/path/line in the real RepositorySourcePanel, read-only exact source and correct tab history, no repeated tag resolution or other target reads, and exact read-only boundary commands. Full nine-marker navigation suite passed locally. The independent integrated AI retry after owned Chromium cleanup correction exited 0 with all ten actual markers; the earlier coherent 160-marker renderer run on its exact private ancestor also passed all suites and 160/160 registry checks. These local proofs do not replace hosted CI or complete matrix admissions.

- Third parallel wave: actual Tools → Compare exact local refs, near-name branch choices, ahead/behind, selected comparison Diff and read-only IPC, original exact HEAD retained (two layout variants; complete repo suite 53 markers). Actual retained MR AI Chat verifies exact selected head range, MR/repo/lens/revisions and exclusions, slash/Skill completion, same-turn steer, exact cancel/resume, queued-on-terminal dispatch once and unsupported-steering draft preservation (8 markers; 180 existing focused Contract assertions observed passing, one timing-sensitive file required a separate full rerun). Actual MR gutter draft persistence/reload/edit/cancel, one explicit exact review submit, no implicit remote write, LGTM separate from approval, approval refusal rollback then approval and revoke exact MR (3 renderer markers and 169 focused contracts). All synthetic native/provider/Forge boundary; new suites registered in regression runner, no complete native/real service admission.

- My Work production renderer with three synthetic provider/host identities sharing repository and IID independently verifies group collapse, exact deduplicated 200 records across 100+100 pages, failure cursor retry with 60 more, author/label/title intersection and clearing, and held response rejected after actual status switching. Eight actual light/dark variants and focused 20/20 contracts pass. New standalone My Work suite registered; no actual external provider evidence. The separate `PHYSICAL-ACCEPTANCE-RUNBOOK.md` and guarded physical fixture helper prepare all eight physical cells with exact case/OS/operator steps and raw artifact template; local helper 4/4 pass, device inventory presently contains only cloud environment, no physical operator/device verified or any physical case executed.

- Further parallel renderer coverage: actual Auto Scan directory trigger/cancel, identity dedup, partial warning, exact same-name selected add, failed nested-root retry, persistence/reload and no tab/open/clone side effects (six new variants; full desktop 61 and focused 17/17). Actual global workspace layout selection/cycle/drag/keyboard resize/reload, zoom boundary persistence/reset, Command Palette and Tab shortcuts, Help tab dedup/close, Chinese/English localized Help search/narrow viewport and dark contrast (six actual variants, focused 102/102); actual My Work GitHub opt-out remains across reload, no GitHub reads (two additional variants); actual remote thread Reply cancel/exact submit and own-note edit through Conversation preserving the reply (one additional marker); actual Tray popup scoped time/activity ordering, generation and stale-index rejection, exact existing Codex session, distinct checkout identities/duplicate actors and notification dedup (five variants, focused 18/18). No use of real accounts, Forge/harness services, OS notification or physical tray. Exact registered renderer subchecks are synthetic boundary local evidence until current hosted CI.

- My Work custom queue actual Add filter: invalid comma refused, duplicate label lines normalized, exact GitLab team label request and queue state, real Settings save/reload/remove, no GitHub requests while opted out; light/dark both passed in exact final 12-marker My Work suite. Scope is synthetic provider UI test only.

- Additional parallel batch: real Repo Fetch/dirty Pull/refusal+stash-reapply, named nonforce Push network/refusal/retry, fast-forward divergence hold (8 variants, focused 66/66). Synthetic repo fixture combines prior History/Compare and Sync; coherent repo rerun required for integrated source. Clipboard MR qualification independently exercises participant, unknown/invalid host/account, closed/watched, held qualification vs clipboard/account change, revalidation before explicit watch, merged watch once/reload duplicate guard (8 markers, 25/25 contract; actual backend role array proof separately). Jira actual MR preview with ambiguous/wrong account host, late response, 403, parent and sanitized safe explicit opener (5 markers,16/16 contract). Actual MR Ctrl+R incoming A→B holds old diff and exact scoped draft/private write guard until explicit Load, new line correct and unsent conversation retained, rate-limit recovery and actual browser offline Review submit held without replay on reconnect (4 markers,7/7 contract). Actual detached Repo boot/wrong-checkout guard, draft/diff reload, Move to Main cancel/retry/dedup/recover (4 markers,26/26 contract). All remote/native boundaries isolated and synthetic; no real Forge/Jira/OS window or account writes, no complete case proof.

- Stacked #351 exact 234-marker candidate (remote head `64d0d5dd61d1bd962e2b16d2dc989c6da8b1f7db`, tree `9804a40c3772d0d3de99fe3c3b7e62970bb37be7`) coherent local full renderer run actually exited 0, all 234 registry checks across all suites passed. Hosted Contract failed early on the newly registered updater `src/test/release-history.test.ts` missing from the Case candidate path array, not a product assertion failure; candidate mapping corrected and validated against the exact assertion registry and file existence locally. Subsequent integrated Repo Compare+Sync combined actual Chromium full suite passed 61/61 exact repo markers; further four standalone suites passed 21/21 exact actual marker evaluation. Keep #351 draft while #350 native baseline is unmerged; only verified exact hosted runs and admission audits credit matrix cells.

- Additional P0/P1 renderer wave: exact MR add/delete/modify/rename line/count/path/base/head, unknown binary safe placeholder and Markdown rendered/raw immutable content (3 markers; 27/27 contracts); exact MR entry from My Work, URL, ActivityDock notice and browser handoff across same IID/host/path/clone ambiguity, late navigation suppression and tab dedup (8 markers, 51/51 contracts); exact dirty branch cancel/refused Bring/explicit stash-reapply, SHA stash preview, Apply retaining stash, Discard cancel, Pop and single-file discard preserving sibling (6 actual focused markers, 84/84 contracts; full combined repo rerun needed after integration); actual AI finding drafts private/reload/dedup, stale revision gated, exact one explicit positional Forge submit and whole-review comment confirmation/receipt/repost cancel (4 markers,104/104 contracts); actual shipped extension JS + app handoff handler and Settings host enable/revoke/automatic policy across simulated Chrome/light and Edge/dark, same-IID separate identities and correct foreground/background tab dedup, rejected invalid or disabled host (8 markers, Node 3/3 and Vitest5/5). Real Chromium on synthetic native/provider boundaries; OS extension install/framing, real Forge/agent operations and complete matrix admission remain separate. Exact final browser-handoff run passed after navigation-ready root guard.

- GE-APP-001/002 actual full App source entry `src/main.tsx` → App in Chromium: missing Git Retry then empty Welcome, actual repository picker/open/reload/reopen without duplicate recents/tab; legacy alias/pin/remembered Worktree with malformed sibling retained, actual alias edit on corrupt/truncated settings visibly refuses save and does not write/destructively clear data. Four actual renderer checks and 106/106 focused contracts pass. This larger App fixture runs real production source via Vite development compilation/styles (production bundle exceeded local memory under concurrent builds), explicitly not packaged or OS restart/native migration proof; both actual package/native regression and broader migration evidence remain required.

- Actual PNG old/new decoded pixels and fullscreen dismissal, SVG Text/Image exact both revisions and decoded colors, oversize/HTML masquerade safe rejection with old side preserved, and add/delete Full File missing-side exact base/head provenance/persisted preference: four new markers in complete seven-marker diff-media Chromium suite; 12/12 focused contract tests. Native size cap not proved by synthetic refusal. GE-WT-001 real Worktree dialog cancellation, failed creation no phantom row, retained exact base `release/next` and manually typed branch/path, successful explicit retry and actual linked checkout opening, primary checkout remains exact: four focused real Chromium markers and 85/85 contracts. Coherent prior repo suite including Sync/Compare/Branch/Stash passed 67/67 before these additions. Actual filesystem Git remains independent.

- Actual MR metadata and Conversation renderer verifies distinct author/assignee/reviewer/labels, exact source/target branch and MR link copy in wide+compact popover, pipeline known success/failed/empty/unknown separated, unknown reviewers/approval read errors disable false success/approval and no implicit writes; real Markdown link/code/raw copy, collapse/expand preserves focus and Discussion thread/replies. Eight actual light/dark variants and 9/9 focused contracts passed. Synthetic Forge/clipboard and native stores only; full MR detail image/layout and native/provider evidence remain separate.

- #351 263-marker hosted run 52038423491 Linux job160901232583 failed after actual native Copy repo name/path operations and original repository tab restoration, before recording their complete journey, due waiting for `No local changes` while original had All Files inventory. Raw artifact17947512103 SHA256 `d31d231df2591f391c50c2bc77e1bdecbeab011ddf07aee72d3a6492d5f20393`, exact source `3a5395552edb9d1fffc90e19d9fd3f63431cf301` tree `5a1fc67e2befab1dfdf93984afcf524f103fb5e1`, actual failure screenshot shows unchanged file inventory and "No changes to review". After exact clipboard tests restore actual repo, explicitly choose visible All files switch off on independently clean checkout; require real Changes-only scope and original clean controls before subsequent Stash/Branch tests. This corrects test readiness; no Git write or state injection, and failed hosted run remains failed. Actual Rust backend full `cargo test --locked` passed 4,761/4,761 on that same hosted run, ten named candidate assertions, artifact17947312281 SHA256 `766c494c824a7950c53b45e335582f3d0b42827511ce8049fe04888fabcf511a` independently downloaded and verified. Do not grant matrix credit from incomplete run.

- Actual Repo → Tools → Agent Session verifies reported costs vs omitted unknown and explicit zero, Best-of-N estimate/cancel without execution, duplicate terminal/return/retry ledger, actual app-owned original Codex follow-up/retry exact native session/checkout and missing session-ID refusal. Six real production renderer markers, 17 targeted contracts passed. Main/SubAgent token split and external Codex review continuation are not claimed supported or tested. Actual App source stale Repo → Locate → cancel and confirm relocation (Vite dev source compiler), production migration dedup of old raw/.git PR IDs with new precedence, exact origin/upstream review drafts/foreign records, Watch/alias/pin/layout retained, corrupted review notes excluded without erasing original and save-error rollback persists after reload: three actual Chromium variants, 87 focused contracts. Native installation, cross-process locks and actual session migration remain separate.

### Additional parallel renderer candidates and shortcomings

The added tests drive real production Chromium components against synthetic,
isolated IPC/Forge/session data. Coverage remains partial by layer. The register
must not be read as a list of complete E2E Cases. Native/packaged/physical and
paired performance requirements remain independently gated.

- Repo open/clone: actual pick/cancel, invalid folder and denied clone, explicit
  retry/precise target and persisted recents. MR subviews retain exact commit,
  file and minimized search; Repo MR/Issue list filters/pagination/open late item
  and cancel/confirm Issue creation (synthetic Forge, no real write).
- Updater scheduled wake, offline backoff, deduplicated native-focus events and
  resource disposal are real renderer assertions with synthetic clock/IPC;
  actual OS resume and signed installation remain unproven by these assertions.
- Tools integrations exercise terminal intent, GitLab artifacts/security
  findings, TODO and CI exact IDs/pagination/confirmation; no external command
  or pipeline was actually invoked. Actual MR network reconnect refresh retains
  old private draft and comparison until explicit adoption; nonzero scroll
  retention is **not** claimed.
- Actual 104-file renderer performance collected 5 samples per three layouts,
  including P50/P95, idle CPU task time, aggregate Chrome tree RSS and bounded
  mount/read counts. This is not a native cold-start or same-host paired
  refactor comparison.
- Actual Tray renderer proves active Worktrees first, independent remembered
  Worktree/MR time ranges, stale generation refusal, exact reordered index and
  main receiver navigation. Native popup positioning and hardware integration
  remain independent.
- Chromium AX verifies accessible zoom labels, keyboard focus, focus trap,
  actual MR search dialog Escape restores toolbar focus. **Known existing
  Command Palette gap:** starting with Zoom in focused, Ctrl/Cmd+K opens the
  named modal and correctly traps focus; Escape dismisses it but focuses
  document body, not the invoker. The palette marker covers initial focus,
  containment, and dismissal only. Do not count focus return, native screen
  reader, or the whole GE-NAT-008 Case. Proposed follow-up should independently
  prove cancellation focus restoration while preserving the destination focus
  for executed navigating commands.
- Fixed layer policies require independently audited raw artifacts, exact
  source, exact required marker sets, and actual full successful jobs. The
  Windows packaged shell policy is isolated pending fully qualified exact
  artifact/landed evidence; no new matrix cell is automatically admitted.

### Native supplemental candidates

The six independent disposable Linux native scenarios are a separate matrix:
preferences, profile restart, file-only clone, Diff keyboard/caret, native
Agent process bridge, diagnostics privacy. The original cross-platform core
native suite remains independent. Each expanded job builds the exact App,
starts an actual WebKit WebView and uses its own private fixture and Xvfb.
After the build, a verified separate network and mount namespace with only
loopback and no external routes is required, with exact unprivileged fixture
user and inherited authentication environment removed. A failure to establish
isolation is a test failure, not a skipped or simulated pass.

Each independent job stores its raw native evidence and namespace proof,
with an attempt-specific scenario artifact name; failure in one does not
suppress the other scenarios. The native App profile restart verifies manual
reopen and durable preferences, not automatic tab restoration (not currently
provided). Agent uses actual Tauri IPC and a synthetic local executable,
not actual provider UI/credential/network proof. Clone requires a local
file-only origin and exact checkout, no real Forge calls. Diagnostics uses
strict isolated synthetic malformed storage with explicit clipboard action.
Diff uses its own second isolated repository and verifies no Git mutation.
No expanded scenario result is counted automatically as full native Case,
OS physical, or whole-product evidence.

A separate offline cryptographic verification report covers six actual
0.15.110/0.15.111 signed update packages using exact bytes and the authenticated
stable fork public key, including negative signature/version tests; it does
not constitute OS code-signing trust, installed update/rollback or formal
Case admission.
