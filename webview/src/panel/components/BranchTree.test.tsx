import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: vi.fn().mockResolvedValue(undefined),
    onEvent: () => () => {},
  },
  bridgeWithProgress: vi.fn().mockResolvedValue(undefined),
  reportActionError: vi.fn(),
  runMenuAction: vi.fn(),
}));

vi.mock("./BranchSidebar", () => ({
  BranchSidebar: () => <div data-testid="branch-sidebar" />,
}));

vi.mock("./BranchContextMenuHost", () => ({}));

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
  WorktreeConflictDialog: () => <div data-testid="worktree-conflict" />,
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

const tag = (name: string) => ({
  name,
  lastCommitHash: "abc",
  message: "",
  tagger: "",
  date: "",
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

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  setState({
    branches: [
      branch("main", { isCurrent: true, ahead: 2, behind: 1 }),
      branch("feature/login"),
      branch("origin/main", { isRemote: true }),
    ],
    tags: [tag("v1.0.0")],
  });
});

afterEach(() => {
  cleanup();
});

describe("BranchTree", () => {
  it("renders the sidebar, the HEAD row and every section", () => {
    render(<BranchTree />);
    expect(screen.getByTestId("branch-sidebar")).toBeTruthy();
    expect(screen.getByText("HEAD (Current Branch)")).toBeTruthy();
    expect(screen.getByText("Local")).toBeTruthy();
    expect(screen.getByText("Remote")).toBeTruthy();
    expect(screen.getByText("Tags")).toBeTruthy();
  });

  it("lists local and remote branches and tags", () => {
    render(<BranchTree />);
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("feature/login")).toBeTruthy();
    expect(screen.getByText("v1.0.0")).toBeTruthy();
  });

  it("shows the ahead and behind counters", () => {
    render(<BranchTree />);
    expect(screen.getByText("↙ 1")).toBeTruthy();
    expect(screen.getByText("↗ 2")).toBeTruthy();
  });

  it("caps the counters at 99+", () => {
    setState({
      branches: [branch("main", { isCurrent: true, ahead: 120, behind: 150 })],
    });
    render(<BranchTree />);
    expect(screen.getByText("↙ 99+")).toBeTruthy();
    expect(screen.getByText("↗ 99+")).toBeTruthy();
  });

  it("selects a branch on click", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("feature/login"));
    expect(actions.selectBranch).toHaveBeenCalledWith(
      "feature/login",
      "single",
      expect.any(Array),
    );
  });

  it("filters the log on double click", () => {
    render(<BranchTree />);
    fireEvent.doubleClick(screen.getByText("feature/login"));
    expect(actions.setFilter).toHaveBeenCalledWith({ branch: "feature/login" });
  });

  it("clears the filter when the filtered branch is double clicked again", () => {
    setState({
      branches: [branch("feature/login")],
      filter: {
        searchQuery: "",
        branch: "feature/login",
        author: "",
        dateRange: "",
        file: "",
      },
    });
    render(<BranchTree />);
    fireEvent.doubleClick(screen.getByText("feature/login"));
    expect(actions.setFilter).toHaveBeenCalledWith({ branch: "" });
  });

  it("selects the HEAD row after clearing the other selections", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("HEAD (Current Branch)"));
    expect(actions.clearAllSelections).toHaveBeenCalled();
    expect(actions.setCurrentBranchRowSelected).toHaveBeenCalledWith(true);
  });

  it("opens the branch context menu with the branch actions", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    expect(screen.getByText("Checkout")).toBeTruthy();
    expect(screen.getByText("Delete")).toBeTruthy();
    expect(screen.getByText("Rename")).toBeTruthy();
  });

  it("hides checkout on the current branch", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("main"));
    expect(screen.queryByText("Checkout")).toBeNull();
  });

  it("checks out a branch from the context menu", async () => {
    const { bridgeWithProgress } = await import("../../shared/bridge");
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    fireEvent.click(screen.getByText("Checkout"));
    expect(bridgeWithProgress).toHaveBeenCalledWith("checkoutBranch", {
      branchName: "feature/login",
    });
  });

  it("shows the conflict dialog when checkout needs a decision", async () => {
    const { bridgeWithProgress } = await import("../../shared/bridge");
    (bridgeWithProgress as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      needsDecision: true,
      targetBranch: "feature/login",
    });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    fireEvent.click(screen.getByText("Checkout"));
    await act(async () => {});
    expect(screen.getByTestId("checkout-conflict")).toBeTruthy();
  });

  it("shows the worktree dialog when the branch is checked out elsewhere", async () => {
    const { bridgeWithProgress } = await import("../../shared/bridge");
    (bridgeWithProgress as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      worktreeConflict: true,
      worktreePath: "/tmp/wt",
    });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    fireEvent.click(screen.getByText("Checkout"));
    await act(async () => {});
    expect(screen.getByTestId("worktree-conflict")).toBeTruthy();
  });

  it("opens the create branch dialog from the menu", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    fireEvent.click(screen.getByText(/New Branch from/));
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();
  });

  it("opens the push dialog from the menu", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    fireEvent.click(screen.getByText("Push"));
    expect(screen.getByTestId("push-dialog")).toBeTruthy();
  });

  it("selects a tag on click", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("v1.0.0"));
    expect(actions.selectTag).toHaveBeenCalledWith(
      "v1.0.0",
      "single",
      expect.any(Array),
    );
  });

  it("selects the remote section on click", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("Remote"));
    expect(actions.setRemoteSectionSelected).toHaveBeenCalledWith(true);
  });

  it("hides the tags section when it is toggled off", () => {
    setState({ tagsSectionVisible: false });
    render(<BranchTree />);
    expect(screen.queryByText("Tags")).toBeNull();
  });

  it("collapses a section when its header is clicked", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("Local"));
    expect(screen.queryByText("feature/login")).toBeNull();
  });

  it("filters branches with the search box", () => {
    render(<BranchTree />);
    const input = screen.getByPlaceholderText("Branch or tag");
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(screen.queryByText("feature/login")).toBeNull();
  });

  it("opens the HEAD context menu", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    expect(screen.getByTestId("head-context-menu")).toBeTruthy();
  });

  it("opens the tag context menu", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("v1.0.0"));
    expect(screen.getByTestId("tag-context-menu")).toBeTruthy();
  });

  it("opens the remote folder context menu", () => {
    setState({
      branches: [branch("origin/main", { isRemote: true })],
      branchGroupByDirectory: true,
    });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("origin"));
    expect(screen.getByTestId("remote-folder-menu")).toBeTruthy();
  });

  it("selects the whole range with shift click", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("main"));
    fireEvent.click(screen.getByText("feature/login"), { shiftKey: true });
    expect(actions.selectBranch).toHaveBeenLastCalledWith(
      "feature/login",
      "range",
      expect.any(Array),
    );
  });

  it("toggles a branch with meta click", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("feature/login"), { metaKey: true });
    expect(actions.selectBranch).toHaveBeenLastCalledWith(
      "feature/login",
      "toggle",
      expect.any(Array),
    );
  });

  it("groups branches by directory prefix when enabled", () => {
    setState({
      branchGroupByDirectory: true,
      branches: [branch("feature/login"), branch("feature/signup")],
    });
    render(<BranchTree />);
    expect(screen.getByText("feature")).toBeTruthy();
  });

  it("expands a remote folder and selects it on click", () => {
    setState({
      branches: [branch("origin/main", { isRemote: true })],
      branchGroupByDirectory: true,
    });
    render(<BranchTree />);
    const folder = screen.getByText("origin");
    fireEvent.click(folder);
    expect(actions.setSelectedRemoteFolder).toHaveBeenCalledWith("origin");
  });
});
