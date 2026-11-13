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
import "../../shared/components/ContextMenu.css";
import { t } from "../../shared/i18n";
import type { BranchInfo } from "../../shared/types/git";

interface HeadContextMenuProps {
  x: number;
  y: number;
  branch: BranchInfo;
  onClose: () => void;
  onCreateBranch: (startPoint: string, defaultName: string) => void;
  onPush: (branchName: string) => void;
}

export function HeadContextMenu({
  x,
  y,
  branch,
  onClose,
  onCreateBranch,
  onPush,
}: HeadContextMenuProps) {
  const handleNewBranch = () => {
    onCreateBranch(branch.name, `${branch.name}-new`);
    onClose();
  };

  const handleShowDiff = () =>
    runMenuAction(onClose, t("panel.headMenu.showDiffFailed"), () =>
      bridge.request("showHeadDiff"),
    );

  const handleNewWorktree = async () => {
    onClose();
    const result = (await bridge.request("showInputBox", {
      prompt: t("panel.headMenu.newWorktreePath", { name: branch.name }),
      placeHolder: "../my-worktree",
    })) as { value: string | null };
    if (!result.value || !result.value.trim()) return;
    try {
      await bridgeWithProgress("addWorktree", {
        path: result.value.trim(),
        branch: branch.name,
      });
    } catch (err) {
      await reportActionError(t("panel.headMenu.worktreeFailed"), err);
    }
  };

  const handleUpdate = () =>
    runMenuAction(onClose, t("panel.headMenu.updateFailed"), () =>
      bridgeWithProgress("pullBranch", { branchName: branch.name }),
    );

  const handlePush = () => {
    onPush(branch.name);
  };

  const handleRename = async () => {
    onClose();
    const result = (await bridge.request("showInputBox", {
      prompt: t("panel.menu.renameBranchPrompt", { name: branch.name }),
      value: branch.name,
    })) as { value: string | null };
    if (
      !result.value ||
      !result.value.trim() ||
      result.value.trim() === branch.name
    )
      return;
    try {
      await bridge.request("renameBranch", {
        oldName: branch.name,
        newName: result.value.trim(),
      });
    } catch (err) {
      await reportActionError(t("panel.headMenu.renameFailed"), err);
    }
  };

  return (
    <ContextMenu x={x} y={y} minWidth={200} onClose={onClose}>
      <ContextMenuItem onClick={handleNewBranch}>
        {t("panel.menu.newBranchFrom", { name: branch.name })}
      </ContextMenuItem>
      <ContextMenuItem onClick={handleShowDiff}>
        {t("panel.menu.showDiffWithWorkingTree")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handleNewWorktree}>
        {t("panel.menu.newWorktreeFrom", { name: branch.name })}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={handleUpdate}>
        {t("panel.menu.update")}
      </ContextMenuItem>
      <ContextMenuItem onClick={handlePush}>
        {t("panel.menu.push")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={handleRename}>
        {t("panel.menu.rename")}
      </ContextMenuItem>
    </ContextMenu>
  );
}
