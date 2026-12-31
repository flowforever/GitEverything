# My Works 与 Merge Requests

按 **⌘R / Ctrl+R** 刷新 My Works，保留当前队列和筛选条件。原有 F5 操作不变。

![My Works 的分类、Author、Label 和分组 MR](../assets/screenshots/core-my-works.webp)

进入仓库的 Merge Requests 标签页后，可直接使用顶部的搜索和筛选。
在 **My Works → Issues** 打开 Issue 时，定位到对应的 Repo Tab，切换到 Issues 并选中该 Issue。若所选 Issue 不在当前加载列表或筛选范围内，则单独显示该选中项，不修改既有筛选设置。找不到验证通过的本地仓库时在浏览器打开，不自动 Clone。

![Repo Issues 列表与详情自动选中对应 Issue](../assets/screenshots/core-mywork-issue-revealed.webp)


## 先选入口

Vertical 和 Compact 布局在与内容区对齐的单行顶栏提供状态、搜索和筛选操作，页面直接显示原有个人范围筛选器和工作列表。个人范围可切换分配给我、待我评审和我发起的 MR。

**Mentioned Me** 保留 GitLab 原有的提及记录范围，使用和其他 MR 队列一致的仓库分组、状态与流水线列、Author/Label 筛选以及独立分页。折叠仓库不会改变表头与列布局。

![Mentioned Me 的统一 MR 分组、表格列和状态工具栏](../assets/screenshots/core-my-works-mentioned.webp)

[Compact 深色模式](../assets/screenshots/core-my-works-mentioned-compact-dark.webp)

Vertical 和 Compact 均可 hover My Works 打开同一个 Work Queues Popover，点击 My Works 则进入页面；键盘聚焦后按右方向键也能打开。页面工具栏保留队列选择器，鼠标离开 Popover 后关闭，不再显示独立展开箭头或重复的常驻列表。

**My Works** 的 GitLab MR 列表用图标和短文字显示**流水线**。窗口较窄时，流水线状态显示在 MR 标题下方。短横线表示 GitLab 没有提供状态，或该 MR 没有流水线。

如果当前 GitLab 账号已审批，或近期留下的评论中有单独一行 LGTM，MR 编号旁显示
**我已审查**。正式审批要求仍可在 MR 详情查看，LGTM 评论不计入正式审批。

- **My Works**：默认跨项目聚合自己的 GitHub PR 和 GitLab MR，可以通过 **Work provider（平台）** 筛选；Team、Custom filter、Mentioned Me、Todos 和 Issues 仍为 GitLab 专属。在 **Settings → General → Include GitHub pull requests in My Works** 关闭并保存后，不再查询或显示 GitHub PR 及其数量。展开任一 Repo group，在底部点击 **Load more** 可继续加载该 Repo 最多 200 条符合当前状态和筛选的记录，其他组不受影响；失败可重试，已加载记录不会丢失。初始发现列表可能不完整，数量带 +。**Watch MR** 打开独立 Watched 队列，沿用 MR List 的 Repo group、筛选与 Open/Merged/Closed 状态。点击 **Add Watch**，粘贴并验证已配置 GitLab 主机的 MR 链接，确认 Watch 后加入；可在列表或右键菜单取消关注。Popup 只用于添加，已关注的 MR 仍出现在 My Merge Requests。

![Watched 队列（浅色）](../assets/screenshots/watched-queue-light.webp)

![Add Watch 确认（深色）](../assets/screenshots/watch-add-dark.webp)

My Works 可以用 **Author**、**Label** 筛选已加载的列表；没找到很早的 MR 时，可以从链接直接打开。
- 在搜索框前用 **打开／已合并／已关闭** 切换 MR 状态。**已关闭**只显示未合并就关闭的 MR，包括个人队列里符合条件的关注项；不影响 Issue 或待办队列。
- **Repo → Merge Requests**：只看当前项目。用状态、搜索框、作者和标签先缩小列表。当前选中的 **打开／已合并／已关闭** 按钮会高亮并显示勾选标记。搜索框可以用标题、编号、作者或标签；根据仓库还可能有本地草稿、归档、分叉或上游范围。

Repo 中的 **Mine** 是分配给我或请求我评审，不等于「我发起的」。GitHub 特有的团队评审、评审分组与 Fork/Upstream 范围只在该平台或仓库支持时显示。不要用一个项目的筛选按钮推断另一个平台的设置有问题。

**My Works** 和 **Repo → Merge Requests** 都在最后的**更新时间**列显示目标分支，放在时间下方。没有分支数据时不显示。Repo 列表仍只显示当前项目。

MR/PR 编号旁的讨论图标显示已发布的行内代码审查线程数量，与 MR Detail 统计口径一致，不统计普通评论、未提交的审查线程。一条横线表示服务端未能返回完整统计（也可能是当前 Provider 不支持），并非 0。点击 MR 列表项打开独立详情 Tab 后不保留行高亮，键盘焦点与嵌入式分栏详情的选中状态保持正常。

![Repo Merge Requests 列表中的作者、状态、更新时间与目标分支](../assets/screenshots/core-merge-requests.webp)

仓库有本地拉取请求时才显示 **Local** 分组。没有本地记录时，远端列表直接显示，平台名称不再是折叠按钮。仍可通过 **New → Local pull request…** 新建本地草稿。

## 从列表进评审

从 Repo 列表、**通知**、关联 Issue 或分支打开 GitLab MR，都会进入独立的 **Review Page**；已打开时聚焦原标签，不重复创建。仓库的 **Merge Requests** 保留列表，不再嵌入 GitLab MR 详情。若缺少该 MR 对应的本地仓库，应用会引导选择或克隆。GitHub、Bitbucket 和本地 PR 仍使用各自的仓库内详情流程。

如果复制了来自已配置 GitLab 主机的 MR 链接，启动或切回应用时可自动打开，但**不会自动加入 Watch MR**。仅在确认当前登录账号不是 Author、Assignee 或 Reviewer 且 MR 为 Open/Merged 时，可能弹出相同的 Add Watch Popup，预填验证结果，用户选择 Watch 或 Not now。

![剪贴板 Watch 确认](../assets/screenshots/watch-clipboard-dark.webp)

可在 **Settings → General** 关闭剪贴板自动打开。系统拒绝剪贴板访问时，可以从列表手动打开；只有需要持续关注时才用 **Watch MR**。 macOS 和 Windows 也可在 **设置 → 浏览器集成** 安装 Chrome 或 Edge 本地插件，首次进入已授权 GitLab MR 页面时自动打开或复用 Tab，仅唤醒 GitEverything 一次；切回、刷新或切换同一 MR 的内部视图不会再次打开。仍可选择后台打开或从插件弹窗手动打开。未连接本地 clone 时点击 MR Tab 选择，不会自动 clone。在连接提示打开时也可以按 **⌘W / Ctrl+W**（或自定义的关闭标签快捷键）关闭该 MR 标签。

下一步：[Review Page 与 AI Chat](review.md)

### My Works 键盘操作

**⌘/Ctrl+F** 聚焦搜索，**↑ / ↓** 选中一条记录，**Enter** 打开。**F5** 刷新当前队列。默认沿用 **Fetch** 的键位，可在键盘设置中单独设置 **Refresh My Works**。切换队列、Watch MR、打开 **Author** 和 **Label** 筛选器都可通过命令面板，也可自行绑定。


### 自动合并

对于满足平台条件且仍开放的 GitHub PR 或 GitLab MR，在 **Merge → Auto-merge** 中选择可用的合并策略，然后明确确认。托管平台会在所需检查与审批全部满足时自动合并；如果条件已满足，也可能立即合并。GitHub 由仓库设置决定是否自动删除分支；GitLab 可在确认窗口选择是否删除源分支。Merge 控件旁会显示平台实际状态，平台允许时可点击 **Cancel auto-merge** 取消。状态已变更或暂时无法确认时，请刷新再尝试。Bitbucket 不提供此操作。
