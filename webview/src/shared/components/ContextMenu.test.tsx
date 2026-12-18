import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTEXT_MENU_Z_INDEX,
  ContextMenu,
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from "./ContextMenu";

function renderMenu(children: React.ReactNode) {
  return render(
    <ContextMenu x={10} y={10} onClose={() => {}}>
      {children}
    </ContextMenu>,
  );
}

afterEach(cleanup);

describe("ContextMenu icon column", () => {
  it("omits the icon column when no item has an icon", () => {
    renderMenu(
      <>
        <ContextMenuItem onClick={() => {}}>Edit Remote</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => {}}>Remove Remote</ContextMenuItem>
      </>,
    );

    expect(document.querySelectorAll(".jgc-context-menu-icon")).toHaveLength(0);
    expect(document.querySelectorAll(".jgc-context-menu-item")).toHaveLength(2);
  });

  it("reserves the icon column for every row when at least one has an icon", () => {
    renderMenu(
      <>
        <ContextMenuItem onClick={() => {}} icon={<svg />}>
          With icon
        </ContextMenuItem>
        <ContextMenuItem onClick={() => {}}>Without icon</ContextMenuItem>
      </>,
    );

    // Both rows keep the span so labels stay left-aligned with each other.
    expect(document.querySelectorAll(".jgc-context-menu-icon")).toHaveLength(2);
  });

  it("detects icons nested in fragments and conditionals", () => {
    const showExtra = true;
    renderMenu(
      <>
        <ContextMenuItem onClick={() => {}}>Plain</ContextMenuItem>
        {showExtra && (
          <ContextMenuItem onClick={() => {}} icon={<svg />}>
            Nested
          </ContextMenuItem>
        )}
      </>,
    );

    expect(document.querySelectorAll(".jgc-context-menu-icon")).toHaveLength(2);
  });

  it("honours an explicit reserveIconColumn={false} override", () => {
    render(
      <ContextMenu x={10} y={10} onClose={() => {}} reserveIconColumn={false}>
        <ContextMenuItem onClick={() => {}} icon={<svg />}>
          Has icon anyway
        </ContextMenuItem>
      </ContextMenu>,
    );

    expect(document.querySelectorAll(".jgc-context-menu-icon")).toHaveLength(0);
  });
});

/**
 * Regression: the menu used to carry no z-index at all. Portalling a
 * `position: fixed` node to `document.body` does not beat a plain
 * `z-index: auto` sibling, so the CommitList header (`position: relative;
 * z-index: 3`) painted over an open menu — the row bled through it and its
 * column-resize handles still took the cursor.
 */
describe("ContextMenu stacking", () => {
  it("sets a z-index on the portal root", () => {
    renderMenu(<ContextMenuItem onClick={() => {}}>Only item</ContextMenuItem>);

    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    expect(menu?.style.zIndex).toBe(String(CONTEXT_MENU_Z_INDEX));
  });

  it("out-ranks panel chrome and stays below dialogs", () => {
    // Panel chrome tops out at 10000 (the panel progress bar) and the commit
    // list header uses 3. Dialogs sit at 99999 and above; they only ever open
    // once the menu has already closed.
    expect(CONTEXT_MENU_Z_INDEX).toBeGreaterThan(10000);
    expect(CONTEXT_MENU_Z_INDEX).toBeLessThan(99999);
  });
});

describe("ContextMenu keyboard navigation", () => {
  it("focuses the first enabled item and moves with arrow keys", async () => {
    renderMenu(
      <>
        <ContextMenuItem onClick={() => {}}>First</ContextMenuItem>
        <ContextMenuItem onClick={() => {}} disabled>
          Disabled
        </ContextMenuItem>
        <ContextMenuItem onClick={() => {}}>Second</ContextMenuItem>
      </>,
    );

    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    expect(menu).not.toBeNull();
    await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
    const first = screen.getByRole("button", { name: "First" });
    const second = screen.getByRole("button", { name: "Second" });
    await waitFor(() => expect(document.activeElement).toBe(first));

    fireEvent.keyDown(menu as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    // Disabled row is skipped; the last enabled row stays focused.
    fireEvent.keyDown(menu as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(menu as HTMLElement, { key: "ArrowUp" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(menu as HTMLElement, { key: "End" });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(menu as HTMLElement, { key: "Home" });
    expect(document.activeElement).toBe(first);
  });

  it("ignores keys it does not handle", async () => {
    renderMenu(<ContextMenuItem onClick={() => {}}>First</ContextMenuItem>);
    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
    const item = screen.getByRole("button", { name: "First" });
    await waitFor(() => expect(document.activeElement).toBe(item));
    fireEvent.keyDown(menu as HTMLElement, { key: "a" });
    expect(document.activeElement).toBe(item);
  });

  it("does nothing on arrows when the menu has no enabled items", async () => {
    renderMenu(<ContextMenuHeader>Only a header</ContextMenuHeader>);
    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
    fireEvent.keyDown(menu as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(document.body);
  });

  it("activates the focused item with Enter", async () => {
    let clicked = 0;
    renderMenu(
      <ContextMenuItem onClick={() => clicked++}>Run action</ContextMenuItem>,
    );

    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
    const item = screen.getByRole("button", { name: "Run action" });
    await waitFor(() => expect(document.activeElement).toBe(item));

    fireEvent.keyDown(item, { key: "Enter" });
    expect(clicked).toBe(1);
  });
});

describe("ContextMenu viewport clamping", () => {
  function mockRect(rect: { width: number; height: number }) {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({
        ...rect,
        top: 0,
        left: 0,
        right: rect.width,
        bottom: rect.height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    return () => {
      HTMLElement.prototype.getBoundingClientRect = original;
    };
  }

  it("flips above the click when it would overflow the bottom", async () => {
    const restore = mockRect({ width: 200, height: 300 });
    try {
      render(
        <ContextMenu x={10} y={window.innerHeight - 50} onClose={() => {}}>
          <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
        </ContextMenu>,
      );
      const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
      await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
      expect(menu?.style.top).toBe(`${window.innerHeight - 50 - 300}px`);
    } finally {
      restore();
    }
  });

  it("pins to the bottom edge when flipping would go off-screen", async () => {
    const restore = mockRect({ width: 200, height: 300 });
    try {
      render(
        <ContextMenu x={10} y={100} onClose={() => {}}>
          <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
        </ContextMenu>,
      );
      // Force a tiny viewport so neither the click nor the flipped spot fits.
      const originalH = window.innerHeight;
      Object.defineProperty(window, "innerHeight", {
        value: 100,
        configurable: true,
      });
      cleanup();
      render(
        <ContextMenu x={10} y={90} onClose={() => {}}>
          <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
        </ContextMenu>,
      );
      const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
      await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
      expect(menu?.style.top).toBe("4px");
      Object.defineProperty(window, "innerHeight", {
        value: originalH,
        configurable: true,
      });
    } finally {
      restore();
    }
  });

  it("shifts left when the menu would overflow the right edge", async () => {
    const restore = mockRect({ width: 200, height: 100 });
    try {
      render(
        <ContextMenu x={window.innerWidth - 10} y={10} onClose={() => {}}>
          <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
        </ContextMenu>,
      );
      const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
      await waitFor(() => expect(menu?.style.visibility).toBe("visible"));
      expect(menu?.style.left).toBe(`${window.innerWidth - 200 - 4}px`);
    } finally {
      restore();
    }
  });
});

describe("ContextMenu dismissal", () => {
  it("closes on window blur", async () => {
    const onClose = vi.fn();
    render(
      <ContextMenu x={10} y={10} onClose={onClose}>
        <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
      </ContextMenu>,
    );
    fireEvent.blur(window);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a context menu outside the menu but not inside it", async () => {
    const onClose = vi.fn();
    render(
      <ContextMenu x={10} y={10} onClose={onClose}>
        <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
      </ContextMenu>,
    );
    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    fireEvent.contextMenu(menu as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.contextMenu(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a scroll outside the menu but not inside it", () => {
    const onClose = vi.fn();
    render(
      <ContextMenu x={10} y={10} onClose={onClose}>
        <ContextMenuItem onClick={() => {}}>Item</ContextMenuItem>
      </ContextMenu>,
    );
    const menu = document.querySelector<HTMLElement>(".jgc-context-menu");
    fireEvent.scroll(menu as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.scroll(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
