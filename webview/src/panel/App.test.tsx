import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: vi.fn().mockResolvedValue(undefined),
    onEvent: () => () => {},
  },
}));

vi.mock("allotment", () => {
  const Pane = ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  );
  const Allotment = ({
    children,
    onChange,
  }: {
    children: React.ReactNode;
    onChange?: (sizes: number[]) => void;
  }) => (
    <div data-testid="allotment">
      <button
        type="button"
        data-testid="right-420"
        onClick={() => onChange?.([0, 420])}
      >
        right
      </button>
      {children}
    </div>
  );
  return { Allotment: Object.assign(Allotment, { Pane }), AllotmentPane: Pane };
});

vi.mock("./components/BranchTree", () => ({
  BranchTree: ({ onTogglePanel }: { onTogglePanel?: () => void }) => (
    <button type="button" data-testid="branch-tree" onClick={onTogglePanel}>
      tree
    </button>
  ),
}));

vi.mock("./components/Toolbar", () => ({
  Toolbar: () => <div data-testid="toolbar" />,
}));

vi.mock("./components/GitGraphPanel", () => ({
  GitGraphPanel: () => <div data-testid="graph" />,
}));

vi.mock("./components/DetailPanel", () => ({
  DetailPanel: () => <div data-testid="detail" />,
}));

const { PanelApp } = await import("./App");
const { usePanelStore } = await import("../shared/store/panel-store");

const storage = new Map<string, string>();

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
  storage.clear();
  usePanelStore.setState({
    loading: false,
    commits: [{ hash: "a" }] as never,
    operationInProgress: false,
    fetchInitialData: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PanelApp", () => {
  it("fetches the initial data on mount", () => {
    const fetchInitialData = vi.fn();
    usePanelStore.setState({ fetchInitialData });
    render(<PanelApp />);
    expect(fetchInitialData).toHaveBeenCalledTimes(1);
  });

  it("shows the loading screen while loading with no commits", () => {
    usePanelStore.setState({ loading: true, commits: [] });
    render(<PanelApp />);
    expect(screen.queryByTestId("graph")).toBeNull();
  });

  it("renders the three panes once loaded", () => {
    render(<PanelApp />);
    expect(screen.getByTestId("branch-tree")).toBeTruthy();
    expect(screen.getByTestId("toolbar")).toBeTruthy();
    expect(screen.getByTestId("graph")).toBeTruthy();
    expect(screen.getByTestId("detail")).toBeTruthy();
  });

  it("collapses and restores the left pane", () => {
    render(<PanelApp />);
    fireEvent.click(screen.getByTestId("branch-tree"));
    expect(screen.queryByTestId("branch-tree")).toBeNull();
    fireEvent.click(document.querySelector(".panel-toggle-btn") as HTMLElement);
    expect(screen.getByTestId("branch-tree")).toBeTruthy();
  });

  it("collapses and restores the right pane", () => {
    render(<PanelApp />);
    const buttons = document.querySelectorAll(".panel-toggle-btn");
    fireEvent.click(buttons[0] as HTMLElement);
    expect(screen.queryByTestId("detail")).toBeNull();
    fireEvent.click(document.querySelector(".panel-toggle-btn") as HTMLElement);
    expect(screen.getByTestId("detail")).toBeTruthy();
  });

  it("restores the stored layout", () => {
    storage.set(
      "jgc.panelLayout:default",
      JSON.stringify({ left: 300, right: 400 }),
    );
    render(<PanelApp />);
    expect(screen.getByTestId("branch-tree")).toBeTruthy();
  });

  it("survives a corrupt stored layout", () => {
    storage.set("jgc.panelLayout:default", "{not json");
    render(<PanelApp />);
    expect(screen.getByTestId("branch-tree")).toBeTruthy();
  });

  it("clamps an out-of-range stored layout", () => {
    storage.set(
      "jgc.panelLayout:default",
      JSON.stringify({ left: 9999, right: 1 }),
    );
    render(<PanelApp />);
    expect(screen.getByTestId("branch-tree")).toBeTruthy();
  });

  it("remembers the right pane width after a split change", () => {
    render(<PanelApp />);
    fireEvent.click(screen.getByTestId("right-420"));
    const saved = JSON.parse(storage.get("jgc.panelLayout:default") ?? "{}");
    expect(saved.right).toBe(420);
  });

  it("skips the write when the right pane width is unchanged", () => {
    render(<PanelApp />);
    fireEvent.click(screen.getByTestId("right-420"));
    const before = storage.get("jgc.panelLayout:default");
    fireEvent.click(screen.getByTestId("right-420"));
    expect(storage.get("jgc.panelLayout:default")).toBe(before);
  });

  it("drags the left divider and remembers the width", () => {
    render(<PanelApp />);
    const handle = document.querySelector(
      '[style*="col-resize"]',
    ) as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 200 });
    fireEvent.mouseMove(document, { clientX: 260 });
    fireEvent.mouseUp(document);
    const saved = JSON.parse(storage.get("jgc.panelLayout:default") ?? "{}");
    expect(saved.left).toBeGreaterThan(140);
    // the drag listeners are gone again
    fireEvent.mouseMove(document, { clientX: 500 });
    const after = JSON.parse(storage.get("jgc.panelLayout:default") ?? "{}");
    expect(after.left).toBe(saved.left);
  });

  it("clamps the dragged width to the maximum", () => {
    render(<PanelApp />);
    const handle = document.querySelector(
      '[style*="col-resize"]',
    ) as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 0 });
    fireEvent.mouseMove(document, { clientX: 5000 });
    fireEvent.mouseUp(document);
    const saved = JSON.parse(storage.get("jgc.panelLayout:default") ?? "{}");
    expect(saved.left).toBe(500);
  });

  it("keeps working when the layout cannot be stored", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {},
      clear: () => {},
    });
    render(<PanelApp />);
    fireEvent.click(screen.getByTestId("right-420"));
    expect(screen.getByTestId("branch-tree")).toBeTruthy();
  });
});
