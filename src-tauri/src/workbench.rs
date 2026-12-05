//! Bounded, explicit local reads and non-overwriting Markdown exports.
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const MAX_NOTE_BYTES: u64 = 512 * 1024;
pub const MAX_VAULT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Serialize)]
pub struct VaultNote {
    pub path: String,
    pub text: String,
}
#[derive(Serialize)]
pub struct VaultSnapshot {
    pub root: String,
    pub notes: Vec<VaultNote>,
    pub skipped: usize,
    pub truncated: bool,
    pub resources: Vec<VaultResource>,
    pub resources_truncated: bool,
    pub revision: Option<String>,
}

#[derive(Serialize)]
pub struct VaultResource {
    pub path: String,
    pub kind: &'static str,
    pub size: u64,
}
fn resource_kind(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "canvas" => Some("canvas"),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" => Some("image"),
        "svg" | "pdf" | "mp3" | "mp4" | "wav" | "ogg" | "m4a" | "webm" |
        "mov" | "zip" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" => Some("attachment"),
        _ => None,
    }
}
fn vault_relative(relative: &Path) -> Option<String> {
    let parts: Option<Vec<&str>> = relative.components().map(|part| match part {
        std::path::Component::Normal(value) => value.to_str().filter(|s| !s.contains('\\') && !s.contains(':') && !s.starts_with('.')),
        _ => None,
    }).collect();
    parts.filter(|p| !p.is_empty()).map(|p| p.join("/"))
}
fn checked_vault_root(root:&Path)->Result<PathBuf,String>{
    // IPC has already returned an authorized canonical path. A replaced
    // symlink must not become a new authorized root in the worker.
    let canonical=root.canonicalize().map_err(|_|"VAULT_PATH_DENIED")?;
    if canonical.as_path()!=root||!canonical.is_dir(){return Err("VAULT_PATH_DENIED".into());}
    Ok(canonical)
}
fn vault_target(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if relative.len() > 2048 || vault_relative(Path::new(relative)).as_deref() != Some(relative) {
        return Err("VAULT_PATH_DENIED".into());
    }
    Ok(root.join(relative))
}
fn vault_revision(notes: &[VaultNote]) -> String {
    use sha2::{Digest, Sha256};
    let mut hash=Sha256::new();
    for note in notes {
        hash.update((note.path.len() as u64).to_le_bytes());hash.update(note.path.as_bytes());
        hash.update((note.text.len() as u64).to_le_bytes());hash.update(note.text.as_bytes());
    }
    format!("{:x}", hash.finalize())
}

pub fn read_vault(root: &Path) -> Result<VaultSnapshot, String> {
    use crate::capabilities::workspace::safe_paths;
    let requested = root.to_string_lossy().into_owned();
    let root = checked_vault_root(root)?;
    if !root.is_dir() {
        return Err("VAULT_NOT_DIRECTORY".into());
    }
    let roots = [root.clone()];
    let mut out = VaultSnapshot {
        root: requested,
        notes: vec![],
        skipped: 0,
        truncated: false,
        resources: vec![], resources_truncated: false, revision: None,
    };
    let mut pending = vec![root.clone()];
    let mut bytes = 0usize;
    let mut visited = 0usize;
    while let Some(dir) = pending.pop() {
        // Enumerate and read relative to pinned authorized OS handles, not
        // read_dir(path) and File::open(path) after an unpinned path check.
        let entries = safe_paths::list_directory(&dir, &roots).map_err(|_| "VAULT_READ_FAILED")?;
        for (name, is_dir, len) in entries {
            visited += 1;
            if visited > 20_000 {
                out.truncated = true;
                return Ok(out);
            }
            let name_text = name.to_string_lossy();
            if name_text.starts_with('.') || name_text.eq_ignore_ascii_case("node_modules") {
                continue;
            }
            let path = dir.join(&name);
            if is_dir {
                pending.push(path);
                continue;
            }
            if !name_text.to_lowercase().ends_with(".md") {
                if let Some(kind)=resource_kind(&path) {
                    if out.resources.len()>=2000 { out.resources_truncated=true; }
                    else if let Some(relative)=path.strip_prefix(&root).ok().and_then(vault_relative) {
                        out.resources.push(VaultResource{path:relative,kind,size:len});
                    }
                }
                continue;
            }
            if out.notes.len() >= 1000 || bytes >= MAX_VAULT_BYTES {
                out.truncated = true;
                return Ok(out);
            }
            if len > MAX_NOTE_BYTES {
                out.skipped += 1;
                continue;
            }
            let data = match safe_paths::read_regular(&path, &roots, MAX_NOTE_BYTES as usize) {
                Ok(data) => data,
                Err(_) => {
                    out.skipped += 1;
                    continue;
                }
            };
            let text = match String::from_utf8(data) {
                Ok(text) => text,
                Err(_) => {
                    out.skipped += 1;
                    continue;
                }
            };
            if bytes + text.len() > MAX_VAULT_BYTES {
                out.truncated = true;
                return Ok(out);
            }
            bytes += text.len();
            let relative = path.strip_prefix(&root).map_err(|_| "VAULT_READ_FAILED")?;
            let Some(relative) = vault_relative(relative) else {
                out.skipped += 1;
                continue;
            };
            out.notes.push(VaultNote {
                path: relative,
                text,
            });
        }
    }
    out.notes.sort_by(|a, b| a.path.cmp(&b.path));
    out.resources.sort_by(|a,b|a.path.cmp(&b.path));
    if !out.truncated && out.skipped==0 {out.revision=Some(vault_revision(&out.notes));}
    Ok(out)
}

/// Conditional edit of an existing Vault Markdown note. No file creation or destructive
/// overwrite: the snapshot passed by the reader must still match the on-disk version.
/// The caller must already have authorized and canonicalized the vault root.
pub fn save_vault_note(
    root: &Path,
    relative_path: &str,
    expected_text: &str,
    content: &str,
) -> Result<(), String> {
    use std::path::Component;
    if expected_text.len() as u64 > MAX_NOTE_BYTES || content.len() as u64 > MAX_NOTE_BYTES {
        return Err("VAULT_EDIT_LIMIT".into());
    }
    let rel = Path::new(relative_path);
    if rel.as_os_str().is_empty()
        || rel
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
        || rel
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| !ext.eq_ignore_ascii_case("md"))
            .unwrap_or(true)
    {
        return Err("VAULT_EDIT_PATH_DENIED".into());
    }
    let root = checked_vault_root(root).map_err(|_|"VAULT_EDIT_PATH_DENIED")?;
    let path = vault_target(&root, relative_path).map_err(|_| "VAULT_EDIT_PATH_DENIED")?;
    let meta = std::fs::symlink_metadata(&path).map_err(|_| "VAULT_NOTE_NOT_FOUND")?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.permissions().readonly() {
        return Err("VAULT_EDIT_PATH_DENIED".into());
    }
    let roots = [root.clone()];
    // Use the original relative components under the pinned root, never a
    // canonicalized descendant that could silently follow a link elsewhere.
    let actual = crate::capabilities::workspace::safe_paths::read_regular(&path,&roots,MAX_NOTE_BYTES as usize)
        .map_err(|_| "VAULT_EDIT_READ_FAILED")?;
    if actual != expected_text.as_bytes() { return Err("VAULT_EDIT_CONFLICT".into()); }
    // Preserve the read-check-write guarantee under a pinned parent; the
    // former atomic_write(path) did not compare against concurrent edits.
    crate::capabilities::workspace::safe_paths::save_if_unchanged(
        &path,
        &roots,
        &actual,
        content.as_bytes(),
        MAX_NOTE_BYTES as usize,
    )
    .map_err(|error| {
        if error == "FILE_CONFLICT" {
            "VAULT_EDIT_CONFLICT".into()
        } else {
            "VAULT_EDIT_WRITE_FAILED".into()
        }
    })
}

#[derive(Serialize)]
pub struct VaultResourcePreview {
    pub kind: &'static str,
    pub content: String,
}
/// Read a single explicitly selected resource, without resolving arbitrary
/// Markdown URLs or granting renderer file-scheme access.
pub fn read_vault_resource(root: &Path, relative: &str) -> Result<VaultResourcePreview,String> {
    use base64::Engine;
    let root=checked_vault_root(root)?;
    let path=vault_target(&root,relative)?;
    let kind=resource_kind(&path).ok_or("VAULT_RESOURCE_UNSUPPORTED")?;
    let roots=[root];
    if kind=="canvas" {
        let bytes=crate::capabilities::workspace::safe_paths::read_regular(&path,&roots,1024*1024).map_err(|_|"VAULT_RESOURCE_READ_FAILED")?;
        let content=String::from_utf8(bytes).map_err(|_|"VAULT_RESOURCE_ENCODING")?;
        return Ok(VaultResourcePreview{kind,content});
    }
    if kind!="image" { return Err("VAULT_RESOURCE_UNSUPPORTED".into()); }
    let mime=match path.extension().and_then(|v|v.to_str()).unwrap_or("").to_ascii_lowercase().as_str(){
        "png"=>"image/png","jpg"|"jpeg"=>"image/jpeg","gif"=>"image/gif","webp"=>"image/webp","bmp"=>"image/bmp",
        _=>return Err("VAULT_RESOURCE_UNSUPPORTED".into()),
    };
    let bytes=crate::capabilities::workspace::safe_paths::read_regular(&path,&roots,4*1024*1024).map_err(|_|"VAULT_RESOURCE_READ_FAILED")?;
    Ok(VaultResourcePreview{kind,content:format!("data:{};base64,{}",mime,base64::engine::general_purpose::STANDARD.encode(bytes))})
}

#[derive(Deserialize)]
pub struct VaultRenameEdit { pub path:String, pub expected_text:String, pub content:String }
#[derive(Serialize)]
pub struct VaultRenameReceipt { pub renamed:bool, pub applied:Vec<String>, pub failed_path:Option<String>, pub error:Option<String> }
fn markdown_target(root:&Path,relative:&str)->Result<PathBuf,String>{
    let path=vault_target(root,relative)?;
    if !path.extension().and_then(|x|x.to_str()).is_some_and(|x|x.eq_ignore_ascii_case("md")){return Err("VAULT_RENAME_PATH".into());}
    Ok(path)
}
/// Explicit reviewed change set. No replacement of the destination and no
/// blind retry/rollback after a partial native effect. Each edit uses the
/// original expected bytes. External non-cooperating writers are not locked.
pub fn rename_vault_note(root:&Path,source:&str,new_name:&str,expected_revision:&str,edits:Vec<VaultRenameEdit>)->Result<VaultRenameReceipt,String>{
    use crate::capabilities::workspace::safe_paths;
    use std::collections::BTreeSet;
    let root=checked_vault_root(root)?;
    let roots=[root.clone()];
    if expected_revision.len()!=64 || edits.len()>128 || new_name.len()>240 || new_name.trim()!=new_name || new_name.starts_with('.') || new_name.ends_with('.') ||
        new_name.chars().any(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '#' | '[' | ']')) {
        return Err("VAULT_RENAME_ARGUMENT".into());
    }
    crate::security_policy::check_path_component(new_name).map_err(|_|"VAULT_RENAME_NAME")?;
    let stem=new_name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    if matches!(stem.as_str(),"CON"|"PRN"|"AUX"|"NUL"|"COM1"|"COM2"|"COM3"|"COM4"|"COM5"|"COM6"|"COM7"|"COM8"|"COM9"|"LPT1"|"LPT2"|"LPT3"|"LPT4"|"LPT5"|"LPT6"|"LPT7"|"LPT8"|"LPT9"){return Err("VAULT_RENAME_NAME".into());}
    let old=markdown_target(&root,source)?;
    let folder=source.rsplit_once('/').map(|(d,_)|format!("{d}/")).unwrap_or_default();
    let destination=format!("{folder}{new_name}");
    let new=markdown_target(&root,&destination)?;
    if source.eq_ignore_ascii_case(&destination){return Err("VAULT_RENAME_NAME".into());}
    let snapshot=read_vault(&root)?;
    if snapshot.revision.as_deref()!=Some(expected_revision){return Err("VAULT_RENAME_SNAPSHOT_CHANGED".into());}
    let source_note=snapshot.notes.iter().find(|n|n.path==source).ok_or("VAULT_NOTE_NOT_FOUND")?;
    if snapshot.notes.iter().any(|n|n.path.eq_ignore_ascii_case(&destination)){return Err("VAULT_RENAME_EXISTS".into());}
    let mut seen=BTreeSet::new();let mut bytes=0usize;
    for edit in &edits {
        if !seen.insert(edit.path.to_lowercase()){return Err("VAULT_RENAME_DUPLICATE".into());}
        let _=markdown_target(&root,&edit.path)?;
        let before=if edit.path==destination{source}else{edit.path.as_str()};
        if before==source&&edit.path!=destination{return Err("VAULT_RENAME_PATH".into());}
        let note=snapshot.notes.iter().find(|n|n.path==before).ok_or("VAULT_NOTE_NOT_FOUND")?;
        bytes=bytes.saturating_add(edit.expected_text.len()).saturating_add(edit.content.len());
        if note.text!=edit.expected_text || edit.content.len()>MAX_NOTE_BYTES as usize || bytes>32*1024*1024{return Err("VAULT_RENAME_EDIT_CONFLICT".into());}
        let target=markdown_target(&root,before)?;
        let actual=safe_paths::read_regular(&target,&roots,MAX_NOTE_BYTES as usize).map_err(|_|"VAULT_RENAME_READ_FAILED")?;
        if actual!=edit.expected_text.as_bytes(){return Err("VAULT_RENAME_EDIT_CONFLICT".into());}
    }
    let actual=safe_paths::read_regular(&old,&roots,MAX_NOTE_BYTES as usize).map_err(|_|"VAULT_RENAME_READ_FAILED")?;
    if actual!=source_note.text.as_bytes(){return Err("VAULT_RENAME_SNAPSHOT_CHANGED".into());}
    safe_paths::rename_no_replace(&old,old.parent().ok_or("VAULT_RENAME_PATH")?,std::ffi::OsStr::new(new_name),&roots)
        .map_err(|_|"VAULT_RENAME_NATIVE_FAILED")?;
    let mut receipt=VaultRenameReceipt{renamed:true,applied:vec![],failed_path:None,error:None};
    if !safe_paths::read_regular(&new,&roots,MAX_NOTE_BYTES as usize).is_ok_and(|body|body==actual){
        receipt.failed_path=Some(destination);receipt.error=Some("VAULT_RENAME_POSTCHECK".into());return Ok(receipt);
    }
    for edit in edits {
        match save_vault_note(&root,&edit.path,&edit.expected_text,&edit.content){
            Ok(())=>receipt.applied.push(edit.path),
            Err(error)=>{receipt.failed_path=Some(edit.path);receipt.error=Some(error);break;}
        }
    }
    Ok(receipt)
}

#[derive(Deserialize)]
pub struct ArchiveItem {
    pub label: String,
    pub markdown: String,
}
#[derive(Serialize)]
pub struct ArchiveResult {
    pub label: String,
    pub path: Option<String>,
    pub error: Option<String>,
}

pub fn filename_part(value: &str) -> String {
    let mut name = String::new();
    for c in value
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
    {
        if name.len() + c.len_utf8() > 64 {
            break;
        }
        name.push(c);
    }
    if name.is_empty() {
        "reply".into()
    } else {
        name
    }
}

pub fn save_archives(
    root: &Path,
    items: Vec<ArchiveItem>,
    tags: &[String],
) -> Result<Vec<ArchiveResult>, String> {
    if items.is_empty() || items.len() > 12 || tags.len() > 12 || tags.iter().any(|t| t.len() > 128)
    {
        return Err("ARCHIVE_LIMIT".into());
    }
    if !root.is_dir() {
        return Err("ARCHIVE_NOT_DIRECTORY".into());
    }
    let safe_tags: Vec<String> = tags.iter().map(|t| filename_part(t)).collect();
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S").to_string();
    Ok(items
        .into_iter()
        .map(|item| {
            let result = (|| -> Result<PathBuf, String> {
                if item.markdown.trim().is_empty() || item.markdown.len() > MAX_NOTE_BYTES as usize
                {
                    return Err("ARCHIVE_CONTENT_LIMIT".into());
                }
                let label = filename_part(&item.label);
                let tag = safe_tags.first().map(String::as_str).unwrap_or("chat");
                let id = uuid::Uuid::new_v4().to_string();
                let path = root.join(format!("{stamp}-{tag}-{label}-{id}.md"));
                let temp = root.join(format!(".archive-{id}.tmp"));
                let text = format!(
                    "---\ntags: {}\nsource: {}\ncreated: {}\n---\n\n{}\n",
                    serde_json::to_string(&safe_tags).unwrap(),
                    serde_json::to_string(&item.label).unwrap(),
                    stamp,
                    item.markdown
                );
                let write = (|| -> std::io::Result<()> {
                    let mut file = std::fs::OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(&temp)?;
                    file.write_all(text.as_bytes())?;
                    file.sync_all()?;
                    // hard_link is atomic and refuses to replace an existing destination.
                    std::fs::hard_link(&temp, &path)?;
                    // The standard Windows File API cannot open a directory
                    // using File::open; preserve directory fsync on Unix.
                    #[cfg(unix)]
                    std::fs::File::open(root)?.sync_all()?;
                    Ok(())
                })();
                let _ = std::fs::remove_file(temp);
                write.map_err(|_| "ARCHIVE_WRITE_FAILED".to_string())?;
                Ok(path)
            })();
            match result {
                Ok(path) => ArchiveResult {
                    label: item.label,
                    path: Some(path.to_string_lossy().into_owned()),
                    error: None,
                },
                Err(error) => ArchiveResult {
                    label: item.label,
                    path: None,
                    error: Some(error),
                },
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn workbench_vault_and_archive_boundaries() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(root.join(".obsidian")).unwrap();
        let root = root.canonicalize().unwrap();
        std::fs::write(root.join("note.md"), "# Note\n[[Other]]").unwrap();
        std::fs::write(root.join(".obsidian/secret.md"), "hidden").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/passwd", root.join("escape.md")).unwrap();
        let snapshot = read_vault(&root).unwrap();
        assert_eq!(snapshot.notes.len(), 1);
        assert_eq!(filename_part("../../hello:世界"), "hello世界");
        let make = || {
            vec![
                ArchiveItem {
                    label: "A1".into(),
                    markdown: "answer".into(),
                },
                ArchiveItem {
                    label: "A2".into(),
                    markdown: "".into(),
                },
            ]
        };
        let a = save_archives(&root, make(), &["tag".into()]).unwrap();
        let b = save_archives(&root, make(), &["tag".into()]).unwrap();
        assert!(a[0].path.is_some());
        assert!(a[1].error.is_some());
        assert_ne!(a[0].path, b[0].path);
        assert!(std::fs::read_to_string(a[0].path.as_ref().unwrap())
            .unwrap()
            .contains("tags: [\"tag\"]"));
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(test)]
mod vault_edit_tests {
    use super::*;
    #[test]
    fn vault_edit_atomic_and_conflict_safe() {
        let root = std::env::temp_dir().join(format!("bos-vault-save-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let note = root.join("note.md");
        std::fs::write(&note, "old [[Target]]").unwrap();
        assert!(save_vault_note(&root, "note.md", "old [[Target]]", "new [[Target]]").is_ok());
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "new [[Target]]");
        assert_eq!(
            save_vault_note(&root, "note.md", "old [[Target]]", "lost").unwrap_err(),
            "VAULT_EDIT_CONFLICT"
        );
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "new [[Target]]");
        assert_eq!(
            save_vault_note(&root, "../note.md", "", "lost").unwrap_err(),
            "VAULT_EDIT_PATH_DENIED"
        );
        assert_eq!(
            save_vault_note(&root, "note.txt", "", "lost").unwrap_err(),
            "VAULT_EDIT_PATH_DENIED"
        );
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&note, root.join("alias.md")).unwrap();
            assert_eq!(
                save_vault_note(&root, "alias.md", "new [[Target]]", "lost").unwrap_err(),
                "VAULT_EDIT_PATH_DENIED"
            );
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(all(test,any(target_os="linux",target_os="windows")))]
mod vault_resource_rename_tests {
    use super::*;
    #[test]
    fn resource_and_rename_boundaries(){
        let temp=std::env::temp_dir().join(format!("bos-vault-refactor-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&temp).unwrap();let root=temp.canonicalize().unwrap();
        std::fs::write(root.join("A.md"),"[[B]]").unwrap();std::fs::write(root.join("B.md"),"# B").unwrap();
        std::fs::write(root.join("board.canvas"),r#"{"nodes":[],"edges":[]}"#).unwrap();
        std::fs::write(root.join("no.svg"),"<svg/>").unwrap();
        let snapshot=read_vault(&root).unwrap();assert_eq!(snapshot.resources.len(),2);
        assert_eq!(read_vault_resource(&root,"board.canvas").unwrap().kind,"canvas");
        assert!(read_vault_resource(&root,"../board.canvas").is_err());
        assert!(read_vault_resource(&root,"no.svg").is_err());
        let revision=snapshot.revision.unwrap();
        assert!(rename_vault_note(&root,"B.md","A.md",&revision,vec![]).is_err());
        assert!(rename_vault_note(&root,"B.md","C.md",&"0".repeat(64),vec![]).is_err());
        let result=rename_vault_note(&root,"B.md","C.md",&revision,vec![VaultRenameEdit{path:"A.md".into(),expected_text:"[[B]]".into(),content:"[[./C.md]]".into()}]).unwrap();
        assert!(result.renamed&&result.error.is_none());assert!(!root.join("B.md").exists());
        assert_eq!(std::fs::read_to_string(root.join("A.md")).unwrap(),"[[./C.md]]");
        std::fs::remove_dir_all(root).unwrap();
    }
}
