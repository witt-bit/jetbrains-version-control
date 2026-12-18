import { useEffect, useState } from "react";
import {
  bridge,
  bridgeWithProgress,
  reportActionError,
  runMenuAction,
} from "../../shared/bridge";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
} from "../../shared/components/ContextMenu";
import {
  IconBranch,
  IconCherryPick,
  IconDelete,
  IconLeft,
  IconPatch,
  IconRight,
  IconTag,
} from "../../shared/components/icons";
import "../../shared/components/ContextMenu.css";
import { t } from "../../shared/i18n";
import {
  useCheckoutRevisionShortcutLabel,
  useCherryPickShortcutLabel,
  useCopyHashShortcutLabel,
  useNewBranchShortcutLabel,
  useNewTagShortcutLabel,
  useResetShortcutLabel,
  useRevertCommitShortcutLabel,
} from "../../shared/shortcuts";
import { usePanelStore } from "../../shared/store/panel-store";
import type { Commit } from "../../shared/types/git";

interface CommitContextMenuProps {
  x: number;
  y: number;
  commit: Commit;
  onClose: () => void;
  onCreateBranch?: (hash: string, defaultName: string) => void;
  onReset?: (commit: Commit, branchName: string) => void;
}

export function CommitContextMenu({
  x,
  y,
  commit,
  onClose,
  onCreateBranch,
  onReset,
}: CommitContextMenuProps) {
  const currentBranch = usePanelStore((s) => s.currentBranch);
  const copyHashLabel = useCopyHashShortcutLabel();
  const cherryPickLabel = useCherryPickShortcutLabel();
  const checkoutRevisionLabel = useCheckoutRevisionShortcutLabel();
  const revertCommitLabel = useRevertCommitShortcutLabel();
  const newBranchLabel = useNewBranchShortcutLabel();
  const newTagLabel = useNewTagShortcutLabel();
  const resetLabel = useResetShortcutLabel();
  const [isRebasing, setIsRebasing] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [isCherryPicking, setIsCherryPicking] = useState(false);

  // Query rebase/merge/cherry-pick state to determine if Drop Commit should be disabled
  useEffect(() => {
    const fetchRepoState = async () => {
      try {
        const [rebaseState, mergeState, cherryPickState] = await Promise.all([
          bridge.request("getRebaseState") as Promise<{ isRebasing: boolean }>,
          bridge.request("getMergeState") as Promise<{ isMerging: boolean }>,
          bridge.request("getCherryPickState") as Promise<{
            isCherryPicking: boolean;
          }>,
        ]);
        setIsRebasing(rebaseState?.isRebasing ?? false);
        setIsMerging(mergeState?.isMerging ?? false);
        setIsCherryPicking(cherryPickState?.isCherryPicking ?? false);
      } catch {
        // If we can't determine state, leave as not disabled
      }
    };
    fetchRepoState();
  }, []);

  const shortHash = commit.shortHash || commit.hash.slice(0, 8);

  const handleCopyHash = () =>
    runMenuAction(onClose, t("panel.menu.copyRevision"), () =>
      bridge.request("copyToClipboard", { text: commit.hash }),
    );

  const handleCherryPick = () =>
    runMenuAction(onClose, t("panel.menu.cherryPick"), () =>
      bridgeWithProgress("cherryPick", { hash: commit.hash }),
    );

  const handleCreatePatch = () =>
    runMenuAction(onClose, t("panel.action.createPatch"), () =>
      bridge.request("createPatchFromCommit", { hash: commit.hash }),
    );

  const handleCheckoutRevision = () =>
    runMenuAction(onClose, t("panel.menu.checkoutRevision"), () =>
      bridgeWithProgress("checkoutCommit", { hash: commit.hash }),
    );

  const handleShowRepoAtRevision = () =>
    runMenuAction(onClose, t("panel.action.showRepositoryAtRevision"), () =>
      bridge.request("showRepositoryAtRevision", { hash: commit.hash }),
    );

  const handleCompareWithLocal = () =>
    runMenuAction(onClose, t("panel.action.compareWithLocal"), () =>
      bridge.request("compareWithLocal", { hash: commit.hash }),
    );

  const handleOpenResetDialog = () => {
    onClose();
    if (onReset) {
      onReset(commit, currentBranch);
    }
  };

  const handleRevert = () =>
    runMenuAction(onClose, t("panel.action.revertCommit"), () =>
      bridgeWithProgress("revertCommit", { hash: commit.hash }),
    );

  const handleUndoCommit = () =>
    runMenuAction(onClose, t("panel.action.undoCommit"), () =>
      bridgeWithProgress("undoCommit", { hash: commit.hash }),
    );

  const handleDropCommit = async () => {
    onClose();
    try {
      const result = (await bridge.request("showConfirmMessage", {
        message: t("panel.menu.dropConfirm", {
          hash: shortHash,
          subject: commit.subject,
        }),
        confirmLabel: t("panel.menu.dropCommit"),
      })) as { confirmed: boolean };
      if (!result.confirmed) return;
      await bridgeWithProgress("dropCommit", { hash: commit.hash });
    } catch (err) {
      await reportActionError(t("panel.menu.dropCommit"), err);
    }
  };

  const handlePushAllUpToHere = () =>
    runMenuAction(onClose, t("panel.action.pushAllUpToHere"), () =>
      bridgeWithProgress("pushAllUpToHere", { hash: commit.hash }),
    );

  const handleNewBranch = async () => {
    onClose();
    if (onCreateBranch) {
      onCreateBranch(commit.hash, "");
      return;
    }
    // Fallback to showInputBox if no dialog handler provided
    const result = (await bridge.request("showInputBox", {
      prompt: t("panel.menu.createBranchPrompt", { hash: shortHash }),
      placeHolder: t("panel.placeholderBranchName"),
    })) as { value: string | null };
    if (!result.value || !result.value.trim()) return;
    try {
      await bridge.request("createBranchFromCommit", {
        branchName: result.value.trim(),
        hash: commit.hash,
      });
    } catch (err) {
      await reportActionError(t("panel.action.createBranch"), err);
    }
  };

  const handleNewTag = async () => {
    onClose();
    const result = (await bridge.request("showInputBox", {
      prompt: t("panel.menu.createTagPrompt", { hash: shortHash }),
      placeHolder: t("panel.placeholderTagName"),
    })) as { value: string | null };
    if (!result.value || !result.value.trim()) return;
    try {
      await bridge.request("createTag", {
        tagName: result.value.trim(),
        hash: commit.hash,
      });
    } catch (err) {
      await reportActionError(t("panel.action.createTag"), err);
    }
  };

  const filter = usePanelStore((s) => s.filter);
  const selectCommit = usePanelStore((s) => s.selectCommit);
  const allCommits = usePanelStore((s) => s.commits);

  // Go to Parent Commit: select the first parent
  const handleGoToParent = () => {
    onClose();
    if (commit.parents.length > 0) {
      selectCommit(commit.parents[0]);
    }
  };

  // Go to Child Commit: find the first child commit
  const handleGoToChild = () => {
    onClose();
    const child = allCommits.find((c) => c.parents.includes(commit.hash));
    if (child) {
      selectCommit(child.hash);
    }
  };

  const handleShowInGitLog = () => {
    onClose();
    // Clear file filter and select this commit in the full log
    usePanelStore.getState().setFilter({ file: "" });
    // After refresh, select this commit
    setTimeout(() => {
      selectCommit(commit.hash);
    }, 500);
  };

  // Drop Commit is disabled when in detached HEAD, rebasing, merging, or cherry-picking
  const isDropCommitDisabled =
    !currentBranch || isRebasing || isMerging || isCherryPicking;

  // Undo Commit: only enabled on HEAD commit, and not on main branch
  const isUndoCommitDisabled =
    !currentBranch ||
    isRebasing ||
    isMerging ||
    isCherryPicking ||
    /^(main|master)$/i.test(currentBranch);

  return (
    <ContextMenu x={x} y={y} minWidth={200} onClose={onClose}>
      <ContextMenuItem
        onClick={handleCopyHash}
        icon={<IconCopy />}
        shortcut={copyHashLabel}
      >
        {t("panel.menu.copyRevision")}
      </ContextMenuItem>
      <ContextMenuItem
        onClick={handleCherryPick}
        icon={<IconCherryPick />}
        shortcut={cherryPickLabel}
      >
        {t("panel.menu.cherryPick")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handleCreatePatch} icon={<IconPatch />}>
        {t("panel.menu.createPatch")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onClick={handleCheckoutRevision}
        shortcut={checkoutRevisionLabel}
      >
        {t("panel.menu.checkoutRevision")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handleShowRepoAtRevision}>
        {t("panel.menu.showRepositoryAtRevision")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handleCompareWithLocal}>
        {t("panel.menu.compareWithLocal")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onClick={handleOpenResetDialog}
        icon={<IconRevert />}
        shortcut={resetLabel}
      >
        {t("panel.menu.reset")}
      </ContextMenuItem>
      <ContextMenuItem
        onClick={handleRevert}
        icon={<IconRevert />}
        shortcut={revertCommitLabel}
      >
        {t("panel.menu.revertCommit")}
      </ContextMenuItem>
      <ContextMenuItem
        onClick={handleUndoCommit}
        icon={<IconRevert />}
        disabled={isUndoCommitDisabled}
      >
        {t("panel.menu.undoCommit")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onClick={handleDropCommit}
        icon={<IconDelete />}
        disabled={isDropCommitDisabled}
      >
        {t("panel.menu.dropCommit")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handlePushAllUpToHere} icon={<IconBranch />}>
        {t("panel.menu.pushAllUpToHere")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onClick={handleNewBranch}
        icon={<IconBranch />}
        shortcut={newBranchLabel}
      >
        {t("panel.menu.newBranch")}
      </ContextMenuItem>
      <ContextMenuItem
        onClick={handleNewTag}
        icon={<IconTag />}
        shortcut={newTagLabel}
      >
        {t("panel.menu.newTag")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={handleGoToChild} icon={<IconLeft />}>
        {t("panel.menu.goToChild")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handleGoToParent} icon={<IconRight />}>
        {t("panel.menu.goToParent")}
      </ContextMenuItem>
      {filter.file && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={handleShowInGitLog} icon={<IconBranch />}>
            {t("panel.menu.showInGitLog")}
          </ContextMenuItem>
        </>
      )}
    </ContextMenu>
  );
}

/** Original Commit-menu Copy icon (1 rect variant; the File menu has a different one). */
export function IconCopy() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect
        x="2.5"
        y="3.5"
        width="9"
        height="10"
        rx="1.5"
        stroke="currentColor"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M11 2h.6C12.37 2 13 2.63 13 3.4v.51c0 .03 0 .06 0 .09v7.55c.6-.44 1-1.15 1-1.95V3.4C14 2.07 12.93 1 11.6 1H6.4c-.8 0-1.51.39-1.95 1H6.4H11z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Original Commit-menu Revert icon (compact-decimal variant). */
export function IconRevert() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5.85 1.85a.5.5 0 00-.7-.7L1.65 4.65 1.3 5l.35.35 3.5 3.5a.5.5 0 00.7-.7L3.21 5.5H10.5a3.5 3.5 0 010 7H5.5a.5.5 0 000 1h5a4.5 4.5 0 000-9H3.21l2.64-2.65z"
        fill="currentColor"
      />
    </svg>
  );
}
