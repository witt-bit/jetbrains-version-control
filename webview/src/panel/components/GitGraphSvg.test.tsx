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

  it("draws diagonal lines when lanes change over multiple rows", () => {
    const commits = [
      commit("a", ["c"]),
      commit("b", ["d"]),
      commit("c", []),
      commit("d", []),
    ];
    usePanelStore.setState({
      commits: commits as never,
      visibleCommits: commits as never,
      graphLayout: {
        a: {
          column: 0,
          color: 0,
          lines: [
            { fromColumn: 0, toColumn: 1, toCommit: "c", type: "branch" },
          ],
        },
        b: {
          column: 1,
          color: 1,
          lines: [{ fromColumn: 1, toColumn: 0, toCommit: "d", type: "merge" }],
        },
        c: lane(1, "c", 1),
        d: lane(0, "d"),
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={1} scrollTop={0} height={300} />,
    );
    const paths = Array.from(container.querySelectorAll("path")).map((p) =>
      p.getAttribute("d"),
    );
    expect(paths).toContain("M 11 14 L 21 42 L 21 70");
    expect(paths).toContain("M 21 42 L 21 70 L 11 98");
  });

  it("draws a short diagonal when there is not enough vertical space", () => {
    const commits = [commit("a", ["b"]), commit("b", [])];
    usePanelStore.setState({
      commits: commits as never,
      visibleCommits: commits as never,
      graphLayout: {
        a: {
          column: 0,
          color: 0,
          lines: [
            {
              fromColumn: 0,
              toColumn: 1,
              toCommit: "b",
              type: "branch",
            },
          ],
        },
        b: lane(1, "b"),
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={1} scrollTop={0} height={300} />,
    );
    const paths = Array.from(container.querySelectorAll("path")).map((p) =>
      p.getAttribute("d"),
    );
    expect(paths.some((d) => d === "M 11 14 L 21 42")).toBe(true);
  });

  it("draws a stub for a hidden non-straight parent", () => {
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
              toColumn: 2,
              toCommit: "gone",
              type: "branch",
            },
          ],
        },
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={2} scrollTop={0} height={300} />,
    );
    const paths = Array.from(container.querySelectorAll("path")).map((p) =>
      p.getAttribute("d"),
    );
    expect(paths.some((d) => d?.startsWith("M 11 14 L 16 "))).toBe(true);
  });

  it("treats a cyclic hidden parent chain as a stub", () => {
    usePanelStore.setState({
      commits: [commit("a")] as never,
      visibleCommits: [commit("a")] as never,
      graphLayout: {
        a: lane(0, "x"),
        x: lane(0, "y"),
        y: lane(0, "x"),
      },
    });
    const { container } = render(
      <GitGraphSvg maxColumn={0} scrollTop={0} height={300} />,
    );
    expect(container.querySelectorAll(".graph-line-group")).toHaveLength(1);
  });

  it("does not collapse chains with merges, refs, missing parents or lane changes", () => {
    const base = () => [
      commit("head", ["a"]),
      commit("a", ["b"]),
      commit("b", ["tail"]),
      commit("tail", []),
    ];
    const lanes = () => ({
      head: lane(0, "a"),
      a: lane(0, "b"),
      b: lane(0, "tail"),
      tail: lane(0, "tail"),
    });
    const renderChain = (
      commits: ReturnType<typeof base>,
      layout: Record<string, unknown>,
    ) => {
      usePanelStore.setState({
        commits: commits as never,
        visibleCommits: commits as never,
        graphLayout: layout as never,
      });
      const r = render(
        <GitGraphSvg maxColumn={1} scrollTop={0} height={400} />,
      );
      const count = r.container.querySelectorAll(
        ".graph-sequence-line.interactive",
      ).length;
      cleanup();
      return count;
    };

    // Two children on the same parent break the chain.
    expect(
      renderChain([commit("head2", ["a"]), ...base()], {
        head2: lane(1, "a", 1),
        ...lanes(),
      }),
    ).toBe(0);

    // A ref on an intermediate breaks the chain.
    const withRef = base().map((c) =>
      c.hash === "a" ? { ...c, refs: [{ type: "branch", name: "x" }] } : c,
    );
    expect(renderChain(withRef, lanes())).toBe(0);

    // A parent missing from the loaded commits.
    expect(
      renderChain([commit("head", ["a"]), commit("a", ["gone"])], {
        head: lane(0, "a"),
        a: lane(0, "gone"),
      }),
    ).toBe(0);

    // A lane missing from the layout.
    const noLane = lanes();
    delete (noLane as Record<string, unknown>).a;
    expect(renderChain(base(), noLane)).toBe(0);

    // Column change in the middle of the chain.
    const colChange = lanes();
    colChange.a = lane(1, "b", 0);
    expect(renderChain(base(), colChange)).toBe(0);

    // Color change in the middle of the chain.
    const colorChange = lanes();
    colorChange.a = lane(0, "b", 1);
    expect(renderChain(base(), colorChange)).toBe(0);
  });
});
