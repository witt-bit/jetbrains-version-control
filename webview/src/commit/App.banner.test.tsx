import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
let events: Array<(event: string) => void> = [];

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => request(...args),
    onEvent: (handler: (event: string) => void) => {
      events.push(handler);
      return () => {
        events = events.filter((h) => h !== handler);
      };
    },
  },
}));

vi.mock("./components/CommitTab", () => ({
  CommitTab: () => <div data-testid="commit-tab" />,
}));
vi.mock("./components/IdeaShelfTab", () => ({
  IdeaShelfTab: () => <div data-testid="idea-shelf-tab" />,
}));
vi.mock("./components/ShelfTab", () => ({
  ShelfTab: () => <div data-testid="shelf-tab" />,
}));

const { CommitApp } = await import("./App");
const { useCommitStore } = await import("../shared/store/commit-store");

function state(overrides: Record<string, unknown> = {}) {
  useCommitStore.setState({
    activeTab: "commit",
    setActiveTab: vi.fn(),
    loading: false,
    fetchChanges: vi.fn(),
    fetchShelves: vi.fn(),
    fetchIdeaShelves: vi.fn(),
    ...overrides,
  } as never);
}

function respond(map: Record<string, unknown>) {
  request.mockImplementation((cmd: string) => Promise.resolve(map[cmd] ?? {}));
}

function button(className: string) {
  return document.querySelector(`.${className}`) as HTMLElement;
}

beforeEach(() => {
  events = [];
  request.mockReset();
  respond({
    getRebaseState: { isRebasing: false },
    getCherryPickState: { isCherryPicking: false },
    getMergeState: { isMerging: false },
  });
  state();
});

afterEach(() => cleanup());

describe("tabs", () => {
  it("switches between the three tabs", () => {
    const setActiveTab = vi.fn();
    state({ setActiveTab });
    render(<CommitApp />);
    fireEvent.click(screen.getByText("Shelf"));
    expect(setActiveTab).toHaveBeenCalledWith("shelf");
    fireEvent.click(screen.getByText("Stash"));
    expect(setActiveTab).toHaveBeenCalledWith("stash");
  });

  it("shows the tab that is active", () => {
    state({ activeTab: "commit" });
    render(<CommitApp />);
    expect(screen.getByTestId("commit-tab")).toBeTruthy();
  });

  it("loads the changes and both shelf kinds on mount", () => {
    const fetchChanges = vi.fn();
    const fetchShelves = vi.fn();
    const fetchIdeaShelves = vi.fn();
    state({ fetchChanges, fetchShelves, fetchIdeaShelves });
    render(<CommitApp />);
    expect(fetchChanges).toHaveBeenCalled();
    expect(fetchShelves).toHaveBeenCalled();
    expect(fetchIdeaShelves).toHaveBeenCalled();
  });

  it("hides the progress bar when idle", () => {
    render(<CommitApp />);
    expect(document.querySelector(".commit-progress-bar.hidden")).toBeTruthy();
  });
});

describe("rebase banner", () => {
  it("stays hidden while no rebase runs", () => {
    render(<CommitApp />);
    expect(button("rebase-continue")).toBeNull();
  });

  it("names the branch and the step", async () => {
    respond({
      getRebaseState: {
        isRebasing: true,
        branchName: "feature/login",
        step: 2,
        totalSteps: 3,
      },
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(document.body.textContent).toContain("feature/login");
    expect(document.body.textContent).toContain("(2/3)");
  });

  it("falls back to a generic label without a branch", async () => {
    respond({ getRebaseState: { isRebasing: true } });
    render(<CommitApp />);
    await act(async () => {});
    expect(button("rebase-continue")).toBeTruthy();
  });

  it("continues the rebase", async () => {
    respond({ getRebaseState: { isRebasing: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-continue"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("rebaseAction", {
      action: "continue",
    });
  });

  it("aborts the rebase", async () => {
    respond({ getRebaseState: { isRebasing: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-abort"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("rebaseAction", { action: "abort" });
  });

  it("reports a failed rebase action", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getRebaseState"
        ? Promise.resolve({ isRebasing: true })
        : Promise.reject(new Error("broken")),
    );
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-abort"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("showErrorNotification", {
      message: "broken",
    });
  });

  it("treats a failed state read as no rebase", async () => {
    request.mockRejectedValue(new Error("nope"));
    render(<CommitApp />);
    await act(async () => {});
    expect(button("rebase-continue")).toBeNull();
  });

  it("re-reads the state on a git event", async () => {
    render(<CommitApp />);
    await act(async () => {});
    const before = request.mock.calls.filter(
      (c) => c[0] === "getRebaseState",
    ).length;
    await act(async () => {
      for (const handler of events) handler("gitStateChanged");
    });
    const after = request.mock.calls.filter(
      (c) => c[0] === "getRebaseState",
    ).length;
    expect(after).toBe(before + 1);
  });

  it("starts the action from the keyboard", async () => {
    respond({ getRebaseState: { isRebasing: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(button("rebase-continue"), { key: "Enter" });
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("rebaseAction", {
      action: "continue",
    });
  });
});

describe("keyboard and loading guards", () => {
  it("aborts the rebase from the keyboard", async () => {
    respond({ getRebaseState: { isRebasing: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(button("rebase-abort"), { key: " " });
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("rebaseAction", { action: "abort" });
  });

  it("ignores other keys", async () => {
    respond({ getRebaseState: { isRebasing: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(button("rebase-continue"), { key: "a" });
    await act(async () => {});
    expect(request).not.toHaveBeenCalledWith("rebaseAction", expect.anything());
  });

  it("runs a single rebase action while one is in flight", async () => {
    request.mockImplementation((cmd: string) => {
      if (cmd === "getRebaseState")
        return Promise.resolve({ isRebasing: true });
      if (cmd === "rebaseAction") return new Promise(() => {});
      return Promise.resolve({});
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-continue"));
    fireEvent.click(button("rebase-continue"));
    await act(async () => {});
    expect(
      request.mock.calls.filter((c) => c[0] === "rebaseAction").length,
    ).toBe(1);
  });

  it("aborts the merge from the keyboard", async () => {
    respond({ getMergeState: { isMerging: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(button("rebase-abort"), { key: "Enter" });
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("mergeAction", { action: "abort" });
  });

  it("continues the merge from the keyboard", async () => {
    respond({ getMergeState: { isMerging: true }, getConflictFiles: [] });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(button("rebase-continue"), { key: " " });
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("mergeAction", { action: "continue" });
  });
});

describe("cherry-pick banner", () => {
  it("shows the short hash", async () => {
    respond({
      getCherryPickState: {
        isCherryPicking: true,
        cherryPickHead: "1234567890abcdef",
      },
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(document.body.textContent).toContain("1234567");
  });

  it("skips the commit", async () => {
    respond({ getCherryPickState: { isCherryPicking: true } });
    render(<CommitApp />);
    await act(async () => {});
    // continue and skip share the styling class; skip is the second one
    fireEvent.click(
      document.querySelectorAll(".rebase-continue")[1] as Element,
    );
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("cherryPickAction", {
      action: "skip",
    });
  });

  it("skips the commit from the keyboard", async () => {
    respond({ getCherryPickState: { isCherryPicking: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(
      document.querySelectorAll(".rebase-continue")[1] as Element,
      { key: "Enter" },
    );
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("cherryPickAction", {
      action: "skip",
    });
  });

  it("aborts the cherry-pick", async () => {
    respond({ getCherryPickState: { isCherryPicking: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-abort"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("cherryPickAction", {
      action: "abort",
    });
  });

  it("aborts the cherry-pick from the keyboard", async () => {
    respond({ getCherryPickState: { isCherryPicking: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.keyDown(button("rebase-abort"), { key: "Enter" });
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("cherryPickAction", {
      action: "abort",
    });
  });

  it("reports a failed cherry-pick action", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getCherryPickState"
        ? Promise.resolve({ isCherryPicking: true })
        : Promise.reject(new Error("cp")),
    );
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-abort"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("showErrorNotification", {
      message: "cp",
    });
  });

  it("continues the cherry-pick", async () => {
    respond({ getCherryPickState: { isCherryPicking: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-continue"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("cherryPickAction", {
      action: "continue",
    });
  });
});

describe("merge banner", () => {
  it("parses the branch being merged", async () => {
    respond({
      getMergeState: {
        isMerging: true,
        mergeMsg: "Merge branch 'feature/login' into main",
      },
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(document.body.textContent).toContain("feature/login");
  });

  it("parses a remote-tracking branch", async () => {
    respond({
      getMergeState: {
        isMerging: true,
        mergeMsg: "Merge remote-tracking branch 'origin/dev' into main",
      },
    });
    render(<CommitApp />);
    await act(async () => {});
    expect(document.body.textContent).toContain("origin/dev");
  });

  it("opens the conflicts panel while conflicts remain", async () => {
    respond({
      getMergeState: { isMerging: true },
      getConflictFiles: ["a.ts"],
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-continue"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("openConflictsPanel");
    expect(request).not.toHaveBeenCalledWith("mergeAction", expect.anything());
  });

  it("continues the merge once the conflicts are gone", async () => {
    respond({
      getMergeState: { isMerging: true },
      getConflictFiles: [],
    });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-continue"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("mergeAction", { action: "continue" });
  });

  it("aborts the merge", async () => {
    respond({ getMergeState: { isMerging: true } });
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-abort"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("mergeAction", { action: "abort" });
  });

  it("reports a failed merge action", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getMergeState"
        ? Promise.resolve({ isMerging: true })
        : Promise.reject(new Error("boom")),
    );
    render(<CommitApp />);
    await act(async () => {});
    fireEvent.click(button("rebase-abort"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("showErrorNotification", {
      message: "boom",
    });
  });
});
