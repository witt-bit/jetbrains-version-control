import { Tooltip } from "../../shared/components/Tooltip";
import { usePreventSelect } from "../../shared/hooks/usePreventSelect";
import { usePanelStore } from "../../shared/store/panel-store";
import type { Commit, LaneInfo } from "../../shared/types/git";
import { formatCommitDate, formatFullDateTime } from "../utils/date";
import { graphGutterWidth } from "../utils/graphMetrics";
import { buildRefDisplayItems } from "../utils/refDisplay";
import { compactRefLabel } from "../utils/refLabel";

export const ROW_HEIGHT = 28;

const STICKY_BG =
  "linear-gradient(var(--commit-row-bg, var(--app-bg)), var(--commit-row-bg, var(--app-bg))) var(--app-bg)";

/** Tag icon colors matching IDEA */
const REF_ICON_COLORS: Record<string, string> = {
  branch: "#59a869",
  "remote-branch": "#b07cd8",
  tag: "#e5c07b",
  HEAD: "#c75450",
};

export interface ColumnWidths {
  author: number;
  date: number;
  hash: number;
}

export interface VisibleColumns {
  author: boolean;
  date: boolean;
  hash: boolean;
}

export function CommitRow({
  commit,
  lane,
  rowMaxColumn,
  columnWidths,
  compactRefs = false,
  visibleColumns,
  onCommitClick,
  onContextMenu,
}: {
  commit: Commit;
  lane: LaneInfo | undefined;
  rowMaxColumn: number;
  columnWidths: ColumnWidths;
  compactRefs?: boolean;
  visibleColumns?: VisibleColumns;
  onCommitClick: (event: React.MouseEvent, hash: string) => void;
  onContextMenu?: (event: React.MouseEvent, commit: Commit) => void;
}) {
  const selectedCommitHashes = usePanelStore((s) => s.selectedCommitHashes);
  const setHoveredColumn = usePanelStore((s) => s.setHoveredColumn);
  const rowRef = usePreventSelect<HTMLDivElement>();

  const isSelected = selectedCommitHashes.includes(commit.hash);
  const col = lane?.column ?? 0;
  const allRefItems = buildRefDisplayItems(commit.refs);
  const hasHead = allRefItems.some((item) => item.type === "HEAD");
  const refItems = allRefItems.filter((item) => item.type !== "HEAD");
  const refLabel = refItems
    .filter((item) => item.label)
    .map((item) => item.label)
    .join(" & ");
  // Narrow panels show the leaf name only (feature/x → x, origin & x → x).
  const compactLabel = compactRefLabel(refLabel);
  // A single icon: HEAD wins so the current commit stays marked, otherwise
  // the primary ref type colors the icon.
  const primaryRefType = hasHead ? "HEAD" : (refItems[0]?.type ?? "branch");

  // Pinned columns: hash stays flush right, date and author stack to its left.
  const hashVisible = visibleColumns?.hash !== false;
  const dateVisible = visibleColumns?.date !== false;
  const authorVisible = visibleColumns?.author !== false;
  const stickyDateRight = hashVisible ? columnWidths.hash : 0;
  const stickyAuthorRight =
    stickyDateRight + (dateVisible ? columnWidths.date : 0);

  return (
    <div
      ref={rowRef}
      className={`selectable-row commit-row${isSelected ? " row-selected" : ""}`}
      tabIndex={0}
      onClick={(event) => onCommitClick(event, commit.hash)}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
        }
      }}
      onContextMenu={(e) => {
        if (onContextMenu) {
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(e, commit);
        }
      }}
      onMouseEnter={() => setHoveredColumn(col)}
      onMouseLeave={() => setHoveredColumn(null)}
      style={{
        display: "flex",
        alignItems: "center",
        height: ROW_HEIGHT,
        userSelect: "none",
        paddingRight: 8,
        color: isSelected ? "var(--selected-fg)" : "inherit",
      }}
    >
      {/* Graph gutter stays pinned on the left while the message scrolls */}
      <span
        aria-hidden="true"
        style={{
          width: graphGutterWidth(rowMaxColumn),
          flexShrink: 0,
          alignSelf: "stretch",
          position: "sticky",
          left: 0,
          zIndex: 1,
          background: STICKY_BG,
        }}
      />

      {/* Subject + refs column (flex) */}
      <span
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          overflow: "hidden",
          paddingRight: 8,
          gap: 6,
        }}
      >
        <span
          style={{
            flexShrink: 1,
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          <Tooltip text={commit.subject}>
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                display: "block",
              }}
            >
              {commit.subject}
            </span>
          </Tooltip>
        </span>
        {(refLabel || hasHead) && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              flexShrink: 1,
              minWidth: 0,
              maxWidth: compactRefs ? 96 : "50%",
              overflow: "hidden",
              marginLeft: 8,
              paddingLeft: 8,
            }}
          >
            <Tooltip text={refLabel}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  minWidth: 0,
                  overflow: "hidden",
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  style={{ flexShrink: 0 }}
                >
                  <path
                    d="M2.5 3.5C2.5 2.95 2.95 2.5 3.5 2.5H7.09c.27 0 .52.1.71.3l5.41 5.41c.39.39.39 1.02 0 1.41l-3.59 3.59c-.39.39-1.02.39-1.41 0L2.79 7.8a1 1 0 01-.29-.71V3.5z"
                    fill="var(--app-bg, #fff)"
                    stroke={
                      REF_ICON_COLORS[primaryRefType] ?? REF_ICON_COLORS.branch
                    }
                    strokeWidth="1.2"
                  />
                  <circle
                    cx="5"
                    cy="5"
                    r="0.9"
                    fill={
                      REF_ICON_COLORS[primaryRefType] ?? REF_ICON_COLORS.branch
                    }
                  />
                </svg>
                <span
                  title={refLabel}
                  style={{
                    fontSize: "0.8em",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    opacity: 0.85,
                    minWidth: 0,
                  }}
                >
                  {compactRefs ? compactLabel : refLabel}
                </span>
              </span>
            </Tooltip>
          </span>
        )}
      </span>

      {/* Author column (pinned) */}
      {authorVisible && (
        <span
          style={{
            flexShrink: 0,
            width: columnWidths.author,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            opacity: 0.7,
            paddingLeft: 8,
            position: "sticky",
            right: stickyAuthorRight,
            zIndex: 1,
            background: STICKY_BG,
          }}
        >
          {commit.authorName}
        </span>
      )}

      {/* Date column (pinned) */}
      {dateVisible && (
        <span
          style={{
            flexShrink: 0,
            width: columnWidths.date,
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            overflow: "hidden",
            paddingLeft: 8,
            position: "sticky",
            right: stickyDateRight,
            zIndex: 1,
            background: STICKY_BG,
          }}
        >
          <Tooltip text={formatFullDateTime(commit.authorDate)}>
            <span
              style={{
                opacity: 0.5,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {formatCommitDate(commit.authorDate)}
            </span>
          </Tooltip>
        </span>
      )}

      {/* Hash column (pinned) */}
      {hashVisible && (
        <span
          style={{
            flexShrink: 0,
            width: columnWidths.hash,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            opacity: 0.5,
            paddingLeft: 8,
            fontFamily: "monospace",
            fontSize: "0.9em",
            position: "sticky",
            right: 0,
            zIndex: 1,
            background: STICKY_BG,
          }}
        >
          {commit.shortHash}
        </span>
      )}
    </div>
  );
}
