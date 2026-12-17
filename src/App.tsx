import React, { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import {
  FileText,
  FolderOpen,
  FilePlus,
  Save,
  Search,
  PanelLeft,
  ListTree,
  FolderTree,
  Sun,
  Moon,
  Sparkles,
  Code2,
  Columns2,
  BookOpen,
  Bold,
  Italic,
  Code,
  Quote,
  Heading2,
  Link2,
  ListChecks,
  X,
  Zap,
  Hash,
  Minus,
  Plus,
} from "lucide-react";
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type SearchOptions,
  type SearchStats,
} from "./components/MarkdownEditor";
import {
  VirtualMarkdownPreview,
  type VirtualPreviewHandle,
} from "./components/VirtualMarkdownPreview";
import { OutlinePanel } from "./components/OutlinePanel";
import { FileTreePanel } from "./components/FileTreePanel";
import { SearchReplaceBar } from "./components/SearchReplaceBar";
import {
  copyImageToAssets,
  getLaunchArgs,
  isImageFilePath,
  isTauriEnv,
  pickFolder,
  pickMarkdownFile,
  pickSaveFile,
  readMarkdownFile,
  savePastedImage,
  writeMarkdownFile,
} from "./utils/tauriApi";
import { formatBytes, formatNumber } from "./utils/markdownUtils";
import type { HeadingItem, LaunchTarget, OpenTab, ThemeMode, ViewMode } from "./types";

const WELCOME_DOC = `# 欢迎使用 HyperMark ⚡

**HyperMark** 是专为 **超大 Markdown 文件（数万行 / 10MB+）** 打造的原生极速编辑器。

## 核心性能架构

- **原生 Rust + Tauri 2 壳**：抛弃沉重的 Electron，启动只需百毫秒级，常驻内存极低。
- **CodeMirror 6 Rope 文本树 + 视口虚拟化**：无论文件是 5KB 还是 20MB，DOM 仅挂载当前屏幕可见的 ~60 行，滚动始终 60fps，输入零延迟。
- **分块虚拟渲染预览**：连「左右分屏」和「阅读模式」都采用按块虚拟滚动 + LRU 缓存，超大文件秒开不假死。
- **Rust 单趟大纲提取**：打开 10MB 文档自动跳过代码块，毫秒级生成完整目录树。

## 快捷操作

| 快捷键 | 功能说明 |
| --- | --- |
| \`Ctrl + O\` | 打开本地 Markdown 文件 |
| \`Ctrl + S\` | 原子保存当前文档（防断电损坏） |
| \`Ctrl + F\` / \`Ctrl + H\` | 文内极速查找 / 替换 |
| \`Ctrl + B\` | 切换左侧边栏（文件树 / 大纲目录） |
| \`Ctrl + 1 / 2 / 3 / 4\` | 一键切换：实时预览 / 源码 / 分屏 / 阅读 |

## 互动体验示例

- [x] 点击左侧复选框可直接切换任务状态
- [ ] 点击任意标题、**粗体**、*斜体*、~~删除线~~ 或 \`行内代码\` 查看源码，移开光标自动渲染
- [ ] 直接把任意 \`.md\` 文件或文件夹 **拖进窗口** 即可秒开

> 提示：右下角状态栏实时显示文件的 **Rust 读取耗时** 与 **编辑器首屏挂载耗时**，欢迎拖入你之前在 MarkText 里卡顿的大文件实测对比！

\`\`\`typescript
// 代码块内置语法高亮与语言标签
export function benchmark(lines: number): string {
  return \`HyperMark 视口虚拟化：处理 \${lines.toLocaleString()} 行文档仅渲染可见行！\`;
}
\`\`\`
`;

function makeWelcomeTab(): OpenTab {
  const lines = WELCOME_DOC.split("\n");
  const headings: HeadingItem[] = [
    { line: 1, level: 1, text: "欢迎使用 HyperMark ⚡" },
    { line: 5, level: 2, text: "核心性能架构" },
    { line: 12, level: 2, text: "快捷操作" },
    { line: 22, level: 2, text: "互动体验示例" },
  ];
  return {
    id: `welcome-${Date.now()}`,
    path: null,
    name: "快速上手.md",
    parentDir: "",
    content: WELCOME_DOC,
    savedContent: WELCOME_DOC,
    dirty: false,
    sizeBytes: new TextEncoder().encode(WELCOME_DOC).length,
    lineCount: lines.length,
    charCount: WELCOME_DOC.length,
    encoding: "UTF-8",
    lineEnding: "LF",
    readMs: 0.2,
    renderMs: 0,
    headings,
    scrollLine: 1,
  };
}

export function App() {
  const [tabs, setTabs] = useState<OpenTab[]>(() => [makeWelcomeTab()]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [viewMode, setViewMode] = useState<ViewMode>("live");
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem("hypermark-theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem("hypermark-fontsize"));
    return saved >= 12 && saved <= 24 ? saved : 16;
  });
  const [showLineNumbers, setShowLineNumbers] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"outline" | "files">("outline");
  const [rootFolder, setRootFolder] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [activeLine, setActiveLine] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Search & Replace state
  const [searchOpen, setSearchOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [searchOpts, setSearchOpts] = useState<SearchOptions>({
    query: "",
    caseSensitive: false,
    wholeWord: false,
    regexp: false,
    replace: "",
  });
  const [searchStats, setSearchStats] = useState<SearchStats>({
    total: 0,
    capped: false,
    current: 0,
  });

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const previewRef = useRef<VirtualPreviewHandle | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Apply theme to document root
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("hypermark-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("hypermark-fontsize", String(fontSize));
  }, [fontSize]);

  // Open a local markdown file via Rust native backend
  const openFilePath = useCallback(
    async (filePath: string) => {
      // If already open in a tab, switch to it immediately
      const existing = tabs.find(
        (t) => t.path && t.path.toLowerCase() === filePath.toLowerCase()
      );
      if (existing) {
        setActiveTabId(existing.id);
        return;
      }

      try {
        const payload = await readMarkdownFile(filePath);
        const newTab: OpenTab = {
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          path: payload.path,
          name: payload.name,
          parentDir: payload.parentDir,
          content: payload.content,
          savedContent: payload.content,
          dirty: false,
          sizeBytes: payload.sizeBytes,
          lineCount: payload.lineCount,
          charCount: payload.charCount,
          encoding: payload.encoding,
          lineEnding: payload.lineEnding,
          readMs: payload.readMs,
          renderMs: 0,
          headings: payload.headings,
          scrollLine: 1,
        };

        setTabs((prev) => {
          // Replace untouched welcome tab if it's the only tab
          if (prev.length === 1 && prev[0].path === null && !prev[0].dirty) {
            return [newTab];
          }
          return [...prev, newTab];
        });
        setActiveTabId(newTab.id);
        if (!rootFolder && payload.parentDir) {
          setRootFolder(payload.parentDir);
        }
        showToast(
          `已打开 ${payload.name} (${formatBytes(payload.sizeBytes)} · Rust 读取 ${payload.readMs.toFixed(1)} ms)`
        );
      } catch (err) {
        showToast(`打开失败: ${String(err)}`);
      }
    },
    [tabs, rootFolder, showToast]
  );

  const openFilePathRef = useRef(openFilePath);
  openFilePathRef.current = openFilePath;

  // Check CLI launch args on startup (e.g. `hypermark.exe big.md`)
  useEffect(() => {
    getLaunchArgs()
      .then((target) => {
        if (!target) return;
        if (target.isDir) {
          setRootFolder(target.path);
          setSidebarTab("files");
          setSidebarOpen(true);
        } else {
          openFilePathRef.current(target.path);
        }
      })
      .catch(() => {});
  }, []);

  // Single-instance listener: double-clicking another .md file opens it as a new tab in THIS window
  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | null = null;
    listen<LaunchTarget>("single-instance-open", (event) => {
      const target = event.payload;
      if (!target) return;
      if (target.isDir) {
        setRootFolder(target.path);
        setSidebarTab("files");
        setSidebarOpen(true);
      } else {
        openFilePathRef.current(target.path);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handlePasteImage = useCallback(
    async (bytes: Uint8Array, ext: string) => {
      if (!activeTab) return;
      if (!isTauriEnv()) {
        showToast("请在桌面端中使用剪贴板粘贴图片");
        return;
      }
      try {
        const res = await savePastedImage(activeTab.parentDir, bytes, ext);
        editorRef.current?.insertTextAtCursor(`![](${res.relativePath})\n`);
        showToast(
          res.isTemp
            ? `未保存文档：图片已暂存并插入 (${formatBytes(res.sizeBytes)})`
            : `已保存图片至 ${res.relativePath} (${formatBytes(res.sizeBytes)})`
        );
      } catch (err) {
        showToast(`粘贴图片失败: ${String(err)}`);
      }
    },
    [activeTab, showToast]
  );

  const handleDropImage = useCallback(
    async (sourcePath: string) => {
      if (!activeTab) return;
      if (viewMode === "reading") {
        setViewMode("live");
      }
      try {
        const res = await copyImageToAssets(sourcePath, activeTab.parentDir);
        const alt = res.fileName.replace(/\.[^.]+$/, "");
        window.setTimeout(() => {
          editorRef.current?.insertTextAtCursor(`![${alt}](${res.relativePath})\n`);
        }, 30);
        showToast(`已插入图片 ${res.relativePath} (${formatBytes(res.sizeBytes)})`);
      } catch (err) {
        showToast(`插入图片失败: ${String(err)}`);
      }
    },
    [activeTab, viewMode, showToast]
  );

  // Native Tauri Drag-and-Drop listener
  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setIsDragging(true);
        } else if (event.payload.type === "leave") {
          setIsDragging(false);
        } else if (event.payload.type === "drop") {
          setIsDragging(false);
          const paths = event.payload.paths;
          if (paths && paths.length > 0) {
            for (const p of paths) {
              if (isImageFilePath(p)) {
                handleDropImage(p);
              } else {
                openFilePath(p);
              }
            }
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, [openFilePath, handleDropImage]);

  const handleOpenFileDialog = useCallback(async () => {
    if (!isTauriEnv()) {
      showToast("请在桌面端中使用本地文件选择器");
      return;
    }
    const picked = await pickMarkdownFile();
    if (picked) await openFilePath(picked);
  }, [openFilePath, showToast]);

  const handleOpenFolderDialog = useCallback(async () => {
    if (!isTauriEnv()) return;
    const folder = await pickFolder();
    if (folder) {
      setRootFolder(folder);
      setSidebarTab("files");
      setSidebarOpen(true);
    }
  }, []);

  const handleNewUntitled = useCallback(() => {
    const id = `untitled-${Date.now()}`;
    const newTab: OpenTab = {
      id,
      path: null,
      name: "未命名.md",
      parentDir: rootFolder || "",
      content: "# 新建文档\n\n",
      savedContent: "",
      dirty: true,
      sizeBytes: 15,
      lineCount: 3,
      charCount: 8,
      encoding: "UTF-8",
      lineEnding: "LF",
      readMs: 0,
      renderMs: 0,
      headings: [{ line: 1, level: 1, text: "新建文档" }],
      scrollLine: 1,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
  }, [rootFolder]);

  const handleSave = useCallback(async () => {
    if (!activeTab) return;
    const latestContent =
      viewMode === "reading"
        ? activeTab.content
        : editorRef.current?.getContent() ?? activeTab.content;

    let targetPath = activeTab.path;
    if (!targetPath) {
      if (!isTauriEnv()) {
        showToast("当前为浏览器预览模式，桌面端支持直接写盘");
        return;
      }
      const picked = await pickSaveFile(activeTab.name);
      if (!picked) return;
      targetPath = picked;
    }

    try {
      const res = await writeMarkdownFile(
        targetPath,
        latestContent,
        activeTab.lineEnding
      );
      const name = targetPath.split(/[\\/]/).pop() || activeTab.name;
      const parentDir = targetPath.replace(/[\\/][^\\/]+$/, "");
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                path: targetPath,
                name,
                parentDir,
                content: latestContent,
                savedContent: latestContent,
                dirty: false,
                sizeBytes: res.sizeBytes,
              }
            : t
        )
      );
      showToast(`已保存 ${name} (${res.writeMs.toFixed(1)} ms)`);
    } catch (err) {
      showToast(`保存失败: ${String(err)}`);
    }
  }, [activeTab, viewMode, showToast]);

  const handleCloseTab = useCallback(
    (tabId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setTabs((prev) => {
        if (prev.length <= 1) {
          const fresh = makeWelcomeTab();
          setActiveTabId(fresh.id);
          return [fresh];
        }
        const idx = prev.findIndex((t) => t.id === tabId);
        const next = prev.filter((t) => t.id !== tabId);
        if (tabId === activeTabId) {
          const fallback = next[Math.max(0, idx - 1)] || next[0];
          setActiveTabId(fallback.id);
        }
        return next;
      });
    },
    [activeTabId]
  );

  const flushActiveEditorToTab = useCallback(() => {
    if (viewMode === "reading") return;
    const latest = editorRef.current?.getContent();
    if (latest === undefined) return;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTabId
          ? {
              ...t,
              content: latest,
              dirty: latest !== t.savedContent,
            }
          : t
      )
    );
  }, [activeTabId, viewMode]);

  const switchViewMode = useCallback(
    (nextMode: ViewMode) => {
      if (nextMode === viewMode) return;
      if (nextMode === "reading" || nextMode === "split") {
        flushActiveEditorToTab();
      }
      setViewMode(nextMode);
    },
    [viewMode, flushActiveEditorToTab]
  );

  const switchTab = useCallback(
    (nextTabId: string) => {
      if (nextTabId === activeTabId) return;
      flushActiveEditorToTab();
      setActiveTabId(nextTabId);
    },
    [activeTabId, flushActiveEditorToTab]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "o") {
        e.preventDefault();
        handleOpenFileDialog();
      } else if (k === "s") {
        e.preventDefault();
        handleSave();
      } else if (k === "n") {
        e.preventDefault();
        handleNewUntitled();
      } else if (k === "b") {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (k === "f") {
        e.preventDefault();
        if (viewMode === "reading") setViewMode("live");
        setSearchOpen(true);
        setReplaceOpen(false);
      } else if (k === "h") {
        e.preventDefault();
        if (viewMode === "reading") setViewMode("live");
        setSearchOpen(true);
        setReplaceOpen(true);
      } else if (k === "1") {
        e.preventDefault();
        switchViewMode("live");
      } else if (k === "2") {
        e.preventDefault();
        switchViewMode("source");
      } else if (k === "3") {
        e.preventDefault();
        switchViewMode("split");
      } else if (k === "4") {
        e.preventDefault();
        switchViewMode("reading");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenFileDialog, handleSave, handleNewUntitled, viewMode, switchViewMode]);

  // Apply search query to CodeMirror 6 with debounce
  const runSearch = useCallback((opts: SearchOptions) => {
    setSearchOpts(opts);
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
    }
    searchDebounceRef.current = window.setTimeout(() => {
      const stats = editorRef.current?.applySearch(opts) ?? {
        total: 0,
        capped: false,
        current: 0,
      };
      setSearchStats(stats);
    }, 60);
  }, []);

  const handleCloseSearch = useCallback(() => {
    setSearchOpen(false);
    editorRef.current?.clearSearch();
    editorRef.current?.focus();
  }, []);

  const handleJumpToLine = useCallback(
    (lineNo: number) => {
      setActiveLine(lineNo);
      if (viewMode === "reading") {
        previewRef.current?.scrollToLine(lineNo);
      } else {
        editorRef.current?.scrollToLine(lineNo);
        if (viewMode === "split") {
          previewRef.current?.scrollToLine(lineNo);
        }
      }
    },
    [viewMode]
  );

  const handleDocMetaChange = useCallback(
    (tabId: string, lineCount: number, charCount: number) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? {
                ...t,
                dirty: true,
                lineCount,
                charCount,
              }
            : t
        )
      );
    },
    []
  );

  const handleSyncContent = useCallback(
    (tabId: string, newContent: string) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? {
                ...t,
                content: newContent,
                dirty: newContent !== t.savedContent,
              }
            : t
        )
      );
    },
    []
  );

  const handleHeadingsChange = useCallback(
    (tabId: string, headings: HeadingItem[]) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, headings } : t))
      );
    },
    []
  );

  const handleMountMeasured = useCallback(
    (tabId: string, ms: number) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, renderMs: ms } : t))
      );
    },
    []
  );

  const handleEditorScrollLine = useCallback(
    (topLine: number) => {
      setActiveLine(topLine);
      if (viewMode === "split") {
        previewRef.current?.scrollToLine(topLine);
      }
    },
    [viewMode]
  );

  return (
    <div className="hm-app">
      {/* Top Toolbar */}
      <header className="hm-toolbar">
        <div className="hm-toolbar-group">
          <div className="hm-brand" title="HyperMark by ZijieZh — 极速 Markdown 编辑器 (github.com/ZijieZh/HyperMark)">
            <Zap size={16} className="hm-brand-icon" />
            <span>HyperMark</span>
          </div>

          <span className="hm-divider" />

          <button
            className={`hm-tool-btn ${sidebarOpen ? "is-active" : ""}`}
            onClick={() => setSidebarOpen((v) => !v)}
            title="切换侧边栏 (Ctrl+B)"
          >
            <PanelLeft size={15} />
          </button>
          <button
            className="hm-tool-btn"
            onClick={handleOpenFileDialog}
            title="打开文件 (Ctrl+O)"
          >
            <FileText size={15} />
            <span>打开</span>
          </button>
          <button
            className="hm-tool-btn"
            onClick={handleOpenFolderDialog}
            title="打开文件夹"
          >
            <FolderOpen size={15} />
            <span>目录</span>
          </button>
          <button
            className="hm-tool-btn"
            onClick={handleNewUntitled}
            title="新建文档 (Ctrl+N)"
          >
            <FilePlus size={15} />
          </button>
          <button
            className={`hm-tool-btn ${activeTab.dirty ? "is-dirty" : ""}`}
            onClick={handleSave}
            title="保存文档 (Ctrl+S)"
          >
            <Save size={15} />
            <span>保存</span>
          </button>
        </div>

        {/* Center Quick Format Actions (visible when editable) */}
        {viewMode !== "reading" && (
          <div className="hm-toolbar-group hm-format-group">
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertLinePrefix("## ")}
              title="插入二级标题"
            >
              <Heading2 size={15} />
            </button>
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertWrap("**")}
              title="粗体"
            >
              <Bold size={14} />
            </button>
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertWrap("*")}
              title="斜体"
            >
              <Italic size={14} />
            </button>
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertWrap("`")}
              title="行内代码"
            >
              <Code size={15} />
            </button>
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertLinePrefix("> ")}
              title="引用"
            >
              <Quote size={14} />
            </button>
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertLinePrefix("- [ ] ")}
              title="任务列表"
            >
              <ListChecks size={15} />
            </button>
            <button
              className="hm-tool-btn"
              onClick={() => editorRef.current?.insertWrap("[", "](https://)")}
              title="链接"
            >
              <Link2 size={15} />
            </button>
          </div>
        )}

        {/* Right Mode Switcher & Controls */}
        <div className="hm-toolbar-group">
          <div className="hm-mode-switcher" role="tablist" aria-label="视图模式">
            <button
              className={`hm-mode-btn ${viewMode === "live" ? "is-active" : ""}`}
              onClick={() => switchViewMode("live")}
              title="实时所见即所得 (Ctrl+1)"
            >
              <Sparkles size={13} />
              <span>实时</span>
            </button>
            <button
              className={`hm-mode-btn ${viewMode === "source" ? "is-active" : ""}`}
              onClick={() => switchViewMode("source")}
              title="源码模式 (Ctrl+2)"
            >
              <Code2 size={13} />
              <span>源码</span>
            </button>
            <button
              className={`hm-mode-btn ${viewMode === "split" ? "is-active" : ""}`}
              onClick={() => switchViewMode("split")}
              title="左右分屏 (Ctrl+3)"
            >
              <Columns2 size={13} />
              <span>分屏</span>
            </button>
            <button
              className={`hm-mode-btn ${viewMode === "reading" ? "is-active" : ""}`}
              onClick={() => switchViewMode("reading")}
              title="纯净阅读模式 (Ctrl+4)"
            >
              <BookOpen size={13} />
              <span>阅读</span>
            </button>
          </div>

          <button
            className={`hm-tool-btn ${searchOpen ? "is-active" : ""}`}
            onClick={() => {
              if (viewMode === "reading") setViewMode("live");
              setSearchOpen((v) => !v);
            }}
            title="查找与替换 (Ctrl+F)"
          >
            <Search size={15} />
          </button>

          <button
            className={`hm-tool-btn ${showLineNumbers ? "is-active" : ""}`}
            onClick={() => setShowLineNumbers((v) => !v)}
            title="切换行号显示"
          >
            <Hash size={14} />
          </button>

          <button
            className="hm-tool-btn"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            title={theme === "light" ? "切换暗色主题" : "切换浅色主题"}
          >
            {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="hm-workspace">
        {/* Left Sidebar */}
        {sidebarOpen && (
          <aside className="hm-sidebar">
            <div className="hm-sidebar-tabs">
              <button
                className={`hm-sidebar-tab ${
                  sidebarTab === "outline" ? "is-active" : ""
                }`}
                onClick={() => setSidebarTab("outline")}
              >
                <ListTree size={14} />
                <span>大纲</span>
                <span className="hm-tab-pill">{activeTab.headings.length}</span>
              </button>
              <button
                className={`hm-sidebar-tab ${
                  sidebarTab === "files" ? "is-active" : ""
                }`}
                onClick={() => setSidebarTab("files")}
              >
                <FolderTree size={14} />
                <span>文件</span>
              </button>
            </div>

            {sidebarTab === "outline" ? (
              <OutlinePanel
                headings={activeTab.headings}
                activeLine={activeLine}
                onJumpToLine={handleJumpToLine}
              />
            ) : (
              <FileTreePanel
                rootFolder={rootFolder}
                activeFilePath={activeTab.path}
                onOpenFolder={handleOpenFolderDialog}
                onSelectFile={openFilePath}
              />
            )}
          </aside>
        )}

        {/* Right Main Column: Open Tabs + Editor/Preview Stage */}
        <main className="hm-main">
          {/* Document Tab Bar */}
          <div className="hm-tabbar">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className={`hm-doc-tab ${
                  tab.id === activeTab.id ? "is-active" : ""
                }`}
                onClick={() => switchTab(tab.id)}
                title={tab.path || tab.name}
              >
                <FileText size={13} className="hm-icon-muted" />
                <span className="hm-doc-tab-name">{tab.name}</span>
                {tab.dirty && <span className="hm-dirty-dot" title="未保存" />}
                <button
                  className="hm-doc-tab-close"
                  onClick={(e) => handleCloseTab(tab.id, e)}
                  title="关闭标签页"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>

          {/* Editor / Preview Content Stage */}
          <div className="hm-stage">
            <SearchReplaceBar
              visible={searchOpen && viewMode !== "reading"}
              showReplace={replaceOpen}
              options={searchOpts}
              stats={searchStats}
              onToggleReplace={() => setReplaceOpen((v) => !v)}
              onChange={runSearch}
              onFindNext={() => editorRef.current?.findNextMatch()}
              onFindPrev={() => editorRef.current?.findPrevMatch()}
              onReplaceOne={() => {
                editorRef.current?.replaceCurrent();
                runSearch(searchOpts);
              }}
              onReplaceAll={() => {
                editorRef.current?.replaceAllMatches();
                runSearch(searchOpts);
              }}
              onClose={handleCloseSearch}
            />

            {viewMode === "reading" ? (
              <VirtualMarkdownPreview
                ref={previewRef}
                content={activeTab.content}
                parentDir={activeTab.parentDir}
                fontSize={fontSize}
                centered
              />
            ) : viewMode === "split" ? (
              <div className="hm-split-container">
                <div className="hm-split-pane">
                  <MarkdownEditor
                    ref={editorRef}
                    docKey={activeTab.id}
                    initialContent={activeTab.content}
                    parentDir={activeTab.parentDir}
                    viewMode="split"
                    theme={theme}
                    fontSize={fontSize}
                    showLineNumbers={showLineNumbers}
                    onDocMetaChange={handleDocMetaChange}
                    onSyncContent={handleSyncContent}
                    onHeadingsChange={handleHeadingsChange}
                    onCursorChange={(line, col) => {
                      setCursorPos({ line, col });
                      setActiveLine(line);
                    }}
                    onScrollLineChange={handleEditorScrollLine}
                    onOpenSearch={(withReplace) => {
                      setSearchOpen(true);
                      setReplaceOpen(withReplace);
                    }}
                    onSaveShortcut={handleSave}
                    onMountMeasured={handleMountMeasured}
                    onPasteImage={handlePasteImage}
                  />
                </div>
                <div className="hm-split-divider" />
                <div className="hm-split-pane">
                  <VirtualMarkdownPreview
                    ref={previewRef}
                    content={activeTab.content}
                    parentDir={activeTab.parentDir}
                    fontSize={fontSize}
                    centered={false}
                  />
                </div>
              </div>
            ) : (
              <MarkdownEditor
                ref={editorRef}
                docKey={activeTab.id}
                initialContent={activeTab.content}
                parentDir={activeTab.parentDir}
                viewMode={viewMode}
                theme={theme}
                fontSize={fontSize}
                showLineNumbers={showLineNumbers}
                onDocMetaChange={handleDocMetaChange}
                onSyncContent={handleSyncContent}
                onHeadingsChange={handleHeadingsChange}
                onCursorChange={(line, col) => {
                  setCursorPos({ line, col });
                  setActiveLine(line);
                }}
                onScrollLineChange={(lineNo) => setActiveLine(lineNo)}
                onOpenSearch={(withReplace) => {
                  setSearchOpen(true);
                  setReplaceOpen(withReplace);
                }}
                onSaveShortcut={handleSave}
                onMountMeasured={handleMountMeasured}
                onPasteImage={handlePasteImage}
              />
            )}
          </div>
        </main>
      </div>

      {/* Status Bar with Live Performance Telemetry */}
      <footer className="hm-statusbar">
        <div className="hm-status-left">
          <span className="hm-perf-badge" title="Rust 原生读取耗时 + CM6 首屏虚拟化挂载耗时">
            <Zap size={12} />
            读取 {activeTab.readMs.toFixed(1)}ms · 首屏 {activeTab.renderMs.toFixed(1)}ms
          </span>
          <span className="hm-status-item">
            {formatBytes(activeTab.sizeBytes)}
          </span>
          <span className="hm-status-item">
            {formatNumber(activeTab.lineCount)} 行
          </span>
          <span className="hm-status-item">
            {formatNumber(activeTab.charCount)} 字
          </span>
        </div>

        <div className="hm-status-right">
          <span className="hm-status-item" title="开源仓库: github.com/ZijieZh/HyperMark">
            by ZijieZh
          </span>
          <span className="hm-status-item">
            行 {cursorPos.line}, 列 {cursorPos.col}
          </span>
          <span className="hm-status-item">{activeTab.encoding}</span>
          <span className="hm-status-item">{activeTab.lineEnding}</span>
          <div className="hm-zoom-ctrl">
            <button
              className="hm-zoom-btn"
              onClick={() => setFontSize((s) => Math.max(12, s - 1))}
              title="缩小字号"
            >
              <Minus size={11} />
            </button>
            <span>{fontSize}px</span>
            <button
              className="hm-zoom-btn"
              onClick={() => setFontSize((s) => Math.min(24, s + 1))}
              title="放大字号"
            >
              <Plus size={11} />
            </button>
          </div>
        </div>
      </footer>

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="hm-drop-overlay">
          <div className="hm-drop-card">
            <Zap size={36} />
            <p>松开鼠标，秒开 Markdown 文档或自动插入图片</p>
          </div>
        </div>
      )}

      {/* Subtle Toast */}
      {toast && <div className="hm-toast">{toast}</div>}
    </div>
  );
}

export default App;
