# Changelog

**English** · [简体中文](https://github.com/witt-bit/jetbrains-version-control/blob/main/CHANGELOG.zh_CN.md)

Releases before 1.0.0 are archived in [CHANGELOG-archive.md](https://github.com/witt-bit/jetbrains-version-control/blob/main/CHANGELOG-archive.md).

## [Unreleased]

### Added

- **Commit settings entry** — A gear button at the bottom-right corner of the Commit panel opens the commit settings menu, where the AI model for commit message generation is chosen.
- **Repository selector** — a Repositories view at the top of the Commit panel lists every Git repository found in the workspace, including nested ones. Selecting one switches the Git Log, Commit panel, blame, decorations and status bar to it, and a repository can be dragged out of the list as a folder path.
- **Git Log keyboard shortcuts** — Show Diff, Copy Revision Number, Cherry-Pick, Checkout Revision, Revert Commit, New Branch, New Tag, Reset Current Branch and Refresh Git Log are bound while the Git Log has focus, and the bindings are shown in the commit context menu.
- **Keyboard navigation in context menus** — a menu takes focus when it opens; Up/Down move between items, Home/End jump to the ends and Enter/Space runs the focused item.
- **Multi-language support (i18n)** — The extension follows the VS Code display language on every surface.
  - Webview panels (Git Log / Commit / Push / Rollback / Conflicts / Worktree) are localized through a custom `t()/tpl()` helper whose dictionaries ship inside the extension.
  - VS Code contribution points (views, commands and the configuration title) are localized through `package.nls.<locale>.json`.
  - Extension notifications are localized with the `vscode.l10n` API and `l10n/bundle.l10n.<locale>.json`.
  - Shipped locales are English and Simplified Chinese; `jgc.locale` can force a language.
  - Adding a language means translating `webview/src/l10n/<locale>.json` and `l10n/bundle.l10n.<locale>.json`, then running `pnpm run generate:nls`.
- **Relative commit dates** — Today's and yesterday's commits show `Today 09:05` / `Yesterday 23:59`; older commits keep the full date. Hovering any date shows the complete timestamp.
- **Resizable commit message area** — Drag the grip above the message box to change its height (it defaults to a third of the panel), double-click to reset; the height is remembered.
- **Panel layout is remembered per project** — The branch tree starts at 22% and the details pane at 24% of the panel width; resizing either one is saved for that workspace.
- **Commit panel hover actions** — Hovering a file, directory or group shows inline buttons to open the file, stage or unstage (whole directories and groups included).
- **Branch prefix tree and prefix picker** — Branches are grouped by their `/` prefix by default (`feature/login` folds into a `feature` folder that shows how many branches it holds, with the full path on hover); the New Branch dialog offers a remembered prefix picker (`feature/`, `bugfix/`, `hotfix/`, `release/`, `chore/`).
- **Local History through VS Code's Timeline** — **Show Local History** on a file (editor or Commit panel context menu) opens VS Code's Timeline for it, **Show Project History** pins the workspace timeline, and **Create Local History Entry** takes a named snapshot (JetBrains' Put Label). Everything is backed by VS Code's built-in local history, so nothing extra is stored.

### Improved

- **Notifications follow the extension language** — Messages, prompts and pickers shown by the extension itself now respect `jgc.locale` instead of always following VS Code's display language, so a forced language applies everywhere.
- **Compact Git Log columns** — The author and date columns now size themselves to their content instead of a fixed width, and a long commit message can be read by scrolling horizontally while the graph, author, date and hash columns stay pinned in place.
- **The commit message keeps its room in narrow panels** — Author, date and hash columns now step aside (hash first, then date, then author) when the panel gets too narrow, instead of squeezing the message to nothing. Widening the panel brings them back, and columns you hid yourself stay hidden.
- **Much smaller webview bundle** — Only the languages and themes the merge editor uses are bundled (JavaScript, TypeScript, JSON, CSS, HTML, Markdown), shrinking the webview bundle from ~10 MB to ~1.3 MB.
- **Faster graph scrolling on large histories** — The graph now indexes lines and nodes by vertical extent and only paints what is near the viewport instead of scanning every line in the history on each scroll; very large histories no longer hit the JavaScript argument limit when computing the graph width.
- **Refresh updates both panels** — The refresh button in the Commit panel and the Refresh Git Log command now invalidate the git cache and refresh both the Commit panel and the Git Log together.

### Fixed

- **Missing translations** — Relative shelf times ("just now", "3h ago") and file counts in the Commit panel ("1 file" / "2 files") are now translated, and the Chinese label for unversioned files reads 「未跟踪的文件」 (Untracked Files).
- **Branch labels no longer pile up in the commit list** — A commit with several refs showed overlapping tag icons and a long label. It now shows one icon and one combined label (`origin & main`) right after the subject, ellipsized with the full name on hover; on narrow panels the label collapses to the branch's leaf name (`feature/login` → `login`). Git Log column headers stay on one line instead of wrapping.
- **Commit panel remembers the Directory grouping toggle** — Turning directory grouping off and reopening the panel used to turn grouping back on; the choice is now remembered.
- **Checkout explains local changes instead of failing** — Checking out a branch while you have uncommitted changes used to dump git's raw error. It now offers Smart Checkout (stash, switch, restore) or Force Checkout (discard), like IDEA.
- **Checking out a remote branch reuses the local branch** — If a local branch of the same name already exists, checking out the remote branch now switches to it instead of failing with "already exists".
- **Create Patch exports the right commit** — Exporting a patch wrote an empty file for the newest commit and every later commit for an older one; the file now contains exactly the commit you picked.
- **Inline blame shows the commit number again** — With `jgc.blame.columns` set to include `commitNumber`, the number was always missing because it was computed after the labels.
- **Shelving all changes no longer deletes untracked files it skipped** — A full shelve cleaned untracked files with `git clean -fd`, so binary or unreadable files that never made it into the patch were gone for good. Only the files that were actually shelved are removed now.
- **Rebase state is found in worktrees, and a second conflict is not an error** — Merge, cherry-pick and rebase state used to be read from `<cwd>/.git`, which is a file in a linked worktree, so those operations looked idle there. Continuing a rebase that hit another conflict also surfaced git's exit code as a failure instead of the next set of files.
- **Push says "Everything up-to-date" when there is nothing to push** — The push panel read only git's standard output, but that message goes to standard error, so an empty push still reported that commits were pushed.
- **The merge editor no longer hides your sidebar** — Opening a merge used to maximize the editor and hide the sidebar with no way back; the merge editor now opens as a normal tab.
- **Branch colors stay put** — A branch used to take whatever color the next free lane offered, so its line could change color after reloading or scrolling. Colors now derive from the branch name.
- **Git Log remembers its column layout** — Column visibility and the widths you drag the header dividers to are now kept between sessions.
- **Branch checked out in another worktree explains itself** — Checkout used to fail with git's raw "already used by worktree at …" error. It now says so and offers to open that worktree.
- **Search finds commits beyond the first page** — Searching in Git Log used to filter only the 200 commits already loaded, so an older commit could never be found. Search, author and date filters now run in git itself and keep working while more history is loaded. Pasting a commit id jumps straight to that commit.
- **Shelving selected files no longer touches the rest of the index** — Shelving a file used to unstage everything else and drop their staged state; paths containing spaces, brackets or quotes could also fail. Only the selected files are shelved now, and every other staged change stays staged.
- **Commit and Push no longer opens the push panel when the commit failed** — A rejected commit (hooks, missing identity) still opened the push panel with nothing to push; the push panel now opens only after the commit succeeds.
- **Renamed files are found under both their old and new path** — The commit panel's file tree, file filter and jump-to-source only matched the new name of a renamed file, so filtering or opening the old path found nothing.

## [1.2.0] - 2026-11-14

### Added

- **Git Reset dialog** — Reset Current Branch to Here... on a commit opens a dialog with four modes (Soft, Mixed, Hard, Keep), each explaining what it does to the working tree and the index.
- **More commit context menu actions** — Create Patch... (export the commit as a patch file), Show Repository at Revision (list the files at that revision), Compare with Local (diff against the working tree), Undo Commit... (revert the current commit; unavailable on main/master and on non-HEAD commits), Push All up to Here... (push the current branch up to that commit) and Go to Child / Parent Commit.
- **Remote context menu** — Right-clicking a remote's folder offers Edit Remote... and Remove Remote with confirmation. The folder row now matches the section header: one click selects, double click expands or collapses.
- **Manage Remotes dialog** — Lists every remote with its name and URL, and adds, renames, re-addresses or removes them, with an option to fetch right away.
- **HEAD row context menu** — New branch, compare with working tree, new worktree, update, push and rename.
- **Tag context menu** — Checkout, compare with working tree, merge into the current branch, new worktree, push to a chosen remote and delete; a multi-selection shows delete only.
- **Caret line-end blame** — The line the caret sits on shows `Who, date * summary` after the code, with `You` for your own commits and nothing for uncommitted lines. Template, message length and date format are configurable.
- **AI-generated commit messages** — The sparkle next to **Commit** writes a message for the checked files only, streams it into the input box, and can be edited or cancelled at any point. It uses any model configured in VS Code; with several installed it asks once and remembers, and the chevron reopens the picker.
- **List multi-selection** — Branches, tags and files support Shift+click ranges, Cmd/Ctrl+click toggling and Shift+Arrow keyboard ranges.
- **Copy local project setup when creating a worktree** — The New Worktree dialog gains a collapsible setup section, off by default, with two independent options.
  - **Copy files listed in .worktreeinclude** carries your local-only files — env files, editor settings, certificates — into the new worktree. The list is committed or kept private as you prefer, uses `.gitignore` syntax, is created when you open the section, and can be edited from the dialog.
  - **Run setup script** runs the script you pick once, passing the new worktree path as its argument, before the project opens. The worktree is kept even if the script fails, and the choice can be cleared again from the same row.
- **Built-in Git prompt** — A first-run prompt offers to disable VS Code's built-in Git so two Git UIs do not duplicate the status bar and decorations. It applies to the current workspace only and can be switched back at any time.
- **Changes view** — The branch context menu gains Show Diff with Working Tree: it lists everything that differs between that branch and the working tree, untracked files included, grouped by module and by directory (both on by default, switchable from the eye button) with Expand All / Collapse All. Double-click a file to open its diff against the branch; after that a single click replaces that same tab, so the editor keeps exactly one diff tab however many files you look at. The toolbar's ✕ closes the panel again — closing editor tabs never does.

### Improved

- **Consistent context menus** — Every menu in the app now looks and behaves the same: it stays inside the viewport, closes on outside click, Esc, scroll or window blur, and aligns icons and shortcuts. Text-only menus no longer leave an empty icon gutter.
- **Menu shortcuts work** — Shortcuts shown in the Commit panel menus are real VS Code keybindings, labelled per platform (`⌘D`, `⌥⌘A` on macOS; `Ctrl + D`, `Alt + Ctrl + A` on Windows/Linux), and active only while the Commit panel has focus.
- **Tag push picks a remote** — Pushing a tag asks which configured remote to use instead of assuming origin.
- **Icons in the New Worktree branch list** — Branches, remote branches and tags are now marked with the same glyphs the Git Log branch tree uses: a filled tag for the branch that is currently checked out, a dashed tag for tags, a branch marker for everything else. The `(current)`, `remote` and `tag` words they replace are gone.
- **Branches that are already checked out are flagged** — The picker and the field show, in light grey, which worktree already holds the selected branch. It is information only: creating the worktree still goes through.
- **The Commit panel and the Git Control panel are independent** — Clicking the Commit icon no longer reveals or focuses the Git Control panel, and collapsing Commit no longer closes it, so a panel you closed stays closed and a dialog open in the panel is not closed behind your back.
- **Brand mark in the status bar** — A separate icon sits to the right of the branch indicator and shows or hides the Git Control panel; the branch itself still opens the Git actions menu. Re-opening restores the panel as you left it, so a Worktrees session comes back as Worktrees rather than being forced onto Git Log. A status bar item cannot render an image, so the mark is the codicon whose shape matches the extension icon.
- **Dialogs in the panel get the whole panel** — Opening New Worktree hides the Git Log view, and opening Create Branch hides the Worktrees view, so each form is not squeezed into a share of the panel; the borrowed view comes back on close. Both forms can be dragged by any blank area and always stay inside the panel, and scrolling a branch list no longer scrolls the dialog behind it.
- **Show Tags actually works** — The sidebar's Show Tags toggle now really shows and hides the Tags section.
- **Clearer HEAD row** — The sidebar's HEAD entry reads `HEAD (Current Branch)`.
- **Simpler blame settings** — `jgc.blame.displayMode` and `jgc.blame.aroundLines` are gone: the line-number annotations always cover the whole file and only the end-of-line blame follows the caret.
- **Fewer redundant settings** — `jgc.shortcut.jumpToSourceLabel` is removed; the Jump to Source label always shows the default bindings.
- **Tidier Command Palette** — Seven development-only commands no longer appear.
- **Changelog split by language** — Release notes now come as an English file and a Simplified Chinese file, with everything before 1.0.0 archived separately, so each version is shorter to scan and the two languages are easier to keep in sync.

### Fixed

- **Phantom branch named after each remote** — The Remote section listed an extra branch named after the remote; it now shows only real remote branches.
- **Stray native menu on empty panels** — Right-clicking empty space in the Commit, Git Log and Worktree panels no longer pops the raw webview menu, while text inputs keep copy and paste.
- **Silent operation failures** — Failed Git operations from menus and panels now raise a notification carrying Git's own message instead of failing silently.
- Fix context menus being drawn behind the Git Log column header: right-clicking the topmost commit in a short panel let the Message / Author / Date / Hash row show through the menu, and its resize handles still took the cursor.
- Fix the Changes view flickering between two diff tabs, and its panel closing itself: file diffs now open as preview tabs so each click replaces the previous one in place, and closing every editor tab no longer leaves the sidebar collapsed with nothing selected.

## [1.1.3] - 2026-10-25

### Added

- **Change hover card** — Hovering a change marker or any changed line shows a card for that block: word-level highlighting for modifications, the HEAD content for deletions, and six actions — Prev Change, Next Change, Rollback Lines, Show Diff for Lines, Copy and Commit this change.
  - Manage Selection... floats the same card over the block at the caret and keeps it open until you act on it.
  - Commit this change commits just that block and leaves the rest of the file exactly as it was.
- **Explorer colours by Git status** — File names are tinted by added, modified, deleted, untracked, ignored and conflict status, so they survive disabling the built-in Git extension.
- **Gutter change markers** — A coloured bar marks every added or modified line and a short marker shows where lines were deleted; ignored files and non-repositories show nothing.
  - With inline blame on, markers keep one column and lines without a label reserve that column too.
- **Decorations can be switched off per layer** — JGC Decorations › Enabled, File Colors and Gutter Markers toggle the two layers independently, so either can fall back to VS Code's built-in decorations.
- **Customisable status colours** — The six Git status colours are exposed as `jgc.decoration.*` IDs and can be changed in Settings or `workbench.colorCustomizations`, defaulting to IDEA's palette.
- **Status bar shows the current branch** — The status bar shows the current branch with incoming and outgoing commit counts in place of the built-in Git item; clicking it opens the usual actions.
  - It follows the active editor's folder in multi-root workspaces and refreshes on any Git change. A detached HEAD is shown instead of disappearing, and checking out a remote branch warns first.
- **Editor context menu folds into one Git submenu** — Show File History moves into it, and the line-number menu gains a Manage Selection... entry.

### Improved

- **Jump to Source keeps your selection** — In a diff editor the selection and the scroll position survive the jump instead of collapsing to a bare cursor line.
- **Faster blame on large files** — Per-line label lookup uses a prebuilt line map instead of rescanning the whole output.

### Fixed

- **Each diff column controls its own blame** — The line-number menu has a single Toggle Git Blame Annotations entry that acts only on the editor the menu was opened on, so neither the two columns nor the two diff sides affect each other.
  - Virtual sides are blamed at the revision they display, and sides without a Git revision say so instead of doing nothing.
- **Commit badge appears immediately** — The pending-changes badge shows as soon as the window loads, without clicking the Commit icon first.
- **Committing respects your checkboxes** — Files that were staged but unchecked no longer end up in the commit.
- **Saving a file no longer resets the Git Log** — A plain save no longer clears the selected commit or the collapsed sequences, and does not scroll back to the top.
- **Compare with Current shows the real diff** — The branch sidebar action shows the merge-base diff instead of opening two empty documents.
- **Worktree refresh works again** — The refresh command no longer invokes itself in a loop.
- **Rollback keeps local copies** — A new file with unstaged edits is no longer deleted from disk when local copies are kept; it is only unstaged.
- **Drop Commit no longer fakes a timeout** — The operation stops reporting a timeout after 30 seconds while the rebase is still running.
- **Rollback Lines leaves other edits alone** — Rolling back one block no longer saves unrelated unsaved edits in the same file.
- **IDEA shelves restore escaped text correctly** — A literal `\n` inside a shelved file is no longer decoded into a real newline.
- **Unshelving no longer adds a blank line** — Restoring a shelf with untracked files no longer appends an empty line, and empty files produce a valid patch.
- **Local branches with a slash stay local** — Branches such as `dev/sub` are classified against the configured remotes instead of a hardcoded prefix list.
- **Continue stages only the conflicts** — Continuing a cherry-pick, rebase or merge no longer stages other modified files.
- **Block commit keeps the executable bit** — Committing a single block takes the file mode from HEAD instead of writing 100644.
- **Amend keeps your message** — Enabling Amend fills the previous message only when the box is empty.
- **Commit file lists no longer get mixed up** — Switching commits quickly no longer shows the previous commit's file list.
- **Deleted files open a diff again** — Deleted entries render as *content before deletion → empty* instead of failing with "file not found", and the HEAD ↔ Staged diff really compares against the index. Fixed by @dunlingzi in #8, reported in #7.
- **Gutter markers follow your edits** — Inserting lines above an edit no longer turns the whole modified region green.
  - Blocks separated only by a blank line merge into one modification when either side exceeds five lines, matching VS Code's quick diff.
- **Headings are no longer all caps** — Group headers, section headers and file counts in the Commit, Push and Git Log panels keep their normal casing.
- **Non-ASCII filenames** — Chinese and other non-ASCII names are no longer shown as octal escapes and every Git operation on them works again, including names with spaces, quotes or arrows. Reported by @dunlingzi in #3, fixed in #4.
- **IDEA shelf file lists are complete** — A shelf no longer omits files whose path Git had quoted.

## [1.1.2] - 2026-10-08

### Added

- **Triple-click to open the source file** — In the Commit panel file list a single click selects, a double click opens the diff and a triple click opens the file.
- **Shift range selection** — Shift+click selects a contiguous run of files in the Commit panel.
- **Jump to Source shortcut** — F4, plus Cmd+↓ on macOS and Ctrl+↓ on Windows/Linux. It works in the Commit panel, the Git Log Changed Files list and inside a diff editor, and can be rebound.
- **Commit badge** — The Commit icon in the activity bar shows how many files are pending, matching the built-in Source Control view.
- **New setting** — `jgc.shortcut.jumpToSourceLabel` controls the text beside Jump to Source in context menus; leave it empty to hide the text.

### Improved

- **Package 33% smaller** — The download shrank from 3.69 MB to 2.48 MB by dropping editor and IDE working files that were shipped by mistake, along with two unreferenced images.

### Fixed

- **Changed Files header was all caps** — It keeps its normal casing.
- **Double-click selected the file name as text** — Double-clicking a file no longer highlights its name.
- **New files did not appear right away** — The Commit panel refreshes as soon as an untracked file is created, renamed or deleted.
- **A stray border appeared while pressing Shift** — The border around the Commit file list is gone.
- **Selection kept files that no longer existed** — A refresh no longer keeps a selection pointing at removed files.

## [1.1.1] - 2026-09-12

### Added

- **Search by commit hash** — Type a commit hash in the search bar to find commits.

### Fixed

- **Commit panel text could be selected** — The file list no longer responds to mouse text selection.
- **Worktree table header was all caps** — It keeps its normal casing.

## [1.1.0] - 2026-08-29

### Added

- **Git Worktree panel** — A sidebar panel manages Git worktrees, listing branch and path with the main worktree protected from deletion.
  - The New Worktree dialog offers a searchable branch and tag dropdown (local branches, `origin/*`, tags), input filtering, an auto-filled project name and a live duplicate-name check.
  - Opening a worktree can cancel, reuse the current window or open a new one, defaulting to the `jgc.worktree.openBehavior` setting.
  - It includes a Prune button and a collapsible sidebar, defaults the location to the repository root and remembers it per repository.

## [1.0.0] - 2026-08-28

### Added

- **Inline Git blame annotations** — WebStorm-style inline blame for every line, with click-to-jump into the Git Log commit graph.
  - The line-number menu toggles between Annotate with Git Blame and Close Annotations.
  - The annotation view multi-selects Revision, Date, Author and Commit Number columns, colours by author or by commit age (or not at all), and shows names as initials, last name, first name, full name or email — keeping at least one column.
  - Colour follows commit age and can be adjusted with `jgc.blame.colorMode`; the date format comes from `jgc.blame.dateFormat` and the hash is hidden by default.

### Improved

- **Renamed to JetBrains Git Control** — Short brand JGC; the extension ID changed from `idea-like-git-graph` to `jetbrains-git-control`.

### Fixed

- **Git Log panel text could be selected** — The file list no longer responds to mouse text selection.
