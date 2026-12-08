import React, { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Search, ListTree, X } from "lucide-react";
import type { HeadingItem } from "../types";

interface OutlinePanelProps {
  headings: HeadingItem[];
  activeLine: number;
  onJumpToLine: (line: number) => void;
}

export const OutlinePanel: React.FC<OutlinePanelProps> = ({
  headings,
  activeLine,
  onJumpToLine,
}) => {
  const [filter, setFilter] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return headings;
    return headings.filter((h) => h.text.toLowerCase().includes(q));
  }, [headings, filter]);

  const activeHeadingLine = useMemo(() => {
    // Binary search last heading <= activeLine
    let lo = 0;
    let hi = headings.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (headings[mid].line <= activeLine) {
        best = headings[mid].line;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  }, [headings, activeLine]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 30,
    overscan: 12,
  });

  const minLevel = useMemo(() => {
    if (headings.length === 0) return 1;
    let min = 6;
    for (let i = 0; i < Math.min(headings.length, 200); i++) {
      if (headings[i].level < min) min = headings[i].level;
    }
    return min;
  }, [headings]);

  return (
    <div className="hm-sidebar-panel">
      <div className="hm-sidebar-search">
        <Search size={13} className="hm-icon-muted" />
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={`筛选大纲 (${headings.length})...`}
          className="hm-sidebar-input"
        />
        {filter && (
          <button
            className="hm-icon-btn-xs"
            onClick={() => setFilter("")}
            title="清空筛选"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="hm-empty-hint">
          <ListTree size={22} className="hm-icon-muted" />
          <span>{headings.length === 0 ? "当前文档暂无标题" : "没有匹配的标题"}</span>
        </div>
      ) : (
        <div ref={scrollRef} className="hm-virtual-list">
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              position: "relative",
              width: "100%",
            }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const h = filtered[vItem.index];
              const indent = Math.max(0, h.level - minLevel) * 14;
              const isActive = h.line === activeHeadingLine;
              return (
                <button
                  key={`${h.line}-${vItem.index}`}
                  className={`hm-outline-item ${isActive ? "is-active" : ""} hm-outline-h${h.level}`}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${vItem.size}px`,
                    transform: `translateY(${vItem.start}px)`,
                    paddingLeft: `${12 + indent}px`,
                  }}
                  onClick={() => onJumpToLine(h.line)}
                  title={`第 ${h.line} 行 · H${h.level} ${h.text}`}
                >
                  <span className="hm-outline-badge">H{h.level}</span>
                  <span className="hm-outline-text">{h.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
