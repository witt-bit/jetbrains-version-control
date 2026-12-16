import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
  reportActionError: vi.fn(),
  runMenuAction: vi.fn(),
  bridgeWithProgress: vi.fn(),
}));

const { useCommitStore } = await import("../../shared/store/commit-store");
const { CommitFileContextMenu } = await import("./CommitFileContextMenu");

type File = Parameters<typeof CommitFileContextMenu>[0]["file"];

const unstaged = { path: "src/app.ts", staged: false, status: "M" } as File;
const staged = { path: "src/app.ts", staged: true, status: "M" } as File;

const spies = {
  stageFile: vi.fn(),
  unstageFile: vi.fn(),
  rollbackFile: vi.fn(),
  showDiff: vi.fn(),
  shelveChanges: vi.fn(),
};

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({});
  for (const spy of Object.values(spies)) spy.mockReset();
  useCommitStore.setState({
    changes: [
      { path: "src/app.ts", staged: false, status: "M" } as File,
      { path: "src/b.ts", staged: false, status: "M" } as File,
      { path: "src/app.ts", staged: true, status: "M" } as File,
    ],
    highlightedFiles: new Set(["src/app.ts:false"]),
    ...spies,
  });
});

afterEach(cleanup);

function setup(file: File = unstaged) {
  const onClose = vi.fn();
  render(<CommitFileContextMenu x={10} y={10} file={file} onClose={onClose} />);
  return { onClose };
}

function labels() {
  return Array.from(document.querySelectorAll(".jgc-context-menu-item")).map(
    (el) => el.textContent?.replace(/(F4|⌘|⌥|Ctrl|Alt|Shift).*$/, "").trim(),
  );
}

describe("CommitFileContextMenu", () => {
  it("lists the unstaged file actions in order", () => {
    setup();
    expect(labels()).toEqual([
      "Show Diff",
      "Jump to Source",
      "Open in System Folder",
      "Show Local History",
      "Add to VCS",
      "Rollback...",
      "Shelve Changes...",
      "Delete...",
    ]);
  });

  it("shows Unstage instead of Add to VCS for a staged file", () => {
    setup(staged);
    expect(labels()).toContain("Unstage");
    expect(labels()).not.toContain("Add to VCS");
  });

  it("shows the diff for the file with its staged flag", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Show Diff"));
    expect(spies.showDiff).toHaveBeenCalledWith("src/app.ts", false);
    expect(onClose).toHaveBeenCalled();
  });

  it("stages an unstaged file and unstages a staged one", () => {
    setup();
    fireEvent.click(screen.getByText("Add to VCS"));
    expect(spies.stageFile).toHaveBeenCalledWith("src/app.ts");

    cleanup();
    setup(staged);
    fireEvent.click(screen.getByText("Unstage"));
    expect(spies.unstageFile).toHaveBeenCalledWith("src/app.ts");
  });

  it("rolls the file back", () => {
    setup();
    fireEvent.click(screen.getByText("Rollback..."));
    expect(spies.rollbackFile).toHaveBeenCalledWith("src/app.ts");
  });

  it("opens the source and reveals it in the system folder", async () => {
    setup();
    fireEvent.click(screen.getByText("Jump to Source"));
    expect(mockRequest).toHaveBeenCalledWith("openFile", {
      filePath: "src/app.ts",
    });

    cleanup();
    setup();
    fireEvent.click(screen.getByText("Open in System Folder"));
    expect(mockRequest).toHaveBeenCalledWith("revealInSystemExplorer", {
      filePath: "src/app.ts",
    });
  });

  it("shows the local history of the file", () => {
    setup();
    fireEvent.click(screen.getByText("Show Local History"));
    expect(mockRequest).toHaveBeenCalledWith("showLocalHistory", {
      filePath: "src/app.ts",
    });
  });

  it("shelves just this file when nothing else is highlighted", () => {
    setup();
    fireEvent.click(screen.getByText("Shelve Changes..."));
    expect(spies.shelveChanges).toHaveBeenCalledWith(expect.any(String), [
      "src/app.ts",
    ]);
  });

  it("shelves every highlighted file, deduplicated", () => {
    useCommitStore.setState({
      highlightedFiles: new Set(["src/app.ts:false", "src/b.ts:false"]),
    });
    setup();
    fireEvent.click(screen.getByText("Shelve Changes..."));
    expect(spies.shelveChanges).toHaveBeenCalledWith(expect.any(String), [
      "src/app.ts",
      "src/b.ts",
    ]);
  });

  it("deletes just this file", () => {
    setup();
    fireEvent.click(screen.getByText("Delete..."));
    expect(mockRequest).toHaveBeenCalledWith("deleteFiles", {
      filePaths: ["src/app.ts"],
    });
  });

  it("deletes every highlighted file, deduplicated", () => {
    useCommitStore.setState({
      highlightedFiles: new Set(["src/app.ts:false", "src/b.ts:false"]),
    });
    setup();
    fireEvent.click(screen.getByText("Delete..."));
    expect(mockRequest).toHaveBeenCalledWith("deleteFiles", {
      filePaths: ["src/app.ts", "src/b.ts"],
    });
  });

  it("reserves the icon column for the whole menu", () => {
    setup();
    expect(document.querySelectorAll(".jgc-context-menu-icon").length).toBe(
      labels().length,
    );
  });
});
