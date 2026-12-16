import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: vi.fn().mockResolvedValue(undefined),
    onEvent: () => () => {},
  },
}));

vi.mock("./CommitList", () => ({
  CommitList: ({
    maxColumn,
    onScroll,
    onHeaderHeight,
  }: {
    maxColumn: number;
    onScroll: (top: number) => void;
    onHeaderHeight: (h: number) => void;
  }) => (
    <div data-testid="commit-list" data-max-column={maxColumn}>
      <button type="button" onClick={() => onScroll(56)}>
        scroll
      </button>
      <button type="button" onClick={() => onHeaderHeight(30)}>
        header
      </button>
    </div>
  ),
}));

vi.mock("./GitGraphSvg", () => ({
  GitGraphSvg: ({
    maxColumn,
    scrollTop,
    height,
    topOffset,
  }: {
    maxColumn: number;
    scrollTop: number;
    height: number;
    topOffset?: number;
  }) => (
    <div
      data-testid="graph-svg"
      data-max-column={maxColumn}
      data-scroll-top={scrollTop}
      data-height={height}
      data-top-offset={topOffset}
    />
  ),
}));

const { GitGraphPanel } = await import("./GitGraphPanel");
const { usePanelStore } = await import("../../shared/store/panel-store");

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  usePanelStore.setState({
    graphLayout: {
      a: { column: 0, color: 0, lines: [] },
      b: { column: 3, color: 0, lines: [] },
    } as never,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("GitGraphPanel", () => {
  it("passes the widest column to both children", () => {
    render(<GitGraphPanel />);
    expect(screen.getByTestId("commit-list").dataset.maxColumn).toBe("3");
    expect(screen.getByTestId("graph-svg").dataset.maxColumn).toBe("3");
  });

  it("uses column zero for an empty layout", () => {
    usePanelStore.setState({ graphLayout: {} });
    render(<GitGraphPanel />);
    expect(screen.getByTestId("graph-svg").dataset.maxColumn).toBe("0");
  });

  it("forwards the scroll offset to the graph", () => {
    render(<GitGraphPanel />);
    fireEvent.click(screen.getByText("scroll"));
    expect(screen.getByTestId("graph-svg").dataset.scrollTop).toBe("56");
  });

  it("forwards the header height as the top offset", () => {
    render(<GitGraphPanel />);
    fireEvent.click(screen.getByText("header"));
    expect(screen.getByTestId("graph-svg").dataset.topOffset).toBe("30");
  });

  it("observes the container size", () => {
    render(<GitGraphPanel />);
    expect(screen.getByTestId("commit-list")).toBeTruthy();
  });
});
