import { beforeEach, describe, expect, it, vi } from "vitest";

const mockBridgeRequest = vi.fn();

vi.mock("../bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockBridgeRequest(...args),
    onEvent: () => () => {},
  },
}));

const { useWorktreeStore } = await import("./worktree-store");

function getState() {
  return useWorktreeStore.getState();
}

describe("worktree store", () => {
  beforeEach(() => {
    mockBridgeRequest.mockReset();
    useWorktreeStore.setState({
      worktrees: [],
      loading: false,
      selectedPath: null,
    });
  });

  it("loads the worktree list and clears the loading flag", async () => {
    mockBridgeRequest.mockResolvedValue({
      success: true,
      data: [{ path: "/repo", branch: "main", isMain: true }],
    });

    const pending = getState().fetchWorktrees();
    expect(getState().loading).toBe(true);
    await pending;

    expect(getState().loading).toBe(false);
    expect(getState().worktrees).toEqual([
      { path: "/repo", branch: "main", isMain: true },
    ]);
  });

  it("keeps the previous list when the request fails", async () => {
    mockBridgeRequest.mockResolvedValue({ success: false, error: "nope" });
    useWorktreeStore.setState({ worktrees: [{ path: "/repo" }] as never });

    await getState().fetchWorktrees();
    expect(getState().worktrees).toHaveLength(1);
  });

  it("clears loading even when the bridge throws", async () => {
    mockBridgeRequest.mockRejectedValue(new Error("boom"));
    await expect(getState().fetchWorktrees()).rejects.toThrow("boom");
    expect(getState().loading).toBe(false);
  });

  it("tracks the selected worktree path", () => {
    getState().selectWorktree("/a");
    expect(getState().selectedPath).toBe("/a");
    getState().selectWorktree(null);
    expect(getState().selectedPath).toBeNull();
  });

  it("forwards the setup options when adding a worktree", async () => {
    mockBridgeRequest.mockResolvedValue({ success: true, copied: 2 });

    const result = await getState().addWorktree("/new", "main", "feat", {
      copyIncludes: true,
      setupScript: "/s.sh",
      force: true,
    });

    expect(result).toEqual({ success: true, copied: 2 });
    expect(mockBridgeRequest).toHaveBeenCalledWith("addWorktree", {
      path: "/new",
      branch: "main",
      newBranch: "feat",
      copyIncludes: true,
      setupScript: "/s.sh",
      force: true,
    });
  });

  it("refreshes the list after a successful add", async () => {
    mockBridgeRequest.mockResolvedValue({ success: true });
    await getState().addWorktree("/new", "main");

    expect(mockBridgeRequest.mock.calls.map((c) => c[0])).toEqual([
      "addWorktree",
      "getWorktrees",
    ]);
  });

  it("does not refresh the list when add fails", async () => {
    mockBridgeRequest.mockResolvedValue({ success: false, error: "busy" });
    const result = await getState().addWorktree("/new", "main");

    expect(result.success).toBe(false);
    expect(mockBridgeRequest).toHaveBeenCalledTimes(1);
  });

  it("refreshes after remove and prune", async () => {
    mockBridgeRequest.mockResolvedValue({ success: true });
    await getState().removeWorktree("/gone");
    await getState().pruneWorktrees();

    expect(mockBridgeRequest.mock.calls.map((c) => c[0])).toEqual([
      "removeWorktree",
      "getWorktrees",
      "pruneWorktrees",
      "getWorktrees",
    ]);
  });
});
