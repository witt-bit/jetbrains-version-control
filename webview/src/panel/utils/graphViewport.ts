import type { LaneInfo } from "../../shared/types/git";

/** Widest lane column in the layout, or 0 when the layout is empty. */
export function getMaxGraphColumn(layout: Record<string, LaneInfo>): number {
  let maxColumn = 0;
  for (const lane of Object.values(layout)) {
    if (lane.column > maxColumn) {
      maxColumn = lane.column;
    }
  }
  return maxColumn;
}

interface VerticalExtent {
  minY: number;
  maxY: number;
}

interface LineGroup extends VerticalExtent {
  start: number;
  end: number;
  children?: [LineGroup, LineGroup];
}

/**
 * Index lines by their full vertical extent so a merge edge crossing the
 * viewport is still found when both endpoints are off screen. Lines are
 * emitted in commit order, so a segment tree over the array keeps the scan to
 * the rows that can touch the viewport instead of every line in the history.
 */
export function indexGraphLines<T extends VerticalExtent>(lines: T[]) {
  function build(start: number, end: number): LineGroup {
    if (end - start <= 32) {
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = start; i < end; i++) {
        minY = Math.min(minY, lines[i].minY);
        maxY = Math.max(maxY, lines[i].maxY);
      }
      return { start, end, minY, maxY };
    }
    const mid = Math.floor((start + end) / 2);
    const left = build(start, mid);
    const right = build(mid, end);
    return {
      start,
      end,
      minY: Math.min(left.minY, right.minY),
      maxY: Math.max(left.maxY, right.maxY),
      children: [left, right],
    };
  }

  const root = build(0, lines.length);
  return (top: number, bottom: number): T[] => {
    const visible: T[] = [];
    function collect(group: LineGroup) {
      if (group.maxY < top || group.minY > bottom) return;
      if (group.children) {
        collect(group.children[0]);
        collect(group.children[1]);
      } else {
        for (let i = group.start; i < group.end; i++) {
          const line = lines[i];
          if (line.maxY >= top && line.minY <= bottom) visible.push(line);
        }
      }
    }
    collect(root);
    return visible;
  };
}
