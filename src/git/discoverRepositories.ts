import * as fs from "node:fs/promises";
import * as path from "node:path";

/** Directories that never contain a repository worth selecting. */
const SKIP_DIRECTORIES = new Set([
  "node_modules",
  ".pnpm",
  ".git",
  ".hg",
  ".svn",
]);

const MAX_DEPTH = 12;

/**
 * Finds the Git repositories under the given workspace folders. A folder that
 * is itself a repository is returned as-is (and not descended into); a folder
 * that only contains repositories (a monorepo parent, a multi-project folder)
 * yields the repositories below it, in sorted order.
 */
export async function discoverRepositoryRoots(
  roots: string[],
): Promise<string[]> {
  const found: string[] = [];
  const visited = new Set<string>();

  const visit = async (dir: string, depth: number): Promise<void> => {
    const resolved = path.resolve(dir);
    if (depth > MAX_DEPTH || visited.has(resolved)) return;
    visited.add(resolved);

    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(resolved, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    if (entries.some((entry) => entry.name === ".git")) {
      found.push(resolved);
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || SKIP_DIRECTORIES.has(entry.name)) continue;
      await visit(path.join(resolved, entry.name), depth + 1);
    }
  };

  for (const root of roots) {
    await visit(root, 0);
  }
  return found;
}
