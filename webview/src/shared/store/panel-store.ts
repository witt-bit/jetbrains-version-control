import { create } from "zustand";
import { bridge, reportActionError } from "../bridge";
import type { SelectionMode } from "../hooks/useModifierClickSelection";
import { t } from "../i18n";
import type {
  BranchInfo,
  Commit,
  DiffFile,
  LaneInfo,
  LaneSnapshot,
  TagInfo,
} from "../types/git";

interface PanelFilter {
  searchQuery: string;
  branch: string;
  author: string;
  dateRange: string;
  file: string;
}

/** Persisted column visibility of the commit list header. */
const VISIBLE_COLUMNS_KEY = "panelVisibleColumns";

function loadVisibleColumns(): {
  author: boolean;
  date: boolean;
  hash: boolean;
} {
  try {
    const raw = localStorage.getItem(VISIBLE_COLUMNS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        author: parsed.author !== false,
        date: parsed.date !== false,
        hash: parsed.hash !== false,
      };
    }
  } catch {
    // ignore
  }
  return { author: true, date: true, hash: true };
}

interface PanelStore {
  commits: Commit[];
  /** Commits filtered by search/author (client-side). Graph layout uses full `commits`. */
  visibleCommits: Commit[];
  branches: BranchInfo[];
  tags: TagInfo[];
  currentBranch: string;
  graphLayout: Record<string, LaneInfo>;
  laneSnapshot: LaneSnapshot | null;

  selectedCommitHash: string | null;
  selectedCommitHashes: string[];
  lastSelectedCommitHash: string | null;
  hoveredColumn: number | null;
  commitFiles: DiffFile[];
  selectedFilePath: string | null;
  /** Column visibility for the commit list */
  visibleColumns: { author: boolean; date: boolean; hash: boolean };
  /** When multiple commits are selected, stores the oldest/newest for range diff */
  rangeOldest: string | null;
  rangeNewest: string | null;
  selectedBranches: string[];
  lastSelectedBranch: string | null;
  selectedTags: string[];
  lastSelectedTag: string | null;
  remoteSectionSelected: boolean;
  /** Name of the selected remote folder row in the remote tree (e.g. "origin"). */
  selectedRemoteFolder: string | null;
  currentBranchRowSelected: boolean;
  branchGroupByDirectory: boolean;
  /** Sidebar gear menu: whether the Tags section is visible in the tree. */
  tagsSectionVisible: boolean;

  filter: PanelFilter;
  /** Hashes to restore after clearing a filter */
  pendingSelectionFromFilter: string[];
  /** Commit hash waiting to be scrolled into view by CommitList's virtualizer */
  pendingScrollToHash: string | null;
  /** Collapsed sequence IDs */
  collapsedSequenceIds: Set<string>;
  /** sequenceId → intermediate hashes that are hidden */
  collapsedIntermediates: Map<string, string[]>;

  loading: boolean;
  hasMore: boolean;
  operationInProgress: boolean;

  fetchInitialData: () => Promise<void>;
  loadMore: () => Promise<void>;
  selectCommit: (
    hash: string,
    mode?: SelectionMode,
    allVisibleCommits?: string[],
  ) => Promise<void>;
  /** Load/locate a commit from an external source (e.g. blame annotation click) and scroll it into view */
  focusCommit: (hash: string) => Promise<void>;
  consumePendingScrollToHash: () => void;
  selectFile: (filePath: string) => void;
  openDiffEditor: (commitHash: string, file: DiffFile) => Promise<void>;
  setFilter: (filter: Partial<PanelFilter>) => void;
  selectBranch: (
    name: string,
    mode: "single" | "toggle" | "range",
    allVisibleBranches: string[],
  ) => void;
  selectTag: (
    name: string,
    mode: "single" | "toggle" | "range",
    allVisibleTags: string[],
  ) => void;
  clearAllSelections: () => void;
  setRemoteSectionSelected: (selected: boolean) => void;
  setSelectedRemoteFolder: (remoteName: string | null) => void;
  setCurrentBranchRowSelected: (selected: boolean) => void;
  setHoveredColumn: (column: number | null) => void;
  toggleColumnVisibility: (column: "author" | "date" | "hash") => void;
  toggleSequenceCollapse: (sequenceId: string, intermediates: string[]) => void;
  toggleBranchGroupByDirectory: () => void;
  toggleTagsSectionVisible: () => void;
  refresh: () => Promise<void>;
}

interface SelectionSnapshot {
  selectedCommitHash: string | null;
  selectedCommitHashes: string[];
  lastSelectedCommitHash: string | null;
  rangeOldest: string | null;
  rangeNewest: string | null;
}

/**
 * Sequence guard for `selectCommit`: clicking commit B while commit A's file
 * list is still loading must not let A's late response overwrite B's list.
 */
let commitFilesRequestSeq = 0;

/**
 * Converts the toolbar's date-range choice into a `--since` value for git.
 * Mirrors the labels in the Toolbar: today, last 7/30/90 days.
 */
export function dateRangeToSince(
  dateRange: string,
  now: Date = new Date(),
): string | undefined {
  if (dateRange === "today") {
    return new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).toISOString();
  }
  const days =
    dateRange === "7days"
      ? 7
      : dateRange === "30days"
        ? 30
        : dateRange === "90days"
          ? 90
          : 0;
  if (!days) return undefined;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

/** Server-side query parameters shared by the initial load and paging. */
function logQueryParams(filter: PanelFilter, now: Date = new Date()) {
  return {
    branch: filter.branch || undefined,
    file: filter.file || undefined,
    search: filter.searchQuery || undefined,
    author: filter.author || undefined,
    since: dateRangeToSince(filter.dateRange, now),
  };
}

function filterCommits(
  commits: Commit[],
  collapsedIntermediates: Map<string, string[]>,
): Commit[] {
  const hiddenSet = new Set<string>();
  for (const hashes of collapsedIntermediates.values()) {
    for (const h of hashes) hiddenSet.add(h);
  }
  if (hiddenSet.size === 0) return commits;
  return commits.filter((c) => !hiddenSet.has(c.hash));
}

function deriveSelectionFromVisible(
  visibleCommits: Commit[],
  selectedCommitHashes: string[],
  selectedCommitHash: string | null,
  lastSelectedCommitHash: string | null,
): SelectionSnapshot {
  const visibleHashes = visibleCommits.map((c) => c.hash);
  const visibleSet = new Set(visibleHashes);
  const nextSelected = selectedCommitHashes.filter((h) => visibleSet.has(h));

  if (nextSelected.length === 0) {
    const fallback = visibleCommits[0]?.hash ?? null;
    if (!fallback) {
      return {
        selectedCommitHash: null,
        selectedCommitHashes: [],
        lastSelectedCommitHash: null,
        rangeOldest: null,
        rangeNewest: null,
      };
    }
    return {
      selectedCommitHash: fallback,
      selectedCommitHashes: [fallback],
      lastSelectedCommitHash: fallback,
      rangeOldest: fallback,
      rangeNewest: fallback,
    };
  }

  const ordered = visibleHashes.filter((h) => nextSelected.includes(h));
  const preferredFocus =
    selectedCommitHash && visibleSet.has(selectedCommitHash);
  const nextFocus = preferredFocus ? selectedCommitHash : ordered[0];
  const nextAnchor =
    lastSelectedCommitHash && visibleSet.has(lastSelectedCommitHash)
      ? lastSelectedCommitHash
      : ordered[0];

  return {
    selectedCommitHash: nextFocus,
    selectedCommitHashes: ordered,
    lastSelectedCommitHash: nextAnchor,
    rangeOldest: ordered[ordered.length - 1],
    rangeNewest: ordered[0],
  };
}

export const usePanelStore = create<PanelStore>((set, get) => ({
  commits: [],
  visibleCommits: [],
  branches: [],
  tags: [],
  currentBranch: "",
  graphLayout: {},
  laneSnapshot: null,

  selectedCommitHash: null,
  selectedCommitHashes: [],
  lastSelectedCommitHash: null,
  hoveredColumn: null,
  commitFiles: [],
  selectedFilePath: null,
  visibleColumns: loadVisibleColumns(),
  rangeOldest: null,
  rangeNewest: null,
  selectedBranches: [],
  lastSelectedBranch: null,
  selectedTags: [],
  lastSelectedTag: null,
  remoteSectionSelected: false,
  selectedRemoteFolder: null,
  currentBranchRowSelected: false,
  tagsSectionVisible: true,
  // WebStorm-style: group branches by their `/` prefix (feature/foo → feature ▸ foo)
  // by default. Users who explicitly flattened the list keep that preference.
  branchGroupByDirectory: (() => {
    try {
      return localStorage.getItem("branchGroupByDirectory") !== "false";
    } catch {
      return true;
    }
  })(),

  filter: { searchQuery: "", branch: "", author: "", dateRange: "", file: "" },
  pendingSelectionFromFilter: [],
  pendingScrollToHash: null,
  collapsedSequenceIds: new Set(),
  collapsedIntermediates: new Map(),

  loading: false,
  hasMore: true,
  operationInProgress: false,

  async fetchInitialData() {
    set({ loading: true });
    const start = Date.now();
    try {
      const { filter } = get();
      const [graphResult, branches, tags] = await Promise.all([
        bridge.request("getGraphData", {
          maxCount: 200,
          ...logQueryParams(filter),
        }) as Promise<{
          graphData: { commits: Commit[]; lanes: Record<string, LaneInfo> };
          snapshot: LaneSnapshot;
        } | null>,
        bridge.request("getBranches") as Promise<BranchInfo[] | null>,
        bridge.request("getTags") as Promise<TagInfo[] | null>,
      ]);

      const commits = graphResult?.graphData?.commits ?? [];
      const lanes = graphResult?.graphData?.lanes ?? {};
      const snapshot = graphResult?.snapshot ?? null;
      const branchList = branches ?? [];
      const tagList = tags ?? [];
      const current = branchList.find((b) => b.isCurrent)?.name ?? "";

      const { pendingSelectionFromFilter, collapsedIntermediates } = get();

      const visible = filterCommits(commits, collapsedIntermediates);

      // Check if we need to restore selection from a cleared filter
      if (pendingSelectionFromFilter.length > 0) {
        const validHashes = pendingSelectionFromFilter.filter((h) =>
          commits.some((c) => c.hash === h),
        );
        if (validHashes.length > 0) {
          set({
            commits,
            visibleCommits: visible,
            graphLayout: lanes,
            laneSnapshot: snapshot,
            branches: branchList,
            tags: tagList,
            currentBranch: current,

            hasMore: commits.length >= 200,
            selectedCommitHash: validHashes[0],
            selectedCommitHashes: validHashes,
            lastSelectedCommitHash: validHashes[0],
            commitFiles: [],
            selectedFilePath: null,
            rangeOldest: validHashes[validHashes.length - 1],
            rangeNewest: validHashes[0],
            pendingSelectionFromFilter: [],
          });

          const files = (await bridge.request("getCommitRangeFiles", {
            hashes: validHashes,
          })) as DiffFile[] | null;
          set({ commitFiles: files ?? [] });
          return;
        }
      }

      set({
        commits,
        visibleCommits: visible,
        graphLayout: lanes,
        laneSnapshot: snapshot,
        branches: branchList,
        tags: tagList,
        currentBranch: current,

        hasMore: commits.length >= 200,
        selectedCommitHash: null,
        selectedCommitHashes: [],
        lastSelectedCommitHash: null,
        commitFiles: [],
        selectedFilePath: null,
        rangeOldest: null,
        rangeNewest: null,
        pendingSelectionFromFilter: [],
      });
    } catch (err) {
      await reportActionError(t("panel.action.refresh"), err);
    } finally {
      const elapsed = Date.now() - start;
      if (elapsed < 1000) {
        await new Promise((r) => setTimeout(r, 1000 - elapsed));
      }
      set({ loading: false });
    }
  },

  async loadMore() {
    const { commits, laneSnapshot, hasMore, loading, filter } = get();
    if (!hasMore || loading) return;

    set({ loading: true });
    try {
      const result = (await bridge.request("loadMoreLog", {
        skip: commits.length,
        count: 200,
        snapshot: laneSnapshot,
        ...logQueryParams(filter),
      })) as {
        graphData: { commits: Commit[]; lanes: Record<string, LaneInfo> };
        snapshot: LaneSnapshot;
      } | null;

      if (result?.graphData?.commits?.length) {
        const newCommits = result.graphData.commits;
        const allCommits = [...commits, ...newCommits];
        set({
          commits: allCommits,
          visibleCommits: filterCommits(
            allCommits,
            get().collapsedIntermediates,
          ),
          graphLayout: { ...get().graphLayout, ...result.graphData.lanes },
          laneSnapshot: result.snapshot,
          hasMore: newCommits.length >= 200,
          loading: false,
        });
      } else {
        set({ hasMore: false, loading: false });
      }
    } catch (err) {
      await reportActionError(t("panel.action.loadMore"), err);
      set({ loading: false });
    }
  },

  async selectCommit(
    hash: string,
    mode: SelectionMode = "single",
    allVisibleCommits: string[] = [],
  ) {
    const { selectedCommitHashes, lastSelectedCommitHash } = get();
    let nextSelected: string[] = [];
    let nextAnchor = lastSelectedCommitHash;

    if (mode === "single") {
      nextSelected = [hash];
      nextAnchor = hash;
    } else if (mode === "toggle") {
      if (selectedCommitHashes.includes(hash)) {
        nextSelected = selectedCommitHashes.filter((h) => h !== hash);
        if (nextSelected.length === 0) {
          nextSelected = [hash];
        }
      } else {
        nextSelected = [...selectedCommitHashes, hash];
      }
      nextAnchor = hash;
    } else {
      const anchor = lastSelectedCommitHash;
      if (!anchor || allVisibleCommits.length === 0) {
        nextSelected = [hash];
        nextAnchor = hash;
      } else {
        const anchorIdx = allVisibleCommits.indexOf(anchor);
        const targetIdx = allVisibleCommits.indexOf(hash);
        if (anchorIdx === -1 || targetIdx === -1) {
          nextSelected = [hash];
          nextAnchor = hash;
        } else {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          nextSelected = allVisibleCommits.slice(start, end + 1);
        }
      }
    }

    const focusHash = nextSelected.includes(hash)
      ? hash
      : (nextSelected[nextSelected.length - 1] ?? hash);

    // Sort selected hashes by visible list order (newest first)
    const selected = new Set(nextSelected);
    const orderedHashes =
      allVisibleCommits.length > 0
        ? allVisibleCommits.filter((h) => selected.has(h))
        : nextSelected;

    set({
      selectedCommitHash: focusHash,
      selectedCommitHashes: nextSelected,
      lastSelectedCommitHash: nextAnchor,
      commitFiles: [],
      selectedFilePath: null,
      rangeOldest: orderedHashes[orderedHashes.length - 1],
      rangeNewest: orderedHashes[0],
      // Clear other list selections so they don't persist visually.
      selectedBranches: [],
      selectedTags: [],
      lastSelectedBranch: null,
      lastSelectedTag: null,
      remoteSectionSelected: false,
      selectedRemoteFolder: null,
      currentBranchRowSelected: false,
    });
    const requestSeq = ++commitFilesRequestSeq;
    try {
      const files = (await bridge.request("getCommitRangeFiles", {
        hashes: orderedHashes,
      })) as DiffFile[] | null;
      // A newer selection owns the file list now; drop this stale response.
      if (requestSeq !== commitFilesRequestSeq) return;
      set({ commitFiles: files ?? [] });
    } catch (err) {
      await reportActionError(t("panel.action.loadCommitDetails"), err);
    }
  },

  async focusCommit(hash: string) {
    const { filter, collapsedSequenceIds } = get();

    // Drop server-side filters / collapsed sequences that would hide the
    // target. Note: branch="" → backend --all (already maximal); a file filter
    // still contains the commit because blame commits touched this very file.
    const hadFilters = !!(
      filter.searchQuery ||
      filter.author ||
      filter.dateRange
    );
    if (hadFilters || collapsedSequenceIds.size > 0) {
      set({
        filter: {
          ...filter,
          searchQuery: "",
          author: "",
          dateRange: "",
        },
        collapsedSequenceIds: new Set(),
        collapsedIntermediates: new Map(),
      });
    }
    if (hadFilters) {
      // Search/author/date are applied by git now, so dropping them requires
      // a fresh page of history before we can page towards the target.
      await get().fetchInitialData();
    }

    // Initial data may still be loading (cold start): let it finish first so
    // our paging starts from a consistent state.
    let waits = 0;
    while (get().loading && waits < 50) {
      await new Promise((r) => setTimeout(r, 100));
      waits++;
    }

    // Page in more commits until the target is loaded (blame commits may sit
    // deep in history; lane continuity is preserved by loadMore's snapshot).
    let pages = 0;
    while (
      !get().commits.some((c) => c.hash === hash) &&
      get().hasMore &&
      pages < 25
    ) {
      await get().loadMore();
      pages++;
    }

    const visible = get().visibleCommits;
    const idx = visible.findIndex((c) => c.hash === hash);
    if (idx === -1) {
      console.warn("focusCommit: commit not reachable in current view:", hash);
      return;
    }

    await get().selectCommit(
      hash,
      "single",
      visible.map((c) => c.hash),
    );
    set({ pendingScrollToHash: hash });
  },

  consumePendingScrollToHash() {
    set({ pendingScrollToHash: null });
  },

  selectFile(filePath: string) {
    set({ selectedFilePath: filePath });
  },

  async openDiffEditor(commitHash: string, file: DiffFile) {
    try {
      const { selectedCommitHashes, commitFiles } = get();
      const filePath = file.newPath || file.oldPath;
      const isMulti = selectedCommitHashes.length > 1;

      if (isMulti) {
        await bridge.request("openDiffEditor", {
          commit: selectedCommitHashes[0],
          filePath,
          file,
          cherryPickHashes: selectedCommitHashes,
          fileList: commitFiles,
        });
      } else {
        await bridge.request("openDiffEditor", {
          commit: commitHash,
          filePath,
          file,
          fileList: commitFiles,
        });
      }
    } catch (err) {
      await reportActionError(t("panel.action.loadFiles"), err);
    }
  },

  setFilter(partial: Partial<PanelFilter>) {
    const { filter: current, selectedCommitHashes } = get();
    const next = { ...current, ...partial };
    const changed = (
      ["searchQuery", "branch", "author", "dateRange", "file"] as const
    ).some((k) => partial[k] !== undefined && partial[k] !== current[k]);
    if (!changed) return;

    const wasFiltered = !!(
      current.searchQuery ||
      current.author ||
      current.dateRange
    );
    const isNowFiltered = !!(next.searchQuery || next.author || next.dateRange);

    set({
      filter: next,
      // Clearing a filter restores the selection once the wider history is
      // back; narrowing a filter keeps no selection (the old commits are gone).
      pendingSelectionFromFilter:
        wasFiltered && !isNowFiltered ? selectedCommitHashes : [],
      collapsedSequenceIds: new Set(),
      collapsedIntermediates: new Map(),
    });
    get().fetchInitialData();
  },

  selectBranch(
    name: string,
    mode: "single" | "toggle" | "range",
    allVisibleBranches: string[],
  ) {
    // Mutually exclusive with commits and tags.
    const clearOthers = {
      selectedCommitHashes: [],
      selectedTags: [],
      lastSelectedCommitHash: null,
      lastSelectedTag: null,
      remoteSectionSelected: false,
      selectedRemoteFolder: null,
      currentBranchRowSelected: false,
    };
    if (mode === "single") {
      set({
        ...clearOthers,
        selectedBranches: [name],
        lastSelectedBranch: name,
      });
    } else if (mode === "toggle") {
      const current = get().selectedBranches;
      if (current.includes(name)) {
        set({
          ...clearOthers,
          selectedBranches: current.filter((b) => b !== name),
          lastSelectedBranch: name,
        });
      } else {
        set({
          ...clearOthers,
          selectedBranches: [...current, name],
          lastSelectedBranch: name,
        });
      }
    } else {
      // range - keep the original anchor (lastSelectedBranch) so
      // consecutive Shift+Arrow presses extend from the same start.
      const anchor = get().lastSelectedBranch;
      if (!anchor) {
        set({ selectedBranches: [name], lastSelectedBranch: name });
        return;
      }
      const anchorIdx = allVisibleBranches.indexOf(anchor);
      const targetIdx = allVisibleBranches.indexOf(name);
      if (anchorIdx === -1 || targetIdx === -1) {
        set({ selectedBranches: [name], lastSelectedBranch: name });
        return;
      }
      const start = Math.min(anchorIdx, targetIdx);
      const end = Math.max(anchorIdx, targetIdx);
      set({
        ...clearOthers,
        selectedBranches: allVisibleBranches.slice(start, end + 1),
      });
    }
  },

  selectTag(
    name: string,
    mode: "single" | "toggle" | "range",
    allVisibleTags: string[],
  ) {
    // Mutually exclusive with commits and branches.
    const clearOthers = {
      selectedCommitHashes: [],
      selectedBranches: [],
      lastSelectedCommitHash: null,
      lastSelectedBranch: null,
      remoteSectionSelected: false,
      selectedRemoteFolder: null,
      currentBranchRowSelected: false,
    };
    if (mode === "single") {
      set({
        ...clearOthers,
        selectedTags: [name],
        lastSelectedTag: name,
      });
    } else if (mode === "toggle") {
      const current = get().selectedTags;
      if (current.includes(name)) {
        set({
          ...clearOthers,
          selectedTags: current.filter((t) => t !== name),
          lastSelectedTag: name,
        });
      } else {
        set({
          ...clearOthers,
          selectedTags: [...current, name],
          lastSelectedTag: name,
        });
      }
    } else {
      const anchor = get().lastSelectedTag;
      if (!anchor) {
        set({ selectedTags: [name], lastSelectedTag: name });
        return;
      }
      const anchorIdx = allVisibleTags.indexOf(anchor);
      const targetIdx = allVisibleTags.indexOf(name);
      if (anchorIdx === -1 || targetIdx === -1) {
        set({ selectedTags: [name], lastSelectedTag: name });
        return;
      }
      const start = Math.min(anchorIdx, targetIdx);
      const end = Math.max(anchorIdx, targetIdx);
      set({
        ...clearOthers,
        selectedTags: allVisibleTags.slice(start, end + 1),
      });
    }
  },

  clearAllSelections() {
    set({
      selectedBranches: [],
      selectedTags: [],
      selectedCommitHashes: [],
      selectedCommitHash: null,
      lastSelectedBranch: null,
      lastSelectedTag: null,
      lastSelectedCommitHash: null,
      commitFiles: [],
      selectedFilePath: null,
      rangeOldest: null,
      rangeNewest: null,
      remoteSectionSelected: false,
      selectedRemoteFolder: null,
      currentBranchRowSelected: false,
    });
  },

  setRemoteSectionSelected(selected: boolean) {
    if (selected) {
      set({
        remoteSectionSelected: true,
        selectedRemoteFolder: null,
        currentBranchRowSelected: false,
        selectedBranches: [],
        selectedTags: [],
        selectedCommitHashes: [],
        selectedCommitHash: null,
        lastSelectedBranch: null,
        lastSelectedTag: null,
        lastSelectedCommitHash: null,
        commitFiles: [],
        selectedFilePath: null,
        rangeOldest: null,
        rangeNewest: null,
      });
    } else {
      set({ remoteSectionSelected: false });
    }
  },

  setSelectedRemoteFolder(remoteName: string | null) {
    if (!remoteName) {
      set({ selectedRemoteFolder: null });
      return;
    }
    set({
      selectedRemoteFolder: remoteName,
      remoteSectionSelected: false,
      currentBranchRowSelected: false,
      selectedBranches: [],
      selectedTags: [],
      selectedCommitHashes: [],
      selectedCommitHash: null,
      lastSelectedBranch: null,
      lastSelectedTag: null,
      lastSelectedCommitHash: null,
      commitFiles: [],
      selectedFilePath: null,
      rangeOldest: null,
      rangeNewest: null,
    });
  },

  setCurrentBranchRowSelected(selected: boolean) {
    if (selected) {
      set({
        currentBranchRowSelected: true,
        remoteSectionSelected: false,
        selectedRemoteFolder: null,
        selectedBranches: [],
        selectedTags: [],
        selectedCommitHashes: [],
        selectedCommitHash: null,
        lastSelectedBranch: null,
        lastSelectedTag: null,
        lastSelectedCommitHash: null,
        commitFiles: [],
        selectedFilePath: null,
        rangeOldest: null,
        rangeNewest: null,
      });
    } else {
      set({ currentBranchRowSelected: false });
    }
  },

  setHoveredColumn(column: number | null) {
    set({ hoveredColumn: column });
  },

  toggleColumnVisibility(column: "author" | "date" | "hash") {
    set((state) => {
      const visibleColumns = {
        ...state.visibleColumns,
        [column]: !state.visibleColumns[column],
      };
      try {
        localStorage.setItem(
          VISIBLE_COLUMNS_KEY,
          JSON.stringify(visibleColumns),
        );
      } catch {
        // ignore
      }
      return { visibleColumns };
    });
  },

  toggleBranchGroupByDirectory() {
    set((state) => {
      const next = !state.branchGroupByDirectory;
      try {
        localStorage.setItem("branchGroupByDirectory", String(next));
      } catch {
        // ignore
      }
      return { branchGroupByDirectory: next };
    });
  },

  toggleTagsSectionVisible() {
    set((state) => ({ tagsSectionVisible: !state.tagsSectionVisible }));
  },

  toggleSequenceCollapse(sequenceId: string, intermediates: string[]) {
    const {
      commits,
      collapsedSequenceIds,
      collapsedIntermediates,
      selectedCommitHashes,
      selectedCommitHash,
      lastSelectedCommitHash,
    } = get();
    const nextIds = new Set(collapsedSequenceIds);
    const nextMap = new Map(collapsedIntermediates);

    if (nextIds.has(sequenceId)) {
      nextIds.delete(sequenceId);
      nextMap.delete(sequenceId);
    } else {
      nextIds.add(sequenceId);
      nextMap.set(sequenceId, intermediates);
    }

    const nextVisible = filterCommits(commits, nextMap);
    const nextSelection = deriveSelectionFromVisible(
      nextVisible,
      selectedCommitHashes,
      selectedCommitHash,
      lastSelectedCommitHash,
    );

    set({
      collapsedSequenceIds: nextIds,
      collapsedIntermediates: nextMap,
      visibleCommits: nextVisible,
      selectedCommitHash: nextSelection.selectedCommitHash,
      selectedCommitHashes: nextSelection.selectedCommitHashes,
      lastSelectedCommitHash: nextSelection.lastSelectedCommitHash,
      rangeOldest: nextSelection.rangeOldest,
      rangeNewest: nextSelection.rangeNewest,
      selectedFilePath: null,
      commitFiles: [],
    });

    const hashes = nextSelection.selectedCommitHashes;
    if (hashes.length > 0) {
      void (async () => {
        try {
          const files = (await bridge.request("getCommitRangeFiles", {
            hashes,
          })) as DiffFile[] | null;
          set({ commitFiles: files ?? [] });
        } catch (err) {
          await reportActionError(t("panel.action.loadFiles"), err);
        }
      })();
    }
  },

  async refresh() {
    set({ collapsedSequenceIds: new Set(), collapsedIntermediates: new Map() });
    await get().fetchInitialData();
  },
}));

// Listen for git state changes
bridge.onEvent((event, data) => {
  if (event === "gitStateChanged") {
    // A full refresh resets the user's selection and collapsed sequences, so
    // it only runs for events that can actually move commits, branches or
    // tags. Saving a file broadcasts scope:"status" every time, a merge state
    // change broadcasts "mergeState", and "navigateToHead" is just a scroll
    // request — none of those should rebuild the graph.
    const { scope } = (data ?? {}) as { scope?: string };
    if (
      scope === "status" ||
      scope === "mergeState" ||
      scope === "navigateToHead"
    ) {
      return;
    }
    usePanelStore.getState().refresh();
  }
  if (event === "showFileHistory") {
    const { file } = data as { file: string };
    usePanelStore.getState().setFilter({ file });
  }
  if (event === "focusCommitInGraph") {
    const { hash } = data as { hash: string };
    void usePanelStore.getState().focusCommit(hash);
  }
  if (event === "operationStart") {
    usePanelStore.setState({ operationInProgress: true });
  }
  if (event === "operationEnd") {
    usePanelStore.setState({ operationInProgress: false });
  }
});
