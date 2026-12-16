import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
let eventHandlers: Array<(event: string) => void> = [];

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: (handler: (event: string) => void) => {
      eventHandlers.push(handler);
      return () => {
        eventHandlers = eventHandlers.filter((h) => h !== handler);
      };
    },
  },
}));

vi.mock("./components/CommitTab", () => ({
  CommitTab: () => <div data-testid="commit-tab" />,
}));
vi.mock("./components/IdeaShelfTab", () => ({
  IdeaShelfTab: () => <div data-testid="shelf-tab" />,
}));
vi.mock("./components/ShelfTab", () => ({
  ShelfTab: () => <div data-testid="stash-tab" />,
}));

const { CommitApp } = await import("./App");
const { useCommitStore } = await import("../shared/store/commit-store");

const fetchChanges = vi.fn();
const fetchShelves = vi.fn();
const fetchIdeaShelves = vi.fn();

beforeEach(() => {
  eventHandlers = [];
  mockRequest.mockReset().mockImplementation(async (command: string) => {
    if (command === "getRebaseState") return { isRebasing: false };
    if (command === "getCherryPickState") return { isCherryPicking: false };
    if (command === "getMergeState") return { isMerging: false };
    return undefined;
  });
  for (const fn of [fetchChanges, fetchShelves, fetchIdeaShelves])
    fn.mockClear();
  useCommitStore.setState({
    activeTab: "commit",
    setActiveTab: useCommitStore.getState().setActiveTab,
    loading: false,
    fetchChanges,
    fetchShelves,
    fetchIdeaShelves,
  });
});

afterEach(() => {
  cleanup();
});

describe("CommitApp", () => {
  it("fetches changes, shelves and idea shelves on mount", () => {
    render(<CommitApp />);
    expect(fetchChanges).toHaveBeenCalledTimes(1);
    expect(fetchShelves).toHaveBeenCalledTimes(1);
    expect(fetchIdeaShelves).toHaveBeenCalledTimes(1);
  });

  it("renders the three tabs and defaults to Commit", () => {
    render(<CommitApp />);
    expect(screen.getByText("Commit")).toBeTruthy();
    expect(screen.getByText("Shelf")).toBeTruthy();
    expect(screen.getByText("Stash")).toBeTruthy();
    expect(screen.getByTestId("commit-tab")).toBeTruthy();
  });

  it("switches to the shelf tab", () => {
    render(<CommitApp />);
    fireEvent.click(screen.getByText("Shelf"));
    expect(useCommitStore.getState().activeTab).toBe("shelf");
    expect(screen.getByTestId("shelf-tab")).toBeTruthy();
  });

  it("switches to the stash tab", () => {
    render(<CommitApp />);
    fireEvent.click(screen.getByText("Stash"));
    expect(screen.getByTestId("stash-tab")).toBeTruthy();
  });

  it("hides all banners when no operation is in progress", async () => {
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.queryByText(/Rebasing/)).toBeNull();
    expect(screen.queryByText(/Merging/)).toBeNull();
    expect(screen.queryByText(/Cherry-picking/)).toBeNull();
  });

  it("shows the rebase banner with branch and progress", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState")
        return {
          isRebasing: true,
          branchName: "feat",
          step: 2,
          totalSteps: 5,
        };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      return { isMerging: false };
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.getByText("Rebasing feat (2/5)")).toBeTruthy();
  });

  it("falls back to the generic rebase label without a branch", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: true };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      return { isMerging: false };
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.getByText("Rebasing...")).toBeTruthy();
  });

  it("continues and aborts a rebase", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: true };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      return { isMerging: false };
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(document.querySelector(".rebase-continue") as HTMLElement);
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("rebaseAction", {
      action: "continue",
    });
    fireEvent.click(document.querySelector(".rebase-abort") as HTMLElement);
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("rebaseAction", {
      action: "abort",
    });
  });

  it("reports a failing rebase action", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: true };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      if (command === "rebaseAction") throw new Error("boom");
      return { isMerging: false };
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(document.querySelector(".rebase-continue") as HTMLElement);
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("showErrorNotification", {
      message: "boom",
    });
  });

  it("shows the cherry-pick banner with the short hash", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: false };
      if (command === "getCherryPickState")
        return {
          isCherryPicking: true,
          cherryPickHead: "1234567890abcdef",
        };
      return { isMerging: false };
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.getByText("Cherry-picking 1234567")).toBeTruthy();
  });

  it("shows the generic cherry-pick label without a hash", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: false };
      if (command === "getCherryPickState") return { isCherryPicking: true };
      return { isMerging: false };
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.getByText("Cherry-picking commit...")).toBeTruthy();
  });

  it("shows the merge banner with the branch parsed from the message", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: false };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      return {
        isMerging: true,
        mergeMsg: "Merge branch 'feature/x' into main",
      };
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.getByText("Merging feature/x...")).toBeTruthy();
  });

  it("opens the conflicts panel when merging with unresolved conflicts", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: false };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      if (command === "getConflictFiles") return ["a.ts"];
      return { isMerging: true };
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(document.querySelector(".rebase-continue") as HTMLElement);
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("openConflictsPanel");
    expect(mockRequest).not.toHaveBeenCalledWith("mergeAction", {
      action: "continue",
    });
  });

  it("commits the merge when all conflicts are resolved", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: false };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      if (command === "getConflictFiles") return [];
      return { isMerging: true };
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(document.querySelector(".rebase-continue") as HTMLElement);
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("mergeAction", {
      action: "continue",
    });
  });

  it("aborts a merge", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getRebaseState") return { isRebasing: false };
      if (command === "getCherryPickState") return { isCherryPicking: false };
      return { isMerging: true };
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(document.querySelector(".rebase-abort") as HTMLElement);
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("mergeAction", {
      action: "abort",
    });
  });

  it("refreshes the banners on git state events", async () => {
    render(<CommitApp />);
    await act(async () => {});
    const before = mockRequest.mock.calls.filter(
      (c) => c[0] === "getRebaseState",
    ).length;
    await act(async () => {
      for (const handler of eventHandlers) handler("gitStateChanged");
    });
    const after = mockRequest.mock.calls.filter(
      (c) => c[0] === "getRebaseState",
    ).length;
    expect(after).toBeGreaterThan(before);
  });

  it("survives failing state requests", async () => {
    mockRequest.mockRejectedValue(new Error("nope"));
    render(<CommitApp />);
    await act(async () => {});
    expect(screen.getByTestId("commit-tab")).toBeTruthy();
  });
});
