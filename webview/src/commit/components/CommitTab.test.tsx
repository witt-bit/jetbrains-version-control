import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let handlers: Array<(event: string) => void> = [];
const request = vi.fn().mockResolvedValue(undefined);

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => request(...args),
    onEvent: (handler: (event: string) => void) => {
      handlers.push(handler);
      return () => {
        handlers = handlers.filter((h) => h !== handler);
      };
    },
  },
}));

vi.mock("./Toolbar", () => ({
  Toolbar: ({
    onRefresh,
    onShelve,
    onRollback,
  }: {
    onRefresh: () => void;
    onShelve: () => void;
    onRollback: () => void;
  }) => (
    <div data-testid="toolbar">
      <button type="button" onClick={onRefresh}>
        refresh
      </button>
      <button type="button" onClick={onShelve}>
        shelve
      </button>
      <button type="button" onClick={onRollback}>
        rollback
      </button>
    </div>
  ),
}));

vi.mock("./CommitMessageArea", () => ({
  CommitMessageArea: () => <div data-testid="message-area" />,
}));

vi.mock("./CommitFileContextMenu", () => ({
  CommitFileContextMenu: ({
    file,
    onClose,
  }: {
    file: { path: string };
    onClose: () => void;
  }) => (
    <div data-testid="file-context-menu">
      {file.path}
      <button
        type="button"
        data-testid="file-menu-close"
        aria-label="close"
        onClick={onClose}
      />
    </div>
  ),
}));

vi.mock("./FileItem", () => ({
  FileItem: ({
    file,
    selected,
    highlighted,
    onToggle,
    onClick,
    onContextMenu,
    onStage,
    onUnstage,
    onShowDiff,
    onJumpToSource,
    onOpenFile,
  }: {
    file: { path: string; staged: boolean };
    selected: boolean;
    highlighted: boolean;
    onToggle: () => void;
    onClick: (e: React.MouseEvent) => void;
    onContextMenu: (e: React.MouseEvent) => void;
    onStage?: () => void;
    onUnstage?: () => void;
    onShowDiff: () => void;
    onJumpToSource: () => void;
    onOpenFile: () => void;
  }) => (
    <div
      data-testid={`file-${file.path}`}
      data-selected={String(selected)}
      data-highlighted={String(highlighted)}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <button
        type="button"
        data-testid={`toggle-${file.path}`}
        onClick={onToggle}
      >
        toggle
      </button>
      {onStage ? (
        <button
          type="button"
          data-testid={`stage-${file.path}`}
          onClick={onStage}
        >
          stage
        </button>
      ) : null}
      {onUnstage ? (
        <button
          type="button"
          data-testid={`unstage-${file.path}`}
          onClick={onUnstage}
        >
          unstage
        </button>
      ) : null}
      <button
        type="button"
        data-testid={`diff-${file.path}`}
        onClick={onShowDiff}
      >
        diff
      </button>
      <button
        type="button"
        data-testid={`source-${file.path}`}
        onClick={onJumpToSource}
      >
        source
      </button>
      <button
        type="button"
        data-testid={`open-${file.path}`}
        onClick={onOpenFile}
      >
        open
      </button>
    </div>
  ),
}));

const { CommitTab } = await import("./CommitTab");
const { useCommitStore } = await import("../../shared/store/commit-store");

const storeActions = {
  toggleGroup: vi.fn(),
  toggleFileSelection: vi.fn(),
  setFileKeys: vi.fn(),
  highlightFile: vi.fn(),
  showDiff: vi.fn().mockResolvedValue(undefined),
  openSourceFile: vi.fn().mockResolvedValue(undefined),
  fetchChanges: vi.fn().mockResolvedValue(undefined),
  ideaShelveChanges: vi.fn().mockResolvedValue(undefined),
  stageFile: vi.fn().mockResolvedValue(undefined),
  unstageFile: vi.fn().mockResolvedValue(undefined),
  stageFiles: vi.fn().mockResolvedValue(undefined),
  unstageFiles: vi.fn().mockResolvedValue(undefined),
  jumpToHighlightedSource: vi.fn(),
  showDiffHighlighted: vi.fn().mockResolvedValue(undefined),
  stageHighlighted: vi.fn().mockResolvedValue(undefined),
  rollbackHighlighted: vi.fn().mockResolvedValue(undefined),
  deleteHighlighted: vi.fn().mockResolvedValue(undefined),
  unshelveHighlighted: vi.fn().mockResolvedValue(undefined),
  toggleGroupByDirectory: vi.fn(),
  toggleDir: vi.fn(),
};

function setState(overrides: Record<string, unknown> = {}) {
  useCommitStore.setState({
    ...storeActions,
    changes: [],
    selectedFiles: new Set<string>(),
    highlightedFiles: new Set<string>(),
    expandedGroups: new Set(["changes", "unversioned", "staged", "conflicts"]),
    groupByDirectory: false,
    showUnversioned: true,
    collapsedDirs: new Set<string>(),
    ...overrides,
  } as never);
}

beforeEach(() => {
  handlers = [];
  request.mockClear();
  for (const fn of Object.values(storeActions)) {
    if (typeof fn === "function" && "mockClear" in fn) fn.mockClear();
  }
  setState();
});

afterEach(() => {
  cleanup();
});

describe("CommitTab", () => {
  it("shows an empty state with no changes", () => {
    render(<CommitTab />);
    expect(screen.getByText("No changes detected")).toBeTruthy();
  });

  it("groups files by kind", () => {
    setState({
      changes: [
        { path: "a.ts", status: "modified", staged: false },
        { path: "b.ts", status: "added", staged: true },
        { path: "c.ts", status: "untracked", staged: false },
        { path: "d.ts", status: "conflicted", staged: false },
      ],
    });
    render(<CommitTab />);
    expect(screen.getByText("Changes")).toBeTruthy();
    expect(screen.getByText("Staged")).toBeTruthy();
    expect(screen.getByText("Unversioned Files")).toBeTruthy();
    expect(screen.getByText("Merge Conflicts")).toBeTruthy();
    expect(screen.getByTestId("file-a.ts")).toBeTruthy();
    expect(screen.getByTestId("file-b.ts")).toBeTruthy();
  });

  it("hides unversioned files when the toggle is off", () => {
    setState({
      showUnversioned: false,
      changes: [{ path: "c.ts", status: "untracked", staged: false }],
    });
    render(<CommitTab />);
    expect(screen.queryByText("Unversioned Files")).toBeNull();
  });

  it("collapses a group when its header is clicked", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("Changes"));
    expect(storeActions.toggleGroup).toHaveBeenCalledWith("changes");
  });

  it("hides the rows of a collapsed group", () => {
    setState({
      expandedGroups: new Set(["unversioned", "staged"]),
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    expect(screen.queryByTestId("file-a.ts")).toBeNull();
  });

  it("stages every file of a group from the header button", () => {
    setState({
      changes: [
        { path: "a.ts", status: "modified", staged: false },
        { path: "b.ts", status: "modified", staged: false },
      ],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getAllByTitle("Stage all")[0]);
    expect(storeActions.stageFiles).toHaveBeenCalledWith(["a.ts", "b.ts"]);
  });

  it("unstage every file of the staged group", () => {
    setState({
      changes: [{ path: "b.ts", status: "added", staged: true }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTitle("Unstage all"));
    expect(storeActions.unstageFiles).toHaveBeenCalledWith(["b.ts"]);
  });

  it("selects the whole group from its checkbox", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(document.querySelectorAll(".commit-group-checkbox")[0]);
    expect(storeActions.setFileKeys).toHaveBeenCalledWith(["a.ts:false"], true);
  });

  it("opens the conflicts panel from the resolve link", () => {
    setState({
      changes: [{ path: "d.ts", status: "conflicted", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("Resolve"));
    expect(request).toHaveBeenCalledWith("openConflictsPanel");
  });

  it("highlights a file on click", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTestId("file-a.ts"));
    expect(storeActions.highlightFile).toHaveBeenCalledWith(
      "a.ts:false",
      "single",
      ["a.ts:false"],
    );
  });

  it("opens the file context menu", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.contextMenu(screen.getByTestId("file-a.ts"));
    expect(screen.getByTestId("file-context-menu").textContent).toBe("a.ts");
  });

  it("stages and unstages from the row action", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTestId("stage-a.ts"));
    expect(storeActions.stageFile).toHaveBeenCalledWith("a.ts");
  });

  it("shows a directory tree when grouping by directory", () => {
    setState({
      groupByDirectory: true,
      changes: [{ path: "src/a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    expect(screen.getByText("src")).toBeTruthy();
    expect(screen.getByTestId("file-a.ts")).toBeTruthy();
  });

  it("hides the files of a collapsed directory", () => {
    setState({
      groupByDirectory: true,
      collapsedDirs: new Set(["src"]),
      changes: [{ path: "src/a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    expect(screen.queryByTestId("file-a.ts")).toBeNull();
  });

  it("shows the conflict resolve link only for conflicts", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    expect(screen.queryByText("Resolve")).toBeNull();
  });

  it("refreshes the changes from the toolbar", () => {
    render(<CommitTab />);
    fireEvent.click(screen.getByText("refresh"));
    expect(storeActions.fetchChanges).toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith("refreshGitState");
  });

  it("shelves the selected files", async () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
      selectedFiles: new Set(["a.ts:false"]),
    });
    render(<CommitTab />);
    await act(async () => {
      fireEvent.click(screen.getByText("shelve"));
    });
    expect(storeActions.ideaShelveChanges).toHaveBeenCalledWith(
      "Shelved changes",
      ["a.ts"],
    );
  });

  it("does nothing when shelving with no selection", async () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    await act(async () => {
      fireEvent.click(screen.getByText("shelve"));
    });
    expect(storeActions.ideaShelveChanges).not.toHaveBeenCalled();
  });

  it("rolls back the highlighted files", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
      highlightedFiles: new Set(["a.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("rollback"));
    expect(request).toHaveBeenCalledWith("openRollbackPanel", {
      files: [{ path: "a.ts", status: "modified", staged: false }],
    });
  });

  it("falls back to every file when rolling back without a highlight", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("rollback"));
    expect(request).toHaveBeenCalledWith("openRollbackPanel", {
      files: [{ path: "a.ts", status: "modified", staged: false }],
    });
  });

  it("dispatches the shortcut events when focused", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    render(<CommitTab />);
    await act(async () => {
      for (const handler of handlers) handler("jumpToSourceRequested");
      for (const handler of handlers) handler("showDiffRequested");
      for (const handler of handlers) handler("stageFileRequested");
      for (const handler of handlers) handler("rollbackFileRequested");
      for (const handler of handlers) handler("deleteFileRequested");
      for (const handler of handlers) handler("unshelveChangesRequested");
      for (const handler of handlers)
        handler("toggleGroupByDirectoryRequested");
    });
    expect(storeActions.jumpToHighlightedSource).toHaveBeenCalled();
    expect(storeActions.showDiffHighlighted).toHaveBeenCalled();
    expect(storeActions.stageHighlighted).toHaveBeenCalled();
    expect(storeActions.rollbackHighlighted).toHaveBeenCalled();
    expect(storeActions.deleteHighlighted).toHaveBeenCalled();
    expect(storeActions.unshelveHighlighted).toHaveBeenCalled();
    expect(storeActions.toggleGroupByDirectory).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("ignores shortcut events when the webview is not focused", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    render(<CommitTab />);
    await act(async () => {
      for (const handler of handlers) handler("jumpToSourceRequested");
    });
    expect(storeActions.jumpToHighlightedSource).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("publishes the focus context key", () => {
    render(<CommitTab />);
    expect(request).toHaveBeenCalledWith("setContext", {
      key: "jgc.commitPanelFocused",
      value: expect.any(Boolean),
    });
  });

  it("opens a file from its row", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTestId("open-a.ts"));
    expect(storeActions.openSourceFile).toHaveBeenCalledWith("a.ts");
  });

  it("shows the diff of a file from its row", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTestId("diff-a.ts"));
    expect(storeActions.showDiff).toHaveBeenCalledWith("a.ts", false);
  });

  it("runs every row action from a flat file group", async () => {
    setState({
      changes: [
        { path: "a.ts", status: "modified", staged: false },
        { path: "b.ts", status: "added", staged: true },
      ],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTestId("toggle-a.ts"));
    expect(storeActions.toggleFileSelection).toHaveBeenCalledWith("a.ts:false");
    await act(async () => {
      fireEvent.click(screen.getByTestId("diff-a.ts"));
    });
    expect(storeActions.showDiff).toHaveBeenCalledWith("a.ts", false);
    fireEvent.click(screen.getByTestId("source-a.ts"));
    expect(storeActions.openSourceFile).toHaveBeenCalledWith("a.ts");
    fireEvent.click(screen.getByTestId("open-a.ts"));
    expect(storeActions.openSourceFile).toHaveBeenCalledWith("a.ts");
    fireEvent.click(screen.getByTestId("unstage-b.ts"));
    expect(storeActions.unstageFile).toHaveBeenCalledWith("b.ts");
  });

  it("closes the file context menu", () => {
    setState({
      changes: [{ path: "a.ts", status: "modified", staged: false }],
    });
    render(<CommitTab />);
    fireEvent.contextMenu(screen.getByTestId("file-a.ts"));
    expect(screen.getByTestId("file-context-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("file-menu-close"));
    expect(screen.queryByTestId("file-context-menu")).toBeNull();
  });

  it("toggles the staged, unversioned and conflict groups", () => {
    setState({
      changes: [
        { path: "a.ts", status: "modified", staged: false },
        { path: "b.ts", status: "added", staged: true },
        { path: "c.ts", status: "untracked", staged: false },
        { path: "d.ts", status: "conflicted", staged: false },
      ],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("Staged"));
    fireEvent.click(screen.getByText("Unversioned Files"));
    fireEvent.click(screen.getByText("Merge Conflicts"));
    expect(storeActions.toggleGroup).toHaveBeenCalledWith("staged");
    expect(storeActions.toggleGroup).toHaveBeenCalledWith("unversioned");
    expect(storeActions.toggleGroup).toHaveBeenCalledWith("conflicts");
  });

  it("compacts nested directories and drives the directory tree actions", async () => {
    setState({
      groupByDirectory: true,
      changes: [
        { path: "src/git/x/a.ts", status: "modified", staged: false },
        { path: "other/c.ts", status: "modified", staged: false },
        { path: "root.ts", status: "modified", staged: false },
      ],
    });
    render(<CommitTab />);
    expect(screen.getByText("src/git/x")).toBeTruthy();
    expect(screen.getByText("other")).toBeTruthy();

    const dirRows = Array.from(document.querySelectorAll(".commit-dir-row"));
    const srcRow = dirRows.find((r) =>
      r.textContent?.includes("src/git/x"),
    ) as HTMLElement;
    expect(srcRow.textContent).toContain("1 file");
    fireEvent.click(srcRow);
    expect(storeActions.toggleDir).toHaveBeenCalledWith("src/git/x");

    const checkbox = srcRow.querySelector(
      ".commit-dir-checkbox",
    ) as HTMLInputElement;
    fireEvent.click(checkbox);
    expect(storeActions.setFileKeys).toHaveBeenCalledWith(
      ["src/git/x/a.ts:false"],
      true,
    );

    const stageBtn = srcRow.querySelector(
      ".commit-file-action-btn",
    ) as HTMLElement;
    fireEvent.click(stageBtn);
    expect(storeActions.stageFiles).toHaveBeenCalledWith(["src/git/x/a.ts"]);

    fireEvent.contextMenu(srcRow);
    expect(screen.getByText("Rollback...")).toBeTruthy();
    fireEvent.click(screen.getByText("Rollback..."));
    expect(request).toHaveBeenCalledWith("rollbackFiles", {
      filePaths: ["src/git/x/a.ts"],
    });

    fireEvent.contextMenu(srcRow);
    fireEvent.click(screen.getByText("Open in System Folder"));
    expect(request).toHaveBeenCalledWith("revealInSystemExplorer", {
      filePath: "src/git/x/a.ts",
    });

    fireEvent.contextMenu(srcRow);
    fireEvent.click(screen.getByText(/Delete/));
    expect(request).toHaveBeenCalledWith("deleteFiles", {
      filePaths: ["src/git/x/a.ts"],
    });
  });

  it("selects and deselects a directory from its checkbox", () => {
    setState({
      groupByDirectory: true,
      changes: [{ path: "src/a.ts", status: "modified", staged: false }],
    });
    const { rerender } = render(<CommitTab />);
    const row = document.querySelector(".commit-dir-row") as HTMLElement;
    fireEvent.click(row.querySelector(".commit-dir-checkbox") as HTMLElement);
    expect(storeActions.setFileKeys).toHaveBeenCalledWith(
      ["src/a.ts:false"],
      true,
    );

    setState({
      groupByDirectory: true,
      selectedFiles: new Set(["src/a.ts:false"]),
      changes: [{ path: "src/a.ts", status: "modified", staged: false }],
    });
    rerender(<CommitTab />);
    const row2 = document.querySelector(".commit-dir-row") as HTMLElement;
    fireEvent.click(row2.querySelector(".commit-dir-checkbox") as HTMLElement);
    expect(storeActions.setFileKeys).toHaveBeenCalledWith(
      ["src/a.ts:false"],
      false,
    );
  });

  it("unstages a whole staged directory", () => {
    setState({
      groupByDirectory: true,
      changes: [{ path: "src/a.ts", status: "added", staged: true }],
    });
    render(<CommitTab />);
    const row = document.querySelector(".commit-dir-row") as HTMLElement;
    fireEvent.click(
      row.querySelector(".commit-file-action-btn") as HTMLElement,
    );
    expect(storeActions.unstageFiles).toHaveBeenCalledWith(["src/a.ts"]);
  });

  it("runs file row callbacks inside the directory tree", async () => {
    setState({
      groupByDirectory: true,
      changes: [
        { path: "src/a.ts", status: "modified", staged: false },
        { path: "src/b.ts", status: "added", staged: true },
      ],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByTestId("toggle-a.ts"));
    expect(storeActions.toggleFileSelection).toHaveBeenCalledWith(
      "src/a.ts:false",
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId("diff-a.ts"));
    });
    expect(storeActions.showDiff).toHaveBeenCalledWith("src/a.ts", false);
    fireEvent.click(screen.getByTestId("source-a.ts"));
    expect(storeActions.openSourceFile).toHaveBeenCalledWith("src/a.ts");
    fireEvent.click(screen.getByTestId("open-a.ts"));
    expect(storeActions.openSourceFile).toHaveBeenCalledWith("src/a.ts");
    fireEvent.click(screen.getByTestId("file-a.ts"));
    expect(storeActions.highlightFile).toHaveBeenCalledWith(
      "src/a.ts:false",
      "single",
      expect.any(Array),
    );
    fireEvent.contextMenu(screen.getByTestId("file-a.ts"));
    expect(screen.getByTestId("file-context-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("unstage-b.ts"));
    expect(storeActions.unstageFile).toHaveBeenCalledWith("src/b.ts");
  });

  it("navigates the file list with the keyboard", () => {
    setState({
      changes: [
        { path: "a.ts", status: "modified", staged: false },
        { path: "b.ts", status: "modified", staged: false },
      ],
      highlightedFiles: new Set(["a.ts:false"]),
    });
    render(<CommitTab />);
    const list = document.querySelector(".commit-group-files") as HTMLElement;
    fireEvent.keyDown(list, { key: "ArrowDown" });
    const keys = ["a.ts:false", "b.ts:false"];
    expect(storeActions.highlightFile).toHaveBeenLastCalledWith(
      "b.ts:false",
      "single",
      keys,
    );
    fireEvent.keyDown(list, { key: "ArrowDown", shiftKey: true });
    expect(storeActions.highlightFile).toHaveBeenLastCalledWith(
      "b.ts:false",
      "range",
      keys,
    );
    fireEvent.keyDown(list, { key: "ArrowUp" });
    expect(storeActions.highlightFile).toHaveBeenLastCalledWith(
      "a.ts:false",
      "single",
      keys,
    );
    fireEvent.keyDown(list, { key: "ArrowUp", shiftKey: true });
    expect(storeActions.highlightFile).toHaveBeenLastCalledWith(
      "a.ts:false",
      "range",
      keys,
    );
    fireEvent.keyDown(list, { key: "Enter" });
    expect(storeActions.highlightFile).toHaveBeenCalledTimes(4);
  });
});
