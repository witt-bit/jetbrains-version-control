import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
const bridgeWithProgress = vi.fn();
const reportActionError = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => request(...args),
    onEvent: () => () => {},
  },
  bridgeWithProgress: (...args: unknown[]) => bridgeWithProgress(...args),
  reportActionError: (...args: unknown[]) => reportActionError(...args),
  runMenuAction: (
    onClose: () => void,
    _what: string,
    fn: () => Promise<unknown>,
  ) => {
    onClose();
    void fn();
  },
}));

vi.mock("./BranchSidebar", () => ({
  BranchSidebar: () => <div data-testid="branch-sidebar" />,
}));
vi.mock("./CheckoutConflictDialog", () => ({
  CheckoutConflictDialog: () => <div data-testid="checkout-conflict" />,
}));
vi.mock("./CreateBranchDialog", () => ({
  CreateBranchDialog: () => <div data-testid="create-branch-dialog" />,
}));
vi.mock("./HeadContextMenu", () => ({
  HeadContextMenu: () => <div data-testid="head-context-menu" />,
}));
vi.mock("./PushDialog", () => ({
  PushDialog: () => <div data-testid="push-dialog" />,
}));
vi.mock("./RemoteFolderContextMenu", () => ({
  RemoteFolderContextMenu: () => <div data-testid="remote-folder-menu" />,
}));
vi.mock("./RemoteManagerDialog", () => ({
  DefineRemoteDialog: () => <div data-testid="define-remote-dialog" />,
  RemoteManagerDialog: () => <div data-testid="remote-manager-dialog" />,
}));
vi.mock("./TagContextMenu", () => ({
  TagContextMenu: () => <div data-testid="tag-context-menu" />,
}));
vi.mock("./WorktreeConflictDialog", () => ({
  WorktreeConflictDialog: ({ worktreePath }: { worktreePath: string }) => (
    <div data-testid="worktree-conflict">{worktreePath}</div>
  ),
}));

const { BranchTree } = await import("./BranchTree");
const { usePanelStore } = await import("../../shared/store/panel-store");

const branch = (name: string, overrides: Record<string, unknown> = {}) => ({
  name,
  isRemote: false,
  isCurrent: false,
  ahead: 0,
  behind: 0,
  lastCommitHash: "abc",
  ...overrides,
});

const actions = {
  setFilter: vi.fn(),
  selectBranch: vi.fn(),
  selectTag: vi.fn(),
  clearAllSelections: vi.fn(),
  setCurrentBranchRowSelected: vi.fn(),
  setRemoteSectionSelected: vi.fn(),
  setSelectedRemoteFolder: vi.fn(),
  selectCommit: vi.fn(),
};

function setState(overrides: Record<string, unknown> = {}) {
  usePanelStore.setState({
    ...actions,
    branches: [],
    tags: [],
    commits: [],
    currentBranch: "main",
    filter: {
      searchQuery: "",
      branch: "",
      author: "",
      dateRange: "",
      file: "",
    },
    selectedBranches: [],
    lastSelectedBranch: null,
    selectedTags: [],
    lastSelectedTag: null,
    remoteSectionSelected: false,
    selectedRemoteFolder: null,
    currentBranchRowSelected: false,
    tagsSectionVisible: true,
    branchGroupByDirectory: false,
    ...overrides,
  } as never);
}

function openMenu(name: string) {
  fireEvent.contextMenu(screen.getByText(name));
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  request.mockReset().mockResolvedValue({ confirmed: true, value: null });
  bridgeWithProgress.mockReset().mockResolvedValue(undefined);
  reportActionError.mockReset();
  setState({
    branches: [
      branch("main", { isCurrent: true }),
      branch("feature/login"),
      branch("origin/dev", { isRemote: true }),
    ],
    tags: [
      {
        name: "v1.0.0",
        lastCommitHash: "abc",
        message: "",
        tagger: "",
        date: "",
      },
    ],
  });
});

afterEach(() => {
  cleanup();
});

describe("branch context menu actions", () => {
  it("deletes a branch after confirmation", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Delete"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith(
      "showConfirmMessage",
      expect.objectContaining({
        message: 'Delete branch "feature/login"?',
      }),
    );
    expect(bridgeWithProgress).toHaveBeenCalledWith("deleteBranch", {
      branchName: "feature/login",
      isRemote: false,
      force: false,
    });
  });

  it("does nothing when the delete is cancelled", async () => {
    request.mockResolvedValue({ confirmed: false });
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Delete"));
    await act(async () => {});
    expect(bridgeWithProgress).not.toHaveBeenCalled();
  });

  it("offers a force delete when the normal delete fails", async () => {
    bridgeWithProgress
      .mockRejectedValueOnce(new Error("not merged"))
      .mockResolvedValueOnce(undefined);
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Delete"));
    await act(async () => {});
    expect(request).toHaveBeenLastCalledWith(
      "showConfirmMessage",
      expect.objectContaining({
        message: expect.stringContaining("Force delete"),
      }),
    );
    expect(bridgeWithProgress).toHaveBeenLastCalledWith("deleteBranch", {
      branchName: "feature/login",
      isRemote: false,
      force: true,
    });
  });

  it("reports a failed force delete", async () => {
    bridgeWithProgress.mockRejectedValue(new Error("nope"));
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Delete"));
    await act(async () => {});
    expect(reportActionError).toHaveBeenCalled();
  });

  it("renames a branch through the input box", async () => {
    request.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "showInputBox" ? { value: "  feature/renamed  " } : {},
      ),
    );
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Rename"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("renameBranch", {
      oldName: "feature/login",
      newName: "feature/renamed",
    });
  });

  it("ignores an empty or unchanged rename", async () => {
    request.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "showInputBox" ? { value: "   " } : {}),
    );
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Rename"));
    await act(async () => {});
    expect(request).not.toHaveBeenCalledWith("renameBranch", expect.anything());
  });

  it("reports a failed rename", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "showInputBox"
        ? Promise.resolve({ value: "other" })
        : Promise.reject(new Error("bad name")),
    );
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Rename"));
    await act(async () => {});
    expect(reportActionError).toHaveBeenCalled();
  });

  it("merges a branch after confirmation", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText('Merge "feature/login" into "main"'));
    await act(async () => {});
    expect(bridgeWithProgress).toHaveBeenCalledWith("mergeBranch", {
      branchName: "feature/login",
    });
  });

  it("does not merge when the confirmation is declined", async () => {
    request.mockResolvedValue({ confirmed: false });
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText('Merge "feature/login" into "main"'));
    await act(async () => {});
    expect(bridgeWithProgress).not.toHaveBeenCalled();
  });

  it("rebases the current branch onto the target", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText('Rebase "main" onto "feature/login"'));
    await act(async () => {});
    expect(bridgeWithProgress).toHaveBeenCalledWith("rebaseBranch", {
      onto: "feature/login",
    });
  });

  it("updates a branch from its upstream", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Update"));
    await act(async () => {});
    expect(bridgeWithProgress).toHaveBeenCalledWith("pullBranch", {
      branchName: "feature/login",
    });
  });

  it("reports a failed update", async () => {
    bridgeWithProgress.mockRejectedValue(new Error("diverged"));
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Update"));
    await act(async () => {});
    expect(reportActionError).toHaveBeenCalled();
  });

  it("checks out and rebases in one step", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText('Checkout and rebase onto "main"'));
    await act(async () => {});
    expect(bridgeWithProgress).toHaveBeenCalledWith("checkoutAndRebase", {
      branchToCheckout: "feature/login",
      rebaseOnto: "main",
    });
  });

  it("opens the changes view against the branch", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Show Diff with Working Tree"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("showChangesView", {
      baseRef: "feature/login",
    });
  });

  it("creates a new branch from the branch name", async () => {
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText('New Branch from "feature/login"...'));
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();
  });

  it("checks out a remote branch through its local tracking name", async () => {
    render(<BranchTree />);
    openMenu("origin/dev");
    fireEvent.click(screen.getByText("Checkout"));
    await act(async () => {});
    expect(bridgeWithProgress).toHaveBeenCalledWith("checkoutRemoteBranch", {
      remoteRef: "origin/dev",
      localName: "dev",
    });
  });

  it("shows the worktree dialog when the branch lives in another worktree", async () => {
    bridgeWithProgress.mockResolvedValueOnce({
      worktreeConflict: true,
      worktreePath: "/tmp/wt",
    });
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Checkout"));
    await act(async () => {});
    expect(screen.getByTestId("worktree-conflict").textContent).toBe("/tmp/wt");
  });

  it("reports a failed checkout", async () => {
    bridgeWithProgress.mockRejectedValue(new Error("dirty"));
    render(<BranchTree />);
    openMenu("feature/login");
    fireEvent.click(screen.getByText("Checkout"));
    await act(async () => {});
    expect(reportActionError).toHaveBeenCalled();
  });

  it("hides the remote-only actions on a local branch", () => {
    render(<BranchTree />);
    openMenu("feature/login");
    expect(screen.queryByText("Update")).toBeTruthy();
    cleanup();
    render(<BranchTree />);
    openMenu("origin/dev");
    expect(screen.queryByText("Update")).toBeNull();
    expect(screen.queryByText("Rename")).toBeNull();
  });
});

describe("keyboard navigation", () => {
  it("lands on the first branch when nothing is selected", () => {
    render(<BranchTree />);
    const list = document.querySelector(".branch-list") as HTMLElement;
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(actions.selectBranch).toHaveBeenCalledWith(
      "main",
      "single",
      expect.any(Array),
    );
  });

  it("moves the branch selection with the arrow keys", () => {
    usePanelStore.setState({ selectedBranches: ["main"] });
    render(<BranchTree />);
    const list = document.querySelector(".branch-list") as HTMLElement;
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(actions.selectBranch).toHaveBeenCalledWith(
      "feature/login",
      "single",
      expect.any(Array),
    );
  });

  it("extends the selection with Shift+ArrowDown", () => {
    usePanelStore.setState({ selectedBranches: ["main"] });
    render(<BranchTree />);
    const list = document.querySelector(".branch-list") as HTMLElement;
    fireEvent.keyDown(list, { key: "ArrowDown", shiftKey: true });
    expect(actions.selectBranch).toHaveBeenCalledWith(
      "feature/login",
      "range",
      expect.any(Array),
    );
  });

  it("walks up with ArrowUp", () => {
    usePanelStore.setState({ selectedBranches: ["feature/login"] });
    render(<BranchTree />);
    const list = document.querySelector(".branch-list") as HTMLElement;
    fireEvent.keyDown(list, { key: "ArrowUp" });
    expect(actions.selectBranch).toHaveBeenCalledWith(
      "main",
      "single",
      expect.any(Array),
    );
  });

  it("ignores other keys", () => {
    render(<BranchTree />);
    const list = document.querySelector(".branch-list") as HTMLElement;
    fireEvent.keyDown(list, { key: "a" });
    expect(actions.selectBranch).not.toHaveBeenCalled();
  });
});

describe("nested folders", () => {
  it("expands and collapses a grouped folder", () => {
    setState({
      branchGroupByDirectory: true,
      branches: [branch("feature/login"), branch("feature/signup")],
    });
    render(<BranchTree />);
    fireEvent.click(screen.getByText("feature"));
    expect(screen.queryByText("login")).toBeNull();
    fireEvent.click(screen.getByText("feature"));
    expect(screen.getByText("login")).toBeTruthy();
  });

  it("expands the folders leading to the current branch", () => {
    setState({
      branchGroupByDirectory: true,
      branches: [
        branch("feature/ui/login", { isCurrent: true }),
        branch("feature/api"),
      ],
    });
    render(<BranchTree />);
    expect(screen.getByText("login")).toBeTruthy();
  });

  it("shows the ahead and behind counters, capped at 99+", () => {
    setState({
      branches: [
        branch("feature/login", { ahead: 2, behind: 1 }),
        branch("feature/big", { ahead: 120 }),
      ],
    });
    render(<BranchTree />);
    expect(screen.getByText("↗ 2")).toBeTruthy();
    expect(screen.getByText("↙ 1")).toBeTruthy();
    expect(screen.getByText("↗ 99+")).toBeTruthy();
  });
});
