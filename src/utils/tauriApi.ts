import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import type { DirEntryItem, FilePayload, LaunchTarget, SaveResult } from "../types";

export const isTauriEnv = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function readMarkdownFile(path: string): Promise<FilePayload> {
  return invoke<FilePayload>("read_markdown_file", { path });
}

export async function writeMarkdownFile(
  path: string,
  content: string,
  lineEnding?: string
): Promise<SaveResult> {
  return invoke<SaveResult>("write_markdown_file", {
    path,
    content,
    lineEnding: lineEnding ?? "LF",
  });
}

export async function listDirectory(
  path: string,
  showAll = false
): Promise<DirEntryItem[]> {
  return invoke<DirEntryItem[]>("list_directory", { path, showAll });
}

export async function createMarkdownFile(
  dir: string,
  name: string
): Promise<string> {
  return invoke<string>("create_markdown_file", { dir, name });
}

export interface SavedImageResult {
  relativePath: string;
  absolutePath: string;
  fileName: string;
  sizeBytes: number;
  isTemp: boolean;
}

export async function savePastedImage(
  parentDir: string,
  bytes: Uint8Array,
  ext: string
): Promise<SavedImageResult> {
  return invoke<SavedImageResult>("save_pasted_image", {
    parentDir,
    data: Array.from(bytes),
    ext,
  });
}

export async function copyImageToAssets(
  sourcePath: string,
  parentDir: string
): Promise<SavedImageResult> {
  return invoke<SavedImageResult>("copy_image_to_assets", {
    sourcePath,
    parentDir,
  });
}

export function isImageFilePath(filePath: string): boolean {
  return /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(filePath.trim());
}

export async function getLaunchArgs(): Promise<LaunchTarget | null> {
  if (!isTauriEnv()) return null;
  return invoke<LaunchTarget | null>("get_launch_args");
}

export async function pickMarkdownFile(): Promise<string | null> {
  const result = await open({
    multiple: false,
    directory: false,
    title: "打开 Markdown 文件",
    filters: [
      {
        name: "Markdown / 文本文件",
        extensions: ["md", "markdown", "mdown", "mkd", "mdx", "txt"],
      },
      { name: "所有文件", extensions: ["*"] },
    ],
  });
  return typeof result === "string" ? result : null;
}

export async function pickFolder(): Promise<string | null> {
  const result = await open({
    multiple: false,
    directory: true,
    title: "打开文件夹",
  });
  return typeof result === "string" ? result : null;
}

export async function pickSaveFile(defaultName?: string): Promise<string | null> {
  const result = await save({
    title: "另存为 Markdown 文件",
    defaultPath: defaultName || "未命名.md",
    filters: [
      { name: "Markdown 文件", extensions: ["md"] },
      { name: "所有文件", extensions: ["*"] },
    ],
  });
  return typeof result === "string" ? result : null;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriEnv()) {
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export async function revealInExplorer(path: string): Promise<void> {
  if (isTauriEnv()) {
    await revealItemInDir(path);
  }
}

export function resolveLocalImageSrc(
  rawUrl: string,
  parentDir: string
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^data:/i.test(trimmed) ||
    /^asset:/i.test(trimmed)
  ) {
    return trimmed;
  }
  if (!isTauriEnv()) return trimmed;

  // Handle Windows absolute path (e.g. C:\foo\bar.png or C:/foo/bar.png)
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\")) {
    return convertFileSrc(trimmed);
  }
  if (!parentDir) return trimmed;

  // Resolve relative path against parentDir
  const normalizedBase = parentDir.replace(/[\\/]+$/, "");
  const cleanRel = trimmed.replace(/^\.[\\/]/, "").replace(/\//g, "\\");
  const joined = `${normalizedBase}\\${cleanRel}`;
  return convertFileSrc(joined);
}
