import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  bridge,
  bridgeWithProgress,
  reportActionError,
  runMenuAction,
} from "../../shared/bridge";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import {
  IconChevronDown,
  IconChevronRight,
  IconTreeBranch,
  IconTreeCurrentBranch,
  IconTreeTag,
} from "../../shared/components/icons";
import { Tooltip } from "../../shared/components/Tooltip";
import { useListKeyboardNavigation } from "../../shared/hooks/useListKeyboardNavigation";
import { useModifierClickSelection } from "../../shared/hooks/useModifierClickSelection";
import { usePreventSelect } from "../../shared/hooks/usePreventSelect";
import { t } from "../../shared/i18n";
import { usePanelStore } from "../../shared/store/panel-store";
import type { BranchInfo, TagInfo } from "../../shared/types/git";
import { BranchSidebar as BranchSidebarComponent } from "./BranchSidebar";
import {
  type CheckoutConflictChoice,
  CheckoutConflictDialog,
  type CheckoutResult,
} from "./CheckoutConflictDialog";
import { CreateBranchDialog } from "./CreateBranchDialog";
import { HeadContextMenu } from "./HeadContextMenu";
import { PushDialog } from "./PushDialog";
import { RemoteFolderContextMenu } from "./RemoteFolderContextMenu";
import { DefineRemoteDialog, RemoteManagerDialog } from "./RemoteManagerDialog";
import { TagContextMenu } from "./TagContextMenu";
import { WorktreeConflictDialog } from "./WorktreeConflictDialog";

// ---------------------------------------------------------------------------
// Inline SVG Icons (stroke-based, IDEA style)
// ---------------------------------------------------------------------------

function IconFolder({ style }: { style?: React.CSSProperties }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ verticalAlign: "middle", ...style }}
    >
      <path
        d="M8.10584 4.34613L8.25344 4.5H8.46667H13C13.8284 4.5 14.5 5.17157 14.5 6V12.1333C14.5 12.9529 13.932 13.5 13.3667 13.5H2.63333C2.06804 13.5 1.5 12.9529 1.5 12.1333V3.86667C1.5 3.04707 2.06804 2.5 2.63333 2.5H6.1217C6.25792 2.5 6.38824 2.55557 6.48253 2.65387L8.10584 4.34613Z"
        fill="currentColor"
        fillOpacity={0.15}
        stroke="currentColor"
      />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Tree data structure
// ---------------------------------------------------------------------------

interface TreeNode {
  name: string; // segment name, e.g. "feature"
  fullPath: string; // full joined path, e.g. "feature/auth"
  children: TreeNode[];
  branch?: BranchInfo; // only on leaf nodes
  tag?: TagInfo; // only on leaf nodes (for tag trees)
  isLeaf: boolean;
}

function buildTree(
  items: { segments: string[]; branch?: BranchInfo; tag?: TagInfo }[],
): TreeNode[] {
  const roots: TreeNode[] = [];

  for (const item of items) {
    const { segments } = item;
    let siblings = roots;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const isLast = i === segments.length - 1;
      const fullPath = segments.slice(0, i + 1).join("/");

      let existing = siblings.find(
        (n) => n.name === seg && n.isLeaf === isLast,
      );
      // For intermediate nodes, match any non-leaf with the same name
      if (!existing && !isLast) {
        existing = siblings.find((n) => n.name === seg && !n.isLeaf);
      }

      if (existing) {
        siblings = existing.children;
      } else {
        const node: TreeNode = {
          name: seg,
          fullPath,
          children: [],
          isLeaf: isLast,
          branch: isLast ? item.branch : undefined,
          tag: isLast ? item.tag : undefined,
        };
        siblings.push(node);
        siblings = node.children;
      }
    }
  }

  sortTreeNodes(roots);
  return roots;
}

function containsCurrentBranch(node: TreeNode): boolean {
  if (node.isLeaf) {
    return !!node.branch?.isCurrent;
  }
  return node.children.some(containsCurrentBranch);
}

function countLeaves(node: TreeNode): number {
  if (node.isLeaf) return 1;
  return node.children.reduce((sum, child) => sum + countLeaves(child), 0);
}

function sortTreeNodes(nodes: TreeNode[]): void {
  nodes.sort((a, b) => {
    // Current branch (or folder containing it) always comes first.
    const aCurrent = a.isLeaf
      ? !!a.branch?.isCurrent
      : containsCurrentBranch(a);
    const bCurrent = b.isLeaf
      ? !!b.branch?.isCurrent
      : containsCurrentBranch(b);
    if (aCurrent !== bCurrent) {
      return aCurrent ? -1 : 1;
    }
    // Folders first, leaves after.
    if (a.isLeaf !== b.isLeaf) {
      return a.isLeaf ? 1 : -1;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });

  for (const node of nodes) {
    if (!node.isLeaf && node.children.length > 0) {
      sortTreeNodes(node.children);
    }
  }
}

function branchesToTree(branches: BranchInfo[]): TreeNode[] {
  return buildTree(
    branches.map((b) => ({
      segments: b.name.split("/"),
      branch: b,
    })),
  );
}

function branchesToFlatTree(branches: BranchInfo[]): TreeNode[] {
  const nodes: TreeNode[] = branches.map((b) => ({
    name: b.name,
    fullPath: b.name,
    children: [],
    branch: b,
    isLeaf: true,
  }));
  // Sort: current branch first, then alphabetical
  nodes.sort((a, b) => {
    const aCurrent = !!a.branch?.isCurrent;
    const bCurrent = !!b.branch?.isCurrent;
    if (aCurrent !== bCurrent) return aCurrent ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  return nodes;
}

function tagsToTree(tags: TagInfo[]): TreeNode[] {
  return buildTree(
    tags.map((t) => ({
      segments: t.name.split("/"),
      tag: t,
    })),
  );
}

function tagsToFlatTree(tags: TagInfo[]): TreeNode[] {
  return tags.map((t) => ({
    name: t.name,
    fullPath: t.name,
    children: [],
    tag: t,
    isLeaf: true,
  }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function collectVisibleLeaves(
  nodes: TreeNode[],
  collapsed: Record<string, boolean>,
  groupPrefix: string,
): string[] {
  const result: string[] = [];
  for (const node of nodes) {
    if (node.isLeaf && (node.branch || node.tag)) {
      result.push(node.branch ? node.branch.name : (node.tag?.name ?? ""));
    } else {
      const collapseKey = `${groupPrefix}:${node.fullPath}`;
      if (!collapsed[collapseKey]) {
        result.push(
          ...collectVisibleLeaves(node.children, collapsed, groupPrefix),
        );
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

export function BranchTree({
  onTogglePanel,
}: {
  headerAction?: React.ReactNode;
  onTogglePanel?: () => void;
} = {}) {
  const branches = usePanelStore((s) => s.branches);
  const tags = usePanelStore((s) => s.tags);
  const commits = usePanelStore((s) => s.commits);
  const currentBranch = usePanelStore((s) => s.currentBranch);
  const filter = usePanelStore((s) => s.filter);
  const setFilter = usePanelStore((s) => s.setFilter);
  const selectedBranches = usePanelStore((s) => s.selectedBranches);
  const selectBranch = usePanelStore((s) => s.selectBranch);
  const clearAllSelections = usePanelStore((s) => s.clearAllSelections);
  const selectedTags = usePanelStore((s) => s.selectedTags);
  const selectTag = usePanelStore((s) => s.selectTag);
  const branchGroupByDirectory = usePanelStore((s) => s.branchGroupByDirectory);
  const tagsSectionVisible = usePanelStore((s) => s.tagsSectionVisible);

  const containerRef = usePreventSelect();

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const currentBranchRowSelected = usePanelStore(
    (s) => s.currentBranchRowSelected,
  );
  const setCurrentBranchRowSelected = usePanelStore(
    (s) => s.setCurrentBranchRowSelected,
  );
  const [searchQuery, setSearchQuery] = useState("");

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    branch: BranchInfo;
  } | null>(null);

  // Tag context menu state
  const [tagContextMenu, setTagContextMenu] = useState<{
    x: number;
    y: number;
    tag: TagInfo;
  } | null>(null);

  // HEAD context menu state
  const [headContextMenu, setHeadContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);

  // Remote context menu state
  const [remoteContextMenu, setRemoteContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const remoteMenuRef = useRef<HTMLDivElement>(null);

  // Remote manager dialog state
  const [remoteManagerDialog, setRemoteManagerDialog] = useState(false);

  // Remote folder (e.g. "origin") context menu state
  const [remoteFolderMenu, setRemoteFolderMenu] = useState<{
    x: number;
    y: number;
    remoteName: string;
  } | null>(null);

  // Define Remote dialog for editing an existing remote
  const [editRemoteDialog, setEditRemoteDialog] = useState<{
    name: string;
    url: string;
  } | null>(null);

  // Remove Remote confirmation dialog
  const [removeRemoteDialog, setRemoveRemoteDialog] = useState<{
    name: string;
    url: string;
  } | null>(null);
  const remoteSectionSelected = usePanelStore((s) => s.remoteSectionSelected);
  const setRemoteSectionSelected = usePanelStore(
    (s) => s.setRemoteSectionSelected,
  );
  const selectedRemoteFolder = usePanelStore((s) => s.selectedRemoteFolder);
  const setSelectedRemoteFolder = usePanelStore(
    (s) => s.setSelectedRemoteFolder,
  );

  // Create branch dialog state
  const [createBranchDialog, setCreateBranchDialog] = useState<{
    startPoint: string;
    defaultName: string;
  } | null>(null);

  // Push dialog state
  const [pushDialog, setPushDialog] = useState<{
    branchName: string;
  } | null>(null);

  // Shown when git refuses a checkout because of local changes (Smart/Force)
  const [checkoutConflict, setCheckoutConflict] = useState<string | null>(null);

  // Shown when the branch is already checked out in another worktree
  const [worktreeConflict, setWorktreeConflict] = useState<{
    branchName: string;
    worktreePath: string;
  } | null>(null);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, branch: BranchInfo) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, branch });
    },
    [],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const handleTagContextMenu = useCallback(
    (e: React.MouseEvent, tag: TagInfo) => {
      e.preventDefault();
      e.stopPropagation();
      // If the right-clicked tag is not in the current selection,
      // select just this tag so the menu shows the full option set.
      // If it's already in a multi-selection, the menu shows Delete only.
      if (!selectedTags.includes(tag.name)) {
        selectTag(tag.name, "single", []);
      }
      setTagContextMenu({ x: e.clientX, y: e.clientY, tag });
    },
    [selectedTags, selectTag],
  );

  const closeTagContextMenu = useCallback(() => {
    setTagContextMenu(null);
  }, []);

  const handleHeadContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setHeadContextMenu({ x: e.clientX, y: e.clientY });
  }, []);

  const closeHeadContextMenu = useCallback(() => {
    setHeadContextMenu(null);
  }, []);

  const handleRemoteSectionContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setRemoteSectionSelected(true);
      setRemoteContextMenu({ x: e.clientX, y: e.clientY });
    },
    [setRemoteSectionSelected],
  );

  const handleRemoteFolderContextMenu = useCallback(
    (e: React.MouseEvent, remoteName: string) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedRemoteFolder(remoteName);
      setRemoteFolderMenu({ x: e.clientX, y: e.clientY, remoteName });
    },
    [setSelectedRemoteFolder],
  );

  const closeRemoteFolderMenu = useCallback(() => {
    setRemoteFolderMenu(null);
  }, []);

  const handleEditRemote = useCallback((name: string, url: string) => {
    setRemoteFolderMenu(null);
    setEditRemoteDialog({ name, url });
  }, []);

  const handleRemoveRemote = useCallback((name: string, url: string) => {
    setRemoteFolderMenu(null);
    setRemoveRemoteDialog({ name, url });
  }, []);

  const confirmRemoveRemote = useCallback(async () => {
    const target = removeRemoteDialog;
    setRemoveRemoteDialog(null);
    if (!target) return;
    try {
      await bridge.request("removeRemote", { name: target.name });
    } catch (err) {
      await reportActionError(t("panel.remoteMenu.removeFailed"), err);
    }
  }, [removeRemoteDialog]);

  const submitEditRemote = useCallback(
    async (name: string, url: string, fetchRemote: boolean) => {
      const old = editRemoteDialog;
      setEditRemoteDialog(null);
      if (!old) return;
      try {
        if (name !== old.name) {
          await bridge.request("renameRemote", {
            oldName: old.name,
            newName: name,
          });
        }
        if (url !== old.url) {
          await bridge.request("setRemoteUrl", { name, url });
        }
        if (fetchRemote) {
          await bridge.request("fetchAll");
        }
      } catch (err) {
        await reportActionError(t("panel.action.editRemote"), err);
      }
    },
    [editRemoteDialog],
  );

  useEffect(() => {
    if (!remoteContextMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      const menu = remoteMenuRef.current;
      if (menu && !menu.contains(e.target as Node)) {
        setRemoteContextMenu(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside, true);
    return () =>
      document.removeEventListener("mousedown", handleClickOutside, true);
  }, [remoteContextMenu]);

  // Listen for expand-all / collapse-all events from sidebar
  useEffect(() => {
    const handleExpandAll = () => {
      setCollapsed({});
    };
    const handleCollapseAll = () => {
      setCollapsed((prev) => ({
        ...prev,
        local: true,
        remote: true,
        tags: true,
      }));
    };
    window.addEventListener("branch-tree-expand-all", handleExpandAll);
    window.addEventListener("branch-tree-collapse-all", handleCollapseAll);
    return () => {
      window.removeEventListener("branch-tree-expand-all", handleExpandAll);
      window.removeEventListener("branch-tree-collapse-all", handleCollapseAll);
    };
  }, []);

  const toggle = (key: string) => {
    setCurrentBranchRowSelected(false);
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const localBranches = branches.filter(
    (b) =>
      !b.isRemote &&
      (!searchQuery ||
        b.name.toLowerCase().includes(searchQuery.toLowerCase())),
  );
  const remoteBranches = branches.filter(
    (b) =>
      b.isRemote &&
      (!searchQuery ||
        b.name.toLowerCase().includes(searchQuery.toLowerCase())),
  );

  const headBranch = localBranches.find((b) => b.isCurrent);
  const headCommit = commits.find((c) => c.refs.some((r) => r.type === "HEAD"));

  const localTreeRaw = branchGroupByDirectory
    ? branchesToTree(localBranches)
    : branchesToFlatTree(localBranches);
  // Move the current branch (or folder containing it) to the top
  const localTree = (() => {
    const idx = localTreeRaw.findIndex((node) =>
      node.isLeaf ? node.branch?.isCurrent : containsCurrentBranch(node),
    );
    if (idx > 0) {
      const [current] = localTreeRaw.splice(idx, 1);
      localTreeRaw.unshift(current);
    }
    return localTreeRaw;
  })();
  const remoteTree = branchGroupByDirectory
    ? branchesToTree(remoteBranches)
    : branchesToFlatTree(remoteBranches);
  const filteredTags = tags.filter(
    (t) =>
      !searchQuery || t.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );
  const tagTree = branchGroupByDirectory
    ? tagsToTree(filteredTags)
    : tagsToFlatTree(filteredTags);

  const allVisibleBranches = useMemo(
    () => [
      ...(!collapsed.local
        ? collectVisibleLeaves(localTree, collapsed, "local")
        : []),
      ...(!collapsed.remote
        ? collectVisibleLeaves(remoteTree, collapsed, "remote")
        : []),
    ],
    [collapsed, localTree, remoteTree],
  );

  const allVisibleTags = useMemo(
    () =>
      !collapsed.tags ? collectVisibleLeaves(tagTree, collapsed, "tags") : [],
    [collapsed, tagTree],
  );

  const handleClick = useModifierClickSelection<string>(
    (branchName, mode) => {
      selectBranch(branchName, mode, allVisibleBranches);
    },
    () => setCurrentBranchRowSelected(false),
  );

  const handleBranchDoubleClick = (name: string) => {
    setCurrentBranchRowSelected(false);
    if (filter.branch === name) {
      setFilter({ branch: "" });
    } else {
      setFilter({ branch: name });
    }
  };

  const handleTagClick = useModifierClickSelection<string>(
    (tagName, mode) => {
      selectTag(tagName, mode, allVisibleTags);
    },
    () => setCurrentBranchRowSelected(false),
  );

  // Shared keyboard navigation — same hook used by files and commits.
  const handleBranchKeyDown = useListKeyboardNavigation<string>(
    allVisibleBranches,
    () => selectedBranches,
    () => usePanelStore.getState().lastSelectedBranch,
    (branch, mode) => selectBranch(branch, mode, allVisibleBranches),
  );

  const handleTagKeyDown = useListKeyboardNavigation<string>(
    allVisibleTags,
    () => selectedTags,
    () => usePanelStore.getState().lastSelectedTag,
    (tag, mode) => selectTag(tag, mode, allVisibleTags),
  );

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
      }}
    >
      <BranchSidebarComponent
        onTogglePanel={onTogglePanel}
        onNewBranch={() =>
          setCreateBranchDialog({ startPoint: "HEAD", defaultName: "" })
        }
      />
      <div
        ref={containerRef}
        style={{
          flex: 1,
          height: "100%",
          overflow: "auto",
        }}
      >
        <div
          style={{
            padding: "4px 8px",
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          <div
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              flex: 1,
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              style={{
                position: "absolute",
                left: 7,
                opacity: 0.5,
                pointerEvents: "none",
              }}
            >
              <circle cx="7" cy="7" r="4.5" />
              <line x1="10.5" y1="10.5" x2="14" y2="14" />
            </svg>
            <input
              type="text"
              placeholder={t("panel.tree.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: "100%",
                padding: "4px 24px",
                fontSize: "12px",
                border: "1px solid var(--vscode-input-border, #c4c4c4)",
                background: "var(--vscode-input-background, #1e1e1e)",
                color: "var(--vscode-input-foreground, #ccc)",
                borderRadius: 3,
                outline: "none",
                boxSizing: "border-box",
              }}
              onFocus={(e) => {
                (e.target as HTMLElement).style.borderColor = "#3574f0";
              }}
              onBlur={(e) => {
                (e.target as HTMLElement).style.borderColor =
                  "var(--vscode-input-border, #3c3c3c)";
              }}
              onMouseEnter={(e) => {
                (e.target as HTMLElement).style.borderColor = "#3574f0";
              }}
              onMouseLeave={(e) => {
                if (document.activeElement !== e.target) {
                  (e.target as HTMLElement).style.borderColor =
                    "var(--vscode-input-border, #3c3c3c)";
                }
              }}
            />
            {searchQuery && (
              <div
                onClick={() => setSearchQuery("")}
                style={{
                  position: "absolute",
                  right: 4,
                  cursor: "pointer",
                  opacity: 0.6,
                  display: "flex",
                  alignItems: "center",
                  padding: 2,
                  borderRadius: 3,
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.opacity = "1";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.opacity = "0.6";
                }}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path d="M8 8.707l3.646 3.647.708-.707L8.707 8l3.647-3.646-.707-.708L8 7.293 4.354 3.646l-.707.708L7.293 8l-3.646 3.646.707.708L8 8.707z" />
                </svg>
              </div>
            )}
          </div>
        </div>

        {/* HEAD – unified "Current Branch" entry */}
        {(headBranch || headCommit) && (
          <div
            className={`selectable-row${currentBranchRowSelected ? " row-selected" : ""}`}
            onClick={() => {
              // Order matters: clearAllSelections() also resets HEAD.
              clearAllSelections();
              setCurrentBranchRowSelected(true);
            }}
            onDoubleClick={() => {
              if (headBranch) {
                handleBranchDoubleClick(headBranch.name);
              }
            }}
            onContextMenu={handleHeadContextMenu}
            style={{
              padding: "4px 8px 4px 20px",
              cursor: "pointer",
              fontWeight: 600,
              color: currentBranchRowSelected
                ? "var(--selected-fg)"
                : "var(--description-fg)",
            }}
          >
            {t("panel.tree.headCurrentBranch")}
          </div>
        )}

        {/* Local */}
        <GroupSection
          title={t("panel.tree.local")}
          collapsed={collapsed.local}
          onToggle={() => toggle("local")}
        >
          <div
            className="branch-list"
            tabIndex={0}
            onKeyDown={handleBranchKeyDown}
          >
            {localTree.map((node) => (
              <TreeNodeView
                key={node.fullPath}
                node={node}
                depth={0}
                groupPrefix="local"
                currentBranch={currentBranch}
                selectedBranches={selectedBranches}
                filteredBranch={filter.branch}
                onBranchClick={handleClick}
                onBranchDoubleClick={handleBranchDoubleClick}
                onBranchContextMenu={handleContextMenu}
                collapsed={collapsed}
                onToggle={toggle}
              />
            ))}
          </div>
        </GroupSection>

        {/* Remote */}
        <div>
          <div
            className={`selectable-row${remoteSectionSelected ? " row-selected" : ""}`}
            onClick={() => setRemoteSectionSelected(true)}
            onDoubleClick={() => toggle("remote")}
            onContextMenu={handleRemoteSectionContextMenu}
            style={{
              padding: "4px 8px",
              cursor: "pointer",
              userSelect: "none",
              fontWeight: 500,
              display: "flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            {collapsed.remote ? <IconChevronRight /> : <IconChevronDown />}
            <span style={{ cursor: "pointer" }}>{t("panel.tree.remote")}</span>
          </div>
          {!collapsed.remote && (
            <div
              className="branch-list"
              tabIndex={0}
              onKeyDown={handleBranchKeyDown}
            >
              {remoteTree.map((node) => (
                <TreeNodeView
                  key={node.fullPath}
                  node={node}
                  depth={0}
                  groupPrefix="remote"
                  currentBranch={currentBranch}
                  selectedBranches={selectedBranches}
                  filteredBranch={filter.branch}
                  onBranchClick={handleClick}
                  onBranchDoubleClick={handleBranchDoubleClick}
                  onBranchContextMenu={handleContextMenu}
                  onDirContextMenu={handleRemoteFolderContextMenu}
                  onDirSelect={setSelectedRemoteFolder}
                  selectedRemoteFolder={selectedRemoteFolder}
                  collapsed={collapsed}
                  onToggle={toggle}
                />
              ))}
            </div>
          )}
        </div>

        {/* Tags */}
        {tagsSectionVisible && (
          <GroupSection
            title={t("panel.tree.tags")}
            collapsed={collapsed.tags}
            onToggle={() => toggle("tags")}
          >
            <div className="tag-list" tabIndex={0} onKeyDown={handleTagKeyDown}>
              {tagTree.map((node) => (
                <TagTreeNodeView
                  key={node.fullPath}
                  node={node}
                  depth={0}
                  groupPrefix="tags"
                  collapsed={collapsed}
                  onToggle={toggle}
                  selectedTags={selectedTags}
                  onTagClick={handleTagClick}
                  onTagContextMenu={handleTagContextMenu}
                />
              ))}
            </div>
          </GroupSection>
        )}

        {/* HEAD Context Menu */}
        {headContextMenu &&
          headBranch &&
          createPortal(
            <HeadContextMenu
              x={headContextMenu.x}
              y={headContextMenu.y}
              branch={headBranch}
              onClose={closeHeadContextMenu}
              onCreateBranch={(startPoint, defaultName) => {
                closeHeadContextMenu();
                setCreateBranchDialog({ startPoint, defaultName });
              }}
              onPush={(branchName) => {
                closeHeadContextMenu();
                setPushDialog({ branchName });
              }}
            />,
            document.body,
          )}

        {/* Tag Context Menu */}
        {tagContextMenu &&
          createPortal(
            <TagContextMenu
              x={tagContextMenu.x}
              y={tagContextMenu.y}
              tag={tagContextMenu.tag}
              selectedTags={selectedTags}
              onClose={closeTagContextMenu}
            />,
            document.body,
          )}

        {/* Context Menu */}
        {contextMenu &&
          createPortal(
            <BranchContextMenu
              x={contextMenu.x}
              y={contextMenu.y}
              branch={contextMenu.branch}
              currentBranch={currentBranch}
              onClose={closeContextMenu}
              onCreateBranch={(startPoint, defaultName) => {
                closeContextMenu();
                setCreateBranchDialog({ startPoint, defaultName });
              }}
              onPush={(branchName) => {
                closeContextMenu();
                setPushDialog({ branchName });
              }}
              onCheckoutConflict={(branchName) =>
                setCheckoutConflict(branchName)
              }
              onWorktreeConflict={(branchName, worktreePath) =>
                setWorktreeConflict({ branchName, worktreePath })
              }
            />,
            document.body,
          )}

        {/* Checkout conflict (Smart / Force) dialog */}
        {worktreeConflict &&
          createPortal(
            <WorktreeConflictDialog
              branchName={worktreeConflict.branchName}
              worktreePath={worktreeConflict.worktreePath}
              onClose={() => setWorktreeConflict(null)}
              onOpenWorktree={async (worktreePath) => {
                setWorktreeConflict(null);
                try {
                  await bridge.request("openWorktree", {
                    path: worktreePath,
                  });
                } catch (err) {
                  await reportActionError(
                    t("checkout.worktreeConflict.open"),
                    err,
                  );
                }
              }}
            />,
            document.body,
          )}

        {/* Checkout conflict (Smart / Force) dialog */}
        {checkoutConflict &&
          createPortal(
            <CheckoutConflictDialog
              branchName={checkoutConflict}
              onClose={() => setCheckoutConflict(null)}
              onChoose={async (choice: CheckoutConflictChoice) => {
                const branchName = checkoutConflict;
                setCheckoutConflict(null);
                try {
                  await bridgeWithProgress("checkoutResolveLocalChanges", {
                    branchName,
                    mode: choice,
                  });
                } catch (err) {
                  await reportActionError(t("panel.menu.checkout"), err);
                }
              }}
            />,
            document.body,
          )}

        {/* Create Branch Dialog */}
        {createBranchDialog &&
          createPortal(
            <CreateBranchDialog
              title={t("panel.tree.createBranchFrom", {
                point: createBranchDialog.startPoint,
              })}
              defaultName={createBranchDialog.defaultName}
              placeholder={t("panel.placeholderBranchName")}
              onClose={() => setCreateBranchDialog(null)}
              onConfirm={async ({ branchName, checkout, force }) => {
                try {
                  await bridge.request("createBranch", {
                    newBranchName: branchName,
                    startPoint: createBranchDialog.startPoint,
                    checkout,
                    force,
                  });
                  setCreateBranchDialog(null);
                  return undefined;
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  // Extract the useful part from git error
                  const match = msg.match(/fatal:\s*(.+)/);
                  return match
                    ? match[1]
                    : t("panel.list.branchExistsHint", { branch: branchName });
                }
              }}
            />,
            document.body,
          )}

        {/* Remote Context Menu */}
        {remoteContextMenu &&
          createPortal(
            <div
              ref={remoteMenuRef}
              style={{
                position: "fixed",
                top: remoteContextMenu.y,
                left: remoteContextMenu.x,
                zIndex: 9999,
                background: "var(--vscode-menu-background, #1e1e1e)",
                border: "1px solid var(--vscode-menu-border, #454545)",
                borderRadius: 4,
                padding: "4px 0",
                minWidth: 160,
                boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
              }}
            >
              <div
                onClick={() => {
                  setRemoteContextMenu(null);
                  setRemoteManagerDialog(true);
                }}
                style={{
                  padding: "6px 16px",
                  cursor: "pointer",
                  color: "var(--vscode-menu-foreground, #ccc)",
                  fontSize: "13px",
                  whiteSpace: "nowrap",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.background =
                    "var(--vscode-list-hoverBackground, #2a2d2e)";
                  (e.currentTarget as HTMLElement).style.color =
                    "var(--vscode-menu-selectionForeground, #fff)";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.background =
                    "transparent";
                  (e.currentTarget as HTMLElement).style.color =
                    "var(--vscode-menu-foreground, #ccc)";
                }}
              >
                {t("panel.remotes.manage")}
              </div>
            </div>,
            document.body,
          )}

        {/* Remote Manager Dialog */}
        {remoteManagerDialog &&
          createPortal(
            <RemoteManagerDialog
              onClose={() => setRemoteManagerDialog(false)}
            />,
            document.body,
          )}

        {/* Remote folder context menu (Edit / Remove Remote) */}
        {remoteFolderMenu &&
          createPortal(
            <RemoteFolderContextMenu
              x={remoteFolderMenu.x}
              y={remoteFolderMenu.y}
              remoteName={remoteFolderMenu.remoteName}
              onClose={closeRemoteFolderMenu}
              onEdit={handleEditRemote}
              onRemove={handleRemoveRemote}
            />,
            document.body,
          )}

        {/* Edit Remote dialog — reuses the Define Remote dialog */}
        {editRemoteDialog &&
          createPortal(
            <DefineRemoteDialog
              mode="edit"
              initialName={editRemoteDialog.name}
              initialUrl={editRemoteDialog.url}
              onCancel={() => setEditRemoteDialog(null)}
              onSubmit={(name, url, fetchRemote) => {
                void submitEditRemote(name, url, fetchRemote);
              }}
            />,
            document.body,
          )}

        {/* Remove Remote confirmation */}
        {removeRemoteDialog &&
          createPortal(
            <ConfirmDialog
              title={t("panel.remotes.removeTitle")}
              message={t("panel.remotes.removeConfirm", {
                name: removeRemoteDialog.name,
                url: removeRemoteDialog.url,
              })}
              confirmLabel={t("common.yes")}
              cancelLabel={t("common.no")}
              onConfirm={() => {
                void confirmRemoveRemote();
              }}
              onCancel={() => setRemoveRemoteDialog(null)}
            />,
            document.body,
          )}

        {/* Push Dialog */}
        {pushDialog &&
          createPortal(
            <PushDialog
              branchName={pushDialog.branchName}
              onClose={() => setPushDialog(null)}
              onPush={async (force) => {
                setPushDialog(null);
                try {
                  await bridgeWithProgress("pushBranch", {
                    branchName: pushDialog.branchName,
                    force,
                  });
                } catch (err) {
                  await reportActionError(t("panel.menu.push"), err);
                }
              }}
            />,
            document.body,
          )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TreeNodeView – recursive renderer for branch nodes
// ---------------------------------------------------------------------------

function TreeNodeView({
  node,
  depth,
  groupPrefix,
  currentBranch,
  selectedBranches,
  filteredBranch,
  onBranchClick,
  onBranchDoubleClick,
  onBranchContextMenu,
  onDirContextMenu,
  onDirSelect,
  selectedRemoteFolder,
  collapsed,
  onToggle,
}: {
  node: TreeNode;
  depth: number;
  groupPrefix: string;
  currentBranch: string;
  selectedBranches: string[];
  filteredBranch: string;
  onBranchClick: (e: React.MouseEvent, name: string) => void;
  onBranchDoubleClick: (name: string) => void;
  onBranchContextMenu: (e: React.MouseEvent, branch: BranchInfo) => void;
  /** Right-click on a directory node — used for remote folders (origin, …). */
  onDirContextMenu?: (e: React.MouseEvent, dirName: string) => void;
  /** Click on a remote folder row selects it (not just right-click). */
  onDirSelect?: (dirName: string) => void;
  /** Name of the currently selected remote folder row, if any. */
  selectedRemoteFolder?: string | null;
  collapsed: Record<string, boolean>;
  onToggle: (key: string) => void;
}) {
  const collapseKey = `${groupPrefix}:${node.fullPath}`;

  const branch = node.branch;
  if (node.isLeaf && branch) {
    const isCurrent = branch.name === currentBranch;
    return (
      <BranchItem
        icon={
          isCurrent ? (
            <IconTreeCurrentBranch style={{ color: "#d4a017" }} />
          ) : (
            <IconTreeBranch
              style={{
                color: "var(--description-fg)",
              }}
            />
          )
        }
        name={node.name}
        isCurrent={isCurrent}
        isSelected={selectedBranches.includes(branch.name)}
        isFiltered={filteredBranch === branch.name}
        onClick={(e) => onBranchClick(e, branch.name)}
        onDoubleClick={() => onBranchDoubleClick(branch.name)}
        onContextMenu={(e) => onBranchContextMenu(e, branch)}
        depth={depth}
        ahead={branch.ahead}
        behind={branch.behind}
      />
    );
  }

  // Directory node
  const isCollapsed = collapsed[collapseKey] ?? false;
  const leafCount = countLeaves(node);
  // A remote root folder (e.g. "origin") behaves like the Remote section
  // header: single click selects, double click expands/collapses.
  const isRemoteRootDir = groupPrefix === "remote" && depth === 0;
  const isDirSelected = isRemoteRootDir && selectedRemoteFolder === node.name;

  return (
    <div>
      <div
        className={
          isDirSelected
            ? "selectable-row branch-folder-row row-selected"
            : "selectable-row branch-folder-row"
        }
        title={node.fullPath}
        onClick={() => {
          if (isRemoteRootDir) {
            onDirSelect?.(node.name);
          } else {
            onToggle(collapseKey);
          }
        }}
        onDoubleClick={
          isRemoteRootDir ? () => onToggle(collapseKey) : undefined
        }
        onContextMenu={
          onDirContextMenu
            ? (e) => {
                if (groupPrefix === "remote" && depth === 0) {
                  onDirContextMenu(e, node.name);
                }
              }
            : undefined
        }
        style={{
          padding: `4px 8px 4px ${20 + depth * 12}px`,
          cursor: "pointer",
          userSelect: "none",
          display: "flex",
          alignItems: "center",
          gap: 2,
          color: "var(--description-fg)",
          borderRadius: 3,
          margin: "0 4px",
        }}
      >
        {isCollapsed ? <IconChevronRight /> : <IconChevronDown />}
        <IconFolder />
        <span
          style={{
            marginLeft: 2,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {node.name}
        </span>
        <span
          style={{
            marginLeft: "auto",
            paddingLeft: 6,
            flexShrink: 0,
            fontSize: "0.85em",
            opacity: 0.55,
          }}
        >
          {leafCount}
        </span>
      </div>
      {!isCollapsed &&
        node.children.map((child) => (
          <TreeNodeView
            key={child.fullPath}
            node={child}
            depth={depth + 1}
            groupPrefix={groupPrefix}
            currentBranch={currentBranch}
            selectedBranches={selectedBranches}
            filteredBranch={filteredBranch}
            onBranchClick={onBranchClick}
            onBranchDoubleClick={onBranchDoubleClick}
            onBranchContextMenu={onBranchContextMenu}
            onDirContextMenu={onDirContextMenu}
            onDirSelect={onDirSelect}
            selectedRemoteFolder={selectedRemoteFolder}
            collapsed={collapsed}
            onToggle={onToggle}
          />
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TagTreeNodeView – recursive renderer for tag nodes
// ---------------------------------------------------------------------------

function TagTreeNodeView({
  node,
  depth,
  groupPrefix,
  collapsed,
  onToggle,
  selectedTags,
  onTagClick,
  onTagContextMenu,
}: {
  node: TreeNode;
  depth: number;
  groupPrefix: string;
  collapsed: Record<string, boolean>;
  onToggle: (key: string) => void;
  selectedTags: string[];
  onTagClick: (e: React.MouseEvent, name: string) => void;
  onTagContextMenu: (e: React.MouseEvent, tag: TagInfo) => void;
}) {
  const collapseKey = `${groupPrefix}:${node.fullPath}`;

  if (node.isLeaf) {
    const isSelected = selectedTags.includes(node.name);
    return (
      <div
        className={`selectable-row${isSelected ? " row-selected" : ""}`}
        tabIndex={0}
        onClick={(e) => onTagClick(e, node.name)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onTagContextMenu(e, {
            name: node.name,
            hash: "",
            isAnnotated: false,
          });
        }}
        style={{
          padding: `4px 8px 4px ${20 + depth * 12}px`,
          cursor: "pointer",
          userSelect: "none",
          color: isSelected ? "var(--selected-fg)" : "var(--description-fg)",
          display: "flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        <IconTreeTag
          style={{
            color: isSelected ? "var(--selected-fg)" : "var(--description-fg)",
          }}
        />
        {node.name}
      </div>
    );
  }

  const isCollapsed = collapsed[collapseKey] ?? false;
  const leafCount = countLeaves(node);

  return (
    <div>
      <div
        className="selectable-row branch-folder-row"
        title={node.fullPath}
        onClick={() => onToggle(collapseKey)}
        style={{
          padding: `4px 8px 4px ${20 + depth * 12}px`,
          cursor: "pointer",
          userSelect: "none",
          display: "flex",
          alignItems: "center",
          gap: 2,
          color: "var(--description-fg)",
          borderRadius: 3,
          margin: "0 4px",
        }}
      >
        {isCollapsed ? <IconChevronRight /> : <IconChevronDown />}
        <IconFolder />
        <span
          style={{
            marginLeft: 2,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {node.name}
        </span>
        <span
          style={{
            marginLeft: "auto",
            paddingLeft: 6,
            flexShrink: 0,
            fontSize: "0.85em",
            opacity: 0.55,
          }}
        >
          {leafCount}
        </span>
      </div>
      {!isCollapsed &&
        node.children.map((child) => (
          <TagTreeNodeView
            key={child.fullPath}
            node={child}
            depth={depth + 1}
            groupPrefix={groupPrefix}
            collapsed={collapsed}
            onToggle={onToggle}
            selectedTags={selectedTags}
            onTagClick={onTagClick}
            onTagContextMenu={onTagContextMenu}
          />
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared sub-components
// ---------------------------------------------------------------------------

function GroupSection({
  title,
  collapsed,
  onToggle,
  children,
  onContextMenu,
}: {
  title: string;
  collapsed?: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  return (
    <div>
      <div
        onClick={onToggle}
        onContextMenu={onContextMenu}
        style={{
          padding: "4px 8px",
          cursor: "pointer",
          userSelect: "none",
          opacity: 0.8,
          fontWeight: 500,
          display: "flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        {collapsed ? <IconChevronRight /> : <IconChevronDown />} {title}
      </div>
      {!collapsed && children}
    </div>
  );
}

function BranchItem({
  icon,
  name,
  isCurrent,
  isSelected,
  isFiltered,
  onClick,
  onDoubleClick,
  onContextMenu,
  depth,
  ahead = 0,
  behind = 0,
}: {
  icon: React.ReactNode;
  name: string;
  isCurrent: boolean;
  isSelected: boolean;
  isFiltered: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  depth: number;
  ahead?: number;
  behind?: number;
}) {
  return (
    <div
      className={`selectable-row${isSelected ? " row-selected" : ""}${isCurrent && !isSelected ? " row-current" : ""}`}
      tabIndex={0}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      style={{
        padding: `4px 8px 4px ${20 + depth * 12 + 16}px`,
        fontWeight: isCurrent || isFiltered ? 600 : 400,
        userSelect: "none",
        color: isSelected ? "var(--selected-fg)" : "inherit",
        outline: isFiltered ? "1px solid var(--focus-border, #3574f0)" : "none",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
    >
      <span style={{ flexShrink: 0 }}>{icon}</span>
      <Tooltip text={name}>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {name}
        </span>
      </Tooltip>
      {(ahead > 0 || behind > 0) && (
        <span
          style={{
            marginLeft: 4,
            flexShrink: 0,
            whiteSpace: "nowrap",
            fontSize: "0.85em",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          {behind > 0 && (
            <span style={{ color: "#3574f0" }}>
              ↙ {behind > 99 ? "99+" : behind}
            </span>
          )}
          {ahead > 0 && (
            <span style={{ color: "#499c54" }}>
              ↗ {ahead > 99 ? "99+" : ahead}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// BranchContextMenu – right-click context menu for branches
// ---------------------------------------------------------------------------

function BranchContextMenu({
  x,
  y,
  branch,
  currentBranch,
  onClose,
  onCreateBranch,
  onPush,
  onCheckoutConflict,
  onWorktreeConflict,
}: {
  x: number;
  y: number;
  branch: BranchInfo;
  currentBranch: string;
  onClose: () => void;
  onCreateBranch: (startPoint: string, defaultName: string) => void;
  onPush: (branchName: string) => void;
  onCheckoutConflict: (branchName: string) => void;
  onWorktreeConflict: (branchName: string, worktreePath: string) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);

  // Adjust position after first render to keep menu within viewport
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;

    // Use requestAnimationFrame to ensure the menu is rendered and measurable
    requestAnimationFrame(() => {
      const rect = menu.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;

      let top = y;
      let left = x;

      // If menu overflows bottom, show above cursor or clamp to bottom
      if (top + rect.height > viewportH) {
        // Try showing above the click point
        const above = y - rect.height;
        if (above >= 4) {
          top = above;
        } else {
          top = Math.max(4, viewportH - rect.height - 4);
        }
      }
      // If menu overflows right
      if (left + rect.width > viewportW) {
        left = Math.max(4, viewportW - rect.width - 4);
      }

      setPosition({ top, left });
    });
  }, [x, y]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleBlur = () => {
      onClose();
    };
    const handleScroll = (e: Event) => {
      // Only close if scroll happens outside the menu itself
      if (
        menuRef.current &&
        e.target instanceof Node &&
        !menuRef.current.contains(e.target)
      ) {
        onClose();
      }
    };
    const handleContextMenu = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // Use capture phase to intercept clicks before any other handler
    document.addEventListener("mousedown", handleClickOutside, true);
    document.addEventListener("contextmenu", handleContextMenu, true);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleBlur);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleBlur);
    };
  }, [onClose]);

  const isCurrent = branch.name === currentBranch;

  const handleCheckout = async () => {
    onClose();
    try {
      const result = branch.isRemote
        ? // For remote branches like "origin/dev", check out (or create) the
          // local tracking branch "dev"
          ((await bridgeWithProgress("checkoutRemoteBranch", {
            remoteRef: branch.name,
            localName: branch.name.substring(branch.name.indexOf("/") + 1),
          })) as CheckoutResult | undefined)
        : ((await bridgeWithProgress("checkoutBranch", {
            branchName: branch.name,
          })) as CheckoutResult | undefined);
      if (result?.needsDecision && result.targetBranch) {
        onCheckoutConflict(result.targetBranch);
      } else if (result?.worktreeConflict && result.worktreePath) {
        onWorktreeConflict(branch.name, result.worktreePath);
      }
    } catch (err) {
      await reportActionError(t("panel.menu.checkout"), err);
    }
  };

  const handleNewBranch = () => {
    // For remote branches like "origin/stg", strip the remote prefix for the default name
    const defaultName = branch.isRemote
      ? branch.name.substring(branch.name.indexOf("/") + 1)
      : branch.name;
    onCreateBranch(branch.name, defaultName);
  };

  const handleDelete = async () => {
    onClose();
    const result = (await bridge.request("showConfirmMessage", {
      message: t("panel.menu.deleteBranchConfirm", { name: branch.name }),
      confirmLabel: t("panel.menu.delete"),
    })) as { confirmed: boolean };
    if (!result.confirmed) return;
    try {
      await bridgeWithProgress("deleteBranch", {
        branchName: branch.name,
        isRemote: branch.isRemote,
        force: false,
      });
    } catch (_err) {
      // If normal delete fails (unmerged), ask for force delete
      const forceResult = (await bridge.request("showConfirmMessage", {
        message: t("panel.menu.forceDeleteConfirm", { name: branch.name }),
        confirmLabel: t("panel.menu.forceDelete"),
      })) as { confirmed: boolean };
      if (forceResult.confirmed) {
        try {
          await bridgeWithProgress("deleteBranch", {
            branchName: branch.name,
            isRemote: branch.isRemote,
            force: true,
          });
        } catch (err2) {
          await reportActionError(t("panel.menu.forceDelete"), err2);
        }
      }
    }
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
      await reportActionError(t("panel.menu.rename"), err);
    }
  };

  const handlePush = async () => {
    onPush(branch.name);
  };

  const handleUpdate = async () => {
    onClose();
    try {
      await bridgeWithProgress("pullBranch", { branchName: branch.name });
    } catch (err) {
      await reportActionError(t("panel.menu.update"), err);
    }
  };

  const handleMerge = async () => {
    onClose();
    const result = (await bridge.request("showConfirmMessage", {
      message: t("panel.menu.mergeConfirm", {
        name: branch.name,
        current: currentBranch,
      }),
      confirmLabel: t("panel.menu.merge"),
    })) as { confirmed: boolean };
    if (!result.confirmed) return;
    try {
      await bridgeWithProgress("mergeBranch", { branchName: branch.name });
    } catch (err) {
      await reportActionError(t("panel.menu.merge"), err);
    }
  };

  const handleRebase = async () => {
    onClose();
    const result = (await bridge.request("showConfirmMessage", {
      message: t("panel.menu.rebaseConfirm", {
        current: currentBranch,
        name: branch.name,
      }),
      confirmLabel: t("panel.menu.rebase"),
    })) as { confirmed: boolean };
    if (!result.confirmed) return;
    try {
      await bridgeWithProgress("rebaseBranch", { onto: branch.name });
    } catch (err) {
      await reportActionError(t("panel.menu.rebase"), err);
    }
  };

  const handleCheckoutAndRebase = async () => {
    onClose();
    try {
      await bridgeWithProgress("checkoutAndRebase", {
        branchToCheckout: branch.name,
        rebaseOnto: currentBranch,
      });
    } catch (err) {
      await reportActionError(t("panel.action.checkoutAndRebase"), err);
    }
  };

  const handleShowDiffWithWorkingTree = () =>
    runMenuAction(onClose, t("panel.action.showDiffWithWorkingTree"), () =>
      bridge.request("showChangesView", { baseRef: branch.name }),
    );

  const items: {
    label: string;
    action: () => void;
    disabled?: boolean;
    separator?: boolean;
  }[] = [];

  if (!isCurrent) {
    items.push({ label: t("panel.menu.checkout"), action: handleCheckout });
  }
  items.push({
    label: t("panel.menu.newBranchFrom", { name: branch.name }),
    action: handleNewBranch,
  });
  if (!isCurrent) {
    items.push({
      label: t("panel.menu.checkoutAndRebase", { current: currentBranch }),
      action: handleCheckoutAndRebase,
    });
  }

  items.push({ label: "", action: () => {}, separator: true });
  items.push({
    label: t("panel.menu.showDiffWithWorkingTree"),
    action: handleShowDiffWithWorkingTree,
  });

  if (!isCurrent) {
    items.push({ label: "", action: () => {}, separator: true });
    items.push({
      label: t("panel.menu.rebaseOnto", {
        current: currentBranch,
        name: branch.name,
      }),
      action: handleRebase,
    });
    items.push({
      label: t("panel.menu.mergeInto", {
        name: branch.name,
        current: currentBranch,
      }),
      action: handleMerge,
    });
  }

  if (!isCurrent) {
    items.push({ label: "", action: () => {}, separator: true });
    if (!branch.isRemote) {
      items.push({ label: t("panel.menu.rename"), action: handleRename });
    }
    items.push({ label: t("panel.menu.delete"), action: handleDelete });
  }

  if (!branch.isRemote) {
    items.push({ label: "", action: () => {}, separator: true });
    items.push({ label: t("panel.menu.update"), action: handleUpdate });
    items.push({ label: t("panel.menu.push"), action: handlePush });
  }

  if (items.length === 0) return null;

  return (
    <div
      ref={menuRef}
      style={{
        position: "fixed",
        top: position ? position.top : -9999,
        left: position ? position.left : -9999,
        zIndex: 9999,
        background: "var(--vscode-menu-background, #1e1e1e)",
        border: "1px solid var(--vscode-menu-border, #454545)",
        borderRadius: 4,
        padding: "4px 0",
        minWidth: 160,
        maxHeight: "calc(100vh - 8px)",
        overflowY: "auto",
        boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
        visibility: position ? "visible" : "hidden",
      }}
    >
      {items.map((item, i) =>
        item.separator ? (
          <div
            key={`sep-${i}`}
            style={{
              height: 1,
              background: "var(--vscode-menu-separatorBackground, #454545)",
              margin: "4px 0",
            }}
          />
        ) : (
          <div
            key={item.label}
            onClick={item.disabled ? undefined : item.action}
            style={{
              padding: "6px 16px",
              cursor: item.disabled ? "default" : "pointer",
              opacity: item.disabled ? 0.5 : 1,
              color: "var(--vscode-menu-foreground, #ccc)",
              fontSize: "13px",
              whiteSpace: "nowrap",
            }}
            onMouseEnter={(e) => {
              if (!item.disabled) {
                (e.currentTarget as HTMLElement).style.background =
                  "var(--vscode-list-hoverBackground, #2a2d2e)";
                (e.currentTarget as HTMLElement).style.color =
                  "var(--vscode-menu-selectionForeground, #fff)";
              }
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.background = "transparent";
              (e.currentTarget as HTMLElement).style.color =
                "var(--vscode-menu-foreground, #ccc)";
            }}
          >
            {item.label}
          </div>
        ),
      )}
    </div>
  );
}
