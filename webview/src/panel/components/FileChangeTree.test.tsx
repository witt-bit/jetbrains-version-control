import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffFile } from "../../shared/types/git";

const mockRequest = vi.fn();
let eventHandler: ((event: string) => void) | null = null;

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: (handler: (event: string) => void) => {
      eventHandler = handler;
      return () => {};
    },
  },
  reportActionError: (...args: unknown[]) => vi.fn(...args),
}));

const { usePanelStore } = await import("../../shared/store/panel-store");
const { FileChangeTree } = await import("./FileChangeTree");

const files: DiffFile[] = [
  { oldPath: "", newPath: "src/app.ts", status: "modified" },
  { oldPath: "", newPath: "src/util.ts", status: "added" },
  { oldPath: "", newPath: "README.md", status: "deleted" },
];

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue(undefined);
  usePanelStore.setState({
    commitFiles: files,
    selectedFilePath: null,
    selectedCommitHash: "abc123",
    filter: {},
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function calls(command: string) {
  return mockRequest.mock.calls.filter((c) => c[0] === command);
}

function rows() {
  return document.querySelectorAll(".selectable-row").length;
}

function headerButtons() {
  return Array.from(document.querySelectorAll("button"));
}

describe("FileChangeTree", () => {
  it("asks for a commit when there are no files", () => {
    usePanelStore.setState({ commitFiles: [] });
    render(<FileChangeTree />);
    expect(
      screen.getByText("Select a commit to see file changes"),
    ).toBeTruthy();
  });

  it("lists the changed files in the tree", () => {
    render(<FileChangeTree />);
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText("util.ts")).toBeTruthy();
    expect(screen.getByText("README.md")).toBeTruthy();
  });

  it("shows only the filtered file and names it when the filter misses", () => {
    usePanelStore.setState({ filter: { file: "src/app.ts" } });
    render(<FileChangeTree />);
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.queryByText("README.md")).toBeNull();
  });

  it("explains when the file filter matches nothing", () => {
    usePanelStore.setState({ filter: { file: "src/nope.ts" } });
    render(<FileChangeTree />);
    expect(screen.getByText("No changes in commit nope.ts")).toBeTruthy();
  });

  it("selects a file on single click without opening a diff", () => {
    render(<FileChangeTree />);
    fireEvent.click(screen.getByText("README.md"));
    expect(usePanelStore.getState().selectedFilePath).toBe("README.md");
    expect(calls("openDiffEditor")).toHaveLength(0);
  });

  it("opens the diff editor for the selected commit on double click", () => {
    vi.useFakeTimers();
    render(<FileChangeTree />);
    fireEvent.click(screen.getByText("app.ts"), { detail: 2 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    vi.useRealTimers();
    const [, params] = calls("openDiffEditor")[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(params.commit).toBe("abc123");
    expect(params.filePath).toBe("src/app.ts");
    expect(params.fileList).toHaveLength(3);
  });

  it("does not open a diff without a selected commit", () => {
    vi.useFakeTimers();
    usePanelStore.setState({ selectedCommitHash: null });
    render(<FileChangeTree />);
    fireEvent.click(screen.getByText("app.ts"), { detail: 2 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    vi.useRealTimers();
    expect(calls("openDiffEditor")).toHaveLength(0);
  });

  it("jumps to source on triple click", () => {
    vi.useFakeTimers();
    render(<FileChangeTree />);
    fireEvent.click(screen.getByText("util.ts"), { detail: 3 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    vi.useRealTimers();
    expect(calls("openFile")[0]).toEqual([
      "openFile",
      { filePath: "src/util.ts" },
    ]);
  });

  it("switches between tree and flat view", () => {
    render(<FileChangeTree />);
    // Tree view adds a folder row for src/ on top of the three files.
    expect(rows()).toBe(4);
    // Two header buttons: tree then flat.
    fireEvent.click(headerButtons()[1]);
    expect(rows()).toBe(3);
    // Flat view keeps the directory as a hint next to the file name.
    expect(screen.getAllByText("src").length).toBe(2);
  });

  it("goes back to the tree view from the flat list", () => {
    render(<FileChangeTree />);
    fireEvent.click(headerButtons()[1]);
    expect(rows()).toBe(3);
    fireEvent.click(headerButtons()[0]);
    expect(rows()).toBe(4);
  });

  it("opens the file context menu on right click", () => {
    render(<FileChangeTree />);
    fireEvent.contextMenu(screen.getByText("README.md"), {
      clientX: 10,
      clientY: 20,
    });
    expect(document.querySelector(".jgc-context-menu")).toBeTruthy();
  });

  it("jumps to the selected file on the jump event when focused", () => {
    usePanelStore.setState({ selectedFilePath: "src/util.ts" });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    render(<FileChangeTree />);
    eventHandler?.("jumpToSourceRequested");
    expect(calls("openFile")[0]).toEqual([
      "openFile",
      { filePath: "src/util.ts" },
    ]);
  });

  it("ignores the jump event from another panel", () => {
    usePanelStore.setState({ selectedFilePath: "src/util.ts" });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    render(<FileChangeTree />);
    eventHandler?.("jumpToSourceRequested");
    expect(calls("openFile")).toHaveLength(0);
  });

  it("ignores unrelated events", () => {
    usePanelStore.setState({ selectedFilePath: "src/util.ts" });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    render(<FileChangeTree />);
    eventHandler?.("somethingElse");
    expect(calls("openFile")).toHaveLength(0);
  });
});
