import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
}));

const { BranchSidebar } = await import("./BranchSidebar");
const { usePanelStore } = await import("../../shared/store/panel-store");

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue(undefined);
  usePanelStore.setState({
    selectedBranches: [],
    branchGroupByDirectory: false,
    tagsSectionVisible: true,
  });
});

afterEach(cleanup);

function buttons() {
  return Array.from(
    document.querySelectorAll(".branch-sidebar-btn"),
  ) as HTMLButtonElement[];
}

function commands(name: string) {
  return mockRequest.mock.calls.filter((c) => c[0] === name);
}

/**
 * Button order in the sidebar:
 * 0 collapse-panel (only with onTogglePanel), 1 new branch, 2 update,
 * 3 delete, 4 compare, 5 show my branches, 6 fetch, 7 favorite, 8 navigate to
 * head, 9 settings, 10 group-by-directory, 11 expand all, 12 collapse all.
 */
function index(name: string) {
  const order = [
    "collapsePanel",
    "newBranch",
    "update",
    "delete",
    "compare",
    "myBranches",
    "fetch",
    "favorite",
    "navigateToHead",
    "settings",
    "groupBy",
    "expandAll",
    "collapseAll",
  ];
  return order.indexOf(name);
}

describe("BranchSidebar", () => {
  it("renders every toolbar button", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    expect(buttons()).toHaveLength(13);
  });

  it("omits the collapse-panel button when no handler is given", () => {
    render(<BranchSidebar />);
    expect(buttons()).toHaveLength(12);
  });

  it("disables the buttons that need exactly one selected branch", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    for (const name of ["update", "delete", "compare", "favorite"]) {
      expect(buttons()[index(name)].disabled).toBe(true);
    }
    expect(buttons()[index("navigateToHead")].disabled).toBe(true);
    expect(buttons()[index("fetch")].disabled).toBe(false);
  });

  it("enables them once a single branch is selected", () => {
    usePanelStore.setState({ selectedBranches: ["main"] });
    render(<BranchSidebar onTogglePanel={() => {}} />);
    for (const name of ["update", "delete", "compare", "favorite"]) {
      expect(buttons()[index(name)].disabled).toBe(false);
    }
  });

  it("stays disabled when several branches are selected", () => {
    usePanelStore.setState({ selectedBranches: ["main", "dev"] });
    render(<BranchSidebar onTogglePanel={() => {}} />);
    expect(buttons()[index("delete")].disabled).toBe(true);
  });

  it("calls onTogglePanel from the collapse button", () => {
    const onTogglePanel = vi.fn();
    render(<BranchSidebar onTogglePanel={onTogglePanel} />);
    fireEvent.click(buttons()[index("collapsePanel")]);
    expect(onTogglePanel).toHaveBeenCalledTimes(1);
  });

  it("prefers onNewBranch over the bridge prompt", () => {
    const onNewBranch = vi.fn();
    render(
      <BranchSidebar onTogglePanel={() => {}} onNewBranch={onNewBranch} />,
    );
    fireEvent.click(buttons()[index("newBranch")]);
    expect(onNewBranch).toHaveBeenCalledTimes(1);
    expect(commands("createBranchPrompt")).toHaveLength(0);
  });

  it("falls back to the bridge prompt for a new branch", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("newBranch")]);
    expect(commands("createBranchPrompt")).toHaveLength(1);
  });

  it("sends the selected branch to each branch command", () => {
    usePanelStore.setState({ selectedBranches: ["feature/x"] });
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("update")]);
    fireEvent.click(buttons()[index("delete")]);
    fireEvent.click(buttons()[index("compare")]);
    fireEvent.click(buttons()[index("favorite")]);
    fireEvent.click(buttons()[index("navigateToHead")]);
    expect(commands("pullBranch")[0][1]).toEqual({ branchName: "feature/x" });
    expect(commands("deleteBranchPrompt")[0][1]).toEqual({
      branchName: "feature/x",
    });
    expect(commands("compareWithCurrent")[0][1]).toEqual({
      branchName: "feature/x",
    });
    expect(commands("toggleFavorite")[0][1]).toEqual({
      branchName: "feature/x",
    });
    expect(commands("navigateToHead")[0][1]).toEqual({
      branchName: "feature/x",
    });
  });

  it("does nothing for the branch commands without a selection", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("update")]);
    fireEvent.click(buttons()[index("delete")]);
    expect(mockRequest).toHaveBeenCalledTimes(0);
  });

  it("fetches and searches my branches", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("fetch")]);
    fireEvent.click(buttons()[index("myBranches")]);
    expect(commands("fetchAll")).toHaveLength(1);
    expect(commands("showMyBranches")).toHaveLength(1);
  });

  it("broadcasts expand-all and collapse-all as window events", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    const seen: string[] = [];
    const listener = (e: Event) => seen.push(e.type);
    window.addEventListener("branch-tree-expand-all", listener);
    window.addEventListener("branch-tree-collapse-all", listener);
    fireEvent.click(buttons()[index("expandAll")]);
    fireEvent.click(buttons()[index("collapseAll")]);
    window.removeEventListener("branch-tree-expand-all", listener);
    window.removeEventListener("branch-tree-collapse-all", listener);
    expect(seen).toEqual([
      "branch-tree-expand-all",
      "branch-tree-collapse-all",
    ]);
  });

  it("toggles the directory grouping and marks the button active", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    expect(buttons()[index("groupBy")].className).not.toContain("active");
    fireEvent.click(buttons()[index("groupBy")]);
    expect(usePanelStore.getState().branchGroupByDirectory).toBe(true);
    expect(buttons()[index("groupBy")].className).toContain("active");
  });

  it("opens the settings menu with the single-click options", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("settings")]);
    expect(screen.getByText("On Single Click")).toBeTruthy();
    expect(screen.getByText("Update Branch Filter")).toBeTruthy();
  });

  it("sends the chosen single-click action and closes the menu", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("settings")]);
    fireEvent.click(screen.getByText("Update Branch Filter"));
    expect(commands("setSingleClickAction")[0][1]).toEqual({
      action: "updateBranchFilter",
    });
    expect(screen.queryByText("On Single Click")).toBeNull();
  });

  it("toggles the Show tags preference from the settings menu", () => {
    render(<BranchSidebar onTogglePanel={() => {}} />);
    fireEvent.click(buttons()[index("settings")]);
    fireEvent.click(screen.getByText("Show Tags"));
    expect(usePanelStore.getState().tagsSectionVisible).toBe(false);
  });
});
