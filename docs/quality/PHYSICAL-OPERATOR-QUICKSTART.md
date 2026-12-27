# Physical E2E：macOS ARM / Windows x64 操作人执行说明

这是恢复后的独立辅助工具，不是通过结果。完整动作、预期及证据要求仍以 [Physical Acceptance Runbook](PHYSICAL-ACCEPTANCE-RUNBOOK.md) 为准。固定 0.15.111 release source `12e765ef63790bd41900bcd0164e088ae2a8b520` / tree `bdaa0a50a89c8b4f76e02c0655bef056438c1043`。不得把 Hosted WebView、虚拟机器或另一版本算物理证据。

## 1. 一次准备

批准的可丢弃实体测试设备/隔离 OS 账户：Mac ARM + 实体多点 trackpad + VoiceOver；Windows x64 + Explorer + NVDA。确认无既有 GitEverything 实例、安装、配置、服务和个人账号。工具仅阻断常见安装路径/profile/Explorer verb，不能证明设备物理性或没有另一个用户的机器范围安装；操作人必须确认。任何疑问标 blocked，不强行清理、不改安全策略、不访问实际私有仓库/账号。Linux Orca 是第 8 个独立物理 cell，本快速工具不执行它。

准备审核后的完整 git checkout、Python 3.12+ (native arch)、Git、支持 Ed25519 的 cryptography。缺依赖阻断，不退化为仅哈希。通过 [canonical 0.15.111 release](https://github.com/flowforever/GitEverything/releases/tag/fork-v0.15.111) 下载 4 个资产到空目录：`BUILD.json`、`fork-stable.json`、对应 `GitDesktop-Flowforever-macos-universal.dmg` 或 `GitDesktop-Flowforever-windows-x86_64.exe`、及其同名 `.sig`。

Mac（原生 arm64 Python）：
```bash
printf 'Exact release asset directory: '
read -r ASSETS
if ROOT="$(python3 test/e2e/physical/runner.py prepare --platform macos --assets "$ASSETS" --approved-disposable-physical-lab --operator lab-mac01)"; then
  printf '%s\n' "$ROOT"
else
  printf 'Preparation failed; stop.\n' >&2
fi
```

Windows（PowerShell）：
```powershell
$Assets = Read-Host 'Exact release asset directory'
$Root = py -3 test/e2e/physical/runner.py prepare --platform windows --assets "$Assets" --approved-disposable-physical-lab --operator lab-win01
if ($LASTEXITCODE -ne 0) { throw 'Physical preparation failed; stop' }
$Root
```

Helper 验证 reviewed checkout、精确 8-cell roster、公开 key 指纹、固定 package digest/size、BUILD identity、manifest/sidecar 一致及实际 Ed25519 payload + trusted-comment 签名；复制到新 disposable root `verified-release` 后再重验。没有自动安装、启动、账号访问、截图或物理证明。

## 2. 一次正常人工安装

只打开该 root 内 verified-release 包。Mac 用 Finder 正常安装并检查指定 bundle 的真实 codesign（`codesign --verify --deep --strict`），不去 quarantine/绕过 Gatekeeper；实际已审核 executable 叫 `gitdesktop-flowforever`，核对 Info.plist，禁止随意 PATH 寻找。Windows 正常 NSIS 安装到 lab 目录，记录实际 Authenticode 状态（updater 签名不等于 OS 签名），实际 binary `gitdesktop-flowforever.exe`；不禁用 SmartScreen。OS 拒绝运行则 blocked。About 显示 0.15.111，截图。通过正常 UI 关闭 auto updates/fetch/analytics（如提供），只注册 fixture 两个 primary checkouts，不登录任何真实账号。不要在实体设备运行 GitHub-hosted 安装脚本。

## 3. 每个 case 由真实操作人运行、自动快照

Mac:
```bash
CASE=GE-DIF-013
python3 test/e2e/physical/runner.py begin --root "$ROOT" --case "$CASE"
# 实际操作 Runbook 对应步骤，证据保存在 $ROOT/evidence/$CASE/raw/
python3 test/e2e/physical/runner.py finish --root "$ROOT" --case "$CASE"
```

Windows:
```powershell
$Case = 'GE-NAT-008'
py -3 test/e2e/physical/runner.py begin --root "$Root" --case "$Case"
# 实际操作，证据保存到 $Root\evidence\$Case\raw\
py -3 test/e2e/physical/runner.py finish --root "$Root" --case "$Case"
```

建议顺序，人工不可替换步骤：

- Mac GE-DIF-013：实体两指惯性、早释、反向、armed release、上下边界，至少各三次；Short/Continuous/Full File。每步实际 gesture video、输入设备和操作人证明。
- Mac/Win GE-NAT-008：实际 VoiceOver/NVDA、声/可见 focus 对齐；文件/两侧只读 Diff、确认取消、zoom/layout/主题。每步声音记录或 transcript + 对齐画面，无声截图不算。
- Mac/Win GE-NAT-002：实体 menu bar/notification area placement/dismiss；真实 fixture activity、排序、exact linked checkout、独立时间筛选及通知。**当前硬阻塞**：现有两 Worktree fixture 不足证明 active 时同时两 distinct recent，且无审核过 populated synthetic MR Forge、真实 >1h <4h / prior-day <3d 等 timed cohorts。用真实时间、不改时钟、不注入记录、不要登录公司/个人账号。证据不足记录 partial/blocked；需另行审核扩展 fixture 和时间样本。不得伪造通过。
- Mac/Win GE-NAT-001 **最后卸载**：真实 Finder Services/Explorer context menu，冷/热开、nested、同名、linked exact checkout、nonrepo拒绝；正常卸载后自己的 verb 消失且普通菜单保留。卸载会影响其他安装的设备不合格。

begin/finish 自动重新验签及 source、复制 fixture/包证明、保存实际 Git HEAD/branch/index/files/外部对照快照。仅允许 GE-NAT-002 对两个精确 tray-edit.txt 的真正固定改动。错误快照保留，不删除失败材料。

## 4. 封存/人工审核

在 `evidence/<CASE>/evidence.json` 手动填写每步 observed/result/真实证据 relative refs（raw/…）、device physical/class/input、reader/version、finishedAtUtc（见 raw/fixture-finish-time.json）。actual installation About 图片填 aboutEvidence；实际正常启动 0.15.111 后方可填 normalLaunchVersion、osTrustObserved（不能由 updater 签名推断）。DIF-013 actualTrackpadGesturesAttested；NAT-001 actualNativeContextMenuAndUninstallAttested；NAT-002 trayProof 真实 `realTimeCohorts,twoDistinctRecentWhileActive,populatedSyntheticMr,actualNativePlacement,notificationObserved,cohortObservation`。无完整证据填 partial/blocked + reason。不得自动赋值。

独立实际审核者审阅原始截图/视频/语音、真实操作、exact 包和 Git 快照后填写 `independentReviewer: {id,decision:"verified",at:"ISO UTC",reason}`；非同一 operator pseudonym。只保存 synthetic 证据，不保留真实用户隐私、无关通知和账户内容。

Mac:
```bash
python3 test/e2e/physical/runner.py seal --root "$ROOT" --case "$CASE"
python3 test/e2e/physical/runner.py validate --root "$ROOT" --case "$CASE" --require-review
python3 test/e2e/physical/runner.py archive --root "$ROOT" --case "$CASE"
```
Windows 改用 `py -3`、`$Root`、`$Case`。

工具核对每项 template/实际 step、相对路径/禁止链接/重复、媒体类别、文件 SHA256/字节长度、独立 reviewer 字段、source/package 和 Git 不变量。生成独立封存 JSON/ZIP 并再检查成员及哈希。不会覆盖旧 sealed evidence。失败如无法 seal，保留 raw、operator report 与失败日志，人工报告 blocked/failed。它不能鉴定图片真伪、操作人真实性、实际实体动作：所有输出均 physicalVerified:false / caseAdmitted:false，仅结构检查；仍需独立验收、原始 catalog 及准入规则。未在未知实体机器执行，未标任何 Case pass。
