import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePanelStore } from "../../shared/store/panel-store";

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: vi.fn().mockResolvedValue(undefined),
    onEvent: () => () => {},
  },
}));

const { GitGraphSvg } = await import("./GitGraphSvg");

function commit(hash: string, parents: string[] = [], refs: unknown[] = []) {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents,
    authorName: "A",
    authorEmail: "a@b",
    authorDate: "2024-01-01T00:00:00Z",
    subject: hash,
    body: "",
    refs,
  };
}

function lane(column: number, toCommit: string, color = 0) {
  return {
    column,
    color,
    lines: [
      {
        fromColumn: column,
        toColumn: column,
        toCommit,
        type: "straight" as const,
      },
    ],
  };
}

beforeEach(() => {
  usePanelStore.setState({
    commits: [],
    visibleCommits: [],
    graphLayout: {},
    collapsedSequenceIds: new Set<string>(),
  });
});

afterEach(() => {
  cleanup();
});

function svg(container: HTMLElement) {
  return container.querySelector("svg") as SVGSVGElement;
}

describe("GitGraphSvg", () => {
  it("renders nothing for an empty history", () => {
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(svg(container)).toBeTruthy();
    expect(container.querySelectorAll("circle")).toHaveLength(0);
    expect(container.querySelectorAll("path")).toHaveLength(0);
  });

  it("draws one node per visible commit", () => {
    usePanelStore.setState({
      commits: [commit("a", []), commit("b", ["a"])] as never,
      visibleCommits: [commit("a", []), commit("b", ["a"])] as never,
      graphLayout: { a: lane(0, "a"), b: lane(0, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(container.querySelectorAll("circle").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".graph-line-group").length).toBe(2);
  });

  it("sizes the svg from the column count", () => {
    usePanelStore.setState({
      commits: [commit("a")] as never,
      visibleCommits: [commit("a")] as never,
      graphLayout: { a: lane(2, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={2} scrollTop={0} height={300} />,
    );
    expect(svg(container).getAttribute("width")).toBe("42");
  });

  it("marks a merge commit with the hollow inner circle", () => {
    usePanelStore.setState({
      commits: [commit("m", ["a", "b"])] as never,
      visibleCommits: [commit("m", ["a", "b"])] as never,
      graphLayout: { m: lane(0, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(container.querySelectorAll("circle")).toHaveLength(3);
  });

  it("draws the HEAD ring around the head commit", () => {
    usePanelStore.setState({
      commits: [commit("a", [], [{ type: "HEAD", name: "main" }])] as never,
      visibleCommits: [
        commit("a", [], [{ type: "HEAD", name: "main" }]),
      ] as never,
      graphLayout: { a: lane(0, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    const ring = container.querySelector("circle[opacity='0.22']");
    expect(ring).toBeTruthy();
  });

  it("hides rows outside the viewport", () => {
    const hashes = Array.from({ length: 60 }, (_, i) => `c${i}`);
    const commits = hashes.map((h, i) =>
      commit(h, i + 1 < hashes.length ? [hashes[i + 1]] : []),
    );
    const graphLayout: Record<string, unknown> = {};
    for (let i = 0; i < hashes.length; i++) {
      graphLayout[hashes[i]] = lane(
        0,
        i + 1 < hashes.length ? hashes[i + 1] : hashes[i],
      );
    }
    usePanelStore.setState({
      commits: commits as never,
      visibleCommits: commits as never,
      graphLayout: graphLayout as never,
    });
    const short = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={40} />,
    );
    expect(
      short.container.querySelectorAll(".graph-line-group").length,
    ).toBeLessThan(20);
    cleanup();
    const full = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={2000} />,
    );
    expect(full.container.querySelectorAll(".graph-line-group").length).toBe(
      60,
    );
  });

  it("draws a dashed line for a hidden parent", () => {
    usePanelStore.setState({
      commits: [commit("a")] as never,
      visibleCommits: [commit("a")] as never,
      graphLayout: {
        a: {
          column: 0,
          color: 0,
          lines: [
            {
              fromColumn: 0,
              toColumn: 0,
              toCommit: "gone",
              type: "straight",
              hiddenParent: true,
            },
          ],
        },
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(container.querySelector("polygon")).toBeTruthy();
  });

  it("makes a collapsible sequence clickable and collapses it", () => {
    const commits = [
      commit("head", ["a"]),
      commit("a", ["b"]),
      commit("b", ["c"]),
      commit("c", ["d"]),
      commit("d", []),
    ];
    usePanelStore.setState({
      commits: commits as never,
      visibleCommits: commits as never,
      graphLayout: {
        head: lane(0, "a"),
        a: lane(0, "b"),
        b: lane(0, "c"),
        c: lane(0, "d"),
        d: lane(0, "d"),
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={400} />,
    );
    const interactive = container.querySelector(
      ".graph-sequence-line.interactive",
    ) as SVGGElement;
    expect(interactive).toBeTruthy();
    fireEvent.click(interactive);
    expect(usePanelStore.getState().collapsedSequenceIds.size).toBe(1);
  });

  it("tracks the hovered sequence", () => {
    const commits = [
      commit("head", ["a"]),
      commit("a", ["b"]),
      commit("b", ["c"]),
      commit("c", ["d"]),
      commit("d", []),
    ];
    usePanelStore.setState({
      commits: commits as never,
      visibleCommits: commits as never,
      graphLayout: {
        head: lane(0, "a"),
        a: lane(0, "b"),
        b: lane(0, "c"),
        c: lane(0, "d"),
        d: lane(0, "d"),
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={400} />,
    );
    const interactive = container.querySelector(
      ".graph-sequence-line.interactive",
    ) as SVGGElement;
    fireEvent.mouseEnter(interactive);
    expect(
      container.querySelector(".graph-sequence-line.sequence-hover"),
    ).toBeTruthy();
    fireEvent.mouseLeave(interactive);
    expect(
      container.querySelector(".graph-sequence-line.sequence-hover"),
    ).toBeNull();
  });

  it("offsets the graph by the header height", () => {
    usePanelStore.setState({
      commits: [commit("a")] as never,
      visibleCommits: [commit("a")] as never,
      graphLayout: { a: lane(0, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} topOffset={24} />,
    );
    expect(svg(container).style.top).toBe("24px");
  });

  it("translates the graph by the scroll offset", () => {
    usePanelStore.setState({
      commits: [commit("a"), commit("b")] as never,
      visibleCommits: [commit("a"), commit("b")] as never,
      graphLayout: { a: lane(0, "a"), b: lane(0, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={28} height={300} />,
    );
    expect(container.querySelector("g")?.getAttribute("transform")).toBe(
      "translate(0, -28)",
    );
  });

  it("skips commits that have no lane entry", () => {
    usePanelStore.setState({
      commits: [commit("a"), commit("b")] as never,
      visibleCommits: [commit("a"), commit("b")] as never,
      graphLayout: { a: lane(0, "a") },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(container.querySelectorAll(".graph-line-group")).toHaveLength(1);
  });

  it("marks the svg as decorative", () => {
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(svg(container).getAttribute("aria-hidden")).toBe("true");
  });
});
