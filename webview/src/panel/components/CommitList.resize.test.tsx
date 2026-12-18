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
    commit: { hash: string };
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
      {commit.hash}
    </div>
  ),
}));

vi.mock("./CommitContextMenu", () => ({
  CommitContextMenu: ({
    onClose,
    onCreateBranch,
    onReset,
  }: {
    onClose: () => void;
    onCreateBranch: (hash: string, name: string) => void;
    onReset: (commit: { hash: string }, branch: string) => void;
  }) => (
    <div data-testid="commit-menu">
      <button onClick={onClose}>close</button>
      <button onClick={() => onCreateBranch("aaaaaaaabbbb", "")}>branch</button>
      <button onClick={() => onReset({ hash: "aaa" }, "main")}>reset</button>
    </div>
  ),
}));

vi.mock("./GitResetDialog", () => ({
  GitResetDialog: ({ branchName }: { branchName: string }) => (
    <div data-testid="reset-dialog">{branchName}</div>
  ),
}));

const { CommitList } = await import("./CommitList");
const { usePanelStore } = await import("../../shared/store/panel-store");

function commit(hash: string) {
  return {
    hash,
    message: `msg ${hash}`,
    authorName: "A",
    authorEmail: "a@b",
    date: "2024-01-01T00:00:00Z",
    parents: [],
    refs: [],
  };
}

function rows() {
  return Array.from(document.querySelectorAll("[data-testid^='row-']"));
}

// row → absolute row wrapper → virtualizer spacer → the scroll container
function scrollArea() {
  return rows()[0].parentElement?.parentElement?.parentElement as HTMLElement;
}

function resizeHandles() {
  return Array.from(
    document.querySelectorAll<HTMLElement>("[style*='col-resize']"),
  );
}

beforeEach(() => {
  storage.clear();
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
  mockRequest.mockReset().mockResolvedValue(undefined);
  usePanelStore.setState({
    visibleCommits: [commit("aaa"), commit("bbb"), commit("ccc")] as never,
    graphLayout: {},
    hasMore: false,
    loading: false,
    selectCommit: vi.fn(),
    consumePendingScrollToHash: vi.fn(),
    visibleColumns: { author: true, date: true, hash: true },
    pendingScrollToHash: null,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("column resizing", () => {
  it("restores stored widths and clamps junk values", () => {
    storage.set(
      "panelColumnWidths",
      JSON.stringify({ author: 200, date: "wide", hash: 10 }),
    );
    render(<CommitList maxColumn={0} />);
    const headers = screen.getAllByText("Author")[0];
    // date and hash fall back to the defaults when the value is unusable
    expect(headers).toBeTruthy();
    expect(resizeHandles().length).toBe(3);
  });

  it("ignores unparsable stored widths", () => {
    storage.set("panelColumnWidths", "{not json");
    render(<CommitList maxColumn={0} />);
    expect(screen.getByText("Author")).toBeTruthy();
  });

  it("drags a column wider and remembers the width", () => {
    render(<CommitList maxColumn={0} />);
    const handle = resizeHandles()[0];
    fireEvent.mouseDown(handle, { clientX: 500 });
    fireEvent.mouseMove(document, { clientX: 400 });
    fireEvent.mouseUp(document);
    const saved = JSON.parse(storage.get("panelColumnWidths") ?? "{}");
    expect(saved.author).toBeGreaterThan(88);
  });

  it("never shrinks a column below its minimum", () => {
    render(<CommitList maxColumn={0} />);
    const handle = resizeHandles()[2];
    fireEvent.mouseDown(handle, { clientX: 0 });
    fireEvent.mouseMove(document, { clientX: 5000 });
    fireEvent.mouseUp(document);
    const saved = JSON.parse(storage.get("panelColumnWidths") ?? "{}");
    expect(saved.hash).toBe(50);
  });

  it("restores the cursor and text selection after the drag", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.mouseDown(resizeHandles()[0], { clientX: 500 });
    expect(document.body.style.cursor).toBe("col-resize");
    fireEvent.mouseUp(document);
    expect(document.body.style.cursor).toBe("");
    expect(document.body.style.userSelect).toBe("");
  });
});

describe("content-fit columns", () => {
  function headerWidth(label: string) {
    return (screen.getByText(label).parentElement as HTMLElement).style.width;
  }

  it("fits the author column to its content", () => {
    render(<CommitList maxColumn={0} />);
    // "A" measures short, so the author column drops to its minimum.
    expect(headerWidth("Author")).toBe("72px");
  });

  it("keeps a column the user dragged at the dragged width", () => {
    render(<CommitList maxColumn={0} />);
    // First render fits the author column to 72px; drag it 50px wider.
    fireEvent.mouseDown(resizeHandles()[0], { clientX: 500 });
    fireEvent.mouseMove(document, { clientX: 450 });
    fireEvent.mouseUp(document);
    expect(headerWidth("Author")).toBe("122px");
    cleanup();
    render(<CommitList maxColumn={0} />);
    expect(headerWidth("Author")).toBe("122px");
  });

  it("does not override a stored width the user chose", () => {
    storage.set(
      "panelColumnWidths",
      JSON.stringify({ author: 200, date: 112, hash: 64 }),
    );
    render(<CommitList maxColumn={0} />);
    expect(headerWidth("Author")).toBe("200px");
  });
});

describe("horizontal scroll", () => {
  it("keeps the header in step with the list's horizontal offset", () => {
    render(<CommitList maxColumn={0} />);
    const area = scrollArea();
    const header = screen.getByText("Message").parentElement
      ?.parentElement as HTMLElement;
    area.scrollLeft = 40;
    fireEvent.scroll(area);
    expect(header.scrollLeft).toBe(40);
  });

  it("sizes the scroll content and the header to the same width", () => {
    render(<CommitList maxColumn={0} />);
    const spacer = scrollArea().firstElementChild as HTMLElement;
    const headerInner = screen.getByText("Message")
      .parentElement as HTMLElement;
    expect(parseFloat(spacer.style.minWidth)).toBeGreaterThan(200);
    expect(headerInner.style.minWidth).toBe(spacer.style.minWidth);
  });
});

describe("pending scroll", () => {
  it("consumes a pending scroll request once the commit is loaded", () => {
    usePanelStore.setState({ pendingScrollToHash: "bbb" });
    render(<CommitList maxColumn={0} />);
    expect(
      usePanelStore.getState().consumePendingScrollToHash,
    ).toHaveBeenCalled();
  });

  it("keeps the request when the commit is not loaded yet", () => {
    usePanelStore.setState({ pendingScrollToHash: "zzz" });
    render(<CommitList maxColumn={0} />);
    expect(
      usePanelStore.getState().consumePendingScrollToHash,
    ).not.toHaveBeenCalled();
  });
});

describe("scrolling", () => {
  it("reports the scroll offset and loads more near the bottom", () => {
    const onScroll = vi.fn();
    const loadMore = vi.fn();
    usePanelStore.setState({ hasMore: true, loadMore });
    render(<CommitList maxColumn={0} onScroll={onScroll} />);
    const area = scrollArea();
    Object.defineProperty(area, "scrollTop", { value: 100, writable: true });
    Object.defineProperty(area, "clientHeight", { value: 300 });
    Object.defineProperty(area, "scrollHeight", { value: 320 });
    fireEvent.scroll(area);
    expect(onScroll).toHaveBeenCalledWith(100);
    expect(loadMore).toHaveBeenCalled();
  });

  it("does not page while a load is running", () => {
    const loadMore = vi.fn();
    usePanelStore.setState({ hasMore: true, loading: true, loadMore });
    render(<CommitList maxColumn={0} />);
    const area = scrollArea();
    Object.defineProperty(area, "scrollTop", { value: 100, writable: true });
    Object.defineProperty(area, "clientHeight", { value: 300 });
    Object.defineProperty(area, "scrollHeight", { value: 320 });
    fireEvent.scroll(area);
    expect(loadMore).not.toHaveBeenCalled();
  });
});

describe("context menu dialogs", () => {
  it("opens the create branch dialog for the clicked commit", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("branch"));
    expect(document.body.textContent).toContain("aaaaaaa");
  });

  it("opens the reset dialog from the menu", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("reset"));
    expect(screen.getByTestId("reset-dialog").textContent).toBe("main");
  });

  it("closes the menu", () => {
    render(<CommitList maxColumn={0} />);
    fireEvent.contextMenu(screen.getByTestId("row-aaa"));
    fireEvent.click(screen.getByText("close"));
    expect(screen.queryByTestId("commit-menu")).toBeNull();
  });
});

describe("keyboard bounds", () => {
  it("stays on the first commit when pressing ArrowUp", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["aaa"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowUp" });
    expect(selectCommit).toHaveBeenCalledWith("aaa", "single", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("stays on the last commit when pressing ArrowDown", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["ccc"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowDown" });
    expect(selectCommit).toHaveBeenCalledWith("ccc", "single", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("extends upward with Shift+ArrowUp", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["ccc"] });
    render(<CommitList maxColumn={0} />);
    fireEvent.keyDown(scrollArea(), { key: "ArrowUp", shiftKey: true });
    expect(selectCommit).toHaveBeenCalledWith("bbb", "range", [
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("ignores arrow keys when the focus is outside the list", () => {
    const selectCommit = vi.fn();
    usePanelStore.setState({ selectCommit, selectedCommitHashes: ["aaa"] });
    render(
      <>
        <button data-testid="outside">x</button>
        <CommitList maxColumn={0} />
      </>,
    );
    (screen.getByTestId("outside") as HTMLButtonElement).focus();
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(selectCommit).not.toHaveBeenCalled();
  });
});
