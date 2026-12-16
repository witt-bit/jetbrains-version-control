import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkingTreeFile } from "./commit-store";

const mockBridgeRequest = vi.fn();
const mockReportActionError = vi.fn();

vi.mock("../bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockBridgeRequest(...args),
    onEvent: () => () => {},
  },
  reportActionError: (...args: unknown[]) => mockReportActionError(...args),
}));

vi.mock("../i18n", () => ({
  t: (key: string) => key,
}));

const { useCommitStore } = await import("./commit-store");

const file = (
  path: string,
  overrides: Partial<WorkingTreeFile> = {},
): WorkingTreeFile => ({
  path,
  status: "modified",
  staged: false,
  ...overrides,
});

function resetStore(changes: WorkingTreeFile[] = []) {
  useCommitStore.setState({
    changes,
    selectedFiles: new Set(),
    highlightedFiles: new Set(),
    lastHighlightedKey: null,
    highlightedShelfId: null,
    highlightedIdeaShelfName: null,
    commitMessage: "",
    amend: false,
    shelves: [],
    ideaShelves: [],
    activeTab: "commit",
    loading: false,
    expandedGroups: new Set(["changes", "unversioned", "staged"]),
    collapsedDirs: new Set(),
    aiGenerating: false,
  });
}

const state = () => useCommitStore.getState();

describe("commit store selection", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
    resetStore();
  });

  it("toggles a file in and out of the commit selection", () => {
    state().toggleFileSelection("a.ts:false");
    expect([...state().selectedFiles]).toEqual(["a.ts:false"]);
    state().toggleFileSelection("a.ts:false");
    expect([...state().selectedFiles]).toEqual([]);
  });

  it("setFileKeys adds and removes without touching other keys", () => {
    state().setFileKeys(["a.ts:false"], true);
    state().setFileKeys(["b.ts:false"], true);
    state().setFileKeys(["a.ts:false"], false);
    expect([...state().selectedFiles]).toEqual(["b.ts:false"]);
  });

  it("selectAllFiles selects every change with its staged flag", () => {
    resetStore([file("a.ts"), file("b.ts", { staged: true }), file("c.ts")]);
    state().selectAllFiles();
    expect([...state().selectedFiles].sort()).toEqual([
      "a.ts:false",
      "b.ts:true",
      "c.ts:false",
    ]);
  });

  it("deselectAllFiles clears the selection", () => {
    resetStore([file("a.ts")]);
    state().selectAllFiles();
    state().deselectAllFiles();
    expect(state().selectedFiles.size).toBe(0);
  });

  it("keeps the same file staged and unstaged apart", () => {
    resetStore([file("a.ts", { staged: true }), file("a.ts")]);
    state().toggleFileSelection("a.ts:true");
    expect([...state().selectedFiles]).toEqual(["a.ts:true"]);
  });
});

describe("commit store highlight", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
    resetStore();
  });

  const keys = ["a", "b", "c", "d"];

  it("single mode replaces the highlight and moves the anchor", () => {
    state().highlightFile("b", "single", keys);
    expect([...state().highlightedFiles]).toEqual(["b"]);
    expect(state().lastHighlightedKey).toBe("b");
  });

  it("range mode slices between anchor and target and keeps the anchor", () => {
    state().highlightFile("a", "single", keys);
    state().highlightFile("c", "range", keys);
    expect([...state().highlightedFiles]).toEqual(["a", "b", "c"]);
    expect(state().lastHighlightedKey).toBe("a");
  });

  it("a second range extension grows from the same anchor", () => {
    state().highlightFile("a", "single", keys);
    state().highlightFile("c", "range", keys);
    state().highlightFile("d", "range", keys);
    expect([...state().highlightedFiles]).toEqual(["a", "b", "c", "d"]);
    expect(state().lastHighlightedKey).toBe("a");
  });

  it("range mode works backwards", () => {
    state().highlightFile("c", "single", keys);
    state().highlightFile("a", "range", keys);
    expect([...state().highlightedFiles]).toEqual(["a", "b", "c"]);
  });

  it("toggle mode adds and removes individual rows", () => {
    state().highlightFile("a", "single", keys);
    state().highlightFile("c", "toggle", keys);
    expect([...state().highlightedFiles]).toEqual(["a", "c"]);
    state().highlightFile("a", "toggle", keys);
    expect([...state().highlightedFiles]).toEqual(["c"]);
  });

  it("range mode without an anchor behaves like single", () => {
    state().highlightFile("b", "range", keys);
    expect([...state().highlightedFiles]).toEqual(["b"]);
  });

  it("range mode with an anchor that is no longer visible falls back to single", () => {
    state().highlightFile("z", "single", keys);
    state().highlightFile("b", "range", keys);
    expect([...state().highlightedFiles]).toEqual(["b"]);
  });
});

describe("commit store commit payload", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
  });

  it("stages only the checked unstaged files", async () => {
    resetStore([file("a.ts"), file("b.ts")]);
    state().setCommitMessage("msg");
    state().toggleFileSelection("a.ts:false");
    mockBridgeRequest.mockResolvedValue([]);

    await state().commit();

    const [command, params] = mockBridgeRequest.mock.calls[0];
    expect(command).toBe("commitChanges");
    expect(params).toMatchObject({
      message: "msg",
      amend: false,
      filePaths: ["a.ts"],
      keepStagedPaths: [],
    });
  });

  it("unstages checked-out staged files via keepStagedPaths", async () => {
    resetStore([
      file("a.ts", { staged: true }),
      file("b.ts", { staged: true }),
    ]);
    state().setCommitMessage("msg");
    state().toggleFileSelection("a.ts:true");
    mockBridgeRequest.mockResolvedValue([]);

    await state().commit();

    const [, params] = mockBridgeRequest.mock.calls[0];
    expect(params).toMatchObject({
      filePaths: [],
      keepStagedPaths: ["b.ts"],
    });
  });

  it("sends both sides of a rename when staging", async () => {
    resetStore([file("new.ts", { oldPath: "old.ts", status: "renamed" })]);
    state().setCommitMessage("msg");
    state().toggleFileSelection("new.ts:false");
    mockBridgeRequest.mockResolvedValue([]);

    await state().commit();

    const [, params] = mockBridgeRequest.mock.calls[0];
    expect(params).toMatchObject({
      filePaths: ["new.ts", "old.ts"],
    });
  });

  it("sends both sides of a rename when keeping a staged file out", async () => {
    resetStore([
      file("new.ts", { oldPath: "old.ts", status: "renamed", staged: true }),
    ]);
    state().setCommitMessage("msg");
    mockBridgeRequest.mockResolvedValue([]);

    await state().commit();

    const [, params] = mockBridgeRequest.mock.calls[0];
    expect(params).toMatchObject({
      keepStagedPaths: ["new.ts", "old.ts"],
    });
  });

  it("refuses to commit without a message", async () => {
    resetStore([file("a.ts")]);
    state().setCommitMessage("   ");
    expect(await state().commit()).toBe(false);
    expect(mockBridgeRequest).not.toHaveBeenCalled();
  });

  it("clears the message and amend flag after a successful commit", async () => {
    resetStore([file("a.ts")]);
    state().setCommitMessage("msg");
    state().setAmend(true);
    mockBridgeRequest.mockResolvedValue([]);

    expect(await state().commit()).toBe(true);
    expect(state().commitMessage).toBe("");
    expect(state().amend).toBe(false);
  });

  it("reports the failure and keeps the message when commit throws", async () => {
    resetStore([file("a.ts")]);
    state().setCommitMessage("msg");
    mockBridgeRequest.mockRejectedValue(new Error("nothing to commit"));

    expect(await state().commit()).toBe(false);
    expect(state().commitMessage).toBe("msg");
    expect(mockReportActionError).toHaveBeenCalled();
  });

  it("commitAndPush uses the same staging payload", async () => {
    resetStore([file("a.ts"), file("b.ts", { staged: true })]);
    state().setCommitMessage("msg");
    state().toggleFileSelection("a.ts:false");
    mockBridgeRequest.mockResolvedValue([]);

    await state().commitAndPush();

    const [command, params] = mockBridgeRequest.mock.calls[0];
    expect(command).toBe("commitAndPush");
    expect(params).toMatchObject({
      filePaths: ["a.ts"],
      keepStagedPaths: ["b.ts"],
    });
  });
});

describe("commit store amend", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
    resetStore();
  });

  it("loads the previous message into an empty box", async () => {
    mockBridgeRequest.mockResolvedValue({ message: "previous subject" });
    state().setAmend(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(state().commitMessage).toBe("previous subject");
  });

  it("does not overwrite a message the user already typed", async () => {
    resetStore();
    state().setCommitMessage("my draft");
    mockBridgeRequest.mockResolvedValue({ message: "previous subject" });
    state().setAmend(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(state().commitMessage).toBe("my draft");
  });
});

describe("commit store AI message", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
  });

  it("sends only the checked files", async () => {
    resetStore([file("a.ts"), file("b.ts")]);
    state().toggleFileSelection("a.ts:false");
    mockBridgeRequest.mockResolvedValue({ success: true, message: "feat: x" });

    await state().generateCommitMessage();

    const [command, params] = mockBridgeRequest.mock.calls[0];
    expect(command).toBe("generateCommitMessage");
    expect(params).toMatchObject({
      files: [{ path: "a.ts", staged: false, status: "modified" }],
    });
    expect(state().commitMessage).toBe("feat: x");
  });

  it("does nothing when no file is checked", async () => {
    resetStore([file("a.ts")]);
    await state().generateCommitMessage();
    expect(mockBridgeRequest).not.toHaveBeenCalled();
  });

  it("restores the draft when generation is cancelled", async () => {
    resetStore([file("a.ts")]);
    state().setCommitMessage("draft");
    state().toggleFileSelection("a.ts:false");
    mockBridgeRequest.mockResolvedValue({ cancelled: true });

    await state().generateCommitMessage();

    expect(state().commitMessage).toBe("draft");
    expect(state().aiGenerating).toBe(false);
  });

  it("restores the draft and reports when generation fails", async () => {
    resetStore([file("a.ts")]);
    state().setCommitMessage("draft");
    state().toggleFileSelection("a.ts:false");
    mockBridgeRequest.mockResolvedValue({ error: "no model" });

    await state().generateCommitMessage();

    expect(state().commitMessage).toBe("draft");
    expect(mockReportActionError).toHaveBeenCalled();
  });

  it("keeps the draft when the request throws", async () => {
    resetStore([file("a.ts")]);
    state().setCommitMessage("draft");
    state().toggleFileSelection("a.ts:false");
    mockBridgeRequest.mockRejectedValue(new Error("boom"));

    await state().generateCommitMessage();

    expect(state().commitMessage).toBe("draft");
    expect(state().aiGenerating).toBe(false);
  });

  it("ignores a second generate while one is running", async () => {
    resetStore([file("a.ts")]);
    state().toggleFileSelection("a.ts:false");
    let resolve: (value: unknown) => void = () => {};
    mockBridgeRequest.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );

    const first = state().generateCommitMessage();
    await state().generateCommitMessage();
    resolve({ success: true, message: "ok" });
    await first;

    expect(mockBridgeRequest).toHaveBeenCalledTimes(1);
  });
});

describe("commit store highlighted helpers", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
  });

  it("resolves the anchor file when it is still highlighted", () => {
    resetStore([file("a.ts"), file("b.ts")]);
    state().highlightFile("b.ts:false", "single", ["a.ts:false", "b.ts:false"]);
    expect(
      state()
        .getHighlightedFiles()
        .map((f) => f.path),
    ).toEqual(["b.ts"]);
  });

  it("returns every highlighted file when there is no anchor", () => {
    resetStore([file("a.ts"), file("b.ts")]);
    useCommitStore.setState({
      highlightedFiles: new Set(["a.ts:false", "b.ts:false"]),
      lastHighlightedKey: null,
    });
    expect(
      state()
        .getHighlightedFiles()
        .map((f) => f.path),
    ).toEqual(["a.ts", "b.ts"]);
  });

  it("returns nothing when no row is highlighted", () => {
    resetStore([file("a.ts")]);
    expect(state().getHighlightedFiles()).toEqual([]);
  });

  it("stageHighlighted stages the anchor file", async () => {
    resetStore([file("a.ts"), file("b.ts")]);
    state().highlightFile("b.ts:false", "single", ["a.ts:false", "b.ts:false"]);
    mockBridgeRequest.mockResolvedValue([]);

    await state().stageHighlighted();

    expect(mockBridgeRequest.mock.calls[0]).toEqual([
      "stageFile",
      { filePath: "b.ts" },
    ]);
  });

  it("deleteHighlighted sends every distinct path", async () => {
    resetStore([file("a.ts"), file("a.ts", { staged: true }), file("b.ts")]);
    useCommitStore.setState({
      highlightedFiles: new Set(["a.ts:false", "a.ts:true", "b.ts:false"]),
      lastHighlightedKey: null,
    });
    mockBridgeRequest.mockResolvedValue([]);

    await state().deleteHighlighted();

    expect(mockBridgeRequest.mock.calls[0]).toEqual([
      "deleteFiles",
      { filePaths: ["a.ts", "b.ts"] },
    ]);
  });

  it("unshelveHighlighted prefers the stash id over the IDEA shelf name", async () => {
    resetStore();
    useCommitStore.setState({
      highlightedShelfId: "stash-1",
      highlightedIdeaShelfName: "shelf-a",
    });
    mockBridgeRequest.mockResolvedValue([]);

    await state().unshelveHighlighted();

    expect(mockBridgeRequest.mock.calls[0]).toEqual([
      "unshelveChanges",
      { stashId: "stash-1", drop: true },
    ]);
  });

  it("unshelveHighlighted falls back to the IDEA shelf", async () => {
    resetStore();
    useCommitStore.setState({
      highlightedShelfId: null,
      highlightedIdeaShelfName: "shelf-a",
    });
    mockBridgeRequest.mockResolvedValue([]);

    await state().unshelveHighlighted();

    expect(mockBridgeRequest.mock.calls[0]).toEqual([
      "ideaUnshelveChanges",
      { shelfName: "shelf-a", drop: true },
    ]);
  });
});

describe("commit store tabs and groups", () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    mockBridgeRequest.mockReset();
    mockReportActionError.mockReset();
    resetStore();
    storage = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    });
  });

  it("switching to the stash tab loads shelves", () => {
    mockBridgeRequest.mockResolvedValue([]);
    state().setActiveTab("stash");
    expect(mockBridgeRequest).toHaveBeenCalledWith("getShelves");
  });

  it("switching to the shelf tab loads IDEA shelves", () => {
    mockBridgeRequest.mockResolvedValue([]);
    state().setActiveTab("shelf");
    expect(mockBridgeRequest).toHaveBeenCalledWith("getIdeaShelves");
  });

  it("toggles a group open and closed", () => {
    state().toggleGroup("changes");
    expect(state().expandedGroups.has("changes")).toBe(false);
    state().toggleGroup("changes");
    expect(state().expandedGroups.has("changes")).toBe(true);
  });

  it("toggles a collapsed directory", () => {
    state().toggleDir("src");
    expect(state().collapsedDirs.has("src")).toBe(true);
    state().toggleDir("src");
    expect(state().collapsedDirs.has("src")).toBe(false);
  });

  it("collapseAllDirs collapses exactly the given directories", () => {
    state().collapseAllDirs(["src", "webview"]);
    expect([...state().collapsedDirs]).toEqual(["src", "webview"]);
    state().expandAllDirs();
    expect(state().collapsedDirs.size).toBe(0);
  });

  it("toggling directory grouping persists the choice and clears collapse state", () => {
    useCommitStore.setState({
      groupByDirectory: true,
      collapsedDirs: new Set(["src"]),
    });
    state().toggleGroupByDirectory();
    expect(state().groupByDirectory).toBe(false);
    expect(storage.get("commitGroupByDirectory")).toBe("false");
    expect(state().collapsedDirs.size).toBe(0);
  });

  it("toggling unversioned visibility flips the flag", () => {
    useCommitStore.setState({ showUnversioned: true });
    state().toggleShowUnversioned();
    expect(state().showUnversioned).toBe(false);
    state().toggleShowUnversioned();
    expect(state().showUnversioned).toBe(true);
  });
});
