import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn().mockResolvedValue(undefined);

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => request(...args),
    onEvent: () => () => {},
  },
}));

vi.mock("./Toolbar", () => ({
  Toolbar: ({
    onRefresh,
    onRollback,
  }: {
    onRefresh: () => void;
    onRollback: () => void;
  }) => (
    <div>
      <button type="button" onClick={onRefresh}>
        refresh
      </button>
      <button type="button" onClick={onRollback}>
        rollback
      </button>
    </div>
  ),
}));

vi.mock("./CommitMessageArea", () => ({
  CommitMessageArea: () => null,
}));

vi.mock("./CommitFileContextMenu", () => ({
  CommitFileContextMenu: () => <div data-testid="file-menu" />,
}));

vi.mock("./FileItem", () => ({
  FileItem: ({
    file,
    onClick,
    onContextMenu,
  }: {
    file: { path: string; staged: boolean };
    onClick: (e: React.MouseEvent) => void;
    onContextMenu: (e: React.MouseEvent) => void;
  }) => (
    <div
      data-testid={`file-${file.path}`}
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e);
      }}
    />
  ),
}));

const { CommitTab } = await import("./CommitTab");
const { useCommitStore } = await import("../../shared/store/commit-store");

const actions = {
  toggleGroup: vi.fn(),
  toggleFileSelection: vi.fn(),
  setFileKeys: vi.fn(),
  highlightFile: vi.fn(),
  showDiff: vi.fn(),
  openSourceFile: vi.fn(),
  fetchChanges: vi.fn(),
  ideaShelveChanges: vi.fn(),
  stageFile: vi.fn(),
  unstageFile: vi.fn(),
  stageFiles: vi.fn(),
  unstageFiles: vi.fn(),
  jumpToHighlightedSource: vi.fn(),
  showDiffHighlighted: vi.fn(),
  stageHighlighted: vi.fn(),
  rollbackHighlighted: vi.fn(),
  deleteHighlighted: vi.fn(),
  unshelveHighlighted: vi.fn(),
  toggleGroupByDirectory: vi.fn(),
};

function setState(overrides: Record<string, unknown> = {}) {
  useCommitStore.setState({
    ...actions,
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

const twoFiles = [
  { path: "src/a.ts", status: "modified", staged: false },
  { path: "src/b.ts", status: "modified", staged: false },
];

function groupFiles() {
  return document.querySelector(".commit-group-files") as HTMLElement;
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  request.mockClear();
  setState();
});

afterEach(() => cleanup());

describe("group checkbox", () => {
  it("selects every file in the group", () => {
    setState({ changes: twoFiles });
    render(<CommitTab />);
    fireEvent.click(
      document.querySelector(".commit-group-checkbox") as HTMLInputElement,
    );
    expect(actions.setFileKeys).toHaveBeenCalledWith(
      ["src/a.ts:false", "src/b.ts:false"],
      true,
    );
  });

  it("clears the group when everything is already selected", () => {
    setState({
      changes: twoFiles,
      selectedFiles: new Set(["src/a.ts:false", "src/b.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.click(
      document.querySelector(".commit-group-checkbox") as HTMLInputElement,
    );
    expect(actions.setFileKeys).toHaveBeenCalledWith(
      ["src/a.ts:false", "src/b.ts:false"],
      false,
    );
  });

  it("marks the box indeterminate for a partial selection", () => {
    setState({ changes: twoFiles, selectedFiles: new Set(["src/a.ts:false"]) });
    render(<CommitTab />);
    const box = document.querySelector(
      ".commit-group-checkbox",
    ) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
  });

  it("does not toggle the group when the box is clicked", () => {
    setState({ changes: twoFiles });
    render(<CommitTab />);
    fireEvent.click(
      document.querySelector(".commit-group-checkbox") as HTMLInputElement,
    );
    expect(actions.toggleGroup).not.toHaveBeenCalled();
  });
});

describe("file keyboard navigation", () => {
  it("lands on the first file when nothing is highlighted", () => {
    setState({ changes: twoFiles });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowDown" });
    expect(actions.highlightFile).toHaveBeenCalledWith(
      "src/a.ts:false",
      "single",
      ["src/a.ts:false", "src/b.ts:false"],
    );
  });

  it("moves to the next file", () => {
    setState({
      changes: twoFiles,
      highlightedFiles: new Set(["src/a.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowDown" });
    expect(actions.highlightFile).toHaveBeenCalledWith(
      "src/b.ts:false",
      "single",
      expect.any(Array),
    );
  });

  it("does not run past the last file", () => {
    setState({
      changes: twoFiles,
      highlightedFiles: new Set(["src/b.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowDown" });
    expect(actions.highlightFile).toHaveBeenCalledWith(
      "src/b.ts:false",
      "single",
      expect.any(Array),
    );
  });

  it("extends the range with Shift+ArrowDown", () => {
    setState({
      changes: twoFiles,
      highlightedFiles: new Set(["src/a.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowDown", shiftKey: true });
    expect(actions.highlightFile).toHaveBeenCalledWith(
      "src/b.ts:false",
      "range",
      expect.any(Array),
    );
  });

  it("walks up with ArrowUp and stays on the first file", () => {
    setState({
      changes: twoFiles,
      highlightedFiles: new Set(["src/a.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowUp" });
    expect(actions.highlightFile).toHaveBeenCalledWith(
      "src/a.ts:false",
      "single",
      expect.any(Array),
    );
  });

  it("uses the last highlighted file as the anchor", () => {
    setState({
      changes: twoFiles,
      highlightedFiles: new Set(["src/a.ts:false", "src/b.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowUp" });
    expect(actions.highlightFile).toHaveBeenCalledWith(
      "src/a.ts:false",
      "single",
      expect.any(Array),
    );
  });

  it("ignores other keys", () => {
    setState({ changes: twoFiles });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "a" });
    expect(actions.highlightFile).not.toHaveBeenCalled();
  });

  it("does nothing when the group has no visible files", () => {
    setState({
      changes: twoFiles,
      groupByDirectory: true,
      collapsedDirs: new Set(["src"]),
    });
    render(<CommitTab />);
    fireEvent.keyDown(groupFiles(), { key: "ArrowDown" });
    expect(actions.highlightFile).not.toHaveBeenCalled();
  });
});

describe("directory grouping", () => {
  it("opens the directory menu on a folder row", () => {
    setState({ changes: twoFiles, groupByDirectory: true });
    render(<CommitTab />);
    fireEvent.contextMenu(document.querySelector(".commit-dir-row") as Element);
    expect(document.querySelector(".jgc-context-menu")).toBeTruthy();
  });

  it("closes the file menu when a folder menu opens", () => {
    setState({ changes: twoFiles, groupByDirectory: true });
    render(<CommitTab />);
    // directory rows show the leaf name only
    fireEvent.contextMenu(screen.getByTestId("file-a.ts"));
    expect(screen.getByTestId("file-menu")).toBeTruthy();
    fireEvent.contextMenu(document.querySelector(".commit-dir-row") as Element);
    expect(screen.queryByTestId("file-menu")).toBeNull();
  });
});

describe("toolbar actions", () => {
  it("refreshes the changes and the git state", () => {
    render(<CommitTab />);
    fireEvent.click(screen.getByText("refresh"));
    expect(actions.fetchChanges).toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith("refreshGitState");
  });

  it("rolls back the highlighted files", () => {
    setState({
      changes: twoFiles,
      highlightedFiles: new Set(["src/b.ts:false"]),
    });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("rollback"));
    expect(request).toHaveBeenCalledWith("openRollbackPanel", {
      files: [{ path: "src/b.ts", status: "modified", staged: false }],
    });
  });

  it("rolls back every change when nothing is highlighted", () => {
    setState({ changes: twoFiles });
    render(<CommitTab />);
    fireEvent.click(screen.getByText("rollback"));
    expect(request).toHaveBeenCalledWith("openRollbackPanel", {
      files: [
        { path: "src/a.ts", status: "modified", staged: false },
        { path: "src/b.ts", status: "modified", staged: false },
      ],
    });
  });
});

describe("stage all", () => {
  it("deduplicates a path that is both staged and unstaged", () => {
    setState({
      changes: [
        { path: "src/a.ts", status: "modified", staged: false },
        { path: "src/a.ts", status: "modified", staged: true },
      ],
    });
    render(<CommitTab />);
    fireEvent.click(screen.getAllByTitle("Stage all")[0]);
    expect(actions.stageFiles).toHaveBeenCalledWith(["src/a.ts"]);
  });
});
