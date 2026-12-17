import React, { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import { EditorState, Compartment } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  drawSelection,
  dropCursor,
  rectangularSelection,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  indentOnInput,
} from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  search,
  SearchQuery,
  setSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  SearchCursor,
  RegExpCursor,
} from "@codemirror/search";
import { createLivePreviewExtension } from "../editor/livePreviewPlugin";
import { createEditorTheme } from "../editor/editorTheme";
import { extractHeadingsFromDoc } from "../utils/markdownUtils";
import type { HeadingItem, ThemeMode, ViewMode } from "../types";

export interface SearchOptions {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
  replace: string;
}

export interface SearchStats {
  total: number;
  capped: boolean;
  current: number;
}

export interface MarkdownEditorHandle {
  scrollToLine: (lineNo: number) => void;
  focus: () => void;
  getContent: () => string;
  applySearch: (opts: SearchOptions) => SearchStats;
  clearSearch: () => void;
  findNextMatch: () => void;
  findPrevMatch: () => void;
  replaceCurrent: () => void;
  replaceAllMatches: () => void;
  insertWrap: (prefix: string, suffix?: string) => void;
  insertLinePrefix: (prefix: string) => void;
  insertTextAtCursor: (text: string) => void;
}

interface MarkdownEditorProps {
  docKey: string;
  initialContent: string;
  parentDir: string;
  viewMode: ViewMode;
  theme: ThemeMode;
  fontSize: number;
  showLineNumbers: boolean;
  onDocMetaChange: (docKey: string, lineCount: number, charCount: number) => void;
  onSyncContent?: (docKey: string, content: string) => void;
  onHeadingsChange: (docKey: string, headings: HeadingItem[]) => void;
  onCursorChange: (line: number, col: number) => void;
  onScrollLineChange?: (topLine: number) => void;
  onOpenSearch?: (withReplace: boolean) => void;
  onSaveShortcut?: () => void;
  onMountMeasured?: (docKey: string, ms: number) => void;
  onPasteImage?: (bytes: Uint8Array, ext: string) => void;
}

const MAX_MATCH_COUNT = 10000;

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor(props, ref) {
    const {
      docKey,
      initialContent,
      parentDir,
      viewMode,
      theme,
      fontSize,
      showLineNumbers,
      onDocMetaChange,
      onSyncContent,
      onHeadingsChange,
      onCursorChange,
      onScrollLineChange,
      onOpenSearch,
      onSaveShortcut,
      onMountMeasured,
      onPasteImage,
    } = props;

    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const parentDirRef = useRef(parentDir);
    parentDirRef.current = parentDir;

    const callbacksRef = useRef({
      onDocMetaChange,
      onSyncContent,
      onHeadingsChange,
      onCursorChange,
      onScrollLineChange,
      onOpenSearch,
      onSaveShortcut,
      onMountMeasured,
      onPasteImage,
    });
    callbacksRef.current = {
      onDocMetaChange,
      onSyncContent,
      onHeadingsChange,
      onCursorChange,
      onScrollLineChange,
      onOpenSearch,
      onSaveShortcut,
      onMountMeasured,
      onPasteImage,
    };

    const themeCompartment = useRef(new Compartment()).current;
    const modeCompartment = useRef(new Compartment()).current;
    const gutterCompartment = useRef(new Compartment()).current;
    const headingTimerRef = useRef<number | null>(null);
    const syncTimerRef = useRef<number | null>(null);
    const scrollRafRef = useRef<number | null>(null);
    const viewModeRef = useRef(viewMode);
    viewModeRef.current = viewMode;

    const isLive = viewMode === "live";
    const isSource = viewMode === "source" || viewMode === "split";

    // Create / recreate EditorView ONLY when switching documents (docKey changes)
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const t0 = performance.now();

      const customKeymap = keymap.of([
        {
          key: "Mod-f",
          preventDefault: true,
          run: () => {
            callbacksRef.current.onOpenSearch?.(false);
            return true;
          },
        },
        {
          key: "Mod-h",
          preventDefault: true,
          run: () => {
            callbacksRef.current.onOpenSearch?.(true);
            return true;
          },
        },
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            callbacksRef.current.onSaveShortcut?.();
            return true;
          },
        },
      ]);

      const state = EditorState.create({
        doc: initialContent,
        extensions: [
          history(),
          drawSelection(),
          dropCursor(),
          rectangularSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          EditorView.lineWrapping,
          markdown({
            base: markdownLanguage,
            codeLanguages: languages,
          }),
          search({ top: false }),
          customKeymap,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          themeCompartment.of(createEditorTheme(theme, isSource, fontSize)),
          modeCompartment.of(
            isLive ? createLivePreviewExtension(() => parentDirRef.current) : []
          ),
          gutterCompartment.of(
            showLineNumbers || isSource ? lineNumbers() : []
          ),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const doc = update.state.doc;
              // O(1) metadata update only — NEVER serialize 10MB rope on every keystroke!
              callbacksRef.current.onDocMetaChange(docKey, doc.lines, doc.length);

              // Debounced outline rescan
              if (headingTimerRef.current !== null) {
                window.clearTimeout(headingTimerRef.current);
              }
              const headingDelay = doc.lines > 20000 ? 500 : 180;
              headingTimerRef.current = window.setTimeout(() => {
                if (!viewRef.current) return;
                const headings = extractHeadingsFromDoc(viewRef.current.state.doc);
                callbacksRef.current.onHeadingsChange(docKey, headings);
              }, headingDelay);

              // Only serialize content asynchronously in Split mode for live right-pane preview
              if (viewModeRef.current === "split") {
                if (syncTimerRef.current !== null) {
                  window.clearTimeout(syncTimerRef.current);
                }
                const syncDelay = doc.length > 1_000_000 ? 600 : 220;
                syncTimerRef.current = window.setTimeout(() => {
                  if (!viewRef.current) return;
                  callbacksRef.current.onSyncContent?.(
                    docKey,
                    viewRef.current.state.doc.toString()
                  );
                }, syncDelay);
              }
            }

            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              callbacksRef.current.onCursorChange(
                line.number,
                head - line.from + 1
              );
            }
          }),
          EditorView.domEventHandlers({
            paste(event) {
              const dt = event.clipboardData;
              if (!dt) return false;

              const imageFiles: File[] = [];
              if (dt.items) {
                for (let i = 0; i < dt.items.length; i++) {
                  const item = dt.items[i];
                  if (item.kind === "file" && item.type.startsWith("image/")) {
                    const f = item.getAsFile();
                    if (f) imageFiles.push(f);
                  }
                }
              }
              if (imageFiles.length === 0 && dt.files) {
                for (let i = 0; i < dt.files.length; i++) {
                  const f = dt.files[i];
                  if (f.type.startsWith("image/")) imageFiles.push(f);
                }
              }

              if (imageFiles.length === 0) return false;

              event.preventDefault();
              for (const file of imageFiles) {
                const mimeSub = (file.type.split("/")[1] || "png").toLowerCase();
                const ext =
                  mimeSub === "jpeg"
                    ? "jpg"
                    : mimeSub === "svg+xml"
                      ? "svg"
                      : mimeSub || "png";
                file
                  .arrayBuffer()
                  .then((buf) => {
                    callbacksRef.current.onPasteImage?.(
                      new Uint8Array(buf),
                      ext
                    );
                  })
                  .catch(() => {});
              }
              return true;
            },
            scroll(_e, view) {
              if (scrollRafRef.current !== null) return;
              scrollRafRef.current = window.requestAnimationFrame(() => {
                scrollRafRef.current = null;
                const rect = view.scrollDOM.getBoundingClientRect();
                const pos = view.posAtCoords({
                  x: rect.left + 40,
                  y: rect.top + 24,
                });
                if (pos !== null) {
                  const lineNo = view.state.doc.lineAt(pos).number;
                  callbacksRef.current.onScrollLineChange?.(lineNo);
                }
              });
            },
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: container,
      });
      viewRef.current = view;

      const mountMs = performance.now() - t0;
      callbacksRef.current.onMountMeasured?.(docKey, mountMs);

      return () => {
        if (headingTimerRef.current !== null) {
          window.clearTimeout(headingTimerRef.current);
          headingTimerRef.current = null;
        }
        if (syncTimerRef.current !== null) {
          window.clearTimeout(syncTimerRef.current);
          syncTimerRef.current = null;
        }
        if (scrollRafRef.current !== null) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = null;
        }
        // Flush latest editor buffer into its exact owning tab before unmounting
        callbacksRef.current.onSyncContent?.(docKey, view.state.doc.toString());
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [docKey]);

    // Dynamically reconfigure theme / fontSize / mode without destroying EditorView!
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: [
          themeCompartment.reconfigure(
            createEditorTheme(theme, isSource, fontSize)
          ),
          modeCompartment.reconfigure(
            isLive ? createLivePreviewExtension(() => parentDirRef.current) : []
          ),
          gutterCompartment.reconfigure(
            showLineNumbers || isSource ? lineNumbers() : []
          ),
        ],
      });
    }, [theme, isSource, isLive, fontSize, showLineNumbers, themeCompartment, modeCompartment, gutterCompartment]);

    useImperativeHandle(
      ref,
      () => ({
        scrollToLine(lineNo: number) {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.max(1, Math.min(lineNo, view.state.doc.lines));
          const line = view.state.doc.line(clamped);
          view.dispatch({
            selection: { anchor: line.from },
            effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 48 }),
          });
          view.focus();
        },
        focus() {
          viewRef.current?.focus();
        },
        getContent() {
          return viewRef.current?.state.doc.toString() ?? "";
        },
        applySearch(opts: SearchOptions): SearchStats {
          const view = viewRef.current;
          if (!view) return { total: 0, capped: false, current: 0 };

          const queryObj = new SearchQuery({
            search: opts.query,
            caseSensitive: opts.caseSensitive,
            wholeWord: opts.wholeWord,
            regexp: opts.regexp,
            replace: opts.replace,
          });
          view.dispatch({ effects: setSearchQuery.of(queryObj) });

          if (!opts.query || !queryObj.valid) {
            return { total: 0, capped: false, current: 0 };
          }

          // Fast rope-native match count (capped at MAX_MATCH_COUNT for 0ms latency on 10MB docs)
          const doc = view.state.doc;
          const selFrom = view.state.selection.main.from;
          let total = 0;
          let current = 0;
          let capped = false;

          try {
            const cursor = opts.regexp
              ? new RegExpCursor(doc, opts.query, {
                  ignoreCase: !opts.caseSensitive,
                })
              : new SearchCursor(
                  doc,
                  opts.query,
                  0,
                  doc.length,
                  opts.caseSensitive ? undefined : (s) => s.toLowerCase()
                );

            while (!cursor.next().done) {
              const { from, to } = cursor.value;
              if (opts.wholeWord && !opts.regexp) {
                const before = from > 0 ? doc.sliceString(from - 1, from) : "";
                const after = to < doc.length ? doc.sliceString(to, to + 1) : "";
                if (/\w/.test(before) || /\w/.test(after)) continue;
              }
              total++;
              if (current === 0 && from >= selFrom) {
                current = total;
              }
              if (total >= MAX_MATCH_COUNT) {
                capped = true;
                break;
              }
            }
          } catch {
            return { total: 0, capped: false, current: 0 };
          }

          return { total, capped, current: current || (total > 0 ? 1 : 0) };
        },
        clearSearch() {
          const view = viewRef.current;
          if (!view) return;
          view.dispatch({
            effects: setSearchQuery.of(new SearchQuery({ search: "" })),
          });
        },
        findNextMatch() {
          const view = viewRef.current;
          if (view) findNext(view);
        },
        findPrevMatch() {
          const view = viewRef.current;
          if (view) findPrevious(view);
        },
        replaceCurrent() {
          const view = viewRef.current;
          if (view) replaceNext(view);
        },
        replaceAllMatches() {
          const view = viewRef.current;
          if (view) replaceAll(view);
        },
        insertWrap(prefix: string, suffix = prefix) {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          const selected = view.state.doc.sliceString(from, to) || "文本";
          view.dispatch({
            changes: { from, to, insert: `${prefix}${selected}${suffix}` },
            selection: {
              anchor: from + prefix.length,
              head: from + prefix.length + selected.length,
            },
          });
          view.focus();
        },
        insertLinePrefix(prefix: string) {
          const view = viewRef.current;
          if (!view) return;
          const line = view.state.doc.lineAt(view.state.selection.main.head);
          view.dispatch({
            changes: { from: line.from, to: line.from, insert: prefix },
            selection: { anchor: view.state.selection.main.head + prefix.length },
          });
          view.focus();
        },
        insertTextAtCursor(text: string) {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
          });
          view.focus();
        },
      }),
      []
    );

    return (
      <div
        ref={containerRef}
        className={`hm-editor-host ${isLive ? "hm-mode-live" : "hm-mode-source"}`}
      />
    );
  }
);
