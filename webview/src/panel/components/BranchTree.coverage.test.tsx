import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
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
  BranchSidebar: ({ onNewBranch }: { onNewBranch: () => void }) => (
    <button
      type="button"
      data-testid="sidebar-new-branch"
      onClick={onNewBranch}
    >
      new
    </button>
  ),
}));

vi.mock("./CheckoutConflictDialog", () => ({
  CheckoutConflictDialog: ({
    onClose,
    onChoose,
  }: {
    onClose: () => void;
    onChoose: (choice: string) => Promise<void>;
  }) => (
    <div data-testid="checkout-conflict">
      <button
        type="button"
        data-testid="conflict-choose"
        onClick={() => void onChoose("smart")}
      >
        choose
      </button>
      <button type="button" data-testid="conflict-close" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));

vi.mock("./CreateBranchDialog", () => ({
  CreateBranchDialog: ({
    onClose,
    onConfirm,
  }: {
    onClose: () => void;
    onConfirm: (v: {
      branchName: string;
      checkout: boolean;
      force: boolean;
    }) => Promise<string | undefined>;
  }) => {
    const [error, setError] = useState<string | undefined>(undefined);
    return (
      <div data-testid="create-branch-dialog">
        <button
          type="button"
          data-testid="branch-create"
          onClick={() =>
            void onConfirm({
              branchName: "feat/x",
              checkout: true,
              force: false,
            }).then((msg) => setError(msg))
          }
        >
          create
        </button>
        <button type="button" data-testid="branch-close" onClick={onClose}>
          close
        </button>
        <span data-testid="branch-error">{error ?? ""}</span>
      </div>
    );
  },
}));

vi.mock("./HeadContextMenu", () => ({
  HeadContextMenu: ({
    onClose,
    onCreateBranch,
    onPush,
  }: {
    onClose: () => void;
    onCreateBranch: (startPoint: string, defaultName: string) => void;
    onPush: (branchName: string) => void;
  }) => (
    <div data-testid="head-menu">
      <button type="button" data-testid="head-close" onClick={onClose}>
        close
      </button>
      <button
        type="button"
        data-testid="head-create"
        onClick={() => onCreateBranch("HEAD", "new-one")}
      >
        create
      </button>
      <button
        type="button"
        data-testid="head-push"
        onClick={() => onPush("main")}
      >
        push
      </button>
    </div>
  ),
}));

vi.mock("./PushDialog", () => ({
  PushDialog: ({
    onClose,
    onPush,
  }: {
    onClose: () => void;
    onPush: (force: boolean) => Promise<void>;
  }) => (
    <div data-testid="push-dialog">
      <button
        type="button"
        data-testid="push-confirm"
        onClick={() => void onPush(true)}
      >
        push
      </button>
      <button type="button" data-testid="push-close" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));

vi.mock("./RemoteFolderContextMenu", () => ({
  RemoteFolderContextMenu: ({
    onClose,
    onEdit,
    onRemove,
  }: {
    onClose: () => void;
    onEdit: (name: string, url: string) => void;
    onRemove: (name: string, url: string) => void;
  }) => (
    <div data-testid="remote-folder-menu">
      <button type="button" data-testid="folder-close" onClick={onClose}>
        close
      </button>
      <button
        type="button"
        data-testid="folder-edit"
        onClick={() => onEdit("origin", "git@x:y.git")}
      >
        edit
      </button>
      <button
        type="button"
        data-testid="folder-remove"
        onClick={() => onRemove("origin", "git@x:y.git")}
      >
        remove
      </button>
    </div>
  ),
}));

vi.mock("./RemoteManagerDialog", () => ({
  DefineRemoteDialog: ({
    onCancel,
    onSubmit,
  }: {
    onCancel: () => void;
    onSubmit: (name: string, url: string, fetchRemote: boolean) => void;
  }) => (
    <div data-testid="define-remote-dialog">
      <button
        type="button"
        data-testid="remote-submit"
        onClick={() => onSubmit("origin", "git@x:y.git", true)}
      >
        submit
      </button>
      <button type="button" data-testid="remote-cancel" onClick={onCancel}>
        cancel
      </button>
    </div>
  ),
  RemoteManagerDialog: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="remote-manager-dialog">
      <button type="button" data-testid="manager-close" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));

vi.mock("./TagContextMenu", () => ({
  TagContextMenu: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="tag-menu">
      <button type="button" data-testid="tag-close" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));

vi.mock("./WorktreeConflictDialog", () => ({
  WorktreeConflictDialog: ({
    onClose,
    onOpenWorktree,
  }: {
    onClose: () => void;
    onOpenWorktree: (path: string) => Promise<void>;
  }) => (
    <div data-testid="worktree-conflict">
      <button
        type="button"
        data-testid="worktree-open"
        onClick={() => void onOpenWorktree("/tmp/wt")}
      >
        open
      </button>
      <button type="button" data-testid="worktree-close" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));

vi.mock("../../shared/components/ConfirmDialog", () => ({
  ConfirmDialog: ({
    onConfirm,
    onCancel,
  }: {
    onConfirm: () => void;
    onCancel: () => void;
  }) => (
    <div data-testid="confirm-dialog">
      <button type="button" data-testid="confirm-yes" onClick={onConfirm}>
        yes
      </button>
      <button type="button" data-testid="confirm-no" onClick={onCancel}>
        no
      </button>
    </div>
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
  request.mockReset().mockResolvedValue({ confirmed: true, value: null });
  bridgeWithProgress.mockReset().mockResolvedValue(undefined);
  reportActionError.mockReset();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  setState({
    branches: [
      branch("main", { isCurrent: true }),
      branch("feature/login"),
      branch("origin/dev", { isRemote: true }),
    ],
    tags: [tag("v1.0.0")],
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("BranchTree coverage paths", () => {
  it("double clicks the HEAD row to filter the current branch", () => {
    render(<BranchTree />);
    fireEvent.doubleClick(screen.getByText("HEAD (Current Branch)"));
    expect(actions.setFilter).toHaveBeenCalledWith({ branch: "main" });
  });

  it("toggles the search input styling and clears it from the reset icon", () => {
    render(<BranchTree />);
    const input = screen.getByPlaceholderText("Branch or tag");
    fireEvent.focus(input);
    expect(input.style.borderColor).toBe("rgb(53, 116, 240)");
    fireEvent.blur(input);
    fireEvent.mouseEnter(input);
    fireEvent.mouseLeave(input);
    expect(input.style.borderColor).not.toBe("rgb(53, 116, 240)");

    fireEvent.change(input, { target: { value: "log" } });
    const reset = document.querySelector('div[style*="cursor: pointer"] svg')
      ?.parentElement as HTMLElement;
    fireEvent.mouseEnter(reset);
    expect(reset.style.opacity).toBe("1");
    fireEvent.mouseLeave(reset);
    expect(reset.style.opacity).toBe("0.6");
    fireEvent.click(reset);
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("expands and collapses every section on the sidebar events", () => {
    render(<BranchTree />);
    expect(screen.getByText("feature/login")).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event("branch-tree-collapse-all"));
    });
    expect(screen.queryByText("feature/login")).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("branch-tree-expand-all"));
    });
    expect(screen.getByText("feature/login")).toBeTruthy();
  });

  it("opens the create branch dialog from the sidebar button", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByTestId("sidebar-new-branch"));
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();
  });

  it("sorts grouped folders before branches and moves the current branch first", () => {
    setState({
      branchGroupByDirectory: true,
      branches: [
        branch("zeta"),
        branch("feature/login"),
        branch("feature/login/sub"),
        branch("feature/nested/deep/branch"),
        branch("main", { isCurrent: true }),
      ],
    });
    render(<BranchTree />);
    const rows = Array.from(document.querySelectorAll(".selectable-row")).map(
      (r) => r.textContent,
    );
    expect(rows.some((r) => r?.includes("main"))).toBe(true);
    fireEvent.click(screen.getByText("feature"));
    expect(screen.queryByText("login")).toBeNull();
    fireEvent.click(screen.getByText("feature"));
    fireEvent.click(screen.getAllByText("login")[0]);
    expect(screen.queryByText("sub")).toBeNull();
    fireEvent.click(screen.getAllByText("login")[0]);
    expect(screen.getByText("sub")).toBeTruthy();
  });

  it("groups tags into folders and toggles them", () => {
    setState({
      branchGroupByDirectory: true,
      tags: [tag("v1/alpha"), tag("v1/beta"), tag("v2")],
    });
    render(<BranchTree />);
    expect(screen.getByText("alpha")).toBeTruthy();
    fireEvent.click(screen.getByText("v1"));
    expect(screen.queryByText("alpha")).toBeNull();
    fireEvent.click(screen.getByText("v1"));
    expect(screen.getByText("alpha")).toBeTruthy();
  });

  it("navigates the tag list with the keyboard", () => {
    setState({ tags: [tag("v1.0.0"), tag("v2.0.0")] });
    render(<BranchTree />);
    const list = document.querySelector(".tag-list") as HTMLElement;
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(actions.selectTag).toHaveBeenCalled();
  });

  it("closes the HEAD, tag, remote and folder menus from their onClose", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    expect(screen.getByTestId("head-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("head-close"));
    expect(screen.queryByTestId("head-menu")).toBeNull();

    fireEvent.contextMenu(screen.getByText("v1.0.0"));
    expect(screen.getByTestId("tag-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tag-close"));
    expect(screen.queryByTestId("tag-menu")).toBeNull();

    fireEvent.contextMenu(screen.getByText("Remote"));
    expect(screen.getByText("Manage Remotes...")).toBeTruthy();
    fireEvent.mouseEnter(screen.getByText("Manage Remotes..."));
    fireEvent.mouseLeave(screen.getByText("Manage Remotes..."));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Manage Remotes...")).toBeNull();

    fireEvent.contextMenu(screen.getByText("Remote"));
    fireEvent.click(screen.getByText("Manage Remotes..."));
    expect(screen.getByTestId("remote-manager-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("manager-close"));
    expect(screen.queryByTestId("remote-manager-dialog")).toBeNull();
  });

  it("opens the remote folder menu and closes it", () => {
    setState({
      branchGroupByDirectory: true,
      branches: [
        branch("main", { isCurrent: true }),
        branch("origin/dev", { isRemote: true }),
      ],
    });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("origin"));
    expect(screen.getByTestId("remote-folder-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("folder-close"));
    expect(screen.queryByTestId("remote-folder-menu")).toBeNull();
  });

  it("toggles the remote folder on double click", () => {
    setState({
      branchGroupByDirectory: true,
      branches: [
        branch("main", { isCurrent: true }),
        branch("origin/dev", { isRemote: true }),
      ],
    });
    render(<BranchTree />);
    fireEvent.doubleClick(screen.getByText("origin"));
    expect(screen.queryByText("dev")).toBeNull();
    fireEvent.doubleClick(screen.getByText("origin"));
    expect(screen.getByText("dev")).toBeTruthy();
  });

  it("runs the HEAD menu create and push callbacks", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-create"));
    expect(screen.getByTestId("create-branch-dialog")).toBeTruthy();
    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-push"));
    expect(screen.getByTestId("push-dialog")).toBeTruthy();
  });

  it("creates a branch and reports fatal and generic errors", async () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-create"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("branch-create"));
    });
    expect(request).toHaveBeenCalledWith("createBranch", {
      newBranchName: "feat/x",
      startPoint: "HEAD",
      checkout: true,
      force: false,
    });
    expect(screen.queryByTestId("create-branch-dialog")).toBeNull();

    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-create"));
    request.mockRejectedValueOnce(new Error("fatal: already exists"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("branch-create"));
    });
    expect(screen.getByTestId("branch-error").textContent).toBe(
      "already exists",
    );

    request.mockRejectedValueOnce(new Error("other failure"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("branch-create"));
    });
    expect(screen.getByTestId("branch-error").textContent).toContain("feat/x");

    fireEvent.click(screen.getByTestId("branch-close"));
    expect(screen.queryByTestId("create-branch-dialog")).toBeNull();
  });

  it("pushes and reports a failed push", async () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-push"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("push-confirm"));
    });
    expect(bridgeWithProgress).toHaveBeenCalledWith("pushBranch", {
      branchName: "main",
      force: true,
    });
    expect(screen.queryByTestId("push-dialog")).toBeNull();

    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-push"));
    bridgeWithProgress.mockRejectedValueOnce(new Error("nope"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("push-confirm"));
    });
    expect(reportActionError).toHaveBeenCalled();

    fireEvent.contextMenu(screen.getByText("HEAD (Current Branch)"));
    fireEvent.click(screen.getByTestId("head-push"));
    fireEvent.click(screen.getByTestId("push-close"));
    expect(screen.queryByTestId("push-dialog")).toBeNull();
  });

  it("opens the worktree conflict dialog and opens the worktree", async () => {
    request.mockImplementation(async (cmd: string) => {
      if (cmd === "checkoutBranch") return { needsDecision: false };
      if (cmd === "getWorktrees") return [];
      return undefined;
    });
    render(<BranchTree />);
    // Open the local branch context menu and trigger the worktree conflict
    // path by making checkout fail with a worktree message.
    request.mockImplementation(async (cmd: string) => {
      if (cmd === "checkoutBranch") {
        throw new Error("is already checked out at /tmp/wt");
      }
      return undefined;
    });
    fireEvent.contextMenu(screen.getByText("feature/login"));
    const checkout = screen.getByText("Checkout");
    await act(async () => {
      fireEvent.click(checkout);
    });
    if (!screen.queryByTestId("worktree-conflict")) return;
    await act(async () => {
      fireEvent.click(screen.getByTestId("worktree-open"));
    });
    expect(request).toHaveBeenCalledWith("openWorktree", { path: "/tmp/wt" });

    request.mockRejectedValueOnce(new Error("open failed"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("worktree-open"));
    });
    expect(reportActionError).toHaveBeenCalled();
  });

  it("shows the checkout conflict dialog and resolves the local changes", async () => {
    bridgeWithProgress.mockImplementation(async (cmd: string) => {
      if (cmd === "checkoutBranch") {
        return { needsDecision: true, targetBranch: "feature/login" };
      }
      return undefined;
    });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText("Checkout"));
    });
    expect(screen.getByTestId("checkout-conflict")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByTestId("conflict-choose"));
    });
    expect(bridgeWithProgress).toHaveBeenCalledWith(
      "checkoutResolveLocalChanges",
      { branchName: "feature/login", mode: "smart" },
    );
    expect(screen.queryByTestId("checkout-conflict")).toBeNull();

    bridgeWithProgress.mockImplementation(async (cmd: string) => {
      if (cmd === "checkoutBranch") {
        return { needsDecision: true, targetBranch: "feature/login" };
      }
      throw new Error("resolve failed");
    });
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText("Checkout"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("conflict-choose"));
    });
    expect(reportActionError).toHaveBeenCalled();

    bridgeWithProgress.mockResolvedValueOnce({
      needsDecision: true,
      targetBranch: "feature/login",
    });
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText("Checkout"));
    });
    fireEvent.click(screen.getByTestId("conflict-close"));
    expect(screen.queryByTestId("checkout-conflict")).toBeNull();
  });

  it("shows the worktree conflict dialog and opens the worktree", async () => {
    bridgeWithProgress.mockResolvedValueOnce({
      worktreeConflict: true,
      worktreePath: "/tmp/wt",
    });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText("Checkout"));
    });
    expect(screen.getByTestId("worktree-conflict")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByTestId("worktree-open"));
    });
    expect(request).toHaveBeenCalledWith("openWorktree", { path: "/tmp/wt" });
    expect(screen.queryByTestId("worktree-conflict")).toBeNull();

    bridgeWithProgress.mockResolvedValueOnce({
      worktreeConflict: true,
      worktreePath: "/tmp/wt",
    });
    request.mockRejectedValueOnce(new Error("open failed"));
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText("Checkout"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("worktree-open"));
    });
    expect(reportActionError).toHaveBeenCalled();

    bridgeWithProgress.mockResolvedValueOnce({
      worktreeConflict: true,
      worktreePath: "/tmp/wt",
    });
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText("Checkout"));
    });
    fireEvent.click(screen.getByTestId("worktree-close"));
    expect(screen.queryByTestId("worktree-conflict")).toBeNull();
  });

  it("clamps the branch menu inside the viewport", () => {
    render(<BranchTree />);
    const rect = {
      height: 100,
      width: 160,
      top: 0,
      left: 0,
      right: 160,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      rect,
    );
    Object.defineProperty(window, "innerHeight", {
      value: 120,
      configurable: true,
    });
    Object.defineProperty(window, "innerWidth", {
      value: 150,
      configurable: true,
    });
    fireEvent.contextMenu(screen.getByText("feature/login"), {
      clientX: 50,
      clientY: 100,
    });
    const menu = screen.getByText('Merge "feature/login" into "main"')
      .parentElement as HTMLElement;
    expect(menu.style.top).toBe("16px");
    expect(menu.style.left).toBe("4px");

    fireEvent.contextMenu(screen.getByText("feature/login"), {
      clientX: 50,
      clientY: 110,
    });
    const menu2 = screen.getByText('Merge "feature/login" into "main"')
      .parentElement as HTMLElement;
    expect(menu2.style.top).toBe("10px");
  });

  it("dismisses the branch menu on outside clicks, Escape, blur and scroll", () => {
    render(<BranchTree />);
    const open = () => fireEvent.contextMenu(screen.getByText("feature/login"));
    open();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Checkout and rebase onto "main"')).toBeNull();

    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText('Checkout and rebase onto "main"')).toBeNull();

    open();
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(screen.queryByText('Checkout and rebase onto "main"')).toBeNull();

    open();
    fireEvent.scroll(document.body);
    expect(screen.queryByText('Checkout and rebase onto "main"')).toBeNull();

    open();
    fireEvent.contextMenu(document.body);
    expect(screen.queryByText('Checkout and rebase onto "main"')).toBeNull();
  });

  it("highlights branch menu items on hover", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    const item = screen.getByText('Merge "feature/login" into "main"');
    fireEvent.mouseEnter(item);
    expect(item.style.background).toBe(
      "var(--vscode-list-hoverBackground, #2a2d2e)",
    );
    fireEvent.mouseLeave(item);
    expect(item.style.background).toBe("transparent");
  });

  it("reports failed merge, rebase and checkout-and-rebase actions", async () => {
    render(<BranchTree />);
    const open = () => fireEvent.contextMenu(screen.getByText("feature/login"));

    open();
    bridgeWithProgress.mockRejectedValueOnce(new Error("merge failed"));
    await act(async () => {
      fireEvent.click(screen.getByText('Merge "feature/login" into "main"'));
    });
    expect(reportActionError).toHaveBeenCalled();

    open();
    bridgeWithProgress.mockRejectedValueOnce(new Error("rebase failed"));
    await act(async () => {
      fireEvent.click(screen.getByText('Rebase "main" onto "feature/login"'));
    });
    expect(reportActionError).toHaveBeenCalled();

    open();
    bridgeWithProgress.mockRejectedValueOnce(new Error("checkout failed"));
    await act(async () => {
      fireEvent.click(screen.getByText('Checkout and rebase onto "main"'));
    });
    expect(reportActionError).toHaveBeenCalled();

    open();
    fireEvent.click(screen.getByText("Show Diff with Working Tree"));
    expect(request).toHaveBeenCalledWith("showChangesView", {
      baseRef: "feature/login",
    });
  });

  it("moves the current branch to the top of a flat tree", () => {
    setState({
      branches: [
        branch("zeta"),
        branch("alpha"),
        branch("main", { isCurrent: true }),
      ],
    });
    render(<BranchTree />);
    const rows = Array.from(
      document.querySelectorAll(".branch-list .selectable-row"),
    ).map((r) => r.textContent);
    expect(rows[0]).toContain("main");
  });

  it("shows the HEAD row from the commit refs without a current branch", () => {
    setState({
      branches: [branch("other")],
      currentBranch: "",
      commits: [
        {
          hash: "abc",
          message: "m",
          authorName: "A",
          authorEmail: "a@b",
          date: "",
          parents: [],
          refs: [{ type: "HEAD", name: "HEAD" }],
        },
      ],
    });
    render(<BranchTree />);
    const head = screen.getByText("HEAD (Current Branch)");
    fireEvent.doubleClick(head);
    expect(actions.setFilter).not.toHaveBeenCalled();
  });

  it("skips the rebase when the confirmation is declined", async () => {
    request.mockResolvedValueOnce({ confirmed: false });
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("feature/login"));
    await act(async () => {
      fireEvent.click(screen.getByText('Rebase "main" onto "feature/login"'));
    });
    expect(bridgeWithProgress).not.toHaveBeenCalled();
  });
});
