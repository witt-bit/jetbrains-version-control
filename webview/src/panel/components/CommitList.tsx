import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  bridge,
  bridgeWithProgress,
  reportActionError,
  runMenuAction,
} from "../../shared/bridge";
import {
  ContextMenu,
  ContextMenuHeader,
  ContextMenuItem,
} from "../../shared/components/ContextMenu";
import "../../shared/components/ContextMenu.css";
import { useModifierClickSelection } from "../../shared/hooks/useModifierClickSelection";
import { t } from "../../shared/i18n";
import { usePanelStore } from "../../shared/store/panel-store";
import type { Commit } from "../../shared/types/git";
import { effectiveColumns as computeEffectiveColumns } from "../utils/effectiveColumns";
import { CommitContextMenu } from "./CommitContextMenu";
import {
  type ColumnWidths,
  CommitRow,
  ROW_HEIGHT,
  type VisibleColumns,
} from "./CommitRow";
import { CreateBranchDialog } from "./CreateBranchDialog";
import { GitResetDialog } from "./GitResetDialog";

const COLUMN_WIDTH = 16;
const GRAPH_PADDING = 8;

const DEFAULT_COLUMN_WIDTHS: ColumnWidths = {
  author: 88,
  date: 112,
  hash: 64,
};

const COLUMN_WIDTHS_KEY = "panelColumnWidths";

function loadColumnWidths(): ColumnWidths {
  try {
    const raw = localStorage.getItem(COLUMN_WIDTHS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const pick = (key: keyof ColumnWidths) => {
        const value = parsed[key];
        return typeof value === "number" && Number.isFinite(value)
          ? Math.max(40, value)
          : DEFAULT_COLUMN_WIDTHS[key];
      };
      return {
        author: pick("author"),
        date: pick("date"),
        hash: pick("hash"),
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_COLUMN_WIDTHS;
}

function saveColumnWidths(widths: ColumnWidths): void {
  try {
    localStorage.setItem(COLUMN_WIDTHS_KEY, JSON.stringify(widths));
  } catch {
    // ignore
  }
}

export function CommitList({
  maxColumn,
  onScroll,
  onHeaderHeight,
}: {
  maxColumn: number;
  onScroll?: (scrollTop: number) => void;
  onHeaderHeight?: (height: number) => void;
}) {
  const visibleCommits = usePanelStore((s) => s.visibleCommits);
  const graphLayout = usePanelStore((s) => s.graphLayout);
  const hasMore = usePanelStore((s) => s.hasMore);
  const loadMore = usePanelStore((s) => s.loadMore);
  const loading = usePanelStore((s) => s.loading);
  const selectCommit = usePanelStore((s) => s.selectCommit);

  const parentRef = useRef<HTMLDivElement>(null);
  const [columnWidths, setColumnWidths] =
    useState<ColumnWidths>(loadColumnWidths);
  const [listWidth, setListWidth] = useState(0);
  const visibleColumns = usePanelStore((s) => s.visibleColumns);
  const [headerMenu, setHeaderMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const columnWidthsRef = useRef(columnWidths);
  columnWidthsRef.current = columnWidths;

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    commit: Commit;
  } | null>(null);

  // Create branch dialog state (triggered from commit context menu)
  const [createBranchDialog, setCreateBranchDialog] = useState<{
    hash: string;
    shortHash: string;
  } | null>(null);
  const [resetDialog, setResetDialog] = useState<{
    commit: Commit;
    branchName: string;
  } | null>(null);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, commit: Commit) => {
      setContextMenu({ x: e.clientX, y: e.clientY, commit });
    },
    [],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  // Keyboard shortcuts from the host (git-brains.log.*). The host only knows
  // that a key was pressed, so the selected commit is resolved here, against
  // the same store the context menu reads from.
  useEffect(() => {
    return bridge.onEvent((event) => {
      if (!document.hasFocus()) return;
      const state = usePanelStore.getState();
      const hashes = state.selectedCommitHashes;
      if (hashes.length !== 1) return;
      const commit = state.commits.find((c) => c.hash === hashes[0]);
      if (!commit) return;
      const shortHash = commit.shortHash || commit.hash.slice(0, 8);
      const run = (what: string, fn: () => Promise<unknown>) => {
        void runMenuAction(() => {}, what, fn);
      };
      switch (event) {
        case "logShowDiffRequested": {
          const selected = state.commitFiles.find(
            (f) => (f.newPath || f.oldPath) === state.selectedFilePath,
          );
          const file = selected ?? state.commitFiles[0];
          if (file) void state.openDiffEditor(commit.hash, file);
          break;
        }
        case "logCopyHashRequested":
          run(t("panel.menu.copyRevision"), () =>
            bridge.request("copyToClipboard", { text: commit.hash }),
          );
          break;
        case "logCherryPickRequested":
          run(t("panel.menu.cherryPick"), () =>
            bridgeWithProgress("cherryPick", { hash: commit.hash }),
          );
          break;
        case "logCheckoutRevisionRequested":
          run(t("panel.menu.checkoutRevision"), () =>
            bridgeWithProgress("checkoutCommit", { hash: commit.hash }),
          );
          break;
        case "logRevertCommitRequested":
          run(t("panel.action.revertCommit"), () =>
            bridgeWithProgress("revertCommit", { hash: commit.hash }),
          );
          break;
        case "logNewBranchRequested":
          setCreateBranchDialog({ hash: commit.hash, shortHash });
          break;
        case "logNewTagRequested":
          void (async () => {
            try {
              const result = (await bridge.request("showInputBox", {
                prompt: t("panel.menu.createTagPrompt", { hash: shortHash }),
                placeHolder: t("panel.placeholderTagName"),
              })) as { value: string | null };
              if (!result.value || !result.value.trim()) return;
              await bridge.request("createTag", {
                tagName: result.value.trim(),
                hash: commit.hash,
              });
            } catch (err) {
              void reportActionError(t("panel.action.createTag"), err);
            }
          })();
          break;
        case "logResetRequested":
          setResetDialog({ commit, branchName: state.currentBranch });
          break;
      }
    });
  }, []);

  const graphWidth = (maxColumn + 1) * COLUMN_WIDTH + GRAPH_PADDING * 2;

  // Compute per-row max column considering ALL lanes passing through each row
  const rowMaxColumns = useMemo(() => {
    const result: Record<string, number> = {};
    // Initialize with each commit's own column
    for (const commit of visibleCommits) {
      const lane = graphLayout[commit.hash];
      result[commit.hash] = lane?.column ?? 0;
    }

    // Build row index map
    const rowIndex: Record<string, number> = {};
    for (let i = 0; i < visibleCommits.length; i++) {
      rowIndex[visibleCommits[i].hash] = i;
    }

    // For each commit's lines, mark all rows between source and target
    for (const commit of visibleCommits) {
      const lane = graphLayout[commit.hash];
      if (!lane) continue;
      const fromRow = rowIndex[commit.hash];
      if (fromRow == null) continue;

      for (const line of lane.lines) {
        const toRow = rowIndex[line.toCommit];
        const maxCol = Math.max(lane.column, line.toColumn, line.fromColumn);

        if (toRow == null) {
          // Stub line: mark the source row itself (already done in init)
          // No additional rows to mark since stub only extends slightly
          continue;
        }

        const startRow = Math.min(fromRow, toRow);
        const endRow = Math.max(fromRow, toRow);

        // Mark all rows this line passes through
        for (let r = startRow; r <= endRow; r++) {
          const hash = visibleCommits[r]?.hash;
          if (hash && (result[hash] ?? 0) < maxCol) {
            result[hash] = maxCol;
          }
        }
      }
    }

    // Second pass: ensure each row's maxColumn is at least as large as
    // any lane that is still "active" (passing through) at that row.
    // We do this by propagating: if row N has a commit in column C whose
    // parent is beyond visible range, and there's no line to mark below,
    // the next row should still account for that lane passing through.
    // Simple approach: scan top-to-bottom, track active columns.
    const activeColumns = new Set<number>();
    for (let i = 0; i < visibleCommits.length; i++) {
      const hash = visibleCommits[i].hash;
      const lane = graphLayout[hash];
      if (!lane) continue;

      // This commit occupies its column
      activeColumns.add(lane.column);

      // If any of its lines connect to a visible target, that lane
      // ends (for the purpose of passing through) at the target row.
      // Lines going to non-visible targets keep the lane "active" indefinitely
      // within our loaded range — but we already handle that via the stub.
      // The key fix: ensure this row accounts for all active columns.
      const maxActive = activeColumns.size > 0 ? Math.max(...activeColumns) : 0;
      if ((result[hash] ?? 0) < maxActive) {
        result[hash] = maxActive;
      }

      // Remove columns whose lines terminate at this row
      // (this commit is the target of a line from above)
      // We detect this: if this commit's hash appears as toCommit
      // for a lane in the row above it, and the column differs, then
      // the fork/merge lane ends here.
      // Simplified: just remove this commit's column if it has no
      // lines going further down (i.e., no parents in visible range and
      // no stub needed because it's a root)
      if (lane.lines.length === 0) {
        activeColumns.delete(lane.column);
      }
    }

    return result;
  }, [visibleCommits, graphLayout]);

  const virtualizer = useVirtualizer({
    count: visibleCommits.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  });
  const allVisibleCommitHashes = visibleCommits.map((commit) => commit.hash);

  const handleCommitClick = useModifierClickSelection<string>((hash, mode) => {
    void selectCommit(hash, mode, allVisibleCommitHashes);
  });

  // Keyboard navigation (Arrow Up/Down, with Shift for range)
  const selectedCommitHashes = usePanelStore((s) => s.selectedCommitHashes);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      if (!visibleCommits.length) return;

      // Only handle when no input is focused
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement
      )
        return;

      // Only handle when the commit list itself has focus or is hovered
      const listEl = parentRef.current;
      if (
        listEl &&
        !listEl.contains(e.target as Node) &&
        !listEl.contains(document.activeElement)
      ) {
        return;
      }

      e.preventDefault();

      const currentHash =
        selectedCommitHashes.length > 0
          ? selectedCommitHashes[selectedCommitHashes.length - 1]
          : null;
      const currentIdx = currentHash
        ? visibleCommits.findIndex((c) => c.hash === currentHash)
        : -1;

      let nextIdx: number;
      if (e.key === "ArrowUp") {
        nextIdx = currentIdx <= 0 ? 0 : currentIdx - 1;
      } else {
        nextIdx =
          currentIdx >= visibleCommits.length - 1
            ? visibleCommits.length - 1
            : currentIdx + 1;
      }

      const nextHash = visibleCommits[nextIdx].hash;
      const mode = e.shiftKey ? "range" : "single";
      void selectCommit(nextHash, mode, allVisibleCommitHashes);

      // Scroll the selected row into view with some padding
      const scrollIdx =
        e.key === "ArrowDown"
          ? Math.min(nextIdx + 3, visibleCommits.length - 1)
          : Math.max(nextIdx - 3, 0);
      virtualizer.scrollToIndex(scrollIdx, { align: "auto" });
    },
    [
      visibleCommits,
      selectedCommitHashes,
      selectCommit,
      allVisibleCommitHashes,
      virtualizer,
    ],
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // Scroll an externally-requested commit (e.g. blame annotation click) into view
  const pendingScrollToHash = usePanelStore((s) => s.pendingScrollToHash);
  useEffect(() => {
    if (!pendingScrollToHash) return;
    const idx = visibleCommits.findIndex((c) => c.hash === pendingScrollToHash);
    if (idx === -1) return; // batch not loaded yet — re-fires on next loadMore
    virtualizer.scrollToIndex(idx, { align: "center" });
    usePanelStore.getState().consumePendingScrollToHash();
  }, [pendingScrollToHash, visibleCommits, virtualizer]);

  const handleScroll = useCallback(() => {
    const el = parentRef.current;
    if (!el) return;
    onScroll?.(el.scrollTop);
    if (
      !loading &&
      hasMore &&
      el.scrollTop + el.clientHeight >= el.scrollHeight - ROW_HEIGHT * 5
    ) {
      loadMore();
    }
  }, [onScroll, loading, hasMore, loadMore]);

  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, [handleScroll]);

  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    // Report header height = offset of scroll area from container top
    if (onHeaderHeight && el.parentElement) {
      onHeaderHeight(el.offsetTop);
    }
  }, [onHeaderHeight]);

  // Resize handlers using startX approach for stable dragging
  useEffect(() => {
    const element = parentRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      setListWidth(entries[0]?.contentRect.width ?? element.clientWidth);
    });
    observer.observe(element);
    setListWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Narrow panels drop trailing columns (hash → date → author) instead of
  // squeezing the message column to nothing. The stored visibility is left
  // untouched, so widening the panel brings the columns back.
  const effectiveColumns = useMemo<VisibleColumns>(
    () =>
      computeEffectiveColumns(
        visibleColumns,
        columnWidths,
        listWidth,
        graphWidth,
      ),
    [visibleColumns, listWidth, graphWidth, columnWidths],
  );

  const [resizing, setResizing] = useState<string | null>(null);

  const startResize = useCallback(
    (column: "author" | "date" | "hash", e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startWidth = columnWidthsRef.current[column];
      setResizing(column);

      // Prevent text selection during drag
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const onMouseMove = (ev: MouseEvent) => {
        const diff = startX - ev.clientX;
        const newWidth = Math.max(
          column === "author" ? 40 : column === "date" ? 60 : 50,
          startWidth + diff,
        );
        setColumnWidths((prev) => ({ ...prev, [column]: newWidth }));
      };

      const onMouseUp = () => {
        setResizing(null);
        saveColumnWidths(columnWidthsRef.current);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      };

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [],
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
      }}
    >
      {/* Column header with resize handles */}
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          setHeaderMenu({ x: e.clientX, y: e.clientY });
        }}
        style={{
          display: "flex",
          alignItems: "center",
          height: 24,
          paddingLeft: Math.min(graphWidth, 60),
          paddingRight: 8,
          borderBottom: "1px solid var(--border, #333)",
          fontSize: "11px",
          opacity: 0.6,
          flexShrink: 0,
          userSelect: "none",
          position: "relative",
          zIndex: 3,
          background: "var(--app-bg, #1e1e1e)",
        }}
      >
        <span
          title={t("panel.colMessage")}
          style={{
            flex: 1,
            paddingRight: 4,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {t("panel.colMessage")}
        </span>
        {effectiveColumns.author && (
          <>
            <ColumnResizeHandle
              active={resizing === "author"}
              onMouseDown={(e) => startResize("author", e)}
            />
            <span
              title={t("panel.colAuthor")}
              style={{
                flexShrink: 0,
                width: columnWidths.author,
                paddingLeft: 8,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {t("panel.colAuthor")}
            </span>
          </>
        )}
        {effectiveColumns.date && (
          <>
            <ColumnResizeHandle
              active={resizing === "date"}
              onMouseDown={(e) => startResize("date", e)}
            />
            <span
              title={t("panel.colDate")}
              style={{
                flexShrink: 0,
                width: columnWidths.date,
                textAlign: "right",
                paddingLeft: 8,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {t("panel.colDate")}
            </span>
          </>
        )}
        {effectiveColumns.hash && (
          <>
            <ColumnResizeHandle
              active={resizing === "hash"}
              onMouseDown={(e) => startResize("hash", e)}
            />
            <span
              title={t("panel.colHash")}
              style={{
                flexShrink: 0,
                width: columnWidths.hash,
                paddingLeft: 8,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {t("panel.colHash")}
            </span>
          </>
        )}
      </div>

      {/* Column header context menu */}
      {headerMenu && (
        <HeaderColumnMenu
          x={headerMenu.x}
          y={headerMenu.y}
          visibleColumns={visibleColumns}
          onToggle={(col) =>
            usePanelStore.getState().toggleColumnVisibility(col)
          }
          onClose={() => setHeaderMenu(null)}
        />
      )}

      {/* Scrollable commit list */}
      <div
        ref={parentRef}
        style={{
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          position: "relative",
        }}
      >
        <div
          style={{
            height: virtualizer.getTotalSize(),
            width: "100%",
            position: "relative",
          }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const commit = visibleCommits[item.index];
            const lane = graphLayout[commit.hash];
            return (
              <div
                key={commit.hash}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: ROW_HEIGHT,
                  transform: `translateY(${item.start}px)`,
                }}
              >
                <CommitRow
                  commit={commit}
                  lane={lane}
                  rowMaxColumn={rowMaxColumns[commit.hash] ?? 0}
                  columnWidths={columnWidths}
                  compactRefs={listWidth > 0 && listWidth < 560}
                  visibleColumns={effectiveColumns}
                  onCommitClick={handleCommitClick}
                  onContextMenu={handleContextMenu}
                />
              </div>
            );
          })}
        </div>
        {contextMenu && (
          <CommitContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            commit={contextMenu.commit}
            onClose={closeContextMenu}
            onCreateBranch={(hash, _defaultName) => {
              closeContextMenu();
              const shortHash = hash.slice(0, 8);
              setCreateBranchDialog({ hash, shortHash });
            }}
            onReset={(commit, branchName) => {
              setResetDialog({ commit, branchName });
            }}
          />
        )}
        {createBranchDialog &&
          createPortal(
            <CreateBranchDialog
              title={t("panel.list.createBranchFrom", {
                hash: createBranchDialog.shortHash,
              })}
              defaultName=""
              placeholder={t("panel.placeholderBranchName")}
              onClose={() => setCreateBranchDialog(null)}
              onConfirm={async ({ branchName, checkout, force }) => {
                const hash = createBranchDialog.hash;
                try {
                  await bridge.request("createBranchFromCommit", {
                    branchName,
                    hash,
                    checkout,
                    force,
                  });
                  setCreateBranchDialog(null);
                  return undefined;
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  const match = msg.match(/fatal:\s*(.+)/);
                  return match
                    ? match[1]
                    : t("panel.list.branchExistsHint", { branch: branchName });
                }
              }}
            />,
            document.body,
          )}
        {resetDialog && (
          <GitResetDialog
            commit={resetDialog.commit}
            branchName={resetDialog.branchName}
            onClose={() => setResetDialog(null)}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ColumnResizeHandle
// ---------------------------------------------------------------------------

function ColumnResizeHandle({
  active,
  onMouseDown,
}: {
  active: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const highlight = active || hovered;

  return (
    <div
      onMouseDown={onMouseDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: 9,
        cursor: "col-resize",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        padding: "0 3px",
      }}
    >
      <div
        style={{
          width: highlight ? 2 : 1,
          height: "70%",
          background: highlight
            ? "var(--vscode-focusBorder, #007fd4)"
            : "var(--border, #444)",
          borderRadius: 1,
          transition: "width 0.1s, background 0.1s",
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// HeaderColumnMenu – right-click context menu for toggling column visibility
// ---------------------------------------------------------------------------

function HeaderColumnMenu({
  x,
  y,
  visibleColumns,
  onToggle,
  onClose,
}: {
  x: number;
  y: number;
  visibleColumns: VisibleColumns;
  onToggle: (col: keyof VisibleColumns) => void;
  onClose: () => void;
}) {
  const columns: { key: keyof VisibleColumns; label: string }[] = [
    { key: "author", label: t("panel.colAuthor") },
    { key: "date", label: t("panel.colDate") },
    { key: "hash", label: t("panel.colHash") },
  ];

  return (
    <ContextMenu x={x} y={y} minWidth={160} onClose={onClose}>
      <ContextMenuHeader>{t("panel.columns")}</ContextMenuHeader>
      {columns.map((col) => (
        <ContextMenuItem
          key={col.key}
          onClick={() => onToggle(col.key)}
          checked={visibleColumns[col.key]}
        >
          {col.label}
        </ContextMenuItem>
      ))}
    </ContextMenu>
  );
}
