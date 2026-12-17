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
vi.mock("./TagContextMenu", () => ({
  TagContextMenu: () => <div data-testid="tag-context-menu" />,
}));
vi.mock("./WorktreeConflictDialog", () => ({
  WorktreeConflictDialog: () => <div data-testid="worktree-conflict" />,
}));
vi.mock("./RemoteManagerDialog", () => ({
  RemoteManagerDialog: () => <div data-testid="remote-manager" />,
  DefineRemoteDialog: ({
    mode,
    initialName,
    initialUrl,
    onCancel,
    onSubmit,
  }: {
    mode: string;
    initialName: string;
    initialUrl: string;
    onCancel: () => void;
    onSubmit: (name: string, url: string, fetchRemote: boolean) => void;
  }) => (
    <div data-testid="define-remote">
      <span data-testid="mode">{mode}</span>
      <span data-testid="name">{initialName}</span>
      <span data-testid="url">{initialUrl}</span>
      <button type="button" onClick={onCancel}>
        cancel
      </button>
      <button
        type="button"
        onClick={() => onSubmit("renamed", "git@new.example:x.git", true)}
      >
        submit
      </button>
    </div>
  ),
}));
vi.mock("./RemoteFolderContextMenu", () => ({
  RemoteFolderContextMenu: ({
    remoteName,
    onClose,
    onEdit,
    onRemove,
  }: {
    remoteName: string;
    onClose: () => void;
    onEdit: (name: string, url: string) => void;
    onRemove: (name: string, url: string) => void;
  }) => (
    <div data-testid="remote-menu">
      <span data-testid="remote-name">{remoteName}</span>
      <button type="button" onClick={onClose}>
        close
      </button>
      <button type="button" onClick={() => onEdit(remoteName, "git@a:b.git")}>
        edit
      </button>
      <button type="button" onClick={() => onRemove(remoteName, "git@a:b.git")}>
        remove
      </button>
    </div>
  ),
}));
vi.mock("../../shared/components/ConfirmDialog", () => ({
  ConfirmDialog: ({
    message,
    onConfirm,
    onCancel,
  }: {
    message: string;
    onConfirm: () => void;
    onCancel: () => void;
  }) => (
    <div data-testid="confirm">
      <span data-testid="confirm-message">{message}</span>
      <button type="button" onClick={onConfirm}>
        yes
      </button>
      <button type="button" onClick={onCancel}>
        no
      </button>
    </div>
  ),
}));

const { BranchTree } = await import("./BranchTree");
const { usePanelStore } = await import("../../shared/store/panel-store");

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
    branches: [
      {
        name: "main",
        isRemote: false,
        isCurrent: true,
        ahead: 0,
        behind: 0,
      },
      {
        name: "origin/dev",
        isRemote: true,
        isCurrent: false,
        ahead: 0,
        behind: 0,
      },
    ],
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
    branchGroupByDirectory: true,
    ...overrides,
  } as never);
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  request.mockReset().mockResolvedValue({ remotes: [] });
  bridgeWithProgress.mockReset().mockResolvedValue(undefined);
  reportActionError.mockReset();
  setState();
});

afterEach(() => cleanup());

function remoteFolderRow() {
  return screen.getByText("origin");
}

describe("remote section", () => {
  it("marks the remote section on click", () => {
    render(<BranchTree />);
    fireEvent.click(screen.getByText("Remote"));
    expect(actions.setRemoteSectionSelected).toHaveBeenCalledWith(true);
  });

  it("collapses and expands the remote section on double click", () => {
    render(<BranchTree />);
    const header = screen.getByText("Remote");
    fireEvent.doubleClick(header);
    expect(screen.queryByText("origin")).toBeNull();
    fireEvent.doubleClick(screen.getByText("Remote"));
    expect(screen.getByText("origin")).toBeTruthy();
  });

  it("opens the remote context menu with the manager entry", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(screen.getByText("Remote"));
    fireEvent.click(screen.getByText("Manage Remotes..."));
    expect(screen.getByTestId("remote-manager")).toBeTruthy();
  });
});

describe("remote folder menu", () => {
  it("passes the remote name to the folder menu", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    expect(screen.getByTestId("remote-name").textContent).toBe("origin");
  });

  it("opens the edit dialog with the remote name and url", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("edit"));
    expect(screen.getByTestId("mode").textContent).toBe("edit");
    expect(screen.getByTestId("name").textContent).toBe("origin");
    expect(screen.getByTestId("url").textContent).toBe("git@a:b.git");
  });

  it("renames, re-addresses and fetches the remote", async () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("edit"));
    fireEvent.click(screen.getByText("submit"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("renameRemote", {
      oldName: "origin",
      newName: "renamed",
    });
    expect(request).toHaveBeenCalledWith("setRemoteUrl", {
      name: "renamed",
      url: "git@new.example:x.git",
    });
    expect(request).toHaveBeenCalledWith("fetchAll");
  });

  it("reports a failed edit", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getRemoteUrls"
        ? Promise.resolve({ remotes: [] })
        : Promise.reject(new Error("bad remote")),
    );
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("edit"));
    fireEvent.click(screen.getByText("submit"));
    await act(async () => {});
    expect(reportActionError).toHaveBeenCalled();
  });

  it("closes the edit dialog on cancel", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("edit"));
    fireEvent.click(screen.getByText("cancel"));
    expect(screen.queryByTestId("define-remote")).toBeNull();
  });

  it("removes the remote after confirmation", async () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("remove"));
    expect(screen.getByTestId("confirm-message").textContent).toContain(
      "origin",
    );
    fireEvent.click(screen.getByText("yes"));
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("removeRemote", { name: "origin" });
  });

  it("keeps the remote when the confirmation is declined", async () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("remove"));
    fireEvent.click(screen.getByText("no"));
    await act(async () => {});
    expect(request).not.toHaveBeenCalledWith("removeRemote", expect.anything());
  });

  it("reports a failed removal", async () => {
    request.mockImplementation((cmd: string) =>
      cmd === "getRemoteUrls"
        ? Promise.resolve({ remotes: [] })
        : Promise.reject(new Error("busy")),
    );
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("remove"));
    fireEvent.click(screen.getByText("yes"));
    await act(async () => {});
    expect(reportActionError).toHaveBeenCalled();
  });

  it("closes the folder menu", () => {
    render(<BranchTree />);
    fireEvent.contextMenu(remoteFolderRow());
    fireEvent.click(screen.getByText("close"));
    expect(screen.queryByTestId("remote-menu")).toBeNull();
  });
});

describe("tags section", () => {
  it("hides the tag section when it is not enabled", () => {
    setState({ tagsSectionVisible: false });
    render(<BranchTree />);
    expect(screen.queryByText("Tags")).toBeNull();
  });

  it("collapses and expands the tag list from the header", () => {
    setState({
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
    render(<BranchTree />);
    expect(screen.getByText("v1.0.0")).toBeTruthy();
    fireEvent.click(screen.getByText("Tags"));
    expect(screen.queryByText("v1.0.0")).toBeNull();
    fireEvent.click(screen.getByText("Tags"));
    expect(screen.getByText("v1.0.0")).toBeTruthy();
  });
});

describe("search box", () => {
  it("filters the tree as the query is typed", () => {
    render(<BranchTree />);
    expect(screen.getByText("main")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Branch or tag"), {
      target: { value: "dev" },
    });
    expect(screen.queryByText("main")).toBeNull();
    expect(screen.getByText("dev")).toBeTruthy();
  });

  it("clears the query from the reset icon", () => {
    render(<BranchTree />);
    const input = screen.getByPlaceholderText(
      "Branch or tag",
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "dev" } });
    fireEvent.click(document.querySelector('[style*="right: 4px"]') as Element);
    expect(input.value).toBe("");
  });
});
