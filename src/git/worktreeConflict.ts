/**
 * Path of the worktree that already has the branch checked out, or null.
 * Git reports `fatal: 'x' is already used by worktree at '/path'` (2.36+)
 * and `fatal: 'x' is already checked out at '/path'` (older versions).
 */
export function parseWorktreeConflict(message: string): string | null {
  const match = message.match(
    /already (?:used by|checked out at) worktree at '([^']+)'|already checked out at '([^']+)'/i,
  );
  return match?.[1] ?? match?.[2] ?? null;
}
