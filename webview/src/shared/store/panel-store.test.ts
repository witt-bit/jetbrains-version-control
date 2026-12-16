import { beforeEach, describe, expect, it } from "vitest";
import { dateRangeToSince, usePanelStore } from "./panel-store";

// Mock bridge.request to avoid network calls in tests
const mockBridgeRequest = vi.fn().mockResolvedValue([]);
vi.mock("../bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockBridgeRequest(...args),
    onEvent: () => () => {},
  },
}));

function getState() {
  return usePanelStore.getState();
}

describe("PanelStore mutual exclusion", () => {
  beforeEach(() => {
    usePanelStore.setState({
      selectedBranches: [],
      selectedTags: [],
      selectedCommitHashes: [],
      selectedCommitHash: null,
      lastSelectedBranch: null,
      lastSelectedTag: null,
      lastSelectedCommitHash: null,
      remoteSectionSelected: false,
      selectedRemoteFolder: null,
      currentBranchRowSelected: false,
      commitFiles: [],
      selectedFilePath: null,
      rangeOldest: null,
      rangeNewest: null,
    });
  });

  describe("setCurrentBranchRowSelected(true)", () => {
    it("clears all other selections", () => {
      getState().setCurrentBranchRowSelected(true);
      const state = getState();
      expect(state.currentBranchRowSelected).toBe(true);
      expect(state.selectedBranches).toEqual([]);
      expect(state.selectedTags).toEqual([]);
      expect(state.selectedCommitHashes).toEqual([]);
      expect(state.remoteSectionSelected).toBe(false);
    });

    it("does not clear when set to false", () => {
      getState().setCurrentBranchRowSelected(true);
      getState().setCurrentBranchRowSelected(false);
      const state = getState();
      expect(state.currentBranchRowSelected).toBe(false);
    });
  });

  describe("setRemoteSectionSelected(true)", () => {
    it("clears HEAD and all list selections", () => {
      getState().setCurrentBranchRowSelected(true);
      getState().setRemoteSectionSelected(true);
      const state = getState();
      expect(state.remoteSectionSelected).toBe(true);
      expect(state.currentBranchRowSelected).toBe(false);
      expect(state.selectedBranches).toEqual([]);
      expect(state.selectedTags).toEqual([]);
      expect(state.selectedCommitHashes).toEqual([]);
    });

    it("does not clear when set to false", () => {
      getState().setRemoteSectionSelected(true);
      getState().setRemoteSectionSelected(false);
      expect(getState().remoteSectionSelected).toBe(false);
    });
  });

  describe("setSelectedRemoteFolder", () => {
    it("clears the remote section row, HEAD and all list selections", () => {
      getState().setRemoteSectionSelected(true);
      getState().setCurrentBranchRowSelected(true);
      getState().selectBranch("main", "single", ["main"]);
      getState().setSelectedRemoteFolder("origin");
      const state = getState();
      expect(state.selectedRemoteFolder).toBe("origin");
      expect(state.remoteSectionSelected).toBe(false);
      expect(state.currentBranchRowSelected).toBe(false);
      expect(state.selectedBranches).toEqual([]);
      expect(state.selectedTags).toEqual([]);
      expect(state.selectedCommitHashes).toEqual([]);
    });

    it("is cleared when another list takes the selection", () => {
      getState().setSelectedRemoteFolder("origin");
      getState().selectBranch("main", "single", ["main"]);
      expect(getState().selectedRemoteFolder).toBeNull();
    });

    it("is cleared by the HEAD row and the Remote section row", () => {
      getState().setSelectedRemoteFolder("origin");
      getState().setCurrentBranchRowSelected(true);
      expect(getState().selectedRemoteFolder).toBeNull();

      getState().setSelectedRemoteFolder("origin");
      getState().setRemoteSectionSelected(true);
      expect(getState().selectedRemoteFolder).toBeNull();
    });

    it("clears only itself when passed null", () => {
      getState().setSelectedRemoteFolder("origin");
      getState().setSelectedRemoteFolder(null);
      expect(getState().selectedRemoteFolder).toBeNull();
    });
  });

  describe("selectBranch", () => {
    it("clears HEAD, Remote, Tags, and Commits", () => {
      getState().setCurrentBranchRowSelected(true);
      getState().setRemoteSectionSelected(true);
      getState().selectBranch("main", "single", ["main", "dev"]);
      const state = getState();
      expect(state.selectedBranches).toEqual(["main"]);
      expect(state.currentBranchRowSelected).toBe(false);
      expect(state.remoteSectionSelected).toBe(false);
      expect(state.selectedTags).toEqual([]);
      expect(state.selectedCommitHashes).toEqual([]);
    });

    it("range mode slices from the anchor and keeps the anchor fixed", () => {
      const visible = ["main", "dev", "feat", "fix"];
      getState().selectBranch("dev", "single", visible);
      getState().selectBranch("fix", "range", visible);
      expect(getState().selectedBranches).toEqual(["dev", "feat", "fix"]);
      expect(getState().lastSelectedBranch).toBe("dev");
    });

    it("a second range extension grows from the same anchor", () => {
      const visible = ["main", "dev", "feat", "fix"];
      getState().selectBranch("main", "single", visible);
      getState().selectBranch("feat", "range", visible);
      getState().selectBranch("fix", "range", visible);
      expect(getState().selectedBranches).toEqual([
        "main",
        "dev",
        "feat",
        "fix",
      ]);
      expect(getState().lastSelectedBranch).toBe("main");
    });

    it("toggle mode adds and removes individual branches", () => {
      const visible = ["main", "dev", "feat"];
      getState().selectBranch("main", "single", visible);
      getState().selectBranch("feat", "toggle", visible);
      expect(getState().selectedBranches).toEqual(["main", "feat"]);
      getState().selectBranch("main", "toggle", visible);
      expect(getState().selectedBranches).toEqual(["feat"]);
    });

    it("range mode without an anchor behaves like single", () => {
      getState().selectBranch("dev", "range", ["main", "dev"]);
      expect(getState().selectedBranches).toEqual(["dev"]);
      expect(getState().lastSelectedBranch).toBe("dev");
    });
  });

  describe("selectTag", () => {
    it("clears HEAD, Remote, Branches, and Commits", () => {
      getState().setCurrentBranchRowSelected(true);
      getState().setRemoteSectionSelected(true);
      getState().selectTag("v1.0", "single", ["v1.0", "v2.0"]);
      const state = getState();
      expect(state.selectedTags).toEqual(["v1.0"]);
      expect(state.currentBranchRowSelected).toBe(false);
      expect(state.remoteSectionSelected).toBe(false);
      expect(state.selectedBranches).toEqual([]);
      expect(state.selectedCommitHashes).toEqual([]);
    });

    it("range mode slices between anchor and target", () => {
      const visible = ["v1", "v2", "v3"];
      getState().selectTag("v1", "single", visible);
      getState().selectTag("v3", "range", visible);
      expect(getState().selectedTags).toEqual(["v1", "v2", "v3"]);
      expect(getState().lastSelectedTag).toBe("v1");
    });

    it("toggle mode adds and removes individual tags", () => {
      const visible = ["v1", "v2", "v3"];
      getState().selectTag("v1", "single", visible);
      getState().selectTag("v3", "toggle", visible);
      expect(getState().selectedTags).toEqual(["v1", "v3"]);
      getState().selectTag("v1", "toggle", visible);
      expect(getState().selectedTags).toEqual(["v3"]);
    });
  });

  describe("clearAllSelections", () => {
    it("clears everything", () => {
      getState().setRemoteSectionSelected(true);
      getState().selectBranch("main", "single", ["main"]);
      getState().selectTag("v1", "single", ["v1"]);
      // HEAD last: any earlier step would clear it for us and mask a
      // clearAllSelections() that forgets the HEAD row.
      getState().setCurrentBranchRowSelected(true);
      getState().clearAllSelections();
      const state = getState();
      expect(state.currentBranchRowSelected).toBe(false);
      expect(state.remoteSectionSelected).toBe(false);
      expect(state.selectedBranches).toEqual([]);
      expect(state.selectedTags).toEqual([]);
      expect(state.selectedCommitHashes).toEqual([]);
    });
  });
});

describe("dateRangeToSince", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  it("starts today at local midnight", () => {
    const since = dateRangeToSince("today", now);
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    expect(since).toBe(start.toISOString());
  });

  it("subtracts whole days for the rolling ranges", () => {
    expect(dateRangeToSince("7days", now)).toBe(
      new Date(now.getTime() - 7 * 86400000).toISOString(),
    );
    expect(dateRangeToSince("30days", now)).toBe(
      new Date(now.getTime() - 30 * 86400000).toISOString(),
    );
    expect(dateRangeToSince("90days", now)).toBe(
      new Date(now.getTime() - 90 * 86400000).toISOString(),
    );
  });

  it("returns undefined for an empty or unknown range", () => {
    expect(dateRangeToSince("", now)).toBeUndefined();
    expect(dateRangeToSince("all", now)).toBeUndefined();
  });
});

describe("server-side filters", () => {
  beforeEach(() => {
    mockBridgeRequest.mockClear();
    usePanelStore.setState({
      commits: [],
      visibleCommits: [],
      filter: {
        searchQuery: "",
        branch: "",
        author: "",
        dateRange: "",
        file: "",
      },
      selectedCommitHashes: [],
      pendingSelectionFromFilter: [],
      collapsedSequenceIds: new Set(),
      collapsedIntermediates: new Map(),
    });
  });

  it("sends search, author and since to getGraphData", async () => {
    await getState().fetchInitialData();
    const call = mockBridgeRequest.mock.calls.find(
      ([cmd]) => cmd === "getGraphData",
    );
    expect(call).toBeDefined();
    expect(call?.[1]).toMatchObject({
      maxCount: 200,
      search: undefined,
      author: undefined,
      since: undefined,
    });

    mockBridgeRequest.mockClear();
    usePanelStore.setState({
      filter: {
        searchQuery: "abc",
        branch: "",
        author: "Witt",
        dateRange: "7days",
        file: "src/a.ts",
      },
    });
    await getState().fetchInitialData();
    const filtered = mockBridgeRequest.mock.calls.find(
      ([cmd]) => cmd === "getGraphData",
    );
    expect(filtered?.[1]).toMatchObject({
      search: "abc",
      author: "Witt",
      file: "src/a.ts",
    });
    expect((filtered?.[1] as { since?: string }).since).toBeDefined();
  });

  it("sends the same filters when paging", async () => {
    usePanelStore.setState({
      hasMore: true,
      loading: false,
      commits: [],
      laneSnapshot: null,
      filter: {
        searchQuery: "abc",
        branch: "main",
        author: "Witt",
        dateRange: "30days",
        file: "src/a.ts",
      },
    });
    await getState().loadMore();
    const call = mockBridgeRequest.mock.calls.find(
      ([cmd]) => cmd === "loadMoreLog",
    );
    expect(call?.[1]).toMatchObject({
      skip: 0,
      count: 200,
      search: "abc",
      branch: "main",
      author: "Witt",
      file: "src/a.ts",
    });
    expect((call?.[1] as { since?: string }).since).toBeDefined();
  });

  it("refetches history when the search box changes", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "",
        branch: "",
        author: "",
        dateRange: "",
        file: "",
      },
      selectedCommitHashes: ["a".repeat(40)],
    });
    getState().setFilter({ searchQuery: "abc" });
    const call = mockBridgeRequest.mock.calls.find(
      ([cmd]) => cmd === "getGraphData",
    );
    expect(call?.[1]).toMatchObject({ search: "abc" });
    // Narrowing drops the selection instead of trying to restore a commit
    // that the new query does not contain.
    expect(getState().pendingSelectionFromFilter).toEqual([]);
  });

  it("keeps the selection when the search box is cleared", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "abc",
        branch: "",
        author: "",
        dateRange: "",
        file: "",
      },
      selectedCommitHashes: ["b".repeat(40)],
    });
    getState().setFilter({ searchQuery: "" });
    expect(getState().pendingSelectionFromFilter).toEqual(["b".repeat(40)]);
  });
});

describe("Column layout persistence", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    });
  });

  it("persists column visibility to localStorage", () => {
    usePanelStore.setState({
      visibleColumns: { author: true, date: true, hash: true },
    });
    getState().toggleColumnVisibility("author");
    expect(getState().visibleColumns.author).toBe(false);
    const raw = localStorage.getItem("panelVisibleColumns");
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw as string)).toEqual({
      author: false,
      date: true,
      hash: true,
    });
  });
});
