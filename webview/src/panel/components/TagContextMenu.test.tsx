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
const { TagContextMenu } = await import("./TagContextMenu");

const tag = { name: "v1.2.0" } as Parameters<typeof TagContextMenu>[0]["tag"];

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({});
  mockBridgeWithProgress.mockReset().mockResolvedValue(undefined);
  mockReportActionError.mockReset().mockResolvedValue(undefined);
  usePanelStore.setState({ currentBranch: "main" });
});

afterEach(cleanup);

function setup(selectedTags = ["v1.2.0"]) {
  const onClose = vi.fn();
  render(
    <TagContextMenu
      x={10}
      y={10}
      tag={tag}
      selectedTags={selectedTags}
      onClose={onClose}
    />,
  );
  return { onClose };
}

function labels() {
  return Array.from(document.querySelectorAll(".jgc-context-menu-item")).map(
    (el) => el.textContent,
  );
}

describe("TagContextMenu", () => {
  it("lists the six single-tag actions in order", () => {
    setup();
    expect(labels()).toEqual([
      "Checkout",
      "Show Diff with Working Tree",
      "Merge 'v1.2.0' into 'main'",
      "New Worktree from 'v1.2.0'...",
      "Push to remote...",
      "Delete",
    ]);
  });

  it("checks the tag out with progress", async () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Checkout"));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("checkoutTag", {
        tagName: "v1.2.0",
      }),
    );
  });

  it("opens the tag diff", async () => {
    setup();
    fireEvent.click(screen.getByText("Show Diff with Working Tree"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("showTagDiff", {
        tagName: "v1.2.0",
      }),
    );
  });

  it("merges only after the confirmation", async () => {
    mockRequest.mockResolvedValue({ confirmed: true });
    setup();
    fireEvent.click(screen.getByText("Merge 'v1.2.0' into 'main'"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("mergeTag", {
        tagName: "v1.2.0",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({
        message: "Merge 'v1.2.0' into 'main'?",
        confirmLabel: "Merge",
      }),
    );
  });

  it("does not merge when the confirmation is declined", async () => {
    mockRequest.mockResolvedValue({ confirmed: false });
    setup();
    fireEvent.click(screen.getByText("Merge 'v1.2.0' into 'main'"));
    await waitFor(() => expect(mockRequest).toHaveBeenCalled());
    expect(mockBridgeWithProgress).not.toHaveBeenCalled();
  });

  it("reports a failed merge", async () => {
    mockRequest.mockResolvedValue({ confirmed: true });
    mockBridgeWithProgress.mockRejectedValue(new Error("conflict"));
    setup();
    fireEvent.click(screen.getByText("Merge 'v1.2.0' into 'main'"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Merge tag",
        expect.any(Error),
      ),
    );
  });

  it("adds a worktree from the prompted path", async () => {
    mockRequest.mockResolvedValue({ value: "../wt" });
    setup();
    fireEvent.click(screen.getByText("New Worktree from 'v1.2.0'..."));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("addWorktree", {
        path: "../wt",
        branch: "v1.2.0",
      }),
    );
  });

  it("asks which remote to push the tag to", async () => {
    mockRequest
      .mockResolvedValueOnce({
        remotes: [
          { name: "origin", url: "a" },
          { name: "fork", url: "b" },
        ],
      })
      .mockResolvedValueOnce({ value: "fork" });
    setup();
    fireEvent.click(screen.getByText("Push to remote..."));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("pushTag", {
        tagName: "v1.2.0",
        remote: "fork",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "showQuickPick",
      expect.objectContaining({
        items: ["origin", "fork"],
        placeHolder: "Push tag 'v1.2.0' to which remote?",
      }),
    );
  });

  it("explains where to add a remote when none exist", async () => {
    mockRequest.mockResolvedValue({ remotes: [] });
    setup();
    fireEvent.click(screen.getByText("Push to remote..."));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("showErrorNotification", {
        message: "No remotes configured — add one under Manage Remotes.",
      }),
    );
    expect(mockBridgeWithProgress).not.toHaveBeenCalled();
  });

  it("pushes nothing when the remote pick is cancelled", async () => {
    mockRequest
      .mockResolvedValueOnce({ remotes: [{ name: "origin", url: "a" }] })
      .mockResolvedValueOnce({ value: null });
    setup();
    fireEvent.click(screen.getByText("Push to remote..."));
    await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(2));
    expect(mockBridgeWithProgress).not.toHaveBeenCalled();
  });

  it("reports a failed push", async () => {
    mockRequest
      .mockResolvedValueOnce({ remotes: [{ name: "origin", url: "a" }] })
      .mockResolvedValueOnce({ value: "origin" });
    mockBridgeWithProgress.mockRejectedValue(new Error("rejected"));
    setup();
    fireEvent.click(screen.getByText("Push to remote..."));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Push tag",
        expect.any(Error),
      ),
    );
  });

  it("deletes the tag after confirming", async () => {
    mockRequest.mockResolvedValue({ confirmed: true });
    setup();
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledWith("deleteTag", {
        tagName: "v1.2.0",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({ message: "Delete tag 'v1.2.0'?" }),
    );
  });

  it("offers only Delete for a multi-selection", () => {
    setup(["v1.2.0", "v1.3.0"]);
    expect(labels()).toEqual(["Delete"]);
  });

  it("deletes every selected tag", async () => {
    mockRequest.mockResolvedValue({ confirmed: true });
    setup(["v1.2.0", "v1.3.0", "v1.4.0"]);
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() =>
      expect(mockBridgeWithProgress).toHaveBeenCalledTimes(3),
    );
    expect(mockBridgeWithProgress).toHaveBeenCalledWith("deleteTag", {
      tagName: "v1.2.0",
    });
    expect(mockBridgeWithProgress).toHaveBeenCalledWith("deleteTag", {
      tagName: "v1.3.0",
    });
    expect(mockBridgeWithProgress).toHaveBeenCalledWith("deleteTag", {
      tagName: "v1.4.0",
    });
    expect(mockRequest).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({ message: "Delete 3 tags?" }),
    );
  });

  it("reports a failed delete", async () => {
    mockRequest.mockResolvedValue({ confirmed: true });
    mockBridgeWithProgress.mockRejectedValue(new Error("tag in use"));
    setup();
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() =>
      expect(mockReportActionError).toHaveBeenCalledWith(
        "Delete tag",
        expect.any(Error),
      ),
    );
  });
});
