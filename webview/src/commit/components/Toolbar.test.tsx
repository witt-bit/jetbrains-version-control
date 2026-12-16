import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
}));

const { Toolbar } = await import("./Toolbar");
const { useCommitStore } = await import("../../shared/store/commit-store");

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue(undefined);
  useCommitStore.setState({
    expandedGroups: new Set(["changes", "unversioned", "staged"]),
    groupByDirectory: false,
    showUnversioned: true,
    collapsedDirs: new Set(),
  });
});

afterEach(cleanup);

function buttons() {
  return Array.from(
    document.querySelectorAll(".commit-toolbar-btn"),
  ) as HTMLButtonElement[];
}

/** [refresh, rollback, shelve, diff, pull, push, viewOptions, expand, collapse] */
const ORDER = [
  "refresh",
  "rollback",
  "shelve",
  "diff",
  "pull",
  "push",
  "viewOptions",
  "expandAll",
  "collapseAll",
];

function button(name: string) {
  return buttons()[ORDER.indexOf(name)];
}

function renderToolbar(overrides: Partial<{ hasChanges: boolean }> = {}) {
  const props = {
    onRefresh: vi.fn(),
    onShelve: vi.fn(),
    onRollback: vi.fn(),
    hasChanges: true,
    ...overrides,
  };
  render(<Toolbar {...props} />);
  return props;
}

describe("commit Toolbar", () => {
  it("renders all nine buttons", () => {
    renderToolbar();
    expect(buttons()).toHaveLength(9);
  });

  it("disables rollback, shelve and diff without changes", () => {
    renderToolbar({ hasChanges: false });
    expect(button("rollback").disabled).toBe(true);
    expect(button("shelve").disabled).toBe(true);
    expect(button("diff").disabled).toBe(true);
    expect(button("refresh").disabled).toBe(false);
    expect(button("pull").disabled).toBe(false);
  });

  it("enables them with changes", () => {
    renderToolbar();
    expect(button("rollback").disabled).toBe(false);
    expect(button("shelve").disabled).toBe(false);
  });

  it("forwards refresh, shelve and rollback to the callbacks", () => {
    const props = renderToolbar();
    fireEvent.click(button("refresh"));
    fireEvent.click(button("shelve"));
    fireEvent.click(button("rollback"));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
    expect(props.onShelve).toHaveBeenCalledTimes(1);
    expect(props.onRollback).toHaveBeenCalledTimes(1);
  });

  it("does not call the callbacks from disabled buttons", () => {
    const props = renderToolbar({ hasChanges: false });
    fireEvent.click(button("shelve"));
    fireEvent.click(button("rollback"));
    expect(props.onShelve).toHaveBeenCalledTimes(0);
    expect(props.onRollback).toHaveBeenCalledTimes(0);
  });

  it("pulls the current branch", () => {
    renderToolbar();
    fireEvent.click(button("pull"));
    expect(mockRequest).toHaveBeenCalledWith("pullBranch", {});
  });

  it("opens the push panel", () => {
    renderToolbar();
    fireEvent.click(button("push"));
    expect(mockRequest).toHaveBeenCalledWith("openPushPanel");
  });

  it("expands the three groups and every directory", () => {
    useCommitStore.setState({
      expandedGroups: new Set(),
      groupByDirectory: true,
      collapsedDirs: new Set(["src"]),
    });
    renderToolbar();
    fireEvent.click(button("expandAll"));
    const state = useCommitStore.getState();
    expect(state.expandedGroups.has("changes")).toBe(true);
    expect(state.expandedGroups.has("staged")).toBe(true);
    expect(state.expandedGroups.has("unversioned")).toBe(true);
    expect(state.collapsedDirs.size).toBe(0);
  });

  it("does not collapse a group that is already expanded on expand all", () => {
    renderToolbar();
    fireEvent.click(button("expandAll"));
    expect(useCommitStore.getState().expandedGroups.size).toBe(3);
  });

  it("collapses the three groups", () => {
    renderToolbar();
    fireEvent.click(button("collapseAll"));
    expect(useCommitStore.getState().expandedGroups.size).toBe(0);
  });

  it("leaves already collapsed groups alone", () => {
    useCommitStore.setState({ expandedGroups: new Set(["changes"]) });
    renderToolbar();
    fireEvent.click(button("collapseAll"));
    expect(useCommitStore.getState().expandedGroups.size).toBe(0);
  });

  it("opens the view options menu with both sections", () => {
    renderToolbar();
    fireEvent.click(button("viewOptions"));
    expect(screen.getByText("Group By")).toBeTruthy();
    expect(screen.getByText("Directory")).toBeTruthy();
    expect(screen.getByText("Show")).toBeTruthy();
    expect(screen.getByText("Unversioned Files")).toBeTruthy();
  });

  it("toggles directory grouping from the menu", () => {
    renderToolbar();
    fireEvent.click(button("viewOptions"));
    fireEvent.click(screen.getByText("Directory"));
    expect(useCommitStore.getState().groupByDirectory).toBe(true);
    expect(screen.queryByText("Group By")).toBeNull();
  });

  it("toggles unversioned files from the menu", () => {
    renderToolbar();
    fireEvent.click(button("viewOptions"));
    fireEvent.click(screen.getByText("Unversioned Files"));
    expect(useCommitStore.getState().showUnversioned).toBe(false);
  });

  it("closes the view options menu on Escape", () => {
    renderToolbar();
    fireEvent.click(button("viewOptions"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Group By")).toBeNull();
  });

  it("closes the view options menu when clicking outside", () => {
    renderToolbar();
    fireEvent.click(button("viewOptions"));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Group By")).toBeNull();
  });
});
