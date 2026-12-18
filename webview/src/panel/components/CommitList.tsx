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
import {
  AUTHOR_FIT,
  createTextMeasurer,
  DATE_FIT,
  fitWidth,
  MESSAGE_FIT,
} from "../utils/columnFit";
import { formatCommitDate } from "../utils/date";
import { effectiveColumns as computeEffectiveColumns } from "../utils/effectiveColumns";
import { graphGutterWidth } from "../utils/graphMetrics";
import { refDisplayLabel } from "../utils/refDisplay";
import { CommitContextMenu } from "./CommitContextMenu";
import {
  type ColumnWidths,
  CommitRow,
  ROW_HEIGHT,
  type VisibleColumns,
} from "./CommitRow";
import { CreateBranchDialog } from "./CreateBranchDialog";
import { GitResetDialog } from "./GitResetDialog";

const DEFAULT_COLUMN_WIDTHS: ColumnWidths = {
  author: 88,
  date: 112,
  hash: 64,
};

const COLUMN_WIDTHS_KEY = "panelColumnWidths";

type ManualWidths = Record<keyof ColumnWidths, boolean>;

interface StoredColumnWidths {
  widths: ColumnWidths;
  /** Columns the user dragged; content fitting leaves those alone. */
  manual: ManualWidths;
}

function loadColumnWidths(): StoredColumnWidths {
  const manual: ManualWidths = { author: false, date: false, hash: false };
  try {
    const raw = localStorage.getItem(COLUMN_WIDTHS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const storedManual = parsed.manual;
      const pick = (key: keyof ColumnWidths) => {
        const value = parsed[key];
        if (typeof value === "number" && Number.isFinite(value)) {
          // Widths saved before manual tracking existed came from a drag.
          manual[key] =
            typeof storedManual === "object" && storedManual !== null
              ? (storedManual as Record<string, unknown>)[key] === true
              : true;
          return Math.max(40, value);
        }
        return DEFAULT_COLUMN_WIDTHS[key];
      };
      return {
        widths: {
          author: pick("author"),
          date: pick("date"),
          hash: pick("hash"),
        },
        manual,
      };
    }
  } catch {
    // ignore
  }
  return { widths: DEFAULT_COLUMN_WIDTHS, manual };
}

function saveColumnWidths(widths: ColumnWidths, manual: ManualWidths): void {
  try {
    localStorage.setItem(
      COLUMN_WIDTHS_KEY,
      JSON.stringify({ ...widths, manual }),
    );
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
  const headerRef = useRef<HTMLDivElement>(null);
  const [storedWidths] = useState<StoredColumnWidths>(loadColumnWidths);
  const [columnWidths, setColumnWidths] = useState<ColumnWidths>(
    storedWidths.widths,
  );
  const manualRef = useRef<ManualWidths>(storedWidths.manual);
  const [listWidth, setListWidth] = useState(0);
  const [verticalScrollbarWidth, setVerticalScrollbarWidth] = useState(0);
  const measureText = useMemo(() => createTextMeasurer(), []);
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

  const graphGutter = graphGutterWidth(maxColumn);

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
    if (headerRef.current) headerRef.current.scrollLeft = el.scrollLeft;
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
        graphGutter,
      ),
    [visibleColumns, listWidth, graphGutter, columnWidths],
  );

  // Author and date columns fit their content unless the user dragged them.
  useEffect(() => {
    if (visibleCommits.length === 0) return;
    let author = 0;
    let date = 0;
    for (const commit of visibleCommits) {
      author = Math.max(author, measureText(commit.authorName ?? ""));
      date = Math.max(
        date,
        measureText(
          commit.authorDate ? formatCommitDate(commit.authorDate) : "",
        ),
      );
    }
    const fit: Partial<ColumnWidths> = {};
    if (!manualRef.current.author) fit.author = fitWidth(author, AUTHOR_FIT);
    if (!manualRef.current.date) fit.date = fitWidth(date, DATE_FIT);
    setColumnWidths((prev) => {
      const next = { ...prev };
      let changed = false;
      if (fit.author !== undefined && next.author !== fit.author) {
        next.author = fit.author;
        changed = true;
      }
      if (fit.date !== undefined && next.date !== fit.date) {
        next.date = fit.date;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [visibleCommits, measureText]);

  // The message column is wide enough for its widest commit (clamped) so a
  // long subject can be read by scrolling horizontally instead of being cut.
  const messageWidth = useMemo(() => {
    let widest = 0;
    for (const commit of visibleCommits) {
      const label = refDisplayLabel(commit.refs ?? []);
      const refsWidth = label ? 16 + 4 + measureText(label) + 12 : 0;
      widest = Math.max(widest, measureText(commit.subject ?? "") + refsWidth);
    }
    return fitWidth(widest, MESSAGE_FIT);
  }, [visibleCommits, measureText]);

  const fixedWidth =
    (effectiveColumns.author ? columnWidths.author : 0) +
    (effectiveColumns.date ? columnWidths.date : 0) +
    (effectiveColumns.hash ? columnWidths.hash : 0);
  const rowWidth = graphGutter + messageWidth + fixedWidth + 8;

  // The header sits outside the scroll container, so its pinned columns leave
  // room for the vertical scrollbar the body reserves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the content width changes
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    setVerticalScrollbarWidth(Math.max(0, el.offsetWidth - el.clientWidth));
  }, [rowWidth]);

  const headerStickyRight = {
    hash: verticalScrollbarWidth,
    date:
      verticalScrollbarWidth + (effectiveColumns.hash ? columnWidths.hash : 0),
    author:
      verticalScrollbarWidth +
      (effectiveColumns.hash ? columnWidths.hash : 0) +
      (effectiveColumns.date ? columnWidths.date : 0),
  };

  const [resizing, setResizing] = useState<string | null>(null);

  const startResize = useCallback(
    (column: "author" | "date" | "hash", e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startWidth = columnWidthsRef.current[column];
      manualRef.current = { ...manualRef.current, [column]: true };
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
        saveColumnWidths(columnWidthsRef.current, manualRef.current);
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
      {/* Column header with resize handles (scrolls with the list) */}
      <div
        ref={headerRef}
        onContextMenu={(e) => {
          e.preventDefault();
          setHeaderMenu({ x: e.clientX, y: e.clientY });
        }}
        style={{
          overflow: "hidden",
          height: 24,
          borderBottom: "1px solid var(--border, #333)",
          flexShrink: 0,
          userSelect: "none",
          position: "relative",
          zIndex: 3,
          background: "var(--app-bg, #1e1e1e)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            height: "100%",
            width: "100%",
            minWidth: rowWidth,
            paddingLeft: graphGutter,
            paddingRight: 8,
            fontSize: "11px",
            boxSizing: "border-box",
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
              opacity: 0.6,
            }}
          >
            {t("panel.colMessage")}
          </span>
          {effectiveColumns.author && (
            <HeaderColumn
              label={t("panel.colAuthor")}
              width={columnWidths.author}
              stickyRight={headerStickyRight.author}
              resizing={resizing === "author"}
              onResize={(e) => startResize("author", e)}
            />
          )}
          {effectiveColumns.date && (
            <HeaderColumn
              label={t("panel.colDate")}
              width={columnWidths.date}
              stickyRight={headerStickyRight.date}
              resizing={resizing === "date"}
              align="right"
              onResize={(e) => startResize("date", e)}
            />
          )}
          {effectiveColumns.hash && (
            <HeaderColumn
              label={t("panel.colHash")}
              width={columnWidths.hash}
              stickyRight={headerStickyRight.hash}
              resizing={resizing === "hash"}
              onResize={(e) => startResize("hash", e)}
            />
          )}
        </div>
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
            minWidth: rowWidth,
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
  style,
}: {
  active: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  style?: React.CSSProperties;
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
        ...style,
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
// HeaderColumn – pinned header cell with its resize handle
// ---------------------------------------------------------------------------

function HeaderColumn({
  label,
  width,
  stickyRight,
  resizing,
  align,
  onResize,
}: {
  label: string;
  width: number;
  stickyRight: number;
  resizing: boolean;
  align?: "left" | "right";
  onResize: (e: React.MouseEvent) => void;
}) {
  return (
    <span
      title={label}
      style={{
        flexShrink: 0,
        width,
        height: "100%",
        display: "flex",
        alignItems: "center",
        position: "sticky",
        right: stickyRight,
        zIndex: 2,
        background: "var(--app-bg, #1e1e1e)",
      }}
    >
      <ColumnResizeHandle
        active={resizing}
        onMouseDown={onResize}
        style={{ position: "absolute", left: -4, top: 0 }}
      />
      <span
        style={{
          flex: 1,
          minWidth: 0,
          paddingLeft: 8,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          opacity: 0.6,
          textAlign: align,
        }}
      >
        {label}
      </span>
    </span>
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
