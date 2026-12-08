import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FilePlus,
  RefreshCw,
  ExternalLink,
  Search,
  X,
} from "lucide-react";
import type { DirEntryItem } from "../types";
import {
  createMarkdownFile,
  listDirectory,
  revealInExplorer,
} from "../utils/tauriApi";
import { formatBytes } from "../utils/markdownUtils";

interface FileTreePanelProps {
  rootFolder: string | null;
  activeFilePath: string | null;
  onOpenFolder: () => void;
  onSelectFile: (path: string) => void;
}

interface TreeNodeProps {
  item: DirEntryItem;
  depth: number;
  activeFilePath: string | null;
  showAll: boolean;
  filterText: string;
  onSelectFile: (path: string) => void;
}

const TreeNode: React.FC<TreeNodeProps> = ({
  item,
  depth,
  activeFilePath,
  showAll,
  filterText,
  onSelectFile,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<DirEntryItem[] | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleDir = async () => {
    if (!item.isDir) {
      onSelectFile(item.path);
      return;
    }
    const next = !expanded;
    setExpanded(next);
    if (next && children === null) {
      setLoading(true);
      try {
        const list = await listDirectory(item.path, showAll);
        setChildren(list);
      } catch {
        setChildren([]);
      } finally {
        setLoading(false);
      }
    }
  };

  const isActive =
    !item.isDir &&
    activeFilePath !== null &&
    activeFilePath.toLowerCase() === item.path.toLowerCase();

  const matchesFilter =
    !filterText ||
    item.name.toLowerCase().includes(filterText.toLowerCase()) ||
    item.isDir;

  if (!matchesFilter) return null;

  return (
    <div>
      <button
        className={`hm-tree-item ${isActive ? "is-active" : ""}`}
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        onClick={toggleDir}
        title={item.path}
      >
        {item.isDir ? (
          <>
            {expanded ? (
              <ChevronDown size={13} className="hm-tree-chevron" />
            ) : (
              <ChevronRight size={13} className="hm-tree-chevron" />
            )}
            {expanded ? (
              <FolderOpen size={14} className="hm-tree-folder-icon" />
            ) : (
              <Folder size={14} className="hm-tree-folder-icon" />
            )}
          </>
        ) : (
          <>
            <span className="hm-tree-spacer" />
            <FileText size={14} className="hm-tree-file-icon" />
          </>
        )}
        <span className="hm-tree-name">{item.name}</span>
        {!item.isDir && item.sizeBytes >= 1024 * 100 && (
          <span className="hm-tree-size">{formatBytes(item.sizeBytes)}</span>
        )}
      </button>

      {item.isDir && expanded && (
        <div>
          {loading && (
            <div
              className="hm-tree-loading"
              style={{ paddingLeft: `${28 + depth * 14}px` }}
            >
              加载中...
            </div>
          )}
          {children &&
            children.map((child) => (
              <TreeNode
                key={child.path}
                item={child}
                depth={depth + 1}
                activeFilePath={activeFilePath}
                showAll={showAll}
                filterText={filterText}
                onSelectFile={onSelectFile}
              />
            ))}
        </div>
      )}
    </div>
  );
};

export const FileTreePanel: React.FC<FileTreePanelProps> = ({
  rootFolder,
  activeFilePath,
  onOpenFolder,
  onSelectFile,
}) => {
  const [entries, setEntries] = useState<DirEntryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [creating, setCreating] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRoot = useCallback(async () => {
    if (!rootFolder) {
      setEntries([]);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await listDirectory(rootFolder, showAll);
      setEntries(list);
    } catch (e) {
      setErrorMsg(String(e));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [rootFolder, showAll]);

  useEffect(() => {
    loadRoot();
  }, [loadRoot]);

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rootFolder || !newFileName.trim()) return;
    try {
      const createdPath = await createMarkdownFile(rootFolder, newFileName);
      setCreating(false);
      setNewFileName("");
      await loadRoot();
      onSelectFile(createdPath);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  if (!rootFolder) {
    return (
      <div className="hm-empty-hint">
        <FolderPlus size={24} className="hm-icon-muted" />
        <span>尚未打开文件夹</span>
        <button className="hm-btn-secondary" onClick={onOpenFolder}>
          选择本地文件夹
        </button>
      </div>
    );
  }

  const folderName =
    rootFolder.split(/[\\/]/).filter(Boolean).pop() || rootFolder;

  return (
    <div className="hm-sidebar-panel">
      <div className="hm-folder-header">
        <span className="hm-folder-title" title={rootFolder}>
          {folderName}
        </span>
        <div className="hm-folder-actions">
          <button
            className="hm-icon-btn-xs"
            onClick={() => {
              setCreating((v) => !v);
              setErrorMsg(null);
            }}
            title="新建 Markdown 文件"
          >
            <FilePlus size={13} />
          </button>
          <button
            className="hm-icon-btn-xs"
            onClick={loadRoot}
            title="刷新目录"
          >
            <RefreshCw size={13} />
          </button>
          <button
            className="hm-icon-btn-xs"
            onClick={() => revealInExplorer(rootFolder).catch(() => {})}
            title="在资源管理器中打开"
          >
            <ExternalLink size={13} />
          </button>
        </div>
      </div>

      {creating && (
        <form className="hm-new-file-form" onSubmit={handleCreateFile}>
          <input
            autoFocus
            type="text"
            value={newFileName}
            onChange={(e) => setNewFileName(e.target.value)}
            placeholder="输入文件名，如 notes.md"
            className="hm-sidebar-input"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCreating(false);
                setNewFileName("");
              }
            }}
          />
          <button type="submit" className="hm-btn-xs-accent">
            创建
          </button>
        </form>
      )}

      <div className="hm-sidebar-search">
        <Search size={13} className="hm-icon-muted" />
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="筛选文件名..."
          className="hm-sidebar-input"
        />
        {filterText && (
          <button
            className="hm-icon-btn-xs"
            onClick={() => setFilterText("")}
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="hm-filter-row">
        <label className="hm-filter-toggle">
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll(e.target.checked)}
          />
          <span>显示非 MD 文件</span>
        </label>
        <button className="hm-link-btn" onClick={onOpenFolder}>
          切换目录
        </button>
      </div>

      {errorMsg && <div className="hm-inline-error">{errorMsg}</div>}

      <div className="hm-virtual-list">
        {loading ? (
          <div className="hm-tree-loading">读取目录中...</div>
        ) : entries.length === 0 ? (
          <div className="hm-empty-hint">目录内暂无 Markdown 文件</div>
        ) : (
          entries.map((item) => (
            <TreeNode
              key={item.path}
              item={item}
              depth={0}
              activeFilePath={activeFilePath}
              showAll={showAll}
              filterText={filterText}
              onSelectFile={onSelectFile}
            />
          ))
        )}
      </div>
    </div>
  );
};
