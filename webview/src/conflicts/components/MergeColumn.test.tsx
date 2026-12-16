import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MergeBlock } from "../../shared/models/merge";

let highlighter: unknown = null;
vi.mock("../../shared/hooks/useShiki", () => ({
  useShiki: () => highlighter,
}));

const { MergeColumn } = await import("./MergeColumn");

afterEach(() => {
  cleanup();
  highlighter = null;
});

const block = (overrides: Partial<MergeBlock> = {}): MergeBlock => ({
  id: "b1",
  state: "conflict",
  baseLines: ["base"],
  leftLines: ["left-1", "left-2"],
  rightLines: ["right-1"],
  resultLines: ["left-1", "left-2"],
  isResolved: false,
  leftAccepted: false,
  rightAccepted: false,
  leftSkipped: false,
  rightSkipped: false,
  ...overrides,
});

function column(
  side: "left" | "center" | "right",
  overrides: Partial<MergeBlock> = {},
) {
  return render(
    <MergeColumn block={block(overrides)} side={side} language="typescript" />,
  );
}

function root(container: HTMLElement) {
  return container.firstElementChild as HTMLElement;
}

function lineDivs(container: HTMLElement) {
  return Array.from(container.querySelectorAll("div")).filter(
    (el) => el.style.height === "20px",
  );
}

describe("MergeColumn", () => {
  it("renders the lines of the chosen side", () => {
    column("left", { state: "equal" });
    expect(screen.getByText("left-1")).toBeTruthy();
    expect(screen.getByText("left-2")).toBeTruthy();
    expect(screen.queryByText("right-1")).toBeNull();
  });

  it("renders the right side", () => {
    column("right", { state: "equal" });
    expect(screen.getByText("right-1")).toBeTruthy();
  });

  it("renders the result lines in the center", () => {
    column("center", { resultLines: ["resolved"] });
    expect(screen.getByText("resolved")).toBeTruthy();
  });

  it("pads the shorter sides to the tallest column", () => {
    const { container } = column("right");
    // right has 1 line, but the block is 2 lines tall → 1 padding row.
    expect(lineDivs(container)).toHaveLength(2);
  });

  it("uses a transparent background for equal blocks", () => {
    const { container } = column("left", { state: "equal" });
    expect(root(container).style.backgroundColor).toBe("transparent");
  });

  it("tints the conflicting sides red", () => {
    const { container } = column("left");
    expect(root(container).style.backgroundColor).toBe("rgba(255, 0, 0, 0.1)");
  });

  it("tints the center more lightly than the sides", () => {
    const { container } = column("center");
    expect(root(container).style.backgroundColor).toBe("rgba(255, 0, 0, 0.05)");
  });

  it("tints a one-sided modification blue on the changed side", () => {
    const left = column("left", { state: "modified_left" });
    expect(root(left.container).style.backgroundColor).toBe(
      "rgba(0, 150, 255, 0.1)",
    );
    cleanup();
    const right = column("right", { state: "modified_left" });
    expect(root(right.container).style.backgroundColor).toBe("transparent");
  });

  it("tints the right side for a right-only modification", () => {
    const { container } = column("right", { state: "modified_right" });
    expect(root(container).style.backgroundColor).toBe(
      "rgba(0, 150, 255, 0.1)",
    );
  });

  it("drops the tint and adds dashed borders once the side is decided", () => {
    const { container } = column("left", { leftAccepted: true });
    const el = root(container);
    expect(el.style.backgroundColor).toBe("transparent");
    expect(el.style.borderTop).toContain("dashed");
    expect(el.style.borderBottom).toContain("dashed");
  });

  it("treats a skipped side as decided", () => {
    const { container } = column("right", { rightSkipped: true });
    expect(root(container).style.borderTop).toContain("dashed");
  });

  it("leaves an undecided side without borders", () => {
    const { container } = column("left");
    expect(root(container).style.borderTop).toBe("");
  });

  it("highlights changed words with a background on a conflicting side", () => {
    const { container } = column("left", {
      rightLines: ["left-9"],
    });
    const spans = Array.from(container.querySelectorAll("span"));
    expect(spans.some((s) => s.style.backgroundColor !== "")).toBe(true);
  });

  it("uses syntax colors when a highlighter is available", () => {
    highlighter = {
      codeToTokens: (line: string) => [[{ content: line, color: "#abc" }]],
    };
    const { container } = column("left", { state: "equal" });
    const span = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent === "left-1",
    );
    expect(span).toBeTruthy();
    expect((span as HTMLElement).style.color).toBe("rgb(170, 187, 204)");
  });

  it("retries with typescript when the language is unknown", () => {
    const seen: string[] = [];
    highlighter = {
      codeToTokens: (line: string, opts: { lang: string }) => {
        seen.push(opts.lang);
        if (opts.lang !== "typescript") throw new Error("unknown lang");
        return [[{ content: line, color: "#abc" }]];
      },
    };
    column("left", { state: "equal" });
    expect(seen[0]).toBe("typescript");
  });

  it("keeps an empty line as a single space", () => {
    column("left", { state: "equal", leftLines: ["", "x"] });
    const divs = lineDivs(document.body);
    expect(divs.some((d) => d.textContent === " ")).toBe(true);
  });
});
