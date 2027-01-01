# 安装、登录与升级

My Works、Repositories 与 Repo Detail 加载时仍保持实际工作台的工具栏、列表与面板布局；中性的骨架表示正在读取，而非错误显示为零条记录或空仓库。

![My Works 加载中](../assets/screenshots/loading-mywork.webp)

![Compact 布局 Repositories 加载中](../assets/screenshots/loading-repositories-compact.webp)


![首次打开仓库：打开、克隆或创建本地仓库](../assets/screenshots/core-repositories.webp)


工作台、MR 和 Repo 的 Tab 组使用统一的主题色玻璃选中效果。切换页面不会滑动、缩放文本或叠加旧画面。菜单与弹窗采用轻量锚点动效，保留键盘和 Escape 行为，并遵循系统减少动态效果和降低透明度的设置。


![浅色主题实际 Tab 动效](../assets/screenshots/glass-workspace-light-motion.gif)

![深色主题实际 Tab 动效](../assets/screenshots/glass-workspace-dark-motion.gif)

![浅色锚点菜单实际动效帧](../assets/screenshots/glass-dropdown-light.webp)

![深色弹窗实际动效帧](../assets/screenshots/glass-dialog-dark.webp)

## 下载并打开

安装后，认准纸白底、深红分支和深色 AI 星芒的 GitEverything 图标。系统使用浅色或深色外观时，图标保持一致。

从 [GitEverything 正式版](https://github.com/flowforever/GitEverything/releases/latest) 的 Assets 下载和系统匹配的文件。不要把带 `.sig` 的文件当作安装包。

| 系统 | 文件与操作 |
| --- | --- |
| macOS（Apple 芯片和 Intel） | 下载通用 `.dmg`，打开并把应用拖到 Applications。 |
| Windows x64 | 下载 `.exe`，运行安装向导。 |
| Linux x86_64 | 下载 `.AppImage`，赋予执行权限后运行。 |

从 GitHub 确认下载的是 fork 的官方发行文件。macOS 安装包使用临时签名、没有 Apple 公证；Windows 未做 Authenticode 签名。系统可能提示无法验证开发者。按组织的设备策略处理，不要全局关闭系统安全检查。更新器的签名校验和操作系统安装包的信任提示是两回事。

在 macOS 上，按住标题栏空白处即可移动主窗口，即使没有打开仓库或审查标签页。

## 排列工作标签

侧栏收起时，右键点击仓库或评审标签，选择 **关闭标签页**。普通点击只会切换标签。macOS 按 **⌘W**、Windows/Linux 按 **Ctrl+W** 可关闭当前仓库或评审标签；未连接本地仓库的 GitLab MR 标签打开连接提示时也能关闭。

![竖排标签与 My Works 队列选择器](../assets/screenshots/vertical-tabs-my-works.webp)

![收起竖排左栏后，MR 操作与内容区对齐](../assets/screenshots/vertical-tabs-review-compact.webp)

![侧栏保持收起时，在仓库页查看我的工作队列菜单](../assets/screenshots/vertical-tabs-my-works-flyout.webp)

![Vertical 展开侧栏使用相同 Work Queues Hover Popover](../assets/screenshots/vertical-tabs-my-works-flyout-expanded.webp)

[Compact 深色队列浮层](../assets/screenshots/vertical-tabs-my-works-flyout-compact-dark.webp)

同一个远端仓库的标签集中排列，仓库标签位于该仓库的 MR 标签之前，三种布局均一致。

默认使用横排标签。点击标题栏的 **使用竖排标签**，可把 My Works、Repositories 和已打开的标签移到左侧。Vertical 和 Compact 模式下，MR Detail、Repo Detail、My Works 和 Repositories 的操作集中在单行顶栏并与右侧内容区对齐，不再重复显示窗口标题。MR 完整标题仍可在 Conversation 和标签预览中查看。悬停或键盘聚焦仓库或 MR 标签，可查看完整标题、仓库路径或 MR 编号与来源。「我的工作」和「仓库」也会显示各自的快捷键。收起侧栏时，项目标签的文件夹图标内显示仓库名首字母，审查标签仍显示 MR 编号。较长的编号会省略感叹号或只显示末尾数字，在浮层里仍能看到完整编号。macOS 上仍可以拖动标题栏空白处来移动窗口。

仓库名和 MR 编号按远端仓库的完整路径使用固定配色，不受本地克隆目录影响。三种布局沿用同一配色，当前标签另外使用同色浅底和描边；没有远端信息的仓库保持中性色。

每次点击同一个布局按钮，依次切换「横排 → 竖排展开 → 竖排收起 → 横排」。Vertical 和 Compact 均在 My Works 提供同一个 hover 队列浮层，页面工具栏保留队列选择器，不再显示独立展开箭头或重复的常驻队列列表。GitLab 连接在设置中管理。在任何工作区页面都可以打开队列浮层。切换布局不会关闭标签或重置队列和筛选条件，应用记住布局和侧栏宽度。

竖排展开和收起模式使用有柔和主题色的浮动侧栏，不再使用贯穿窗口的分割线。界面文字使用系统字体，代码仍使用等宽字体。切换工作区页面时直接替换旧页面，不叠加新旧文字。布局切换按钮在三种模式下都固定在标题栏左上角（macOS 窗口三色按钮右侧），图标表示当前布局。三种布局的标题栏右侧都提供放大镜全局搜索入口。按 Cmd/Ctrl+K 可搜索已添加仓库和已连接账号中的工作项、分支、提交、文件路径、已提交内容、工作区改动、Session、Extension、具体 Settings 控件、用户指南和命令。结果按类别排序；代码内容使用当前提交快照的字面匹配，大型改动或服务端分页限制可能产生部分结果。选择 Settings 项会定位并短暂高亮对应控件；隐藏或条件设置可能不可用。GitHub 和 GitLab 仓库工作项及 Bitbucket Cloud Pull Request（包括 Open、Merged、Declined）可继续搜索下一页（标题、描述及元数据）；Bitbucket Cloud 不支持 Issue。可勾选较慢的讨论搜索。继续搜索远程页面可读取后续 GitHub 评论、Review 评论、GitLab discussion 线程及回复和 Bitbucket Cloud 已发布 PR 评论分页（不包含待发布及已删除评论）。无法读取、已变更、超大内容或不支持的分页仍可能为部分结果；Bitbucket 讨论仅对待继续的 PR 执行有界读取。支持已加载的本地 Session 对话搜索及定位对应轮次；不包含外部 CLI 历史、所有历史文件版本或完整历史仓库索引。Quick Open（Cmd/Ctrl+P）及上下文搜索快捷键保持不变。展开和收起侧栏底部不再固定 User guide 和 Settings 按钮，通过命令面板或快捷键打开，macOS 应用菜单也可打开设置。重复打开会选中已有标签页；展开模式明确分隔 Workspace 和 Open tabs，也可以在 **Settings → Appearance → Workspace layout** 直接选择。竖排左栏展开时，拖动右边缘可调整宽度，应用会记住上次设置。在两种竖排布局中，将鼠标移到 **我的工作** 上会显示队列菜单。可将鼠标直接或斜向移入菜单选择队列，移开 My Works 和菜单后自动关闭；点击 My Works只切换到「我的工作」。键盘聚焦或按右方向键也能打开菜单，再用方向键和 Enter 选择。按 Esc、点击菜单外或打开 MR 都会关闭菜单。

「团队合并请求」是默认的标签筛选项，保留已配置的 Team 标签。可在 My Works 点 **添加筛选项**，填写名称和最多六个 GitLab 标签，每行一个。合并请求命中任一标签即可显示。选中自定义队列后，可以点 **编辑筛选项** 修改名称、标签或删除该项。Vertical 和 Compact 可从 My Works 工具栏的队列选择器旁添加。

页面缩放只改变内容区域的大小，标题栏和竖排左栏不会跟着缩放。Cmd/Ctrl + 滚轮和触控板双指捏合都不会缩放页面；双指滚动，以及原有的放大、缩小和重置快捷键仍可使用。

键盘焦点在竖排标签组时，用上/下方向键或 Home/End 切换组内标签。两种布局都保留全局上一标签／下一标签快捷键和 **Open in New Window**。

## 打开仓库和连接代码托管平台

1. 确认系统能运行 `git --version`。
2. 打开 **Repositories**，选择已有本地仓库或克隆。只是查看/提交本地改动，不必登录远端平台。
3. **GitLab** 使用系统的 `glab`。执行 `glab auth login`，自建实例选择实际的 GitLab 主机；执行 `glab auth status` 验证。
4. **GitHub** 使用 `gh`：执行 `gh auth login`。GitHub Enterprise 可用 `gh auth login --hostname <host>`，主机应与仓库远端一致。
5. **Bitbucket Cloud** 在 **Settings → Accounts** 添加对应凭据。不同平台可用的筛选、审查和 CI 操作不完全相同。

不要把令牌、密钥或受限仓库的代码粘贴到公开 issue 或手册截图里。

![About 中的版本和 Check for updates](../assets/screenshots/core-settings-about.webp)

## 升级正式版

正式版启动时会检查更新。运行期间，从上次成功检查开始计算，达到设定的间隔时再查（默认四小时，可在 **Settings → About** 修改）。电脑休眠时不检查，也不会为了检查唤醒电脑；如果已到检查时间，电脑恢复或切回 GitEverything 后会补查。检查失败不会重置检查间隔的计时。发现新版时，标题栏显示可用更新；也可以在 **Settings → About** 手动检查。

确认下载后，应用会验证更新签名，再交给系统安装。在 macOS，下载和验证完成后会打开 DMG 并退出当前实例；把新版拖入 Applications 覆盖旧版，然后从 Applications 重新打开。在 **Settings → About** 核对版本。预览版与正式版的更新渠道不同，不能只靠版本数字判断能否直接升级。
