export interface ColumnVisibility {
  author: boolean;
  date: boolean;
  hash: boolean;
}

export const MIN_MESSAGE_WIDTH = 120;

/**
 * Columns that actually fit: narrow panels drop the least important trailing
 * columns (hash → date → author) so the message keeps at least
 * MIN_MESSAGE_WIDTH. The stored visibility is left untouched.
 */
export function effectiveColumns(
  visible: ColumnVisibility,
  widths: { author: number; date: number; hash: number },
  listWidth: number,
  graphWidth: number,
): ColumnVisibility {
  const next = { ...visible };
  if (!listWidth) return next;
  const fixedWidth = () =>
    (next.author ? widths.author : 0) +
    (next.date ? widths.date : 0) +
    (next.hash ? widths.hash : 0);
  const available = listWidth - graphWidth - 16;
  for (const key of ["hash", "date", "author"] as const) {
    if (!next[key]) continue;
    if (available - fixedWidth() >= MIN_MESSAGE_WIDTH) break;
    next[key] = false;
  }
  return next;
}
