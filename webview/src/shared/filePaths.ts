import type { DiffFile } from "./types/git";

/**
 * The path a file row is labelled with. Renames keep their new location, which
 * is where the file lives now.
 */
export function displayPath(file: DiffFile): string {
  return file.newPath || file.oldPath;
}

/**
 * True when `path` names the file, on either side of a rename.
 *
 * A renamed file has two paths and the UI stores whichever one the user
 * clicked — filtering by the old path or jumping to source from it used to
 * find nothing, because every lookup compared only `newPath || oldPath`.
 */
export function fileMatchesPath(file: DiffFile, path: string): boolean {
  return file.newPath === path || file.oldPath === path;
}
