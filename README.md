# HyperMark ⚡

> 专为 **超大 Markdown 文件（数万~数十万行 / 10MB+）** 打造的原生极速桌面编辑器  
> 作者 / 版权所有：**[ZijieZh](https://github.com/ZijieZh)**

[![Author](https://img.shields.io/badge/Author-ZijieZh-0284c7?style=flat-square)](https://github.com/ZijieZh)
[![Tech](https://img.shields.io/badge/Tauri%202-Rust%20%2B%20CodeMirror%206-1e293b?style=flat-square)](https://github.com/ZijieZh/HyperMark)
[![License](https://img.shields.io/badge/License-Non--Commercial%20%26%20Attribution-f59e0b?style=flat-square)](./LICENSE)

---

## 为什么做 HyperMark？

传统基于 Electron + 全量 DOM 渲染的 Markdown 编辑器（如 MarkText），在打开几千行或几 MB 的文档时会一次性生成数十万个 DOM 节点，导致严重卡顿、掉帧甚至假死。

**HyperMark** 从底层彻底重构，实现超大文档毫秒级打开与 60fps 丝滑编辑：

- **原生 Rust + Tauri 2 壳**：抛弃沉重的 Electron，复用系统 WebView2，单文件 `.exe` 仅 **5.45 MB**，打开 10 MB 文档主进程内存仅 ~42 MB。
- **CodeMirror 6 Rope 文本树 + 视口虚拟化**：无论文件是 5 KB 还是 20 MB，屏幕始终仅挂载可见区域的 ~60 行 DOM，打字延迟 `< 2 ms`，滚动恒定 60fps。
- **单栏实时所见即所得（Live Preview）+ 四模式一键切换**：支持 **实时预览 / 源码 / 左右分屏 / 纯净阅读**，其中分屏与阅读模式同样采用 **按块虚拟滚动 + LRU 缓存**，避免一次性解析超大 HTML 假死。
- **Rust 原生大文件读写与单趟大纲扫描**：自动识别 `UTF-8` / `UTF-8 BOM` / `UTF-16` / `GB18030`，原子写盘防断电损坏，自动跳过代码块内 `#` 注释提取目录树。
- **剪贴板截图 `Ctrl+V` 粘贴 & 拖拽图片自动保存**：直接粘贴截图或拖入本地图片，自动保存到同目录 `assets/` 并插入 Markdown 语法，实时预览立即可见。

---

## 10 MB 超大文档实测性能

使用内置压测脚本 `bun run scripts/benchmark.ts` 生成 `10.00 MB`（`200,457` 行、`21,478` 个标题、`7,159` 个表格与代码块）文档的实测指标：

| 指标 | HyperMark 实测结果 |
| --- | --- |
| 独立 Windows `.exe` 体积 | **5.45 MB** |
| 打开 10 MB 文档主进程内存 | **41.6 MB** |
| CM6 Rope 文本树构建（20 万行） | **15.59 ms** |
| 分块虚拟预览切分（2,302 块） | **29.93 ms** |
| 21,478 标题大纲提取（跳过代码注释） | **37.65 ms** |
| 全文搜索直达 10 MB 文档末尾 | **186.54 ms** |

---

## 快速使用

### 1. 直接下载运行（Windows）
前往本仓库右侧 **[Releases](https://github.com/ZijieZh/HyperMark/releases)** 下载便携单文件 `hypermark.exe`，双击即用，无需安装。
- 支持直接拖拽 `.md` 文件或文件夹进窗口打开
- 支持命令行启动：`hypermark.exe "你的文件.md"`
- 支持右键 `.md` 文件 →「打开方式」→ 选择 `hypermark.exe` 设为默认编辑器

### 2. 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + O` | 打开本地 Markdown 文件 |
| `Ctrl + S` | 原子保存当前文档 |
| `Ctrl + N` | 新建标签页 |
| `Ctrl + B` | 显示 / 隐藏左侧边栏（虚拟化大纲 / 文件夹树） |
| `Ctrl + F` / `Ctrl + H` | 文内极速查找 / 替换（大小写、全词、正则） |
| `Ctrl + 1 / 2 / 3 / 4` | 切换：实时预览 / 源码 / 左右分屏 / 阅读模式 |

### 3. 本地开发与自行编译

需要环境：Node.js / Bun + Rust + MSVC BuildTools（Windows）。

```powershell
bun install
bun run tauri dev                  # 开发模式热重载
bun run tauri build --no-bundle    # 编译单文件 Release .exe
bun run scripts/benchmark.ts       # 生成 10MB 压测文档并跑分
```

---

## 版权声明与商业授权（重要）

Copyright © 2026 **ZijieZh**（[https://github.com/ZijieZh/HyperMark](https://github.com/ZijieZh/HyperMark)）。保留所有权利。

本项目采用 **非商业署名开源协议**（详见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)）：

- ✅ **允许**：个人学习、学术研究、日常自用以及非商业性质的修改与交流；任何分发或衍生版本**必须保留原作者署名 `ZijieZh`、`LICENSE`、`NOTICE` 及本官方仓库链接**。
- ⛔ **严禁**：未经作者 **ZijieZh** 书面授权，**禁止任何形式的二次打包倒卖、收费分发、去署名/换壳冒充原创、闭源商用，或上架闲鱼/淘宝/知识星球/付费群/商业软件商店等盈利渠道**。
- 💼 **商业授权**：如需企业级商用、集成打包或定制开发授权，请通过 GitHub（[@ZijieZh](https://github.com/ZijieZh)）联系作者获取正式书面授权。
