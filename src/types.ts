export type ViewMode = "live" | "source" | "split" | "reading";

export type ThemeMode = "light" | "dark";

export interface HeadingItem {
  line: number; // 1-based
  level: number; // 1..6
  text: string;
}

export interface FilePayload {
  path: string;
  name: string;
  parentDir: string;
  content: string;
  sizeBytes: number;
  lineCount: number;
  charCount: number;
  encoding: string;
  lineEnding: string;
  readMs: number;
  headings: HeadingItem[];
}

export interface SaveResult {
  sizeBytes: number;
  writeMs: number;
}

export interface DirEntryItem {
  path: string;
  name: string;
  isDir: boolean;
  sizeBytes: number;
  extension: string;
}

export interface LaunchTarget {
  path: string;
  isDir: boolean;
}

export interface OpenTab {
  id: string;
  path: string | null; // null for untitled document
  name: string;
  parentDir: string;
  content: string;
  savedContent: string;
  dirty: boolean;
  sizeBytes: number;
  lineCount: number;
  charCount: number;
  encoding: string;
  lineEnding: string;
  readMs: number;
  renderMs: number;
  headings: HeadingItem[];
  scrollLine: number;
}
