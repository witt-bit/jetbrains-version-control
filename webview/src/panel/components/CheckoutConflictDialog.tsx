import { useCallback, useEffect, useRef } from "react";
import { useDialogDrag } from "../../shared/hooks/useDialogDrag";
import { t } from "../../shared/i18n";

export type CheckoutConflictChoice = "smart" | "force";

/** Shape returned by checkoutBranch / checkoutRemoteBranch */
export interface CheckoutResult {
  success: boolean;
  needsDecision?: boolean;
  targetBranch?: string;
  worktreeConflict?: boolean;
  worktreePath?: string;
}

interface CheckoutConflictDialogProps {
  branchName: string;
  onClose: () => void;
  onChoose: (choice: CheckoutConflictChoice) => void;
}

/**
 * IDEA's "Smart / Force Checkout" prompt, shown when `git checkout` refuses
 * because uncommitted changes would be overwritten. It lives in the webview:
 * a modal vscode.window.showWarningMessage would block the bridge request past
 * the webview's 10 s timeout, and the branch would appear to fail even after
 * the user confirmed.
 */
export function CheckoutConflictDialog({
  branchName,
  onClose,
  onChoose,
}: CheckoutConflictDialogProps) {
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
          {t("checkout.conflict.title", { branch: branchName })}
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
          <div>{t("checkout.conflict.message")}</div>
          <div
            style={{
              marginTop: 8,
              fontSize: 12,
              color: "var(--vscode-descriptionForeground, #999)",
            }}
          >
            <div>{t("checkout.conflict.smartHint")}</div>
            <div>{t("checkout.conflict.forceHint")}</div>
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
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => onChoose("force")}
              style={{
                background: "var(--vscode-button-secondaryBackground, #3a3d41)",
                border: "none",
                borderRadius: 3,
                color:
                  "var(--vscode-button-secondaryForeground, var(--app-fg))",
                padding: "6px 16px",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              {t("checkout.conflict.force")}
            </button>
            <button
              type="button"
              onClick={() => onChoose("smart")}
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
              {t("checkout.conflict.smart")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
