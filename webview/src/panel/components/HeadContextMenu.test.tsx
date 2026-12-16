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
  bridge: { request: (...args: unknown[]) => mockRequest(...args) },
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

const { HeadContextMenu } = await import("./HeadContextMenu");

const branch = {
  name: "main",
  isCurrent: true,
  isRemote: false,
} as Parameters<typeof HeadContextMenu>[0]["branch"];

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({ value: null });
  mockBridgeWithProgress.mockReset().mockResolvedValue(undefined);
  mockReportActionError.mockReset().mockResolvedValue(undefined);
});

afterEach(cleanup);

function setup() {
  const onClose = vi.fn();
  const onCreateBranch = vi.fn();
  const onPush = vi.fn();
  render(
    <HeadContextMenu
      x={10}
      y={10}
      branch={branch}
      onClose={onClose}
      onCreateBranch={onCreateBranch}
      onPush={onPush}
    />,
  );
  return { onClose, onCreateBranch, onPush };
}

describe("HeadContextMenu", () => {
  it("lists the six HEAD actions in order", () => {
    setup();
    const labels = Array.from(
      document.querySelectorAll(".jgc-context-menu-item"),
    ).map((el) => el.textContent);
    expect(labels).toEqual([
      'New Branch from "main"...',
      "Show Diff with Working Tree",
      "New Worktree from 'main'...",
      "Update",
      "Push",
      "Rename",
    ]);
  });

  it("starts a new branch from the HEAD branch and closes", () => {
    const { onCreateBranch, onClose } = setup();
    fireEvent.click(screen.getByText('New Branch from "main"...'));
    expect(onCreateBranch).toHaveBeenCalledWith("main", "main-new");
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the diff with the working tree through the bridge", async () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Show Diff with Working Tree"));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("showHeadDiff"),
    );
  });

  it("reports a failed diff instead of swallowing it", async () => {
    mockRequest.mockRejectedValue(new Error("boom"));
    setup();
    fireEvent.click(screen.getByText("Show Diff with Working Tree"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Show diff with working tree",
        expect.any(Error),
      ),
    );
  });

  it("asks for a path and adds a worktree on the HEAD branch", async () => {
    mockRequest.mockResolvedValue({ value: " ../wt " });
    const { onClose } = setup();
    fireEvent.click(screen.getByText("New Worktree from 'main'..."));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("addWorktree", {
        path: "../wt",
        branch: "main",
      }),
    );
  });

  it("does nothing when the worktree path is cancelled", async () => {
    mockRequest.mockResolvedValue({ value: null });
    setup();
    fireEvent.click(screen.getByText("New Worktree from 'main'..."));
    await waitFor(() => expect(mockRequest).toHaveBeenCalled());
    expect(mockBridgeWithProgress).not.toHaveBeenCalled();
  });

  it("reports a failed worktree creation", async () => {
    mockRequest.mockResolvedValue({ value: "../wt" });
    mockBridgeWithProgress.mockRejectedValue(new Error("bad path"));
    setup();
    fireEvent.click(screen.getByText("New Worktree from 'main'..."));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Create worktree",
        expect.any(Error),
      ),
    );
  });

  it("updates the branch with progress", async () => {
    setup();
    fireEvent.click(screen.getByText("Update"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("pullBranch", {
        branchName: "main",
      }),
    );
  });

  it("delegates Push to the caller", () => {
    const { onPush } = setup();
    fireEvent.click(screen.getByText("Push"));
    expect(onPush).toHaveBeenCalledWith("main");
  });

  it("renames the branch from the prompted value", async () => {
    mockRequest.mockResolvedValue({ value: "trunk" });
    setup();
    fireEvent.click(screen.getByText("Rename"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("renameBranch", {
        oldName: "main",
        newName: "trunk",
      }),
    );
  });

  it("skips the rename when the name is unchanged or empty", async () => {
    mockRequest.mockResolvedValue({ value: "main" });
    setup();
    fireEvent.click(screen.getByText("Rename"));
    await waitFor(() => expect(mockRequest).toHaveBeenCalled());
    expect(
      mockRequest.mock.calls.some((call) => call[0] === "renameBranch"),
    ).toBe(false);
  });

  it("reports a failed rename", async () => {
    mockRequest
      .mockResolvedValueOnce({ value: "trunk" })
      .mockRejectedValueOnce(new Error("nope"));
    setup();
    fireEvent.click(screen.getByText("Rename"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Rename",
        expect.any(Error),
      ),
    );
  });
});
