import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import type { ThemeMode } from "../types";

const lightHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: "700", color: "#0f172a" },
  { tag: tags.heading2, fontWeight: "700", color: "#0f172a" },
  { tag: tags.heading3, fontWeight: "600", color: "#1e293b" },
  { tag: tags.heading4, fontWeight: "600", color: "#334155" },
  { tag: tags.heading5, fontWeight: "600", color: "#475569" },
  { tag: tags.heading6, fontWeight: "600", color: "#64748b" },
  { tag: tags.strong, fontWeight: "700", color: "#0f172a" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "#94a3b8" },
  { tag: tags.link, color: "#0284c7" },
  { tag: tags.url, color: "#64748b" },
  { tag: tags.processingInstruction, color: "#94a3b8" },
  { tag: tags.monospace, fontFamily: "var(--font-mono)", color: "#be123c" },
  { tag: tags.keyword, color: "#7c3aed", fontWeight: "500" },
  { tag: tags.string, color: "#059669" },
  { tag: tags.number, color: "#d97706" },
  { tag: tags.comment, color: "#94a3b8", fontStyle: "italic" },
  { tag: tags.variableName, color: "#0f172a" },
  { tag: tags.function(tags.variableName), color: "#0284c7" },
  { tag: tags.typeName, color: "#0d9488" },
  { tag: tags.operator, color: "#475569" },
  { tag: tags.punctuation, color: "#64748b" },
  { tag: tags.quote, color: "#475569" },
]);

const darkHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: "700", color: "#f8fafc" },
  { tag: tags.heading2, fontWeight: "700", color: "#f1f5f9" },
  { tag: tags.heading3, fontWeight: "600", color: "#e2e8f0" },
  { tag: tags.heading4, fontWeight: "600", color: "#cbd5e1" },
  { tag: tags.heading5, fontWeight: "600", color: "#94a3b8" },
  { tag: tags.heading6, fontWeight: "600", color: "#94a3b8" },
  { tag: tags.strong, fontWeight: "700", color: "#f8fafc" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "#64748b" },
  { tag: tags.link, color: "#38bdf8" },
  { tag: tags.url, color: "#64748b" },
  { tag: tags.processingInstruction, color: "#64748b" },
  { tag: tags.monospace, fontFamily: "var(--font-mono)", color: "#fb7185" },
  { tag: tags.keyword, color: "#c084fc", fontWeight: "500" },
  { tag: tags.string, color: "#34d399" },
  { tag: tags.number, color: "#fbbf24" },
  { tag: tags.comment, color: "#64748b", fontStyle: "italic" },
  { tag: tags.variableName, color: "#e2e8f0" },
  { tag: tags.function(tags.variableName), color: "#38bdf8" },
  { tag: tags.typeName, color: "#2dd4bf" },
  { tag: tags.operator, color: "#94a3b8" },
  { tag: tags.punctuation, color: "#94a3b8" },
  { tag: tags.quote, color: "#94a3b8" },
]);

export function createEditorTheme(
  themeMode: ThemeMode,
  isSourceMode: boolean,
  fontSize: number
) {
  const isDark = themeMode === "dark";

  const baseTheme = EditorView.theme(
    {
      "&": {
        height: "100%",
        backgroundColor: "var(--bg-editor)",
        color: "var(--text-primary)",
        fontSize: `${fontSize}px`,
        fontFamily: isSourceMode ? "var(--font-mono)" : "var(--font-sans)",
      },
      ".cm-scroller": {
        overflow: "auto",
        fontFamily: "inherit",
        lineHeight: isSourceMode ? "1.65" : "1.82",
      },
      ".cm-content": {
        maxWidth: isSourceMode ? "100%" : "860px",
        margin: isSourceMode ? "0" : "0 auto",
        padding: isSourceMode ? "20px 28px 120px" : "36px 56px 160px",
        caretColor: "var(--accent)",
      },
      ".cm-line": {
        padding: "1px 4px",
      },
      ".cm-gutters": {
        backgroundColor: "var(--bg-editor)",
        color: "var(--text-muted)",
        borderRight: "1px solid var(--border-subtle)",
        paddingRight: "6px",
        fontSize: "12px",
        fontFamily: "var(--font-mono)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "transparent",
        color: "var(--text-secondary)",
      },
      ".cm-activeLine": {
        backgroundColor: isSourceMode
          ? "var(--active-line-source)"
          : "transparent",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: "var(--accent)",
        borderLeftWidth: "2px",
      },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        {
          backgroundColor: "var(--selection-bg)",
        },
      ".cm-searchMatch": {
        backgroundColor: "var(--search-match-bg)",
        borderRadius: "2px",
      },
      ".cm-searchMatch.cm-searchMatch-selected": {
        backgroundColor: "var(--search-match-active)",
        outline: "1px solid var(--accent)",
      },
      "&.cm-focused": {
        outline: "none",
      },
    },
    { dark: isDark }
  );

  return [
    baseTheme,
    syntaxHighlighting(isDark ? darkHighlight : lightHighlight),
  ];
}
