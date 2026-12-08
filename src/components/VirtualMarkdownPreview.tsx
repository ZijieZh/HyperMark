import React, { useMemo, useRef, useEffect, useImperativeHandle, forwardRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Marked } from "marked";
import { splitMarkdownIntoChunks, type MarkdownChunk } from "../utils/markdownUtils";
import { openExternalUrl, resolveLocalImageSrc } from "../utils/tauriApi";

export interface VirtualPreviewHandle {
  scrollToLine: (lineNo: number) => void;
}

interface VirtualMarkdownPreviewProps {
  content: string;
  parentDir: string;
  fontSize: number;
  centered?: boolean;
}

// LRU Cache so scrolling back and forth over 10MB files never re-parses HTML!
const MAX_CACHE_ENTRIES = 350;
const htmlCache = new Map<string, string>();

function renderChunkHtml(
  chunk: MarkdownChunk,
  parentDir: string,
  markedInstance: Marked
): string {
  const key = `${parentDir}::${chunk.raw}`;
  const cached = htmlCache.get(key);
  if (cached !== undefined) {
    htmlCache.delete(key);
    htmlCache.set(key, cached);
    return cached;
  }

  const html = markedInstance.parse(chunk.raw, { async: false }) as string;

  if (htmlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = htmlCache.keys().next().value;
    if (oldestKey !== undefined) htmlCache.delete(oldestKey);
  }
  htmlCache.set(key, html);
  return html;
}

export const VirtualMarkdownPreview = forwardRef<
  VirtualPreviewHandle,
  VirtualMarkdownPreviewProps
>(function VirtualMarkdownPreview({ content, parentDir, fontSize, centered = true }, ref) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const markedInstance = useMemo(() => {
    const m = new Marked({
      gfm: true,
      breaks: false,
    });
    m.use({
      renderer: {
        image({ href, title, text }) {
          const resolved = resolveLocalImageSrc(href || "", parentDir);
          const safeAlt = (text || "").replace(/"/g, "&quot;");
          const safeTitle = title ? ` title="${title.replace(/"/g, "&quot;")}"` : "";
          return `<img src="${resolved}" alt="${safeAlt}"${safeTitle} loading="lazy" decoding="async" />`;
        },
        link({ href, title, tokens }) {
          const text = this.parser.parseInline(tokens);
          const safeHref = (href || "").replace(/"/g, "&quot;");
          const safeTitle = title ? ` title="${title.replace(/"/g, "&quot;")}"` : "";
          return `<a href="${safeHref}"${safeTitle} data-external-link="true">${text}</a>`;
        },
      },
    });
    return m;
  }, [parentDir]);

  const chunks = useMemo(() => splitMarkdownIntoChunks(content, 85), [content]);

  const virtualizer = useVirtualizer({
    count: chunks.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => chunks[index]?.estimatedHeight ?? 600,
    overscan: 3,
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollToLine(lineNo: number) {
        if (chunks.length === 0) return;
        // Binary search the chunk containing lineNo
        let lo = 0;
        let hi = chunks.length - 1;
        let targetIdx = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const c = chunks[mid];
          if (lineNo < c.startLine) {
            hi = mid - 1;
          } else if (lineNo > c.endLine) {
            lo = mid + 1;
          } else {
            targetIdx = mid;
            break;
          }
          targetIdx = mid;
        }
        virtualizer.scrollToIndex(targetIdx, { align: "start" });
      },
    }),
    [chunks, virtualizer]
  );

  // Intercept external link clicks cleanly inside Tauri WebView
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[data-external-link]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (href && /^https?:\/\//i.test(href)) {
        e.preventDefault();
        openExternalUrl(href).catch(() => {});
      }
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, []);

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div
      ref={scrollRef}
      className={`hm-preview-scroll ${centered ? "hm-preview-centered" : "hm-preview-split"}`}
      style={{ fontSize: `${fontSize}px` }}
    >
      <div
        className="hm-preview-inner"
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          position: "relative",
        }}
      >
        {virtualItems.map((vItem) => {
          const chunk = chunks[vItem.index];
          const html = renderChunkHtml(chunk, parentDir, markedInstance);
          return (
            <div
              key={chunk.id}
              data-index={vItem.index}
              ref={virtualizer.measureElement}
              className="hm-markdown-body hm-preview-chunk"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${vItem.start}px)`,
              }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        })}
      </div>
    </div>
  );
});
