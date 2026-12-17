import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkingTreeFile } from "./commit-store";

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

vi.mock("../i18n", () => ({ t: (key: string) => key }));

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

const get = () => useCommitStore.getState();
const storage = new Map<string, string>();

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue([]);
  reportActionError.mockReset();
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  });
  let calls = 0;
  vi.spyOn(Date, "now").mockImplementation(() => {
    calls += 1;
    return calls === 1 ? 0 : 5000;
  });
  useCommitStore.setState({
    changes: [],
    shelves: [],
    ideaShelves: [],
    selectedFiles: new Set<string>(),
    highlightedFiles: new Set<string>(),
    lastHighlightedKey: null,
    highlightedShelfId: null,
    highlightedIdeaShelfName: null,
    commitMessage: "",
    amend: false,
    loading: false,
    aiGenerating: false,
    activeTab: "changes",
    expandedGroups: new Set<string>(),
    collapsedDirs: new Set<string>(),
    groupByDirectory: true,
    showUnversioned: true,
  });
});

describe("fetchChanges", () => {
  it("loads the working tree without auto-selecting anything", async () => {
    request.mockResolvedValue([file("a.ts")]);
    await get().fetchChanges();
    expect(get().changes).toHaveLength(1);
    expect(get().selectedFiles.size).toBe(0);
    expect(get().highlightedFiles.size).toBe(0);
  });

  it("keeps a selection that still exists after a refresh", async () => {
    useCommitStore.setState({
      changes: [file("a.ts"), file("b.ts")],
      selectedFiles: new Set(["a.ts:false", "b.ts:false"]),
      highlightedFiles: new Set(["b.ts:false"]),
      lastHighlightedKey: "b.ts:false",
    });
    request.mockResolvedValue([file("b.ts")]);
    await get().fetchChanges();
    expect([...get().selectedFiles]).toEqual(["b.ts:false"]);
    expect(get().lastHighlightedKey).toBe("b.ts:false");
  });

  it("forgets an anchor whose file disappeared", async () => {
    useCommitStore.setState({
      changes: [file("a.ts")],
      highlightedFiles: new Set(["a.ts:false"]),
      lastHighlightedKey: "a.ts:false",
    });
    request.mockResolvedValue([file("b.ts")]);
    await get().fetchChanges();
    expect(get().lastHighlightedKey).toBeNull();
    expect(get().highlightedFiles.size).toBe(0);
  });

  it("ignores a non-array response", async () => {
    request.mockResolvedValue({ nope: true });
    await get().fetchChanges();
    expect(get().changes).toEqual([]);
  });

  it("reports a failed refresh", async () => {
    request.mockRejectedValue(new Error("git"));
    await get().fetchChanges();
    expect(reportActionError).toHaveBeenCalled();
    expect(get().loading).toBe(false);
  });
});

describe("staging actions", () => {
  it("stages a file and reloads", async () => {
    await get().stageFile("a.ts");
    expect(request).toHaveBeenLastCalledWith("getWorkingTreeChanges");
    expect(request).toHaveBeenCalledWith("stageFile", { filePath: "a.ts" });
  });

  it("unstages a file", async () => {
    await get().unstageFile("a.ts");
    expect(request).toHaveBeenCalledWith("unstageFile", { filePath: "a.ts" });
  });

  it("stages and unstages a list", async () => {
    await get().stageFiles(["a.ts", "b.ts"]);
    expect(request).toHaveBeenCalledWith("stageFiles", {
      filePaths: ["a.ts", "b.ts"],
    });
    await get().unstageFiles(["a.ts"]);
    expect(request).toHaveBeenCalledWith("unstageFiles", {
      filePaths: ["a.ts"],
    });
  });

  it("stages and unstages everything", async () => {
    await get().stageAll();
    expect(request).toHaveBeenCalledWith("stageAll");
    await get().unstageAll();
    expect(request).toHaveBeenCalledWith("unstageAll");
  });

  it("reports a failed stage", async () => {
    request.mockRejectedValueOnce(new Error("no"));
    await get().stageFile("a.ts");
    expect(reportActionError).toHaveBeenCalled();
  });
});

describe("commit", () => {
  beforeEach(() => {
    useCommitStore.setState({
      changes: [
        file("a.ts"),
        file("b.ts", { staged: true }),
        file("c.ts", { staged: true }),
        file("new.ts", { oldPath: "old.ts" }),
      ],
      selectedFiles: new Set(["a.ts:false", "b.ts:true", "new.ts:false"]),
      commitMessage: "feat: something",
    });
  });

  it("stages the checked unstaged files and keeps the unchecked staged ones out", async () => {
    const ok = await get().commit();
    expect(ok).toBe(true);
    expect(request).toHaveBeenCalledWith(
      "commitChanges",
      expect.objectContaining({
        message: "feat: something",
        filePaths: ["a.ts", "new.ts", "old.ts"],
        keepStagedPaths: ["c.ts"],
      }),
    );
    expect(get().commitMessage).toBe("");
  });

  it("does nothing without a message", async () => {
    useCommitStore.setState({ commitMessage: "   " });
    expect(await get().commit()).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the message when the commit fails", async () => {
    request.mockRejectedValueOnce(new Error("hook failed"));
    expect(await get().commit()).toBe(false);
    expect(get().commitMessage).toBe("feat: something");
    expect(reportActionError).toHaveBeenCalled();
    expect(get().loading).toBe(false);
  });

  it("commits and pushes with the same file selection", async () => {
    const ok = await get().commitAndPush();
    expect(ok).toBe(true);
    expect(request).toHaveBeenCalledWith(
      "commitAndPush",
      expect.objectContaining({ filePaths: ["a.ts", "new.ts", "old.ts"] }),
    );
  });

  it("does not push an empty message", async () => {
    useCommitStore.setState({ commitMessage: "" });
    expect(await get().commitAndPush()).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it("reports a failed commit-and-push", async () => {
    request.mockRejectedValueOnce(new Error("rejected"));
    expect(await get().commitAndPush()).toBe(false);
    expect(reportActionError).toHaveBeenCalled();
  });
});

describe("file actions", () => {
  it("rolls a file back", async () => {
    await get().rollbackFile("a.ts");
    expect(request).toHaveBeenCalledWith("rollbackFile", { filePath: "a.ts" });
  });

  it("opens a diff with the staged flag", async () => {
    await get().showDiff("a.ts", true);
    expect(request).toHaveBeenCalledWith("showDiffForWorkingFile", {
      filePath: "a.ts",
      staged: true,
    });
  });

  it("opens the source file", async () => {
    await get().openSourceFile("a.ts");
    expect(request).toHaveBeenCalledWith("openFile", { filePath: "a.ts" });
  });

  it("reports a failed diff and a failed source jump", async () => {
    request.mockRejectedValue(new Error("nope"));
    await get().showDiff("a.ts");
    await get().openSourceFile("a.ts");
    expect(reportActionError).toHaveBeenCalledTimes(2);
  });
});

describe("highlighted files", () => {
  beforeEach(() => {
    useCommitStore.setState({
      changes: [file("a.ts"), file("b.ts"), file("c.ts", { staged: true })],
      highlightedFiles: new Set(["a.ts:false", "b.ts:false"]),
      lastHighlightedKey: "b.ts:false",
    });
  });

  it("prefers the anchor over the whole highlight set", () => {
    expect(
      get()
        .getHighlightedFiles()
        .map((f) => f.path),
    ).toEqual(["b.ts"]);
  });

  it("resolves every highlighted file without an anchor", () => {
    useCommitStore.setState({ lastHighlightedKey: null });
    expect(
      get()
        .getHighlightedFiles()
        .map((f) => f.path),
    ).toEqual(["a.ts", "b.ts"]);
  });

  it("returns nothing when no file is highlighted", () => {
    useCommitStore.setState({
      highlightedFiles: new Set(),
      lastHighlightedKey: null,
    });
    expect(get().getHighlightedFiles()).toEqual([]);
  });

  it("jumps to the highlighted source", async () => {
    get().jumpToHighlightedSource();
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith("openFile", { filePath: "b.ts" }),
    );
  });

  it("does nothing on jump without a highlight", () => {
    useCommitStore.setState({
      highlightedFiles: new Set(),
      lastHighlightedKey: null,
    });
    get().jumpToHighlightedSource();
    expect(request).not.toHaveBeenCalled();
  });

  it("diffs the highlighted file", async () => {
    await get().showDiffHighlighted();
    expect(request).toHaveBeenCalledWith("showDiffForWorkingFile", {
      filePath: "b.ts",
      staged: false,
    });
  });

  it("stages the highlighted file", async () => {
    await get().stageHighlighted();
    expect(request).toHaveBeenCalledWith("stageFile", { filePath: "b.ts" });
  });

  it("rolls the highlighted file back", async () => {
    await get().rollbackHighlighted();
    expect(request).toHaveBeenCalledWith("rollbackFile", { filePath: "b.ts" });
  });

  it("deletes the highlighted files without duplicates", async () => {
    useCommitStore.setState({ lastHighlightedKey: null });
    await get().deleteHighlighted();
    expect(request).toHaveBeenCalledWith("deleteFiles", {
      filePaths: ["a.ts", "b.ts"],
    });
  });

  it("skips the highlighted actions when nothing is highlighted", async () => {
    useCommitStore.setState({
      highlightedFiles: new Set(),
      lastHighlightedKey: null,
    });
    await get().showDiffHighlighted();
    await get().stageHighlighted();
    await get().rollbackHighlighted();
    await get().deleteHighlighted();
    expect(request).not.toHaveBeenCalled();
  });

  it("reports a failed delete", async () => {
    request.mockRejectedValueOnce(new Error("locked"));
    await get().deleteHighlighted();
    expect(reportActionError).toHaveBeenCalled();
  });
});

describe("shelves", () => {
  it("loads the git stashes and the IDEA shelves", async () => {
    request.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "getShelves" ? [{ id: "s1" }] : [{ name: "idea" }],
      ),
    );
    await get().fetchShelves();
    await get().fetchIdeaShelves();
    expect(get().shelves).toEqual([{ id: "s1" }]);
    expect(get().ideaShelves).toEqual([{ name: "idea" }]);
  });

  it("reports a failed shelf load", async () => {
    request.mockRejectedValue(new Error("no"));
    await get().fetchShelves();
    await get().fetchIdeaShelves();
    expect(reportActionError).toHaveBeenCalledTimes(2);
  });

  it("shelves and refreshes both lists", async () => {
    await get().shelveChanges("msg", ["a.ts"]);
    expect(request).toHaveBeenCalledWith("shelveChanges", {
      message: "msg",
      filePaths: ["a.ts"],
    });
    expect(request).toHaveBeenCalledWith("getShelves");
  });

  it("unshelves, deletes a shelf and reports failures", async () => {
    await get().unshelveChanges("stash1");
    expect(request).toHaveBeenCalledWith("unshelveChanges", {
      stashId: "stash1",
      drop: true,
    });
    await get().deleteShelve("stash1");
    expect(request).toHaveBeenCalledWith("deleteShelve", { stashId: "stash1" });
    request.mockRejectedValueOnce(new Error("no"));
    await get().deleteShelve("stash1");
    expect(reportActionError).toHaveBeenCalled();
  });

  it("drives the IDEA shelf variants", async () => {
    await get().ideaShelveChanges("msg");
    expect(request).toHaveBeenCalledWith("ideaShelveChanges", {
      message: "msg",
      filePaths: undefined,
    });
    await get().ideaUnshelveChanges("shelf");
    expect(request).toHaveBeenCalledWith("ideaUnshelveChanges", {
      shelfName: "shelf",
      drop: true,
    });
    await get().deleteIdeaShelf("shelf");
    expect(request).toHaveBeenCalledWith("deleteIdeaShelf", {
      shelfName: "shelf",
    });
  });

  it("unshelves whichever shelf is highlighted", async () => {
    useCommitStore.setState({ highlightedShelfId: "s1" });
    await get().unshelveHighlighted();
    expect(request).toHaveBeenCalledWith("unshelveChanges", {
      stashId: "s1",
      drop: true,
    });
    useCommitStore.setState({
      highlightedShelfId: null,
      highlightedIdeaShelfName: "i1",
    });
    await get().unshelveHighlighted();
    expect(request).toHaveBeenCalledWith("ideaUnshelveChanges", {
      shelfName: "i1",
      drop: true,
    });
  });

  it("ignores unshelve without a highlighted shelf", async () => {
    await get().unshelveHighlighted();
    expect(request).not.toHaveBeenCalled();
  });

  it("tracks the highlighted shelf", () => {
    get().highlightShelf("s2");
    expect(get().highlightedShelfId).toBe("s2");
    get().highlightIdeaShelf("i2");
    expect(get().highlightedIdeaShelfName).toBe("i2");
  });
});

describe("tabs and groups", () => {
  it("loads the matching list when a tab is opened", () => {
    get().setActiveTab("stash");
    expect(get().activeTab).toBe("stash");
    expect(request).toHaveBeenCalledWith("getShelves");
    request.mockClear();
    get().setActiveTab("shelf");
    expect(request).toHaveBeenCalledWith("getIdeaShelves");
  });

  it("does not reload for the changes tab", () => {
    get().setActiveTab("changes");
    expect(request).not.toHaveBeenCalled();
  });

  it("toggles a group and a directory", () => {
    get().toggleGroup("changes");
    expect(get().expandedGroups.has("changes")).toBe(true);
    get().toggleGroup("changes");
    expect(get().expandedGroups.has("changes")).toBe(false);
    get().toggleDir("src");
    expect(get().collapsedDirs.has("src")).toBe(true);
    get().toggleDir("src");
    expect(get().collapsedDirs.has("src")).toBe(false);
  });

  it("expands and collapses every directory", () => {
    get().collapseAllDirs(["src", "lib"]);
    expect([...get().collapsedDirs]).toEqual(["src", "lib"]);
    get().expandAllDirs();
    expect(get().collapsedDirs.size).toBe(0);
  });

  it("remembers the grouping preference and resets the collapsed dirs", () => {
    get().collapseAllDirs(["src"]);
    get().toggleGroupByDirectory();
    expect(get().groupByDirectory).toBe(false);
    expect(get().collapsedDirs.size).toBe(0);
    expect(localStorage.getItem("commitGroupByDirectory")).toBe("false");
  });

  it("toggles the unversioned files", () => {
    get().toggleShowUnversioned();
    expect(get().showUnversioned).toBe(false);
  });
});

describe("AI commit message", () => {
  beforeEach(() => {
    useCommitStore.setState({
      changes: [file("a.ts"), file("b.ts")],
      selectedFiles: new Set(["a.ts:false"]),
      commitMessage: "draft",
    });
  });

  it("fills the box from the generated message", async () => {
    request.mockResolvedValue({ success: true, message: "feat: ai" });
    await get().generateCommitMessage();
    expect(request).toHaveBeenCalledWith("generateCommitMessage", {
      files: [{ path: "a.ts", staged: false, status: "modified" }],
    });
    expect(get().commitMessage).toBe("feat: ai");
    expect(get().aiGenerating).toBe(false);
  });

  it("restores the draft when the user cancels", async () => {
    request.mockResolvedValue({ cancelled: true });
    await get().generateCommitMessage();
    expect(get().commitMessage).toBe("draft");
  });

  it("restores the draft and reports a returned error", async () => {
    request.mockResolvedValue({ error: "no model" });
    await get().generateCommitMessage();
    expect(get().commitMessage).toBe("draft");
    expect(reportActionError).toHaveBeenCalled();
  });

  it("restores the draft when the request throws", async () => {
    request.mockRejectedValue(new Error("boom"));
    await get().generateCommitMessage();
    expect(get().commitMessage).toBe("draft");
    expect(reportActionError).toHaveBeenCalled();
  });

  it("does nothing without a selection", async () => {
    useCommitStore.setState({ selectedFiles: new Set() });
    await get().generateCommitMessage();
    expect(request).not.toHaveBeenCalled();
  });

  it("does nothing while a generation is running", async () => {
    useCommitStore.setState({ aiGenerating: true });
    await get().generateCommitMessage();
    expect(request).not.toHaveBeenCalled();
  });

  it("opens the model picker and cancels a generation", async () => {
    await get().chooseAiModel();
    expect(request).toHaveBeenCalledWith("chooseAiModel");
    await get().cancelCommitMessage();
    expect(request).toHaveBeenCalledWith("cancelCommitMessage");
  });

  it("reports picker and cancel failures", async () => {
    request.mockRejectedValue(new Error("no"));
    await get().chooseAiModel();
    await get().cancelCommitMessage();
    expect(reportActionError).toHaveBeenCalledTimes(2);
  });
});

describe("refresh", () => {
  it("loads changes and both shelf lists", async () => {
    await get().refresh();
    expect(request).toHaveBeenCalledWith("getWorkingTreeChanges");
    expect(request).toHaveBeenCalledWith("getShelves");
    expect(request).toHaveBeenCalledWith("getIdeaShelves");
  });
});

describe("git events", () => {
  it("reloads everything on a commit state change", async () => {
    useCommitStore.setState({
      fetchChanges: vi.fn(),
      fetchShelves: vi.fn(),
      fetchIdeaShelves: vi.fn(),
    });
    eventHandler?.("commitStateChanged");
    expect(get().fetchChanges).toHaveBeenCalled();
    expect(get().fetchShelves).toHaveBeenCalled();
    expect(get().fetchIdeaShelves).toHaveBeenCalled();
  });

  it("only reloads the working tree for a status-only change", () => {
    useCommitStore.setState({
      fetchChanges: vi.fn(),
      fetchShelves: vi.fn(),
      fetchIdeaShelves: vi.fn(),
    });
    eventHandler?.("gitStateChanged", { scope: "status" });
    expect(get().fetchChanges).toHaveBeenCalled();
    expect(get().fetchShelves).not.toHaveBeenCalled();
  });

  it("reloads the shelves for a full git state change", () => {
    useCommitStore.setState({
      fetchChanges: vi.fn(),
      fetchShelves: vi.fn(),
      fetchIdeaShelves: vi.fn(),
    });
    eventHandler?.("gitStateChanged", { scope: "all" });
    expect(get().fetchShelves).toHaveBeenCalled();
    expect(get().fetchIdeaShelves).toHaveBeenCalled();
  });

  it("streams the AI message into the box", () => {
    useCommitStore.setState({ aiGenerating: true, commitMessage: "feat" });
    eventHandler?.("aiCommitMessageDelta", { text: ": ai" });
    expect(get().commitMessage).toBe("feat: ai");
  });

  it("ignores a stream that arrives when no generation is running", () => {
    useCommitStore.setState({ aiGenerating: false, commitMessage: "" });
    eventHandler?.("aiCommitMessageDelta", { text: "leak" });
    expect(get().commitMessage).toBe("");
  });
});
