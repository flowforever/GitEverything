# Worktrees：切换与删除

![Worktrees 列表：更新时间、Codex 与 Claude Code 的编辑状态](../assets/screenshots/core-worktrees.webp)

列表上方同一工具栏可搜索、刷新、管理或新建工作树。

Worktree 是同一 Git 仓库的另一个检出目录。它有独立的工作文件和暂存区，可以保留一个目录的未提交改动，同时到另一个目录上看别的分支。

Worktrees 列表铺满仓库内容区的可用宽度。

## 切换检出目录

1. 在 Repo 顶部打开 **Worktrees**，找到目标目录，核对路径和分支。
2. 选择目标 worktree；也可用仓库标题区的 worktree 选择器快速切换。
3. 对照顶部当前 worktree，再查看 **Changes**。旧目录的未提交改动不会随切换搬到新目录。关联 worktree 的分支仅供查看；要切换分支或检出提交、标签，请回到主工作区。

列表较长时，在 Worktrees 表格内滚动，接近底部时会自动显示下一批。

如需集中管理不同仓库的 Worktree，请使用 **Repositories → 全部工作树 → 管理**。独立的 **Worktree** 标签页仅列出关联 Worktree，默认按 HEAD 提交时间从新到旧排列，并复用单仓库的打开及移除操作。可按仓库、分支或路径搜索，也可以按仓库或工作状态筛选。

![独立 All Worktrees Tab，表格自动滚动加载](../assets/screenshots/all-worktrees-vertical.webp)

## 删除不再需要的 worktree

在 **Worktrees** 列表对目标关联工作树点击 **移除**，核对完整路径，并查看弹窗里的已暂存、未暂存和未跟踪文件。如果确认时文件列表发生变化，先核对更新后的列表，再次确认。只有确定要丢弃这些改动时，才点击 **强制移除**。

移除会保留分支，但会删除整个检出目录，包括未列出的 Git 忽略文件。需要保留的文件请先保存。主工作树、当前工作树、已锁定或正在执行操作的工作树仍受保护。移除当前工作树前先切换，移除锁定工作树前先解锁。

## 查看本地 Agent 活动

在 **Settings → Agent 集成** 连接 Codex 或 Claude Code，并允许跟踪此仓库后，每个 Worktree 的工作状态列会显示近期 Agent 活动，不替代原有 Git 状态。点 **查看改动** 打开对应 checkout 的 Changes，也能看到 Git 尚未检测到的正在进行的编辑。

独立列中的 **上次更新** 用本地日期和时间显示该 Worktree 最近一次观察到的 Git 或 Agent 活动；没有记录时显示 **无记录**。列表使用同一个时间倒序排列。列表和 Changes 内的轻微脉冲只在编辑进行时显示，编辑结束即停止；系统开启减少动态效果时只显示静态标记。

本地 Agent 在某个 checkout 编辑时，对应仓库标签显示静态圆点和文件数。侧栏收起时只显示圆点；悬停或聚焦标签可查看 Agent 和文件数。

## 托盘工作树活动

macOS 和 Windows 上，Agent 正在编辑受追踪的 Worktree，或最近 15 秒内报告、观测到改动时，托盘图标显示圆点。左键打开靠近托盘图标的活动浮窗，右键保留原生菜单。

- **Active Worktrees** 固定置顶，不受时间范围影响。点击条目打开对应 checkout 的 **Changes**。
- **Recent Worktrees** 按最近活动从新到旧排列，可独立筛选 **1h**、**4h**、**Today**（当地当天零点起）或 **3 days**。文件数量表示最近一次记录的改动，并非所有未提交文件。历史在 GitEverything 运行期间本地收集，不会补造升级前缺失的数据。
- **Merge Requests** 分别显示 My Merge Requests 和 Team Merge Requests 中新建且仍打开的 GitLab MR，独立选择 **24h**、**3 days** 或 **1 week**，不会影响 Worktree 历史。点击 MR 打开 Review，View all 打开对应 My Works 列表。
- 每次连续编辑开始时通过 Agents 通知提醒，不会对每个文件重复发送；全局和仓库的既有通知设置决定实际通知方式。
- 按 Escape 或点击浮窗外关闭。没有活动时仍可使用 **Open GitEverything** 和 **Quit**；退出保留现有保护。

![浅色主题下的托盘活动浮窗（实际组件，示例 Worktree 和 MR 数据）。](../assets/screenshots/tray-activity-light.webp)

![深色主题下的托盘活动浮窗（相同示例数据）。](../assets/screenshots/tray-activity-dark.webp)
