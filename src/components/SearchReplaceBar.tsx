import React, { useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  Replace,
  ReplaceAll,
  X,
  CaseSensitive,
  WholeWord,
  Regex,
  ChevronRight,
} from "lucide-react";
import type { SearchOptions, SearchStats } from "./MarkdownEditor";

interface SearchReplaceBarProps {
  visible: boolean;
  showReplace: boolean;
  options: SearchOptions;
  stats: SearchStats;
  onToggleReplace: () => void;
  onChange: (next: SearchOptions) => void;
  onFindNext: () => void;
  onFindPrev: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const SearchReplaceBar: React.FC<SearchReplaceBarProps> = ({
  visible,
  showReplace,
  options,
  stats,
  onToggleReplace,
  onChange,
  onFindNext,
  onFindPrev,
  onReplaceOne,
  onReplaceAll,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (visible) {
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [visible]);

  if (!visible) return null;

  const countLabel = !options.query
    ? ""
    : stats.total === 0
      ? "无结果"
      : `${stats.current} / ${stats.total}${stats.capped ? "+" : ""}`;

  return (
    <div className="hm-search-float" role="dialog" aria-label="查找和替换">
      <div className="hm-search-row">
        <button
          className="hm-icon-btn-xs"
          onClick={onToggleReplace}
          title={showReplace ? "收起替换" : "展开替换 (Ctrl+H)"}
        >
          {showReplace ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>

        <div className="hm-search-input-wrap">
          <input
            ref={inputRef}
            type="text"
            className="hm-search-input"
            placeholder="文内极速查找..."
            value={options.query}
            onChange={(e) => onChange({ ...options, query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) onFindPrev();
                else onFindNext();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <div className="hm-search-flags">
            <button
              className={`hm-flag-btn ${options.caseSensitive ? "is-active" : ""}`}
              onClick={() =>
                onChange({ ...options, caseSensitive: !options.caseSensitive })
              }
              title="区分大小写"
            >
              <CaseSensitive size={14} />
            </button>
            <button
              className={`hm-flag-btn ${options.wholeWord ? "is-active" : ""}`}
              onClick={() =>
                onChange({ ...options, wholeWord: !options.wholeWord })
              }
              title="全词匹配"
            >
              <WholeWord size={14} />
            </button>
            <button
              className={`hm-flag-btn ${options.regexp ? "is-active" : ""}`}
              onClick={() => onChange({ ...options, regexp: !options.regexp })}
              title="正则表达式"
            >
              <Regex size={14} />
            </button>
          </div>
        </div>

        <span
          className={`hm-search-count ${
            options.query && stats.total === 0 ? "is-empty" : ""
          }`}
        >
          {countLabel}
        </span>

        <button
          className="hm-icon-btn-xs"
          onClick={onFindPrev}
          title="上一个 (Shift+Enter)"
        >
          <ChevronUp size={15} />
        </button>
        <button
          className="hm-icon-btn-xs"
          onClick={onFindNext}
          title="下一个 (Enter)"
        >
          <ChevronDown size={15} />
        </button>
        <button className="hm-icon-btn-xs" onClick={onClose} title="关闭 (Esc)">
          <X size={15} />
        </button>
      </div>

      {showReplace && (
        <div className="hm-search-row hm-replace-row">
          <span className="hm-replace-indent" />
          <div className="hm-search-input-wrap">
            <input
              type="text"
              className="hm-search-input"
              placeholder="替换为..."
              value={options.replace}
              onChange={(e) =>
                onChange({ ...options, replace: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onReplaceOne();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  onClose();
                }
              }}
            />
          </div>
          <button
            className="hm-btn-xs"
            onClick={onReplaceOne}
            title="替换当前项"
          >
            <Replace size={13} />
            <span>替换</span>
          </button>
          <button
            className="hm-btn-xs"
            onClick={onReplaceAll}
            title="全部替换"
          >
            <ReplaceAll size={13} />
            <span>全部</span>
          </button>
        </div>
      )}
    </div>
  );
};
