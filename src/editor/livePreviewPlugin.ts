import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { type EditorState, type Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { resolveLocalImageSrc, openExternalUrl } from "../utils/tauriApi";

class BulletWidget extends WidgetType {
  toDOM() {
    const span = document.createElement("span");
    span.className = "hm-bullet";
    span.setAttribute("aria-hidden", "true");
    span.textContent = "•";
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number
  ) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span");
    wrap.className = "hm-checkbox-wrap";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "hm-checkbox";
    input.checked = this.checked;
    input.setAttribute("aria-label", "切换任务状态");
    input.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = this.checked ? "[ ]" : "[x]";
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 3, insert: next },
      });
    });
    wrap.appendChild(input);
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  toDOM() {
    const hr = document.createElement("span");
    hr.className = "hm-hr";
    return hr;
  }
  ignoreEvent() {
    return false;
  }
}

class CodeLangBadgeWidget extends WidgetType {
  constructor(readonly lang: string) {
    super();
  }
  eq(other: CodeLangBadgeWidget) {
    return other.lang === this.lang;
  }
  toDOM() {
    const badge = document.createElement("span");
    badge.className = "hm-code-lang-badge";
    badge.textContent = this.lang || "code";
    return badge;
  }
  ignoreEvent() {
    return false;
  }
}

class ImagePreviewWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string
  ) {
    super();
  }
  eq(other: ImagePreviewWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "hm-inline-image-wrap";
    const img = document.createElement("img");
    img.className = "hm-inline-image";
    img.src = this.src;
    img.alt = this.alt;
    img.loading = "lazy";
    img.decoding = "async";
    img.onerror = () => {
      wrap.classList.add("hm-inline-image-error");
      wrap.textContent = `[图片加载失败: ${this.alt || this.src}]`;
    };
    wrap.appendChild(img);
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

function isRangeTouchedBySelection(
  state: EditorState,
  from: number,
  to: number
): boolean {
  for (const r of state.selection.ranges) {
    if (r.from <= to && r.to >= from) return true;
  }
  return false;
}

function isLineTouchedBySelection(state: EditorState, lineFrom: number, lineTo: number): boolean {
  for (const r of state.selection.ranges) {
    if (r.from <= lineTo && r.to >= lineFrom) return true;
  }
  return false;
}

const headingLineDecos: Record<string, Decoration> = {
  ATXHeading1: Decoration.line({ class: "hm-heading hm-h1" }),
  ATXHeading2: Decoration.line({ class: "hm-heading hm-h2" }),
  ATXHeading3: Decoration.line({ class: "hm-heading hm-h3" }),
  ATXHeading4: Decoration.line({ class: "hm-heading hm-h4" }),
  ATXHeading5: Decoration.line({ class: "hm-heading hm-h5" }),
  ATXHeading6: Decoration.line({ class: "hm-heading hm-h6" }),
};

const blockquoteLineDeco = Decoration.line({ class: "hm-blockquote-line" });
const codeblockLineDeco = Decoration.line({ class: "hm-codeblock-line" });
const codeblockStartDeco = Decoration.line({ class: "hm-codeblock-line hm-codeblock-start" });
const codeblockEndDeco = Decoration.line({ class: "hm-codeblock-line hm-codeblock-end" });
const tableLineDeco = Decoration.line({ class: "hm-table-line" });
const tableHeaderLineDeco = Decoration.line({ class: "hm-table-line hm-table-header" });
const tableDelimLineDeco = Decoration.line({ class: "hm-table-line hm-table-delim" });

const strongMark = Decoration.mark({ class: "hm-strong" });
const emMark = Decoration.mark({ class: "hm-em" });
const strikeMark = Decoration.mark({ class: "hm-strike" });
const inlineCodeMark = Decoration.mark({ class: "hm-inline-code" });
const hideDeco = Decoration.replace({});

function buildLiveDecorations(
  view: EditorView,
  getParentDir: () => string
): DecorationSet {
  const { state } = view;
  const { doc } = state;
  const ranges: Range<Decoration>[] = [];
  const styledLines = new Set<number>();
  const tree = syntaxTree(state);

  const addSingleLineHide = (from: number, to: number) => {
    if (from >= to) return;
    if (doc.lineAt(from).number === doc.lineAt(to).number) {
      ranges.push(hideDeco.range(from, to));
    }
  };

  // STRICT VIEWPORT VIRTUALIZATION: Only inspect nodes inside visibleRanges!
  for (const { from: visFrom, to: visTo } of view.visibleRanges) {
    tree.iterate({
      from: visFrom,
      to: visTo,
      enter(node) {
        const name = node.name;

        // 1. ATX Headings
        if (name in headingLineDecos) {
          const line = doc.lineAt(node.from);
          ranges.push(headingLineDecos[name].range(line.from));
          if (!isLineTouchedBySelection(state, line.from, line.to)) {
            const headerMark = node.node.getChild("HeaderMark");
            if (headerMark) {
              let hideTo = headerMark.to;
              if (hideTo < line.to && doc.sliceString(hideTo, hideTo + 1) === " ") {
                hideTo += 1;
              }
              addSingleLineHide(headerMark.from, hideTo);
            }
          }
          return;
        }

        // 2. Blockquote
        if (name === "Blockquote") {
          const startLine = doc.lineAt(Math.max(node.from, visFrom)).number;
          const endLine = doc.lineAt(Math.min(node.to, visTo)).number;
          for (let ln = startLine; ln <= endLine; ln++) {
            const line = doc.line(ln);
            if (!styledLines.has(line.from)) {
              styledLines.add(line.from);
              ranges.push(blockquoteLineDeco.range(line.from));
            }
          }
          return;
        }

        if (name === "QuoteMark") {
          const line = doc.lineAt(node.from);
          if (!isLineTouchedBySelection(state, line.from, line.to)) {
            let hideTo = node.to;
            if (hideTo < line.to && doc.sliceString(hideTo, hideTo + 1) === " ") {
              hideTo += 1;
            }
            addSingleLineHide(node.from, hideTo);
          }
          return;
        }

        // 3. Fenced Code Blocks (only iterate visible lines of the code block!)
        if (name === "FencedCode") {
          const blockStartLine = doc.lineAt(node.from).number;
          const blockEndLine = doc.lineAt(node.to).number;
          const startLine = Math.max(blockStartLine, doc.lineAt(visFrom).number);
          const endLine = Math.min(blockEndLine, doc.lineAt(visTo).number);

          for (let ln = startLine; ln <= endLine; ln++) {
            const line = doc.line(ln);
            if (ln === blockStartLine) {
              ranges.push(codeblockStartDeco.range(line.from));
              if (!isLineTouchedBySelection(state, line.from, line.to)) {
                const infoNode = node.node.getChild("CodeInfo");
                const lang = infoNode
                  ? doc.sliceString(infoNode.from, infoNode.to).trim()
                  : "";
                ranges.push(
                  Decoration.replace({
                    widget: new CodeLangBadgeWidget(lang),
                  }).range(line.from, line.to)
                );
              }
            } else if (ln === blockEndLine) {
              ranges.push(codeblockEndDeco.range(line.from));
              const lineText = line.text.trim();
              if (
                !isLineTouchedBySelection(state, line.from, line.to) &&
                (lineText.startsWith("```") || lineText.startsWith("~~~"))
              ) {
                addSingleLineHide(line.from, line.to);
              }
            } else {
              ranges.push(codeblockLineDeco.range(line.from));
            }
          }
          return false; // Let syntax highlighter handle inner tokens without markdown decoration interference
        }

        // 4. Tables (viewport-bounded styling — safe even for 10,000-row tables!)
        if (name === "Table") {
          const startLine = Math.max(
            doc.lineAt(node.from).number,
            doc.lineAt(visFrom).number
          );
          const endLine = Math.min(
            doc.lineAt(node.to).number,
            doc.lineAt(visTo).number
          );
          const firstLineNo = doc.lineAt(node.from).number;
          for (let ln = startLine; ln <= endLine; ln++) {
            const line = doc.line(ln);
            if (ln === firstLineNo) {
              ranges.push(tableHeaderLineDeco.range(line.from));
            } else if (ln === firstLineNo + 1) {
              ranges.push(tableDelimLineDeco.range(line.from));
            } else {
              ranges.push(tableLineDeco.range(line.from));
            }
          }
          return;
        }

        // 5. Horizontal Rule
        if (name === "HorizontalRule") {
          const line = doc.lineAt(node.from);
          if (!isLineTouchedBySelection(state, line.from, line.to)) {
            if (doc.lineAt(node.from).number === doc.lineAt(node.to).number) {
              ranges.push(
                Decoration.replace({ widget: new HrWidget() }).range(
                  node.from,
                  node.to
                )
              );
            }
          }
          return;
        }

        // 6. Task List Checkbox
        if (name === "TaskMarker") {
          const text = doc.sliceString(node.from, node.to);
          if (text.length === 3 && (text === "[ ]" || text === "[x]" || text === "[X]")) {
            const checked = text !== "[ ]";
            ranges.push(
              Decoration.replace({
                widget: new CheckboxWidget(checked, node.from),
              }).range(node.from, node.to)
            );
          }
          return;
        }

        // 7. Unordered List Bullet
        if (name === "ListMark") {
          const markText = doc.sliceString(node.from, node.to);
          if (markText === "-" || markText === "*" || markText === "+") {
            const line = doc.lineAt(node.from);
            // If it's a task list item (`- [ ]`), hide the dash cleanly
            const after = doc.sliceString(node.to, Math.min(line.to, node.to + 4));
            if (/^\s\[[ xX]\]/.test(after)) {
              if (!isRangeTouchedBySelection(state, node.from, node.to + 1)) {
                addSingleLineHide(node.from, Math.min(line.to, node.to + 1));
              }
            } else if (!isRangeTouchedBySelection(state, node.from, node.to)) {
              ranges.push(
                Decoration.replace({ widget: new BulletWidget() }).range(
                  node.from,
                  node.to
                )
              );
            }
          }
          return;
        }

        // 8. Inline Styles: Bold, Italic, Strikethrough, InlineCode
        if (name === "StrongEmphasis") {
          ranges.push(strongMark.range(node.from, node.to));
          if (!isRangeTouchedBySelection(state, node.from, node.to)) {
            for (const m of node.node.getChildren("EmphasisMark")) {
              addSingleLineHide(m.from, m.to);
            }
          }
          return;
        }

        if (name === "Emphasis") {
          ranges.push(emMark.range(node.from, node.to));
          if (!isRangeTouchedBySelection(state, node.from, node.to)) {
            for (const m of node.node.getChildren("EmphasisMark")) {
              addSingleLineHide(m.from, m.to);
            }
          }
          return;
        }

        if (name === "Strikethrough") {
          ranges.push(strikeMark.range(node.from, node.to));
          if (!isRangeTouchedBySelection(state, node.from, node.to)) {
            for (const m of node.node.getChildren("StrikethroughMark")) {
              addSingleLineHide(m.from, m.to);
            }
          }
          return;
        }

        if (name === "InlineCode") {
          ranges.push(inlineCodeMark.range(node.from, node.to));
          if (!isRangeTouchedBySelection(state, node.from, node.to)) {
            for (const m of node.node.getChildren("CodeMark")) {
              addSingleLineHide(m.from, m.to);
            }
          }
          return;
        }

        // 9. Links `[text](url)`
        if (name === "Link") {
          const urlNode = node.node.getChild("URL");
          const url = urlNode ? doc.sliceString(urlNode.from, urlNode.to) : "";
          const marks = node.node.getChildren("LinkMark");
          if (marks.length >= 2) {
            const labelFrom = marks[0].to;
            const labelTo = marks[1].from;
            if (labelFrom < labelTo) {
              ranges.push(
                Decoration.mark({
                  class: "hm-link",
                  attributes: {
                    "data-href": url,
                    title: url ? `按住 Ctrl 点击打开: ${url}` : "",
                  },
                }).range(labelFrom, labelTo)
              );
            }
            if (!isRangeTouchedBySelection(state, node.from, node.to)) {
              addSingleLineHide(node.from, labelFrom);
              addSingleLineHide(labelTo, node.to);
            }
          }
          return;
        }

        // 10. Images `![alt](url)`
        if (name === "Image") {
          const urlNode = node.node.getChild("URL");
          if (!urlNode) return;
          const rawUrl = doc.sliceString(urlNode.from, urlNode.to).trim();
          const line = doc.lineAt(node.from);
          if (!isLineTouchedBySelection(state, line.from, line.to)) {
            const rawText = doc.sliceString(node.from, node.to);
            const altMatch = rawText.match(/^!\[([^\]]*)\]/);
            const alt = altMatch ? altMatch[1] : "";
            const resolved = resolveLocalImageSrc(rawUrl, getParentDir());
            if (resolved && doc.lineAt(node.from).number === doc.lineAt(node.to).number) {
              ranges.push(
                Decoration.replace({
                  widget: new ImagePreviewWidget(resolved, alt),
                }).range(node.from, node.to)
              );
            }
          }
          return;
        }
      },
    });
  }

  return Decoration.set(ranges, true);
}

export function createLivePreviewExtension(getParentDir: () => string) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildLiveDecorations(view, getParentDir);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = buildLiveDecorations(update.view, getParentDir);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );

  const clickHandler = EditorView.domEventHandlers({
    click(event) {
      const target = event.target as HTMLElement | null;
      const linkEl = target?.closest?.(".hm-link") as HTMLElement | null;
      if (linkEl && (event.ctrlKey || event.metaKey)) {
        const href = linkEl.getAttribute("data-href");
        if (href && /^https?:\/\//i.test(href)) {
          event.preventDefault();
          openExternalUrl(href).catch(() => {});
          return true;
        }
      }
      return false;
    },
  });

  return [plugin, clickHandler];
}
