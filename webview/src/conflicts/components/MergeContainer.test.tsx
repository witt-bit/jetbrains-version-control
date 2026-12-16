import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MergeBlock } from "../../shared/models/merge";
import { useMergeStore } from "../../shared/store/merge-store";

vi.mock("./MergeColumn", () => ({
  MergeColumn: ({ side }: { side: string }) => (
    <div data-testid={`col-${side}`} />
  ),
}));

vi.mock("./MergeGutter", () => ({
  MergeGutter: ({ position }: { position: string }) => (
    <div data-testid={`gutter-${position}`} />
  ),
}));

const { MergeContainer } = await import("./MergeContainer");

function block(id: string, overrides: Partial<MergeBlock> = {}): MergeBlock {
  return {
    id,
    state: "conflict",
    baseLines: ["base"],
    leftLines: ["left1", "left2"],
    rightLines: ["right1"],
    resultLines: ["base"],
    isResolved: false,
    leftAccepted: false,
    rightAccepted: false,
    leftSkipped: false,
    rightSkipped: false,
    ...overrides,
  };
}

beforeEach(() => {
  useMergeStore.setState({
    blocks: [block("b1"), block("b2")],
    initialBlocks: [block("b1"), block("b2")],
    language: "typescript",
  });
});

afterEach(cleanup);

describe("MergeContainer", () => {
  it("renders the three column headers", () => {
    render(<MergeContainer />);
    expect(screen.getByText("Left (Theirs)")).toBeTruthy();
    expect(screen.getByText("Center (Result)")).toBeTruthy();
    expect(screen.getByText("Right (Yours)")).toBeTruthy();
  });

  it("renders a column per side for every block", () => {
    render(<MergeContainer />);
    expect(screen.getAllByTestId("col-left")).toHaveLength(2);
    expect(screen.getAllByTestId("col-center")).toHaveLength(2);
    expect(screen.getAllByTestId("col-right")).toHaveLength(2);
  });

  it("renders both gutters for every block", () => {
    render(<MergeContainer />);
    expect(screen.getAllByTestId("gutter-left-center")).toHaveLength(2);
    expect(screen.getAllByTestId("gutter-center-right")).toHaveLength(2);
  });

  it("renders no columns when there are no blocks", () => {
    useMergeStore.setState({ blocks: [] });
    render(<MergeContainer />);
    expect(screen.queryAllByTestId("col-center")).toHaveLength(0);
    // The headers still render.
    expect(screen.getByText("Center (Result)")).toBeTruthy();
  });

  it("outlines the active block in the center column", () => {
    const { rerender } = render(<MergeContainer activeBlockId="b2" />);
    const outlined = Array.from(document.querySelectorAll("div")).filter((d) =>
      (d as HTMLElement).style.outline.includes("solid"),
    );
    expect(outlined).toHaveLength(1);
    rerender(<MergeContainer activeBlockId="b1" />);
    const next = Array.from(document.querySelectorAll("div")).filter((d) =>
      (d as HTMLElement).style.outline.includes("solid"),
    );
    expect(next).toHaveLength(1);
  });

  it("clears the active block when the container is clicked", () => {
    const onClearActive = vi.fn();
    render(<MergeContainer activeBlockId="b1" onClearActive={onClearActive} />);
    fireEvent.click(screen.getByText("Center (Result)"));
    expect(onClearActive).toHaveBeenCalledTimes(1);
  });

  it("syncs vertical scroll from one column to the others", () => {
    render(<MergeContainer />);
    const left = screen.getByText("Left (Theirs)").parentElement
      ?.parentElement as HTMLElement;
    const center = screen.getByText("Center (Result)").parentElement
      ?.parentElement as HTMLElement;
    const right = screen.getByText("Right (Yours)").parentElement
      ?.parentElement as HTMLElement;
    Object.defineProperty(left, "scrollTop", { value: 0, writable: true });
    Object.defineProperty(center, "scrollTop", { value: 0, writable: true });
    Object.defineProperty(right, "scrollTop", { value: 0, writable: true });
    left.scrollTop = 120;
    fireEvent.scroll(left);
    expect(center.scrollTop).toBe(120);
    expect(right.scrollTop).toBe(120);
  });

  it("syncs horizontal scroll as well", () => {
    render(<MergeContainer />);
    const left = screen.getByText("Left (Theirs)").parentElement
      ?.parentElement as HTMLElement;
    const right = screen.getByText("Right (Yours)").parentElement
      ?.parentElement as HTMLElement;
    Object.defineProperty(left, "scrollLeft", { value: 0, writable: true });
    Object.defineProperty(right, "scrollLeft", { value: 0, writable: true });
    left.scrollLeft = 40;
    fireEvent.scroll(left);
    expect(right.scrollLeft).toBe(40);
  });

  it("does not echo a scroll back to its own source column", () => {
    render(<MergeContainer />);
    const center = screen.getByText("Center (Result)").parentElement
      ?.parentElement as HTMLElement;
    Object.defineProperty(center, "scrollTop", { value: 0, writable: true });
    center.scrollTop = 55;
    fireEvent.scroll(center);
    expect(center.scrollTop).toBe(55);
  });
});
