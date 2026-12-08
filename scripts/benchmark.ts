import fs from "node:fs";
import path from "node:path";
import { Text } from "@codemirror/state";
import { SearchCursor } from "@codemirror/search";
import {
  splitMarkdownIntoChunks,
  extractHeadingsFromDoc,
} from "../src/utils/markdownUtils";

const BT = "`";
const FENCE = "```";

const makeSection = (i: number) => `## 第 ${i} 章：超大文档性能压测模块（章节 #${i}）

这是一段用于模拟真实长篇技术文档、AI 对话归档或经营复盘报告的 **中英文混合正文**。在传统全量 DOM 编辑器（如 MarkText 的 Muya 引擎）中，当文件达到 **10 MB / 10万+ 行** 时，浏览器会生成几十万个 DOM 节点，导致滚动掉帧、打字卡顿甚至直接假死；而在 *HyperMark* 中，得益于 ${BT}CodeMirror 6${BT} 视口虚拟化与 Rust 原生后端，无论文档有多大，屏幕始终只渲染可见区域。

### ${i}.1 核心数据指标表

| 指标维度 | 传统全量 DOM | HyperMark 视口虚拟化 | 提升倍数 |
| --- | --- | --- | --- |
| 首屏挂载 DOM 节点 | ~240,000 个 | ~120 个（恒定） | ~2000x |
| 10MB 打开耗时 | 8,000 ~ 25,000 ms | < 50 ms | 200x ~ 500x |
| 打字延迟 | 150 ~ 800 ms | < 2 ms | 100x+ |

### ${i}.2 待办与代码示例

- [x] 验证章节 #${i} 大纲快速提取（忽略代码块内 ${BT}#${BT} 注释）
- [ ] 验证搜索关键词 ${BT}HYPERMARK_NEEDLE_${i}${BT} 的瞬时定位能力

> 引用说明：本章节属于自动化生成的 10MB 性能压测样本（索引 ${i}），可用于对比 MarkText 与 HyperMark 的真实流畅度差异。

${FENCE}python
# 这行注释里的 # 标题不应被误识别为 Markdown 大纲
def process_chunk_${i}(rows: list[dict]) -> float:
    total = sum(r.get("value", 0.0) for r in rows)
    return round(total / max(len(rows), 1), 4)
${FENCE}

---

`;

const outDir = path.resolve(import.meta.dir, "../samples");
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "benchmark-10mb.md");

const parts = [
  "# HyperMark 10MB 超大 Markdown 性能压测文档\n\n> 本文件由脚本自动生成，约 10 MB、超过 20 万行、包含数千个标题/表格/代码块，专门用于测试大文件秒开与 60fps 滚动。\n\n",
];
let bytes = Buffer.byteLength(parts[0], "utf8");
let i = 1;
while (bytes < 10 * 1024 * 1024) {
  const s = makeSection(i++);
  parts.push(s);
  bytes += Buffer.byteLength(s, "utf8");
}

const text = parts.join("");
fs.writeFileSync(outPath, text, "utf8");
const expectedHeadings = (i - 1) * 3 + 1;

const tRope0 = performance.now();
const doc = Text.of(text.split("\n"));
const tRope = performance.now() - tRope0;

const tHead0 = performance.now();
const headings = extractHeadingsFromDoc(doc);
const tHead = performance.now() - tHead0;

const tChunk0 = performance.now();
const chunks = splitMarkdownIntoChunks(text, 85);
const tChunk = performance.now() - tChunk0;

const tSearch0 = performance.now();
const cur = new SearchCursor(doc, "HYPERMARK_NEEDLE_7000");
cur.next();
const tSearch = performance.now() - tSearch0;

console.log(
  JSON.stringify(
    {
      samplePath: outPath,
      sizeMB: +(Buffer.byteLength(text, "utf8") / (1024 * 1024)).toFixed(2),
      lines: doc.lines,
      chars: doc.length,
      chapters: i - 1,
      expectedHeadings,
      actualHeadings: headings.length,
      codeFenceCommentSkippedCorrectly: headings.length === expectedHeadings,
      chunksCount: chunks.length,
      cm6RopeBuildMs: +tRope.toFixed(2),
      jsOutlineScanMs: +tHead.toFixed(2),
      virtualChunkSplitMs: +tChunk.toFixed(2),
      searchAtEndOf10MbMs: +tSearch.toFixed(2),
      foundNeedle: !cur.done,
    },
    null,
    2
  )
);
