import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CodiconDebugStop from "~icons/codicon/debug-stop";
import { bridge } from "../../shared/bridge";
import {
  ContextMenu,
  ContextMenuHeader,
  ContextMenuItem,
} from "../../shared/components/ContextMenu";
import { IconSettingsGear, IconSparkle } from "../../shared/components/icons";
import { Tooltip } from "../../shared/components/Tooltip";
import "../../shared/components/Tooltip.css";
import { t } from "../../shared/i18n";
import { useCommitStore } from "../../shared/store/commit-store";

const MIN_AREA_HEIGHT = 150;
const AREA_HEIGHT_STORAGE_KEY = "jgc.commitMessageAreaHeight";

function maxAreaHeight(): number {
  return Math.max(MIN_AREA_HEIGHT, Math.round(window.innerHeight * 0.72));
}

function defaultAreaHeight(): number {
  return Math.min(
    maxAreaHeight(),
    Math.max(MIN_AREA_HEIGHT, Math.round(window.innerHeight / 3)),
  );
}

function clampAreaHeight(height: number): number {
  return Math.min(maxAreaHeight(), Math.max(MIN_AREA_HEIGHT, height));
}

function readAreaHeight(): number {
  try {
    const saved = Number(localStorage.getItem(AREA_HEIGHT_STORAGE_KEY));
    if (Number.isFinite(saved) && saved > 0) return clampAreaHeight(saved);
  } catch {
    // localStorage unavailable
  }
  return defaultAreaHeight();
}

export function CommitMessageArea() {
  const {
    commitMessage,
    setCommitMessage,
    amend,
    setAmend,
    commit,
    loading,
    selectedFiles,
    aiGenerating,
    generateCommitMessage,
    cancelCommitMessage,
    chooseAiModel,
  } = useCommitStore();

  const [areaHeight, setAreaHeight] = useState<number>(readAreaHeight);
  const areaHeightRef = useRef(areaHeight);
  const [isResizing, setIsResizing] = useState(false);
  const resizeStartRef = useRef<{ y: number; height: number } | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [settingsPos, setSettingsPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [recentMessages, setRecentMessages] = useState<string[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const historyBtnRef = useRef<HTMLSpanElement>(null);
  const historyDropdownRef = useRef<HTMLDivElement>(null);

  const hasSelectedFiles = selectedFiles.size > 0;
  const canCommit =
    commitMessage.trim().length > 0 &&
    hasSelectedFiles &&
    !loading &&
    !aiGenerating;
  const canGenerate = hasSelectedFiles && !loading;

  const handleGenerate = useCallback(() => {
    if (aiGenerating) {
      void cancelCommitMessage();
    } else {
      void generateCommitMessage();
    }
  }, [aiGenerating, cancelCommitMessage, generateCommitMessage]);

  const handleChooseModel = useCallback(() => {
    void chooseAiModel();
  }, [chooseAiModel]);

  const handleOpenSettings = useCallback(() => {
    if (settingsPos) {
      setSettingsPos(null);
      return;
    }
    const rect = settingsBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSettingsPos({ x: Math.max(4, rect.right - 200), y: rect.top - 4 });
  }, [settingsPos]);

  const handleCommit = useCallback(async () => {
    if (!canCommit) return;
    await commit();
  }, [canCommit, commit]);

  const handleCommitAndPush = useCallback(async () => {
    if (!canCommit) return;
    setShowDropdown(false);
    if (await commit()) {
      await bridge.request("openPushPanel");
    }
  }, [canCommit, commit]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Ctrl/Cmd + Enter to commit
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleCommit();
      }
    },
    [handleCommit],
  );

  const handleHistoryClick = useCallback(async () => {
    if (showHistory) {
      setShowHistory(false);
      return;
    }
    try {
      const messages = (await bridge.request(
        "getRecentCommitMessages",
      )) as string[];
      setRecentMessages(messages ?? []);
    } catch {
      setRecentMessages([]);
    }
    setShowHistory(true);
  }, [showHistory]);

  const handleSelectMessage = useCallback(
    (msg: string) => {
      setCommitMessage(msg);
      setShowHistory(false);
    },
    [setCommitMessage],
  );

  const handleResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      resizeStartRef.current = { y: e.clientY, height: areaHeight };
      setIsResizing(true);
    },
    [areaHeight],
  );

  const handleResizeMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = resizeStartRef.current;
      if (!start) return;
      // Dragging the handle upward grows the message area.
      const next = clampAreaHeight(start.height + (start.y - e.clientY));
      areaHeightRef.current = next;
      setAreaHeight(next);
    },
    [],
  );

  const handleResizeEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!resizeStartRef.current) return;
      resizeStartRef.current = null;
      setIsResizing(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      try {
        localStorage.setItem(
          AREA_HEIGHT_STORAGE_KEY,
          String(areaHeightRef.current),
        );
      } catch {
        // localStorage unavailable
      }
    },
    [],
  );

  const handleResizeReset = useCallback(() => {
    const height = defaultAreaHeight();
    areaHeightRef.current = height;
    setAreaHeight(height);
    try {
      localStorage.removeItem(AREA_HEIGHT_STORAGE_KEY);
    } catch {
      // localStorage unavailable
    }
  }, []);

  // Keep the area usable when the window/view gets shorter.
  useEffect(() => {
    const handleWindowResize = () => {
      const height = clampAreaHeight(areaHeightRef.current);
      areaHeightRef.current = height;
      setAreaHeight(height);
    };
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, []);

  // Close history dropdown on outside click
  useEffect(() => {
    if (!showHistory) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      // Check if click is inside the dropdown or the button
      if (historyBtnRef.current?.contains(target)) return;
      if (historyDropdownRef.current?.contains(target)) return;
      setShowHistory(false);
    };
    // Use setTimeout to avoid the current click event triggering close immediately
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside, true);
    }, 0);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside, true);
    };
  }, [showHistory]);

  return (
    <div className="commit-message-area" style={{ height: areaHeight }}>
      <div
        className={`commit-message-resizer${isResizing ? " dragging" : ""}`}
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("commit.resizeMessageArea")}
        title={t("commit.resizeMessageArea")}
        onPointerDown={handleResizeStart}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeEnd}
        onPointerCancel={handleResizeEnd}
        onDoubleClick={handleResizeReset}
      />
      <div className="commit-amend-row">
        <label>
          <input
            type="checkbox"
            checked={amend}
            onChange={(e) => setAmend(e.target.checked)}
          />
          {t("commit.amend")}
        </label>
        <Tooltip text={t("commit.recentMessages")}>
          <span
            ref={historyBtnRef}
            onClick={handleHistoryClick}
            style={{
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              borderRadius: 3,
              padding: 2,
              transition: "background 0.15s, opacity 0.15s",
              opacity: showHistory ? 1 : 0.6,
              background: showHistory
                ? "var(--vscode-toolbar-activeBackground, rgba(0,0,0,0.1))"
                : "transparent",
            }}
            onMouseEnter={(e) => {
              if (!showHistory)
                (e.currentTarget as HTMLElement).style.opacity = "1";
            }}
            onMouseLeave={(e) => {
              if (!showHistory)
                (e.currentTarget as HTMLElement).style.opacity = "0.6";
            }}
            onMouseDown={(e) => {
              (e.currentTarget as HTMLElement).style.background =
                "var(--vscode-toolbar-activeBackground, rgba(0,0,0,0.15))";
            }}
            onMouseUp={(e) => {
              (e.currentTarget as HTMLElement).style.background = showHistory
                ? "var(--vscode-toolbar-activeBackground, rgba(0,0,0,0.1))"
                : "transparent";
            }}
          >
            <HistoryIcon />
          </span>
        </Tooltip>
        <Tooltip text={t("commit.aiGenerate")} delay={400}>
          <button
            type="button"
            className="commit-btn commit-ai-btn"
            disabled={!canGenerate}
            onClick={handleGenerate}
          >
            {aiGenerating ? <CodiconDebugStop /> : <IconSparkle />}
          </button>
        </Tooltip>
        {showHistory &&
          createPortal(
            <HistoryDropdown
              ref={historyDropdownRef}
              anchorRef={historyBtnRef}
              messages={recentMessages}
              onSelect={handleSelectMessage}
              onClose={() => setShowHistory(false)}
            />,
            document.body,
          )}
      </div>

      <textarea
        className="commit-message-textarea"
        placeholder={t("commit.messagePlaceholder")}
        value={commitMessage}
        onChange={(e) => setCommitMessage(e.target.value)}
        onKeyDown={handleKeyDown}
        rows={3}
      />

      <div className="commit-buttons">
        <button
          type="button"
          className="commit-btn commit-btn-primary"
          disabled={!canCommit}
          onClick={handleCommit}
        >
          {t("commit.commitButton")}
        </button>

        <div className="commit-dropdown" ref={dropdownRef}>
          <button
            type="button"
            className="commit-btn commit-btn-secondary commit-split-main"
            disabled={!canCommit}
            onClick={handleCommitAndPush}
          >
            {t("commit.commitAndPushEllipsis")}
          </button>
          <button
            type="button"
            className="commit-btn commit-btn-secondary commit-split-arrow"
            disabled={!canCommit}
            onClick={() => setShowDropdown(!showDropdown)}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="4,6 8,10 12,6" />
            </svg>
          </button>
          {showDropdown && (
            <div className="commit-dropdown-menu">
              <button
                type="button"
                className="commit-dropdown-item"
                onClick={handleCommitAndPush}
              >
                {t("commit.commitAndPush")}
              </button>
              <div className="commit-dropdown-separator" />
              <button
                type="button"
                className="commit-dropdown-item"
                onClick={() => {
                  setShowDropdown(false);
                }}
              >
                {t("push.cancel")}
              </button>
            </div>
          )}
        </div>

        <Tooltip text={t("commit.settings")}>
          <button
            type="button"
            ref={settingsBtnRef}
            className="commit-btn commit-settings-btn"
            aria-label={t("commit.settings")}
            onClick={handleOpenSettings}
          >
            <IconSettingsGear />
          </button>
        </Tooltip>
      </div>
      {settingsPos && (
        <ContextMenu
          x={settingsPos.x}
          y={settingsPos.y}
          minWidth={200}
          onClose={() => setSettingsPos(null)}
        >
          <ContextMenuHeader>{t("commit.settings.aiModel")}</ContextMenuHeader>
          <ContextMenuItem
            onClick={() => {
              setSettingsPos(null);
              handleChooseModel();
            }}
          >
            {t("commit.settings.chooseModel")}
          </ContextMenuItem>
        </ContextMenu>
      )}
    </div>
  );
}

interface HistoryDropdownProps {
  anchorRef: React.RefObject<HTMLSpanElement | null>;
  messages: string[];
  onSelect: (msg: string) => void;
  onClose: () => void;
}

const HistoryDropdown = React.forwardRef<HTMLDivElement, HistoryDropdownProps>(
  ({ anchorRef, messages, onSelect, onClose }, ref) => {
    const innerRef = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ bottom: number; left: number } | null>(
      null,
    );

    // Combine forwarded ref and inner ref
    const setRefs = useCallback(
      (node: HTMLDivElement | null) => {
        (innerRef as React.MutableRefObject<HTMLDivElement | null>).current =
          node;
        if (typeof ref === "function") ref(node);
        else if (ref)
          (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
      },
      [ref],
    );

    useEffect(() => {
      if (anchorRef.current) {
        const rect = anchorRef.current.getBoundingClientRect();
        // Position above the button, align right edge to viewport
        const bottom = window.innerHeight - rect.top + 4;
        const left = Math.min(rect.left, window.innerWidth - 8);
        setPos({ bottom, left });
      }
    }, [anchorRef]);

    useEffect(() => {
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      document.addEventListener("keydown", handleKey);
      return () => document.removeEventListener("keydown", handleKey);
    }, [onClose]);

    if (!pos) return null;

    return (
      <div
        ref={setRefs}
        style={{
          position: "fixed",
          bottom: pos.bottom,
          left: 4,
          right: 4,
          zIndex: 99999,
          background: "var(--vscode-menu-background, #1e1e1e)",
          border: "1px solid var(--vscode-menu-border, #454545)",
          borderRadius: 4,
          padding: "4px 0",
          maxHeight: 250,
          overflowY: "auto",
          boxShadow: "0 -3px 12px rgba(0,0,0,0.1), 0 1px 4px rgba(0,0,0,0.06)",
        }}
      >
        {messages.length === 0 ? (
          <div
            style={{
              padding: "8px 12px",
              opacity: 0.5,
              fontSize: 12,
            }}
          >
            {t("commit.noRecentMessages")}
          </div>
        ) : (
          messages.map((msg, i) => (
            <div
              key={`${i}-${msg}`}
              onClick={() => onSelect(msg)}
              style={{
                padding: "6px 12px",
                cursor: "pointer",
                fontSize: 12,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: "var(--vscode-menu-foreground, #ccc)",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.background =
                  "var(--vscode-list-hoverBackground, #2a2d2e)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.background =
                  "transparent";
              }}
              title={msg}
            >
              {msg}
            </div>
          ))
        )}
      </div>
    );
  },
);

function HistoryIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="currentColor"
      style={{ opacity: 0.5 }}
    >
      <path d="M13.507 12.324a7 7 0 0 0 .065-8.56A7 7 0 0 0 2 4.393V2H1v3.5l.5.5H5V5H2.811a6.008 6.008 0 1 1-.135 5.77l-.887.462a7 7 0 0 0 11.718 1.092zM8 4v4.5l.5.5H12v-1H9V4H8z" />
    </svg>
  );
}
