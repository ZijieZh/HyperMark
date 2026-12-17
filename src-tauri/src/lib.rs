use encoding_rs::{GB18030, UTF_16BE, UTF_16LE};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, LogicalSize, Manager, Size};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HeadingItem {
    pub line: usize, // 1-based line number
    pub level: u8,   // 1..=6
    pub text: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePayload {
    pub path: String,
    pub name: String,
    pub parent_dir: String,
    pub content: String,
    pub size_bytes: u64,
    pub line_count: usize,
    pub char_count: usize,
    pub encoding: String,
    pub line_ending: String,
    pub read_ms: f64,
    pub headings: Vec<HeadingItem>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub size_bytes: u64,
    pub write_ms: f64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryItem {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub extension: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LaunchTarget {
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedImageResult {
    pub relative_path: String,
    pub absolute_path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub is_temp: bool,
}

/// Fast single-pass heading extractor in Rust (~2ms for 10MB file).
/// Respects fenced code blocks (``` or ~~~) so comments inside code blocks are ignored.
fn extract_headings_fast(text: &str) -> Vec<HeadingItem> {
    let mut headings = Vec::with_capacity(256);
    let mut in_fence = false;
    let mut fence_char: u8 = 0;
    let mut fence_len: usize = 0;

    for (idx, raw_line) in text.split('\n').enumerate() {
        let bytes = raw_line.as_bytes();
        // Count up to 3 leading spaces
        let mut i = 0;
        while i < bytes.len() && i < 3 && bytes[i] == b' ' {
            i += 1;
        }
        if i >= bytes.len() {
            continue;
        }

        let b = bytes[i];
        // Check fenced code block open/close
        if b == b'`' || b == b'~' {
            let mut count = 0;
            while i + count < bytes.len() && bytes[i + count] == b {
                count += 1;
            }
            if count >= 3 {
                if !in_fence {
                    in_fence = true;
                    fence_char = b;
                    fence_len = count;
                } else if b == fence_char && count >= fence_len {
                    // Closing fence must have only trailing spaces
                    let rest = &bytes[i + count..];
                    if rest.iter().all(|&c| c == b' ' || c == b'\t' || c == b'\r') {
                        in_fence = false;
                    }
                }
                continue;
            }
        }

        if in_fence {
            continue;
        }

        // ATX Heading: 1..=6 '#' followed by space or tab or EOL
        if b == b'#' {
            let mut hashes = 0;
            while i + hashes < bytes.len() && hashes < 7 && bytes[i + hashes] == b'#' {
                hashes += 1;
            }
            if (1..=6).contains(&hashes) {
                let after = i + hashes;
                if after == bytes.len() || bytes[after] == b' ' || bytes[after] == b'\t' {
                    let title = raw_line[after..].trim().trim_end_matches('#').trim();
                    if !title.is_empty() {
                        headings.push(HeadingItem {
                            line: idx + 1,
                            level: hashes as u8,
                            text: title.to_string(),
                        });
                    }
                }
            }
        }
    }

    headings
}

fn decode_bytes(raw: Vec<u8>) -> (String, String) {
    // Check BOM first
    if raw.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let s = String::from_utf8_lossy(&raw[3..]).into_owned();
        return (s, "UTF-8 BOM".to_string());
    }
    if raw.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, _) = UTF_16LE.decode(&raw[2..]);
        return (cow.into_owned(), "UTF-16 LE".to_string());
    }
    if raw.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, _) = UTF_16BE.decode(&raw[2..]);
        return (cow.into_owned(), "UTF-16 BE".to_string());
    }

    // Zero-copy UTF-8 fast path
    match String::from_utf8(raw) {
        Ok(s) => (s, "UTF-8".to_string()),
        Err(e) => {
            let bytes = e.into_bytes();
            let (cow, _, had_errors) = GB18030.decode(&bytes);
            if !had_errors {
                (cow.into_owned(), "GB18030".to_string())
            } else {
                (String::from_utf8_lossy(&bytes).into_owned(), "UTF-8 (lossy)".to_string())
            }
        }
    }
}

#[tauri::command]
fn read_markdown_file(path: String) -> Result<FilePayload, String> {
    let start = Instant::now();
    let p = PathBuf::from(&path);
    let meta = fs::metadata(&p).map_err(|e| format!("无法读取文件信息: {e}"))?;
    let size_bytes = meta.len();

    let raw = fs::read(&p).map_err(|e| format!("无法读取文件: {e}"))?;
    let (decoded, encoding) = decode_bytes(raw);

    let has_crlf = decoded.as_bytes().windows(2).any(|w| w == b"\r\n");
    let line_ending = if has_crlf { "CRLF" } else { "LF" }.to_string();

    // Normalize line endings internally to \n for CodeMirror 6 speed & consistency
    let content = if has_crlf {
        decoded.replace("\r\n", "\n")
    } else if decoded.contains('\r') {
        decoded.replace('\r', "\n")
    } else {
        decoded
    };

    let line_count = content.as_bytes().iter().filter(|&&b| b == b'\n').count() + 1;
    let char_count = content.chars().count();
    let headings = extract_headings_fast(&content);

    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());
    let parent_dir = p
        .parent()
        .map(|d| d.to_string_lossy().into_owned())
        .unwrap_or_default();

    let read_ms = start.elapsed().as_secs_f64() * 1000.0;

    Ok(FilePayload {
        path,
        name,
        parent_dir,
        content,
        size_bytes,
        line_count,
        char_count,
        encoding,
        line_ending,
        read_ms,
        headings,
    })
}

#[tauri::command]
fn write_markdown_file(
    path: String,
    content: String,
    line_ending: Option<String>,
) -> Result<SaveResult, String> {
    let start = Instant::now();
    let p = PathBuf::from(&path);

    let output = match line_ending.as_deref() {
        Some("CRLF") => content.replace('\n', "\r\n"),
        _ => content,
    };
    let bytes = output.as_bytes();

    // Atomic save via sibling temp file + rename
    if let Some(parent) = p.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("无法创建父目录: {e}"))?;
        }
        let tmp_name = format!(
            ".{}.hypermark.tmp",
            p.file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "doc".to_string())
        );
        let tmp_path = parent.join(tmp_name);
        if fs::write(&tmp_path, bytes).is_ok() {
            if fs::rename(&tmp_path, &p).is_ok() {
                return Ok(SaveResult {
                    size_bytes: bytes.len() as u64,
                    write_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
            let _ = fs::remove_file(&tmp_path);
        }
    }

    // Fallback direct write (e.g., Windows file lock edge cases)
    fs::write(&p, bytes).map_err(|e| format!("保存文件失败: {e}"))?;

    Ok(SaveResult {
        size_bytes: bytes.len() as u64,
        write_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

fn is_ignored_dir(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | "node_modules"
            | "target"
            | ".venv"
            | "__pycache__"
            | ".idea"
            | ".vs"
            | "$RECYCLE.BIN"
            | "System Volume Information"
    )
}

fn is_markdown_ext(ext: &str) -> bool {
    matches!(
        ext,
        "md" | "markdown" | "mdown" | "mkd" | "mdx" | "txt" | "rmd"
    )
}

#[tauri::command]
fn list_directory(path: String, show_all: bool) -> Result<Vec<DirEntryItem>, String> {
    let dir_path = Path::new(&path);
    let read_dir = fs::read_dir(dir_path).map_err(|e| format!("无法读取目录: {e}"))?;

    let mut items = Vec::new();
    for entry in read_dir.flatten() {
        let entry_path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') && name != ".claude" {
            if !show_all {
                continue;
            }
        }

        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let is_dir = meta.is_dir();

        if is_dir && is_ignored_dir(&name) && !show_all {
            continue;
        }

        let extension = if is_dir {
            String::new()
        } else {
            entry_path
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default()
        };

        if !is_dir && !show_all && !is_markdown_ext(&extension) {
            continue;
        }

        items.push(DirEntryItem {
            path: entry_path.to_string_lossy().into_owned(),
            name,
            is_dir,
            size_bytes: if is_dir { 0 } else { meta.len() },
            extension,
        });
    }

    items.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(items)
}

#[tauri::command]
fn create_markdown_file(dir: String, name: String) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("文件名不能为空".to_string());
    }
    let final_name = if trimmed.contains('.') {
        trimmed.to_string()
    } else {
        format!("{trimmed}.md")
    };
    let full_path = Path::new(&dir).join(&final_name);
    if full_path.exists() {
        return Err("文件已存在".to_string());
    }
    let title = final_name.trim_end_matches(".md");
    let initial = format!("# {title}\n\n");
    fs::write(&full_path, initial.as_bytes()).map_err(|e| format!("创建文件失败: {e}"))?;
    Ok(full_path.to_string_lossy().into_owned())
}

fn resolve_arg_target(arg: &str, cwd: Option<&str>) -> Option<LaunchTarget> {
    if arg.starts_with('-') || arg.trim().is_empty() {
        return None;
    }
    let raw_path = PathBuf::from(arg);
    let candidate = if raw_path.is_absolute() {
        raw_path
    } else if let Some(base) = cwd {
        PathBuf::from(base).join(raw_path)
    } else {
        raw_path
    };

    if !candidate.exists() {
        return None;
    }
    let abs = fs::canonicalize(&candidate).unwrap_or(candidate);
    let is_dir = abs.is_dir();
    let clean = abs
        .to_string_lossy()
        .strip_prefix(r"\\?\")
        .map(|s| s.to_string())
        .unwrap_or_else(|| abs.to_string_lossy().into_owned());
    Some(LaunchTarget {
        path: clean,
        is_dir,
    })
}

#[tauri::command]
fn get_launch_args() -> Option<LaunchTarget> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    for arg in args {
        if let Some(target) = resolve_arg_target(&arg, None) {
            return Some(target);
        }
    }
    None
}

fn sanitize_image_ext(ext: &str) -> &'static str {
    match ext.trim().trim_start_matches('.').to_lowercase().as_str() {
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "bmp" => "bmp",
        "svg" => "svg",
        _ => "png",
    }
}

fn make_timestamp_filename(prefix: &str, ext: &str) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{prefix}-{millis}.{ext}")
}

#[tauri::command]
fn save_pasted_image(
    parent_dir: String,
    data: Vec<u8>,
    ext: String,
) -> Result<SavedImageResult, String> {
    if data.is_empty() {
        return Err("剪贴板图片数据为空".to_string());
    }

    let safe_ext = sanitize_image_ext(&ext);
    let file_name = make_timestamp_filename("img", safe_ext);
    let trimmed_parent = parent_dir.trim();
    let is_temp = trimmed_parent.is_empty();

    let target_dir = if is_temp {
        std::env::temp_dir().join("hypermark-assets")
    } else {
        PathBuf::from(trimmed_parent).join("assets")
    };

    fs::create_dir_all(&target_dir).map_err(|e| format!("无法创建图片目录: {e}"))?;
    let target_path = target_dir.join(&file_name);
    fs::write(&target_path, &data).map_err(|e| format!("保存图片失败: {e}"))?;

    let abs_str = target_path.to_string_lossy().into_owned();
    let relative_path = if is_temp {
        abs_str.replace('\\', "/")
    } else {
        format!("assets/{file_name}")
    };

    Ok(SavedImageResult {
        relative_path,
        absolute_path: abs_str,
        file_name,
        size_bytes: data.len() as u64,
        is_temp,
    })
}

#[tauri::command]
fn copy_image_to_assets(
    source_path: String,
    parent_dir: String,
) -> Result<SavedImageResult, String> {
    let src = PathBuf::from(&source_path);
    if !src.exists() || !src.is_file() {
        return Err("源图片文件不存在".to_string());
    }

    let raw_ext = src
        .extension()
        .map(|e| e.to_string_lossy().into_owned())
        .unwrap_or_else(|| "png".to_string());
    let safe_ext = sanitize_image_ext(&raw_ext);
    let trimmed_parent = parent_dir.trim();
    let is_temp = trimmed_parent.is_empty();

    let target_dir = if is_temp {
        std::env::temp_dir().join("hypermark-assets")
    } else {
        PathBuf::from(trimmed_parent).join("assets")
    };
    fs::create_dir_all(&target_dir).map_err(|e| format!("无法创建图片目录: {e}"))?;

    let stem = src
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "img".to_string());
    let clean_stem: String = stem
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || (c as u32) >= 0x4E00 {
                c
            } else {
                '_'
            }
        })
        .collect();
    let base_stem = if clean_stem.is_empty() {
        "img".to_string()
    } else {
        clean_stem
    };

    let mut candidate_name = format!("{base_stem}.{safe_ext}");
    let mut target_path = target_dir.join(&candidate_name);
    if target_path.exists() {
        candidate_name = make_timestamp_filename(&base_stem, safe_ext);
        target_path = target_dir.join(&candidate_name);
    }

    fs::copy(&src, &target_path).map_err(|e| format!("复制图片失败: {e}"))?;
    let size_bytes = fs::metadata(&target_path).map(|m| m.len()).unwrap_or(0);
    let abs_str = target_path.to_string_lossy().into_owned();
    let relative_path = if is_temp {
        abs_str.replace('\\', "/")
    } else {
        format!("assets/{candidate_name}")
    };

    Ok(SavedImageResult {
        relative_path,
        absolute_path: abs_str,
        file_name: candidate_name,
        size_bytes,
        is_temp,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            // Forward any file/folder args from the second launch into the existing window as new tabs
            for arg in args.iter().skip(1) {
                if let Some(target) = resolve_arg_target(arg, Some(&cwd)) {
                    let _ = app.emit("single-instance-open", target);
                }
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                if let Ok(Some(monitor)) = window.current_monitor() {
                    let scale = monitor.scale_factor();
                    let phys = monitor.size();
                    let screen_w = phys.width as f64 / scale;
                    let screen_h = phys.height as f64 / scale;

                    // Keep window comfortably inside current monitor (<= 82% of logical screen, capped at 1180x760)
                    let target_w = (screen_w * 0.82).min(1180.0).max(760.0);
                    let target_h = (screen_h * 0.82).min(760.0).max(520.0);
                    let _ = window.set_size(Size::Logical(LogicalSize::new(target_w, target_h)));
                    let _ = window.center();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_markdown_file,
            write_markdown_file,
            list_directory,
            create_markdown_file,
            get_launch_args,
            save_pasted_image,
            copy_image_to_assets,
        ])
        .run(tauri::generate_context!())
        .expect("error while running HyperMark");
}
