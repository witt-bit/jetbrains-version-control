import { useCallback, useEffect, useRef } from "react";
import { useDialogDrag } from "../../shared/hooks/useDialogDrag";
import { t } from "../../shared/i18n";

interface WorktreeConflictDialogProps {
  branchName: string;
  worktreePath: string;
  onClose: () => void;
  onOpenWorktree: (worktreePath: string) => void;
}

/**
 * Shown when `git checkout` refuses because another worktree already has the
 * branch checked out. Git's raw error names the path but gives no way to get
 * there; this offers to open it, like IDEA's "Branch is already checked out".
 */
export function WorktreeConflictDialog({
  branchName,
  worktreePath,
  onClose,
  onOpenWorktree,
}: WorktreeConflictDialogProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const drag = useDialogDrag();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === backdropRef.current) {
        onClose();
      }
    },
    [onClose],
  );

  return (
    <div
      ref={backdropRef}
      onClick={handleBackdropClick}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.4)",
        userSelect: "none",
      }}
    >
      <div
        ref={drag.ref}
        {...drag.handlers}
        style={{
          ...drag.style,
          background: "var(--vscode-editorWidget-background, #252526)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          width: 460,
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
        }}
      >
        <div
          style={{
            padding: "12px 16px 8px 16px",
            textAlign: "center",
            fontSize: 15,
            fontWeight: 600,
            color: "var(--app-fg)",
          }}
        >
          {t("checkout.worktreeConflict.title", { branch: branchName })}
        </div>

        <div
          style={{
            padding: "4px 20px 16px 20px",
            fontSize: 13,
            lineHeight: 1.5,
            color: "var(--vscode-foreground, #ccc)",
            wordBreak: "break-word",
          }}
        >
          <div>{t("checkout.worktreeConflict.message")}</div>
          <div
            style={{
              marginTop: 8,
              fontSize: 12,
              color: "var(--vscode-descriptionForeground, #999)",
              wordBreak: "break-all",
            }}
          >
            {worktreePath}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 8,
            padding: "12px 20px",
            borderTop: "1px solid var(--vscode-widget-border, #3c3c3c)",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "1px solid var(--vscode-button-border, #3c3c3c)",
              borderRadius: 3,
              color: "var(--vscode-foreground, #cccccc)",
              padding: "6px 16px",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={() => onOpenWorktree(worktreePath)}
            style={{
              background: "var(--vscode-button-background, #0e639c)",
              border: "none",
              borderRadius: 3,
              color: "var(--vscode-button-foreground, #ffffff)",
              padding: "6px 16px",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            {t("checkout.worktreeConflict.open")}
          </button>
        </div>
      </div>
    </div>
  );
}
