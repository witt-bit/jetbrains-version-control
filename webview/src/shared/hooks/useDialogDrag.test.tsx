import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDialogDrag } from "./useDialogDrag";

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

function pointerEvent(
  type: string,
  init: {
    pointerId?: number;
    clientX?: number;
    clientY?: number;
    button?: number;
  } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  });
  // jsdom's MouseEvent has no pointerId; the hook keys its gesture on it.
  Object.defineProperty(event, "pointerId", {
    value: init.pointerId ?? 1,
  });
  return event as unknown as React.PointerEvent<HTMLDivElement>;
}

describe("useDialogDrag", () => {
  let dialog: HTMLDivElement;
  let area: HTMLDivElement;
  let rects: Map<Element, DOMRect>;
  let spy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    area = document.createElement("div");
    dialog = document.createElement("div");
    area.appendChild(dialog);
    document.body.appendChild(area);

    // area = the panel (0,0 → 500x400); dialog sits at 100,100 → 300x200.
    rects = new Map<Element, DOMRect>([
      [area, rect(0, 0, 500, 400)],
      [dialog, rect(100, 100, 300, 200)],
    ]);
    spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return rects.get(this) ?? rect(0, 0, 0, 0);
      });
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
  });

  afterEach(() => {
    spy.mockRestore();
    dialog.remove();
    area.remove();
  });

  function setup() {
    const { result } = renderHook(() => useDialogDrag());
    result.current.ref.current = dialog;
    return result;
  }

  it("moves the dialog by the pointer delta", () => {
    const result = setup();
    const handlers = result.current.handlers;

    act(() => {
      handlers.onPointerDown(
        pointerEvent("pointerdown", { clientX: 120, clientY: 110 }),
      );
    });
    act(() => {
      handlers.onPointerMove(
        pointerEvent("pointermove", { clientX: 140, clientY: 150 }),
      );
    });
    expect(result.current.style.transform).toBe("translate(20px, 40px)");
  });

  it("clamps the drag to the area that holds the dialog", () => {
    const result = setup();
    const handlers = result.current.handlers;

    act(() => {
      handlers.onPointerDown(
        pointerEvent("pointerdown", { clientX: 0, clientY: 0 }),
      );
    });
    // Drag far past the right/bottom edge.
    act(() => {
      handlers.onPointerMove(
        pointerEvent("pointermove", { clientX: 5000, clientY: 5000 }),
      );
    });
    // area right (500) - dialog right (400) - margin (4) = 96
    expect(result.current.style.transform).toBe("translate(96px, 96px)");
  });

  it("ignores pointer-down on a button, input or searchable select", () => {
    const { result } = renderHook(() => useDialogDrag());
    const { container } = render(
      <div ref={result.current.ref} {...result.current.handlers}>
        <button type="button">b</button>
        <input />
        <div className="ss-select-root">s</div>
      </div>,
    );
    result.current.ref.current = container.firstElementChild as HTMLDivElement;

    for (const child of Array.from(
      container.firstElementChild?.children ?? [],
    )) {
      fireEvent.pointerDown(child, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(child, { clientX: 50, clientY: 50 });
    }
    expect(result.current.style.transform).toBe("translate(0px, 0px)");
  });

  it("does not move on a non-primary button", () => {
    const result = setup();
    act(() => {
      result.current.handlers.onPointerDown(
        pointerEvent("pointerdown", { button: 2, clientX: 0, clientY: 0 }),
      );
    });
    act(() => {
      result.current.handlers.onPointerMove(
        pointerEvent("pointermove", { clientX: 50, clientY: 50 }),
      );
    });
    expect(result.current.style.transform).toBe("translate(0px, 0px)");
  });

  it("ignores moves from a different pointer and ends on pointer up", () => {
    const result = setup();
    const handlers = result.current.handlers;

    act(() => {
      handlers.onPointerDown(
        pointerEvent("pointerdown", { pointerId: 1, clientX: 0, clientY: 0 }),
      );
    });
    act(() => {
      handlers.onPointerMove(
        pointerEvent("pointermove", { pointerId: 2, clientX: 30, clientY: 30 }),
      );
    });
    expect(result.current.style.transform).toBe("translate(0px, 0px)");

    act(() => {
      handlers.onPointerUp(pointerEvent("pointerup", { pointerId: 1 }));
    });
    act(() => {
      handlers.onPointerMove(
        pointerEvent("pointermove", { pointerId: 1, clientX: 30, clientY: 30 }),
      );
    });
    expect(result.current.style.transform).toBe("translate(0px, 0px)");
  });

  it("reports a grabbing cursor while dragging", () => {
    const result = setup();
    expect(result.current.style.cursor).toBe("grab");

    act(() => {
      result.current.handlers.onPointerDown(pointerEvent("pointerdown"));
    });
    expect(result.current.style.cursor).toBe("grabbing");

    act(() => {
      result.current.handlers.onPointerUp(pointerEvent("pointerup"));
    });
    expect(result.current.style.cursor).toBe("grab");
  });

  it("re-clamps the dialog when the viewport shrinks", () => {
    const result = setup();
    const handlers = result.current.handlers;

    act(() => {
      handlers.onPointerDown(
        pointerEvent("pointerdown", { clientX: 120, clientY: 110 }),
      );
      handlers.onPointerMove(
        pointerEvent("pointermove", { clientX: 400, clientY: 380 }),
      );
      handlers.onPointerUp(pointerEvent("pointerup", { pointerId: 1 }));
    });
    expect(result.current.style.transform).not.toBe("translate(0px, 0px)");

    // The area shrinks around the dialog: it has to come back inside.
    rects.set(area, rect(0, 0, 200, 150));
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    const moved = result.current.style.transform;
    expect(moved).toMatch(/translate\(-?\d+px, -?\d+px\)/);
  });

  it("ignores a pointer-up from a pointer that never started the drag", () => {
    const result = setup();
    const handlers = result.current.handlers;

    act(() => {
      handlers.onPointerDown(
        pointerEvent("pointerdown", { clientX: 120, clientY: 110 }),
      );
      handlers.onPointerUp(pointerEvent("pointerup", { pointerId: 99 }));
    });
    // Still dragging: the foreign pointer-up did not end the gesture.
    expect(result.current.style.cursor).toBe("grabbing");
  });
});
