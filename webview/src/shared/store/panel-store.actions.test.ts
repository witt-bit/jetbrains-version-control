import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
const reportActionError = vi.fn();
let eventHandler: ((event: string, data?: unknown) => void) | null = null;

vi.mock("../bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => request(...args),
    onEvent: (handler: (event: string, data?: unknown) => void) => {
      eventHandler = handler;
      return () => {
        eventHandler = null;
      };
    },
  },
  reportActionError: (...args: unknown[]) => reportActionError(...args),
}));

const { usePanelStore } = await import("./panel-store");

const commit = (hash: string) => ({
  hash,
  shortHash: hash.slice(0, 7),
  subject: `subject ${hash}`,
  author: "Ada",
  authorEmail: "ada@example.com",
  date: "2024-01-01",
  parents: [],
  refs: [],
  lane: 0,
});

const graphPage = (hashes: string[]) => ({
  graphData: {
    commits: hashes.map(commit),
    lanes: Object.fromEntries(hashes.map((h) => [h, { lane: 0 }])),
  },
  snapshot: { lanes: [], nextLane: 1 },
});

const get = () => usePanelStore.getState();

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  });
  request.mockReset();
  request.mockResolvedValue([]);
  reportActionError.mockReset();
  // fetchInitialData floors itself at 1 s of perceived work; make Date.now
  // jump so the tests do not actually wait.
  let calls = 0;
  vi.spyOn(Date, "now").mockImplementation(() => {
    calls += 1;
    return calls === 1 ? 0 : 5000;
  });
  usePanelStore.setState({
    commits: [],
    visibleCommits: [],
    branches: [],
    tags: [],
    currentBranch: "",
    graphLayout: {},
    laneSnapshot: null,
    loading: false,
    hasMore: true,
    selectedCommitHash: null,
    selectedCommitHashes: [],
    lastSelectedCommitHash: null,
    commitFiles: [],
    selectedFilePath: null,
    rangeOldest: null,
    rangeNewest: null,
    pendingSelectionFromFilter: [],
    pendingScrollToHash: null,
    collapsedSequenceIds: new Set(),
    collapsedIntermediates: new Map(),
    filter: {
      searchQuery: "",
      branch: "",
      author: "",
      dateRange: "",
      file: "",
    },
    visibleColumns: { author: true, date: true, hash: true },
  });
});

describe("fetchInitialData", () => {
  it("loads commits, branches, tags and the current branch", async () => {
    request.mockImplementation((cmd: string) => {
      if (cmd === "getGraphData") return Promise.resolve(graphPage(["a", "b"]));
      if (cmd === "getBranches")
        return Promise.resolve([{ name: "main", isCurrent: true }]);
      if (cmd === "getTags") return Promise.resolve([{ name: "v1" }]);
      return Promise.resolve(null);
    });

    await get().fetchInitialData();

    expect(get().commits).toHaveLength(2);
    expect(get().visibleCommits).toHaveLength(2);
    expect(get().branches).toEqual([{ name: "main", isCurrent: true }]);
    expect(get().tags).toEqual([{ name: "v1" }]);
    expect(get().currentBranch).toBe("main");
    expect(get().loading).toBe(false);
  });

  it("only offers load-more when a full page came back", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getGraphData"
        ? Promise.resolve(graphPage(["a"]))
        : Promise.resolve([]),
    );
    await get().fetchInitialData();
    expect(get().hasMore).toBe(false);
  });

  it("restores a selection parked while a filter was cleared", async () => {
    usePanelStore.setState({ pendingSelectionFromFilter: ["b"] });
    request.mockImplementation((cmd: string) => {
      if (cmd === "getGraphData") return Promise.resolve(graphPage(["a", "b"]));
      if (cmd === "getCommitRangeFiles")
        return Promise.resolve([{ path: "x" }]);
      return Promise.resolve([]);
    });

    await get().fetchInitialData();

    expect(get().selectedCommitHashes).toEqual(["b"]);
    expect(get().pendingSelectionFromFilter).toEqual([]);
    expect(get().commitFiles).toEqual([{ path: "x" }]);
  });

  it("drops a parked selection whose commits are gone", async () => {
    usePanelStore.setState({ pendingSelectionFromFilter: ["zzz"] });
    request.mockImplementation((cmd: string) =>
      cmd === "getGraphData"
        ? Promise.resolve(graphPage(["a"]))
        : Promise.resolve([]),
    );

    await get().fetchInitialData();

    expect(get().selectedCommitHashes).toEqual([]);
  });

  it("reports a failed load instead of throwing", async () => {
    request.mockRejectedValue(new Error("git exploded"));
    await get().fetchInitialData();
    expect(reportActionError).toHaveBeenCalled();
    expect(get().loading).toBe(false);
  });
});

describe("loadMore", () => {
  beforeEach(() => {
    usePanelStore.setState({
      commits: [commit("a")],
      visibleCommits: [commit("a")],
    });
  });

  it("appends the next page", async () => {
    request.mockResolvedValue(graphPage(["b", "c"]));
    await get().loadMore();
    expect(get().commits.map((c) => c.hash)).toEqual(["a", "b", "c"]);
    expect(get().hasMore).toBe(false);
  });

  it("stops paging when the page is empty", async () => {
    request.mockResolvedValue({ graphData: { commits: [], lanes: {} } });
    await get().loadMore();
    expect(get().hasMore).toBe(false);
    expect(get().loading).toBe(false);
  });

  it("does nothing once the history is exhausted", async () => {
    usePanelStore.setState({ hasMore: false });
    await get().loadMore();
    expect(request).not.toHaveBeenCalled();
  });

  it("does not page while a load is already running", async () => {
    usePanelStore.setState({ loading: true });
    await get().loadMore();
    expect(request).not.toHaveBeenCalled();
  });

  it("reports a failed page", async () => {
    request.mockRejectedValue(new Error("boom"));
    await get().loadMore();
    expect(reportActionError).toHaveBeenCalled();
    expect(get().loading).toBe(false);
  });
});

describe("selectCommit", () => {
  const visible = ["a", "b", "c", "d"];

  it("selects a single commit and clears every other list", () => {
    usePanelStore.setState({
      selectedBranches: ["main"],
      selectedTags: ["v1"],
      remoteSectionSelected: true,
      currentBranchRowSelected: true,
    });
    get().selectCommit("c", "single", visible);
    expect(get().selectedCommitHashes).toEqual(["c"]);
    expect(get().lastSelectedCommitHash).toBe("c");
    expect(get().selectedBranches).toEqual([]);
    expect(get().selectedTags).toEqual([]);
    expect(get().remoteSectionSelected).toBe(false);
    expect(get().currentBranchRowSelected).toBe(false);
  });

  it("toggles a commit in and out", () => {
    get().selectCommit("a", "single", visible);
    get().selectCommit("c", "toggle", visible);
    expect(get().selectedCommitHashes).toEqual(["a", "c"]);
    get().selectCommit("c", "toggle", visible);
    expect(get().selectedCommitHashes).toEqual(["a"]);
  });

  it("keeps the last commit selected when the toggle would empty the list", () => {
    get().selectCommit("a", "single", visible);
    get().selectCommit("a", "toggle", visible);
    expect(get().selectedCommitHashes).toEqual(["a"]);
  });

  it("selects a range from the anchor", () => {
    get().selectCommit("b", "single", visible);
    get().selectCommit("d", "range", visible);
    expect(get().selectedCommitHashes).toEqual(["b", "c", "d"]);
  });

  it("keeps the anchor while extending a range twice", () => {
    get().selectCommit("a", "single", visible);
    get().selectCommit("b", "range", visible);
    get().selectCommit("c", "range", visible);
    expect(get().selectedCommitHashes).toEqual(["a", "b", "c"]);
    expect(get().lastSelectedCommitHash).toBe("a");
  });

  it("falls back to a single selection without an anchor", () => {
    get().selectCommit("c", "range", visible);
    expect(get().selectedCommitHashes).toEqual(["c"]);
  });

  it("falls back when the anchor is not in the visible list", () => {
    usePanelStore.setState({ lastSelectedCommitHash: "gone" });
    get().selectCommit("c", "range", visible);
    expect(get().selectedCommitHashes).toEqual(["c"]);
  });

  it("orders the range oldest to newest around the anchor", () => {
    get().selectCommit("d", "single", visible);
    get().selectCommit("b", "range", visible);
    expect(get().selectedCommitHashes).toEqual(["b", "c", "d"]);
    expect(get().rangeNewest).toBe("b");
    expect(get().rangeOldest).toBe("d");
  });

  it("loads the files of the selected range", async () => {
    request.mockResolvedValue([{ path: "a.ts" }]);
    get().selectCommit("a", "single", visible);
    await vi.waitFor(() =>
      expect(get().commitFiles).toEqual([{ path: "a.ts" }]),
    );
  });

  it("drops a stale file response from an older selection", async () => {
    const releases: (() => void)[] = [];
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(() => resolve([{ path: "stale" }]));
        }),
    );
    get().selectCommit("a", "single", visible);
    get().selectCommit("b", "single", visible);
    releases[0]();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(get().commitFiles).toEqual([]);
  });
});

describe("focusCommit", () => {
  it("clears the server-side filters and the collapsed sequences", async () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "fix",
        branch: "",
        author: "ada",
        dateRange: "",
        file: "",
      },
      collapsedSequenceIds: new Set(["s1"]),
    });
    request.mockImplementation((cmd: string) =>
      cmd === "getGraphData"
        ? Promise.resolve(graphPage(["a"]))
        : Promise.resolve([]),
    );

    await get().focusCommit("a");

    expect(get().filter.searchQuery).toBe("");
    expect(get().filter.author).toBe("");
    expect(get().collapsedSequenceIds.size).toBe(0);
    expect(get().selectedCommitHash).toBe("a");
    expect(get().pendingScrollToHash).toBe("a");
  });

  it("pages until the target commit is loaded", async () => {
    usePanelStore.setState({
      commits: [commit("a")],
      visibleCommits: [commit("a")],
    });
    request.mockImplementation((cmd: string) => {
      if (cmd === "loadMoreLog") return Promise.resolve(graphPage(["b"]));
      return Promise.resolve([]);
    });

    await get().focusCommit("b");

    expect(get().commits.map((c) => c.hash)).toEqual(["a", "b"]);
    expect(get().selectedCommitHash).toBe("b");
  });

  it("gives up quietly when the commit is unreachable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    usePanelStore.setState({
      commits: [commit("a")],
      visibleCommits: [commit("a")],
      hasMore: false,
    });

    await get().focusCommit("missing");

    expect(warn).toHaveBeenCalled();
    expect(get().selectedCommitHash).toBeNull();
    warn.mockRestore();
  });
});

describe("openDiffEditor", () => {
  it("opens a single commit diff", async () => {
    usePanelStore.setState({ selectedCommitHashes: ["a"], commitFiles: [] });
    await get().openDiffEditor("a", { newPath: "x.ts" } as never);
    expect(request).toHaveBeenCalledWith(
      "openDiffEditor",
      expect.objectContaining({ commit: "a", filePath: "x.ts" }),
    );
  });

  it("passes the whole range for a multi-commit diff", async () => {
    usePanelStore.setState({ selectedCommitHashes: ["a", "b"] });
    await get().openDiffEditor("a", { path: "x.ts" } as never);
    expect(request).toHaveBeenCalledWith(
      "openDiffEditor",
      expect.objectContaining({ cherryPickHashes: ["a", "b"] }),
    );
  });

  it("falls back to the old path for a deleted file", async () => {
    usePanelStore.setState({ selectedCommitHashes: ["a"] });
    await get().openDiffEditor("a", { oldPath: "gone.ts" } as never);
    expect(request).toHaveBeenCalledWith(
      "openDiffEditor",
      expect.objectContaining({ filePath: "gone.ts" }),
    );
  });

  it("reports a failure", async () => {
    request.mockRejectedValue(new Error("no editor"));
    await get().openDiffEditor("a", { newPath: "x.ts" } as never);
    expect(reportActionError).toHaveBeenCalled();
  });
});

describe("setFilter", () => {
  it("ignores an unchanged value", () => {
    get().setFilter({ branch: "" });
    expect(request).not.toHaveBeenCalled();
  });

  it("refetches when a value changes", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getGraphData"
        ? Promise.resolve(graphPage(["a"]))
        : Promise.resolve([]),
    );
    get().setFilter({ branch: "main" });
    await vi.waitFor(() => expect(get().filter.branch).toBe("main"));
    expect(request).toHaveBeenCalledWith(
      "getGraphData",
      expect.objectContaining({ branch: "main" }),
    );
  });

  it("parks the selection when a search filter is cleared", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "fix",
        branch: "",
        author: "",
        dateRange: "",
        file: "",
      },
      selectedCommitHashes: ["a"],
    });
    get().setFilter({ searchQuery: "" });
    expect(get().pendingSelectionFromFilter).toEqual(["a"]);
  });

  it("drops the selection when a filter is narrowed", () => {
    usePanelStore.setState({ selectedCommitHashes: ["a"] });
    get().setFilter({ searchQuery: "fix" });
    expect(get().pendingSelectionFromFilter).toEqual([]);
  });

  it("resets the collapsed sequences", () => {
    usePanelStore.setState({
      collapsedSequenceIds: new Set(["s"]),
      collapsedIntermediates: new Map([["s", ["a"]]]),
    });
    get().setFilter({ author: "ada" });
    expect(get().collapsedSequenceIds.size).toBe(0);
    expect(get().collapsedIntermediates.size).toBe(0);
  });
});

describe("selectBranch and selectTag ranges", () => {
  const branches = ["main", "feature/a", "feature/b", "feature/c"];

  it("extends a branch range from the anchor and keeps the anchor", () => {
    get().selectBranch("feature/a", "single", branches);
    get().selectBranch("feature/c", "range", branches);
    expect(get().selectedBranches).toEqual([
      "feature/a",
      "feature/b",
      "feature/c",
    ]);
    expect(get().lastSelectedBranch).toBe("feature/a");
  });

  it("selects down to the target when the range runs upward", () => {
    get().selectBranch("feature/c", "single", branches);
    get().selectBranch("feature/a", "range", branches);
    expect(get().selectedBranches).toEqual([
      "feature/a",
      "feature/b",
      "feature/c",
    ]);
  });

  it("falls back to a single branch without an anchor", () => {
    usePanelStore.setState({ lastSelectedBranch: null });
    get().selectBranch("feature/b", "range", branches);
    expect(get().selectedBranches).toEqual(["feature/b"]);
  });

  it("toggles a branch off", () => {
    get().selectBranch("main", "single", branches);
    get().selectBranch("feature/a", "toggle", branches);
    expect(get().selectedBranches).toEqual(["main", "feature/a"]);
    get().selectBranch("feature/a", "toggle", branches);
    expect(get().selectedBranches).toEqual(["main"]);
  });

  it("toggles a tag off", () => {
    get().selectTag("v1", "single", ["v1", "v2"]);
    get().selectTag("v2", "toggle", ["v1", "v2"]);
    expect(get().selectedTags).toEqual(["v1", "v2"]);
    get().selectTag("v2", "toggle", ["v1", "v2"]);
    expect(get().selectedTags).toEqual(["v1"]);
  });

  it("selects a tag range", () => {
    get().selectTag("v1", "single", ["v1", "v2", "v3"]);
    get().selectTag("v3", "range", ["v1", "v2", "v3"]);
    expect(get().selectedTags).toEqual(["v1", "v2", "v3"]);
  });
});

describe("column and section toggles", () => {
  it("flips a column and remembers it", () => {
    get().toggleColumnVisibility("author");
    expect(get().visibleColumns.author).toBe(false);
    expect(localStorage.getItem("panelVisibleColumns")).toContain("author");
  });

  it("flips the directory grouping preference", () => {
    const before = get().branchGroupByDirectory;
    get().toggleBranchGroupByDirectory();
    expect(get().branchGroupByDirectory).toBe(!before);
    expect(localStorage.getItem("branchGroupByDirectory")).toBe(
      String(!before),
    );
  });

  it("flips the tags section", () => {
    const before = get().tagsSectionVisible;
    get().toggleTagsSectionVisible();
    expect(get().tagsSectionVisible).toBe(!before);
  });

  it("tracks the hovered column", () => {
    get().setHoveredColumn(2);
    expect(get().hoveredColumn).toBe(2);
  });
});

describe("toggleSequenceCollapse", () => {
  beforeEach(() => {
    usePanelStore.setState({
      commits: [commit("a"), commit("b"), commit("c")],
      visibleCommits: [commit("a"), commit("b"), commit("c")],
      selectedCommitHashes: ["c"],
      selectedCommitHash: "c",
      lastSelectedCommitHash: "c",
    });
  });

  it("collapses and expands a sequence", () => {
    get().toggleSequenceCollapse("seq", ["b"]);
    expect(get().collapsedSequenceIds.has("seq")).toBe(true);
    expect(get().visibleCommits.map((c) => c.hash)).toEqual(["a", "c"]);
    get().toggleSequenceCollapse("seq", ["b"]);
    expect(get().collapsedSequenceIds.has("seq")).toBe(false);
    expect(get().visibleCommits.map((c) => c.hash)).toEqual(["a", "b", "c"]);
  });

  it("moves the selection to a commit that is still visible", () => {
    usePanelStore.setState({
      selectedCommitHashes: ["b"],
      selectedCommitHash: "b",
    });
    get().toggleSequenceCollapse("seq", ["b"]);
    expect(get().selectedCommitHashes).not.toContain("b");
    expect(get().selectedCommitHash).toBe("a");
  });

  it("fetches the files of the new selection", async () => {
    request.mockResolvedValue([{ path: "a.ts" }]);
    get().toggleSequenceCollapse("seq", ["b"]);
    await vi.waitFor(() =>
      expect(get().commitFiles).toEqual([{ path: "a.ts" }]),
    );
  });
});

describe("refresh", () => {
  it("clears the collapsed sequences before reloading", async () => {
    usePanelStore.setState({
      collapsedSequenceIds: new Set(["s"]),
      collapsedIntermediates: new Map([["s", ["a"]]]),
    });
    request.mockImplementation((cmd: string) =>
      cmd === "getGraphData"
        ? Promise.resolve(graphPage(["a"]))
        : Promise.resolve([]),
    );
    await get().refresh();
    expect(get().collapsedSequenceIds.size).toBe(0);
    expect(get().commits).toHaveLength(1);
  });
});

describe("git events", () => {
  it("ignores status-only, merge-state and navigate-to-head events", () => {
    const refresh = vi.fn();
    usePanelStore.setState({ refresh });
    for (const scope of ["status", "mergeState", "navigateToHead"]) {
      eventHandler?.("gitStateChanged", { scope });
    }
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes on a real git state change", () => {
    const refresh = vi.fn();
    usePanelStore.setState({ refresh });
    eventHandler?.("gitStateChanged", { scope: "refs" });
    expect(refresh).toHaveBeenCalled();
  });

  it("applies a file history filter", () => {
    usePanelStore.setState({ setFilter: vi.fn() });
    eventHandler?.("showFileHistory", { file: "src/a.ts" });
    expect(get().setFilter).toHaveBeenCalledWith({ file: "src/a.ts" });
  });

  it("focuses a commit in the graph", () => {
    usePanelStore.setState({ focusCommit: vi.fn() });
    eventHandler?.("focusCommitInGraph", { hash: "abc" });
    expect(get().focusCommit).toHaveBeenCalledWith("abc");
  });

  it("tracks the operation flag", () => {
    eventHandler?.("operationStart");
    expect(get().operationInProgress).toBe(true);
    eventHandler?.("operationEnd");
    expect(get().operationInProgress).toBe(false);
  });
});
