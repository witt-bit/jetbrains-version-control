import * as nodefs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  AiCommitMessageController,
  type PromptFile,
} from "./ai/commitMessage.ts";
import { BlameManager } from "./blame/blameManager.ts";
import { CaretBlameController } from "./blame/caretBlame.ts";
import { BuiltinGitPrompt } from "./builtinGitPrompt.ts";
import { jumpToSourceFromDiffEditor } from "./commands/jumpToSource.ts";
import { registerMarkerActions } from "./commands/markerActions.ts";
import { FileDecorationController } from "./decorations/fileDecorations.ts";
import { GutterMarkers, type RepoEntry } from "./decorations/gutterMarkers.ts";
import { loadMarkerIcons } from "./decorations/markerHover.ts";
import { registerMarkerHoverProvider } from "./decorations/markerHoverProvider.ts";
import { createMarkerPopup } from "./decorations/markerPopup.ts";
import { registerAiProbe } from "./dev/aiProbe.ts";
import { patchFileName } from "./git/exportFileName.ts";
import { GitService } from "./git/gitService.ts";
import { runSetupScript } from "./git/setupScript.ts";
import type { DiffFile, LaneSnapshot } from "./git/types.ts";
import { parseWorktreeConflict } from "./git/worktreeConflict.ts";
import {
  buildIncludeFileContent,
  copyIncludedFiles,
  parseIncludePatterns,
} from "./git/worktreeInclude.ts";
import { MessageRouter } from "./messages/messageRouter.ts";
import { ErrorCode } from "./messages/protocol.ts";
import { StatusBarController } from "./statusBar.ts";
import { ChangesViewProvider } from "./views/changesViewProvider.ts";
import { CommitViewProvider } from "./views/commitViewProvider.ts";
import { ConflictsManager } from "./views/conflictsManager.ts";
import { DiffEditorManager } from "./views/diffEditorManager.ts";
import {
  GIT_BRAINS_SCHEME,
  GitContentProvider,
} from "./views/gitContentProvider.ts";
import { GitLogViewProvider } from "./views/gitLogViewProvider.ts";
import { MergeEditorManager } from "./views/mergeEditorManager.ts";
import { PushPanel } from "./views/pushPanel.ts";
import type { RollbackFileInfo } from "./views/rollbackPanel.ts";
import { RollbackPanel } from "./views/rollbackPanel.ts";
import { WorktreeViewProvider } from "./views/worktreeViewProvider.ts";
import { GitWatcher } from "./watchers/gitWatcher.ts";

const NOT_GIT_REPO = { status: "not_git_repo" as const, data: null };

/** Temporary storage for shelf diff content (base/modified) */
const shelfDiffContent = new Map<string, string>();

/** Remember virtual-diff content, evicting the oldest entries past a cap. */
function rememberShelfContent(key: string, content: string): void {
  while (shelfDiffContent.size >= 100) {
    const oldest = shelfDiffContent.keys().next().value;
    if (oldest === undefined) break;
    shelfDiffContent.delete(oldest);
  }
  shelfDiffContent.set(key, content);
}

/** Wrap a git operation with progress events */
function withProgress(
  messageRouter: MessageRouter,
  fn: () => Promise<unknown>,
): Promise<unknown> {
  messageRouter.broadcastEvent("operationStart", {});
  return fn().finally(() => {
    messageRouter.broadcastEvent("operationEnd", {});
  });
}

export function activate(context: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel("JGC", { log: true });
  context.subscriptions.push(log);
  log.info("activating");

  // One-time offer to disable VS Code's built-in Git extension — JGC
  // replaces it, and running both duplicates the status bar, SCM decorations
  // and file watching. The user decides; the answer is remembered.
  context.subscriptions.push(new BuiltinGitPrompt((m) => log.info(m)));

  /**
   * Per-decoration tracing, off unless the user raises the channel to Debug
   * ("Developer: Set Log Level…"). The decoration layers log per file and per
   * run, which is far too much for the default Info level.
   */
  const trace = (message: string): void => {
    if (log.logLevel <= vscode.LogLevel.Debug) {
      log.debug(message);
    }
  };

  // 0. Dev-only AI probe (no-op outside Extension Development Host)
  registerAiProbe(context);

  // 1. MessageRouter (always created)
  const messageRouter = new MessageRouter();

  // 2. GitLogViewProvider (always registered)
  const logProvider = new GitLogViewProvider(
    context.extensionUri,
    messageRouter,
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      GitLogViewProvider.viewType,
      logProvider,
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );

  // 2b. Git services for all workspace folders
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const allWorkspaceRoots = (vscode.workspace.workspaceFolders ?? []).map(
    (f) => f.uri.fsPath,
  );
  let gitService: GitService | null = null;
  let diffManager: DiffEditorManager | null = null;
  let gutterMarkers: GutterMarkers | undefined;

  const allGitServices: GitService[] = [];
  for (const root of allWorkspaceRoots) {
    allGitServices.push(new GitService(root));
  }

  if (workspaceRoot) {
    gitService = allGitServices[0] ?? new GitService(workspaceRoot);

    // Register virtual document provider for git file content
    const contentProvider = new GitContentProvider(gitService);
    contentProvider.setExternalContentMap(shelfDiffContent);
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(
        GIT_BRAINS_SCHEME,
        contentProvider,
      ),
      vscode.workspace.registerFileSystemProvider(
        GIT_BRAINS_SCHEME,
        contentProvider,
        { isReadonly: true },
      ),
    );

    diffManager = new DiffEditorManager(gitService);
  }

  // 2b. AI commit-message controller (needs a repository, so inside the guard)
  const aiCommit = gitService
    ? new AiCommitMessageController(context.workspaceState)
    : null;

  // 2c. CommitViewProvider (always registered)
  // Carrier for the Commit activity-bar badge (see CommitViewProvider). The
  // view never renders — it exists only so `TreeView.badge` can push the
  // pending-changes count to the container icon before the Commit panel is
  // ever opened, which a lazily-resolved WebviewView cannot do.
  const commitBadgeView = vscode.window.createTreeView<never>(
    "git-brains.commitBadge",
    { treeDataProvider: new CommitBadgeTreeDataProvider() },
  );
  context.subscriptions.push(commitBadgeView);
  const commitProvider = new CommitViewProvider(
    context.extensionUri,
    messageRouter,
    allGitServices.map((s) => s.cache),
    allGitServices,
    commitBadgeView,
  );
  context.subscriptions.push(commitProvider);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      CommitViewProvider.viewType,
      commitProvider,
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );

  // 2d. WorktreeViewProvider (always registered)
  const worktreeProvider = new WorktreeViewProvider(
    context.extensionUri,
    messageRouter,
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      WorktreeViewProvider.viewType,
      worktreeProvider,
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );

  // 2e. ChangesViewProvider (always registered)
  const changesProvider = new ChangesViewProvider(
    context.extensionUri,
    messageRouter,
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChangesViewProvider.viewType,
      changesProvider,
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );

  // 3. MergeEditorManager + ConflictsManager (always created)
  const mergeManager = new MergeEditorManager(
    context.extensionUri,
    messageRouter,
  );
  const conflictsManager = new ConflictsManager(
    context.extensionUri,
    messageRouter,
  );

  // 4. PushPanel
  const pushPanel = new PushPanel(context.extensionUri, messageRouter);

  // 4b. RollbackPanel
  const rollbackPanel = new RollbackPanel(context.extensionUri, messageRouter);

  // 4c. Inline blame annotations ("Annotate with Git Blame")
  const blameManager = new BlameManager(
    allGitServices.map((service, i) => ({
      root: allWorkspaceRoots[i],
      service,
    })),
    messageRouter,
    // Blame writes its attachments first; re-creating the pads and markers
    // afterwards keeps them on the right of the blame column.
    () => gutterMarkers?.rebuild(),
  );
  blameManager.register();
  context.subscriptions.push(blameManager);

  // End-of-line caret blame: `Who, date * summary` follows the caret.
  const caretBlame = new CaretBlameController(
    allGitServices.map((service, i) => ({
      root: allWorkspaceRoots[i],
      service,
    })),
    messageRouter,
  );
  context.subscriptions.push(caretBlame);

  /**
   * The editor a gutter menu entry was opened on. VS Code forwards
   * `{ lineNumber, uri }` from the line-number context menu, which names the
   * exact editor — in a diff, both columns then act on their own side
   * independently instead of whichever one happens to be "active".
   */
  const editorFromMenuArg = (arg?: unknown): vscode.TextEditor | undefined => {
    const uri =
      arg instanceof vscode.Uri
        ? arg
        : arg && typeof arg === "object" && "uri" in arg
          ? (arg as { uri?: vscode.Uri }).uri
          : undefined;
    if (!uri) return undefined;
    return vscode.window.visibleTextEditors.find(
      (candidate) => candidate.document.uri.toString() === uri.toString(),
    );
  };

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "git-brains.annotateWithGitBlame",
      (arg?: unknown) => {
        void blameManager.toggle(editorFromMenuArg(arg));
      },
    ),
    // Jump to Source. Two sources of intent: a diff editor (resolved here, at
    // the cursor line) or the Commit panel (whose highlighted file lives in the
    // webview store, so the webview resolves it against its own state).
    vscode.commands.registerCommand(
      "git-brains.commit.jumpToSource",
      async () => {
        if (await jumpToSourceFromDiffEditor()) {
          return;
        }
        messageRouter.broadcastEvent("jumpToSourceRequested", {});
      },
    ),

    // Shortcut commands for Commit panel file operations. Each broadcasts
    // an event so the webview resolves the highlighted file against its store.
    vscode.commands.registerCommand("git-brains.commit.showDiff", () =>
      messageRouter.broadcastEvent("showDiffRequested", {}),
    ),
    vscode.commands.registerCommand("git-brains.commit.stageFile", () =>
      messageRouter.broadcastEvent("stageFileRequested", {}),
    ),
    vscode.commands.registerCommand("git-brains.commit.rollbackFile", () =>
      messageRouter.broadcastEvent("rollbackFileRequested", {}),
    ),
    vscode.commands.registerCommand("git-brains.commit.deleteFile", () =>
      messageRouter.broadcastEvent("deleteFileRequested", {}),
    ),
    vscode.commands.registerCommand("git-brains.commit.unshelveChanges", () =>
      messageRouter.broadcastEvent("unshelveChangesRequested", {}),
    ),
    vscode.commands.registerCommand(
      "git-brains.commit.toggleGroupByDirectory",
      () => messageRouter.broadcastEvent("toggleGroupByDirectoryRequested", {}),
    ),
  );

  // 5. Register VSCode commands (always registered)
  context.subscriptions.push(
    vscode.commands.registerCommand("git-brains.openPushPanel", async () => {
      if (!gitService) return;
      const branch = await gitService.getCurrentBranch();
      if (branch) {
        const remote = await gitService.getDefaultRemote(branch);
        pushPanel.open(branch, remote);
      }
    }),
    vscode.commands.registerCommand(
      "git-brains.openMergeEditor",
      (file?: string) => {
        mergeManager.openMergeEditor(file ?? "untitled");
      },
    ),
    vscode.commands.registerCommand(
      "git-brains.openDiffEditor",
      (commit?: string, filePath?: string) => {
        if (commit && filePath && diffManager) {
          diffManager.openDiffEditor(commit, filePath);
        }
      },
    ),
    vscode.commands.registerCommand("git-brains.refreshLog", () => {
      gitService?.invalidateCache();
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    }),
    vscode.commands.registerCommand("git-brains.commitPanel.refresh", () => {
      // Same refresh as the Commit toolbar button: one broadcast makes both
      // the Commit panel and the Git Log webviews refetch.
      gitService?.invalidateCache();
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    }),
    vscode.commands.registerCommand("git-brains.nextDiff", async () => {
      if (diffManager) {
        const result = await diffManager.nextDiff();
        if (!result) {
          void vscode.window.showInformationMessage(
            vscode.l10n.t(
              "JGC: No diff file list. Double-click a file in Changed Files first.",
            ),
          );
        }
      } else {
        void vscode.window.showInformationMessage(
          vscode.l10n.t("JGC: No workspace open."),
        );
      }
    }),
    vscode.commands.registerCommand("git-brains.prevDiff", async () => {
      if (diffManager) {
        const result = await diffManager.prevDiff();
        if (!result) {
          void vscode.window.showInformationMessage(
            vscode.l10n.t(
              "JGC: No diff file list. Double-click a file in Changed Files first.",
            ),
          );
        }
      } else {
        void vscode.window.showInformationMessage(
          vscode.l10n.t("JGC: No workspace open."),
        );
      }
    }),
    vscode.commands.registerCommand("git-brains.openConflicts", () => {
      conflictsManager.openConflictsPanel();
    }),
    vscode.commands.registerCommand(
      "git-brains.openMergeEditorFromSCM",
      (arg?: unknown) => {
        const filePath = getScmResourcePath(arg);
        if (!filePath) {
          void vscode.window.showWarningMessage(
            vscode.l10n.t("Unable to locate conflict file from SCM item."),
          );
          return;
        }
        mergeManager.openMergeEditor(filePath);
      },
    ),
    vscode.commands.registerCommand(
      "git-brains.showFileHistory",
      async (uri?: vscode.Uri) => {
        const fileUri = uri ?? vscode.window.activeTextEditor?.document.uri;
        if (!fileUri || !workspaceRoot) return;
        const relativePath = vscode.workspace.asRelativePath(fileUri, false);
        // Ensure the Git Log panel is visible before sending the event
        await vscode.commands.executeCommand("git-brains.gitLog.focus");
        // Send file filter to webview
        messageRouter.broadcastEvent("showFileHistory", {
          file: relativePath,
        });
      },
    ),
    vscode.commands.registerCommand(
      "git-brains.showLocalHistory",
      async (uri?: vscode.Uri) => {
        const resource = uri ?? vscode.window.activeTextEditor?.document.uri;
        if (resource) {
          await vscode.commands.executeCommand("files.openTimeline", resource);
          return;
        }
        await vscode.commands.executeCommand("timeline.focus");
      },
    ),
    vscode.commands.registerCommand(
      "git-brains.createLocalHistoryEntry",
      async () => {
        if (!vscode.window.activeTextEditor) {
          void vscode.window.showWarningMessage(
            vscode.l10n.t("Open a file to create a local history entry."),
          );
          return;
        }
        await vscode.commands.executeCommand(
          "workbench.action.localHistory.create",
        );
      },
    ),
    vscode.commands.registerCommand(
      "git-brains.showProjectHistory",
      async () => {
        await vscode.commands.executeCommand("timeline.focus");
        try {
          await vscode.commands.executeCommand(
            "timeline.showWorkspaceTimeline",
          );
        } catch (error) {
          void vscode.window.showWarningMessage(
            vscode.l10n.t(
              "Unable to open the project timeline: {0}",
              String(error),
            ),
          );
        }
      },
    ),
    vscode.commands.registerCommand("git-brains.editSource", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;

      const uri = editor.document.uri;
      const line = editor.selection.active.line;
      const character = editor.selection.active.character;

      // Resolve the actual workspace file path from diff URI
      // Format: git-brains:/<relativePath>?ref=<commitHash>
      let filePath: string | undefined;

      if (uri.scheme === "file") {
        filePath = uri.fsPath;
      } else if (uri.scheme === "git-brains" || uri.scheme === "git") {
        // Extract relative path from URI path (strip leading /)
        const relativePath = uri.path.startsWith("/")
          ? uri.path.slice(1)
          : uri.path;
        if (relativePath && workspaceRoot) {
          filePath = vscode.Uri.joinPath(
            vscode.Uri.file(workspaceRoot),
            relativePath,
          ).fsPath;
        }
      } else {
        // Other schemes (e.g. vscode builtin git) — try path
        const relativePath = uri.path.startsWith("/")
          ? uri.path.slice(1)
          : uri.path;
        if (relativePath && workspaceRoot) {
          filePath = vscode.Uri.joinPath(
            vscode.Uri.file(workspaceRoot),
            relativePath,
          ).fsPath;
        }
      }

      if (!filePath) return;

      // Check if file exists before opening
      const fileUri = vscode.Uri.file(filePath);
      try {
        await vscode.workspace.fs.stat(fileUri);
      } catch {
        void vscode.window.showWarningMessage(
          vscode.l10n.t("Source file does not exist in the working directory."),
        );
        return;
      }

      const doc = await vscode.workspace.openTextDocument(fileUri);
      await vscode.window.showTextDocument(doc, {
        selection: new vscode.Range(line, character, line, character),
        preview: false,
      });
    }),
  );

  // 5b. Worktree commands
  context.subscriptions.push(
    vscode.commands.registerCommand("git-brains.worktrees.new", () => {
      vscode.commands.executeCommand("git-brains.worktrees.focus");
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("git-brains.worktrees.refresh", () => {
      // The Worktree webview refetches on gitStateChanged; invoking this
      // command's own id here would recurse forever.
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    }),
  );

  // 6. Register command handlers to MessageRouter
  // If GitService is unavailable, handlers return { status: 'not_git_repo' }

  messageRouter.handle("openMergeEditor", async (params) => {
    const file = (params.file as string) ?? "untitled";
    mergeManager.openMergeEditor(file);
    return undefined;
  });

  messageRouter.handle("openDiffEditor", async (params) => {
    if (!diffManager) return undefined;
    const commit = params.commit as string;
    const filePathParam = params.filePath as string | undefined;
    const fileParam = params.file as string | DiffFile | undefined;
    const baseRef = params.baseRef as string | undefined;
    const cherryPickHashes = params.cherryPickHashes as string[] | undefined;
    const fileList = params.fileList as DiffFile[] | undefined;
    const fileMeta =
      typeof fileParam === "object" && fileParam !== null
        ? (fileParam as DiffFile)
        : undefined;
    const filePath =
      filePathParam ??
      (typeof fileParam === "string" ? fileParam : undefined) ??
      fileMeta?.newPath ??
      fileMeta?.oldPath;

    if (commit && filePath) {
      // Set file list for next/prev navigation
      if (fileList && fileList.length > 0) {
        diffManager.setDiffFileList(
          fileList,
          commit,
          baseRef,
          cherryPickHashes,
        );
        // Set current index to the file being opened. A renamed file can be
        // addressed by either side of the rename.
        const idx = fileList.findIndex(
          (f) => f.newPath === filePath || f.oldPath === filePath,
        );
        if (idx >= 0) {
          diffManager.setCurrentIndex(idx);
        }
      }

      await diffManager.openDiffEditor(
        commit,
        filePath,
        fileMeta,
        baseRef,
        cherryPickHashes,
      );
    }
    return undefined;
  });

  messageRouter.handle("getGraphData", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    const options = {
      maxCount: (params.maxCount as number) ?? 200,
      skip: params.skip as number | undefined,
      branch: params.branch as string | undefined,
      search: params.search as string | undefined,
      author: params.author as string | undefined,
      file: params.file as string | undefined,
      since: params.since as string | undefined,
      until: params.until as string | undefined,
    };
    const snapshot = params.snapshot as LaneSnapshot | undefined;
    const result = await gitService.getGraphTopology(options, snapshot);
    return result;
  });

  messageRouter.handle("getLog", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    return gitService.getLog(
      params as Record<string, unknown> & { maxCount?: number },
    );
  });

  messageRouter.handle("loadMoreLog", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    const options = {
      maxCount: (params.count as number) ?? 200,
      skip: (params.skip as number) ?? 0,
      branch: params.branch as string | undefined,
      search: params.search as string | undefined,
      author: params.author as string | undefined,
      file: params.file as string | undefined,
      since: params.since as string | undefined,
      until: params.until as string | undefined,
    };
    const snapshot = params.snapshot as LaneSnapshot | undefined;
    const result = await gitService.getGraphTopology(options, snapshot);
    return result;
  });

  messageRouter.handle("getBranches", async () => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    return gitService.getBranches();
  });

  messageRouter.handle("getRemoteBranches", async () => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    // Invalidate branch cache to reflect latest remote changes
    gitService.cache.invalidate("branches");
    return gitService.getRemoteBranches();
  });

  messageRouter.handle("getTags", async () => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    return gitService.getTags();
  });

  messageRouter.handle("getDiff", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    const ref1 = params.ref1 as string;
    const ref2 = params.ref2 as string;
    const file = params.file as string | undefined;
    return gitService.getDiff(ref1, ref2, file);
  });

  messageRouter.handle("getFileContent", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    const ref = params.ref as string;
    const filePath = params.filePath as string;
    return gitService.getFileContent(ref, filePath);
  });

  messageRouter.handle("getCommitFiles", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    const hash = params.hash as string;
    return gitService.getCommitFiles(hash);
  });

  messageRouter.handle("getCommitRangeFiles", async (params) => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    const hashes = params.hashes as string[];
    return gitService.getCommitRangeFiles(hashes);
  });

  messageRouter.handle("getStatus", async () => {
    if (!gitService) {
      return NOT_GIT_REPO;
    }
    return gitService.getStatus();
  });

  messageRouter.handle("getMergeState", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return gitService.getMergeState();
  });

  messageRouter.handle("getCherryPickState", async () => {
    if (!gitService) return { isCherryPicking: false };
    return gitService.getCherryPickState();
  });

  messageRouter.handle("cherryPickAction", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const action = params.action as "continue" | "abort" | "skip";
    return withProgress(messageRouter, async () => {
      await gitService.cherryPickAction(action);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      messageRouter.broadcastEvent("commitStateChanged", {});
      return { success: true };
    });
  });

  messageRouter.handle("getRebaseState", async () => {
    if (!gitService) return { isRebasing: false };
    return gitService.getRebaseState();
  });

  messageRouter.handle("rebaseAction", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const action = params.action as "continue" | "abort" | "skip";
    return withProgress(messageRouter, async () => {
      await gitService.rebaseAction(action);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      messageRouter.broadcastEvent("commitStateChanged", {});
      return { success: true };
    });
  });

  messageRouter.handle("mergeAction", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const action = params.action as "continue" | "abort";
    return withProgress(messageRouter, async () => {
      if (action === "continue") {
        await gitService.mergeContinue();
      } else {
        await gitService.mergeAbort();
      }
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      messageRouter.broadcastEvent("commitStateChanged", {});
      return { success: true };
    });
  });

  messageRouter.handle("getConflictFiles", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return gitService.getConflictFiles();
  });

  messageRouter.handle("openConflictsPanel", async () => {
    await vscode.commands.executeCommand("git-brains.openConflicts");
    return { success: true };
  });

  messageRouter.handle("getFileVersions", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePath = params.filePath as string;
    const versions = await gitService.getFileVersions(filePath);
    const mergeState = await gitService.getMergeState();
    const ext = filePath.split(".").pop() ?? "";
    return {
      ...versions,
      language: extToLanguage(ext),
      mergeMsg: mergeState.mergeMsg,
    };
  });

  messageRouter.handle("saveMergedContent", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.saveMergedContent(
      params.filePath as string,
      params.content as string,
    );
    return { success: true };
  });

  messageRouter.handle("stageFile", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.stageFile(params.filePath as string);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("stageFiles", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePaths = params.filePaths as string[];
    if (Array.isArray(filePaths) && filePaths.length > 0) {
      await gitService.stageFiles(filePaths);
    }
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("acceptOurs", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.acceptOurs(params.filePath as string);
    return { success: true };
  });

  messageRouter.handle("acceptTheirs", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.acceptTheirs(params.filePath as string);
    return { success: true };
  });

  messageRouter.handle("confirmCancelMerge", async (params) => {
    const hasChanges = params.hasChanges as boolean;
    if (!hasChanges) return { confirmed: true };
    const discard = vscode.l10n.t("Discard");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t("You have unsaved merge changes. Discard them?"),
      { modal: true },
      discard,
    );
    return { confirmed: choice === discard };
  });

  messageRouter.handle("closeMergeEditor", async (params) => {
    const filePath = params.filePath as string;
    mergeManager.closeMergeEditor(filePath);
    return { success: true };
  });

  messageRouter.handle("openFile", async (params) => {
    const filePath = params.filePath as string;
    const absPath = workspaceRoot
      ? vscode.Uri.joinPath(vscode.Uri.file(workspaceRoot), filePath)
      : vscode.Uri.file(filePath);
    try {
      await vscode.commands.executeCommand("vscode.open", absPath);
    } catch {
      // Fallback for files that can't be opened in any editor
      await vscode.env.openExternal(absPath);
    }
    return { success: true };
  });

  messageRouter.handle("showInputBox", async (params) => {
    const prompt = params.prompt as string | undefined;
    const value = params.value as string | undefined;
    const placeHolder = params.placeHolder as string | undefined;
    const result = await vscode.window.showInputBox({
      prompt,
      value,
      placeHolder,
    });
    return { value: result ?? null };
  });

  messageRouter.handle("showQuickPick", async (params) => {
    const items = (params.items as string[]) ?? [];
    const placeHolder = params.placeHolder as string | undefined;
    const picked = await vscode.window.showQuickPick(items, { placeHolder });
    return { value: picked ?? null };
  });

  messageRouter.handle("showConfirmMessage", async (params) => {
    const message = params.message as string;
    const confirmLabel = (params.confirmLabel as string) || vscode.l10n.t("OK");
    const result = await vscode.window.showWarningMessage(
      message,
      { modal: true },
      confirmLabel,
    );
    return { confirmed: result === confirmLabel };
  });

  messageRouter.handle("showWarningMessage", async (params) => {
    const message = params.message as string;
    void vscode.window.showWarningMessage(message);
    return { success: true };
  });

  messageRouter.handle("showErrorNotification", async (params) => {
    const message = params.message as string;
    void vscode.window.showErrorMessage(message);
    return { success: true };
  });

  messageRouter.handle("showInfoNotification", async (params) => {
    const message = params.message as string;
    void vscode.window.showInformationMessage(message);
    return { success: true };
  });

  messageRouter.handle("checkoutBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    return withProgress(messageRouter, async () => {
      try {
        await gitService.checkout(branchName);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // IDEA lets the user pick between stashing and discarding local
        // changes instead of dumping git's raw error. The dialog lives in the
        // webview: a modal vscode.window.showWarningMessage would block this
        // request past the webview's 10 s timeout.
        if (GitService.isLocalChangesConflict(message)) {
          return {
            success: false,
            needsDecision: true,
            targetBranch: branchName,
          };
        }
        const worktreePath = parseWorktreeConflict(message);
        if (worktreePath) {
          return {
            success: false,
            worktreeConflict: true,
            worktreePath,
          };
        }
        throw err;
      }
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("checkoutResolveLocalChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    const mode = params.mode as string;
    return withProgress(messageRouter, async () => {
      if (mode === "force") {
        await gitService.forceCheckout(branchName);
      } else {
        await gitService.smartCheckout(branchName);
      }
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("checkoutRemoteBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const remoteRef = params.remoteRef as string;
    const localName = params.localName as string;
    return withProgress(messageRouter, async () => {
      // A local branch of the same name already exists: just switch to it
      // instead of failing with "a branch named X already exists".
      if (!(await gitService.branchExists(localName))) {
        await gitService.createBranch(localName, remoteRef, false);
      }
      try {
        await gitService.checkout(localName);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (GitService.isLocalChangesConflict(message)) {
          return {
            success: false,
            needsDecision: true,
            targetBranch: localName,
          };
        }
        const worktreePath = parseWorktreeConflict(message);
        if (worktreePath) {
          return {
            success: false,
            worktreeConflict: true,
            worktreePath,
          };
        }
        throw err;
      }
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("createBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const newBranchName = params.newBranchName as string;
    const startPoint = params.startPoint as string;
    const checkout = params.checkout as boolean | undefined;
    const force = params.force as boolean | undefined;
    await gitService.createBranch(newBranchName, startPoint, force ?? false);
    if (checkout) {
      await gitService.checkout(newBranchName);
    }
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("getRemoteUrls", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return { remotes: await gitService.getRemoteUrls() };
  });

  messageRouter.handle("addRemote", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const name = params.name as string;
    const url = params.url as string;
    await gitService.addRemote(name, url);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("removeRemote", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const name = params.name as string;
    await gitService.removeRemote(name);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("setRemoteUrl", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const name = params.name as string;
    const url = params.url as string;
    await gitService.setRemoteUrl(name, url);
    return { success: true };
  });

  messageRouter.handle("renameRemote", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const oldName = params.oldName as string;
    const newName = params.newName as string;
    await gitService.renameRemote(oldName, newName);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("deleteBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    const isRemote = params.isRemote as boolean;
    const force = params.force as boolean | undefined;
    if (isRemote) {
      await gitService.deleteRemoteBranch(branchName);
    } else {
      await gitService.deleteBranch(branchName, force ?? false);
    }
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("renameBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const oldName = params.oldName as string;
    const newName = params.newName as string;
    await gitService.renameBranch(oldName, newName);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("mergeBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    return withProgress(messageRouter, async () => {
      await gitService.merge(branchName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("rebaseBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const onto = params.onto as string;
    return withProgress(messageRouter, async () => {
      await gitService.rebase(onto);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("checkoutAndRebase", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchToCheckout = params.branchToCheckout as string;
    const rebaseOnto = params.rebaseOnto as string;
    return withProgress(messageRouter, async () => {
      await gitService.checkoutAndRebase(branchToCheckout, rebaseOnto);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("pushBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    const force = params.force as boolean | undefined;
    return withProgress(messageRouter, async () => {
      await gitService.push(branchName, force ?? false);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("getAheadCommits", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    const remote = params.remote as string | undefined;
    const commits = await gitService.getAheadCommits(branchName, remote);
    return { commits };
  });

  messageRouter.handle("executePush", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    const force = params.force as boolean | undefined;
    const remote = (params.remote as string) || "origin";
    const targetBranch = (params.targetBranch as string) || branchName;
    return withProgress(messageRouter, async () => {
      const output = await gitService.push(
        branchName,
        force ?? false,
        remote,
        targetBranch,
      );
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      messageRouter.broadcastEvent("commitStateChanged", {});
      // Return push output so webview can show result toast before closing
      const isUpToDate =
        output?.includes("Everything up-to-date") ||
        output?.includes("up to date");
      return { success: true, data: { output: output ?? "", isUpToDate } };
    });
  });

  messageRouter.handle("closePushPanel", async () => {
    pushPanel.close();
    return { success: true };
  });

  messageRouter.handle("openPushPanel", async () => {
    if (!gitService) return NOT_GIT_REPO;
    const branch = await gitService.getCurrentBranch();
    if (!branch) return { error: vscode.l10n.t("No current branch") };
    const remote = await gitService.getDefaultRemote(branch);
    pushPanel.open(branch, remote);
    return { success: true };
  });

  // ─── Rollback Panel Handlers ───────────────────────────────────────

  messageRouter.handle("openRollbackPanel", async (params) => {
    const files = params.files as RollbackFileInfo[];
    rollbackPanel.open(files);
    return { success: true };
  });

  messageRouter.handle("executeRollback", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePaths = params.filePaths as string[];
    const deleteLocalCopies = params.deleteLocalCopies as boolean;

    try {
      // Classify by whether the path exists in HEAD, not by the working-tree
      // status list: a file with both a staged add and unstaged edits yields
      // two status entries and the unstaged "modified" one used to win the
      // map, sending new files down the tracked-file path where rollback
      // deleted them from disk regardless of `deleteLocalCopies`.
      for (const filePath of filePaths) {
        const existsInHead = await gitService
          .fileExistsInHead(filePath)
          .catch(() => true);
        if (existsInHead) {
          // Tracked file: restore the HEAD version (index and working tree).
          await gitService.rollbackFile(filePath);
        } else if (deleteLocalCopies && workspaceRoot) {
          // New file: drop it from index and disk entirely.
          await gitService.rollbackFile(filePath);
        } else {
          // New file kept on disk: still take it out of the commit by
          // unstaging, leaving it as a plain untracked file.
          await gitService.unstageFile(filePath).catch(() => {
            // Untracked file — nothing in the index to remove.
          });
        }
      }

      messageRouter.broadcastEvent("commitStateChanged", {});
      rollbackPanel.close();
      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  messageRouter.handle("closeRollbackPanel", async () => {
    rollbackPanel.close();
    return { success: true };
  });

  messageRouter.handle("pullBranch", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string | undefined;
    return withProgress(messageRouter, async () => {
      await gitService.pull(branchName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("pullRebase", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string | undefined;
    return withProgress(messageRouter, async () => {
      await gitService.pullRebase(branchName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("pullMerge", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string | undefined;
    return withProgress(messageRouter, async () => {
      await gitService.pull(branchName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("fetchBranch", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return withProgress(messageRouter, async () => {
      await gitService.fetch();
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("cherryPick", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    return withProgress(messageRouter, async () => {
      await gitService.cherryPick(hash);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("checkoutCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    await gitService.checkoutCommit(hash);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("revertFileChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    const filePath = params.filePath as string;
    const status = params.status as string | undefined;
    await gitService.checkoutFileFromParent(hash, filePath, status);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("cherryPickFileChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    const filePath = params.filePath as string;
    await gitService.checkoutFileFromCommit(hash, filePath);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("resetToCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    const mode = params.mode as "soft" | "mixed" | "hard" | "keep";
    return withProgress(messageRouter, async () => {
      await gitService.resetToCommit(hash, mode);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("revertCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    return withProgress(messageRouter, async () => {
      await gitService.revertCommit(hash);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("dropCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;

    const hash = params.hash as string;

    // Validate hash format (40-char hex)
    if (!hash || !/^[0-9a-f]{40}$/i.test(hash)) {
      return {
        success: false,
        error: {
          code: ErrorCode.INVALID_REF,
          message: vscode.l10n.t("Invalid commit hash"),
        },
      };
    }

    // Check if merge commit (reject before emitting operationStart)
    const parents = await gitService.getCommitParents(hash);
    if (parents.length > 1) {
      return {
        success: false,
        error: {
          code: ErrorCode.GIT_COMMAND_FAILED,
          message: vscode.l10n.t("Merge commits cannot be dropped"),
        },
      };
    }

    // Only a commit the current branch contains can be rebased out; dropping
    // a foreign commit would otherwise fail mid-rebase.
    const isAncestor = await gitService
      .isAncestorOfHead(hash)
      .catch(() => false);
    if (!isAncestor) {
      return {
        success: false,
        error: {
          code: ErrorCode.GIT_COMMAND_FAILED,
          message: vscode.l10n.t(
            "This commit is not on the current branch, so it cannot be dropped",
          ),
        },
      };
    }

    return withProgress(messageRouter, async () => {
      await gitService.dropCommit(hash);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      messageRouter.broadcastEvent("commitStateChanged", {});
      return { success: true };
    });
  });

  messageRouter.handle("createPatchFromCommit", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const hash = params.hash as string;
    let patch: string;
    let label: { short: string; subject: string };
    try {
      [patch, label] = await Promise.all([
        gitService.getPatchForCommit(hash),
        gitService.getCommitLabel(hash),
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Could not create patch: {0}", msg),
      );
      return { success: false, error: msg };
    }
    // Ask where to put it. The old implementation wrote into the repo root,
    // leaving an untracked file the user never asked for.
    const defaultName = patchFileName(label.short, label.subject);
    const saveUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(workspaceRoot, defaultName)),
      filters: {
        [vscode.l10n.t("Patch files")]: ["patch", "diff"],
        [vscode.l10n.t("All files")]: ["*"],
      },
      title: vscode.l10n.t("Save Patch File"),
    });
    if (!saveUri) {
      return { success: false, cancelled: true };
    }
    try {
      await nodefs.writeFile(saveUri.fsPath, patch, "utf-8");
      void vscode.window.showInformationMessage(
        vscode.l10n.t("Patch saved to {0}", saveUri.fsPath),
      );
      return { success: true, path: saveUri.fsPath };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Could not save patch: {0}", msg),
      );
      return { success: false, error: msg };
    }
  });

  messageRouter.handle("showRepositoryAtRevision", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    try {
      const [paths, label] = await Promise.all([
        gitService.getRepoTreeAtRevision(hash),
        gitService.getCommitLabel(hash),
      ]);
      if (paths.length === 0) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t("That revision has no tracked files."),
        );
        return { success: false, error: "empty revision" };
      }
      const content = [
        `Repository at ${label.short} — ${label.subject}`,
        `${paths.length} tracked file(s)`,
        "",
        ...paths,
      ].join("\n");
      const doc = await vscode.workspace.openTextDocument({
        language: "plaintext",
        content,
      });
      await vscode.window.showTextDocument(doc, { preview: true });
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Could not show repository at revision: {0}", msg),
      );
      return { success: false, error: msg };
    }
  });

  messageRouter.handle("compareWithLocal", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    try {
      const [diff, label] = await Promise.all([
        gitService.getDiffWithLocal(hash),
        gitService.getCommitLabel(hash),
      ]);
      if (!diff.trim()) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t(
            "No differences between {0} and your working tree.",
            label.short,
          ),
        );
        return { success: true, empty: true };
      }
      const doc = await vscode.workspace.openTextDocument({
        language: "diff",
        content: `# Working tree vs ${label.short} — ${label.subject}\n${diff}`,
      });
      await vscode.window.showTextDocument(doc, { preview: true });
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Could not compare with local: {0}", msg),
      );
      return { success: false, error: msg };
    }
  });

  messageRouter.handle("undoCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    await gitService.undoCommit(hash);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("pushAllUpToHere", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const hash = params.hash as string;
    // Never hardcode `origin` — repos can have several remotes or none.
    const remotes = (await gitService.getRemoteUrls().catch(() => [])) ?? [];
    if (remotes.length === 0) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t("No remote configured — nothing to push to."),
      );
      return { success: false, error: "no remote" };
    }
    let remote = remotes[0].name;
    if (remotes.length > 1) {
      const picked = await vscode.window.showQuickPick(
        remotes.map((r) => r.name),
        { placeHolder: vscode.l10n.t("Push to which remote?") },
      );
      if (!picked) return { success: false, cancelled: true };
      remote = picked;
    }
    return withProgress(messageRouter, async () => {
      await gitService.pushAllUpToHere(hash, remote);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("createBranchFromCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    const hash = params.hash as string;
    const checkout = params.checkout as boolean | undefined;
    const force = params.force as boolean | undefined;
    await gitService.createBranchFromCommit(branchName, hash, force ?? false);
    if (checkout) {
      await gitService.checkout(branchName);
    }
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("createTag", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const tagName = params.tagName as string;
    const hash = params.hash as string;
    const message = params.message as string | undefined;
    await gitService.createTag(tagName, hash, message);
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("checkoutTag", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const tagName = params.tagName as string;
    return withProgress(messageRouter, async () => {
      await gitService.checkoutTag(tagName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("deleteTag", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const tagName = params.tagName as string;
    return withProgress(messageRouter, async () => {
      await gitService.deleteTag(tagName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("pushTag", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const tagName = params.tagName as string;
    const remote = (params.remote as string) || "origin";
    return withProgress(messageRouter, async () => {
      await gitService.pushTag(tagName, remote);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("mergeTag", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const tagName = params.tagName as string;
    return withProgress(messageRouter, async () => {
      await gitService.mergeTag(tagName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("showTagDiff", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const tagName = params.tagName as string;
    const diff = await gitService.showTagDiff(tagName);
    const doc = await vscode.workspace.openTextDocument({
      content: diff,
      language: "diff",
    });
    await vscode.window.showTextDocument(doc);
    return { success: true };
  });

  messageRouter.handle("showHeadDiff", async () => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const diff = await gitService.showTagDiff("HEAD");
    const doc = await vscode.workspace.openTextDocument({
      content: diff,
      language: "diff",
    });
    await vscode.window.showTextDocument(doc);
    return { success: true };
  });

  messageRouter.handle("copyToClipboard", async (params) => {
    const text = params.text as string;
    await vscode.env.clipboard.writeText(text);
    return { success: true };
  });

  messageRouter.handle("openFileAtRevision", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePath = params.filePath as string;
    const ref = params.ref as string;
    const uri = vscode.Uri.parse(
      `${GIT_BRAINS_SCHEME}:/${filePath}?ref=${ref}`,
    );
    await vscode.window.showTextDocument(uri, { preview: true });
    return { success: true };
  });

  // ─── Commit Panel Handlers ───────────────────────────────────────

  // Lets a webview drive a when-clause context key. VS Code exposes no context
  // key for "this webview view has focus", which keybindings fired from inside a
  // webview need in order to stay scoped to their own panel.
  messageRouter.handle("setContext", async (params) => {
    const key = params.key as string | undefined;
    if (!key) return;
    await vscode.commands.executeCommand(
      "setContext",
      key,
      params.value as unknown,
    );
    return { success: true };
  });

  // Aggregates the working-tree status of every workspace folder. Folders that
  // are not Git repositories are skipped.
  const collectWorkingTreeChanges = async (): Promise<
    import("./git/types").WorkingTreeFile[]
  > => {
    const allChanges: import("./git/types").WorkingTreeFile[] = [];
    for (const svc of allGitServices) {
      try {
        allChanges.push(...(await svc.getWorkingTreeChanges()));
      } catch {
        // Skip folders that aren't git repos
      }
    }
    return allChanges;
  };

  messageRouter.handle("getWorkingTreeChanges", async () => {
    if (allGitServices.length === 0) return NOT_GIT_REPO;
    return collectWorkingTreeChanges();
  });

  // Feeds the Changes view. With a base ref it lists what the branch
  // context menu asked for — everything that differs between that ref and the
  // working tree — instead of `git status`, which is empty on a clean tree even
  // when the selected branch is far away from it.
  messageRouter.handle("getChangesViewFiles", async () => {
    const baseRef = changesProvider.getBaseRef();
    if (allGitServices.length === 0) return NOT_GIT_REPO;

    // Every file carries the workspace folder it came from, so the view can
    // group by module the way IDEA does. `allGitServices` is built in
    // workspace-folder order, so the indexes line up.
    const files: (import("./git/types").WorkingTreeFile & {
      module: string;
    })[] = [];
    let lastError: unknown = null;
    for (let i = 0; i < allGitServices.length; i++) {
      const svc = allGitServices[i];
      const root = allWorkspaceRoots[i] ?? "";
      const moduleName = path.basename(root) || root;
      try {
        const changed = baseRef
          ? await svc.getChangesAgainstRef(baseRef)
          : await svc.getWorkingTreeChanges();
        for (const file of changed) {
          files.push({ ...file, module: moduleName });
        }
      } catch (err) {
        lastError = err;
      }
    }
    // A bad ref must not look like a clean tree.
    if (baseRef && files.length === 0 && lastError) throw lastError;
    return { baseRef, files };
  });

  messageRouter.handle("unstageFile", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.unstageFile(params.filePath as string);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("unstageFiles", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePaths = params.filePaths as string[];
    if (Array.isArray(filePaths)) {
      for (const filePath of filePaths) {
        await gitService.unstageFile(filePath);
      }
    }
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("stageAll", async () => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.stageAll();
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("unstageAll", async () => {
    if (!gitService) return NOT_GIT_REPO;
    await gitService.unstageAll();
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  /**
   * Commit exactly the files the webview checked. `filePaths` are selected
   * unstaged files to stage; `keepStagedPaths` are staged files the user
   * UNchecked — a plain `git commit` would sweep them in, so they are
   * unstaged first and re-staged afterwards (best effort: re-adding stages
   * the working-tree content, which equals the previously staged content
   * unless the file was edited again after staging).
   */
  const commitWithSelection = async (
    service: GitService,
    filePaths: string[] | undefined,
    keepStagedPaths: string[] | undefined,
    commitFn: () => Promise<void>,
  ): Promise<void> => {
    if (filePaths && filePaths.length > 0) {
      await service.stageFiles(filePaths);
    }
    const excluded = keepStagedPaths ?? [];
    for (const filePath of excluded) {
      try {
        await service.unstageFile(filePath);
      } catch {
        // Not in the index (e.g. raced with another process) — nothing to skip.
      }
    }
    try {
      await commitFn();
    } catch (err) {
      // Restore the user's staged grouping before surfacing the failure.
      if (excluded.length > 0) {
        await service.stageFiles(excluded).catch(() => {});
      }
      throw err;
    }
    if (excluded.length > 0) {
      await service.stageFiles(excluded).catch(() => {
        // Files may have been deleted by the commit flow; leave them unstaged.
      });
    }
  };

  messageRouter.handle("commitChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const message = params.message as string;
    const amend = params.amend as boolean | undefined;
    const filePaths = params.filePaths as string[] | undefined;
    const keepStagedPaths = params.keepStagedPaths as string[] | undefined;

    await commitWithSelection(gitService, filePaths, keepStagedPaths, () =>
      gitService.commit(message, amend ?? false),
    );
    messageRouter.broadcastEvent("commitStateChanged", {});
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("commitAndPush", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const message = params.message as string;
    const amend = params.amend as boolean | undefined;
    const filePaths = params.filePaths as string[] | undefined;
    const keepStagedPaths = params.keepStagedPaths as string[] | undefined;

    return withProgress(messageRouter, async () => {
      await commitWithSelection(gitService, filePaths, keepStagedPaths, () =>
        gitService.commitAndPush(message, amend ?? false),
      );
      messageRouter.broadcastEvent("commitStateChanged", {});
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("amendCommit", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const message = params.message as string;
    await gitService.commit(message, true);
    messageRouter.broadcastEvent("commitStateChanged", {});
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  // ─── AI Commit Message Handlers ────────────────────────────────────
  // Generation runs on the neutral vscode.lm layer; the checked files and
  // their diffs are the only context, so the message describes exactly what
  // the user is about to commit.

  /** Per-file cap on untracked file content handed to the model. */
  const MAX_UNTRACKED_CHARS = 8_000;

  messageRouter.handle("generateCommitMessage", async (params) => {
    if (!gitService || !aiCommit) return NOT_GIT_REPO;
    if (aiCommit.busy) {
      return {
        success: false,
        error: vscode.l10n.t("A generation is already in progress"),
      };
    }
    const files =
      (params.files as
        | { path: string; staged: boolean; status: string }[]
        | undefined) ?? [];
    if (files.length === 0) {
      return { success: false, error: vscode.l10n.t("No files are checked") };
    }

    try {
      const promptFiles: PromptFile[] = [];
      for (const file of files) {
        let diff: string;
        if (file.status === "untracked") {
          try {
            diff = await nodefs.readFile(
              vscode.Uri.joinPath(vscode.Uri.file(gitService.root), file.path)
                .fsPath,
              "utf-8",
            );
          } catch {
            diff = "(unreadable file)";
          }
          if (diff.length > MAX_UNTRACKED_CHARS) {
            diff = `${diff.slice(0, MAX_UNTRACKED_CHARS)}\n… (content truncated)`;
          }
        } else if (file.staged) {
          diff = await gitService.getStagedFileDiff(file.path);
        } else {
          diff = await gitService.getUnstagedFileDiff(file.path);
        }
        promptFiles.push({
          path: file.path,
          staged: file.staged,
          status: file.status,
          diff,
        });
      }

      // Style reference: the committer's OWN recent commits first — their
      // phrasing and message language are the best predictor of what they
      // expect — falling back to the repository's latest history when this
      // person has not committed here yet.
      const user = await gitService.getCurrentUser();
      let styleSubjects: string[] = [];
      let styleSource: "author" | "repository" = "repository";
      const author = user ? user.email || user.name : "";
      if (author) {
        styleSubjects = await gitService.getRecentCommitSubjectsByAuthor(
          author,
          10,
        );
        if (styleSubjects.length > 0) {
          styleSource = "author";
        }
      }
      if (styleSubjects.length === 0) {
        styleSubjects = await gitService.getRecentCommitMessages(10);
      }

      const message = await aiCommit.generate(
        promptFiles,
        { subjects: styleSubjects, source: styleSource },
        (chunk) =>
          messageRouter.broadcastEvent("aiCommitMessageDelta", { text: chunk }),
      );
      return { success: true, message };
    } catch (err: unknown) {
      if (err instanceof vscode.CancellationError) {
        return { success: false, cancelled: true };
      }
      const text = err instanceof Error ? err.message : String(err);
      // Surface failures (consent denied, quota, model gone) visibly — the
      // webview only resets its spinner.
      void vscode.window.showErrorMessage(
        vscode.l10n.t("JGC: AI commit message failed: {0}", text),
      );
      return { success: false, error: text };
    }
  });

  messageRouter.handle("cancelCommitMessage", async () => {
    aiCommit?.cancel();
    return { success: true };
  });

  /** The ✨ neighbor chevron: open the model picker and remember the choice. */
  messageRouter.handle("chooseAiModel", async () => {
    if (!aiCommit) return NOT_GIT_REPO;
    const chosen = await aiCommit.chooseModel();
    return { success: true, chosen };
  });

  messageRouter.handle("getAmendMessage", async () => {
    if (!gitService) return NOT_GIT_REPO;
    const message = await gitService.getLastCommitMessage();
    return { message };
  });

  messageRouter.handle("getRecentCommitMessages", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return gitService.getRecentCommitMessages(20);
  });

  messageRouter.handle("refreshGitState", async () => {
    if (gitService) {
      gitService.invalidateCache();
    }
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("rollbackFile", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePath = params.filePath as string;
    const rollback = vscode.l10n.t("Rollback");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t(
        'Rollback changes to "{0}"? This cannot be undone.',
        filePath,
      ),
      { modal: true },
      rollback,
    );
    if (choice !== rollback) return { success: false };
    await gitService.rollbackFile(filePath);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("rollbackFiles", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const filePaths = params.filePaths as string[];
    if (!filePaths || filePaths.length === 0) return { success: false };
    const rollback = vscode.l10n.t("Rollback");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t(
        "Rollback changes to {0} file(s)? This cannot be undone.",
        filePaths.length,
      ),
      { modal: true },
      rollback,
    );
    if (choice !== rollback) return { success: false };
    for (const filePath of filePaths) {
      await gitService.rollbackFile(filePath);
    }
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("showLocalHistory", async (params) => {
    const filePath = params.filePath as string;
    if (!filePath || !workspaceRoot) return { success: false };
    const absPath = vscode.Uri.joinPath(
      vscode.Uri.file(workspaceRoot),
      filePath,
    );
    await vscode.commands.executeCommand("files.openTimeline", absPath);
    return { success: true };
  });

  messageRouter.handle("revealInSystemExplorer", async (params) => {
    const filePath = params.filePath as string;
    if (!filePath || !workspaceRoot) return { success: false };
    const absPath = vscode.Uri.joinPath(
      vscode.Uri.file(workspaceRoot),
      filePath,
    );
    await vscode.commands.executeCommand("revealFileInOS", absPath);
    return { success: true };
  });

  messageRouter.handle("deleteFiles", async (params) => {
    if (!workspaceRoot) return NOT_GIT_REPO;
    const filePaths = params.filePaths as string[];
    if (!filePaths || filePaths.length === 0) return { success: false };

    const fileCount = filePaths.length;
    const message =
      fileCount === 1
        ? vscode.l10n.t('Delete "{0}"? This cannot be undone.', filePaths[0])
        : vscode.l10n.t("Delete {0} files? This cannot be undone.", fileCount);
    const del = vscode.l10n.t("Delete");

    const choice = await vscode.window.showWarningMessage(
      message,
      { modal: true },
      del,
    );
    if (choice !== del) return { success: false };

    for (const filePath of filePaths) {
      const fullPath = vscode.Uri.joinPath(
        vscode.Uri.file(workspaceRoot),
        filePath,
      );
      try {
        await vscode.workspace.fs.delete(fullPath, { recursive: true });
      } catch {
        // File may already be deleted, ignore
      }
    }
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  // Title of the diff tab the Changes view opened last. A single click there is
  // only allowed to *replace* that tab, never to create one: the list shows
  // file diffs as preview tabs, so a first single click with no tab open would
  // silently become the thing that creates the tab, which is the double click's
  // job. Tracking the title (rather than "a git-brains diff exists") keeps the
  // gate to our own tab, not to a diff opened from the Commit panel.
  let changesDiffTabTitle: string | null = null;

  /**
   * The tab this view opened last, if VS Code can still replace it in place.
   * A pinned tab sits outside the group's preview slot, so it cannot be
   * replaced — treat it as absent and let the double click open a fresh one.
   */
  const findChangesDiffTab = (): vscode.Tab | undefined => {
    if (!changesDiffTabTitle) return undefined;
    for (const group of vscode.window.tabGroups.all) {
      const tab = group.tabs.find((t) => t.label === changesDiffTabTitle);
      if (tab) return tab.isPreview ? tab : undefined;
    }
    return undefined;
  };

  messageRouter.handle("showDiffForWorkingFile", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const filePath = params.filePath as string;
    const staged = params.staged as boolean | undefined;
    // The Changes view asks for `singleTab`: the editor keeps exactly one diff
    // tab, so a single click replaces what the previous click opened.
    //
    // That is done with a *preview* editor, which is the only way VS Code
    // replaces a tab without ever showing two. `EditorGroupModel.openEditor`
    // routes a `pinned: false` open through `replaceEditor(preview, editor, …)`,
    // one change event that swaps the group's preview slot in place — no second
    // tab is ever laid out. Opening normally and closing the old tab afterwards
    // (tried first) always paints a frame with both tabs.
    //
    // So this path never pins the tab: `workbench.action.keepEditor` would turn
    // it into a pinned editor, which the preview slot never replaces again.
    const singleTab = params.singleTab === true;
    const preview =
      singleTab || ((params.preview as boolean | undefined) ?? false);
    if (
      singleTab &&
      params.requireExistingTab === true &&
      !findChangesDiffTab()
    ) {
      // A single click never creates the tab; the first open is the double click.
      return { success: true, skipped: true };
    }
    // The Changes view compares against the branch it was opened for; every
    // other caller keeps the HEAD ↔ working tree comparison.
    const leftRef = (params.leftRef as string | undefined) ?? "HEAD";
    // A renamed file exists under its old name in the base ref.
    const leftPath = (params.oldPath as string | undefined) ?? filePath;

    const diskUri = vscode.Uri.joinPath(
      vscode.Uri.file(workspaceRoot),
      filePath,
    );

    // Deleted files have no working-tree content and a staged deletion has
    // no index entry either; both sides must then come from virtual documents
    // (which resolve to empty content), otherwise vscode.diff fails with
    // ENOENT on the missing disk file.
    let rightUri: vscode.Uri;
    let rightLabel: string;
    if (staged) {
      rightUri = vscode.Uri.parse(`${GIT_BRAINS_SCHEME}:/${filePath}?ref=:0`);
      rightLabel = vscode.l10n.t("Staged");
    } else {
      rightLabel = vscode.l10n.t("Working Tree");
      try {
        await vscode.workspace.fs.stat(diskUri);
        rightUri = diskUri;
      } catch {
        rightUri = vscode.Uri.parse(`${GIT_BRAINS_SCHEME}:/${filePath}?ref=`);
      }
    }

    const leftUri = vscode.Uri.parse(
      `${GIT_BRAINS_SCHEME}:/${leftPath}?ref=${leftRef}`,
    );
    const title = `${filePath} (${leftRef} ↔ ${rightLabel})`;
    await vscode.commands.executeCommand(
      "vscode.diff",
      leftUri,
      rightUri,
      title,
      { preview },
    );
    // Remember the tab: the single-tab list uses its title to tell whether a
    // preview slot to replace still exists, and the Changes view uses the fact
    // that a diff tab is open to recognise "Close All" (see changesViewProvider).
    if (singleTab || preview) {
      changesDiffTabTitle = title;
    }
    if (singleTab) {
      changesProvider.noteDiffTabOpened(title);
    }
    if (!preview) {
      // Pinning is only for callers that asked for a normal tab (the Commit
      // panel). Single-tab callers must never pin — see above.
      await vscode.commands.executeCommand("workbench.action.keepEditor");
    }
    return { success: true };
  });

  // A dialog open inside the panel needs room, so it borrows the sibling view's
  // share: New Worktree (in Worktrees) hides Git Log, Create Branch (in Git Log)
  // hides Worktrees. The borrowed view is handed back when the dialog closes.
  //
  // `git-brains.<view>.toggleVisibility` is a workbench command, not public API:
  // it resolves to undefined whether it acted or not, and it silently does
  // nothing unless the container is the active pane composite. So visibility is
  // read back from the providers instead of from the return value — and the
  // restore only happens if the view is still hidden, so re-opening it by hand
  // while a dialog is up is respected.
  /** The view a panel dialog is currently borrowing, if any. */
  let hiddenForDialog: string | null = null;

  const viewVisibility: Record<string, () => boolean> = {
    [GitLogViewProvider.viewType]: () => logProvider.isVisible,
    [WorktreeViewProvider.viewType]: () => worktreeProvider.isVisible,
  };
  messageRouter.handle("setPanelDialogOpen", async (params) => {
    const open = params.open === true;
    const hideViewId = params.hideViewId as string | undefined;
    if (open) {
      if (!hideViewId) return { success: false };
      const isVisible = viewVisibility[hideViewId];
      if (!isVisible?.()) return { success: true, changed: false };
      await vscode.commands.executeCommand(`${hideViewId}.toggleVisibility`);
      hiddenForDialog = hideViewId;
      return { success: true, changed: true };
    }
    if (!hiddenForDialog) return { success: true, changed: false };
    const restoreViewId = hiddenForDialog;
    hiddenForDialog = null;
    if (viewVisibility[restoreViewId]?.())
      return { success: true, changed: false };
    await vscode.commands.executeCommand(`${restoreViewId}.toggleVisibility`);
    return { success: true, changed: true };
  });

  // Reveals the Changes view (its activity-bar container), which the branch
  // context menu calls "Show Diff with Working Tree". The container is gated
  // by a context key, so it is not in the activity bar until asked for.
  messageRouter.handle("showChangesView", async (params) => {
    const baseRef = (params.baseRef as string | undefined) ?? null;
    await changesProvider.reveal(baseRef);
    return { success: true };
  });

  // The panel's own ✕. Hiding is explicit on purpose: tying it to visibility
  // made "Close All" on a diff tab close the panel as a side effect.
  messageRouter.handle("closeChangesView", async () => {
    await ChangesViewProvider.hide();
    return { success: true };
  });

  // ─── Shelf Handlers ───────────────────────────────────────────────

  messageRouter.handle("getShelves", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return gitService.getShelves();
  });

  messageRouter.handle("shelveChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const message = params.message as string | undefined;
    const filePaths = params.filePaths as string[] | undefined;
    await gitService.shelveChanges(message ?? "", filePaths);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("unshelveChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const stashId = params.stashId as string;
    const drop = (params.drop as boolean) ?? true;
    await gitService.unshelveChanges(stashId, drop);
    messageRouter.broadcastEvent("commitStateChanged", {});
    messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
    return { success: true };
  });

  messageRouter.handle("deleteShelve", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const stashId = params.stashId as string;
    const del = vscode.l10n.t("Delete");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t(
        'Delete shelved changes "{0}"? This cannot be undone.',
        stashId,
      ),
      { modal: true },
      del,
    );
    if (choice !== del) return { success: false };
    await gitService.deleteShelve(stashId);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("showShelfFileDiff", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const stashId = params.stashId as string;
    const filePath = params.filePath as string;

    // Show diff between the stash version and the parent (before stash)
    const stashUri = vscode.Uri.parse(
      `${GIT_BRAINS_SCHEME}:/${filePath}?ref=${stashId}`,
    );
    const parentUri = vscode.Uri.parse(
      `${GIT_BRAINS_SCHEME}:/${filePath}?ref=${stashId}^`,
    );
    await vscode.commands.executeCommand(
      "vscode.diff",
      parentUri,
      stashUri,
      vscode.l10n.t("{0} (Shelved: {1})", filePath, stashId),
    );
    return { success: true };
  });

  messageRouter.handle("unshelveFile", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const stashId = params.stashId as string;
    const filePath = params.filePath as string;

    // Checkout the single file from the stash into the working tree
    try {
      await gitService.checkoutFileFromCommit(stashId, filePath);
      messageRouter.broadcastEvent("commitStateChanged", {});
      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to unshelve file: {0}", message),
      );
      return { success: false };
    }
  });

  // ─── IDEA Shelf Handlers ────────────────────────────────────────────

  messageRouter.handle("getIdeaShelves", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return gitService.getIdeaShelves();
  });

  messageRouter.handle("ideaShelveChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const message = params.message as string | undefined;
    const filePaths = params.filePaths as string[] | undefined;
    await gitService.ideaShelveChanges(message ?? "", filePaths);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("ideaUnshelveChanges", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const shelfName = params.shelfName as string;
    const drop = (params.drop as boolean) ?? true;
    await gitService.ideaUnshelveChanges(shelfName, drop);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("deleteIdeaShelf", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const shelfName = params.shelfName as string;
    const del = vscode.l10n.t("Delete");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t('Delete shelf "{0}"? This cannot be undone.', shelfName),
      { modal: true },
      del,
    );
    if (choice !== del) return { success: false };
    await gitService.deleteIdeaShelf(shelfName);
    messageRouter.broadcastEvent("commitStateChanged", {});
    return { success: true };
  });

  messageRouter.handle("showIdeaShelfFileDiff", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const shelfName = params.shelfName as string;
    const filePath = params.filePath as string;

    const patchFile = `${workspaceRoot}/.idea/shelf/${shelfName}/shelved.patch`;
    try {
      const patchContent = await nodefs.readFile(patchFile, "utf-8");

      // Parse IDEA patch format to extract base content and modified content
      const { baseContent, modifiedContent } = parseIdeaPatchForFile(
        patchContent,
        filePath,
      );

      // Create virtual documents for both sides and show diff
      const baseUri = vscode.Uri.parse(
        `${GIT_BRAINS_SCHEME}:/shelved/${shelfName}/${filePath}?ref=base`,
      );
      const modifiedUri = vscode.Uri.parse(
        `${GIT_BRAINS_SCHEME}:/shelved/${shelfName}/${filePath}?ref=modified`,
      );

      // Register temporary content for these URIs
      rememberShelfContent(baseUri.toString(), baseContent);
      rememberShelfContent(modifiedUri.toString(), modifiedContent);

      await vscode.commands.executeCommand(
        "vscode.diff",
        baseUri,
        modifiedUri,
        vscode.l10n.t(
          "{0} (Shelved in {1})",
          filePath.split("/").pop() ?? filePath,
          shelfName,
        ),
      );
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Could not show diff for "{0}": {1}', filePath, msg),
      );
      return { success: false };
    }
  });

  messageRouter.handle("createPatchFromShelf", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const shelfName = params.shelfName as string;
    const patchFile = `${workspaceRoot}/.idea/shelf/${shelfName}/shelved.patch`;

    // Ask user where to save the patch
    const saveUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(`${workspaceRoot}/${shelfName}.patch`),
      filters: {
        [vscode.l10n.t("Patch files")]: ["patch", "diff"],
        [vscode.l10n.t("All files")]: ["*"],
      },
      title: vscode.l10n.t("Save Patch File"),
    });

    if (!saveUri) return { success: false };

    try {
      const patchContent = await nodefs.readFile(patchFile, "utf-8");
      await nodefs.writeFile(saveUri.fsPath, patchContent, "utf-8");
      void vscode.window.showInformationMessage(
        vscode.l10n.t("Patch saved to {0}", saveUri.fsPath),
      );
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to create patch: {0}", msg),
      );
      return { success: false };
    }
  });

  messageRouter.handle("copyShelfPatchToClipboard", async (params) => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;
    const shelfName = params.shelfName as string;
    const patchFile = `${workspaceRoot}/.idea/shelf/${shelfName}/shelved.patch`;

    try {
      const patchContent = await nodefs.readFile(patchFile, "utf-8");
      await vscode.env.clipboard.writeText(patchContent);
      void vscode.window.showInformationMessage(
        vscode.l10n.t("Patch copied to clipboard"),
      );
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to copy patch: {0}", msg),
      );
      return { success: false };
    }
  });

  messageRouter.handle("importPatches", async () => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;

    // Ask user to select patch files
    const fileUris = await vscode.window.showOpenDialog({
      canSelectMany: true,
      filters: {
        [vscode.l10n.t("Patch files")]: ["patch", "diff"],
        [vscode.l10n.t("All files")]: ["*"],
      },
      title: vscode.l10n.t("Import Patch Files"),
    });

    if (!fileUris || fileUris.length === 0) return { success: false };

    try {
      for (const uri of fileUris) {
        const patchContent = await nodefs.readFile(uri.fsPath, "utf-8");

        // Create a shelf entry from the imported patch
        const fileName = uri.fsPath.split("/").pop() ?? "Imported";
        const shelfName = fileName.replace(/\.(patch|diff)$/, "");
        await gitService.importPatchAsShelf(shelfName, patchContent);
      }

      messageRouter.broadcastEvent("commitStateChanged", {});
      void vscode.window.showInformationMessage(
        fileUris.length === 1
          ? vscode.l10n.t("Imported 1 patch")
          : vscode.l10n.t("Imported {0} patches", fileUris.length),
      );
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to import patches: {0}", msg),
      );
      return { success: false };
    }
  });

  messageRouter.handle("importPatchFromClipboard", async () => {
    if (!gitService || !workspaceRoot) return NOT_GIT_REPO;

    try {
      const clipboardContent = await vscode.env.clipboard.readText();
      if (!clipboardContent || !clipboardContent.trim()) {
        void vscode.window.showWarningMessage(
          vscode.l10n.t(
            "Clipboard is empty or does not contain patch content.",
          ),
        );
        return { success: false };
      }

      // Validate it looks like a patch
      if (
        !clipboardContent.includes("diff ") &&
        !clipboardContent.includes("---") &&
        !clipboardContent.includes("@@")
      ) {
        void vscode.window.showWarningMessage(
          vscode.l10n.t(
            "Clipboard content does not appear to be a valid patch.",
          ),
        );
        return { success: false };
      }

      const shelfName = `Clipboard patch ${new Date().toLocaleString()}`;
      await gitService.importPatchAsShelf(shelfName, clipboardContent);

      messageRouter.broadcastEvent("commitStateChanged", {});
      void vscode.window.showInformationMessage(
        vscode.l10n.t("Imported patch from clipboard as shelf entry."),
      );
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to import patch from clipboard: {0}", msg),
      );
      return { success: false };
    }
  });

  // ─── Branch Sidebar Actions ─────────────────────────────────────────

  messageRouter.handle("createBranchPrompt", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const name = params.branchName as string | undefined;
    const checkout = params.checkout as boolean | undefined;
    const force = params.force as boolean | undefined;
    if (!name) return { success: false };
    return withProgress(messageRouter, async () => {
      await gitService.createBranch(name, "HEAD", force ?? false);
      if (checkout) {
        await gitService.checkout(name);
      }
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("deleteBranchPrompt", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    if (!branchName) return { success: false };
    const del = vscode.l10n.t("Delete");
    const confirm = await vscode.window.showWarningMessage(
      vscode.l10n.t('Delete branch "{0}"?', branchName),
      { modal: true },
      del,
    );
    if (confirm !== del) return { success: false };
    return withProgress(messageRouter, async () => {
      await gitService.deleteBranch(branchName);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("compareWithCurrent", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const branchName = params.branchName as string;
    if (!branchName) return { success: false };
    const currentBranch = await gitService.getCurrentBranch();
    if (!currentBranch) return { success: false };

    // A branch has no single file to diff, so show the merge-base patch:
    // everything `branchName` carries that the current branch does not. The
    // patch rides the external content map (the same mechanism as shelf
    // diffs); a plain `git-brains:/x` URI without a `ref` would render empty.
    const patch = await gitService.getDiffBetweenBranches(
      currentBranch,
      branchName,
    );
    if (!patch.trim()) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t(
          "No differences between {0} and {1}.",
          currentBranch,
          branchName,
        ),
      );
      return { success: true };
    }
    const stamp = Date.now();
    const emptyUri = vscode.Uri.parse(
      `${GIT_BRAINS_SCHEME}:/empty-${stamp}.patch?ref=external`,
    );
    const patchUri = vscode.Uri.parse(
      `${GIT_BRAINS_SCHEME}:/compare-${stamp}.patch?ref=external`,
    );
    rememberShelfContent(emptyUri.toString(), "");
    rememberShelfContent(patchUri.toString(), patch);
    await vscode.commands.executeCommand(
      "vscode.diff",
      emptyUri,
      patchUri,
      vscode.l10n.t("{0} ↔ {1} (patch)", currentBranch, branchName),
    );
    return { success: true };
  });

  messageRouter.handle("showMyBranches", async () => {
    // Filter branches by current git user
    if (!gitService) return NOT_GIT_REPO;
    void vscode.window.showInformationMessage(
      vscode.l10n.t("Show My Branches: filter applied in branch tree"),
    );
    return { success: true };
  });

  messageRouter.handle("fetchAll", async () => {
    if (!gitService) return NOT_GIT_REPO;
    return withProgress(messageRouter, async () => {
      await gitService.fetch();
      gitService.invalidateCache();
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    });
  });

  messageRouter.handle("toggleFavorite", async (params) => {
    const branchName = params.branchName as string;
    // Favorites are a UI-only concept, handled in webview state
    void vscode.window.showInformationMessage(
      vscode.l10n.t("Toggled favorite: {0}", branchName),
    );
    return { success: true };
  });

  messageRouter.handle("navigateToHead", async (params) => {
    const branchName = params.branchName as string;
    if (!branchName) return { success: false };
    // Broadcast event to scroll git log to this branch's head commit
    messageRouter.broadcastEvent("gitStateChanged", {
      scope: "navigateToHead",
      branch: branchName,
    });
    return { success: true };
  });

  messageRouter.handle("toggleBranchGroupByDirectory", async () => {
    // This is a UI-only toggle, handled in webview state
    return { success: true };
  });

  messageRouter.handle("setSingleClickAction", async () => {
    // UI preference, handled in webview state
    return { success: true };
  });

  messageRouter.handle("toggleShowTags", async () => {
    // UI preference, handled in webview state
    return { success: true };
  });

  // ── Worktree handlers ──────────────────────────────

  messageRouter.handle("getWorktrees", async () => {
    if (!gitService) return NOT_GIT_REPO;
    const worktrees = await gitService.listWorktrees();
    return { success: true, data: worktrees };
  });

  messageRouter.handle("addWorktree", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const worktreePath = params.path as string;
    const branch = params.branch as string;
    const newBranch = params.newBranch as string | undefined;
    // Set when the dialog warned that the branch is already checked out: git
    // refuses that by default, so the user's choice is honoured with --force.
    const force = params.force === true;
    // "Copy local project setup": reproduce the local-only files listed in
    // .worktreeinclude (env files, editor settings …) that git does not carry
    // across because they are untracked.
    const copyIncludes = params.copyIncludes === true;
    // "Run setup script": executed once after the worktree exists, before the
    // caller opens the project.
    const setupScript = (params.setupScript as string | undefined)?.trim();
    try {
      await gitService.addWorktree(worktreePath, branch, newBranch, force);

      let copied = 0;
      let failed: string[] = [];
      if (copyIncludes) {
        const relativePaths = await gitService.listWorktreeIncludeFiles();
        const result = await copyIncludedFiles(
          gitService.root,
          worktreePath,
          relativePaths,
        );
        copied = result.copied;
        failed = result.failed;
      }

      let scriptError: string | null = null;
      if (setupScript) {
        const scriptResult = await runSetupScript(setupScript, worktreePath);
        if (!scriptResult.ok) {
          scriptError = scriptResult.started
            ? scriptResult.output || vscode.l10n.t("The setup script failed.")
            : vscode.l10n.t("Could not run {0}.", setupScript);
        }
      }

      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      // A worktree that was created but copied nothing, or whose setup script
      // failed, is not a failure: the worktree stays and the caller reports
      // what happened.
      return { success: true, copied, failed, scriptError };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  messageRouter.handle("getWorktreeIncludeState", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const includePath = gitService.worktreeIncludePath;
    let content: string | null = null;
    try {
      content = await nodefs.readFile(includePath, "utf-8");
    } catch {
      content = null;
    }
    // `create` is what the New Worktree dialog sends when its setup section is
    // expanded: the file is expected to exist from then on, so the Edit button
    // always has something to open.
    if (content === null && params.create === true) {
      content = buildIncludeFileContent();
      await nodefs.writeFile(includePath, content, "utf-8");
    }
    if (content === null) {
      return { exists: false, patternCount: 0, path: includePath };
    }
    return {
      exists: true,
      patternCount: parseIncludePatterns(content).length,
      path: includePath,
    };
  });

  // The dialog creates the file when the section is expanded, and the Edit
  // button opens it. Both go through here so the starter content is written
  // once and never overwritten.
  messageRouter.handle("openWorktreeIncludeFile", async () => {
    if (!gitService) return NOT_GIT_REPO;
    const includePath = gitService.worktreeIncludePath;
    try {
      await nodefs.stat(includePath);
    } catch {
      await nodefs.writeFile(includePath, buildIncludeFileContent(), "utf-8");
    }
    const document = await vscode.workspace.openTextDocument(includePath);
    await vscode.window.showTextDocument(document, { preview: false });
    return { success: true, path: includePath };
  });

  messageRouter.handle("removeWorktree", async (params) => {
    if (!gitService) return NOT_GIT_REPO;
    const worktreePath = params.path as string;
    const worktrees = await gitService.listWorktrees();
    const wt = worktrees.find((w) => w.path === worktreePath);
    if (wt?.isMain) {
      return {
        success: false,
        error: vscode.l10n.t("Cannot delete the main worktree"),
      };
    }
    try {
      await gitService.removeWorktree(worktreePath);
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  messageRouter.handle("pruneWorktrees", async () => {
    if (!gitService) return NOT_GIT_REPO;
    try {
      await gitService.pruneWorktrees();
      messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  messageRouter.handle("openWorktree", async (params) => {
    const worktreePath = params.path as string;

    // Read config
    const config = vscode.workspace.getConfiguration("jgc.worktree");
    const behavior = config.get<string>("openBehavior", "ask");

    const openFolder = async (forceNewWindow: boolean) => {
      await vscode.commands.executeCommand(
        "vscode.openFolder",
        vscode.Uri.file(worktreePath),
        { forceNewWindow },
      );
    };

    // Direct open based on config
    if (behavior === "thisWindow") {
      try {
        await openFolder(false);
        return { success: true, forceNewWindow: false };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return { success: false, error: message };
      }
    }

    if (behavior === "newWindow") {
      try {
        await openFolder(true);
        return { success: true, forceNewWindow: true };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return { success: false, error: message };
      }
    }

    // behavior === "ask"
    const worktreeName = worktreePath.split("/").pop() || worktreePath;
    const newWindow = vscode.l10n.t("New Window");
    const thisWindow = vscode.l10n.t("This Window");
    const result = await vscode.window.showInformationMessage(
      vscode.l10n.t(
        "Where would you like to open the project '{0}'?",
        worktreeName,
      ),
      { modal: true },
      newWindow,
      thisWindow,
    );

    if (!result) {
      return { success: false, cancelled: true };
    }

    const openInNewWindow = result === newWindow;

    try {
      await openFolder(openInNewWindow);
      return { success: true, forceNewWindow: openInNewWindow };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  messageRouter.handle("getWorkspaceRoot", async () => {
    return { root: workspaceRoot || null };
  });

  // Chooses the setup script for a new worktree. Any file is accepted: the
  // script can be a shell script, a batch file or an executable.
  messageRouter.handle("pickFile", async (params) => {
    const defaultUri = params.defaultUri as string | undefined;
    const title = params.title as string | undefined;
    const uri = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      openLabel: title ?? "Select",
      defaultUri: defaultUri ? vscode.Uri.file(defaultUri) : undefined,
    });
    if (uri?.[0]) {
      return { success: true, path: uri[0].fsPath };
    }
    return { success: false };
  });

  messageRouter.handle("pickFolder", async (params) => {
    const defaultUri = params.defaultUri as string | undefined;
    const uri = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: vscode.l10n.t("Select"),
      defaultUri: defaultUri ? vscode.Uri.file(defaultUri) : undefined,
    });
    if (uri?.[0]) {
      return { success: true, path: uri[0].fsPath };
    }
    return { success: false };
  });

  // 7. GitWatcher (only if GitService is available)
  let watcher: GitWatcher | null = null;
  if (gitService && allWorkspaceRoots.length > 0) {
    // Every root is watched, and every root's cache is dropped on a change:
    // a multi-root workspace has one GitService per folder.
    watcher = new GitWatcher(allWorkspaceRoots, messageRouter, () => {
      for (const service of allGitServices) {
        service.cache.invalidate();
      }
    });
    context.subscriptions.push(watcher);
  }

  // 8. Git decorations: Explorer colors + gutter change markers + status bar.
  // Together they replace what VS Code's built-in Git provides, so the built-in
  // extension can be disabled (`git.enabled`) without losing either.
  const repos: RepoEntry[] = allWorkspaceRoots.map((root, index) => ({
    root,
    service: allGitServices[index] ?? new GitService(root),
  }));

  /** The three decoration switches, resolved on demand so changes take effect. */
  const decorationSettings = () => {
    const config = vscode.workspace.getConfiguration("jgc.decorations");
    const enabled = config.get<boolean>("enabled", true);
    return {
      enabled,
      fileColors: enabled && config.get<boolean>("fileColors", true),
      gutterMarkers: enabled && config.get<boolean>("gutterMarkers", true),
    };
  };

  gutterMarkers = new GutterMarkers(repos, trace, (uri, doc) =>
    blameManager.padFor(uri, doc),
  );
  // The status bar logo toggles the panel, so it needs to know whether that
  // container is on screen; its two views answer that from their own state.
  const statusBar = new StatusBarController(
    () => logProvider.isVisible || worktreeProvider.isVisible,
  );
  const fileDecorations = repos.map(
    (repo) => new FileDecorationController(repo.root, repo.service, trace),
  );

  context.subscriptions.push(gutterMarkers, statusBar, ...fileDecorations);

  const markerPopup = createMarkerPopup();
  loadMarkerIcons(context.extensionPath);
  context.subscriptions.push(markerPopup);
  for (const action of registerMarkerActions({
    markers: () => gutterMarkers,
    log: trace,
    onMutated: () => {
      gutterMarkers?.invalidateRepoState();
      gutterMarkers?.schedule();
    },
    popup: () => markerPopup,
  })) {
    context.subscriptions.push(action);
  }
  context.subscriptions.push(
    registerMarkerHoverProvider(() => gutterMarkers, trace),
  );

  statusBar.setRepos(repos);

  /** Push the decoration switches into both layers. */
  const applyDecorationSettings = () => {
    const { fileColors, gutterMarkers: markers } = decorationSettings();
    for (const decoration of fileDecorations) {
      decoration.setEnabled(fileColors);
    }
    gutterMarkers.setEnabled(markers);
  };
  applyDecorationSettings();

  const refreshAll = () => {
    void statusBar.refresh();
    // Re-applies ranges on the existing decoration types. Rebuilding the types
    // here would reorder the marker attachments against Blame's (attachment
    // order follows type creation order), so style rebuilds stay limited to
    // color/theme changes.
    gutterMarkers.schedule();
    for (const decoration of fileDecorations) {
      void decoration.refresh();
    }
  };

  /**
   * Marker styles embed the configured colors, so they need rebuilding. Colors
   * can be bound to a theme (`"[Dark+]": { "jgc.decoration.added": ... }`), which
   * only becomes visible on a theme switch — hence this runs for theme changes
   * too, not just for edits to the settings themselves.
   */
  const redrawGutter = () => {
    gutterMarkers.rebuild();
  };

  watcher?.onDidChangeState(() => {
    // A repository may have gained its first commit since the last check.
    gutterMarkers.invalidateRepoState();
    refreshAll();
  });
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => {
      void statusBar.refresh();
      gutterMarkers.schedule();
    }),
    vscode.window.onDidChangeActiveColorTheme(() => {
      redrawGutter();
      refreshAll();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("jgc.decorations")) {
        applyDecorationSettings();
        refreshAll();
      }
      if (event.affectsConfiguration("jgc.blame")) {
        // The blame labels (and with them the column the markers reserve) may
        // have changed width or which lines carry one; re-apply so the pads
        // follow.
        gutterMarkers.schedule();
      }
      if (!event.affectsConfiguration("workbench.colorCustomizations")) return;
      redrawGutter();
      refreshAll();
    }),
  );

  void statusBar.refresh();
  gutterMarkers.rebuild();
  for (const decoration of fileDecorations) {
    void decoration
      .refresh()
      .then(() => log.appendLine("decorations refreshed"));
  }
  log.appendLine(`decorations wired: ${repos.length} repo(s)`);
}

/**
 * Empty data provider for the hidden Commit badge view: it has no rows and is
 * never rendered; only its `TreeView.badge` matters.
 */
class CommitBadgeTreeDataProvider implements vscode.TreeDataProvider<never> {
  getTreeItem(): vscode.TreeItem {
    throw new Error("Commit badge view is never rendered");
  }
  getChildren(): never[] {
    return [];
  }
}

function extToLanguage(ext: string): string {
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "typescriptreact",
    js: "javascript",
    jsx: "javascriptreact",
    py: "python",
    rb: "ruby",
    go: "go",
    rs: "rust",
    java: "java",
    kt: "kotlin",
    swift: "swift",
    c: "c",
    cpp: "cpp",
    h: "c",
    hpp: "cpp",
    cs: "csharp",
    css: "css",
    scss: "scss",
    less: "less",
    html: "html",
    xml: "xml",
    json: "json",
    yaml: "yaml",
    yml: "yaml",
    md: "markdown",
    sql: "sql",
    sh: "shellscript",
    bash: "shellscript",
    toml: "toml",
    ini: "ini",
    vue: "vue",
    svelte: "svelte",
  };
  return map[ext.toLowerCase()] ?? "plaintext";
}

export function deactivate() {}

/**
 * Extract the patch section for a specific file from a combined patch.
 * Handles IDEA format (Index: path) and standard git format (diff --git).
 */
function _extractFilePatch(
  patchContent: string,
  filePath: string,
): string | null {
  const lines = patchContent.split("\n");
  let collecting = false;
  const result: string[] = [];

  for (const line of lines) {
    // IDEA format: "Index: <path>"
    if (line.startsWith("Index: ")) {
      if (collecting) break;
      const indexPath = line.substring(7).trim();
      if (indexPath === filePath) {
        collecting = true;
        result.push(line);
      }
      continue;
    }

    // Standard git format: "diff --git a/<path> b/<path>"
    if (line.startsWith("diff --git ")) {
      if (collecting && result.length > 1) {
        // Already collecting from Index: line, this is part of same section
        result.push(line);
        continue;
      }
      if (collecting) break;
      if (line.includes(`a/${filePath}`) || line.includes(`b/${filePath}`)) {
        collecting = true;
        result.push(line);
      }
      continue;
    }

    if (collecting) {
      result.push(line);
    }
  }

  return result.length > 0 ? result.join("\n") : null;
}

/**
 * Parse IDEA patch format to extract base and modified content for a specific file.
 * IDEA patches have:
 * - BaseRevisionTextPatchEP section with <+> containing the original file (escaped)
 * - Standard unified diff section
 */
function parseIdeaPatchForFile(
  patchContent: string,
  filePath: string,
): { baseContent: string; modifiedContent: string } {
  const lines = patchContent.split("\n");
  let inTargetFile = false;
  let inBaseRevision = false;
  let baseContentEscaped = "";
  const diffLines: string[] = [];
  let inDiff = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Detect file section start
    if (line.startsWith("Index: ")) {
      if (inTargetFile) break; // hit next file
      const indexPath = line.substring(7).trim();
      if (indexPath === filePath) {
        inTargetFile = true;
      }
      continue;
    }

    if (!inTargetFile) continue;

    // Detect BaseRevisionTextPatchEP section
    if (
      line.includes(
        "com.intellij.openapi.diff.impl.patch.BaseRevisionTextPatchEP",
      )
    ) {
      inBaseRevision = true;
      continue;
    }

    // Collect base content (starts with <+>)
    if (inBaseRevision && line.startsWith("<+>")) {
      baseContentEscaped = line.substring(3);
      inBaseRevision = false;
      continue;
    }

    // Skip charset info
    if (line.includes("CharsetEP")) {
      // Next line will be <+>UTF-8 or similar, skip it
      if (i + 1 < lines.length && lines[i + 1].startsWith("<+>")) {
        i++;
      }
      continue;
    }

    // Detect diff start
    if (line.startsWith("--- ") && !inDiff) {
      inDiff = true;
      diffLines.push(line);
      continue;
    }

    if (inDiff) {
      diffLines.push(line);
    }
  }

  // Unescape base content in ONE pass (IDEA escapes \n, \t, \r and backslash
  // in the <+> section). Sequential replaces corrupt text containing literal
  // `\n`-style sequences — e.g. `\\n` in a JS string literal becomes a real
  // newline — because the first pass rewrites bytes the later passes then
  // reinterpret. A single-pass callback consumes each escape pair left to
  // right, so `\\n` correctly decodes to `\n` text.
  const baseContent = baseContentEscaped.replace(
    /\\(.)/g,
    (_, char: string) => {
      switch (char) {
        case "n":
          return "\n";
        case "t":
          return "\t";
        case "r":
          return "\r";
        case "\\":
          return "\\";
        default:
          // Unknown escape: keep both characters as-is.
          return `\\${char}`;
      }
    },
  );

  // Apply unified diff to base content to get modified content
  const modifiedContent = applyUnifiedDiff(baseContent, diffLines);

  return { baseContent, modifiedContent };
}

/**
 * Apply a unified diff to base content to produce modified content.
 */
function applyUnifiedDiff(baseContent: string, diffLines: string[]): string {
  if (diffLines.length === 0) return baseContent;

  const baseLines = baseContent.split("\n");
  const result: string[] = [];
  let baseIdx = 0;

  for (let i = 0; i < diffLines.length; i++) {
    const line = diffLines[i];

    // Parse hunk header: @@ -start,count +start,count @@
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      const oldStart = Number.parseInt(hunkMatch[1], 10) - 1; // 0-indexed

      // Copy lines before this hunk
      while (baseIdx < oldStart) {
        result.push(baseLines[baseIdx]);
        baseIdx++;
      }

      // Process hunk lines
      for (let j = i + 1; j < diffLines.length; j++) {
        const hunkLine = diffLines[j];
        if (
          hunkLine.startsWith("@@") ||
          hunkLine.startsWith("diff ") ||
          hunkLine.startsWith("Index: ")
        ) {
          i = j - 1;
          break;
        }
        if (hunkLine.startsWith("-")) {
          // Removed line — skip in base
          baseIdx++;
        } else if (hunkLine.startsWith("+")) {
          // Added line
          result.push(hunkLine.substring(1));
        } else if (hunkLine.startsWith(" ")) {
          // Context line
          result.push(hunkLine.substring(1));
          baseIdx++;
        } else {
          // End of diff or no-newline marker
          if (hunkLine.startsWith("\\ No newline")) continue;
          i = j - 1;
          break;
        }
        if (j === diffLines.length - 1) {
          i = j;
        }
      }
      continue;
    }

    // Skip --- and +++ lines
    if (line.startsWith("--- ") || line.startsWith("+++ ")) continue;
  }

  // Copy remaining base lines
  while (baseIdx < baseLines.length) {
    result.push(baseLines[baseIdx]);
    baseIdx++;
  }

  return result.join("\n");
}

function getScmResourcePath(arg?: unknown): string | undefined {
  const value = arg as unknown;
  let uri: vscode.Uri | undefined;
  if (value instanceof vscode.Uri) {
    uri = value;
  } else if (value && typeof value === "object") {
    if ("resourceUri" in value) {
      uri = (value as { resourceUri?: vscode.Uri }).resourceUri;
    } else if ("sourceUri" in value) {
      uri = (value as { sourceUri?: vscode.Uri }).sourceUri;
    }
  }
  if (!uri) return undefined;

  return vscode.workspace.asRelativePath(uri, false);
}
