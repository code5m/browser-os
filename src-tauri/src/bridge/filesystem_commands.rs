//! Workspace tree, file operations, bookmarks and image commands
//!
//! Physical module boundary extracted from the legacy bridge facade.
//! Public commands are re-exported by `bridge.rs`; Tauri registration and
//! frontend invoke names remain unchanged.

use crate::capabilities::workspace::safe_paths as safe_fs;
use super::*;

/// M1-2: 新增或更新一条收藏。同 URL 视为更新。
#[tauri::command]
pub fn add_bookmark(
    webview: tauri::Webview,
    app: AppHandle,
    url: String,
    title: String,
    category: String,
) -> Result<Bookmark, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "add_bookmark")?;
    crate::shared::native_legacy_policy::bound_text("add_bookmark", "url", &url)?;
    crate::shared::native_legacy_policy::bound_text("add_bookmark", "title", &title)?;
    crate::shared::native_legacy_policy::bound_text("add_bookmark", "category", &category)?;

    let bm = workspace::add_bookmark(&app, url.clone(), title.clone(), category.clone())?;
    workspace::log_audit(&app, "bookmark.add", format!("{} -> {}", url, bm.title));
    Ok(bm)
}

/// M1-2: 列出全部收藏，按 created_at 倒序。
#[tauri::command]
pub fn list_bookmarks(webview: tauri::Webview, app: AppHandle) -> Result<Vec<Bookmark>, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "list_bookmarks")?;
    let mut list = workspace::load_bookmarks(&app)?;
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(list)
}

/// M1-2: 按 id 删除收藏（幂等）。
#[tauri::command]
pub fn remove_bookmark(webview: tauri::Webview, app: AppHandle, id: String) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "remove_bookmark")?;
    crate::shared::native_legacy_policy::bound_text("remove_bookmark", "id", &id)?;

    workspace::remove_bookmark(&app, &id)?;
    workspace::log_audit(&app, "bookmark.remove", format!("id={}", id));
    Ok(())
}

/// 工作区目录树：按来源域名聚合成果，便于在本地成果浏览器里浏览
#[tauri::command]
pub fn browse_workspace(app: AppHandle) -> WorkspaceTree {
    let arts = workspace::load_artifacts(&app);
    let mut domains: std::collections::BTreeMap<String, Vec<Artifact>> =
        std::collections::BTreeMap::new();
    for a in arts {
        let host = url::Url::parse(&a.source_url)
            .ok()
            .and_then(|u| u.host_str().map(str::to_string))
            .unwrap_or_else(|| "未知来源".into());
        domains.entry(host).or_default().push(a);
    }
    let nodes = domains
        .into_iter()
        .map(|(host, items)| DomainNode {
            host,
            items: items
                .into_iter()
                .map(|a| DomainItem {
                    id: a.id.clone(),
                    title: a.title.clone(),
                    created_at: a.created_at,
                    tags: a.tags.clone(),
                })
                .collect(),
        })
        .collect();
    WorkspaceTree { nodes }
}

#[derive(serde::Serialize)]
pub struct WorkspaceTree {
    pub nodes: Vec<DomainNode>,
}

#[derive(serde::Serialize)]
pub struct DomainNode {
    pub host: String,
    pub items: Vec<DomainItem>,
}

#[derive(serde::Serialize)]
pub struct DomainItem {
    pub id: String,
    pub title: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub tags: Vec<String>,
}

// ====== 本地文件浏览器 ======

#[derive(serde::Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64, // bytes
}

// Explicit file clipboard operations are owned by Workspace. The operating
// system's clipboard is not a filesystem grant, nor a trusted cut/delete
// intent. Native handles revalidate every entry before exposing it to main.
fn validate_file_clipboard(paths: Vec<std::path::PathBuf>, roots: &[std::path::PathBuf]) -> Result<Vec<DirEntry>, String> {
    use std::{collections::HashSet, path::Component};
    if paths.is_empty() || paths.len() > 50 { return Err("FILE_CLIPBOARD_COUNT_LIMIT".into()); }
    let mut seen = HashSet::new();
    let mut total = 0usize;
    let mut entries = Vec::with_capacity(paths.len());
    for path in paths {
        let raw = path.to_str().ok_or("FILE_CLIPBOARD_PATH_INVALID")?;
        total = total.checked_add(raw.len()).ok_or("FILE_CLIPBOARD_PATH_INVALID")?;
        if raw.len() > 4096 || total > 64 * 1024 || raw.chars().any(char::is_control)
            || !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir))
        { return Err("FILE_CLIPBOARD_PATH_INVALID".into()); }
        let checked = crate::security_policy::check_path_within_roots(raw, roots)
            .map_err(safe_fs::policy_error)?;
        // Use the supplied path for native handle validation so that a link
        // cannot become an authorized file simply by canonicalization.
        let meta = safe_fs::entry_metadata(&path, roots)
            .map_err(|e| safe_fs::operation_error(e, "FILE_CLIPBOARD_ENTRY_DENIED"))?;
        if !meta.is_file() && !meta.is_dir() { return Err("FILE_CLIPBOARD_ENTRY_DENIED".into()); }
        let name = checked.file_name().and_then(|v| v.to_str()).ok_or("FILE_CLIPBOARD_PATH_INVALID")?;
        crate::security_policy::check_path_component(name).map_err(safe_fs::policy_error)?;
        let checked_text = checked.to_str().ok_or("FILE_CLIPBOARD_PATH_INVALID")?;
        if checked_text.len() > 4096 || checked_text.chars().any(char::is_control) {
            return Err("FILE_CLIPBOARD_PATH_INVALID".into());
        }
        if !seen.insert(checked.clone()) { return Err("FILE_CLIPBOARD_DUPLICATE".into()); }
        entries.push(DirEntry { name: name.to_owned(), path: checked_text.to_owned(),
            is_dir: meta.is_dir(), size: if meta.is_dir() { 0 } else { meta.len() } });
    }
    Ok(entries)
}

/// Explicit import of file-list paths into the workspace's COPY staging
/// flow. Never read file contents, grant roots, or interpret an external cut.
#[tauri::command]
pub async fn file_clipboard_read(app: AppHandle, webview: tauri::Webview) -> Result<Vec<DirEntry>, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "file_clipboard_read")?;
    safe_fs::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO.run(move || {
        let roots = workspace::allowed_roots(&app);
        validate_file_clipboard(crate::shared::clipboard::read_file_list()?, &roots)
    }).await
}

/// Explicit export of authorized paths in the native file-list format.
/// This replaces the OS clipboard, not the user's files. No cut flag.
#[tauri::command]
pub async fn file_clipboard_write(app: AppHandle, webview: tauri::Webview, paths: Vec<String>) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "file_clipboard_write")?;
    safe_fs::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO.run(move || {
        let roots = workspace::allowed_roots(&app);
        let entries = validate_file_clipboard(paths.into_iter().map(std::path::PathBuf::from).collect(), &roots)?;
        let paths: Vec<std::path::PathBuf> = entries.into_iter().map(|entry| entry.path.into()).collect();
        crate::shared::clipboard::write_file_list(&paths)
    }).await
}

#[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
mod file_clipboard_tests {
    use super::*;
    #[test]
    fn file_lists_are_bounded_and_do_not_grant_new_roots() {
        let base = std::env::temp_dir().join(format!("browseros-clipboard-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(base.join("allowed")).unwrap();
        let base = base.canonicalize().unwrap();
        let roots = [base.join("allowed")];
        let item = roots[0].join("data.bin");
        let outside = base.join("outside.bin");
        std::fs::write(&item, [1,2,3]).unwrap();
        std::fs::write(&outside, [4]).unwrap();
        let rows = validate_file_clipboard(vec![item.clone()], &roots).unwrap();
        assert_eq!(rows[0].name, "data.bin");
        assert_eq!(rows[0].size, 3);
        assert!(validate_file_clipboard(vec![item.clone(), outside], &roots).is_err());
        assert!(validate_file_clipboard(vec![item.clone(), item.clone()], &roots).is_err());
        assert!(validate_file_clipboard(vec![item.clone(); 51], &roots).is_err());
        assert!(validate_file_clipboard(vec![], &roots).is_err());
        assert!(validate_file_clipboard(vec![std::path::PathBuf::from("relative")], &roots).is_err());
        #[cfg(target_os = "linux")]
        {
            let link = roots[0].join("link");
            std::os::unix::fs::symlink(&item, &link).unwrap();
            assert!(validate_file_clipboard(vec![link], &roots).is_err());
        }
        std::fs::remove_dir_all(base).unwrap();
    }
}

// Project build plans accept only fixed native tool/goal combinations. The
// project itself may execute arbitrary build hooks: the main UI must show
// the exact command and obtain an explicit user decision before starting.
fn project_build_argv(root: &std::path::Path, roots: &[std::path::PathBuf], command: &str) -> Result<Vec<String>, String> {
    let regular = |name: &str| safe_fs::entry_metadata(&root.join(name), roots).is_ok_and(|m| m.is_file());
    let argv = match command {
        "cargo build" if regular("Cargo.toml") => vec![if cfg!(windows) {"cargo.exe"} else {"cargo"}, "build"],
        "go build ./..." if regular("go.mod") => vec![if cfg!(windows) {"go.exe"} else {"go"}, "build", "./..."],
        _ if !cfg!(windows) => {
            let (program, goal) = command.split_once(' ').ok_or("PROJECT_BUILD_COMMAND_DENIED")?;
            match (program, goal) {
                ("mvn" | "./mvnw", "package" | "test" | "clean" | "verify") if regular("pom.xml")
                    && (program == if regular("mvnw") {"./mvnw"} else {"mvn"}) => vec![program, goal],
                ("gradle" | "./gradlew", "build" | "test" | "tasks" | "clean")
                    if (regular("build.gradle") || regular("build.gradle.kts"))
                    && (program == if regular("gradlew") {"./gradlew"} else {"gradle"}) => vec![program, goal],
                ("npm", "run build" | "run test" | "run lint" | "run check") if regular("package.json") => {
                    let bytes = safe_fs::read_regular(&root.join("package.json"), roots, 1024*1024)
                        .map_err(|_| "PROJECT_BUILD_MANIFEST_UNAVAILABLE")?;
                    let manifest: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| "PROJECT_BUILD_MANIFEST_INVALID")?;
                    let script = goal.strip_prefix("run ").ok_or("PROJECT_BUILD_COMMAND_DENIED")?;
                    if !manifest["scripts"][script].is_string() { return Err("PROJECT_BUILD_COMMAND_DENIED".into()); }
                    vec!["npm", "run", script]
                }
                _ => return Err("PROJECT_BUILD_COMMAND_DENIED".into()),
            }
        }
        _ => return Err("PROJECT_BUILD_PLATFORM_UNSUPPORTED".into()),
    };
    Ok(argv.into_iter().map(str::to_owned).collect())
}

#[derive(serde::Serialize)]
pub struct ProjectBuildView {
    project_id: String,
    active: Option<crate::script_runner::RunSnapshot>,
    history: Vec<crate::script_runner::ScriptRunRecord>,
    started: Option<crate::script_runner::RunSnapshot>,
}

/// Separate build output, exact run identity, bounded native history and
/// cancel via the existing script supervisor. No arbitrary frontend argv,
/// shell concatenation, second process owner, or automatic build execution.
#[tauri::command]
pub async fn project_build(app: AppHandle, webview: tauri::Webview, path: String,
    action: String, command: Option<String>, confirmed: bool) -> Result<ProjectBuildView, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "project_build")?;
    safe_fs::require_secure_adapter()?;
    if path.len() > 4096 || path.chars().any(char::is_control) {return Err("PROJECT_BUILD_PATH_INVALID".into());}
    crate::capabilities::workspace::FILESYSTEM_IO.run(move || {
        use sha2::{Digest, Sha256};
        let roots = workspace::allowed_roots(&app);
        let raw = std::path::Path::new(&path);
        if !raw.is_absolute() || raw.components().any(|c|matches!(c,std::path::Component::ParentDir)) {
            return Err("PROJECT_BUILD_PATH_INVALID".into());
        }
        if !safe_fs::entry_metadata(raw,&roots).map_err(|_|"PROJECT_BUILD_PATH_DENIED")?.is_dir() {
            return Err("PROJECT_BUILD_PATH_DENIED".into());
        }
        let root = crate::security_policy::check_path_within_roots(&path,&roots).map_err(safe_fs::policy_error)?;
        let key = root.to_str().ok_or("PROJECT_BUILD_PATH_INVALID")?;
        // 128-bit project key fits existing script ID grammar; this is a
        // routing identifier, not authorization or a durable path grant.
        let digest = format!("{:x}",Sha256::digest(key.as_bytes()));
        let project_id = format!("build-{}",&digest[..32]);
        let table=std::sync::Arc::clone(&app.state::<AppState>().script_runs);
        let records=workspace::script_runs_file(&app);
        let started = match action.as_str() {
            "history" if command.is_none() && !confirmed => None,
            "start" if confirmed => {
                if app.state::<AppState>().shutdown_requested.load(std::sync::atomic::Ordering::Acquire) {
                    return Err("PROJECT_BUILD_STOPPING".into());
                }
                let command=command.as_deref().filter(|s|s.len()<=64).ok_or("PROJECT_BUILD_COMMAND_DENIED")?;
                let argv=project_build_argv(&root,&roots,command)?;
                let home=app.path().home_dir().map_err(|_|"HOME_UNAVAILABLE")?;
                let run=crate::script_runner::start_project_build(&table,&project_id,argv,root,&home,app.clone(),records.clone())
                    .map_err(|e|e.code().to_owned())?;
                Some(run.snapshot())
            }
            _ => return Err("PROJECT_BUILD_CONFIRMATION_REQUIRED".into()),
        };
        let mut history=crate::script_runner::load_run_records(&records);
        history.retain(|row|row.script_id==project_id);
        history.sort_by(|a,b|b.finished_at.cmp(&a.finished_at));
        history.truncate(10);
        let active=table.active_project_run(&project_id);
        Ok(ProjectBuildView{project_id,active,history,started})
    }).await
}

#[cfg(all(test, target_os="linux"))]
mod project_build_tests {
    use super::*;
    #[test]
    fn only_existing_fixed_build_entries_are_admitted() {
        let root=std::env::temp_dir().join(format!("browseros-build-plan-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let root=root.canonicalize().unwrap();
        let roots=[root.clone()];
        std::fs::write(root.join("package.json"),br#"{"scripts":{"build":"echo candidate"}}"#).unwrap();
        assert_eq!(project_build_argv(&root,&roots,"npm run build").unwrap(),vec!["npm","run","build"]);
        assert!(project_build_argv(&root,&roots,"npm run test").is_err());
        assert!(project_build_argv(&root,&roots,"npm run build; touch x").is_err());
        assert!(project_build_argv(&root,&roots,"cargo build").is_err());
        std::fs::write(root.join("Cargo.toml"),"").unwrap();
        assert_eq!(project_build_argv(&root,&roots,"cargo build").unwrap(),vec!["cargo","build"]);
        std::fs::remove_dir_all(root).unwrap();
    }
}

/// 列出指定路径的目录内容（不递归）
#[tauri::command]
pub async fn list_dir(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
) -> Result<Vec<DirEntry>, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "list_dir")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || {
            let roots = workspace::allowed_roots(&app);
            list_dir_blocking(path, roots)
        })
        .await
}

fn list_dir_blocking(
    path: String,
    roots: Vec<std::path::PathBuf>,
) -> Result<Vec<DirEntry>, String> {
    let dir = crate::security_policy::check_path_within_roots(&path, &roots)
        .map_err(safe_fs::policy_error)?;
    if !dir.exists() {
        return Err("FILE_NOT_FOUND".into());
    }
    if !dir.is_dir() {
        return Err("FILE_NOT_DIRECTORY".into());
    }
    // Keep enumeration and metadata anchored to an authorized OS handle.
    let mut entries = crate::capabilities::workspace::safe_paths::list_directory(&dir, &roots)
        .map_err(|e| safe_fs::operation_error(e, "LIST_DIR_DENIED"))?
        .into_iter()
        .map(|(name, is_dir, size)| DirEntry {
            path: dir.join(&name).to_string_lossy().into_owned(),
            name: name.to_string_lossy().into_owned(),
            is_dir,
            size,
        })
        .collect::<Vec<_>>();
    // 目录在前、按名字排序
    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.cmp(&b.name),
    });
    Ok(entries)
}

/// 读取文本文件内容
#[tauri::command]
pub async fn read_file(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
) -> Result<String, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "read_file")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || {
            let roots = workspace::allowed_roots(&app);
            read_file_blocking(path, roots)
        })
        .await
}

fn read_file_blocking(path: String, roots: Vec<std::path::PathBuf>) -> Result<String, String> {
    const MAX_TEXT_BYTES: usize = 8 * 1024 * 1024;
    let canonical = crate::security_policy::check_path_within_roots(&path, &roots)
        .map_err(safe_fs::policy_error)?;
    let bytes = crate::capabilities::workspace::safe_paths::read_regular(
        &canonical,
        &roots,
        MAX_TEXT_BYTES,
    )
    .map_err(|e| safe_fs::operation_error(e, "FILE_READ_DENIED"))?;
    String::from_utf8(bytes).map_err(|_| "FILE_TEXT_ENCODING_INVALID".into())
}

fn image_mime_from_path(path: &std::path::Path) -> Option<&'static str> {
    match path
        .extension()?
        .to_string_lossy()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

/// 读取本地图片为 data URL（仅主窗口文件预览使用，不扩大 asset:// 读盘范围）
#[tauri::command]
pub async fn read_image_data_url(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
) -> Result<String, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "read_image_data_url")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || read_image_data_url_blocking(app, path))
        .await
}

fn read_image_data_url_blocking(app: AppHandle, path: String) -> Result<String, String> {
    use base64::Engine;
    const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
    let roots = workspace::allowed_roots(&app);
    let p = crate::security_policy::check_path_within_roots(&path, &roots)
        .map_err(safe_fs::policy_error)?;
    let mime = image_mime_from_path(&p).ok_or("FILE_IMAGE_FORMAT_UNSUPPORTED")?;
    let bytes =
        crate::capabilities::workspace::safe_paths::read_regular(&p, &roots, MAX_IMAGE_BYTES)
            .map_err(|e| safe_fs::operation_error(e, "FILE_IMAGE_READ_DENIED"))?;
    Ok(format!(
        "data:{};base64,{}",
        mime,
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

/// Create or overwrite under an authorized parent; never fall back to
/// path-based writes. Existing files retain compare-and-swap semantics.
fn write_file_authorized(
    path: &str,
    roots: &[std::path::PathBuf],
    content: &[u8],
) -> Result<(), String> {
    use crate::capabilities::workspace::safe_paths as native;
    use crate::security_policy as sp;
    let requested = std::path::Path::new(path);
    if !requested.is_absolute()
        || requested
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err("FILE_PATH_INVALID".into());
    }
    let name = requested
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("FILE_NAME_INVALID")?;
    sp::check_path_component(name).map_err(safe_fs::policy_error)?;
    let parent = requested.parent().ok_or("FILE_PARENT_INVALID")?;
    let authorized_parent =
        sp::check_path_within_roots(&parent.to_string_lossy(), roots).map_err(safe_fs::policy_error)?;
    let target = authorized_parent.join(name);
    match native::read_regular(&target, roots, sp::MAX_HTML_BYTES) {
        Ok(before) => {
            native::save_if_unchanged(&target, roots, &before, content, sp::MAX_HTML_BYTES)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            native::create_new_file(&target, roots, content)
                .map_err(|e| safe_fs::operation_error(e, "FILE_CREATE_DENIED"))
        }
        Err(_) => Err("FILE_READ_DENIED".into()),
    }
}

/// 写入文本文件（创建或覆盖）。仅可操作已授权目录内的普通文件。
#[tauri::command]
pub async fn write_file(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
    content: String,
) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "write_file")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::security_policy::check_text_field(
        "content",
        &content,
        crate::security_policy::MAX_HTML_BYTES,
    )
    .map_err(safe_fs::policy_error)?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || write_file_blocking(app, path, content))
        .await
}

fn write_file_blocking(app: AppHandle, path: String, content: String) -> Result<(), String> {
    use crate::security_policy as sp;
    sp::check_text_field("content", &content, sp::MAX_HTML_BYTES).map_err(safe_fs::policy_error)?;
    let roots = workspace::allowed_roots(&app);
    write_file_authorized(&path, &roots, content.as_bytes())
}

/// 打开成果所在的本地目录（用系统文件管理器定位到该 JSON 文件）
#[tauri::command]
pub fn reveal_artifact(app: AppHandle, webview: tauri::Webview, id: String) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "reveal_artifact")?;
    crate::security_policy::check_path_component(&id).map_err(|e| e.to_string())?;
    let file = workspace::workspace_dir(&app).join(format!("{}.json", id));
    if !file.exists() {
        return Err("成果文件不存在".into());
    }
    // 打开文件所在目录，而不是直接打开 JSON 文件（避免被浏览器等关联应用打开）
    let dir = file.parent().ok_or("无法取得目录")?;
    open::that(dir).map_err(|e| format!("无法打开目录: {e}"))
}

/// 用系统默认浏览器打开成果来源 URL
#[tauri::command]
pub fn open_source(_app: AppHandle, webview: tauri::Webview, url: String) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "open_source")?;
    if url.trim().is_empty() {
        return Err("来源 URL 为空".into());
    }
    // M0-3.c：`open::that` 会把任意 scheme 交给桌面环境执行，只允许 http/https。
    crate::security_policy::check_openable_url(&url).map_err(|e| e.to_string())?;
    open::that(&url).map_err(|e| format!("无法打开链接: {e}"))
}

/// 获取常用起始目录列表（Home / Desktop / Documents / Downloads / 工作区）
#[tauri::command]
pub fn get_start_dirs(app: AppHandle, webview: tauri::Webview) -> Vec<DirEntry> {
    if crate::shared::native_legacy_policy::require_main(&webview, "get_start_dirs").is_err() {
        return Vec::new();
    }
    let mut dirs = vec![];
    let mut add = |name: &str, p: &std::path::Path| {
        if p.exists() {
            let meta = std::fs::metadata(p);
            dirs.push(DirEntry {
                name: name.into(),
                path: p.to_string_lossy().to_string(),
                is_dir: true,
                size: meta.map(|m| m.len()).unwrap_or(0),
            });
        }
    };
    if let Ok(home) = app.path().home_dir() {
        add("🏠 主目录", &home);
        // 跨平台常用目录：与 allowed_roots 共用同一解析真源（含本地化别名 /
        // OneDrive 重定向），保证「能列出来就能点进去用」。
        for (label, path) in
            crate::workspace::resolve_common_dirs(crate::workspace::current_os(), &home, |p| {
                p.is_dir()
            })
        {
            add(&label, &path);
        }
    }
    // 应用工作区
    let ws = crate::workspace::workspace_dir(&app);
    add("💾 成果工作区", &ws);
    let notes = crate::workspace::notes_dir(&app);
    add("📝 笔记目录", &notes);
    if let Ok(data) = app.path().app_data_dir() {
        add("📸 截图目录", &data.join("screenshots"));
    }
    dirs
}

// ====== 文件管理：新建 / 删除 / 重命名 ======

/// 新建文件（content 为空则创建空文件）。已存在则报错。
#[tauri::command]
pub async fn create_file(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
    content: Option<String>,
) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "create_file")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    if let Some(content) = &content {
        crate::security_policy::check_text_field(
            "content",
            content,
            crate::security_policy::MAX_HTML_BYTES,
        )
        .map_err(|error| error.to_string())?;
    }
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || create_file_blocking(app, path, content))
        .await
}

fn create_file_blocking(
    app: AppHandle,
    path: String,
    content: Option<String>,
) -> Result<(), String> {
    use crate::security_policy as sp;
    let p = std::path::PathBuf::from(&path);
    let name = p.file_name().and_then(|n| n.to_str()).ok_or("FILE_NAME_INVALID")?;
    sp::check_path_component(name).map_err(safe_fs::policy_error)?;
    let roots = workspace::allowed_roots(&app);
    let parent = p.parent().ok_or("FILE_PARENT_INVALID")?;
    let authorized = sp::check_path_within_roots(&parent.to_string_lossy(), &roots)
        .map_err(safe_fs::policy_error)?;
    let target = authorized.join(name);
    let bytes = content.unwrap_or_default();
    sp::check_text_field("content", &bytes, sp::MAX_HTML_BYTES).map_err(safe_fs::policy_error)?;
    crate::capabilities::workspace::safe_paths::create_new_file(&target, &roots, bytes.as_bytes())
        .map_err(|e| safe_fs::operation_error(e, "FILE_CREATE_DENIED"))
}

/// 新建目录（递归创建父目录）。
#[tauri::command]
pub async fn create_dir(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "create_dir")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || create_dir_blocking(app, path))
        .await
}

fn create_dir_blocking(app: AppHandle, path: String) -> Result<(), String> {
    use crate::security_policy as sp;
    let p = std::path::PathBuf::from(&path);
    let name = p.file_name().and_then(|n| n.to_str()).ok_or("FILE_NAME_INVALID")?;
    sp::check_path_component(name).map_err(safe_fs::policy_error)?;
    let roots = workspace::allowed_roots(&app);
    if !p.is_absolute()
        || p.components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err("FILE_PATH_INVALID".into());
    }
    let mut ancestor = p.parent().ok_or("FILE_PARENT_INVALID")?;
    while !ancestor.exists() {
        ancestor = ancestor.parent().ok_or("FILE_PATH_INVALID")?;
    }
    let authorized = sp::check_path_within_roots(&ancestor.to_string_lossy(), &roots)
        .map_err(safe_fs::policy_error)?;
    let relative = p.strip_prefix(ancestor).map_err(|_| "FILE_PATH_INVALID")?;
    crate::capabilities::workspace::safe_paths::create_directory_all(
        &authorized.join(relative),
        &roots,
    )
    .map_err(|e| safe_fs::operation_error(e, "FILE_CREATE_DENIED"))
}

/// 删除文件或目录（递归删除）。
#[tauri::command]
pub async fn delete_path(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "delete_path")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || delete_path_blocking(app, path))
        .await
}

fn delete_path_blocking(app: AppHandle, path: String) -> Result<(), String> {
    use crate::security_policy as sp;
    let p = std::path::PathBuf::from(&path);
    if !p.exists() {
        return Err("FILE_NOT_FOUND".into());
    }
    // Both recursive directory deletion and single-file deletion must use
    // authorized parent handles. A path-only recursive remover can be raced
    // by a junction/symlink replacement after the root preflight check.
    let roots = crate::workspace::allowed_roots(&app);
    let canonical = sp::check_delete_target(&path, &roots).map_err(safe_fs::policy_error)?;
    if canonical.is_dir() {
        crate::capabilities::workspace::safe_paths::remove_tree(&canonical, &roots)
            .map_err(|e| safe_fs::operation_error(e, "FILE_DELETE_DENIED"))?;
    } else {
        crate::capabilities::workspace::safe_paths::remove_regular(&canonical, &roots)
            .map_err(|e| safe_fs::operation_error(e, "FILE_DELETE_DENIED"))?;
    }
    Ok(())
}

/// 重命名 / 移动文件或目录。
#[tauri::command]
pub async fn rename_path(
    app: AppHandle,
    webview: tauri::Webview,
    path: String,
    new_name: String,
) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "rename_path")?;
    crate::capabilities::workspace::safe_paths::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || rename_path_blocking(app, path, new_name))
        .await
}

fn rename_path_blocking(app: AppHandle, path: String, new_name: String) -> Result<(), String> {
    use crate::security_policy as sp;
    let p = std::path::PathBuf::from(&path);
    if !p.exists() {
        return Err("FILE_NOT_FOUND".into());
    }
    // 新名称必须是不含分隔符的单一分量，否则 `parent.join(new_name)` 会变成跨目录移动。
    sp::check_path_component(&new_name).map_err(safe_fs::policy_error)?;
    let roots = crate::workspace::allowed_roots(&app);
    let canonical = sp::check_path_within_roots(&path, &roots).map_err(safe_fs::policy_error)?;
    let parent = canonical.parent().ok_or("FILE_PARENT_INVALID")?;
    let dst = parent.join(new_name.trim());
    if dst.exists() {
        return Err("FILE_ALREADY_EXISTS".into());
    }
    crate::capabilities::workspace::safe_paths::rename_no_replace(
        &canonical,
        parent,
        std::ffi::OsStr::new(new_name.trim()),
        &roots,
    )
    .map_err(|e| safe_fs::operation_error(e, "FILE_RENAME_DENIED"))
}


/// Bounded content copy, main window only. Existing targets are never
/// overwritten. Not an atomic source snapshot or permission-preserving backup.
#[tauri::command]
pub async fn copy_path(app: AppHandle, webview: tauri::Webview, src: String, dst_dir: String) -> Result<(), String> {
    crate::shared::native_legacy_policy::require_main(&webview, "copy_path")?;
    safe_fs::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || copy_path_blocking(&src, &dst_dir, &workspace::allowed_roots(&app)))
        .await
}

#[derive(serde::Serialize)]
pub struct DirectoryStats {
    files: u64,
    directories: u64,
    bytes: u64,
}
#[derive(serde::Serialize)]
pub struct FileProperties {
    is_dir: bool,
    size: Option<u64>,
    modified_ms: Option<i64>,
    created_ms: Option<i64>,
    readonly: bool,
    unix_mode: Option<u32>,
    windows_attributes: Option<u32>,
    directory_stats: Option<DirectoryStats>,
    directory_stats_error: Option<String>,
}

fn property_time(value: std::io::Result<std::time::SystemTime>) -> Option<i64> {
    let value = value.ok()?;
    match value.duration_since(std::time::UNIX_EPOCH) {
        Ok(duration) => i64::try_from(duration.as_millis()).ok(),
        Err(error) => i64::try_from(error.duration().as_millis()).ok()?.checked_neg(),
    }
}

fn count_directory(path: &std::path::Path, roots: &[std::path::PathBuf], depth: usize,
    budget: &mut usize, stats: &mut DirectoryStats) -> Result<(), String> {
    if depth > 64 { return Err("FILE_STATS_DEPTH_LIMIT".into()); }
    let before = safe_fs::directory_identity(path).map_err(|_| "FILE_STATS_UNAVAILABLE")?;
    let rows = safe_fs::list_directory_strict(path, roots).map_err(|_| "FILE_STATS_UNAVAILABLE")?;
    if rows.len() > *budget { return Err("FILE_STATS_ENTRY_LIMIT".into()); }
    *budget -= rows.len();
    for (name, is_dir, size) in rows {
        if is_dir {
            stats.directories += 1;
            count_directory(&path.join(name), roots, depth + 1, budget, stats)?;
        } else {
            stats.files += 1;
            stats.bytes = stats.bytes.checked_add(size).ok_or("FILE_STATS_SIZE_LIMIT")?;
        }
    }
    let after = safe_fs::directory_identity(path).map_err(|_| "FILE_STATS_UNAVAILABLE")?;
    if before != after { return Err("FILE_STATS_DIRECTORY_CHANGED".into()); }
    Ok(())
}

fn file_properties_blocking(raw: &str, roots: &[std::path::PathBuf], include_directory_stats: bool)
    -> Result<FileProperties, String> {
    use std::path::{Path, Component};
    let path = Path::new(raw);
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("FILE_PROPERTIES_DENIED".into());
    }
    crate::security_policy::check_path_within_roots(raw, roots).map_err(safe_fs::policy_error)?;
    let metadata = safe_fs::entry_metadata(path, roots)
        .map_err(|e| safe_fs::operation_error(e, "FILE_PROPERTIES_DENIED"))?;
    let is_dir = metadata.is_dir();
    #[cfg(target_os = "linux")]
    let unix_mode = {
        use std::os::unix::fs::PermissionsExt;
        Some(metadata.permissions().mode() & 0o7777)
    };
    #[cfg(not(target_os = "linux"))]
    let unix_mode = None;
    #[cfg(target_os = "windows")]
    let windows_attributes = {
        use std::os::windows::fs::MetadataExt;
        Some(metadata.file_attributes())
    };
    #[cfg(not(target_os = "windows"))]
    let windows_attributes = None;
    let (directory_stats, directory_stats_error) = if is_dir && include_directory_stats {
        let mut stats = DirectoryStats { files: 0, directories: 0, bytes: 0 };
        let mut budget = 10_000;
        match count_directory(path, roots, 0, &mut budget, &mut stats) {
            Ok(()) => (Some(stats), None),
            Err(error) => (None, Some(error)),
        }
    } else { (None, None) };
    Ok(FileProperties {
        is_dir,
        size: if is_dir { None } else { Some(metadata.len()) },
        modified_ms: property_time(metadata.modified()),
        created_ms: property_time(metadata.created()),
        readonly: metadata.permissions().readonly(),
        unix_mode, windows_attributes, directory_stats, directory_stats_error,
    })
}

/// Main-only read operation; directory statistics are explicit, bounded and
/// best-effort, not a snapshot or effective ACL evaluation.
#[tauri::command]
pub async fn file_properties(app: AppHandle, webview: tauri::Webview, path: String,
    include_directory_stats: bool) -> Result<FileProperties, String> {
    crate::shared::native_legacy_policy::require_main(&webview, "file_properties")?;
    safe_fs::require_secure_adapter()?;
    crate::capabilities::workspace::FILESYSTEM_IO
        .run(move || file_properties_blocking(&path, &workspace::allowed_roots(&app), include_directory_stats))
        .await
}

#[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
mod file_properties_tests {
    use super::*;
    #[test]
    fn reads_file_size_and_explicit_directory_counts() {
        let base = std::env::temp_dir().join(format!("browseros-properties-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(base.join("dir/sub")).unwrap();
        std::fs::write(base.join("dir/sub/a.bin"), [1u8, 2, 3]).unwrap();
        let base = base.canonicalize().unwrap();
        let roots = [base.clone()];
        let file = file_properties_blocking(base.join("dir/sub/a.bin").to_str().unwrap(), &roots, false).unwrap();
        assert_eq!(file.size, Some(3));
        assert!(!file.is_dir);
        let dir = base.join("dir");
        assert!(file_properties_blocking(dir.to_str().unwrap(), &roots, false).unwrap().directory_stats.is_none());
        let stats = file_properties_blocking(dir.to_str().unwrap(), &roots, true).unwrap().directory_stats.unwrap();
        assert_eq!((stats.files, stats.directories, stats.bytes), (1, 1, 3));
        assert!(file_properties_blocking(base.parent().unwrap().to_str().unwrap(), &roots, false).is_err());
        std::fs::remove_dir_all(base).unwrap();
    }
}

// Streaming limits use u64 even on a 32-bit target. Bound disk work as well
// as memory; this is not an unlimited copy or a cross-volume move fallback.
const COPY_FILE_LIMIT: u64 = 4 * 1024 * 1024 * 1024;
const COPY_TOTAL_LIMIT: u64 = 16 * 1024 * 1024 * 1024;
const COPY_ENTRY_LIMIT: usize = 10_000;
fn copy_error(e: std::io::Error) -> String {
    match e.to_string().as_str() {
        "FILE_COPY_SIZE_LIMIT" => "FILE_COPY_SIZE_LIMIT".into(),
        "FILE_COPY_SOURCE_CHANGED" => "FILE_COPY_SOURCE_CHANGED".into(),
        _ => safe_fs::operation_error(e, "FILE_COPY_DENIED"),
    }
}

fn copy_regular_content(src: &std::path::Path, dst: &std::path::Path, roots: &[std::path::PathBuf], remaining: &mut u64) -> Result<(), String> {
    let limit = COPY_FILE_LIMIT.min(*remaining);
    let copied = safe_fs::copy_regular_new(src, dst, roots, limit).map_err(copy_error)?;
    *remaining -= copied;
    Ok(())
}

fn copy_directory_contents(src: &std::path::Path, dst: &std::path::Path, roots: &[std::path::PathBuf], remaining: &mut u64, entries_left: &mut usize, depth: usize) -> Result<(), String> {
    if depth > 64 { return Err("FILE_COPY_DEPTH_LIMIT".into()); }
    let source_id = safe_fs::directory_identity(src).map_err(copy_error)?;
    let dest_id = safe_fs::directory_identity(dst).map_err(copy_error)?;
    let verify_dirs = || -> Result<(), String> {
        if safe_fs::directory_identity(src).map_err(copy_error)? != source_id
            || safe_fs::directory_identity(dst).map_err(copy_error)? != dest_id {
            return Err("FILE_COPY_DIRECTORY_CHANGED".into());
        }
        Ok(())
    };
    let mut children = safe_fs::list_directory_strict(src, roots).map_err(copy_error)?;
    children.sort();
    if children.len() > *entries_left { return Err("FILE_COPY_ENTRY_LIMIT".into()); }
    *entries_left -= children.len();
    for (name, is_dir, _) in &children {
        verify_dirs()?;
        crate::security_policy::check_path_component(name.to_str().ok_or("FILE_NAME_INVALID")?).map_err(safe_fs::policy_error)?;
        let from = src.join(name);
        let to = dst.join(name);
        if *is_dir {
            safe_fs::create_new_directory(&to, roots).map_err(copy_error)?;
            copy_directory_contents(&from, &to, roots, remaining, entries_left, depth + 1)?;
        } else {
            copy_regular_content(&from, &to, roots, remaining)?;
        }
    }
    verify_dirs()?;
    let mut after = safe_fs::list_directory_strict(src, roots).map_err(copy_error)?;
    after.sort();
    if after != children { return Err("FILE_COPY_DIRECTORY_CHANGED".into()); }
    Ok(())
}

fn copy_path_blocking(src: &str, dst_dir: &str, roots: &[std::path::PathBuf]) -> Result<(), String> {
    use std::path::{Path, Component};
    let source = Path::new(src);
    let dest = Path::new(dst_dir);
    if !source.is_absolute() || !dest.is_absolute()
        || source.components().chain(dest.components()).any(|c| matches!(c, Component::ParentDir))
    { return Err("FILE_PATH_INVALID".into()); }
    let src_checked = crate::security_policy::check_path_within_roots(src, roots).map_err(safe_fs::policy_error)?;
    let dst_checked = crate::security_policy::check_path_within_roots(dst_dir, roots).map_err(safe_fs::policy_error)?;
    let meta = std::fs::symlink_metadata(source).map_err(copy_error)?;
    if meta.file_type().is_symlink() || (!meta.is_file() && !meta.is_dir()) { return Err("FILE_COPY_SPECIAL_ENTRY".into()); }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 { return Err("FILE_COPY_SPECIAL_ENTRY".into()); }
    }
    safe_fs::directory_identity(dest).map_err(copy_error)?;
    let name = source.file_name().and_then(|n| n.to_str()).ok_or("FILE_NAME_INVALID")?;
    crate::security_policy::check_path_component(name).map_err(safe_fs::policy_error)?;
    if src_checked == dst_checked || (meta.is_dir() && dst_checked.starts_with(&src_checked)) {
        return Err("FILE_COPY_INTO_SELF".into());
    }
    let target = dest.join(name);
    if std::fs::symlink_metadata(&target).is_ok() { return Err("FILE_ALREADY_EXISTS".into()); }
    let mut remaining = COPY_TOTAL_LIMIT;
    if meta.is_file() { return copy_regular_content(source, &target, roots, &mut remaining); }
    // Build under a distinct temporary directory, then publish with native
    // no-replace rename. Never remove an uncertain external path on error.
    let staged = dest.join(format!(".browseros-copy-{}.partial", uuid::Uuid::new_v4()));
    safe_fs::create_new_directory(&staged, roots).map_err(copy_error)?;
    let stage_id = safe_fs::directory_identity(&staged).map_err(copy_error)?;
    let mut entries_left = COPY_ENTRY_LIMIT;
    if copy_directory_contents(source, &staged, roots, &mut remaining, &mut entries_left, 0).is_err() {
        return Err("FILE_COPY_INCOMPLETE_STAGING_RETAINED".into());
    }
    if safe_fs::directory_identity(&staged).map_err(copy_error)? != stage_id {
        return Err("FILE_COPY_DIRECTORY_CHANGED".into());
    }
    safe_fs::rename_no_replace(&staged, dest, std::ffi::OsStr::new(name), roots)
        .map_err(|_| "FILE_COPY_PUBLISH_UNCONFIRMED_CHECK_STAGING".into())
}

#[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
mod copy_path_tests {
    use super::*;
    #[test]
    fn copies_binary_and_nested_directory_without_replacing() {
        let root = std::env::temp_dir().join(format!("browseros-copy-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("source/nested")).unwrap();
        std::fs::create_dir(root.join("dest")).unwrap();
        std::fs::write(root.join("source/nested/data.bin"), [0u8, 255, 1]).unwrap();
        let root = root.canonicalize().unwrap();
        let roots = [root.clone()];
        let src = root.join("source");
        let dest = root.join("dest");
        copy_path_blocking(src.to_str().unwrap(), dest.to_str().unwrap(), &roots).unwrap();
        assert_eq!(std::fs::read(dest.join("source/nested/data.bin")).unwrap(), vec![0,255,1]);
        assert!(copy_path_blocking(src.to_str().unwrap(), dest.to_str().unwrap(), &roots).is_err());
        assert!(copy_path_blocking(src.to_str().unwrap(), src.join("nested").to_str().unwrap(), &roots).is_err());
        let item = src.join("nested/data.bin");
        copy_path_blocking(item.to_str().unwrap(), dest.to_str().unwrap(), &roots).unwrap();
        assert_eq!(std::fs::read(dest.join("data.bin")).unwrap(), vec![0,255,1]);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn streams_large_file_and_rejects_budget_without_publishing() {
        use std::io::{Seek, SeekFrom, Write};
        let root = std::env::temp_dir().join(format!("browseros-copy-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("dest")).unwrap();
        let root = root.canonicalize().unwrap();
        let roots = [root.clone()];
        let src = root.join("large.bin");
        let mut input = std::fs::File::create(&src).unwrap();
        input.write_all(&[0, 255, 1]).unwrap();
        input.seek(SeekFrom::Start(65 * 1024 * 1024)).unwrap();
        input.write_all(&[42]).unwrap();
        drop(input);
        let target = root.join("dest/large.bin");
        assert!(safe_fs::copy_regular_new(&src, &target, &roots, 64 * 1024 * 1024).is_err());
        assert!(!target.exists());
        copy_path_blocking(src.to_str().unwrap(), root.join("dest").to_str().unwrap(), &roots).unwrap();
        assert_eq!(std::fs::metadata(&target).unwrap().len(), 65 * 1024 * 1024 + 1);
        use std::io::Read;
        let mut output = std::fs::File::open(&target).unwrap();
        let mut start = [0; 3];
        output.read_exact(&mut start).unwrap();
        assert_eq!(start, [0, 255, 1]);
        output.seek(SeekFrom::End(-1)).unwrap();
        let mut end = [0];
        output.read_exact(&mut end).unwrap();
        assert_eq!(end, [42]);
        drop(output);
        let empty = root.join("empty");
        std::fs::write(&empty, []).unwrap();
        assert_eq!(safe_fs::copy_regular_new(&empty, &root.join("dest/empty"), &roots, 0).unwrap(), 0);
        assert!(safe_fs::copy_regular_new(&src, &target, &roots, COPY_FILE_LIMIT).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn rejects_symlink_entries_without_publishing_directory() {
        let root = std::env::temp_dir().join(format!("browseros-copy-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("source")).unwrap();
        std::fs::create_dir(root.join("dest")).unwrap();
        std::os::unix::fs::symlink("/etc/passwd", root.join("source/link")).unwrap();
        let roots = [root.canonicalize().unwrap()];
        assert!(copy_path_blocking(root.join("source").to_str().unwrap(), root.join("dest").to_str().unwrap(), &roots).is_err());
        assert!(!root.join("dest/source").exists());
        std::fs::remove_dir_all(root).unwrap();
    }
}

// ====== 剪贴板 ======

// ====== 宫格浏览器：多网页并排对比 =====
//
// 多进程架构（Phase 2 起）：每个宫格 grid-N 由独立子进程承载（崩溃隔离），
// 本组命令不再走本地 TabManagerState（add_child），而是经 GridProcessManager
// 转发 UDS 命令到对应子进程。页签 tab-N 不受影响（仍主进程本地）。
// 前端契约不变：create_grid/grid_open/grid_position/grid_set_zoom/close_grid/grid_close_one。

#[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
mod file_write_contract_tests {
    use super::*;

    #[test]
    fn write_file_creates_then_cas_replaces_without_external_mutation() {
        let base =
            std::env::temp_dir().join(format!("browseros-file-write-{}", uuid::Uuid::new_v4()));
        let root = base.join("workspace");
        std::fs::create_dir_all(&root).unwrap();
        let allowed = [root.canonicalize().unwrap()];
        let path = allowed[0].join("new.txt");
        write_file_authorized(&path.to_string_lossy(), &allowed, b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        write_file_authorized(&path.to_string_lossy(), &allowed, b"updated").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"updated");
        let outside = base.join("outside.txt");
        assert!(write_file_authorized(&outside.to_string_lossy(), &allowed, b"denied").is_err());
        assert!(!outside.exists());
        std::fs::remove_dir_all(base).unwrap();
    }
}
