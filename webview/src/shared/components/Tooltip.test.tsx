import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tooltip } from "./Tooltip";

// jsdom reports every rect as 0×0, which puts the popup at left 0 and makes
// the overflow-correction effect shift it forever. Give the elements a real
// box so positioning settles.
const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

describe("Tooltip", () => {
  let spy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => rect(100, 100, 40, 20));
  });

  afterEach(() => {
    spy.mockRestore();
    vi.useRealTimers();
  });

  const hover = (el: Element) => {
    act(() => {
      el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
  };

  it("renders its children and no popup initially", () => {
    render(
      <Tooltip text="Hint">
        <span>Trigger</span>
      </Tooltip>,
    );
    expect(screen.getByText("Trigger")).toBeTruthy();
    expect(screen.queryByText("Hint")).toBeNull();
  });

  it("shows the text after the delay on hover", () => {
    render(
      <Tooltip text="Hint" delay={300}>
        <span>Trigger</span>
      </Tooltip>,
    );
    hover(screen.getByText("Trigger").parentElement as HTMLElement);

    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.queryByText("Hint")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText("Hint")).toBeTruthy();
  });

  it("hides the popup on mouse leave", () => {
    render(
      <Tooltip text="Hint">
        <span>Trigger</span>
      </Tooltip>,
    );
    const wrapper = screen.getByText("Trigger").parentElement as HTMLElement;
    hover(wrapper);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByText("Hint")).toBeTruthy();

    act(() => {
      wrapper.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
    expect(screen.queryByText("Hint")).toBeNull();
  });

  it("does not show if the pointer leaves before the delay", () => {
    render(
      <Tooltip text="Hint" delay={300}>
        <span>Trigger</span>
      </Tooltip>,
    );
    const wrapper = screen.getByText("Trigger").parentElement as HTMLElement;
    hover(wrapper);
    act(() => {
      vi.advanceTimersByTime(100);
      wrapper.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Hint")).toBeNull();
  });

  it("flips below the trigger when there is no room above", () => {
    spy.mockImplementation(() => rect(100, 10, 40, 20));
    render(
      <Tooltip text="Hint" delay={0}>
        <span>Trigger</span>
      </Tooltip>,
    );
    hover(screen.getByText("Trigger").parentElement as HTMLElement);
    act(() => {
      vi.advanceTimersByTime(0);
    });

    const popup = screen.getByText("Hint").closest("[style]") as HTMLElement;
    expect(popup.style.top).toBe("34px"); // 10 + 20 + gap
  });
});
