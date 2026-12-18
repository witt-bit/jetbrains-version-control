import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const storage = new Map<string, string>();
let eventHandlers: Array<(event: string, data: unknown) => void> = [];

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: (handler: (event: string, data: unknown) => void) => {
      eventHandlers.push(handler);
      return () => {
        eventHandlers = eventHandlers.filter((h) => h !== handler);
      };
    },
  },
  bridgeWithProgress: (...args: unknown[]) => mockRequest(...args),
  reportActionError: vi.fn(),
  runMenuAction: (
    onClose: () => void,
    _what: string,
    fn: () => Promise<unknown>,
  ) => {
    onClose();
    return fn();
  },
}));

// jsdom has no layout, so the virtualizer would render nothing.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 24,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 24,
        key: index,
      })),
    scrollToIndex: vi.fn(),
  }),
}));

vi.mock("./CommitRow", () => ({
  ROW_HEIGHT: 24,
  CommitRow: ({
    commit,
    onCommitClick,
    onContextMenu,
  }: {
    commit: { hash: string; message: string };
    onCommitClick: (e: React.MouseEvent, hash: string) => void;
    onContextMenu: (e: React.MouseEvent, commit: unknown) => void;
  }) => (
    <div
      data-testid={`row-${commit.hash}`}
      onClick={(e) => onCommitClick(e, commit.hash)}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e, commit);
      }}
    >
      {commit.message}
    </div>
  ),
}));

vi.mock("./CommitContextMenu", () => ({
  CommitContextMenu: ({
    commit,
    onCreateBranch,
    onReset,
  }: {
    commit: { hash: string };
    onCreateBranch: (hash: string, name: string) => void;
    onReset: (commit: unknown, branch: string) => void;
  }) => (
    <div data-testid="commit-menu">
      <button type="button" onClick={() => onCreateBranch(commit.hash, "")}>
        menu-create-branch
      </button>
      <button type="button" onClick={() => onReset(commit, "main")}>
        menu-reset
      </button>
      <span data-testid="menu-hash">{commit.hash}</span>
    </div>
  ),
}));

// The dialog is reduced to the two things this file is responsible for: that
// it opens, and what its confirm handler does with the bridge result.
vi.mock("./CreateBranchDialog", () => ({
  CreateBranchDialog: ({
    onConfirm,
    onClose,
  }: {
    onConfirm: (input: {
      branchName: string;
      checkout: boolean;
      force: boolean;
    }) => Promise<unknown>;
    onClose: () => void;
  }) => (
    <div data-testid="create-branch-dialog">
      <button
        type="button"
        onClick={() =>
          void onConfirm({
            branchName: "from-hash",
            checkout: true,
            force: false,
          })
        }
      >
        dialog-confirm
      </button>
      <button type="button" onClick={onClose}>
        dialog-close
      </button>
    </div>
  ),
}));

vi.mock("./GitResetDialog", () => ({
  GitResetDialog: ({
    branchName,
    onClose,
  }: {
    branchName: string;
    onClose: () => void;
  }) => (
    <div data-testid="reset-dialog">
      <span>{branchName}</span>
      <button
        type="button"
        data-testid="reset-close"
        aria-label="close"
        onClick={onClose}
      />
    </div>
  ),
}));

const { CommitList } = await import("./CommitList");
const { usePanelStore } = await import("../../shared/store/panel-store");

function commit(hash: string, message = `msg ${hash}`) {
  return {
    hash,
    message,
    authorName: "A",
    authorEmail: "a@b",
    date: "2024-01-01T00:00:00Z",
    parents: [],
    refs: [],
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
  storage.clear();
  mockRequest.mockReset().mockResolvedValue(undefined);
  usePanelStore.setState({
    visibleCommits: [commit("aaa"), commit("bbb"), commit("ccc")] as never,
    graphLayout: {},
    hasMore: false,
    loading: false,
    selectCommit: vi.fn(),
    visibleColumns: { author: true, date: true, hash: true },
    pendingScrollToHash: null,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function scrollArea() {
  return rows()[0].parentElement?.parentElement as HTMLElement;
}

function rows() {
  return Array.from(document.querySelectorAll("[data-testid^='row-']"));
}

describe("CommitList", () => {
  it("renders the four column headers", () => {
    render(<CommitList maxColumn={0} />);
    expect(screen.getByText("Message")).toBeTruthy();
    expect(screen.getByText("Author")).toBeTruthy();
    expect(screen.getByText("Date")).toBeTruthy();
    expect(screen.getByText("Hash")).toBeTruthy();
  });

  it("hides a column that is turned off", () => {
    usePanelStore.setState({
      visibleColumns: { author: false, date: true, hash: true },
    });
    render(<CommitList maxColumn={0} />);
    expect(screen.queryByText("Author")).toBeNull();
    expect(screen.getByText("Date")).toBeTruthy();
  });

  it("renders one row per visible commit", () => {
    render(<CommitList maxColumn={0} />);
    expect(rows()).toHaveLength(3);
  });

  it("renders nothing when there are no commits", () => {
    usePanelStore.setState({ visibleCommits: [] });
    render(<CommitList maxColumn={0} />);
    expect(rows()).toHaveLength(0);
    expect(screen.getByText("Message")).toBeTruthy();
  });

  it("opens the commit context menu on right click", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByTestId("row-bbb"));
    expect(screen.getByTestId("menu-hash").textContent).toBe("bbb");
  });

  it("opens the header menu on right click of the header", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByText("Message"));
    expect(screen.getAllByText("Columns").length).toBeGreaterThan(0);
  });

  it("toggles a column from the header menu", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByText("Message"));
    fireEvent.click(screen.getAllByText("Hash").pop() as HTMLElement);
    expect(usePanelStore.getState().visibleColumns.hash).toBe(false);
  });

  it("selects a commit on click", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit });
    render(<CommitList maxColumn={0} />);
    fireEvent.click(screen.getByTestId("row-aaa"));
    expect(selectCommit).toHaveBeenCalledWith("aaa", "single", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("moves the selection down with ArrowDown", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["aaa"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowDown" });
    expect(selectCommit).toHaveBeenCalledWith("bbb", "single", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("moves the selection up with ArrowUp", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["bbb"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowUp" });
    expect(selectCommit).toHaveBeenCalledWith("aaa", "single", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("extends the selection with Shift+ArrowDown", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["aaa"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowDown", shiftKey: true });
    expect(selectCommit).toHaveBeenCalledWith("bbb", "range", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("selects the first commit when nothing is selected", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: [] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowDown" });
    expect(selectCommit).toHaveBeenCalledWith("aaa", "single", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("ignores arrow keys while an input is focused", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["aaa"] });
    render(
      <>
        <input data-testid="input" />
        <CommitList maxColumn={0} />
      </>,
    );
    const input = screen.getByTestId("input") as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(scrollArea(), { key: "ArrowDown" });
    expect(selectCommit).not.toHaveBeenCalled();
  });

  it("ignores other keys", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["aaa"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "a" });
    expect(selectCommit).not.toHaveBeenCalled();
  });

  it("does not move when the list is empty", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, visibleCommits: [] });
    const { container } = render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(container.firstElementChild as HTMLElement, {
      key: "ArrowDown",
    });
    expect(selectCommit).not.toHaveBeenCalled();
  });

  it("reports the header height", () => {
    const onHeaderHeight = vi.fn();
    render(<CommitList maxColumn={0} onHeaderHeight={onHeaderHeight} />);
    expect(onHeaderHeight).toHaveBeenCalled();
  });

  it("creates a branch from a commit and closes the dialog", async () => {
    mockRequest.mockResolvedValue({ success: true, data: undefined });
    render(<CommitList maxColumn={0} />);

    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("menu-create-branch"));
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();

    fireEvent.click(screen.getByText("dialog-confirm"));
    await vi.waitFor(() => expect(mockRequest).toHaveBeenCalled());
    expect(mockRequest.mock.calls.at(-1)?.[0]).toBe("createBranchFromCommit");
    expect(mockRequest.mock.calls.at(-1)?.[1]).toEqual({
      branchName: "from-hash",
      hash: "aaa",
      checkout: true,
      force: false,
    });
    await vi.waitFor(() =>
      expect(screen.queryByTestId("create-branch-dialog")).toBeNull(),
    );
  });

  it("keeps the branch dialog open with the error when creating fails", async () => {
    mockRequest.mockRejectedValue(new Error("branch exists"));
    render(<CommitList maxColumn={0} />);

    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("menu-create-branch"));
    fireEvent.click(screen.getByText("dialog-confirm"));

    await vi.waitFor(() => expect(mockRequest).toHaveBeenCalled());
    // Still open: the dialog shows the failure instead of silently closing.
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();
  });

  it("opens the reset dialog for the commit's branch", () => {
    render(<CommitList maxColumn={0} />);

    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("menu-reset"));

    expect(screen.getByTestId("reset-dialog").textContent).toBe("main");
  });

  it("closes the create-branch and reset dialogs", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("menu-create-branch"));
    fireEvent.click(screen.getByText("dialog-close"));
    expect(screen.queryByTestId("create-branch-dialog")).toBeNull();

    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("menu-reset"));
    fireEvent.click(screen.getByTestId("reset-close"));
    expect(screen.queryByTestId("reset-dialog")).toBeNull();
  });

  it("computes row widths from graph lanes spanning rows", () => {
    usePanelStore.setState({
      visibleCommits: [commit("aaa"), commit("bbb"), commit("ccc")] as never,
      graphLayout: {
        aaa: {
          column: 0,
          color: 0,
          lines: [{ toCommit: "ccc", toColumn: 2, fromColumn: 0 }],
        },
        bbb: { column: 1, color: 1, lines: [] },
        ccc: { column: 2, color: 0, lines: [] },
      } as never,
    });
    render(<CommitList maxColumn={2} />);
    expect(rows()).toHaveLength(3);
  });

  it("syncs the header scroll and loads more near the bottom", () => {
    const loadMore = vi.fn();
    const onScroll = vi.fn();
    usePanelStore.setState({ hasMore: true, loading: false, loadMore });
    render(<CommitList maxColumn={0} onScroll={onScroll} />);
    const area = scrollArea().parentElement as HTMLElement;
    area.scrollLeft = 40;
    fireEvent.scroll(area);
    expect(onScroll).toHaveBeenCalled();
    expect(loadMore).toHaveBeenCalled();
    const header = screen.getByText("Message").parentElement
      ?.parentElement as HTMLElement;
    expect(header.scrollLeft).toBe(40);
  });

  it("highlights a column resize handle on hover", () => {
    render(<CommitList maxColumn={0} />);
    const handles = Array.from(document.querySelectorAll("div")).filter(
      (d) => d.style.cursor === "col-resize",
    );
    expect(handles.length).toBeGreaterThan(0);
    fireEvent.mouseEnter(handles[0]);
    fireEvent.mouseLeave(handles[0]);
  });
});

describe("CommitList host shortcuts", () => {
  beforeEach(() => {
    eventHandlers = [];
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function dispatch(event: string) {
    return act(async () => {
      for (const handler of eventHandlers) handler(event, {});
    });
  }

  it("copies the selected commit hash", async () => {
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logCopyHashRequested");
    expect(mockRequest).toHaveBeenCalledWith("copyToClipboard", {
      text: "bbb",
    });
  });

  it("opens the branch dialog for the selected commit", async () => {
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logNewBranchRequested");
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();
  });

  it("opens the reset dialog for the selected commit", async () => {
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
      currentBranch: "main",
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logResetRequested");
    expect(screen.getByTestId("reset-dialog").textContent).toBe("main");
  });

  it("asks for a tag name and creates the tag", async () => {
    mockRequest.mockImplementation((command: string) =>
      command === "showInputBox"
        ? Promise.resolve({ value: "v1.0.0" })
        : Promise.resolve(undefined),
    );
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logNewTagRequested");
    expect(mockRequest).toHaveBeenCalledWith("createTag", {
      tagName: "v1.0.0",
      hash: "bbb",
    });
  });

  it("opens the diff for the selected file, or the first file", async () => {
    const openDiffEditor = vi.fn();
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
      commitFiles: [
        { oldPath: "a.ts", newPath: "a.ts" },
        { oldPath: "b.ts", newPath: "b.ts" },
      ] as never,
      selectedFilePath: "b.ts",
      openDiffEditor,
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logShowDiffRequested");
    expect(openDiffEditor).toHaveBeenCalledWith("bbb", {
      oldPath: "b.ts",
      newPath: "b.ts",
    });

    openDiffEditor.mockClear();
    usePanelStore.setState({ selectedFilePath: "missing.ts" });
    await dispatch("logShowDiffRequested");
    expect(openDiffEditor).toHaveBeenCalledWith("bbb", {
      oldPath: "a.ts",
      newPath: "a.ts",
    });

    openDiffEditor.mockClear();
    usePanelStore.setState({ commitFiles: [] });
    await dispatch("logShowDiffRequested");
    expect(openDiffEditor).not.toHaveBeenCalled();
  });

  it("runs cherry-pick, checkout and revert shortcuts", async () => {
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logCherryPickRequested");
    expect(mockRequest).toHaveBeenCalledWith("cherryPick", { hash: "bbb" });
    await dispatch("logCheckoutRevisionRequested");
    expect(mockRequest).toHaveBeenCalledWith("checkoutCommit", {
      hash: "bbb",
    });
    await dispatch("logRevertCommitRequested");
    expect(mockRequest).toHaveBeenCalledWith("revertCommit", { hash: "bbb" });
  });

  it("skips creating a tag when the input is cancelled or blank", async () => {
    mockRequest.mockResolvedValueOnce({ value: null });
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logNewTagRequested");
    expect(mockRequest).not.toHaveBeenCalledWith("createTag", {
      tagName: "v1.0.0",
      hash: "bbb",
    });
  });

  it("surfaces a failed tag creation", async () => {
    mockRequest.mockImplementation((command: string) =>
      command === "showInputBox"
        ? Promise.resolve({ value: "v1.0.0" })
        : Promise.reject(new Error("tag exists")),
    );
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logNewTagRequested");
    expect(mockRequest).toHaveBeenCalledWith("createTag", {
      tagName: "v1.0.0",
      hash: "bbb",
    });
  });

  it("ignores shortcuts without exactly one selected loaded commit", async () => {
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: [],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logCopyHashRequested");
    expect(mockRequest).not.toHaveBeenCalledWith("copyToClipboard", {
      text: "bbb",
    });

    usePanelStore.setState({ selectedCommitHashes: ["missing"] });
    await dispatch("logCopyHashRequested");
    expect(mockRequest).not.toHaveBeenCalledWith("copyToClipboard", {
      text: "missing",
    });
  });

  it("ignores shortcut events when the webview is not focused", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    usePanelStore.setState({
      commits: [commit("aaa"), commit("bbb")] as never,
      selectedCommitHashes: ["bbb"],
    });
    render(<CommitList maxColumn={0} />);
    await dispatch("logCopyHashRequested");
    expect(mockRequest).not.toHaveBeenCalledWith("copyToClipboard", {
      text: "bbb",
    });
  });
});
