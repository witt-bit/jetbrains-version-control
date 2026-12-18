export const GRAPH_COLUMN_WIDTH = 10;
export const GRAPH_PADDING = 6;
export const NODE_TEXT_GAP = 14;

/** Width of the graph gutter left of the commit message for a given lane count. */
export function graphGutterWidth(maxColumn: number): number {
  return GRAPH_PADDING + (maxColumn + 1) * GRAPH_COLUMN_WIDTH + NODE_TEXT_GAP;
}
