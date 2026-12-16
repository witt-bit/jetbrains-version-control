# 一期需求与 Bug 清单（用户反馈收集）

收集范围：

- 本仓库 issue：[witt-bit/jetbrains-version-control](https://github.com/witt-bit/jetbrains-version-control/issues)（5 条，1 open）
- 上游 issue：[aotemj/jetbrains-git-graph](https://github.com/aotemj/jetbrains-git-graph)（issues 关闭，但 4 个 PR 有内容）、[zhyc9de/jet-git](https://github.com/zhyc9de/jet-git/issues)（4 open）
- Fork 改进：`cscolley/jetbrains-git`、`wwiki/jetbrains-version-control`、`dunlingzi/jetbrains-version-control`、`Le-dawn/jetbrains-git-graph`、`jiuxianzai/git-graph-jetbrains`、`chiyanking/jetbrains-git-graph`、`SealinRepo/jetbrains-git-graph`、`bbjyzzwwy/jetbrains-git-graph`、`fangkehou-team/jetbrains-git-graph`、`wangpi26/jetbrains-git-graph`、`zhy-ty/jetbrains-git-graph`

状态以 `main`（`89f964b`）为准，已核实源码。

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

| 优先级 | 来源 | 问题 | 定位 |
|---|---|---|---|
| P1 | aotemj PR #4（zhy-ty） | Commit 面板「Directory 分组」开关不记住选择，重开又变回分组 | `webview/src/shared/store/commit-store.ts:138` `groupByDirectory: true` 硬编码，`toggleGroupByDirectory` 只改内存，无 localStorage |
| P1 | aotemj PR #6（zhy-ty） | 远程分支 Checkout：① 本地已有同名分支时静默失败（`createBranch` 报 already exists，catch 只 console.error）② 工作区有未提交改动时直接抛 git 原始错误 | `webview/src/panel/components/BranchTree.tsx:1511-1518` 走 `createBranch`；`src/git/gitService.ts:783-793` 无 `branchExists` 判断；无 Smart/Force 选择 |
| P1 | Le-dawn `0c6e3d2` | shelve 指定文件时先 `reset HEAD` 再 `add` 再 `stash --staged`，会丢原有暂存状态、破坏含空格/引号的路径 | `src/git/gitService.ts:1676-1720` `shelveChanges` |
| P1 | Le-dawn `b4cc73e` | 重命名文件的改动树按 `newPath \|\| oldPath` 匹配，只命中一侧 | `webview/src/panel/components/FileChangeTree.tsx:84-86` |
| P2 | jiuxianzai `169f213` | Checkout 失败不解释原因（worktree 冲突、脏工作区），直接抛原始错误 | `src/extension.ts:812-820` |
| P2 | bbjyzzwwy `7c2ff68` | 切换侧边栏视图时底部面板被关掉 | — |
| P2 | bbjyzzwwy `3357cf0` | Git Log 列布局不持久化 | `webview/src/shared/store/panel-store.ts:235` `visibleColumns` 无持久化（只有 `branchGroupByDirectory` 有 localStorage） |
| P2 | bbjyzzwwy `9626ae5` | 分支线颜色按 lane 分配（`src/git/graphLayout.ts:47-51` 按 `nextColorIndex % 8`），不是按分支名，同一分支滚动/重新加载后颜色可能变 | `src/git/graphLayout.ts:22-51`；fork 改为按分支名 hash 取色 |
| P2 | SealinRepo `29f520c` | 提交/推送时未提交的删除文件处理 | — |
| P3 | 自有已知 | `mergeEditorManager` 调 `maximizeEditorHideSidebar` 后从不恢复，侧边栏永久折叠 | `src/views/mergeEditorManager.ts:52` |
| P3 | 自有已知 | Push 面板 `isUpToDate` 永远 false | `src/extension.ts:964` |
| P3 | 自有已知 | `getRebaseState` 非 worktree 安全；`rebaseAction("continue")` 二次冲突时抛错 | `src/git/gitService.ts:669-676`、`860-867` |
| P3 | 自有已知 | `ideaShelveChanges` 无文件列表时执行 `git clean -fd`，会删未跟踪文件 | `src/git/gitService.ts:2109` |
| P2 | 本仓库 #10 顺带发现 | 搜索/作者/日期过滤是纯客户端，`loadMore` 不传 `search`/`author`/`file`（只传 `branch`），所以翻页时过滤结果会错乱，且老提交（超出前 200 条）搜不到 hash | `webview/src/shared/store/panel-store.ts:363-368` vs `src/extension.ts:548-562`（服务端 `getLog` 支持 `--grep`/`--author`/`-- path`） |

---

## 二、需求

### 用户直接提出（issue）

| 优先级 | 来源 | 需求 | 现状 |
|---|---|---|---|
| P1 | 本仓库 #10（chuangshu） | 多 git 仓库工程下，按路径（Paths）过滤出某一代码仓的提交，类似 IDEA 的 Paths 过滤器 | 未实现：`PanelFilter` 只有 searchQuery/branch/author/dateRange/file（`webview/src/shared/store/panel-store.ts:14-20`），`file` 只由「Show File History」设置，没有路径过滤框 |
| P1 | zhyc9de #2（sproutcat） | 多 root 工作区有多个 git 仓库时只识别第一个 | 部分：`src/extension.ts:125` 面板只绑 `allGitServices[0]`，装饰/状态栏支持多仓 |
| P2 | 本仓库 #10 追问 | 需确认是「子模块」还是「父目录下多个仓库」，并给出 IDEA 截图 | 等待用户回复 |

### 高价值（fork 已有实现可参考）

| 优先级 | 来源 | 需求 | 参考实现 |
|---|---|---|---|
| P1 | aotemj PR #5、jiuxianzai `26e281b` | 提交信息模板对话框 / Conventional Commits 类型选择器（feat/fix/…、scope、breaking、closed issues、实时预览） | zhy-ty `commit-template` 分支、`webview/src/commit/components/CommitTemplateDialog.tsx` |
| P1 | jiuxianzai `984f8d1` | 分支前缀树（WebStorm 风格 `feature/` 分组）与分支前缀选择器 | `984f8d1` |
| P1 | jiuxianzai `0d95377` | 分支对比：split commit view 比较两个分支的提交差异 | `0d95377` |
| P1 | chiyanking `6cac80f`、`21d950f`、`381442b` | 接入 VS Code 原生右键菜单 + 快捷键；仓库选择器；支持拖拽仓库 | `6cac80f`、`381442b`、`21d950f` |
| P2 | jiuxianzai `b8f9fb8`、`b4d2fd4`、`60b17ad`、`9d801db` | Git Log 紧凑无边框布局：相对时间、内容自适应作者/日期列、固定作者/日期列 + 横向滚动、优先消息列 | 同名提交 |
| P2 | jiuxianzai `0fe90ff` | 提交信息区可拖拽调整高度（默认 1/3） | `0fe90ff` |
| P2 | jiuxianzai `6bfe02a`、`12056b1` | 面板分栏默认比例（分支 22%、详情 24%）+ 按项目记忆布局 | `6bfe02a` |
| P2 | jiuxianzai `c6bc477`、`9a8908e`、`95a2c65` | 当前分支星标固定、窄面板显示叶子分支名/仅图标 refs | 同名提交 |
| P2 | jiuxianzai `0d11797` | worktree 冲突时提供「在新窗口打开冲突 worktree」 | `0d11797` |
| P2 | fangkehou-team `66a29b0` | Commit 面板文件行 hover 快捷操作按钮 | `66a29b0` |
| P2 | fangkehou-team `e7ac8c9` | 刷新按钮同时刷新 Commit 面板与 Git Log | `e7ac8c9` |
| P2 | wangpi26 `d1c3261` | 源代码管理（SCM）面板重构 + 子仓库支持 | `d1c3261` |
| P2 | SealinRepo `571088e`、`053116f` | 新快捷键、差异编辑器逻辑增强 | 同名提交 |
| P3 | jiuxianzai `5ac9985`、`8e66830`、`7031ea6` | 图覆盖层随横向滚动、图与 refs 不遮挡提交信息、refs 贴近提交主题 | 同名提交 |
| P3 | jiuxianzai `54d474a` | 提交文件列表文本可选中、Git Log 表头换行 | `54d474a` |
| P3 | jiuxianzai `512ea63`、Le-dawn `8e24b55` | Webview bundle 体积优化（9.6MB → 1.2MB / 仅打包 merge editor 所需语言与主题） | `512ea63`、`8e24b55` |
| P3 | Le-dawn `4b9670c` | 图滚动性能：索引可见行，避免全历史扫描 | `4b9670c` |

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
