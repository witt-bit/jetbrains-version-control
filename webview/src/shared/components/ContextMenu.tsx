import {
  Children,
  type CSSProperties,
  createContext,
  Fragment,
  isValidElement,
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

/**
 * Shared context-menu primitives. Every menu in the app (Git Log panel and
 * Commit panel) must render through these so behaviour and styling stay
 * identical:
 *
 * - `useContextMenuPosition(x, y)` — clamps the menu into the viewport
 *   after first render; returns the ref to attach plus the clamped position.
 * - `useContextMenuDismiss(ref, onClose)` — closes on outside mousedown,
 *   Escape, window blur, outside scroll and resize.
 * - `<ContextMenu>` — the fixed-position portal container.
 * - `<ContextMenuHeader>` — a non-interactive group title (e.g. "Columns").
 * - `<ContextMenuItem>` — one row: optional icon, label, optional shortcut.
 *   Items are `<button>`s so disabled state is native.
 *
 * The 16px icon column is reserved per MENU, not per item: if none of a menu's
 * items supplies an icon the column is not rendered at all, so text starts at
 * the menu padding instead of after an empty gutter.
 * - `<ContextMenuSeparator>` — the 1px divider.
 * - `<ContextMenuCheck>` — the check mark used by option toggles.
 *
 * Styles live in shared/components/ContextMenu.css (global stylesheet).
 *
 * Menu items that run a git operation should go through `runMenuAction`
 * (shared/bridge/errors.ts) so failures surface to the user instead of
 * vanishing into the webview console.
 */

export interface ContextMenuPosition {
  top: number;
  left: number;
}

/**
 * Clamp a menu opened at (x, y) so it stays fully inside the viewport.
 * Returns the clamped position (null until measured — render the menu
 * off-screen/hidden until then) and the ref to attach to the menu element.
 */
export function useContextMenuPosition(
  x: number,
  y: number,
): {
  ref: RefObject<HTMLDivElement | null>;
  position: ContextMenuPosition | null;
} {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<ContextMenuPosition | null>(null);

  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    requestAnimationFrame(() => {
      const rect = menu.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      let top = y;
      let left = x;
      if (top + rect.height > viewportH) {
        const above = y - rect.height;
        top = above >= 4 ? above : Math.max(4, viewportH - rect.height - 4);
      }
      if (left + rect.width > viewportW) {
        left = Math.max(4, viewportW - rect.width - 4);
      }
      setPosition({ top, left });
    });
  }, [x, y]);

  return { ref, position };
}

/**
 * Close the menu on any of the standard triggers: outside mousedown
 * (capture), Escape, window blur, outside scroll (capture) and resize.
 */
export function useContextMenuDismiss(
  menuRef: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleBlur = () => onClose();
    const handleScroll = (e: Event) => {
      if (
        menuRef.current &&
        e.target instanceof Node &&
        !menuRef.current.contains(e.target)
      ) {
        onClose();
      }
    };
    const handleContextMenu = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside, true);
    document.addEventListener("contextmenu", handleContextMenu, true);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleBlur);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleBlur);
    };
  }, [menuRef, onClose]);
}

/** True when the surrounding menu reserves a 16px icon column. */
const IconColumnContext = createContext(true);

/** Props of one menu row, used to detect whether a menu has any icons. */
interface ContextMenuItemProps {
  onClick: () => void;
  icon?: ReactNode;
  /** Right-aligned platform shortcut label, e.g. `F4 · ⌘↓`. */
  shortcut?: string;
  disabled?: boolean;
  /** Left check mark area for toggle-style menu items. */
  checked?: boolean;
  children: ReactNode;
}

/**
 * Collect every `<ContextMenuItem>` in a menu's children, looking through
 * arrays, fragments and `{cond && <Item/>}` ternaries.
 */
function collectMenuItems(
  children: ReactNode,
  out: ReactElement<ContextMenuItemProps>[] = [],
): ReactElement<ContextMenuItemProps>[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as { children?: ReactNode };
    if (child.type === ContextMenuItem) {
      out.push(child as ReactElement<ContextMenuItemProps>);
      return;
    }
    if (child.type === Fragment) {
      collectMenuItems(props.children, out);
      return;
    }
    // One level into wrapper elements (e.g. a helper that renders rows).
    if (typeof child.type !== "string" && props.children) {
      collectMenuItems(props.children, out);
    }
  });
  return out;
}

/**
 * Whether the icon column should exist. Falls back to `true` when the menu's
 * children cannot be inspected, so an unusual menu keeps the legacy layout
 * instead of collapsing its icons.
 */
function menuHasIcons(children: ReactNode): boolean {
  const items = collectMenuItems(children);
  if (items.length === 0) return true;
  return items.some((item) => item.props.icon != null);
}

interface ContextMenuProps {
  /** Raw click coordinates — clamping happens inside. */
  x: number;
  y: number;
  /** Container min-width in px (menus without icons: 160–180, with icons: 200). */
  minWidth?: number;
  /** Close the menu (unmount) — called on outside click / Escape / blur / scroll / resize. */
  onClose: () => void;
  /**
   * Force the 16px icon column on/off. Only needed for menus whose rows are
   * built by code the child scan cannot see; otherwise it is auto-detected.
   */
  reserveIconColumn?: boolean;
  children: ReactNode;
}

/**
 * Stacking order for every menu in the app.
 *
 * Portalling to `document.body` does not by itself put the menu on top: a
 * `position: fixed` element with `z-index: auto` still paints below any
 * positive-z-index element, whatever the DOM order. The CommitList column
 * header is `position: relative; z-index: 3`, so an open menu sat underneath
 * it — the row showed through the menu and its column-resize handles kept
 * receiving the cursor.
 *
 * Must stay above panel chrome (the panel progress bar is 10000) and below
 * dialogs (99999+), which only ever open after the menu has closed.
 */
export const CONTEXT_MENU_Z_INDEX = 50000;

export function ContextMenu({
  x,
  y,
  minWidth = 200,
  onClose,
  reserveIconColumn,
  children,
}: ContextMenuProps) {
  const { ref, position } = useContextMenuPosition(x, y);
  useContextMenuDismiss(ref, onClose);
  const autoReserve = useMemo(() => menuHasIcons(children), [children]);

  // Move keyboard focus into the menu once it is on screen, so arrows and
  // Enter work without the user having to click a row first.
  useEffect(() => {
    if (!position) return;
    const menu = ref.current;
    if (!menu || menu.contains(document.activeElement)) return;
    menu
      .querySelector<HTMLButtonElement>(".jgc-context-menu-item:not(:disabled)")
      ?.focus();
  }, [position, ref]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = ref.current;
    if (!menu) return;
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>(
        ".jgc-context-menu-item:not(:disabled)",
      ),
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    let nextIndex: number | null = null;
    switch (e.key) {
      case "ArrowDown":
        nextIndex =
          currentIndex < 0 ? 0 : Math.min(currentIndex + 1, items.length - 1);
        break;
      case "ArrowUp":
        nextIndex =
          currentIndex < 0 ? items.length - 1 : Math.max(currentIndex - 1, 0);
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = items.length - 1;
        break;
      case "Enter":
      case " ": {
        const active = document.activeElement;
        if (active instanceof HTMLButtonElement && menu.contains(active)) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    items[nextIndex]?.focus();
  };
  const showIconColumn = reserveIconColumn ?? autoReserve;
  const style: CSSProperties = {
    position: "fixed",
    zIndex: CONTEXT_MENU_Z_INDEX,
    top: position ? position.top : -9999,
    left: position ? position.left : -9999,
    visibility: position ? "visible" : "hidden",
  };
  return createPortal(
    <div
      ref={ref}
      className="jgc-context-menu"
      style={{ ...style, minWidth }}
      onKeyDown={handleKeyDown}
    >
      <IconColumnContext.Provider value={showIconColumn}>
        {children}
      </IconColumnContext.Provider>
    </div>,
    document.body,
  );
}

export function ContextMenuHeader({ children }: { children: ReactNode }) {
  return <div className="jgc-context-menu-header">{children}</div>;
}

export function ContextMenuItem({
  onClick,
  icon,
  shortcut,
  disabled = false,
  checked,
  children,
}: ContextMenuItemProps) {
  const reserveIcon = useContext(IconColumnContext);
  return (
    <button
      type="button"
      className="jgc-context-menu-item"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
    >
      {checked !== undefined && (
        <span className="jgc-context-menu-check">{checked ? "✓" : ""}</span>
      )}
      {reserveIcon && (
        <span className="jgc-context-menu-icon">{icon ?? null}</span>
      )}
      <span className="jgc-context-menu-label">{children}</span>
      {shortcut && (
        <span className="jgc-context-menu-shortcut">{shortcut}</span>
      )}
    </button>
  );
}

export function ContextMenuSeparator() {
  return <div className="jgc-context-menu-separator" />;
}
