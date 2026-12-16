import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const mockBridgeWithProgress = vi.fn();
const mockReportActionError = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
  bridgeWithProgress: (...args: unknown[]) => mockBridgeWithProgress(...args),
  reportActionError: (...args: unknown[]) => mockReportActionError(...args),
  runMenuAction: async (
    onClose: () => void,
    what: string,
    fn: () => Promise<unknown>,
  ) => {
    onClose();
    try {
      await fn();
    } catch (err) {
      await mockReportActionError(what, err);
    }
  },
}));

const { usePanelStore } = await import("../../shared/store/panel-store");
const { FileContextMenu } = await import("./FileContextMenu");

const file = {
  oldPath: "src/app.ts",
  newPath: "src/app.ts",
  status: "modified",
  isBinary: false,
} as Parameters<typeof FileContextMenu>[0]["file"];

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({ confirmed: true });
  mockBridgeWithProgress.mockReset().mockResolvedValue(undefined);
  mockReportActionError.mockReset().mockResolvedValue(undefined);
  usePanelStore.setState({
    selectedCommitHash: "abc123",
    selectedFilePath: null,
    filter: { file: null },
    openDiffEditor: vi.fn(),
  });
});

afterEach(cleanup);

function setup(f = file) {
  const onClose = vi.fn();
  render(<FileContextMenu x={10} y={10} file={f} onClose={onClose} />);
  return { onClose };
}

function labels() {
  return Array.from(document.querySelectorAll(".jgc-context-menu-item")).map(
    (el) => el.textContent?.replace(/F4.*$/, "").trim(),
  );
}

describe("FileContextMenu", () => {
  it("lists the file actions in order", () => {
    setup();
    expect(labels()).toEqual([
      "Show Diff",
      "Edit Source",
      "Open Repository Version",
      "Revert Selected Files",
      "Cherry-Pick Selected Files",
      "Copy Path",
      "Copy File Name",
      "History Up to Here",
    ]);
  });

  it("reserves the icon column for the whole menu", () => {
    setup();
    // Show Diff, Edit Source, Revert, Cherry-Pick and both Copies have icons;
    // the icon column must still be present on every row.
    expect(document.querySelectorAll(".jgc-context-menu-icon").length).toBe(
      labels().length,
    );
  });

  it("opens the diff editor for the selected commit", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Show Diff"));
    expect(onClose).toHaveBeenCalled();
    expect(usePanelStore.getState().openDiffEditor).toHaveBeenCalledWith(
      "abc123",
      file,
    );
  });

  it("opens the source file", async () => {
    setup();
    fireEvent.click(screen.getByText("Edit Source"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("openFile", {
        filePath: "src/app.ts",
      }),
    );
  });

  it("opens the repository version at the selected commit", async () => {
    setup();
    fireEvent.click(screen.getByText("Open Repository Version"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("openFileAtRevision", {
        filePath: "src/app.ts",
        ref: "abc123",
      }),
    );
  });

  it("reverts after confirming and sends the file status", async () => {
    setup();
    fireEvent.click(screen.getByText("Revert Selected Files"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("revertFileChanges", {
        hash: "abc123",
        filePath: "src/app.ts",
        status: "modified",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({ message: "Revert changes to app.ts?" }),
    );
  });

  it("does not revert when the confirmation is declined", async () => {
    mockRequest.mockResolvedValue({ confirmed: false });
    setup();
    fireEvent.click(screen.getByText("Revert Selected Files"));
    await waitFor(() => expect(mockRequest).toHaveBeenCalled());
    expect(mockBridgeWithProgress).not.toHaveBeenCalled();
  });

  it("reports a failed revert", async () => {
    mockBridgeWithProgress.mockRejectedValue(new Error("dirty"));
    setup();
    fireEvent.click(screen.getByText("Revert Selected Files"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Revert file changes",
        expect.any(Error),
      ),
    );
  });

  it("cherry-picks the file after confirming", async () => {
    setup();
    fireEvent.click(screen.getByText("Cherry-Pick Selected Files"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith(
        "cherryPickFileChanges",
        { hash: "abc123", filePath: "src/app.ts" },
      ),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({ message: "Apply changes from app.ts?" }),
    );
  });

  it("reports a failed cherry-pick", async () => {
    mockBridgeWithProgress.mockRejectedValue(new Error("conflict"));
    setup();
    fireEvent.click(screen.getByText("Cherry-Pick Selected Files"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Cherry-pick file changes",
        expect.any(Error),
      ),
    );
  });

  it("copies the full path", async () => {
    setup();
    fireEvent.click(screen.getByText("Copy Path"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("copyToClipboard", {
        text: "src/app.ts",
      }),
    );
  });

  it("copies only the file name", async () => {
    setup();
    fireEvent.click(screen.getByText("Copy File Name"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("copyToClipboard", {
        text: "app.ts",
      }),
    );
  });

  it("filters the history by this file", () => {
    setup();
    fireEvent.click(screen.getByText("History Up to Here"));
    expect(usePanelStore.getState().filter.file).toBe("src/app.ts");
  });

  it("falls back to the old path for a deleted file", async () => {
    setup({
      oldPath: "src/gone.ts",
      newPath: "",
      status: "deleted",
      isBinary: false,
    } as Parameters<typeof FileContextMenu>[0]["file"]);
    fireEvent.click(screen.getByText("Copy Path"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("copyToClipboard", {
        text: "src/gone.ts",
      }),
    );
  });

  it("skips commit-scoped actions when no commit is selected", () => {
    usePanelStore.setState({ selectedCommitHash: null });
    setup();
    fireEvent.click(screen.getByText("Revert Selected Files"));
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
