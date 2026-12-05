//! Observations plus explicit native reopen receipts; raw paths and file
//! fingerprints remain in the OS credential store.
use crate::capabilities::workspace::safe_paths;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::Path,
    sync::{Mutex, MutexGuard},
};
use uuid::Uuid;
use sha2::{Digest,Sha256};
use crate::core::keyring_store::KeyringStore;

const FILE: &str = "native-download-observations.json";
const LIMIT: usize = 256;
const MAX_BYTES: usize = 512 * 1024;
static GATE: Mutex<()> = Mutex::new(());

pub(super) fn claim() -> Result<MutexGuard<'static, ()>, String> {
    GATE.try_lock().map_err(|_| "DOWNLOAD_HISTORY_BUSY".into())
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Row {
    session: Uuid,
    id: String,
    pid: Option<u32>,
    spawn_epoch: Option<String>,
    transfer_id: String,
    name: Option<String>,
    state: String,
    received_bytes: Option<String>,
    total_bytes: Option<String>,
    observed_at_ms: u64,
    #[serde(default,skip_serializing_if="Option::is_none")]
    receipt_id:Option<Uuid>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct History {
    version: u32,
    rows: Vec<Row>,
}
fn number(value: &str, nonzero: bool) -> bool {
    value
        .parse::<u64>()
        .is_ok_and(|v| (!nonzero || v > 0) && v.to_string() == value)
}
fn transfer(value: &str) -> bool {
    value
        .split_once(':')
        .is_some_and(|(a, b)| number(a, true) && number(b, true))
}
fn safe_name(value: &str) -> bool {
    !value.is_empty()
        && value != "."
        && value != ".."
        && value.chars().count() <= 180
        && !value.chars().any(|c| {
            c.is_control()
                || matches!(c, '/' | '\\' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}
impl Row {
    fn valid(&self) -> bool {
        self.session.get_version_num() == 4
            && super::is_tab_label(&self.id)
            && self.id.len() <= 64
            && (self.pid.is_none() && self.spawn_epoch.is_none()
                || self.pid.is_some_and(|v| v > 0)
                    && self.spawn_epoch.as_deref().is_some_and(|v| number(v, true)))
            && transfer(&self.transfer_id)
            && self.receipt_id.is_none_or(|id|id.get_version_num()==4&&self.state=="completed"&&self.name.is_some())
            && self.name.as_deref().is_none_or(safe_name)
            && matches!(
                self.state.as_str(),
                "in_progress"
                    | "paused"
                    | "interrupted"
                    | "completed"
                    | "cancelled"
                    | "failed"
                    | "unknown"
            )
            && [&self.received_bytes, &self.total_bytes]
                .into_iter()
                .all(|v| v.as_deref().is_none_or(|v| number(v, false)))
    }
    fn same_owner(&self, other: &Self) -> bool {
        self.session == other.session
            && self.id == other.id
            && self.pid == other.pid
            && self.spawn_epoch == other.spawn_epoch
            && self.transfer_id == other.transfer_id
    }
}
fn read(root: &Path) -> Result<(History, Option<safe_paths::FileSnapshot>), String> {
    let snapshot = safe_paths::read_versioned(&root.join(FILE), &[root.to_path_buf()], MAX_BYTES)?;
    let history = match snapshot.as_ref() {
        Some(value) => serde_json::from_slice::<History>(&value.bytes)
            .map_err(|_| "DOWNLOAD_HISTORY_INVALID")?,
        None => History {
            version: 1,
            rows: Vec::new(),
        },
    };
    if history.version != 1
        || history.rows.len() > LIMIT
        || history.rows.iter().any(|row| !row.valid())
    {
        return Err("DOWNLOAD_HISTORY_INVALID".into());
    }
    for (i, row) in history.rows.iter().enumerate() {
        if history.rows[..i].iter().any(|other| row.same_owner(other)||row.receipt_id.is_some()&&row.receipt_id==other.receipt_id) {
            return Err("DOWNLOAD_HISTORY_INVALID".into());
        }
    }
    Ok((history, snapshot))
}
fn publish(
    root: &Path,
    identity: &str,
    previous: Option<&safe_paths::FileSnapshot>,
    history: &History,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(history).map_err(|_| "DOWNLOAD_HISTORY_INVALID")?;
    safe_paths::write_versioned_approved(
        &root.join(FILE),
        &[root.to_path_buf()],
        root,
        identity,
        previous,
        &bytes,
        MAX_BYTES,
        |_, _| Ok(()),
    )?;
    let (_, saved) = read(root)?;
    if saved.is_none_or(|v| v.bytes != bytes) {
        return Err("DOWNLOAD_HISTORY_PUBLICATION_UNCONFIRMED".into());
    }
    Ok(())
}
pub(super) fn inspect(root: &Path, _guard: &MutexGuard<'static, ()>) -> Result<Value, String> {
    let (history, _) = read(root)?;
    Ok(json!({"coverage":"explicit_observations","limit":LIMIT,"rows":history.rows}))
}
pub(super) fn clear(root: &Path, _guard: &MutexGuard<'static, ()>) -> Result<Value, String> {
    let identity =
        safe_paths::directory_identity(root).map_err(|_| "DOWNLOAD_HISTORY_DIRECTORY")?;
    let (old, previous) = read(root)?;
    let history = History {
        version: 1,
        rows: Vec::new(),
    };
    publish(root, &identity, previous.as_ref(), &history)?;
    cleanup(&old.rows,&history.rows);
    Ok(json!({"coverage":"explicit_observations","limit":LIMIT,"rows":[]}))
}
pub(super) fn remember(
    root: &Path,
    _guard: &MutexGuard<'static, ()>,
    session: Uuid,
    id: &str,
    owner: Option<(u32, u64)>,
    tasks: &Value,
) -> Result<(), String> {
    remember_inner(root,session,id,owner,tasks,None)
}
pub(super) fn retain(root:&Path,_guard:&MutexGuard<'static,()>,session:Uuid,id:&str,owner:Option<(u32,u64)>,tasks:&Value,transfer:&str,path:&str)->Result<(),String>{
    remember_inner(root,session,id,owner,tasks,Some((transfer,path)))
}
fn remember_inner(root:&Path,session:Uuid,id:&str,owner:Option<(u32,u64)>,tasks:&Value,retained:Option<(&str,&str)>)->Result<(),String>{
    let instance = tasks["native_instance"]
        .as_str()
        .filter(|v| number(v, true))
        .ok_or("DOWNLOAD_RESULT_INVALID")?;
    let items = tasks["items"]
        .as_array()
        .filter(|v| v.len() <= 64)
        .ok_or("DOWNLOAD_RESULT_INVALID")?;
    if tasks["coverage"] != "since_registration" {
        return Err("DOWNLOAD_RESULT_INVALID".into());
    }
    let observed_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|d| u64::try_from(d.as_millis()).ok())
        .unwrap_or(0);
    let mut rows = Vec::<Row>::new();
    // Only typed, redacted metadata crosses the persistence boundary.
    let optional_string = |item: &Value, key: &str| -> Result<Option<String>, String> {
        match item.get(key) {
            Some(Value::Null) => Ok(None),
            Some(Value::String(s)) => Ok(Some(s.clone())),
            _ => Err("DOWNLOAD_RESULT_INVALID".into()),
        }
    };
    for item in items {
        let transfer_id = item["transfer_id"]
            .as_str()
            .filter(|v| v.split_once(':').is_some_and(|(a, _)| a == instance))
            .ok_or("DOWNLOAD_RESULT_INVALID")?
            .to_owned();
        let row = Row {
            session,
            id: id.to_owned(),
            pid: owner.map(|v| v.0),
            spawn_epoch: owner.map(|v| v.1.to_string()),
            transfer_id,
            name: optional_string(item, "name")?,
            state: item["state"]
                .as_str()
                .ok_or("DOWNLOAD_RESULT_INVALID")?
                .to_owned(),
            received_bytes: optional_string(item, "received_bytes")?,
            total_bytes: optional_string(item, "total_bytes")?,
            observed_at_ms,
            receipt_id:None,
        };
        if !row.valid() || rows.iter().any(|other| row.same_owner(other)) {
            return Err("DOWNLOAD_RESULT_INVALID".into());
        }
        rows.push(row);
    }
    let identity =
        safe_paths::directory_identity(root).map_err(|_| "DOWNLOAD_HISTORY_DIRECTORY")?;
    let (mut history, previous) = read(root)?;
    let old_rows=history.rows.clone();
    for mut row in rows {
        if let Some(old)=history.rows.iter().find(|old|row.same_owner(old)){
            if row.state=="completed"&&row.state==old.state&&row.name==old.name{row.receipt_id=old.receipt_id;}
        }
        history.rows.retain(|old| !row.same_owner(old));
        history.rows.insert(0,row);
    }
    history.rows.truncate(LIMIT);
    if let Some((transfer,path))=retained {
        let row=history.rows.iter_mut().find(|r|r.transfer_id==transfer&&r.session==session&&r.id==id&&r.pid==owner.map(|v|v.0)&&r.spawn_epoch==owner.map(|v|v.1.to_string())&&r.state=="completed").ok_or("DOWNLOAD_TRANSFER_STALE")?;
        let fingerprint=fingerprint(Path::new(path),row.name.as_deref().ok_or("DOWNLOAD_DESTINATION_UNAVAILABLE")?)?;
        let receipt=Receipt{owner:owner_key(row),path:path.to_owned(),fingerprint};
        let encoded=serde_json::to_string(&receipt).map_err(|_|"DOWNLOAD_RECEIPT_INVALID")?;
        if encoded.len()>4096{return Err("DOWNLOAD_RECEIPT_LIMIT".into());}
        let receipt_id=Uuid::new_v4();
        KeyringStore::save_token(&receipt_key(receipt_id),&encoded).map_err(|_|"DOWNLOAD_RECEIPT_KEYRING_UNAVAILABLE")?;
        row.receipt_id=Some(receipt_id);
    }
    publish(root,&identity,previous.as_ref(),&history)?;
    cleanup(&old_rows,&history.rows);
    Ok(())
}
const RETAIN_LIMIT:usize=64*1024*1024;
#[derive(Serialize,Deserialize,PartialEq,Eq)]
struct Fingerprint{identity:String,sha256:String,bytes:usize}
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt{owner:String,path:String,fingerprint:Fingerprint}
fn receipt_key(id:Uuid)->String{format!("download-reopen-v1:{id}")}
fn owner_key(row:&Row)->String{format!("{}:{}:{:?}:{:?}:{}",row.session,row.id,row.pid,row.spawn_epoch,row.transfer_id)}
fn cleanup(old:&[Row],current:&[Row]){
    for id in old.iter().filter_map(|r|r.receipt_id){
        if !current.iter().any(|r|r.receipt_id==Some(id)){let _=KeyringStore::delete_token(&receipt_key(id));}
    }
}
fn checked_path(path:&Path,name:&str)->Result<(),String>{
    use std::path::Component;
    if !path.is_absolute()||path.to_str().is_none_or(|s|s.len()>2048||s.chars().any(char::is_control))
       ||path.file_name().and_then(|s|s.to_str())!=Some(name)||!safe_name(name)
       ||path.components().any(|c|matches!(c,Component::CurDir|Component::ParentDir)){return Err("DOWNLOAD_DESTINATION_UNAVAILABLE".into());}
    #[cfg(target_os="windows")]
    if !matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)))
       ||path.components().any(|c|matches!(c,Component::Normal(n) if n.to_string_lossy().contains(':'))){return Err("DOWNLOAD_DESTINATION_UNAVAILABLE".into());}
    for entry in path.ancestors().filter(|p|p.is_absolute()){
        let meta=std::fs::symlink_metadata(entry).map_err(|_|"DOWNLOAD_DESTINATION_UNAVAILABLE")?;
        if meta.file_type().is_symlink()||(entry==path&&!meta.is_file())||(entry!=path&&!meta.is_dir()){return Err("DOWNLOAD_DESTINATION_UNAVAILABLE".into());}
        #[cfg(target_os="windows")]
        {use std::os::windows::fs::MetadataExt;if meta.file_attributes()&0x400!=0{return Err("DOWNLOAD_DESTINATION_LINK".into());}}
    }
    Ok(())
}
fn fingerprint(path:&Path,name:&str)->Result<Fingerprint,String>{
    checked_path(path,name)?;
    let parent=path.parent().ok_or("DOWNLOAD_DESTINATION_UNAVAILABLE")?;
    let snapshot=safe_paths::read_versioned(path,&[parent.to_path_buf()],RETAIN_LIMIT)?.ok_or("DOWNLOAD_DESTINATION_UNAVAILABLE")?;
    checked_path(path,name)?;
    Ok(Fingerprint{identity:snapshot.identity,sha256:format!("{:x}",Sha256::digest(&snapshot.bytes)),bytes:snapshot.bytes.len()})
}
fn allowed_file(path:&Path)->bool{
    if !matches!(path.extension().and_then(|s|s.to_str()).map(|s|s.to_ascii_lowercase()).as_deref(),
        Some("txt"|"md"|"pdf"|"png"|"jpg"|"jpeg"|"gif"|"webp"|"bmp"|"mp3"|"wav"|"flac"|"ogg"|"mp4"|"mkv"|"webm")){return false;}
    #[cfg(target_os="linux")]
    {use std::os::unix::fs::PermissionsExt;if std::fs::symlink_metadata(path).map_or(true,|m|m.permissions().mode()&0o111!=0){return false;}}
    true
}
pub(super) fn open_saved(root:&Path,_guard:&MutexGuard<'static,()>,receipt_id:&str,operation:&str)->Result<(),String>{
    let id=Uuid::parse_str(receipt_id).map_err(|_|"DOWNLOAD_RECEIPT_INVALID")?;
    let (history,_)=read(root)?;
    let row=history.rows.iter().find(|r|r.receipt_id==Some(id)).ok_or("DOWNLOAD_RECEIPT_STALE")?;
    let encoded=KeyringStore::get_token(&receipt_key(id)).map_err(|_|"DOWNLOAD_RECEIPT_KEYRING_UNAVAILABLE")?;
    if encoded.len()>4096{return Err("DOWNLOAD_RECEIPT_INVALID".into());}
    let receipt:Receipt=serde_json::from_str(&encoded).map_err(|_|"DOWNLOAD_RECEIPT_INVALID")?;
    if receipt.owner!=owner_key(row){return Err("DOWNLOAD_RECEIPT_STALE".into());}
    let path=Path::new(&receipt.path);
    if fingerprint(path,row.name.as_deref().ok_or("DOWNLOAD_RECEIPT_INVALID")?)?!=receipt.fingerprint{return Err("DOWNLOAD_RECEIPT_FILE_CHANGED".into());}
    let target=match operation{"open_file" if allowed_file(path)=>path,"open_folder"=>path.parent().ok_or("DOWNLOAD_DESTINATION_UNAVAILABLE")?,_=>return Err("DOWNLOAD_FILE_TYPE_UNSUPPORTED".into())};
    // System association dispatch is not a filesystem CAS or open-success acknowledgment.
    open::that_detached(target).map_err(|_|"DOWNLOAD_DESKTOP_DISPATCH_FAILED".into())
}
#[cfg(test)]
mod reopen_tests{
    use super::*;
    #[test]fn rejects_relative_and_mismatched_names(){
        assert!(checked_path(Path::new("document.pdf"),"document.pdf").is_err());
        assert!(checked_path(Path::new("/tmp/document.pdf"),"other.pdf").is_err());
        assert!(!allowed_file(Path::new("document.pdf.exe")));
    }
}
