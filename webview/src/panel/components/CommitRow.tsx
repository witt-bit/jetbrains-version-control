import { Tooltip } from "../../shared/components/Tooltip";
import { usePreventSelect } from "../../shared/hooks/usePreventSelect";
import { usePanelStore } from "../../shared/store/panel-store";
import type { Commit, LaneInfo, RefInfo } from "../../shared/types/git";
import { formatCommitDate, formatFullDateTime } from "../utils/date";
import { compactRefLabel } from "../utils/refLabel";

export const ROW_HEIGHT = 28;
const COLUMN_WIDTH = 10;
const GRAPH_PADDING = 6;
const NODE_TEXT_GAP = 14;

/** Tag icon colors matching IDEA */
const REF_ICON_COLORS: Record<string, string> = {
  branch: "#59a869",
  "remote-branch": "#b07cd8",
  tag: "#e5c07b",
  HEAD: "#c75450",
};

function buildRefDisplayItems(refs: RefInfo[]): Array<{
  key: string;
  type: RefInfo["type"];
  label: string;
}> {
  const branchRef = refs.find((ref) => ref.type === "branch");
  const hasHead = refs.some((ref) => ref.type === "HEAD");
  const result: Array<{ key: string; type: RefInfo["type"]; label: string }> =
    [];

  // Collect all branch names (local and remote)
  const localBranches: string[] = [];
  const remoteBranches: string[] = [];
  const tags: string[] = [];

  for (const ref of refs) {
    if (ref.type === "HEAD") continue;
    if (ref.type === "branch") {
      // Always collect local branches for merge logic
      localBranches.push(ref.name);
      continue;
    }
    if (ref.type === "remote-branch") {
      // Skip remote HEAD pointers (e.g. origin/HEAD)
      if (ref.name.endsWith("/HEAD")) continue;
      remoteBranches.push(ref.name);
      continue;
    }
    if (ref.type === "tag") {
      tags.push(ref.name);
    }
  }

  // Build merged branch display
  const displayNames: string[] = [];
  const usedRemotes = new Set<string>();
  const usedLocals = new Set<string>();

  for (const local of localBranches) {
    // Find matching remote (e.g. "origin/prod" matches local "prod")
    const matchingRemote = remoteBranches.find((rb) => {
      const baseName = rb.includes("/")
        ? rb.substring(rb.indexOf("/") + 1)
        : rb;
      return baseName === local;
    });
    if (matchingRemote) {
      // Merge: show "origin & branchName" style
      const remote = matchingRemote.substring(0, matchingRemote.indexOf("/"));
      displayNames.push(`${remote} & ${local}`);
      usedRemotes.add(matchingRemote);
      usedLocals.add(local);
    }
  }

  // Add local branches that weren't merged (skip if HEAD covers it)
  for (const local of localBranches) {
    if (usedLocals.has(local)) continue;
    if (hasHead && branchRef?.name === local) continue; // HEAD already represents this
    displayNames.push(local);
  }

  // Add remaining remote branches not merged with local
  for (const rb of remoteBranches) {
    if (!usedRemotes.has(rb)) {
      displayNames.push(rb);
    }
  }

  // HEAD: show icon only (no text label) in row display
  if (hasHead) {
    // HEAD adds one extra icon but no text
    result.push({ key: "HEAD", type: "HEAD", label: "" });
    // Ensure the branch name is shown if not already merged with remote
    if (branchRef && !usedLocals.has(branchRef.name)) {
      displayNames.unshift(branchRef.name);
    }
  }

  // Render branch/remote tags
  for (const name of displayNames) {
    const isMerged = name.includes(" & ");
    const isRemote = name.includes("/");
    if (isMerged) {
      // Merged label like "origin & main" needs both remote + local icons
      result.push({
        key: `remote:${name}`,
        type: "remote-branch",
        label: "",
      });
      result.push({
        key: `branch:${name}`,
        type: "branch",
        label: name,
      });
    } else if (isRemote) {
      result.push({
        key: `branch:${name}`,
        type: "remote-branch",
        label: name,
      });
    } else {
      result.push({
        key: `branch:${name}`,
        type: "branch",
        label: name,
      });
    }
  }

  // Tags
  for (const tag of tags) {
    result.push({ key: `tag:${tag}`, type: "tag", label: tag });
  }

  return result;
}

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

  return (
    <div
      ref={rowRef}
      className={`selectable-row${isSelected ? " row-selected" : ""}`}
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
        paddingLeft:
          GRAPH_PADDING + (rowMaxColumn + 1) * COLUMN_WIDTH + NODE_TEXT_GAP,
        paddingRight: 8,
        color: isSelected ? "var(--selected-fg)" : "inherit",
      }}
    >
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

      {/* Author column */}
      {visibleColumns?.author !== false && (
        <span
          style={{
            flexShrink: 0,
            width: columnWidths.author,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            opacity: 0.7,
            paddingLeft: 8,
          }}
        >
          {commit.authorName}
        </span>
      )}

      {/* Date column */}
      {visibleColumns?.date !== false && (
        <Tooltip text={formatFullDateTime(commit.authorDate)}>
          <span
            style={{
              flexShrink: 0,
              width: columnWidths.date,
              textAlign: "right",
              opacity: 0.5,
              paddingLeft: 8,
              whiteSpace: "nowrap",
            }}
          >
            {formatCommitDate(commit.authorDate)}
          </span>
        </Tooltip>
      )}

      {/* Hash column */}
      {visibleColumns?.hash !== false && (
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
          }}
        >
          {commit.shortHash}
        </span>
      )}
    </div>
  );
}
