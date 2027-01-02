# Review Page 与 AI Chat

MR 加载期间，Conversation、Commits、Changes 与 AI Review 保持紧凑布局，并使用中性的占位骨架。加载画面不会假装 MR 已开启、Pipeline 已通过，或 Merge / Checkout 操作已可用；数据确认后才显示实际状态、数量与操作。

![MR Conversation 加载中](../assets/screenshots/loading-mr-conversation.webp)

![深色 Compact 布局 AI Review 加载中](../assets/screenshots/loading-ai-review-compact.webp)

![Changes 双栏 Diff 加载占位](../assets/screenshots/loading-mr-changes.webp)


独立 MR 窗口使用同一个紧凑单行工具栏，不重复显示标题。完整 MR 标题仍在 Conversation 和系统窗口名称中。拖动工具栏空白区域可移动窗口；右侧的 **Move to Main Window** 图标可将 Review 移回主窗口，也可以把图标拖到主窗口标题栏。

![独立 MR 窗口单行工具栏（合成数据的实际浏览器渲染；系统窗口按钮不在截图内）](../assets/screenshots/detached-mr-compact-header.webp)

文件列表和代码视图的标题栏使用等高的紧凑控件，保留行号、语法配色和 Diff 的增删语义色。

目录树中，同一显示层级的文件与文件夹图标对齐（包括合并显示的目录路径）。缩进与细目录引导线随面板宽度调整。名称超长时仅在末尾显示省略号，悬停可查看完整路径。选中文件使用背景高亮，不再显示左侧粗线。

在目录树视图中，点击树状图标旁的**收起全部目录**或**展开全部目录**，不会切换当前打开的文件。点击**定位当前文件**可在平铺或目录树视图中滚到正在查看的文件；目录树视图只展开该文件所在的目录。

Review 工具栏的 **Open locally** 文件夹图标打开菜单，菜单分为 **Main Worktree** 和 **MR Worktree** 两组，分别显示路径，两组都可用 **Open in GitEverything** 或 **Open in VS Code**。悬停可查看截断的完整路径。如果还没有 MR Worktree，选择应用后需确认目标路径，才会创建并打开。

按 **⌘R / Ctrl+R** 刷新当前 MR。加载新数据时保留当前 Review 界面。

切回已打开的评审标签页时，当前分区、选中的文件和草稿会保留。分区标签右侧的小转圈表示正在后台刷新。GitLab 同一提交版本的信息可局部更新；如果源分支有新提交或比较的目标分支发生变化，等新 Diff 准备好后，点 **载入新变更** 才切换。刷新失败可以点 **重试刷新**，不用离开页面。

打开 MR 的时候，GitEverything 会检查已添加的仓库。如果完整 source repository 身份及 source branch 精确匹配唯一的本地 Worktree，Conversation 会显示 **Local worktree linked**（悬停可查看 checkout 路径）。未能读取来源、匹配不唯一或 Worktree 已删除时不会自动选错。若有关联 Worktree 的未提交改动，Changes 文件列表中会显示独立可折叠的 **Local Changes** 树。选择文件后，可分别查看 **Staged** / **Unstaged** 只读差异；**Back to MR changes** 返回远端 MR 对比。Local Changes 不提供 MR 行评论或暂存操作，打开 MR 不会自动切换分支或修改 checkout。页面可见时会自动刷新本地状态。

![MR 中独立于远端 Review 文件树的 Local Changes (Vertical)](../assets/screenshots/mr-local-changes-vertical.webp)

![MR 中独立于远端 Review 文件树的 Local Changes (Compact)](../assets/screenshots/mr-local-changes-compact.webp)

![Changes 差异视图与右侧聊天栏](../assets/screenshots/core-review-files-chat.webp)

![Review Page 的 Conversation 时间线、上下文和 LGTM](../assets/screenshots/core-conversation.webp)

![在 Changes 的 diff 中展开行内讨论](../assets/screenshots/review-discussion-01543.webp)

![当前文件标题右侧依次是增删行数、改动导航和视图切换](../assets/screenshots/review-inline-file-header.webp)

![合并、检出组合按钮与讨论操作](../assets/screenshots/review-action-buttons.webp)

![提供方、模型选择器与 AI 评审操作](../assets/screenshots/review-ai-pickers.webp)

在 **Changes（更改）** 的文件列表中，点布局图标即可在完整路径列表和目录树之间切换，图标会显示当前布局。**全部文件 / 仅改动** 使用不同图标独立切换文件范围。切换布局不会改变选中的文件和差异。右键文件选择 **复制文件路径**，可复制相对于仓库根目录的路径。两种范围均使用 GitLab 的文件类型图标及文件名映射；展开与收起的目录使用不同的中性文件夹轮廓。悬停或用键盘聚焦文件行可查看完整路径。未改动的文件打开只读预览，不显示增删行数。

文件树上方的 **Filter files by path** 在当前改动或全部文件范围内筛选路径，不改变当前打开的文件。筛选期间展开匹配的目录，清除筛选后恢复原有目录展开状态。定位当前文件时会清除筛选并展开目标路径。

如果 GitLab 改动文件的差异未随合并请求加载（例如生成文件被折叠，或整份 MR 的 diff 达到大小上限），打开文件时会自动对比 MR 对应的 base 和 head 版本。文件列表会补上已确认的新增和删除行数，未知时显示为「—」。若全文对比超限，仍可用 **Diff** 查看能读取的改动，并在 **Full file** 按版本浏览源码。只按需读取这一个文件，不会切换分支或修改工作区。如果无法读取或安全显示对比，可通过 **MR Link** 到 GitLab 查看。

在 **Conversation** 中，GitLab Discussion 的受支持图片附件通过已有 GitLab CLI 登录直接显示。服务器需支持 GitLab 17.4 或更新版本的项目附件下载 API，且账号具有读取权限；无法读取或过大的图片会显示原因，不会修改仓库 checkout。


![Vertical 浅色布局 MR Tab 实际动效](../assets/screenshots/glass-review-light-motion.gif)

![Compact 深色布局 MR Tab 实际动效](../assets/screenshots/glass-review-dark-motion.gif)

## 浏览和评审 MR

打开已改动文件时，行号旁的图标默认标在第一处改动。用上／下一处箭头或 Space／Shift+Space 跳转时，图标上下移动，多行改动旁会显示竖线。Split 只标记目标侧。点击代码只标记该行。开启「减少动态效果」后，图标直接切换。 鼠标停在图标上可查看 Space 和 Shift+Space 快捷键。

在 Split（并排）的 Diff 和 Full file 中，从哪一栏开始拖选，就只选中并复制那一栏的代码。拖过分隔线也不会选中另一栏。 如果两个版本的文本完全相同，Split Full file 保留两栏，但隐藏中间分割线。


评审操作使用与仓库工具栏一致的圆角控件。**Checkout** 和旁边的下拉菜单外观相连，键盘仍可分别聚焦。**Review** 标签中的提供方和模型选择器也采用相同样式，仍可直接输入自定义模型。

Review Page 顶部的分组标签可直接切换。**Changes（更改）**原名 **Files**；完整文件列表可用时，标签会显示改动文件数。

从其他分组返回 **Changes（更改）** 时，可继续审查上次打开的文件和滚动位置；切换到其他文件或主动跳转时，仍会定位到新目标。

Review 顶部工具栏将作者、当前来源分支和目标分支放在分类标签与搜索之后、仅显示图标的本地打开及浏览器链接之前。空间不足时优先截断来源分支名称，作者与目标分支使用当前主题的强调色；直接点击任一分支名可复制其完整名称（包括已截断的来源分支）；悬停可查看复制提示和完整名称，键盘聚焦后可按 Enter 或 Space。窄窗口可点击 **作者与分支** 图标查看并复制完整信息，不增加第二行工具栏。主窗口与独立 MR 窗口的折叠聊天入口位于顶栏最右侧；展开后仍从聊天栏收起。

- **Conversation**：查看作者、分支、评审者、指派人、标签与讨论。MR 信息与讨论一起滚动；指派人、评审者和标签直接显示。指派人和评审者的姓名不带边框；有权限时可点击字段名编辑。MR 操作与项目路径、编号在顶部同一行，窄窗口可横向滚动按钮。标签沿用 My Works 的圆角色块样式。合并受阻时，分支名下方会突出显示原因，即使流水线已通过也会显示。流水线状态在 Stack 上方单独一行；有冲突才显示冲突提示。点击 Stack 标题整行可展开或收起成员。点击任一分支旁的复制图标可复制完整分支名。讨论时间线可隐藏非讨论事件；对于能验证到对应版本的行内讨论，会显示相关 diff 上下文。支持的文件类型会对 diff 片段和建议改动做语法高亮，并保留增删标记。评论中的 Markdown 代码块可在开头的反引号后填上语言名来启用高亮。
  GitLab MR 编号旁的 **我已审查**代表你已审批或近期评论过 LGTM。
  **审批要求**仍单独显示整个 MR 的正式审批要求是否满足。
- **Commits**：左栏持续显示提交列表和当前提交的 Changes 文件树。点击提交仅更新右侧该提交的详情、准确 Diff 和评论；两个列表各自滚动，可折叠并通过拖动分隔线或上下方向键调整高度。选择提交不会修改当前检出。**Changes**：把空间留给文件树和 diff；用文件列表的开关切换改动文件与全部文件。新增或删除的文本文件默认用 **Unified**（行内）；在 **Diff options** 为当前文件选 **Split**（并排）不会更改已保存的布局。
- **LGTM**：输入框已有正文时，在最后追加一行；为空时直接发出一条 LGTM 评论。它不等同于 GitLab 的 **Approve**。审批或合并前仍需按项目要求核对 CI 和权限。

**Description** 使用整宽卡片，点右侧箭头可收起或展开，复制图标复制 Markdown。
**Discussion** 中的代码讨论会将作者、文件与行号、Diff、评论和回复集中在一个线程里。Conversation 的 MR 信息、Pipeline、Stack、Description 和等宽讨论使用统一的圆角阅读面板，每个讨论以独立卡片区分。点击未解决讨论数量会展开并聚焦首个未解决线程；重复点击前往下一个，末尾循环到首个。不改变活动筛选、未发送草稿，也不会自动解决讨论。
选择 **Discussion only（仅讨论）** 隐藏系统事件，选择 **All activity（全部活动）** 恢复显示。
Description 和 Discussion 的大图采用限高、等比例预览；点击未链接的图片可打开原图，
切换适应视图与 100% 尺寸。链接内的图片仍保留链接原本行为。

在 Conversation 中点击 **Close（关闭）** 会打开居中确认弹窗，显示 MR 编号和说明。点击 **Cancel（取消）** 保持 MR 开放，点击 **Close merge request（关闭合并请求）** 后才会关闭；窗口高度不足时弹窗可滚动。

在 Conversation 中打开 **标签**，通过 **搜索标签** 按名称筛选。可滚动查看更多标签。筛选不会清除已勾选的项，关闭选择器后应用改动。

主窗口可保留多个 MR 标签。需要对照时，可以用 MR 标签的 **Open in New Window** 把它移到独立窗口；再次打开同一 MR 会聚焦已有视图。在 Activity 点击已独立打开的 MR 通知时，会聚焦该窗口并跳到对应的评审子页或讨论，不会再开标签。选中的 Review 标签会加宽、显示更多标题，并自动滚动到可见位置。窄窗口下，标签宽度最多占满可滚动区域。切换评审标签时，未发出的评论或编辑图片保留在各自 MR 中。关闭该评审标签前，请先完成发布或移除暂存图片。

在 Conversation 或应用其他页面点击 GitLab MR 链接，会在 Review 标签打开。同项目的 `!42` 引用在 Review 中也可以点击。已打开的 MR 会切回原标签或窗口；打开新的 MR 时优先使用项目的默认 Review clone。未关联本地仓库时，应用内会提示关联，不会自动跳到浏览器。要在浏览器中打开当前 MR，请点击 Review 工具栏里的 **MR Link** 外部链接图标。旁边的复制图标可复制整个 MR 的链接。在 **Conversation** 或 **Changes** 展开的行内讨论里，点击已发布评论的 **⋯** → **复制链接**，即可分享直达该条评论的链接。

要配置评审 prompt、粘贴附件或从原 checkout 继续会话，见 [MR AI Chat](ai-chat.md)。

在 TypeScript、JavaScript、TSX 或 JSX 文件中，按住 **⌘**（macOS）或 **Ctrl**（Windows / Linux）点击符号，也可以右键选择 **Go to definition**。点击 import 路径链接会在 MR head 打开解析后的模块文件开头；在导入名称上使用 **Go to definition** 则按选定侧定位定义。两条入口均支持从已跟踪源码解析未 Build 的 Package。MR head 中唯一定位的未改动文件直接打开，在 **All files** 中选中文件并定位定义行；旧侧、同文件、改动文件、部分或多义结果仍使用 Peek；跨 Repo 的定义在单独的只读 Repo Tab 中打开。两者都不切换本地分支。点 **Back to review** 返回原来的 diff。旧侧只在 GitLab 对比版本已验证时支持，缺少的依赖不会用当前工作区猜测。已确认的同文件变量和显式声明的 class 成员无需等待无关依赖加载。

侧栏底部的 **Opened Files（已打开的文件）** 保留从 **All files** 或 **Go to definition** 打开的未改动文件，可单独展开或收起；点击路径重新查看，或点击旁边的 X 关闭。侧栏收起后，悬停或聚焦文件标题栏中的唯一侧栏图标，即可打开原文件工具栏、筛选框、文件树及底部已打开文件，不改变代码区域宽度。点击图标恢复展开侧栏，按 Esc 或点击外部关闭临时浮窗。侧栏收起再展开时保留筛选、目录展开状态和滚动位置。

![已打开文件保留在完整侧栏底部](../assets/screenshots/review-opened-files.webp)

![一个侧栏按钮在浮窗中打开原文件树](../assets/screenshots/review-sidebar-popover.webp)

按住 **⌘**（macOS）或 **Ctrl**（Windows/Linux），鼠标悬停在可能跳转定义的 TS/JS 标识符上时显示下划线。下划线表示可尝试导航的候选符号，并非已确认解析成功；点击时才实际解析定义。Peek 和未改动源码文件同样支持，释放按键或移开鼠标即可取消下划线。

从 **All files** 打开未改动的 TS/JS 文件后，也可使用 **Go to definition** 和 **Find References**，分析已验证的 MR head中的源码。

在 TS/JS 符号上右键选择 **Find References**，可在 Peek 中查看按改动和未改动文件分组的语义引用。分析按需启动，只读取选定的 MR 快照；旧侧需要已验证的 GitLab 对比。同一 Repo 内的 workspace package 在源码和配置可解析时支持跨项目引用。Go to Definition 与 Find References 可根据 TypeScript 项目的输出目录、继承配置和项目引用，将尚未 Build 的 Package 入口映射到已跟踪源码。没有 tsconfig 的 Package 可使用明确的源码入口，或将 es、lib、dist 中缺失的输出映射到 src 下唯一对应文件。无法验证或不唯一的映射不会随意替换。外部配置可从已添加 Package 的固定 commit 或匹配版本 Tag 中读取；若共享 build config 缺失，但子项目显式声明了 declaration-only 输出、源码目录和包含／排除规则，仍可定位已跟踪源码，此时查找引用会标记覆盖不完整；私有 npm registry 的唯一版本 Tag 匹配标记为本地推断，不向公共 registry 发送私有包名。查找引用仍限定在当前分析快照，覆盖不完整时会提示。部分结果表示有文件或依赖未纳入分析，如果 npm 锁文件明确记录依赖的完整 Git commit，GitEverything 会从本机已添加的 Repositories 寻找匹配的远端和 commit。版本不明、匹配不唯一或本地缺少 commit 时，不用其他 clone 的工作目录代替。无需额外设置。

拖动 **Find References** 抽屉的左边缘即可调整宽度；聚焦左边缘后也可按 **← / →**。下次打开时会记住宽度。

同一 Monorepo 中的内部包按当前版本解析，并根据上述规则直接打开文件或 Peek。已知是内部包但找不到定义时，只提示无法定位，不会要求选择其他 Repo 或 Branch。添加 Repo 后，GitEverything 会在后台索引 Git 跟踪的 npm package。对锁定在公共 npm registry 的准确版本，若 registry 信息与锁文件一致且本地 Tag 唯一匹配，**Go to definition** 会直接打开对应源码，不安装依赖也不切换分支。无法确认时，用 **选择源码版本** 选择已添加的 Repo。点 **使用匹配版本的 Tag** 会按所选快照的准确 npm 版本比对本地 Tag 和 package.json。不能唯一匹配时，可自己选择 Branch、Tag 或完整 Commit ID。只读 Tab 锁定解析出的 Commit。Tag 匹配和手选版本可用于查看定义，不会混入已验证的引用结果。 已验证的 MR head 中，无法解析的外部 import 路径也可以进入 **选择源码版本**。Yarn Classic v1 中唯一的锁定版本仅在明确选择 Repo 后作为本地 Tag 匹配提示；Yarn Berry、锁文件冲突或版本无法验证时仍需手动选择。共享 TypeScript 配置按所选 commit 与配置声明目录解析，不回退到工作目录。唯一的静态星号 re-export 可直接定位，不必加载无关实现依赖；多义导出或不完整快照仍不会猜测目标。

点击 Changes 文件列表工具栏的 **Quick Open**，或按 **⌘+Option+O**（macOS）／**Ctrl+Alt+O**（Windows 或 Linux）。可在改动文件和整个 MR head 快照之间切换，输入文件名、路径，或在末尾加 `:行号`。在 TS、JS、TSX 或 JSX 预览中，可用 `@` 搜索当前文件符号，也可按住 ⌘／Ctrl 点击继续查看同版本的定义。用 Peek 的前进、后退按钮回看，点 **Back to review** 回到原处，保留 Diff 状态和草稿。 直接导入的符号优先沿明确的命名 re-export 查找；唯一的直接导出声明无需加载无关 imports，存在歧义时仍使用完整语义解析；较大的查找在有限时间和大小内分批读取更多版本快照文件。跳转失败时可从 **Settings → About → Diagnostics** 导出操作阶段与限制原因，不包含源码或私有路径。在 Peek 或跨 Repo 打开的只读源码 Tab 中按 **⌘/Ctrl+F** 可搜索整个当前文件；Enter / Shift+Enter 定位并高亮匹配项，包括其他分页的内容。Esc 先关闭搜索，再关闭 Peek。

行内讨论会显示在 **Diff** 或 **Full file** 中原本对应的代码行下方。收起后不插入空行，点击行号旁的作者头像可展开；悬停或聚焦可识别参与者。展开后，每条评论和回复显示本地生成的作者首字母，不自动请求远程头像。切换 Diff / Full file 会保留展开状态和未发出的回复草稿。Diff / Full file 全局记忆，适用于所有兼容文件，重启后保留。在 MR 连续文件模式中，Full file 优先加载当前文件，附近的对比逐个加载；等待时显示**完整文件排队加载中…**。再次进入非活动的评审标签时应用记住的模式。只有当前活动文件的标题行显示完整的审查控件。文件名、增删行数、上一处／下一处改动和 **Diff / Full file** 开关都在同一行，语法语言和 **Diff options** 在最右侧。过期的评论仍可在 **Conversation** 查看，不会被挪到其他行。

文件超过 Full file 比较上限时，Review 会显示可用的只读原文，一次查看一个版本。用 **改动前原文** 或 **改动后原文** 切换版本，点 **返回差异** 回到改动。原文预览不做逐行对比。

在 origin 的 GitLab MR **Changes** 中，支持的二进制图片直接在 Diff 中显示；新增或删除时只显示存在的一侧。SVG 可在 **文本** 和 **图片** 间切换。无法读取或过大的图片会显示说明。

## 评审页键盘操作

点击代码区或用 Tab 聚焦后，按 **空格键** 跳到下一处改动，按 **Shift+空格键** 跳到上一处改动。到最后或第一处改动时停在当前文件；Markdown 渲染 Diff 同样支持此快捷键。不会在首尾循环，也不会抢占输入框或按钮的操作。

在任意 Review 子页，都可以点工具栏的 **Search MR changes** 跨文件搜索整个 MR 的改动。默认快捷键为 Mac 的 **⌘⇧F** 或 Windows/Linux 的 **Ctrl+Shift+F**。普通 **Find** 只搜索当前子页或文件。

**包含未改动文件** 默认关闭，打开后全局搜索会同时查找准确 MR head 版本的未改动文本文件。大仓库分批扫描，可点击 **继续搜索未改动文件**；无法读取或过大的文件会标记搜索不完整。未改动结果标有 **未改动**，点击定位到 head 的匹配行。点击结果或最小化按钮后，搜索缩成 Review 工具栏上的标签，每个标签独立保留关键词、大小写、范围、结果列表及位置。快捷键或加号新建搜索，点击标签恢复，X 关闭对应搜索。最小化的关键词会在同一 MR 当前可见页面持续高亮，不抢占滚动；关闭标签移除对应高亮，切换 MR 版本会清除搜索会话。

在 **Changes** 中选择 **单文件** 图标时，文件工具栏固定在代码滚动条上方。**Diff** 和 **Full file** 中，快速滑动到顶部或底部时先停在当前文件。短暂停顿后，再向边缘外侧双指滑动，预览相邻文件名；出现 **松手切换文件** 后放开才会切换。未达到阈值时松手，或者反向滑动，都会回弹且保持当前文件。按行上报滚轮事件的鼠标需要连续有意滚动三格；按像素上报的滚轮使用相同的推拉和松手切换机制。短文件没有滚动条时，在代码区或代码下方的空白处滑动，不要在文件工具栏上滑动。继续向外滑动时，文件工具栏与代码区会一起轻移；到顶继续上滚会将视图向下拉，上一个文件从上方进入；到底继续下滚会将视图底边向上推，下一个文件从下方进入。反向滑动即使在提示出现后也会回弹并收起提示，不显示进度条。下一个文件从顶部开始，上一个文件落在底部。选择 **Diff / Full file** 旁的 **连续文件** 图标后，仍可连续滚动所有文件，文件间留有间距，标题在顶部吸附。增删行数旁的上下箭头只在当前文件内跳转，**Full file** 也是如此；点击左侧路径或文件列表的箭头可直接切换。在 **All files** 点击未改动文件会打开可从标题处关闭的只读预览，Markdown 默认进入 **预览**，可在文件标题栏切换 **原文 / 预览**，展示的都是 MR head 版本；超大 Markdown 及准确行号跳转使用原文。这些文件不会加入 MR 改动。

![单文件模式下有意向边缘滑动，显示相邻文件名及松手切换文件提示](../assets/screenshots/review-single-file-release-vertical.webp)

在有改动的 Markdown 文件中，通过紧凑的 **Raw / New / Old / Diff** 按钮组直接切换文本 Diff 和渲染版本。Markdown 独立记忆该选择，两个准确版本均可用时默认 **Diff**；缺少一侧时临时展示可用版本，不改变已保存的选择。**New**（新版）占满面板宽度。当两个准确的版本都可用时，可选择 **Old** 或 **Diff**，左右对齐显示渲染后的内容（旧版改动为红色，新版为绿色），两列同步滚动。可拖动中间分割线，或聚焦分割线后按左右方向键调整宽度。复杂内容块可能整体对比。已删除文件默认展示可用的旧版；只有一个版本时仅提供该版本。

点击实际文本可在代码 Diff、Full file、原文或 Markdown 渲染内容中定位只读光标。并排对比时，光标、键盘选择与复制留在点击的 Old 或 New 一侧；链接、图片和操作控件仍正常使用。

![连续文件模式记忆 Full file，按需加载当前与附近文件](../assets/screenshots/review-full-preference-vertical.webp)

![Markdown Diff：New 一侧的实际文本光标与第二处改动标记](../assets/screenshots/review-markdown-preference-vertical.webp)

![Compact 深色 Full file](../assets/screenshots/review-full-preference-compact.webp)

![Compact 深色 Markdown Diff](../assets/screenshots/review-markdown-preference-compact.webp)

Markdown 的 **Preview** 支持常见 Mermaid `flowchart` 和 `graph` 代码块，包括节点、箭头、布局方向和分支标签。不支持的语法会保留为源码。切回 **Source** 可查看原始 Markdown。

Mac 上用 **Option+1/2/3/4**，Windows/Linux 上用 **Alt+1/2/3/4** 切换 **Conversation / Commits / Changes / Review**。Review 不可用时不会响应对应键位。悬停各 Tab 可查看当前快捷键。

点击 Review 工具栏的搜索图标，或按 **⌘/Ctrl+F**，默认查找当前区域已加载的文字；在 Changes 中搜索可见的 diff。点搜索框里的 **全局搜索** 链接，带着同一关键词打开原有弹窗，搜索整个 MR 已加载的改动；点 **返回当前页搜索** 可切回。默认 **⌘/Ctrl+Shift+F** 仍可直接打开全局搜索。**Option/Alt+↑ / ↓** 跳到当前文件上一处或下一处已加载的改动，**⌘/Ctrl+Shift+L** 折叠或展开文件列表。聚焦 AI Chat 和评论框可在命令面板找到，也可自行设键；不会提交评论或改变评审状态。

手动滚动时保留搜索高亮，加载更多内容不会把页面拉回匹配位置。Enter / Shift+Enter 或上下匹配按钮可主动定位。

在当前 Review 内容中选中单行文字，再按其中任一快捷键，搜索框会自动填入所选文字。没有选中文字时，保留原有搜索词。

在 **Changes → 全部文件** 中打开未改动的文本文件后，评审工具栏的搜索图标或 **⌘/Ctrl+F** 只查找当前文件。Markdown 只搜索当前选中的**原文**或**预览**。MR 全局搜索默认只查找改动。

![在 MR 改动文件中全局搜索](../assets/screenshots/review-keyboard-search.webp)

![最小化后的搜索保留在 MR 工具栏，可继续查看代码](../assets/screenshots/review-minimized-search.webp)

## 在 Review 中打开 Jira 工单

在 **设置 → Jira 连接** 配置后，MR 标题、描述、讨论、行内评论和提交里的工单号无需配置 Repo 即可链接到 Jira。多个站点有同一项目 Key 时用匹配的默认站点，没有匹配则保留纯文本。点击工单号或聚焦后按 Enter，直接在默认浏览器打开 Jira。悬停或用键盘聚焦时会显示更大的预览卡，尺寸随窗口调整。若 Jira 提供父工单，点击 **父工单** 可在同一预览卡查看，再点击 **返回上一张 Jira 工单** 返回。长描述在卡片内部滚动，标题和 **在 Jira 中打开** 保持可见。拖拽右下角调整宽高，也可以聚焦手柄后按方向键。预览保留表格、代码等常见 Jira 格式；附件和预览不支持的宏请到 Jira 查看。移开或按 Esc 可关闭。原有链接和代码保持不变。

在 **全部文件** 中，未改动文件同样支持右键复制仓库相对路径；有可用仓库时也可查看历史和对应版本的 Blame。**提交 → 提交详情** 使用同样的文件列表，本地有该提交时可切换 **全部文件**。

文件工具栏提供紧凑的 **Diff / Full file** 以及 **单文件 / 连续文件** 图标按钮（视页面支持情况而定），悬停可查看名称。点击文件路径旁的复制图标可复制完整 Repo 相对路径；轻量语法语言选择器与滑杆图标分别打开 Syntax 和 Diff options。
未改动的文本文件显示源码行号；Markdown 渲染模式与图片不显示源码行号。
源码预览始终只读。代码使用固定行号和横向滚动；Markdown 保留渲染预览，图片显示透明网格、尺寸与全屏缩放，SVG 可在安全的图片和文本模式之间切换。
点击文本可定位源码光标，支持方向键、Home/End 和 Shift 选中，可复制选中的代码，但不会修改文件。


## AI Review 工作台

打开 **Review**，即可使用 **Quick Run**、**Latest Review** 和 **Review History**。
选择 CLI Provider 后，可查看真实的 Project / Global 已安装 Skill 并一键运行，
也可创建、保存、编辑及复用个人 Prompt。根据当前 MR 或本人已保存清单建议的
Prompt 可先编辑或取消；不会自动发送。点击 Generate prompt with AI 才会向选定 Provider 发送有限的 MR 元数据；生成结果可编辑，不会自动执行。Review habits 可自愿启用并查看本地 Skill 选择与已保存 Prompt，不会导入评论。Skill 必须在隔离的准确 Review 版本中
可用，否则明确失败，不会静默切换到其他 checkout。

结果显示实际 revision、Provider、耗时和提供给 Review 的文件数量，不会把模型
未报告的读取或测试当成已完成。以前的自由格式结果仍可查看。具有完整 diff refs 的
GitLab MR 中，可校验的结构化 Finding 会在 **Changes** 下以内联卡片展示。Findings
Panel 可关闭，也可上下跳转。**Add review draft** 只加入本地待提交评论，并绑定
原始 comparison；版本不一致时阻止提交。**Ask AI in MR Chat** 仅准备可编辑的问题，
不会自动发送。现有 CLI Review 暂未暴露可恢复的 Provider session ID，因此这是
新的 MR Chat 上下文，并非伪装为续接原会话。点击 **Re-check finding** 可针对相同准确 comparison 的选中文件 Diff 与 Finding 发起独立只读 Review，结果作为原 Review 的独立私有记录保存，不会自动解决或发送 Finding。主动启用 Review habits 后，仅记录接受 Draft、隐藏 Finding 和编辑 Prompt 的本地次数，可以查看或清除。

使用示例数据的实际界面截图（Compact、Vertical 与深色主题）：

![Review center — Compact](../assets/screenshots/ai-review-center-compact-light.webp)

![Review center — Vertical](../assets/screenshots/ai-review-center-vertical-light.webp)

![Review center — Dark](../assets/screenshots/ai-review-center-compact-dark.webp)

![Review center — Horizontal](../assets/screenshots/ai-review-center-horizontal-light.webp)

![Findings in Changes — Compact](../assets/screenshots/ai-review-findings-compact-light.webp)

默认快捷键使用 VS Code 风格：**Option/Alt+1–4** 切换 MR 子页，**Cmd/Ctrl+P** Quick Open，**Cmd/Ctrl+F** 搜索当前区域，**Cmd/Ctrl+Shift+F** 优先搜索当前 MR 或 Repo，再回到 GitEverything 聚合搜索。**Space / Shift+Space** 仅在当前聚焦 Diff 中跳转改动（包括 Markdown）；**Cmd/Ctrl+Shift+P** 或 **Cmd/Ctrl+K** 打开 Command Palette；**Ctrl+Tab** 打开最近访问 Tab，释放 Control 后切换。Settings → Keyboard 显示实际生效的快捷键与别名，保留用户已配置以及显式取消的绑定。不增加 Approve、Merge、Submit 的默认键。

当代码 Diff 获得键盘焦点时，**Ctrl+G** 打开 Go to source line，选择 Before / After 并输入真实源码行号；折叠或截断行需先打开 Full file 或展开上下文。**Option/Alt+Z** 切换 Word wrap，也可以在 Diff options 修改，跨视图记忆。F12 打开解析后的源码预览；目前没有独立的行内 Peek 命令，也没有逐文件 Reviewed 状态。

**Workspace Page Tab 浏览历史：** macOS 使用 Cmd+Option+左右方向键，Windows/Linux 使用 Ctrl+Alt+[ / ]，按访问顺序前进/后退，不是相邻 Tab 或 Diff 文件历史。顶栏箭头显示当前绑定，可在 Settings → Keyboard 自定义或解除绑定；关闭的 Tab 自动跳过，新访问清空前进记录。
