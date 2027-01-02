# Settings、键盘与导航

从齿轮、命令面板或快捷键 **⌘,**（macOS）／**Ctrl+,**（Windows 和 Linux）打开 **设置**。各个入口共用同一个设置标签页；有分区链接时会直接定位。切到其他工作标签后，设置标签保留并记住所处分区。可从标签关闭，也可以在它激活时按 **⌘W／Ctrl+W**。用 Tab 聚焦后台设置标签的关闭按钮并按 Enter 后，焦点会返回当前选中的工作标签。有未保存更改时，切走或关闭仍会提示。设置分区栏直接接在应用标签栏下方。面包屑显示当前分区，不再重复展示大标题。

左侧固定导航按「应用」「Git 与工具」「AI 与自动化」「帮助」分组。隐藏 AI 功能后，AI 分组也会隐藏。外观设置（主题、界面语言、缩放和工作区布局）立即生效；快捷键等需要保存的更改会在底部显示「保存更改 / 放弃」操作栏。

![General 设置及设置侧栏入口（布局参考）](../assets/screenshots/core-settings-general.webp)

| 模块 | 在哪里调整 |
| --- | --- |
| 默认行为与可见功能 | **General**：如隐藏 AI、复制 GitLab MR 链接后的打开行为 |
| 主题与视图 | **Appearance**：按实际界面设置主题或外观 |
| 模型与扩展 | **AI**、**Slash Commands**、**MCP Servers**、**Automations** |
| Git 与工具链 | **Accounts**、**Git**、**Syntax**、**External editor**、**Terminal** |
| 通知、版本与诊断 | **Notifications**、**About**；打开 About 会自动检查更新 |

![应用内快捷键速查面板](../assets/screenshots/shortcuts-readable.webp)


## 隐私

已移除分析功能的 GitEverything 正式版本不会向产品分析服务发送使用统计、会话录制或自动崩溃报告。诊断日志可在 **About** 手动导出。远端操作、更新检查、已配置的 AI 和服务集成仍会连接其所需服务。**General → Fetch link previews** 控制悬停或键盘聚焦外部链接时，是否访问该网站以生成预览。具体说明及版本适用范围见[隐私政策](https://github.com/flowforever/GitEverything/blob/master/PRIVACY.md)。

## 工作区布局

在 **Settings → Appearance → Workspace layout** 选择横排标签、竖排标签（展开）或竖排标签（收起）。这与标题栏的布局按钮共用同一项设定；切换后保留已打开标签、当前选中项和展开侧栏的宽度。Horizontal 标签宽度跟随图标、标题及关闭按钮，长 MR 标题在上限内展开，超长标题尾部截断；标签过多时可横向滚动。

将展开的 Workspace Sidebar 分隔线拖到最小宽度即进入 Compact 模式；向右拖动 Compact 分隔线则恢复展开并继续调整宽度。布局切换按钮会记住上次展开宽度。键盘聚焦分隔线后，可用 Home 收起、右箭头展开，或用左右箭头调整宽度。

![Horizontal 短 MR 选中标签，标题和关闭按钮紧邻](../assets/screenshots/workspace-horizontal-short-tab.webp)

[长 MR 标签深色模式](../assets/screenshots/workspace-horizontal-long-tab-dark.webp)

## 界面语言

在 **Settings → Appearance → Interface language** 选择 **跟随系统 / English / 简体中文**。保存成功后立即更新界面，无需重启。跟随系统模式会为简体中文系统使用中文，其他未支持的系统语言回退到英文。菜单中未翻译的部分、原生系统对话框、代码、分支名、评论和工具输出不会被自动翻译。

外观提供 **22 套主题**：十一套浅色、十一套深色，包括 **Apple Neutral Light / Dark**。新安装默认 **跟随系统**，使用 Apple Neutral 浅色和深色；既有主题和浅深色记忆保持不变。原有二十套主题保留各自的强调色，统一采用连续窗口背景和无渐变选中项。原白色工作区变体已取消，既有选择会自动迁移到对应的浅色主题，保留强调色和深色记忆。**跟随系统** 独立记住浅色、深色选择，重启后仍生效。状态色及 Diff 新增、删除配色不变。



**深色主题示例**

![MR Changes · Dark](../assets/design-reference-dark/mr-files-compact.webp)

![Repositories · Rose Dark](../assets/screenshots/repositories-rose-dark.webp)

![My Works · Deep Ocean](../assets/screenshots/mywork-deep-ocean-dark.webp)

![Appearance 外观设置中的主题、Workspace layout、界面语言和缩放](../assets/screenshots/core-settings-appearance.webp)

## 快捷键

快捷键速查窗口会调暗背景，不再模糊背景；操作名称与键位采用不同的字形，便于扫读。

![Keyboard 页面：查看和修改绑定](../assets/screenshots/core-settings-keyboard.webp)

在 **Settings → Keyboard** 看当前绑定；默认键在不同平台可能不同，也允许重绑定。macOS 用 **⌘W**、Windows/Linux 用 **Ctrl+W** 关闭当前仓库、Review 或设置标签。打开命令面板搜索可用操作时，优先看应用展示的绑定。按 **Esc** 关闭命令面板后，如果原控件仍可用，键盘焦点会回到此前的文件改动行或输入框等控件。

**About** 显示应用版本和工具链安装/登录状态。打开此页时，GitEverything 会立即检查更新；如果已有检查在进行，会等待同一次检查的结果。也可以点 **检查更新** 重试。

![About 的自动检查更新间隔和已安装版本](../assets/screenshots/core-settings-about.webp)

正式版可在此页的 **自动检查更新频率** 选择每 1、2、4、8 或 24 小时检查，默认每 4 小时。修改即时保存，只影响应用运行时的后台检查；打开 About 仍会立即检查。

在正式版升级弹窗中，展开 **查看更新内容**，可按从新到旧查看已安装版本之后、待升级版本及之前的更新说明。说明按需加载。完整记录暂不可用时，应用可显示近期版本；点 **在 GitHub 查看发布记录** 可查看完整列表。说明不影响下载或验签。

启动已安装的新版正式版后，**新版本更新** 会自动显示自上次实际运行版本以来（含跨过的版本）的更新。完整说明加载后选择 **继续** 或关闭，确认后不再重复弹出。说明缺失或无法加载时，选择 **稍后** 退出不会标记已读，可在 **设置 → 关于 → 新版本更新** 重试或再次打开。首次观测安装、版本不变或降级不会弹出新的更新提示。已加载的完整说明可离线查看。

CLI 未登录会影响对应远端操作，但 GitEverything 正式版检查更新不依赖 `gh` 登录。见[常见问题](troubleshooting.md)。

### 诊断日志

在 **设置 → 关于 → 诊断日志** 选择 **最近 2 小时**、**最近 24 小时** 或按本地时间选择 **自定义范围**。点 **生成日志报告** 查看纯文本，再复制或另存为 `.txt`。如需反馈，可以自行把文件附到 GitHub Issue；GitEverything 不会自动上传或附加报告。

桌面应用在容量上限内最多保留 30 天的启动、更新、界面错误和代码导航等诊断事件。Go to Definition、Find References、Quick Open 和 Peek 的记录包含操作及阶段代码、结果和失败类别，并在可用时记录有上限的耗时及读取数量。报告也包含 UTC 时间、应用版本和平台，不包含原始报错、凭据、目录路径、仓库或符号名称、API 请求或响应内容、代码或聊天内容。建议先复现导航失败，再生成报告，以包含最近一次操作。较大的可见 Diff 也会记录分档的渲染就绪状态和有上限的耗时。开始事件没有对应的就绪记录是排查卡顿的线索，不能证明原因；渲染进程阻塞或被终止时，诊断事件可能无法写入。

## Activity & notifications（活动与通知）

在 Horizontal、Vertical 或 Compact 布局中，点击窗口右上角全局搜索图标之后的 **Activity & notifications** 铃铛。只有存在未读通知时才显示数字，正在执行任务时显示小型进度图标。悬停不会将通知标为已读；点击铃铛或使用命令面板打开收件箱，按 Esc 关闭。底部不再有单独的活动栏。Repo 的 **Notifications…** 独立设置仍在 Tools 菜单中。

![Vertical 的 My Works 右上角通知浮窗](../assets/screenshots/activity-top-vertical.webp)

![Compact 深色 Repositories 通知浮窗](../assets/screenshots/activity-top-compact.webp)

![Repo Changes 无未读通知时仍保留入口](../assets/screenshots/activity-top-repo.webp)

## 顶栏标签页导航

按 Mac 的 **⌘/**、Windows/Linux 的 **Ctrl+/**（或自定义快捷键），也可通过命令面板打开快捷键速查；顶栏不再单独显示快捷键图标。悬停标签或关闭按钮可查看当前键位。用 **⌘/Ctrl+Shift+[ / ]** 切换标签，选中的标签会滚到可见；当焦点在标签上时也可用 **← / →**。**⌘/Ctrl+Shift+M** 打开 **My Works**，**⌘/Ctrl+T** 打开 **Repositories**。仓库内原有的 **⌘/Ctrl+数字** 不变。

## 本地 Agent 集成

![Agent 集成中的已连接工具及开启的自动跟踪开关](../assets/screenshots/settings-agent-01543.webp)

在 **Settings → Agent 集成** 为 Codex 或 Claude Code 选择 **连接**。确认前可查看配置文件路径和新增 Hook，已有 Hook 不会被覆盖。Codex 需要在桌面的 **Settings → Hooks** 或 CLI 的 `/hooks` 审核并信任；如果使用自定义 Codex Home，可指定对应目录。设置下方的跟踪方式后再运行一次编辑；只有收到真实事件才显示上次事件。**断开**只移除 GitEverything 添加的条目。Codex 自动安装支持 macOS、Windows 和 Linux；Claude Code 自动安装支持 macOS 和 Linux。Agent 和 GitEverything 需在同一台机器上运行。

在 **跟踪的仓库** 打开 **自动跟踪已添加的仓库** 后，GitEverything 会显示已添加仓库及其关联 worktree 的编辑活动；之后新加入的仓库也会自动纳入。移除仓库后不再跟踪，除非同一 Git worktree 组的另一个 checkout 仍在列表中。开关默认关闭，关闭后恢复原有手动选择。编辑事件不会自动加入仓库。

## 扩展平台预览

扩展开发者请查看[扩展开发者指南](extension-development.md)。该页说明集成 Preview 源码及明确不可用的 Runtime/Harness 边界，不表示正式版已支持。

独立重构 Preview 的 **Settings → Extensions → 宿主管理的 Harness 集成**
展示固定的 OpenCode 和 Pi Agent 就绪状态。Pi Agent 显示 **Pi Agent 激活暂不可用**，
尚无可执行入口或默认 Harness 设置操作。**打开 AI 设置** 仍是现有 OpenCode
配置入口。**本地 Companion 上下文** 只通过原生选择器准备 Checkout，十分钟后
或窗口关闭时失效；不会验证 Provider 账号、建立连接、启动进程或取消 Run。
准备本地上下文后，在 Pi Agent 行点击 **刷新 Pi 观察状态**，再点 **选择可执行文件**。
系统文件选择器和独立的 **Observe only** 确认仅保留指定候选文件的元数据，不证明它是
Pi 或其 Node 依赖。刷新会重新验证候选文件和 Checkout，**撤销 Pi 观察** 会清除
本次观察，不会启动进程、连接 Provider 或开启任何权限。
此说明仅适用于独立 Preview，不代表正式版本。

OpenCode 行同样提供 **刷新 OpenCode 观察状态**、**选择 OpenCode 可执行文件** 和
**撤销 OpenCode 观察**。两者的原生确认和观察状态彼此独立，撤销一个不影响另一个。
仅观察候选文件元数据，不验证 Provider、建立连接或授权执行；现有 OpenCode Core
集成和 AI 设置不变。

## 浏览器集成

macOS 和 Windows 用户可在 **设置 → 浏览器集成** 为 Chrome 或 Edge 点击
**安装**。GitEverything 准备本地插件目录、注册本地通信服务、复制目录路径，
并尝试打开浏览器扩展页面。开启 **Developer mode**，点击 **Load unpacked**，
选择该目录。不需要注册浏览器商店账号；企业管理的浏览器可能禁止本地插件，
GitEverything 不会修改浏览器安全策略。

已配置的 GitLab 主机默认开启。安装时插件仅请求这些主机的浏览器权限，
**Load unpacked** 后自动连接。浏览器标签页首次进入 MR 时仅同步一次；切回、刷新、
评论、编辑或切换同一 MR 的内部视图均不会再次唤醒 GitEverything。导航到不同 MR
时才会重新自动打开，无需弹窗。**Open MR in GitEverything** 仍可手动打开已经打开过的 MR。
在设置中可单独关闭任意主机。**自动打开 GitLab MR** 默认开启，并将
GitEverything 切到前台。若希望不切换应用，可开启 **在后台打开**。插件仅向本地应用发送规范化的 MR 链接，不收集 Token、Cookie、
源码、网页内容或无关浏览记录。为避免后台服务休眠后重复打开，插件仅在浏览器会话内存中
保留每个标签页当前 MR 标识的哈希值；离开 MR、关闭标签页或结束浏览器会话后清除，
不会持久保存或同步 MR 浏览历史。现有 GitLab CLI 解析器不支持非默认服务端口。

旧版本插件或新增 GitLab 主机时，点击 **更新插件**，在浏览器重新加载并允许
浏览器请求的权限。旧版未选择任何主机的安装将在更新插件时采用新默认值，
已有非空主机选择则保留。首次更新旧插件时默认切换到前台打开，之后仍可开启后台打开。
在设置中点击 **刷新** 可查看本地通信的最近连接时间。
**断开连接** 会撤销本地
通信授权；浏览器插件需在浏览器中单独移除。

## Jira 连接

在 **设置 → Jira 连接** 选择 **添加 Jira 连接**。Jira Cloud 使用站点、邮箱和 API Token；Jira Data Center 使用 HTTPS 基础网址（例如 `https://jira.example.com/jira`）和个人访问令牌。**测试并保存** 会验证账号，并在本地加密保存凭据，重启后无需重新连接。如果之前用的是钥匙串，点 **编辑**，重新输入一次原 Token（Jira Cloud 还需输入账号邮箱），再点 **测试并保存**。GitEverything 不会读取或删除旧钥匙串条目。加密凭据和密钥独立于设置保存。如果他人同时取得加密记录和单独存放的本地密钥，仍可读取凭据。应用通过 API 加载项目并在本地缓存。应用运行时每六小时刷新，重新打开或唤醒后补查。若多个站点有同一项目 Key，优先使用 **设为默认** 的站点。**断开 Jira 连接** 会删除已保存的凭据并清除当前账号的工单视图。**从列表移除** 不会删除明确使用该连接的仓库配置或凭据。自托管实例需要可通过本机网络或 VPN 直达，且 TLS 证书受到信任；应用不会跟随重定向。
