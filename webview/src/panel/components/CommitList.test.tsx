import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const storage = new Map<string, string>();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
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
  CommitContextMenu: ({ commit }: { commit: { hash: string } }) => (
    <div data-testid="commit-menu">{commit.hash}</div>
  ),
}));

vi.mock("./GitResetDialog", () => ({
  GitResetDialog: ({ branchName }: { branchName: string }) => (
    <div data-testid="reset-dialog">{branchName}</div>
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
    expect(screen.getByTestId("commit-menu").textContent).toBe("bbb");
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
});
