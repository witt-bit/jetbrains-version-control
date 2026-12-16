import { useEffect, useMemo, useRef, useState } from "react";
import { usePanelStore } from "../../shared/store/panel-store";
import { getMaxGraphColumn } from "../utils/graphViewport";
import { CommitList } from "./CommitList";
import { GitGraphSvg } from "./GitGraphSvg";

export function GitGraphPanel() {
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(600);
  const [headerHeight, setHeaderHeight] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphLayout = usePanelStore((s) => s.graphLayout);
  const maxColumn = useMemo(
    () => getMaxGraphColumn(graphLayout),
    [graphLayout],
  );

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerHeight(entry.contentRect.height);
      }
    });
    ro.observe(node);
    setContainerHeight(node.clientHeight);

    return () => ro.disconnect();
  }, []);

  const svgHeight = containerHeight - headerHeight;

  return (
    <div
      ref={containerRef}
      style={{
        flex: 1,
        position: "relative",
        overflow: "hidden",
        display: "flex",
        minHeight: 0,
      }}
    >
      <CommitList
        maxColumn={maxColumn}
        onScroll={setScrollTop}
        onHeaderHeight={setHeaderHeight}
      />
      <GitGraphSvg
        maxColumn={maxColumn}
        scrollTop={scrollTop}
        height={svgHeight > 0 ? svgHeight : 0}
        topOffset={headerHeight}
      />
    </div>
  );
}
