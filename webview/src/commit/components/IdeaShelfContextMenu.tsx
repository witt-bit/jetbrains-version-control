import { useCallback } from "react";
import { bridge } from "../../shared/bridge";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
} from "../../shared/components/ContextMenu";
import {
  IconApply,
  IconClipboardImport,
  IconCopyPath,
  IconDelete,
  IconImport,
  IconPatch,
  IconUnshelve,
} from "../../shared/components/icons";
import "../../shared/components/ContextMenu.css";
import { t } from "../../shared/i18n";
import {
  useDeleteShortcutLabel,
  useUnshelveShortcutLabel,
} from "../../shared/shortcuts";
import type { IdeaShelfEntry } from "../../shared/store/commit-store";
import { useCommitStore } from "../../shared/store/commit-store";

interface IdeaShelfContextMenuProps {
  x: number;
  y: number;
  entry: IdeaShelfEntry;
  onClose: () => void;
}

export function IdeaShelfContextMenu({
  x,
  y,
  entry,
  onClose,
}: IdeaShelfContextMenuProps) {
  const unshelveLabel = useUnshelveShortcutLabel();
  const deleteLabel = useDeleteShortcutLabel();
  const { ideaUnshelveChanges, deleteIdeaShelf } = useCommitStore();

  const handleUnshelve = useCallback(() => {
    ideaUnshelveChanges(entry.name, true);
    onClose();
  }, [entry, ideaUnshelveChanges, onClose]);

  const handleApply = useCallback(() => {
    ideaUnshelveChanges(entry.name, false);
    onClose();
  }, [entry, ideaUnshelveChanges, onClose]);

  const handleCreatePatch = useCallback(() => {
    bridge.request("createPatchFromShelf", { shelfName: entry.name });
    onClose();
  }, [entry, onClose]);

  const handleCopyPatch = useCallback(() => {
    bridge.request("copyShelfPatchToClipboard", { shelfName: entry.name });
    onClose();
  }, [entry, onClose]);

  const handleImportPatches = useCallback(() => {
    bridge.request("importPatches");
    onClose();
  }, [onClose]);

  const handleImportFromClipboard = useCallback(() => {
    bridge.request("importPatchFromClipboard");
    onClose();
  }, [onClose]);

  const handleDelete = useCallback(() => {
    deleteIdeaShelf(entry.name);
    onClose();
  }, [entry, deleteIdeaShelf, onClose]);

  return (
    <ContextMenu x={x} y={y} minWidth={220} onClose={onClose}>
      <ContextMenuItem
        onClick={handleUnshelve}
        icon={<IconUnshelve />}
        shortcut={unshelveLabel}
      >
        {t("shelf.unshelve")}
      </ContextMenuItem>

      <ContextMenuItem onClick={handleApply} icon={<IconApply />}>
        {t("shelf.restore")}
      </ContextMenuItem>

      <ContextMenuSeparator />

      <ContextMenuItem onClick={handleCreatePatch} icon={<IconPatch />}>
        {t("shelf.createPatch")}
      </ContextMenuItem>

      <ContextMenuItem onClick={handleCopyPatch} icon={<IconCopyPath />}>
        {t("shelf.copyPatchToClipboard")}
      </ContextMenuItem>

      <ContextMenuItem onClick={handleImportPatches} icon={<IconImport />}>
        {t("shelf.importPatches")}
      </ContextMenuItem>

      <ContextMenuItem
        onClick={handleImportFromClipboard}
        icon={<IconClipboardImport />}
      >
        {t("shelf.importPatchesFromClipboard")}
      </ContextMenuItem>

      <ContextMenuSeparator />

      <ContextMenuItem
        onClick={handleDelete}
        icon={<IconDelete />}
        shortcut={deleteLabel}
      >
        {t("shelf.delete")}
      </ContextMenuItem>
    </ContextMenu>
  );
}
