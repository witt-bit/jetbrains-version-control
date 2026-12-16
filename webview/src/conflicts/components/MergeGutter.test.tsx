import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MergeBlock } from "../../shared/models/merge";
import { useMergeStore } from "../../shared/store/merge-store";
import { MergeGutter } from "./MergeGutter";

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

const offsets = { left: 10, center: 20, right: 30 };

beforeEach(() => {
  useMergeStore.setState({ blocks: [block()] });
});

afterEach(cleanup);

function gutter(
  position: "left-center" | "center-right",
  overrides: Partial<MergeBlock> = {},
) {
  return render(
    <MergeGutter
      block={block(overrides)}
      position={position}
      lineOffsets={offsets}
    />,
  );
}

function buttonTexts() {
  return Array.from(document.querySelectorAll("button")).map(
    (el) => el.textContent,
  );
}

function lineNumbers() {
  return Array.from(document.querySelectorAll("span"))
    .map((el) => el.textContent)
    .filter((text) => text && /^\d+$/.test(text));
}

describe("MergeGutter", () => {
  it("renders the outer line numbers before the inner ones on the left side", () => {
    gutter("left-center");
    // Rows are interleaved: outer then inner on every row.
    expect(lineNumbers()).toEqual(["10", "20", "11", "21"]);
  });

  it("renders the inner line numbers before the outer ones on the right side", () => {
    gutter("center-right");
    expect(lineNumbers()).toEqual(["20", "30", "21"]);
  });

  it("pads a shorter side with empty line numbers", () => {
    gutter("center-right", { resultLines: ["only-one"] });
    expect(lineNumbers()).toEqual(["20", "30"]);
  });

  it("offers skip and accept on the left side of an undecided conflict", () => {
    gutter("left-center");
    expect(buttonTexts()).toEqual(["×", "»"]);
  });

  it("accepts the left side", () => {
    gutter("left-center");
    fireEvent.click(screen.getByText("»"));
    const next = useMergeStore.getState().blocks[0];
    expect(next.leftAccepted).toBe(true);
    expect(next.resultLines).toEqual(["left-1", "left-2"]);
  });

  it("skips the left side", () => {
    gutter("left-center");
    fireEvent.click(screen.getByText("×"));
    expect(useMergeStore.getState().blocks[0].leftSkipped).toBe(true);
  });

  it("offers accept then skip on the right side", () => {
    gutter("center-right");
    expect(buttonTexts()).toEqual(["«", "×"]);
    fireEvent.click(screen.getByText("×"));
    expect(useMergeStore.getState().blocks[0].rightSkipped).toBe(true);
  });

  it("accepts the right side", () => {
    gutter("center-right");
    fireEvent.click(screen.getByText("«"));
    const next = useMergeStore.getState().blocks[0];
    expect(next.rightAccepted).toBe(true);
    expect(next.resultLines).toEqual(["right-1"]);
  });

  it("shows undo once the side is decided", () => {
    gutter("left-center", { leftAccepted: true, rightSkipped: true });
    expect(buttonTexts()).toEqual(["↩"]);
    fireEvent.click(screen.getByText("↩"));
    expect(useMergeStore.getState().blocks[0].leftAccepted).toBe(false);
  });

  it("shows undo on the right side when it is decided", () => {
    gutter("center-right", { rightAccepted: true, leftSkipped: true });
    fireEvent.click(screen.getByText("↩"));
    expect(useMergeStore.getState().blocks[0].rightAccepted).toBe(false);
  });

  it("shows no action buttons for non-conflict blocks", () => {
    gutter("left-center", {
      state: "equal",
      baseLines: ["a"],
      leftLines: ["a"],
      rightLines: ["a"],
      resultLines: ["a"],
      isResolved: true,
    });
    expect(buttonTexts()).toEqual([]);
  });

  it("sizes the gutter from the layout total height", () => {
    const { container } = gutter("left-center");
    const root = container.firstElementChild as HTMLElement;
    // Two left lines, two result lines → two 20px rows.
    expect(root.style.height).toBe("40px");
  });
});
