# 一期需求与 Bug 清单（用户反馈收集）

收集范围：

- 本仓库 issue：[witt-bit/jetbrains-version-control](https://github.com/witt-bit/jetbrains-version-control/issues)（5 条，1 open）
- 上游 issue：[aotemj/jetbrains-git-graph](https://github.com/aotemj/jetbrains-git-graph)（issues 关闭，但 4 个 PR 有内容）、[zhyc9de/jet-git](https://github.com/zhyc9de/jet-git/issues)（4 open）
- Fork 改进：`cscolley/jetbrains-git`、`wwiki/jetbrains-version-control`、`dunlingzi/jetbrains-version-control`、`Le-dawn/jetbrains-git-graph`、`jiuxianzai/git-graph-jetbrains`、`chiyanking/jetbrains-git-graph`、`SealinRepo/jetbrains-git-graph`、`bbjyzzwwy/jetbrains-git-graph`、`fangkehou-team/jetbrains-git-graph`、`wangpi26/jetbrains-git-graph`、`zhy-ty/jetbrains-git-graph`

状态以 `main`（`feb946f`，v1.2.0 之后 131 个提交，`[Unreleased]`）为准，已核实源码。

> 进度：待修 bug 已清零（`B10` 主问题不存在，副问题已修）；fork 参考需求 7 项已落地（相对时间、提交信息区拖拽、面板比例记忆、hover 快捷操作、worktree 打开入口、分支前缀树+前缀选择器、webview bundle 体积）。剩余见文末「剩余清单」。

---

## 一、Bug

### 已修复（可回复/关闭 issue）

| # | 来源 | 问题 | 状态 |
|---|---|---|---|
| 1 | 本仓库 #7（dunlingzi） | 删除文件打开 diff 报 ENOENT，整个 diff 编辑器失败；staged diff 实际比的是工作区 | 已修：`src/extension.ts:1882-1906` 按条目解析右侧（`:0` / 空虚拟文档） |
| 2 | 本仓库 #3（dunlingzi） | 中文文件名显示为 `\NNN` 八进制转义，且中文名文件 git 操作失败 | 已修：`src/git/gitService.ts:90-94` 加 `-c core.quotepath=false`，多处 `unquoteGitPath` |
| 3 | 本仓库 #2 | Commit 窗口文字可被双击选中 | 已修 v1.1.1 |
| 4 | zhyc9de #4（fengzhongmanbu） | 按 commit id 搜索不生效 | **部分修**：`webview/src/shared/store/panel-store.ts:146-153` 匹配 hash/shortHash，但只是对已加载的 200 条做客户端过滤，老提交搜不到；见下方待修 |
| 5 | zhyc9de #1（ixzhao） | 状态栏按钮打开面板 | 已有：`git-brains.status.menu` + logo item |
| 6 | zhyc9de #3（brunovmartin） | AI 生成 commit message | 已实现（1.2.0） |

### 待修

| 优先级 | 来源 | 问题 | 定位 | 状态 |
|---|---|---|---|---|
| P2 | SealinRepo `29f520c` | 提交/推送时未提交的删除文件处理 | — | **主问题不存在（无 changelist 机制）；副问题「提交失败仍打开 Push 面板」已修（`1c12fe6` 之后一提交）** |

### 已修复（本迭代，`[Unreleased]`）

| 编号 | 提交 | 内容 |
|---|---|---|
| B1 | `aa87946` | Commit 面板 Directory 分组开关持久化 |
| B2 | `43d18aa` | 远程分支 Checkout 复用同名本地分支；脏工作区弹 Smart/Force 对话框 |
| B3 | `ba4edaf` | shelve 指定文件时不再 reset 整个索引、支持含空格/引号路径 |
| B4 | `fd8879e` | 重命名文件按新旧两侧路径都能匹配 |
| B5 | `26347f1` | 搜索/作者/日期过滤下推到 git，支持翻页与按 hash 直达 |
| B6 | `8b93ab9` | 分支被其他 worktree 占用时解释原因并提供打开该 worktree |
| B7 | `a3c048c` | Git Log 列可见性与列宽持久化 |
| B8 | `8091f25` | 分支线颜色按分支名派生，不再随 lane 变化 |
| B9 | `719c50a` | 合并编辑器不再隐藏侧边栏 |
| B11 | `187aa04` | Push 读取 stderr，「Everything up-to-date」正确显示 |
| B12 | `4d343d4` | 状态文件经真实 git dir 解析（worktree 安全）；rebase 二次冲突不再当失败 |
| B13 | `7e9f2da` | 全量 shelve 只删除真正被 shelve 的未跟踪文件（不再 `git clean -fd`） |
| B14 | `26347f1` | （同 B5） |
| — | `1c12fe6` | 相对提交时间、提交信息区拖拽高度、面板比例按项目记忆、Commit 面板 hover 快捷操作 |

## 二、需求

### 用户直接提出（issue）

| 优先级 | 来源 | 需求 | 现状 |
|---|---|---|---|
| P1 | 本仓库 #10（chuangshu） | 多 git 仓库工程下，按路径（Paths）过滤出某一代码仓的提交，类似 IDEA 的 Paths 过滤器 | 未实现：`PanelFilter` 只有 searchQuery/branch/author/dateRange/file（`webview/src/shared/store/panel-store.ts:14-20`），`file` 只由「Show File History」设置，没有路径过滤框 |
| P1 | zhyc9de #2（sproutcat） | 多 root 工作区有多个 git 仓库时只识别第一个 | 部分：`src/extension.ts:125` 面板只绑 `allGitServices[0]`，装饰/状态栏支持多仓 |
| P2 | 本仓库 #10 追问 | 需确认是「子模块」还是「父目录下多个仓库」，并给出 IDEA 截图 | 等待用户回复 |

### 高价值（fork 已有实现可参考）

| 优先级 | 来源 | 需求 | 参考实现 | 状态 |
|---|---|---|---|---|
| P1 | aotemj PR #5、jiuxianzai `26e281b` | 提交信息模板对话框 / Conventional Commits 类型选择器（feat/fix/…、scope、breaking、closed issues、实时预览） | zhy-ty `commit-template` 分支、`webview/src/commit/components/CommitTemplateDialog.tsx` | 未做 |
| P1 | jiuxianzai `984f8d1` | 分支前缀树（WebStorm 风格 `feature/` 分组）与分支前缀选择器 | `984f8d1` | **已做（`c483655`）** |
| P1 | jiuxianzai `0d95377` | 分支对比：split commit view 比较两个分支的提交差异 | `0d95377` | 未做 |
| P1 | chiyanking `6cac80f`、`21d950f`、`381442b` | 接入 VS Code 原生右键菜单 + 快捷键；仓库选择器；支持拖拽仓库 | `6cac80f`、`381442b`、`21d950f` | 未做 |
| P2 | jiuxianzai `b8f9fb8`、`b4d2fd4`、`60b17ad`、`9d801db` | Git Log 紧凑无边框布局：相对时间、内容自适应作者/日期列、固定作者/日期列 + 横向滚动、优先消息列 | 同名提交 | **相对时间已做（`1c12fe6`）；优先消息列已做（`274a0da`，窄面板依次让位哈希/日期/作者列）**；列宽自适应/横向滚动未做 |
| P2 | jiuxianzai `0fe90ff` | 提交信息区可拖拽调整高度（默认 1/3） | `0fe90ff` | **已做（`1c12fe6`）** |
| P2 | jiuxianzai `6bfe02a`、`12056b1` | 面板分栏默认比例（分支 22%、详情 24%）+ 按项目记忆布局 | `6bfe02a` | **已做（`1c12fe6`）** |
| P2 | jiuxianzai `c6bc477`、`9a8908e`、`95a2c65` | 当前分支星标固定、窄面板显示叶子分支名/仅图标 refs | 同名提交 | **叶子分支名 + 单图标合并标签已做（`1087c2e`）**；当前分支星标固定（`c6bc477`）未做 |
| P2 | jiuxianzai `0d11797` | worktree 冲突时提供「在新窗口打开冲突 worktree」 | `0d11797` | **已做（`8b93ab9`，提供打开该 worktree）** |
| P2 | fangkehou-team `66a29b0` | Commit 面板文件行 hover 快捷操作按钮 | `66a29b0` | **已做（`1c12fe6`，扩展到目录行/分组标题）** |
| P2 | wangpi26 `d1c3261` | 源代码管理（SCM）面板重构 + 子仓库支持 | `d1c3261` | 未做 |
| P2 | SealinRepo `571088e`、`053116f` | 新快捷键、差异编辑器逻辑增强 | 同名提交 | 未做 |
| P3 | jiuxianzai `5ac9985`、`8e66830`、`7031ea6` | 图覆盖层随横向滚动、图与 refs 不遮挡提交信息、refs 贴近提交主题 | 同名提交 | **refs 贴近主题 + 限宽 50% 省略已做（`1087c2e`）**；本仓库无横向滚动，`5ac9985` 不适用 |
| P3 | jiuxianzai `54d474a` | 提交文件列表文本可选中、Git Log 表头换行 | `54d474a` | **已做（`1087c2e` 表头单行省略；`.commit-file-item` 早已 `user-select: none`）** |
| P3 | jiuxianzai `512ea63`、Le-dawn `8e24b55` | Webview bundle 体积优化（9.6MB → 1.2MB / 仅打包 merge editor 所需语言与主题） | `512ea63`、`8e24b55` | **已做（`f513d88`，10.1 MB → 1.3 MB）** |

### 大型功能（cscolley/jetbrains-git 已完成，PR #11 被关闭）

基于 Rider 2026.3 反推的 17 项差距，cscolley 在 fork 里实现了 1–15（PR #11 已关闭，未合并）：

1. 交互式 rebase（pick/reword/edit/squash/fixup/drop、重排、`--onto`、autosquash、keep-empty、update-refs、rebase-merges）+ Edit Commit Message / Fixup / Squash Into
2. Push 被拒流程（Merge / Rebase / Force with lease，记住选择，首次推送自动设 upstream）
3. Update 方法与本地改动策略设置（`jgc.update.method`、`jgc.update.saveChangesPolicy`）
4. Smart checkout（Smart / Force / Cancel）
5. Fetch 选项（prune、tags mode、后台 auto-fetch）
6. Commit 选项与检查（sign-off、run hooks、大文件/CRLF/detached HEAD/缺身份警告）
7. Stash 选项（keep index、unstash as branch、clear）
8. Protected branches（拒绝 force push、删除确认、排除清理）
9. 分支清理/合并检测、set/unset upstream、worktree lock
10. Cherry-pick 空提交策略、`-x`、Log 中弱化已 cherry-pick 提交
11. Log 消息/路径过滤（match case、regex、path）+ Go To Hash/Branch/Tag
12. Annotate 移动检测与空白忽略
13. Clone / Init / submodule / sparse checkout / unshallow
14. GPG 签名
15. Changelists（IDEA 变更列表）
16. Local History（延后）
17. GitHub / GitLab 集成（延后）

另有 SealinRepo 的「加载 IDEA 项目 changelists」「AI 提交消息行级标注」，可作为 15 的参考。

---

## 三、建议的一期范围

**Bug 修复**
- aotemj PR #4：Commit 面板目录分组持久化
- aotemj PR #6：远程分支 checkout 的同名分支 + 脏工作区处理
- Le-dawn：shelve 保留暂存与字面路径；重命名文件改动树匹配
- 列布局持久化、分支颜色稳定
- 自有已知 3 项（侧边栏不恢复、isUpToDate、rebase continue 二次冲突）

**需求**
- 本仓库 #10：路径（Paths）过滤（需先与用户确认场景）
- 多仓库支持（zhyc9de #2）：仓库切换器（chiyanking 参考）
- Conventional Commits 提交模板对话框（PR #5 参考）
- 分支前缀树 + 分支对比
- Git Log 紧凑布局/相对时间/列宽自适应

**二期候选**：cscolley 的交互式 rebase、smart checkout、push 恢复、changelists 等大型功能。

---

## 四、剩余清单（截至 `8d4cc77`，v1.2.0 已发布）

Bug 侧已清零，剩下的全是需求与工程债。按「能不能马上开工」分三档。

### A. 被卡住：需要确认或提供信息

| # | 事项 | 卡在哪 |
|---|---|---|
| A1 | 本仓库 #10「按路径（Paths）过滤提交」 | 需要确认是「子模块」还是「父目录下多个独立仓库」，以及 IDEA 对应截图；`PanelFilter` 目前只有 searchQuery/branch/author/dateRange/file（`webview/src/shared/store/panel-store.ts:14-20`），没有路径输入框。多仓库场景已由 8d4cc77 的仓库选择器覆盖，可能只剩「路径过滤」本身 |
| A2 | ~~zhyc9de #2「多 root 工作区只识别第一个仓库」~~ | 已实现（8d4cc77）：提交面板顶部 Repositories 视图列出工作区（含嵌套）所有仓库，点击切换活动仓库 |
| A3 | issue 回帖 | #10 要截图/确认场景；zhyc9de #2 多仓库、#4 老提交搜索、#1 状态栏按钮（状态栏项已可点击打开面板）都可以回帖；aotemj PR #4/#6 已修可回帖 |

### B. 可直接开工：fork 已有实现，照抄即可

| 优先级 | 来源 | 内容 | 参考 |
|---|---|---|---|
| P1 | aotemj PR #5、jiuxianzai `26e281b` | Conventional Commits 提交模板对话框（类型/scope/breaking/closed issues/实时预览） | zhy-ty `commit-template` 分支的 `CommitTemplateDialog.tsx` |
| P1 | jiuxianzai `0d95377` | 分支对比：split commit view 比较两个分支的提交差异 | `0d95377` |
| P2 | jiuxianzai `c6bc477` | 当前分支星标固定（去掉「当前分支」表头行） | 同名提交 |
| P2 | wangpi26 `d1c3261` | SCM 面板重构 + 子仓库支持 | `d1c3261` |
| P2 | SealinRepo `571088e`、`053116f` | 差异编辑器逻辑增强（快捷键部分已随 8d4cc77 做了 Git Log 侧） | 同名提交 |

> 已完成、无需再做：jiuxianzai Git Log 紧凑布局（作者/日期列内容自适应、固定列 + 横向滚动，b8f9fb8/b4d2fd4/9d801db 中除去掉表头行外的部分）；chiyanking 的仓库选择器（`381442b`）、拖拽仓库（`21d950f`）、Git Log 快捷键与右键菜单键盘导航（`6cac80f` 的部分）；未整体迁移 VS Code 原生右键菜单（保留 `icons.test.tsx` 守护的 IntelliJ 图标）。

### C. 需自研：cscolley 的 17 项差距（1–15 未做，16 已改为委托 VS Code 本地历史）

| 组 | 内容 |
|---|---|
| 历史改写 | 1. 交互式 rebase（pick/reword/edit/squash/fixup/drop、重排、`--onto`、autosquash、keep-empty、update-refs、rebase-merges）+ Edit Commit Message / Fixup / Squash Into |
| 推送与更新 | 2. Push 被拒流程（Merge / Rebase / Force with lease，记住选择，首次推送自动设 upstream）<br>3. `jgc.update.method` / `jgc.update.saveChangesPolicy` |
| 检出与清理 | 4. Smart checkout 完整版（分支级已做，提交/文件级未做）<br>5. Fetch 选项（prune、tags mode、后台 auto-fetch）<br>9. 分支清理/合并检测、set/unset upstream、worktree lock |
| 提交质量门 | 6. Commit 选项与检查（sign-off、run hooks、大文件/CRLF/detached HEAD/缺身份警告）<br>14. GPG 签名 |
| 储藏与变更列表 | 7. Stash 选项（keep index、unstash as branch、clear）<br>15. Changelists（IDEA 变更列表；SealinRepo 有「加载 IDEA 项目 changelists」「AI 提交消息行级标注」可参考） |
| 分支保护 | 8. Protected branches（拒绝 force push、删除确认、排除清理） |
| cherry-pick / annotate | 10. Cherry-pick 空提交策略、`-x`、Log 中弱化已 cherry-pick 提交<br>12. Annotate 移动检测与空白忽略 |
| 日志导航 | 11. Log 消息/路径过滤（match case、regex、path）+ Go To Hash/Branch/Tag |
| 仓库生命周期 | 13. Clone / Init / submodule / sparse checkout / unshallow |
| 集成 | 17. GitHub / GitLab 集成（延后） |

### D. 工程债与发布

| # | 事项 | 现状 |
|---|---|---|
| D1 | 覆盖率缺口 | 扩展 95.79%、webview 91.02%（564 + 1257 测试）。最低：`panel/components/Toolbar.tsx` 78.78%、`panel/components/CommitList.tsx` 80.52%（8d4cc77 新增的快捷键分支未全覆）、`commit/components/CommitTab.tsx` 81.22%、`panel/components/BranchTree.tsx` 81.35%、`conflicts/merge-logic.ts` 85.91%、`shared/components/ContextMenu.tsx` 87.61%、`panel/components/GitGraphSvg.tsx` 87.12%、`RemoteManagerDialog.tsx` 88.39%、`shared/components/Tooltip.tsx` 87.5%（89-91,97-99 溢出修正因 mock 固定矩形会死循环，无法覆盖）；`repositoriesViewProvider.ts` 96.33% 行 / 71.92% 分支（71-72,107-108 是 catch 与 dispose） |
| D2 | i18n 收尾 | 已合并进 main（`89f964b`）。剩余：README「新增语言要做什么」需与 `jgc.locale` 的 enum 对齐——该 enum 与 enumDescriptions 写死在 `package.json`，只加词典不够，还要手动加枚举项 |
| D3 | 发布 1.3.0 | `package.json` 仍是 1.2.0、tag `v1.2.0` 已推；`[Unreleased]` 已积累 31 条（Added/Improved/Fixed 齐全），发版时切成 `[1.3.0]` 加日期、同步中英两份、改版本号、打 tag |
| D4 | 本地分支清理 | `backup/feat-i18n-rebased`、`backup/i18n-244056a`、`backup/i18n-before-rebase`、`tmp/merged-i18n`、`pr-4` 的内容都已 rebase 进 main（sha 全变，所以 `merge-base --is-ancestor` 报「未合并」是假象）；`feat/git-takeover`、`feat/ai-commit-message-research` 已推远端，可保留 |

### E. 已定案、不再重复讨论的限制

- **Close All 折叠侧边栏是 VS Code 自身 bug**（`LayoutService` 侧边栏分支无状态守卫），只能事后修复；零闪烁唯一办法是用户设置 `"workbench.editor.closeEmptyGroups": false`，不擅自写入。
- **状态栏只能渲染纯文本 + codicon**，放不了图片，所以项目标记用 `$(git-commit)`。
- **webview 是 iframe**，`position: fixed` 的弹窗无法溢出面板，拖拽靠几何 clamp 兜底。
- **`vscode.diff` 原位替换依赖「不 pin」**：一旦 `workbench.action.keepEditor` 把预览标签 pin 住，之后每次打开都会多一个标签。

