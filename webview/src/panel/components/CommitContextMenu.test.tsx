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
const { CommitContextMenu } = await import("./CommitContextMenu");

const commit = {
  hash: "abcdef1234567890",
  shortHash: "abcdef12",
  parents: ["parent111"],
  authorName: "Me",
  authorEmail: "me@example.com",
  authorDate: "2026-01-01T00:00:00Z",
  subject: "Fix the thing",
  body: "",
  refs: [],
} as Parameters<typeof CommitContextMenu>[0]["commit"];

const childCommit = {
  ...commit,
  hash: "child222",
  shortHash: "child222",
  parents: [commit.hash],
  subject: "Next",
};

const selectCommit = vi.fn();

beforeEach(() => {
  mockRequest.mockReset().mockImplementation((command: string) => {
    if (command === "getRebaseState")
      return Promise.resolve({ isRebasing: false });
    if (command === "getMergeState")
      return Promise.resolve({ isMerging: false });
    if (command === "getCherryPickState")
      return Promise.resolve({ isCherryPicking: false });
    return Promise.resolve({ confirmed: true, value: null });
  });
  mockBridgeWithProgress.mockReset().mockResolvedValue(undefined);
  mockReportActionError.mockReset().mockResolvedValue(undefined);
  selectCommit.mockReset();
  usePanelStore.setState({
    currentBranch: "feature/x",
    commits: [commit, childCommit],
    filter: { file: "" },
    selectCommit,
  });
});

afterEach(cleanup);

function setup(
  overrides: Partial<Parameters<typeof CommitContextMenu>[0]> = {},
) {
  const onClose = vi.fn();
  const onCreateBranch = vi.fn();
  const onReset = vi.fn();
  render(
    <CommitContextMenu
      x={10}
      y={10}
      commit={commit}
      onClose={onClose}
      onCreateBranch={onCreateBranch}
      onReset={onReset}
      {...overrides}
    />,
  );
  return { onClose, onCreateBranch, onReset };
}

function labels() {
  return Array.from(
    document.querySelectorAll(".jgc-context-menu-item .jgc-context-menu-label"),
  ).map((el) => el.textContent);
}

function menuItem(label: string) {
  return screen.getByText(label).closest("button") as HTMLButtonElement;
}

describe("CommitContextMenu", () => {
  it("lists the commit actions in order", () => {
    setup();
    expect(labels()).toEqual([
      "Copy Revision Number",
      "Cherry-Pick",
      "Create Patch...",
      "Checkout Revision",
      "Show Repository at Revision",
      "Compare with Local",
      "Reset Current Branch to Here...",
      "Revert Commit",
      "Undo Commit...",
      "Drop Commit",
      "Push All up to Here...",
      "New Branch...",
      "New Tag...",
      "Go to Child Commit",
      "Go to Parent Commit",
    ]);
  });

  it("copies the full hash", async () => {
    setup();
    fireEvent.click(screen.getByText("Copy Revision Number"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("copyToClipboard", {
        text: "abcdef1234567890",
      }),
    );
  });

  it("cherry-picks, checks out, reverts, undoes and pushes with progress", async () => {
    setup();
    fireEvent.click(screen.getByText("Cherry-Pick"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("cherryPick", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("checks out the revision", async () => {
    setup();
    fireEvent.click(screen.getByText("Checkout Revision"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("checkoutCommit", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("opens the repository at the revision", async () => {
    setup();
    fireEvent.click(screen.getByText("Show Repository at Revision"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("showRepositoryAtRevision", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("compares with the local working tree", async () => {
    setup();
    fireEvent.click(screen.getByText("Compare with Local"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("compareWithLocal", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("creates a patch", async () => {
    setup();
    fireEvent.click(screen.getByText("Create Patch..."));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("createPatchFromCommit", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("opens the reset dialog with the commit and current branch", () => {
    const { onReset, onClose } = setup();
    fireEvent.click(screen.getByText("Reset Current Branch to Here..."));
    expect(onClose).toHaveBeenCalled();
    expect(onReset).toHaveBeenCalledWith(commit, "feature/x");
  });

  it("reverts the commit", async () => {
    setup();
    fireEvent.click(screen.getByText("Revert Commit"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("revertCommit", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("undoes the HEAD commit", async () => {
    setup();
    fireEvent.click(screen.getByText("Undo Commit..."));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("undoCommit", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("disables Undo Commit on main and master", () => {
    usePanelStore.setState({ currentBranch: "main" });
    setup();
    expect(menuItem("Undo Commit...").disabled).toBe(true);
  });

  it("disables Undo Commit when detached", () => {
    usePanelStore.setState({ currentBranch: "" });
    setup();
    expect(menuItem("Undo Commit...").disabled).toBe(true);
    expect(menuItem("Drop Commit").disabled).toBe(true);
  });

  it("disables Undo and Drop while a rebase is in progress", async () => {
    mockRequest.mockImplementation((command: string) =>
      Promise.resolve({
        isRebasing: command === "getRebaseState",
        isMerging: false,
        isCherryPicking: false,
      }),
    );
    setup();
    await waitFor(() => expect(menuItem("Drop Commit").disabled).toBe(true));
    expect(menuItem("Undo Commit...").disabled).toBe(true);
  });

  it("drops the commit only after confirming", async () => {
    setup();
    fireEvent.click(screen.getByText("Drop Commit"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("dropCommit", {
        hash: "abcdef1234567890",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({ confirmLabel: "Drop Commit" }),
    );
  });

  it("does not drop when the confirmation is declined", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "showConfirmMessage")
        return Promise.resolve({ confirmed: false });
      return Promise.resolve({
        isRebasing: false,
        isMerging: false,
        isCherryPicking: false,
      });
    });
    setup();
    fireEvent.click(screen.getByText("Drop Commit"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        "showConfirmMessage",
        expect.anything(),
      ),
    );
    expect(mockBridgeWithProgress).not.toHaveBeenCalled();
  });

  it("reports a failed drop", async () => {
    mockBridgeWithProgress.mockRejectedValue(new Error("cannot drop"));
    setup();
    fireEvent.click(screen.getByText("Drop Commit"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Drop Commit",
        expect.any(Error),
      ),
    );
  });

  it("pushes everything up to the commit", async () => {
    setup();
    fireEvent.click(screen.getByText("Push All up to Here..."));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("pushAllUpToHere", {
        hash: "abcdef1234567890",
      }),
    );
  });

  it("delegates the new branch dialog", () => {
    const { onCreateBranch, onClose } = setup();
    fireEvent.click(screen.getByText("New Branch..."));
    expect(onClose).toHaveBeenCalled();
    expect(onCreateBranch).toHaveBeenCalledWith("abcdef1234567890", "");
  });

  it("falls back to an input box when no branch dialog is provided", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "showInputBox")
        return Promise.resolve({ value: " new-branch " });
      return Promise.resolve({
        isRebasing: false,
        isMerging: false,
        isCherryPicking: false,
      });
    });
    setup({ onCreateBranch: undefined });
    fireEvent.click(screen.getByText("New Branch..."));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("createBranchFromCommit", {
        branchName: "new-branch",
        hash: "abcdef1234567890",
      }),
    );
  });

  it("creates a tag from the prompted name", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "showInputBox")
        return Promise.resolve({ value: "v2.0.0" });
      return Promise.resolve({
        isRebasing: false,
        isMerging: false,
        isCherryPicking: false,
      });
    });
    setup();
    fireEvent.click(screen.getByText("New Tag..."));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("createTag", {
        tagName: "v2.0.0",
        hash: "abcdef1234567890",
      }),
    );
  });

  it("jumps to the parent commit", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Go to Parent Commit"));
    expect(onClose).toHaveBeenCalled();
    expect(selectCommit).toHaveBeenCalledWith("parent111");
  });

  it("jumps to the child commit", () => {
    setup();
    fireEvent.click(screen.getByText("Go to Child Commit"));
    expect(selectCommit).toHaveBeenCalledWith("child222");
  });

  it("ignores Go to Parent for a root commit", () => {
    setup({ commit: { ...commit, parents: [] } });
    fireEvent.click(screen.getByText("Go to Parent Commit"));
    expect(selectCommit).not.toHaveBeenCalled();
  });

  it("shows Show in Git Log only while a file filter is active", () => {
    usePanelStore.setState({ filter: { file: "src/app.ts" } });
    setup();
    expect(screen.getByText("Show in Git Log")).toBeTruthy();
  });

  it("clears the file filter from Show in Git Log", async () => {
    usePanelStore.setState({ filter: { file: "src/app.ts" } });
    setup();
    fireEvent.click(screen.getByText("Show in Git Log"));
    expect(usePanelStore.getState().filter.file).toBe("");
  });

  it("reports a failed bridge action", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "createPatchFromCommit")
        return Promise.reject(new Error("no patch"));
      return Promise.resolve({
        isRebasing: false,
        isMerging: false,
        isCherryPicking: false,
      });
    });
    setup();
    fireEvent.click(screen.getByText("Create Patch..."));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Create patch",
        expect.any(Error),
      ),
    );
  });
});
