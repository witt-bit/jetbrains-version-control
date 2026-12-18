import { usePlatform } from "./hooks/usePlatform";

/**
 * Shortcut label for Jump to Source / Edit Source in context menus.
 *
 * The command has two default bindings: `f4` and `ctrl+down` / `cmd+down`.
 * The second one is platform-specific, so the label reflects the current
 * platform instead of showing both at once.
 */
export function useJumpToSourceShortcutLabel(): string {
  const platform = usePlatform();
  const downKey = platform === "macos" ? "⌘ ↓" : "Ctrl + ↓";
  return `F4 · ${downKey}`;
}

/** Show Diff — `cmd+d` / `ctrl+d` */
export function useShowDiffShortcutLabel(): string {
  const platform = usePlatform();
  return platform === "macos" ? "⌘D" : "Ctrl + D";
}

/** Add to VCS (Stage) — `alt+cmd+a` / `alt+ctrl+a` */
export function useStageFileShortcutLabel(): string {
  const platform = usePlatform();
  return platform === "macos" ? "⌥⌘A" : "Alt + Ctrl + A";
}

/** Rollback — `alt+cmd+z` / `alt+ctrl+z` */
export function useRollbackShortcutLabel(): string {
  const platform = usePlatform();
  return platform === "macos" ? "⌥⌘Z" : "Alt + Ctrl + Z";
}

/** Delete — `cmd+backspace` / `ctrl+backspace` */
export function useDeleteShortcutLabel(): string {
  const platform = usePlatform();
  return platform === "macos" ? "⌘⌫" : "Ctrl + ⌫";
}

/** Unshelve — `shift+cmd+u` / `shift+ctrl+u` */
export function useUnshelveShortcutLabel(): string {
  const platform = usePlatform();
  return platform === "macos" ? "⇧⌘U" : "Shift + Ctrl + U";
}

/** Directory toggle — `cmd+p` / `ctrl+p` */
export function useToggleGroupByDirectoryShortcutLabel(): string {
  const platform = usePlatform();
  return platform === "macos" ? "⌘P" : "Ctrl + P";
}

/** Format a Git Log binding `cmd+alt+shift+<key>` / `ctrl+alt+shift+<key>`. */
function useLogActionShortcutLabel(key: string): string {
  const platform = usePlatform();
  return platform === "macos" ? `⌥⇧⌘${key}` : `Ctrl + Alt + Shift + ${key}`;
}

/** Copy Revision Hash — `cmd+alt+shift+c` / `ctrl+alt+shift+c` */
export function useCopyHashShortcutLabel(): string {
  return useLogActionShortcutLabel("C");
}

/** Cherry-Pick — `cmd+alt+shift+p` / `ctrl+alt+shift+p` */
export function useCherryPickShortcutLabel(): string {
  return useLogActionShortcutLabel("P");
}

/** Checkout Revision — `cmd+alt+shift+o` / `ctrl+alt+shift+o` */
export function useCheckoutRevisionShortcutLabel(): string {
  return useLogActionShortcutLabel("O");
}

/** Revert Commit — `cmd+alt+shift+v` / `ctrl+alt+shift+v` */
export function useRevertCommitShortcutLabel(): string {
  return useLogActionShortcutLabel("V");
}

/** New Branch from commit — `cmd+alt+shift+b` / `ctrl+alt+shift+b` */
export function useNewBranchShortcutLabel(): string {
  return useLogActionShortcutLabel("B");
}

/** New Tag on commit — `cmd+alt+shift+t` / `ctrl+alt+shift+t` */
export function useNewTagShortcutLabel(): string {
  return useLogActionShortcutLabel("T");
}

/** Reset Current Branch to Here — `cmd+alt+shift+r` / `ctrl+alt+shift+r` */
export function useResetShortcutLabel(): string {
  return useLogActionShortcutLabel("R");
}
