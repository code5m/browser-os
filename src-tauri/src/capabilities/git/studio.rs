//! Unified Git execution for managed repositories and authorized worktrees.
//! Reads never fetch. Writes are one-shot previews pinned to HEAD/index/worktree.
use super::local_readonly::discover_allowed;
use crate::shared::invocation::check_invocation_source;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, Webview};

const OUTPUT_CAP: usize = 1024 * 1024;
const TEXT_CAP: usize = 128 * 1024;
const FILE_CAP: usize = 500;
#[derive(Clone, Deserialize, Serialize)]
pub struct StudioSource {
    pub path: Option<String>,
    pub repo_id: Option<String>,
}
#[derive(Clone, Deserialize, Serialize, Default)]
pub struct StudioInput {
    pub action: String,
    #[serde(default)]
    pub paths: Vec<String>,
    pub target: Option<String>,
    pub message: Option<String>,
    pub content: Option<String>,
    pub revision: Option<String>,
    pub parent: Option<String>,
    pub other: Option<String>,
    pub search: Option<String>,
    pub author: Option<String>,
    pub offset: Option<u32>,
    pub staged: Option<bool>,
    pub strategy: Option<String>,
    pub pr: Option<u32>,
    pub expected_fingerprint: Option<String>,
}
struct Ticket {
    source: StudioSource,
    input: StudioInput,
    fingerprint: String,
    root: PathBuf,
    expires: Instant,
    remote_pin: Option<String>,
}
#[derive(Default)]
pub struct GitStudioRuntime {
    tickets: Mutex<HashMap<String, Ticket>>,
    active: Mutex<HashMap<PathBuf, Arc<AtomicBool>>>,
}
struct ActiveGuard<'a> {
    runtime: &'a GitStudioRuntime,
    root: PathBuf,
}
impl Drop for ActiveGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.runtime.active.lock() {
            active.remove(&self.root);
        }
    }
}

fn resolve(app: &AppHandle, source: &StudioSource) -> Result<PathBuf, String> {
    match (&source.path, &source.repo_id) {
        (Some(path), None) => {
            let (_, context) = discover_allowed(path, &crate::workspace::allowed_roots(app))?;
            Ok(PathBuf::from(context.root))
        }
        (None, Some(id)) => {
            let repo = crate::sync::open_readonly(app, id)?;
            repo.workdir()
                .ok_or_else(|| "GIT_STUDIO_BARE_DENIED".into())
                .and_then(|p| {
                    p.canonicalize()
                        .map_err(|_| "GIT_STUDIO_ROOT_MISSING".into())
                })
        }
        _ => Err("GIT_STUDIO_EXACTLY_ONE_SOURCE".into()),
    }
}
fn safe_path(path: &str) -> Result<(), String> {
    if path.is_empty()
        || path.len() > 4096
        || path.chars().any(|c| c.is_control())
        || path.contains('\\')
        || Path::new(path).is_absolute()
        || Path::new(path)
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
        || Path::new(path)
            .components()
            .any(|c| c.as_os_str() == ".git")
    {
        return Err("GIT_STUDIO_PATH_INVALID".into());
    }
    Ok(())
}
fn paths(input: &StudioInput) -> Result<Vec<String>, String> {
    if input.paths.is_empty() || input.paths.len() > FILE_CAP {
        return Err("GIT_STUDIO_SELECT_PATHS".into());
    }
    let mut result = input.paths.clone();
    result.sort();
    result.dedup();
    for p in &result {
        safe_path(p)?;
    }
    Ok(result)
}
fn check_file(root: &Path, relative: &str, allow_missing: bool) -> Result<PathBuf, String> {
    safe_path(relative)?;
    let path = root.join(relative);
    let mut parent = path.as_path();
    while !parent.exists() {
        parent = parent.parent().ok_or("GIT_STUDIO_PATH_INVALID")?;
    }
    // Windows 下 `canonicalize` 返回 `\\?\` 前缀、且盘符大小写与调用方不同，
    // 直接和原始 root 比前缀会把合法路径判成越界，这里统一走共享的归一化比较。
    let canonical_parent = parent
        .canonicalize()
        .map_err(|_| "GIT_STUDIO_PATH_INVALID")?;
    let authorized_root =
        crate::security_policy::canonical_root(root).map_err(|_| "GIT_STUDIO_ROOT_INVALID")?;
    if !crate::security_policy::within_root(&canonical_parent, &authorized_root) {
        return Err("GIT_STUDIO_PATH_ESCAPE".into());
    }
    match path.symlink_metadata() {
        Ok(meta) if meta.file_type().is_symlink() => Err("GIT_STUDIO_SYMLINK_DENIED".into()),
        Ok(_) => Ok(path),
        Err(e) if allow_missing && e.kind() == std::io::ErrorKind::NotFound => Ok(path),
        Err(_) => Err("GIT_STUDIO_FILE_MISSING".into()),
    }
}
/// Pin the authorized directory before opening a Git Studio worktree file.
/// Never use std::fs::read after a path-only preflight; the parent can be
/// replaced with a symlink/Junction while a worktree operation is underway.
fn read_worktree_file(root: &Path, path: &Path, limit: usize) -> Result<Option<Vec<u8>>, String> {
    let roots = [root.to_path_buf()];
    match crate::capabilities::workspace::safe_paths::read_regular(path, &roots, limit) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::InvalidData => {
            Err("GIT_STUDIO_TEXT_LIMIT".into())
        }
        Err(_) => Err("GIT_STUDIO_FILE_READ".into()),
    }
}
const COMMIT_HOOKS: [&str;5] = ["pre-commit","prepare-commit-msg","commit-msg","post-commit","post-rewrite"];

// Trace2 is execution telemetry, not an authorization signal. Only correlate
// direct child_start/child_exit of this Git process, with the exact hook name.
// Never store or return argv, path, environment, messages or raw Trace2 JSON.
fn commit_hook_receipts(stderr: &str, truncated: bool) -> Value {
    let mut sid: Option<String> = None;
    let mut started = false;
    let mut ended = false;
    let mut valid = !truncated;
    let mut children: HashMap<u64,(String,Option<i64>)> = HashMap::new();
    for line in stderr.lines() {
        let Ok(event) = serde_json::from_str::<Value>(line) else { continue; };
        let Some(kind)=event["event"].as_str() else {continue;};
        let Some(event_sid)=event["sid"].as_str() else {continue;};
        if sid.is_none() && kind=="version" {sid=Some(event_sid.to_owned());}
        if sid.as_deref()!=Some(event_sid) {continue;}
        match kind {
            "start" => {if started {valid=false;} started=true;},
            "exit" => {ended=event["code"].as_i64().is_some();},
            "child_start" if event["child_class"]=="hook" => {
                let Some(name)=event["hook_name"].as_str() else {valid=false;continue;};
                if !COMMIT_HOOKS.contains(&name){continue;}
                let Some(id)=event["child_id"].as_u64() else {valid=false;continue;};
                if children.len()>=256 || children.contains_key(&id){valid=false;continue;}
                children.insert(id,(name.to_owned(),None));
            },
            "child_exit" => {
                if let Some((_,code))=event["child_id"].as_u64().and_then(|id|children.get_mut(&id)){
                    if code.is_some(){valid=false;}
                    *code=event["code"].as_i64();
                    if code.is_none(){valid=false;}
                }
            },
            _=>{}
        }
    }
    let complete=valid && started && ended && children.values().all(|(_,code)|code.is_some());
    let hooks=COMMIT_HOOKS.iter().map(|name|{
        let runs=children.values().filter(|(hook,_)|hook.as_str()==*name).collect::<Vec<_>>();
        let state=if !complete {"unknown"} else if runs.is_empty() {"not_observed"}
            else if runs.iter().any(|(_,code)|code.is_some_and(|code|code!=0)) {"failed"} else {"passed"};
        json!({"name":name,"state":state,"observed_runs":runs.len()})
    }).collect::<Vec<_>>();
    json!({"complete":complete,"hooks":hooks})
}

struct Output {
    code: i32,
    text: String,
    stderr: String,
    hook_receipts: Option<Value>,
}
fn process(
    root: &Path,
    program: &str,
    args: &[String],
    input: Option<&[u8]>,
    index: Option<&Path>,
    cancel: &AtomicBool,
) -> Result<Output, String> {
    process_with_receipts(root,program,args,input,index,cancel,false,None)
}
struct InteractiveRebaseEnv<'a>{todo:&'a str,head:&'a str,source_ref:&'a str,ack:&'a str}
struct RebaseTempDirectory { path:PathBuf, preserve:bool }
impl RebaseTempDirectory {
    fn create(root:&Path)->Result<Self,String>{
        let repository=git2::Repository::open(root).map_err(|_|"GIT_STUDIO_REPOSITORY_MISSING")?;
        let git_dir=repository.path().canonicalize().map_err(|_|"GIT_STUDIO_REBASE_TEMP_UNAVAILABLE")?;
        let path=git_dir.join(format!("browseros-rebase-tmp-{}",uuid::Uuid::new_v4()));
        fs::create_dir(&path).map_err(|_|"GIT_STUDIO_REBASE_TEMP_UNAVAILABLE")?;
        Ok(Self{path,preserve:false})
    }
    fn preserve_if_rebase_in_progress(&mut self,root:&Path){
        self.preserve=git2::Repository::open(root).ok()
            .is_some_and(|repo|repo.state()!=git2::RepositoryState::Clean);
    }
}
impl Drop for RebaseTempDirectory {
    fn drop(&mut self){if !self.preserve{let _=fs::remove_dir(&self.path);}}
}
fn process_with_receipts(
    root: &Path,
    program: &str,
    args: &[String],
    input: Option<&[u8]>,
    index: Option<&Path>,
    cancel: &AtomicBool,
    trace_hooks: bool,
    interactive:Option<InteractiveRebaseEnv<'_>>,
) -> Result<Output,String> {
    if program != "git" && program != "gh" {
        return Err("GIT_STUDIO_PROGRAM_DENIED".into());
    }
    let mut command = Command::new(program);
    if program == "git" {
        command.args(["-c", "core.fsmonitor=false"]);
        // The default `merge` rebase backend cannot create its in-progress state
        // on some Windows filesystems (e.g. a TMPDIR on a secondary drive): it
        // prints "could not mark as interactive: No such file or directory" and
        // still exits 0, silently skipping the rebase. The `apply` backend uses
        // the plain .git/rebase-apply state and reports conflicts correctly.
        if args.first().is_some_and(|a|a=="rebase") {
            let continuing_merge=cfg!(any(target_os="linux",target_os="windows",target_os="macos"))
                && args.iter().any(|a|a=="--continue"||a=="--abort")
                && git2::Repository::open(root).ok().is_some_and(|repo|matches!(repo.state(),
                    git2::RepositoryState::RebaseInteractive|git2::RepositoryState::RebaseMerge));
            command.args(["-c", if interactive.is_some()||continuing_merge {"rebase.backend=merge"}else{"rebase.backend=apply"}]);
        }
    }
    // Git for Windows may place TEMP/TMP on another volume than the
    // repository's .git directory. The interactive merge backend then can
    // report a zero exit while failing to create rebase-merge state. Pin all
    // three temporary-directory variables to a unique directory under the
    // actual Git directory for both start and continuation.
    let mut rebase_temp=if cfg!(target_os="windows")&&program=="git"
        && args.first().is_some_and(|arg|arg=="rebase")
        && (interactive.is_some() || (args.iter().any(|arg|arg=="--continue"||arg=="--abort")
            && git2::Repository::open(root).ok().is_some_and(|repo|matches!(repo.state(),
                git2::RepositoryState::RebaseInteractive|git2::RepositoryState::RebaseMerge)))) {
        Some(RebaseTempDirectory::create(root)?)
    } else {None};
    if let Some(temp)=rebase_temp.as_ref(){
        command.env("TMPDIR",&temp.path).env("TEMP",&temp.path).env("TMP",&temp.path);
    }
    command
        .current_dir(root)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GH_PROMPT_DISABLED", "1")
        .env("GIT_PAGER", "cat")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_LITERAL_PATHSPECS", "1")
        .env("GIT_EDITOR", "true")
        .env("GIT_SEQUENCE_EDITOR", "true")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env_remove("GIT_EXTERNAL_DIFF")
        .env_remove("GIT_CONFIG_PARAMETERS");
    if let Some(index) = index {
        command.env("GIT_INDEX_FILE", index);
    }
    if let Some(plan)=interactive {
        if !cfg!(any(target_os="linux",target_os="windows",target_os="macos"))||program!="git" {return Err("GIT_STUDIO_INTERACTIVE_REBASE_PLATFORM_UNVERIFIED".into());}
        // The shell text is fixed; the only dynamic inputs are native-validated
        // env data. A changed branch, HEAD or worktree aborts the sequence editor.
        const SEQUENCE_EDITOR:&str=r#"sh -c 'head=$(git -c core.fsmonitor=false rev-parse --verify HEAD) && ref=$(git symbolic-ref -q HEAD) && dirty=$(git -c core.fsmonitor=false status --porcelain --untracked-files=all) && test "$head" = "$BROWSEROS_REBASE_HEAD" && test "$ref" = "$BROWSEROS_REBASE_REF" && test -z "$dirty" && printf "%s" "$BROWSEROS_REBASE_TODO" > "$1" && printf "%s\n" "$BROWSEROS_REBASE_ACK" >&2' --"#;
        command.env("GIT_SEQUENCE_EDITOR",SEQUENCE_EDITOR)
            .env("BROWSEROS_REBASE_TODO",plan.todo)
            .env("BROWSEROS_REBASE_HEAD",plan.head)
            .env("BROWSEROS_REBASE_REF",plan.source_ref)
            .env("BROWSEROS_REBASE_ACK",plan.ack);
    }
    if trace_hooks {
        // Explicitly capture this existing commit's Trace2 to the already
        // bounded stderr pipe, not a file or additional hook invocation.
        command.env("GIT_TRACE2_EVENT","2")
            .env("GIT_TRACE2_EVENT_NESTING","1")
            .env_remove("GIT_TRACE2_ENV_VARS")
            .env_remove("GIT_TRACE2_CONFIG_PARAMS")
            .env_remove("GIT_TRACE2_PARENT_SID");
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .spawn()
        .map_err(|_| format!("GIT_STUDIO_{}_UNAVAILABLE", program.to_uppercase()))?;
    let stdout = child.stdout.take().ok_or("GIT_STUDIO_PIPE_FAILED")?;
    let stderr = child.stderr.take().ok_or("GIT_STUDIO_PIPE_FAILED")?;
    let overflow = Arc::new(AtomicBool::new(false));
    let of = overflow.clone();
    let reader = thread::spawn(move || {
        let mut stdout = stdout;
        let mut kept = Vec::new();
        let mut buffer = [0u8; 8192];
        loop {
            match stdout.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => {
                    let count = n.min(OUTPUT_CAP.saturating_sub(kept.len()));
                    kept.extend_from_slice(&buffer[..count]);
                    if count < n {
                        of.store(true, Ordering::Relaxed);
                    }
                }
                Err(_) => break,
            }
        }
        kept
    });
    let error_reader = thread::spawn(move || {
        let mut stderr = stderr;
        let mut kept = Vec::new();
        let mut buffer = [0u8; 8192];
        let mut truncated = false;
        loop {
            match stderr.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => {
                    let count = n.min(OUTPUT_CAP.saturating_sub(kept.len()));
                    kept.extend_from_slice(&buffer[..count]);
                    // Continue draining after the cap: closing the pipe could
                    // change a Git/hook result through SIGPIPE.
                    if count < n { truncated=true; }
                }
                Err(_) => {truncated=true;break;}
            }
        }
        (kept,truncated)
    });
    let bytes = input.unwrap_or_default().to_vec();
    let writer = child.stdin.take().map(|mut stdin| {
        thread::spawn(move || {
            let _ = stdin.write_all(&bytes);
        })
    });
    let deadline = Instant::now() + Duration::from_secs(90);
    let mut interrupted = false;
    let status = loop {
        if cancel.load(Ordering::Relaxed)
            || overflow.load(Ordering::Relaxed)
            || Instant::now() > deadline
        {
            interrupted = true;
            #[cfg(unix)]
            unsafe {
                libc::kill(-(child.id() as i32), libc::SIGKILL);
            }
            let _ = child.kill();
            break child.wait().map_err(|_| "GIT_STUDIO_WAIT_FAILED")?;
        }
        if let Some(status) = child.try_wait().map_err(|_| "GIT_STUDIO_WAIT_FAILED")? {
            break status;
        }
        thread::sleep(Duration::from_millis(20));
    };
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    let bytes = reader.join().map_err(|_| "GIT_STUDIO_READER_FAILED")?;
    let (error_bytes,error_truncated) = error_reader
        .join()
        .map_err(|_| "GIT_STUDIO_READER_FAILED")?;
    if overflow.load(Ordering::Relaxed) {
        return Err("GIT_STUDIO_OUTPUT_LIMIT".into());
    }
    if let Some(temp)=rebase_temp.as_mut(){temp.preserve_if_rebase_in_progress(root);}
    if interrupted {
        return Err("GIT_STUDIO_INTERRUPTED_CHECK_REPOSITORY_STATE".into());
    }
    let text = String::from_utf8(bytes).map_err(|_| "GIT_STUDIO_NON_UTF8_OUTPUT".to_string())?;
    let hook_receipts=if trace_hooks {
        Some(commit_hook_receipts(&String::from_utf8_lossy(&error_bytes),error_truncated))
    } else {None};
    // For traced commits never allow a partial JSON event or raw argv to
    // escape the native owner; the existing commit path reports a safe code.
    let stderr=if trace_hooks {String::new()} else {String::from_utf8_lossy(&error_bytes).trim().to_string()};
    Ok(Output {
        code: status.code().unwrap_or(-1),
        text,
        stderr,
        hook_receipts,
    })
}
fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let args = args.iter().map(|x| x.to_string()).collect::<Vec<_>>();
    let result = process(root, "git", &args, None, None, &AtomicBool::new(false))?;
    if result.code != 0 {
        return Err("GIT_STUDIO_READ_FAILED".into());
    }
    Ok(result.text)
}
fn oid(root: &Path, revision: &str) -> Result<String, String> {
    if revision.is_empty()
        || revision.len() > 240
        || revision.starts_with('-')
        || revision.chars().any(|c| c.is_control())
    {
        return Err("GIT_STUDIO_REVISION_INVALID".into());
    }
    let resolved = git(
        root,
        &[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{revision}^{{commit}}"),
        ],
    )?;
    let resolved = resolved.trim();
    if ![40, 64].contains(&resolved.len()) || !resolved.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("GIT_STUDIO_REVISION_INVALID".into());
    }
    Ok(resolved.into())
}
// Distinguish object identity from free-text grep. Never resolve a short
// hash through a potentially same-named ref or peel a tag to a different hash.
fn exact_history_hash(root: &Path, prefix: &str) -> Result<String, String> {
    if !(4..=64).contains(&prefix.len()) || !prefix.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("GIT_STUDIO_HASH_INVALID".into());
    }
    let prefix = prefix.to_ascii_lowercase();
    let result = git(root, &["rev-parse", &format!("--disambiguate={prefix}")])?;
    let objects = result.lines().filter(|v| !v.is_empty()).collect::<Vec<_>>();
    let sha = match objects.as_slice() {
        [] => return Err("GIT_STUDIO_HASH_NOT_FOUND".into()),
        [sha] => *sha,
        _ => return Err("GIT_STUDIO_HASH_AMBIGUOUS".into()),
    };
    if ![40,64].contains(&sha.len()) || !sha.starts_with(prefix.as_str()) ||
        !sha.bytes().all(|b| b.is_ascii_hexdigit()) || git(root,&["cat-file","-t",sha])?.trim() != "commit" {
        return Err("GIT_STUDIO_HASH_NOT_COMMIT".into());
    }
    Ok(sha.to_string())
}
fn history_date_bounds(value: &str) -> Result<(i64,i64), String> {
    let raw = value.strip_prefix("date:").ok_or("GIT_STUDIO_DATE_INVALID")?;
    if raw.len() != 10 || !raw.bytes().enumerate().all(|(i,b)| if i==4 || i==7 { b==b'-' } else { b.is_ascii_digit() }) {
        return Err("GIT_STUDIO_DATE_INVALID".into());
    }
    let date=chrono::NaiveDate::parse_from_str(raw,"%Y-%m-%d").map_err(|_|"GIT_STUDIO_DATE_INVALID")?;
    let start=date.and_hms_opt(0,0,0).ok_or("GIT_STUDIO_DATE_INVALID")?.and_utc().timestamp();
    let end=date.and_hms_opt(23,59,59).ok_or("GIT_STUDIO_DATE_INVALID")?.and_utc().timestamp();
    Ok((start,end))
}
fn status(root: &Path) -> Result<Vec<Value>, String> {
    let raw = git(
        root,
        &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    )?;
    let mut records = raw.split('\0').filter(|s| !s.is_empty());
    let mut result = Vec::new();
    while let Some(record) = records.next() {
        if record.len() < 4 || !record.is_char_boundary(3) {
            return Err("GIT_STUDIO_STATUS_INVALID".into());
        }
        let x = &record[0..1];
        let y = &record[1..2];
        let path = &record[3..];
        let original = if x == "R" || x == "C" || y == "R" || y == "C" {
            records.next()
        } else {
            None
        };
        result.push(json!({"path":path,"original":original,"index":x,"worktree":y,"staged":x!=" " && x!="?","unstaged":y!=" ","conflicted":x=="U"||y=="U"||["AA","DD"].contains(&&record[..2])}));
        if result.len() > FILE_CAP {
            return Err("GIT_STUDIO_FILE_LIMIT".into());
        }
    }
    Ok(result)
}
fn snapshot(root: &Path) -> Result<String, String> {
    let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
    let mut hash = Sha256::new();
    let head = match repo.head() {
        Ok(head) => Some(head),
        Err(error) if error.code() == git2::ErrorCode::UnbornBranch => None,
        Err(_) => return Err("GIT_STUDIO_HEAD_READ_FAILED".into()),
    };
    hash.update(
        head.as_ref()
            .and_then(|head| head.target())
            .map(|oid| oid.to_string())
            .unwrap_or_default(),
    );
    hash.update(format!("{:?}", repo.state()));
    if let Some(head) = head {
        hash.update(head.name().map_err(|_| "GIT_STUDIO_HEAD_INVALID")?);
    }
    hash.update(git(root, &["config", "--local", "--null", "--list"])?);
    let index_path = repo.path().join("index");
    if index_path.exists() {
        let meta = fs::metadata(&index_path).map_err(|_| "GIT_STUDIO_INDEX_READ")?;
        if meta.len() > 32 * 1024 * 1024 {
            return Err("GIT_STUDIO_INDEX_LIMIT".into());
        }
        hash.update(fs::read(index_path).map_err(|_| "GIT_STUDIO_INDEX_READ")?);
    }
    let changes = status(root)?;
    let mut total = 0u64;
    for change in changes {
        let relative = change["path"].as_str().ok_or("GIT_STUDIO_STATUS_INVALID")?;
        hash.update(relative.as_bytes());
        hash.update(change.to_string());
        let path = check_file(root, relative, true)?;
        let contents = match read_worktree_file(root, &path, 8 * 1024 * 1024) {
            Ok(Some(bytes)) => bytes,
            Ok(None) => {
                hash.update(b"missing");
                continue;
            }
            Err(error) if error == "GIT_STUDIO_TEXT_LIMIT" => {
                return Err("GIT_STUDIO_PREVIEW_CONTENT_LIMIT".into())
            }
            Err(error) => return Err(error),
        };
        total += contents.len() as u64;
        if total > 32 * 1024 * 1024 {
            return Err("GIT_STUDIO_PREVIEW_CONTENT_LIMIT".into());
        }
        hash.update((contents.len() as u64).to_be_bytes());
        #[cfg(unix)]
        {
            // Metadata is no-follow and never used as an authorization
            // decision; the actual bytes were read through a pinned dirfd.
            use std::os::unix::fs::PermissionsExt;
            let meta = fs::symlink_metadata(&path).map_err(|_| "GIT_STUDIO_FILE_READ")?;
            if !meta.is_file() {
                return Err("GIT_STUDIO_SUBMODULE_OR_DIRECTORY_CHANGED".into());
            }
            hash.update(meta.permissions().mode().to_be_bytes());
        }
        hash.update(&contents);
    }
    Ok(format!("{:x}", hash.finalize()))
}
fn is_clean(root: &Path) -> Result<(), String> {
    let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
    if repo.state() != git2::RepositoryState::Clean || !status(root)?.is_empty() {
        return Err("GIT_STUDIO_CLEAN_WORKTREE_REQUIRED".into());
    }
    Ok(())
}
fn branch(root: &Path, name: &str) -> Result<(), String> {
    if name == "HEAD" || name.starts_with('-') || name.len() > 200 {
        return Err("GIT_STUDIO_BRANCH_INVALID".into());
    }
    git(root, &["check-ref-format", "--branch", name]).map(|_| ())
}
fn origin(root: &Path) -> Result<String, String> {
    let remote = git(root, &["remote", "get-url", "origin"])?;
    let raw = remote.trim();
    if raw.starts_with("https://") {
        let url = url::Url::parse(raw).map_err(|_| "GIT_STUDIO_ORIGIN_INVALID")?;
        if !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("GIT_STUDIO_ORIGIN_CREDENTIALS_DENIED".into());
        }
    } else if !(raw.starts_with("git@") && raw.contains(':')) && !raw.starts_with("ssh://git@") {
        return Err("GIT_STUDIO_ORIGIN_PROTOCOL_DENIED".into());
    }
    Ok(raw.into())
}
// Commit lists are bounded and derived only from the authorized local repository.
fn bounded_commit_list(root: &Path, range: &str, reverse: bool) -> Result<(Vec<Value>, bool), String> {
    let mut args = vec!["log", "--no-show-signature", "--topo-order", "--max-count=101", "--format=%H%x09%s"];
    if reverse { args.push("--reverse"); }
    args.extend([range, "--"]);
    let output = git(root, &args)?;
    let mut rows = Vec::new();
    for line in output.lines() {
        let (sha, title) = line.split_once('\t').ok_or("GIT_STUDIO_COMMIT_LIST_INVALID")?;
        if ![40, 64].contains(&sha.len()) || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("GIT_STUDIO_COMMIT_LIST_INVALID".into());
        }
        rows.push(json!({"oid":sha,"summary":title}));
    }
    let truncated = rows.len() > 100;
    if truncated { rows.clear(); }
    Ok((rows, truncated))
}

// The local preview does not contact the network. Live verification is an
// explicit user action; it reads the exact remote ref without fetching objects.
fn parse_remote_head(text: &str, expected: &str) -> Result<Option<String>, String> {
    let mut lines = text.lines().filter(|line| !line.trim().is_empty());
    let Some(line) = lines.next() else { return Ok(None); };
    let (sha, name) = line.split_once('\t').ok_or("GIT_STUDIO_REMOTE_REF_INVALID")?;
    if lines.next().is_some() || name != expected || ![40,64].contains(&sha.len())
        || !sha.bytes().all(|b|b.is_ascii_hexdigit()) {
        return Err("GIT_STUDIO_REMOTE_REF_INVALID".into());
    }
    Ok(Some(sha.to_ascii_lowercase()))
}
fn push_preview_plan(root: &Path) -> Result<Value, String> {
    push_preview_plan_with_remote(root, false)
}
fn push_preview_plan_with_remote(root: &Path, verify_remote: bool) -> Result<Value, String> {
    let fetch_url = origin(root)?;
    let push_urls = git(root, &["remote", "get-url", "--push", "--all", "origin"])?;
    let head_ref = git(root, &["symbolic-ref", "--quiet", "HEAD"])?;
    let head_ref = head_ref.trim();
    let branch = head_ref.strip_prefix("refs/heads/").ok_or("GIT_STUDIO_DETACHED_HEAD")?;
    let head = oid(root, "HEAD")?;
    let expected_upstream = format!("refs/remotes/origin/{branch}");
    let upstream_ref = git(root, &["rev-parse", "--symbolic-full-name", "@{upstream}"]).ok().map(|s|s.trim().to_owned());
    // Include endpoint identity in the ticket comparison without returning URL text.
    let endpoint_pin = format!("{:x}", Sha256::digest(format!("{fetch_url}\n{push_urls}").as_bytes()));
    let mut plan = json!({"state":"unknown","source_oid":head,"source_ref":head_ref,
        "remote":"origin","upstream_ref":upstream_ref,"remote_verified":false,
        "endpoint_pin":endpoint_pin,"commits":[]});
    if push_urls.lines().count() != 1 || push_urls.trim() != fetch_url {
        plan["reason"] = json!("推送地址与抓取地址不一致或有多个推送地址，不能用本地跟踪引用推断。");
        if verify_remote { return Err("GIT_STUDIO_REMOTE_ENDPOINT_MISMATCH".into()); }
        return Ok(plan);
    }
    if verify_remote {
        // A configured mirror can send unrelated refs; do not advertise a
        // verified single-branch push for that configuration.
        let mirror = process(root,"git",&["config".into(),"--bool".into(),"--get".into(),"remote.origin.mirror".into()],None,None,&AtomicBool::new(false))?;
        if mirror.code == 0 && mirror.text.trim() != "false" {
            return Err("GIT_STUDIO_REMOTE_MIRROR_UNSUPPORTED".into());
        }
        if mirror.code != 0 && mirror.code != 1 {
            return Err("GIT_STUDIO_REMOTE_CONFIG_UNKNOWN".into());
        }
        // Ref name comes from symbolic HEAD, not free-form UI text.
        let answer = git(root, &["ls-remote", "--refs", "origin", head_ref])
            .map_err(|_| "GIT_STUDIO_REMOTE_VERIFY_FAILED")?;
        let remote_head = parse_remote_head(&answer, head_ref)?;
        plan["remote_verified"] = json!(true);
        plan["remote_ref"] = json!(head_ref);
        plan["remote_oid"] = json!(remote_head.as_deref());
        plan["remote_branch_exists"] = json!(remote_head.is_some());
        let range = if let Some(sha) = remote_head.as_deref() {
            if oid(root,sha).ok().as_deref() != Some(sha) {
                plan["reason"] = json!("远端提交已核实，但本地没有该对象，请先 Fetch 后重新预览。");
                return Ok(plan);
            }
            let ancestry = process(root,"git",&["merge-base".into(),"--is-ancestor".into(),sha.into(),head.clone()],None,None,&AtomicBool::new(false))?;
            if ancestry.code == 1 {
                plan["state"] = json!("diverged");
                plan["reason"] = json!("远端不是本地 HEAD 的祖先，普通推送会被拒绝；请先整合远端。");
                return Ok(plan);
            } else if ancestry.code != 0 { return Err("GIT_STUDIO_REMOTE_ANCESTRY_UNKNOWN".into()); }
            format!("{sha}..{head}")
        } else {
            // New remote branch: enumerate local history, bounded at 100.
            head.clone()
        };
        match bounded_commit_list(root,&range,false) {
            Ok((rows,false)) => { plan["state"]=json!("known"); plan["commits"]=json!(rows); }
            Ok((_,true)) => { plan["state"]=json!("limited"); plan["reason"]=json!("远端已核实，但待发提交超过 100 笔。"); }
            Err(_) => { plan["reason"]=json!("远端已核实，但本地历史清单读取失败。"); }
        }
        return Ok(plan);
    }
    if upstream_ref.as_deref() != Some(expected_upstream.as_str()) {
        plan["reason"] = json!("没有同名 origin 上游，无法确定待发提交。");
        return Ok(plan);
    }
    let upstream = match oid(root, &expected_upstream) {
        Ok(sha) => sha,
        Err(_) => {
            plan["reason"] = json!("本地上游引用尚未取得。");
            return Ok(plan);
        }
    };
    let range = format!("{upstream}..{head}");
    plan["upstream_oid"] = json!(upstream);
    match bounded_commit_list(root, &range, false) {
        Ok((rows, false)) => {
            plan["state"] = json!("known");
            plan["commits"] = json!(rows);
        }
        Ok((_, true)) => {
            plan["state"] = json!("limited");
            plan["reason"] = json!("待发提交超过 100 笔，无法提供完整预览。");
        }
        Err(_) => { plan["reason"] = json!("本地历史清单读取失败。"); }
    }
    Ok(plan)
}

// Read-only plan. Interactive execution uses the existing Git merge backend
// and a fixed, environment-bound sequence editor on supported desktop OSes.
fn rebase_read_plan(root: &Path, target: &str) -> Result<Value, String> {
    is_clean(root)?;
    let source_ref = git(root, &["symbolic-ref", "--quiet", "HEAD"])?;
    let head = oid(root, "HEAD")?;
    let upstream = oid(root, target)?;
    if !git(root, &["branch", "-r", "--contains", "HEAD"])?.trim().is_empty() {
        return Err("GIT_STUDIO_PUBLISHED_REBASE_DENIED".into());
    }
    git(root, &["merge-base", &upstream, &head])?;
    let range = format!("{upstream}..{head}");
    if !git(root, &["rev-list", "--max-count=1", "--min-parents=2", &range])?.trim().is_empty() {
        return Err("GIT_STUDIO_REBASE_PLAN_MERGES_UNSUPPORTED".into());
    }
    let (rows, truncated) = bounded_commit_list(root, &range, true)?;
    if truncated { return Err("GIT_STUDIO_REBASE_PLAN_LIMIT".into()); }
    if !source_ref.trim().starts_with("refs/heads/"){return Err("GIT_STUDIO_DETACHED_HEAD".into());}
    // HEAD alone is not enough: reject a plan containing even an earlier
    // commit reachable through any locally observed remote-tracking ref.
    let private=git(root,&["rev-list","--max-count=101",&range,"--not","--remotes"])?;
    let private_set:HashSet<&str>=private.lines().filter(|line|!line.is_empty()).collect();
    if rows.iter().any(|row|row["oid"].as_str().is_none_or(|sha|!private_set.contains(sha))){
        return Err("GIT_STUDIO_PUBLISHED_REBASE_DENIED".into());
    }
    Ok(json!({"source_ref":source_ref.trim(),"source_oid":head,"target":target,
        "target_oid":upstream,"commits":rows,"execution_supported":cfg!(any(target_os="linux",target_os="windows",target_os="macos")),
        "remote_tracking_only":true}))
}

fn validate_interactive_rebase(root:&Path,input:&StudioInput)->Result<Value,String>{
    if !cfg!(any(target_os="linux",target_os="windows",target_os="macos")){return Err("GIT_STUDIO_INTERACTIVE_REBASE_PLATFORM_UNVERIFIED".into());}
    if !input.paths.is_empty(){return Err("GIT_STUDIO_REBASE_PLAN_INVALID".into());}
    let requested:Value=serde_json::from_str(input.content.as_deref().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?)
        .map_err(|_|"GIT_STUDIO_REBASE_PLAN_INVALID")?;
    let current=rebase_read_plan(root,input.target.as_deref().unwrap_or(""))?;
    for key in ["source_ref","source_oid","target_oid"]{
        if requested[key]!=current[key]{return Err("GIT_STUDIO_REBASE_PLAN_CHANGED".into());}
    }
    let actual=current["commits"].as_array().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?;
    let planned=requested["rows"].as_array().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?;
    if actual.is_empty()||actual.len()!=planned.len()||actual.len()>100{return Err("GIT_STUDIO_REBASE_PLAN_INVALID".into());}
    let mut rows=Vec::new();
    let mut seen=HashSet::new();
    let mut kept=0usize;
    let mut message_bytes=0usize;
    for item in planned{
        let sha=item["oid"].as_str().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?;
        let commit=actual.iter().find(|row|row["oid"].as_str()==Some(sha)).ok_or("GIT_STUDIO_REBASE_PLAN_CHANGED")?;
        if !seen.insert(sha){return Err("GIT_STUDIO_REBASE_PLAN_INVALID".into());}
        let action=item["action"].as_str().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?;
        let description=match action{
            "pick" => {kept+=1;None},
            "drop" => None,
            "squash" if kept>0 => None,
            "reword" => {
                kept+=1;
                let msg=item["description"].as_str().ok_or("GIT_STUDIO_REBASE_MESSAGE_INVALID")?;
                if msg.trim().is_empty()||msg.contains('\0')||msg.len()>8000{return Err("GIT_STUDIO_REBASE_MESSAGE_INVALID".into());}
                message_bytes+=msg.len();
                if message_bytes>16000{return Err("GIT_STUDIO_REBASE_MESSAGE_LIMIT".into());}
                Some(msg)
            },
            _=>return Err("GIT_STUDIO_REBASE_PLAN_INVALID".into())
        };
        rows.push(json!({"oid":sha,"summary":commit["summary"],"action":action,"description":description}));
    }
    // All-drop would move the branch to the upstream without a kept commit.
    // This is intentionally outside the bounded interactive route.
    if kept==0{return Err("GIT_STUDIO_REBASE_PLAN_ALL_DROP_DENIED".into());}
    Ok(json!({"source_ref":current["source_ref"],"source_oid":current["source_oid"],"target_oid":current["target_oid"],
        "target":current["target"],"rows":rows,"expected_commits":kept,"remote_tracking_only":true}))
}

// Produce a native-only todo. Never splice an arbitrary user command into it.
// Reword uses a fixed Git amend command with the description encoded solely as
// octal bytes. Keeping that data in the todo (not a temporary message file)
// allows Git's existing rebase continuation to resume after a conflict.
fn interactive_rebase_todo(plan:&Value)->Result<String,String>{
    let mut todo=String::new();
    let rows=plan["rows"].as_array().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?;
    for row in rows{
        let sha=row["oid"].as_str().ok_or("GIT_STUDIO_REBASE_PLAN_INVALID")?;
        if ![40,64].contains(&sha.len())||!sha.bytes().all(|b|b.is_ascii_hexdigit()){
            return Err("GIT_STUDIO_REBASE_PLAN_INVALID".into());
        }
        match row["action"].as_str(){
            Some("pick")=>todo.push_str(&format!("pick {sha}\n")),
            Some("drop")=>todo.push_str(&format!("drop {sha}\n")),
            Some("squash")=>todo.push_str(&format!("squash {sha}\n")),
            Some("reword")=>{
                let msg=row["description"].as_str().ok_or("GIT_STUDIO_REBASE_MESSAGE_INVALID")?;
                if msg.contains('\0')||msg.len()>8000||msg.trim().is_empty(){return Err("GIT_STUDIO_REBASE_MESSAGE_INVALID".into());}
                let mut encoded=String::new();
                for byte in msg.bytes(){encoded.push_str(&format!("\\0{:03o}",byte));}
                todo.push_str(&format!("pick {sha}\nexec printf '%b' '{encoded}' | git -c core.fsmonitor=false commit --amend --only --cleanup=verbatim -F -\n"));
            },
            _=>return Err("GIT_STUDIO_REBASE_PLAN_INVALID".into())
        }
        if todo.len()>100000{return Err("GIT_STUDIO_REBASE_MESSAGE_LIMIT".into());}
    }
    Ok(todo)
}

fn execute_interactive_rebase(root:&Path,pin:Option<&str>,cancel:&AtomicBool)->Result<Value,String>{
    if !cfg!(target_os="linux"){return Err("GIT_STUDIO_INTERACTIVE_REBASE_PLATFORM_UNVERIFIED".into());}
    let plan:Value=serde_json::from_str(pin.ok_or("GIT_STUDIO_PIN_MISSING")?).map_err(|_|"GIT_STUDIO_REBASE_PLAN_INVALID")?;
    let head=plan["source_oid"].as_str().ok_or("GIT_STUDIO_PIN_MISSING")?;
    let source_ref=plan["source_ref"].as_str().ok_or("GIT_STUDIO_PIN_MISSING")?;
    let target=plan["target_oid"].as_str().ok_or("GIT_STUDIO_PIN_MISSING")?;
    is_clean(root)?;
    if oid(root,"HEAD")?!=head||git(root,&["symbolic-ref","--quiet","HEAD"])?.trim()!=source_ref||
        oid(root,target)?!=target{return Err("GIT_STUDIO_REBASE_PLAN_CHANGED".into());}
    let todo=interactive_rebase_todo(&plan)?;
    let args=["rebase","--interactive","--force-rebase","--no-rebase-merges","--no-autostash",
        "--no-autosquash","--no-update-refs","--reapply-cherry-picks","--keep-empty","--empty=keep",
        "--reschedule-failed-exec",target].iter().map(|x|x.to_string()).collect::<Vec<_>>();
    if cancel.load(Ordering::Relaxed){return Err("GIT_STUDIO_INTERRUPTED_CHECK_REPOSITORY_STATE".into());}
    // The editor acknowledges its own successful write. This is diagnostic
    // evidence (not a security/authorization token); a skipped editor cannot
    // yield a successful plan just because Git exited zero.
    let ack=format!("BROWSEROS_REBASE_PLAN_WRITTEN:{}",uuid::Uuid::new_v4());
    let output=process_with_receipts(root,"git",&args,None,None,cancel,false,
        Some(InteractiveRebaseEnv{todo:&todo,head,source_ref,ack:&ack}))?;
    let plan_written=output.stderr.lines().filter(|line|line.trim()==ack.as_str()).count()==1;
    let state=git2::Repository::open(root).map(|repo|format!("{:?}",repo.state())).unwrap_or_else(|_|"Unknown".into());
    let final_head=oid(root,"HEAD").ok();
    // A process exit of zero is not enough to claim the planned history was
    // rewritten. Verify target ancestry, branch identity, clean state and count.
    let verified=output.code==0&&plan_written&&state=="Clean"&&is_clean(root).is_ok()
        &&git(root,&["symbolic-ref","--quiet","HEAD"]).ok().is_some_and(|value|value.trim()==source_ref)
        &&final_head.as_deref().is_some_and(|value|git(root,&["merge-base",target,value]).ok().is_some_and(|base|base.trim()==target))
        &&git(root,&["rev-list","--count",&format!("{target}..HEAD")]).ok()
            .and_then(|value|value.trim().parse::<u64>().ok())==plan["expected_commits"].as_u64();
    Ok(json!({"success":verified,"action":"rebase_interactive","exit_code":output.code,
        "state":state,"head":final_head,"sequence_editor_observed":plan_written,"recovery_required":!verified,
        "message":if verified{"GIT_STUDIO_INTERACTIVE_REBASE_COMPLETED"}else{"GIT_STUDIO_INTERACTIVE_REBASE_INSPECT_STATE"}}))
}

fn commit_hook_status(root: &Path) -> Result<Value, String> {
    let repo_root = fs::canonicalize(root).map_err(|_|"GIT_STUDIO_REPOSITORY_MISSING")?;
    let location = git(root, &["rev-parse","--git-path","hooks"])?;
    let location = PathBuf::from(location.trim());
    let directory = if location.is_absolute() { location } else { root.join(location) };
    let allowed_directory = fs::canonicalize(&directory).ok().filter(|path|path.starts_with(&repo_root));
    let parent_allowed = directory.parent().and_then(|path|fs::canonicalize(path).ok())
        .is_some_and(|path|path.starts_with(&repo_root));
    let absent_directory = parent_allowed && fs::symlink_metadata(&directory)
        .err().is_some_and(|error|error.kind()==std::io::ErrorKind::NotFound);
    let mut rows = Vec::new();
    for name in COMMIT_HOOKS {
        let state = if let Some(path) = allowed_directory.as_ref() {
            match fs::symlink_metadata(path.join(name)) {
                Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::PermissionsExt;
                        if metadata.permissions().mode() & 0o111 == 0 {"non_executable"} else {"configured"}
                    }
                    #[cfg(not(unix))]
                    {"configured"}
                }
                Ok(_) => "unknown",
                Err(error) if error.kind()==std::io::ErrorKind::NotFound => "not_configured",
                Err(_) => "unknown",
            }
        } else if absent_directory { "not_configured" } else { "unknown" };
        rows.push(json!({"name":name,"state":state}));
    }
    Ok(json!({"hooks":rows,"executed":false}))
}

fn slug(root: &Path) -> Result<String, String> {
    let remote = origin(root)?;
    let tail = remote
        .strip_prefix("https://github.com/")
        .or_else(|| remote.strip_prefix("git@github.com:"))
        .or_else(|| remote.strip_prefix("ssh://git@github.com/"))
        .ok_or("GIT_STUDIO_GITHUB_ONLY")?;
    let tail = tail.trim_end_matches('/').trim_end_matches(".git");
    let parts: Vec<_> = tail.split('/').collect();
    if parts.len() != 2
        || parts.iter().any(|p| {
            p.is_empty()
                || !p
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        })
    {
        return Err("GIT_STUDIO_GITHUB_REPO_INVALID".into());
    }
    Ok(tail.into())
}
fn gh(root: &Path, args: &[&str]) -> Result<Value, String> {
    let args = args.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let out = process(root, "gh", &args, None, None, &AtomicBool::new(false))?;
    if out.code != 0 {
        return Err("GIT_STUDIO_GITHUB_AUTH_OR_API_FAILED".into());
    }
    serde_json::from_str(&out.text).map_err(|_| "GIT_STUDIO_GITHUB_JSON_FAILED".into())
}
/// GraphQL CheckRun and legacy StatusContext have different success fields.
/// Missing fields, neutral and skipped checks are never treated as success.
pub(crate) fn studio_check_passed(check: &Value) -> bool {
    if check.get("status").is_some() || check.get("conclusion").is_some() {
        check["status"] == "COMPLETED" && check["conclusion"] == "SUCCESS"
    } else {
        check["state"] == "SUCCESS"
    }
}
fn pr_pin(root: &Path, number: u32) -> Result<String, String> {
    if number == 0 {
        return Err("GIT_STUDIO_PR_INVALID".into());
    }
    let repo = slug(root)?;
    let n = number.to_string();
    let pr = gh(
        root,
        &[
            "pr",
            "view",
            &n,
            "--repo",
            &repo,
            "--json",
            "state,isDraft,mergeStateStatus,reviewDecision,statusCheckRollup,headRefOid",
        ],
    )?;
    if pr["state"] != "OPEN"
        || pr["isDraft"] != false
        || pr["mergeStateStatus"] != "CLEAN"
        || pr["reviewDecision"] == "CHANGES_REQUESTED"
        || pr["reviewDecision"] == "REVIEW_REQUIRED"
    {
        return Err("GIT_STUDIO_PR_NOT_READY".into());
    }
    let checks = pr["statusCheckRollup"]
        .as_array()
        .ok_or("GIT_STUDIO_CI_MISSING")?;
    if checks.is_empty() || checks.iter().any(|c| !studio_check_passed(c)) {
        return Err("GIT_STUDIO_CI_NOT_PASSED".into());
    }
    let head = pr["headRefOid"]
        .as_str()
        .ok_or("GIT_STUDIO_PR_HEAD_MISSING")?;
    if head.len() != 40 || !head.bytes().all(|x| x.is_ascii_hexdigit()) {
        return Err("GIT_STUDIO_PR_HEAD_INVALID".into());
    }
    if repo == "code5m/browser-os" {
        let runs = gh(
            root,
            &[
                "api",
                &format!(
                    "repos/{repo}/actions/runs?head_sha={head}&event=pull_request&per_page=100"
                ),
            ],
        )?;
        let runs = runs["workflow_runs"]
            .as_array()
            .ok_or("GIT_STUDIO_FULL_VALIDATION_MISSING")?;
        let run = runs
            .iter()
            .find(|r| r["name"] == "BrowserOS Full Validation" && r["head_sha"] == head)
            .ok_or("GIT_STUDIO_FULL_VALIDATION_MISSING")?;
        if run["status"] != "completed" || run["conclusion"] != "success" {
            return Err("GIT_STUDIO_FULL_VALIDATION_NOT_PASSED".into());
        }
        let id = run["id"].as_u64().ok_or("GIT_STUDIO_CI_ID_INVALID")?;
        let jobs = gh(
            root,
            &[
                "api",
                &format!("repos/{repo}/actions/runs/{id}/jobs?per_page=100"),
            ],
        )?;
        let jobs = jobs["jobs"]
            .as_array()
            .ok_or("GIT_STUDIO_PREMERGE_MISSING")?;
        let validate = jobs
            .iter()
            .find(|j| j["name"] == "validate" && j["conclusion"] == "success")
            .ok_or("GIT_STUDIO_PREMERGE_MISSING")?;
        let steps = validate["steps"]
            .as_array()
            .ok_or("GIT_STUDIO_PREMERGE_MISSING")?;
        for name in [
            "Full pre-merge gate",
            "Rust check",
            "Rust tests",
            "Packaged GUI cold-start acceptance",
            "Full Tauri GUI regression",
        ] {
            if !steps.iter().any(|s| {
                s["name"] == name && s["status"] == "completed" && s["conclusion"] == "success"
            }) {
                return Err("GIT_STUDIO_PREMERGE_NOT_EXECUTED".into());
            }
        }
    }
    Ok(head.into())
}
fn parse_compare_paths(records: &str) -> Result<Vec<Value>, String> {
    if !records.is_empty() && !records.ends_with('\0') {
        return Err("GIT_STUDIO_COMPARE_FILES_FORMAT".into());
    }
    let parts = records.split_terminator('\0').collect::<Vec<_>>();
    if parts.len() > FILE_CAP * 3 {
        return Err("GIT_STUDIO_COMPARE_FILES_FORMAT".into());
    }
    let mut files = Vec::new();
    let mut index = 0;
    while index < parts.len() {
        let status = parts[index];
        index += 1;
        let mut bytes = status.bytes();
        let kind = bytes.next().ok_or("GIT_STUDIO_COMPARE_FILES_FORMAT")?;
        if !b"ACDMRTUXB".contains(&kind) || !bytes.all(|b| b.is_ascii_digit()) {
            return Err("GIT_STUDIO_COMPARE_FILES_FORMAT".into());
        }
        let previous = if matches!(kind, b'R' | b'C') {
            let path = *parts.get(index).ok_or("GIT_STUDIO_COMPARE_FILES_FORMAT")?;
            safe_path(path)?;
            index += 1;
            Some(path)
        } else {
            None
        };
        let path = *parts.get(index).ok_or("GIT_STUDIO_COMPARE_FILES_FORMAT")?;
        safe_path(path)?;
        index += 1;
        files.push(json!({"status":status,"path":path,"previous_path":previous}));
        if files.len() > FILE_CAP {
            return Err("GIT_STUDIO_COMPARE_FILES_FORMAT".into());
        }
    }
    Ok(files)
}

fn read(root: &Path, input: &StudioInput) -> Result<Value, String> {
    let selected = input.paths.first().map(String::as_str);
    if let Some(p) = selected {
        check_file(root, p, true)?;
    }
    match input.action.as_str() {
        "rebase_plan" => rebase_read_plan(root, input.target.as_deref().unwrap_or("")),
        "commit_hook_status" => commit_hook_status(root),
        "status" => {
            let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
            let head = match repo.head() {
                Ok(head) => Some(head),
                Err(error) if error.code() == git2::ErrorCode::UnbornBranch => None,
                Err(_) => return Err("GIT_STUDIO_HEAD_READ_FAILED".into()),
            };
            let name = match head.as_ref() {
                Some(head) => head.shorthand().map_err(|_| "GIT_STUDIO_HEAD_INVALID")?,
                None => "(unborn)",
            };
            let branches = git(
                root,
                &[
                    "for-each-ref",
                    "--format=%(refname:short)%09%(upstream:short)%09%(upstream:track)%09%(refname)",
                    "refs/heads",
                    "refs/remotes",
                ],
            )?;
            Ok(
                json!({"root":root,"branch":name,"head":head.as_ref().and_then(|h|h.target()).map(|h|h.to_string()),"state":format!("{:?}",repo.state()),"files":status(root)?,"branches":branches.lines().map(|s|s.split('\t').collect::<Vec<_>>()).collect::<Vec<_>>() }),
            )
        }
        "diff" => {
            let mut args = vec!["diff", "--no-ext-diff", "--no-textconv", "--unified=3"];
            if input.staged.unwrap_or(false) {
                args.push("--cached");
            }
            args.push("--");
            if let Some(p) = selected {
                args.push(p);
            }
            Ok(json!({"patch":git(root,&args)?}))
        }
        "file" => {
            let basis = snapshot(root)?;
            let p = selected.ok_or("GIT_STUDIO_SELECT_FILE")?;
            let file = check_file(root, p, true)?;
            let working = match read_worktree_file(root, &file, TEXT_CAP)? {
                Some(bytes) => String::from_utf8(bytes).map_err(|_| "GIT_STUDIO_BINARY_FILE")?,
                None => String::new(),
            };
            let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
            let index = repo.index().map_err(|_| "GIT_STUDIO_INDEX_READ")?;
            let blob_text = |id: git2::Oid| -> Result<String, String> {
                let blob = repo.find_blob(id).map_err(|_| "GIT_STUDIO_BLOB_READ")?;
                if blob.size() > TEXT_CAP || blob.is_binary() {
                    return Err("GIT_STUDIO_TEXT_LIMIT_OR_BINARY".into());
                }
                String::from_utf8(blob.content().to_vec())
                    .map_err(|_| "GIT_STUDIO_BINARY_FILE".into())
            };
            let staged = index
                .get_path(Path::new(p), 0)
                .map(|e| blob_text(e.id))
                .transpose()?
                .unwrap_or_default();
            let head = repo
                .head()
                .ok()
                .and_then(|h| h.peel_to_tree().ok())
                .and_then(|t| t.get_path(Path::new(p)).ok())
                .map(|e| blob_text(e.id()))
                .transpose()?
                .unwrap_or_default();
            Ok(
                json!({"path":p,"head":head,"index":staged,"worktree":working,"fingerprint":if snapshot(root)? == basis { basis } else { return Err("GIT_STUDIO_READ_BASIS_CHANGED".into()); }}),
            )
        }
        "log" | "follow" => {
            let skip = input.offset.unwrap_or(0);
            if skip > 50000 {
                return Err("GIT_STUDIO_HISTORY_LIMIT".into());
            }
            let search = input.search.as_deref().unwrap_or("");
            if search.len()>200 || search.chars().any(|c| c.is_control()) { return Err("GIT_STUDIO_FILTER_INVALID".into()); }
            let hash_prefix = if let Some(prefix)=search.strip_prefix("hash:") { Some(prefix) }
                else if (7..=64).contains(&search.len()) && search.bytes().all(|b|b.is_ascii_hexdigit()) { Some(search) }
                else { None };
            let hash = if let Some(prefix)=hash_prefix {
                if input.action!="log" || selected.is_some() || input.revision.is_some() || input.author.is_some() || input.other.is_some() || skip!=0 {
                    return Err("GIT_STUDIO_HASH_CLEAR_FILTERS".into());
                }
                Some(exact_history_hash(root,prefix)?)
            } else { None };
            let mut args = vec![
                "log".into(),
                "--topo-order".into(),
                if hash.is_some() {"--max-count=1".into()}else{"--max-count=51".into()},
                format!("--skip={skip}"),
                "--format=%H%x1f%P%x1f%an%x1f%at%x1f%ct%x1f%s%x1e".into(),
            ];
            if input.action == "follow" {
                if selected.is_none() {
                    return Err("GIT_STUDIO_SELECT_FILE".into());
                }
                args.push("--follow".into());
            } else if input.revision.is_none() && hash.is_none() {
                // An explicit branch must restrict git log to that ref.
                // --all combined with a revision unions other branch histories.
                args.push("--all".into());
            }
            if hash.is_none() {
                let text=search.strip_prefix("text:").unwrap_or(search);
                for (flag, value) in [("--grep", Some(text).filter(|s|!s.is_empty())), ("--author", input.author.as_deref())] {
                    if let Some(value) = value {
                        if value.len() > 200 || value.chars().any(|c| c.is_control()) {
                            return Err("GIT_STUDIO_FILTER_INVALID".into());
                        }
                        args.push("--fixed-strings".into());
                        args.push(format!("{flag}={value}"));
                    }
                }
                if let Some(date) = input.other.as_deref() {
                    let (start,end)=history_date_bounds(date)?;
                    // --since-as-filter walks the whole reachable history, unlike
                    // --since's traversal cutoff on non-monotonic commit dates.
                    args.push(format!("--since-as-filter=@{start}"));
                    args.push(format!("--until=@{end}"));
                }
            }
            if let Some(sha)=&hash { args.push(sha.clone()); }
            else if let Some(revision) = &input.revision {
                args.push(oid(root, revision)?);
            }
            args.push("--".into());
            if let Some(p) = selected {
                args.push(p.into());
            }
            let out = process(root, "git", &args, None, None, &AtomicBool::new(false))?;
            if out.code != 0 {
                return Err("GIT_STUDIO_LOG_FAILED".into());
            }
            let mut entries=out.text.split('\x1e').filter(|r|!r.trim().is_empty()).map(|r|{let parts=r.trim_start_matches('\n').splitn(6,'\x1f').collect::<Vec<_>>();if parts.len()!=6{return Err("GIT_STUDIO_LOG_FORMAT".to_string());}Ok(json!({"oid":parts[0],"parents":parts[1].split_whitespace().collect::<Vec<_>>(),"author":parts[2],"time":parts[3].parse::<i64>().unwrap_or(0),"committer_time":parts[4].parse::<i64>().unwrap_or(0),"summary":parts[5]}))}).collect::<Result<Vec<_>,String>>()?;
            let ref_output = git(
                root,
                &[
                    "for-each-ref",
                    "--format=%(objectname)%x1f%(refname:short)",
                    "refs/heads",
                    "refs/remotes",
                ],
            )?;
            let mut refs_by_oid: HashMap<String, Vec<String>> = HashMap::new();
            for line in ref_output.lines() {
                let mut parts = line.splitn(2, '\x1f');
                if let (Some(oid), Some(name)) = (parts.next(), parts.next()) {
                    refs_by_oid
                        .entry(oid.to_string())
                        .or_default()
                        .push(name.to_string());
                }
            }
            for entry in &mut entries {
                if let Some(oid) = entry.get("oid").and_then(Value::as_str) {
                    entry["refs"] = json!(refs_by_oid.get(oid).cloned().unwrap_or_default());
                }
            }
            if let Some(sha)=hash.as_deref() {
                if entries.len()!=1 || entries[0]["oid"].as_str()!=Some(sha) { return Err("GIT_STUDIO_HASH_NOT_FOUND".into()); }
            }
            let more = entries.len() > 50;
            entries.truncate(50);
            Ok(json!({"commits":entries,"has_more":more,"exact_hash":hash.is_some()}))
        }
        "compare" => {
            let before = oid(root, input.revision.as_deref().unwrap_or("HEAD"))?;
            let after = oid(
                root,
                input.other.as_deref().ok_or("GIT_STUDIO_COMPARE_TARGET")?,
            )?;
            // Compare the exact endpoints, with NUL-separated rename records.
            // If the UI selects a renamed file it passes both original paths;
            // literal pathspecs prevent filename syntax from selecting other files.
            if input.paths.len() > FILE_CAP {
                return Err("GIT_STUDIO_COMPARE_PATH_LIMIT".into());
            }
            let mut diff_args = vec![
                "--literal-pathspecs",
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--find-renames",
                before.as_str(),
                after.as_str(),
                "--",
            ];
            for path in &input.paths {
                safe_path(path)?;
                diff_args.push(path);
            }
            let patch = git(root, &diff_args)?;
            let mut name_args = vec![
                "--literal-pathspecs",
                "diff",
                "--name-status",
                "-z",
                "--find-renames",
                before.as_str(),
                after.as_str(),
                "--",
            ];
            for path in &input.paths {
                safe_path(path)?;
                name_args.push(path);
            }
            let names = git(root, &name_args)?;
            let files = parse_compare_paths(&names)?;
            Ok(json!({"before":before,"after":after,"patch":patch,"files":files}))
        }
        "commit_diff" => {
            let revision = oid(
                root,
                input
                    .revision
                    .as_deref()
                    .ok_or("GIT_STUDIO_REVISION_REQUIRED")?,
            )?;
            Ok(
                json!({"patch":git(root,&["show","--format=fuller","--no-ext-diff","--no-textconv",&revision,"--"])?}),
            )
        }
        "commit_files"
        | "commit_file_diff"
        | "commit_file_worktree_diff"
        | "commit_file_content" => {
            let revision = oid(
                root,
                input
                    .revision
                    .as_deref()
                    .ok_or("GIT_STUDIO_REVISION_REQUIRED")?,
            )?;
            let lineage = git(root, &["rev-list", "--parents", "-n", "1", &revision])?;
            let parents = lineage.split_whitespace().skip(1).collect::<Vec<_>>();
            let parent = input
                .parent
                .as_deref()
                .map(|candidate| {
                    if parents.iter().any(|value| *value == candidate) {
                        Ok(candidate)
                    } else {
                        Err("GIT_STUDIO_PARENT_NOT_FOUND")
                    }
                })
                .transpose()?
                .or_else(|| parents.first().copied());
            if input.action == "commit_files" {
                // Names are NUL-delimited: filenames may contain tabs/newlines.
                // Disable rename coalescing so every record is status + one path.
                let records = if let Some(parent) = parent {
                    git(
                        root,
                        &["diff", "--name-status", "-z", parent, &revision, "--"],
                    )?
                } else {
                    git(
                        root,
                        &[
                            "diff-tree",
                            "--root",
                            "--no-commit-id",
                            "--name-status",
                            "-r",
                            "-z",
                            &revision,
                            "--",
                        ],
                    )?
                };
                let parts = records
                    .split('\0')
                    .filter(|value| !value.is_empty())
                    .collect::<Vec<_>>();
                if parts.len() > FILE_CAP * 3 {
                    return Err("GIT_STUDIO_COMMIT_FILES_FORMAT".into());
                }
                let mut files = Vec::new();
                let mut index = 0;
                while index < parts.len() {
                    let status = parts[index];
                    index += 1;
                    let is_rename_or_copy = status.starts_with('R') || status.starts_with('C');
                    let previous = if is_rename_or_copy {
                        let value = parts.get(index).ok_or("GIT_STUDIO_COMMIT_FILES_FORMAT")?;
                        index += 1;
                        Some(*value)
                    } else {
                        None
                    };
                    let path = *parts.get(index).ok_or("GIT_STUDIO_COMMIT_FILES_FORMAT")?;
                    index += 1;
                    safe_path(path)?;
                    if let Some(previous) = previous {
                        safe_path(previous)?;
                        files.push(json!({"status":status,"path":path,"previous_path":previous}));
                    } else {
                        files.push(json!({"status":status,"path":path}));
                    }
                    if files.len() > FILE_CAP {
                        return Err("GIT_STUDIO_COMMIT_FILES_FORMAT".into());
                    }
                }
                Ok(
                    json!({"revision":revision,"files":files,"parents":parents,"selected_parent":parent}),
                )
            } else if input.action == "commit_file_content" {
                let file = selected.ok_or("GIT_STUDIO_SELECT_FILE")?;
                safe_path(file)?;
                // A deleted file is still a valid item in a commit's file list.  It
                // must remain inspectable through its patch instead of making the
                // whole UI selection fail just because this revision has no blob.
                let repo =
                    git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
                let commit = repo
                    .find_commit(
                        git2::Oid::from_str(&revision)
                            .map_err(|_| "GIT_STUDIO_REVISION_INVALID")?,
                    )
                    .map_err(|_| "GIT_STUDIO_REVISION_INVALID")?;
                let content = match commit
                    .tree()
                    .and_then(|tree| tree.get_path(Path::new(file)))
                {
                    Ok(entry) => {
                        let blob = repo
                            .find_blob(entry.id())
                            .map_err(|_| "GIT_STUDIO_BLOB_READ")?;
                        if blob.size() > TEXT_CAP || blob.is_binary() {
                            return Ok(
                                json!({"revision":revision,"path":file,"content":"","available":false,"reason":"binary_or_too_large","mode":input.action}),
                            );
                        }
                        String::from_utf8(blob.content().to_vec())
                            .map_err(|_| "GIT_STUDIO_BINARY_FILE")?
                    }
                    Err(_) => {
                        return Ok(
                            json!({"revision":revision,"path":file,"content":"","available":false,"reason":"deleted_in_revision","mode":input.action}),
                        );
                    }
                };
                Ok(
                    json!({"revision":revision,"path":file,"content":content,"available":true,"mode":input.action}),
                )
            } else {
                let file = selected.ok_or("GIT_STUDIO_SELECT_FILE")?;
                safe_path(file)?;
                let patch = if input.action == "commit_file_worktree_diff" {
                    git(
                        root,
                        &[
                            "diff",
                            "--no-ext-diff",
                            "--no-textconv",
                            "--unified=3",
                            &revision,
                            "--",
                            file,
                        ],
                    )?
                } else if let Some(parent) = parent {
                    git(
                        root,
                        &[
                            "diff",
                            "--no-ext-diff",
                            "--no-textconv",
                            "--unified=3",
                            parent,
                            &revision,
                            "--",
                            file,
                        ],
                    )?
                } else {
                    git(
                        root,
                        &[
                            "show",
                            "--format=",
                            "--no-ext-diff",
                            "--no-textconv",
                            &revision,
                            "--",
                            file,
                        ],
                    )?
                };
                Ok(
                    json!({"revision":revision,"path":file,"patch":patch,"mode":input.action,"parents":parents,"selected_parent":parent}),
                )
            }
        }

        "conflict" => {
            let path = selected.ok_or("GIT_STUDIO_SELECT_FILE")?;
            let basis = snapshot(root)?;
            let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
            let index = repo.index().map_err(|_| "GIT_STUDIO_INDEX_READ")?;
            let mut versions = Vec::new();
            let mut found = false;
            for stage in [1, 2, 3] {
                if let Some(entry) = index.get_path(Path::new(path), stage) {
                    found = true;
                    let blob = repo
                        .find_blob(entry.id)
                        .map_err(|_| "GIT_STUDIO_BLOB_READ")?;
                    if blob.size() > TEXT_CAP || blob.is_binary() {
                        return Err("GIT_STUDIO_BINARY_FILE".into());
                    }
                    versions.push(
                        String::from_utf8(blob.content().to_vec())
                            .map_err(|_| "GIT_STUDIO_BINARY_FILE")?,
                    );
                } else {
                    versions.push(String::new());
                }
            }
            if !found {
                return Err("GIT_STUDIO_NO_CONFLICT".into());
            }
            if snapshot(root)? != basis {
                return Err("GIT_STUDIO_READ_BASIS_CHANGED".into());
            }
            let ours_lines: Vec<&str> = versions[1].split('\n').collect();
            let theirs_lines: Vec<&str> = versions[2].split('\n').collect();
            let hunk_count = ours_lines.len().max(theirs_lines.len());
            let hunks: Vec<Value> = (0..hunk_count)
                .filter_map(|index| {
                    let ours = ours_lines.get(index).copied().unwrap_or("");
                    let theirs = theirs_lines.get(index).copied().unwrap_or("");
                    (ours != theirs)
                        .then(|| json!({"index": index, "ours": ours, "theirs": theirs}))
                })
                .take(200)
                .collect();
            Ok(
                json!({"path":path,"ancestor":versions[0],"ours":versions[1],"theirs":versions[2],"hunks":hunks,"fingerprint":basis}),
            )
        }
        "blame" => Ok(
            json!({"text":git(root,&["blame","--line-porcelain","--",selected.ok_or("GIT_STUDIO_SELECT_FILE")?])?}),
        ),
        "stash" => Ok(json!({"text":git(root,&["stash","list","--format=%gd%x09%H%x09%s"])?})),
        "stash_diff" => {
            let name = input.target.as_deref().ok_or("GIT_STUDIO_STASH_REQUIRED")?;
            let pinned = stash_id(root, name)?;
            Ok(
                json!({"patch":git(root,&["stash","show","-p","--no-ext-diff","--no-textconv",&pinned,"--"])?}),
            )
        }
        "worktrees" => Ok(json!({"text":git(root,&["worktree","list","--porcelain"])?})),
        "github" => {
            let repo = slug(root)?;
            Ok(
                json!({"repository":repo,"prs":gh(root,&["pr","list","--repo",&repo,"--limit","50","--json","number,title,url,headRefName,baseRefName,isDraft,reviewDecision,mergeStateStatus,statusCheckRollup"] )?,"runs":gh(root,&["run","list","--repo",&repo,"--limit","30","--json","databaseId,workflowName,status,conclusion,url,headSha"])?}),
            )
        }
        "pr_detail" => {
            let repo = slug(root)?;
            let n = input
                .pr
                .filter(|n| *n > 0)
                .ok_or("GIT_STUDIO_PR_INVALID")?
                .to_string();
            gh(root,&["pr","view",&n,"--repo",&repo,"--json","number,title,body,url,files,comments,reviews,statusCheckRollup,headRefOid,baseRefName"] )
        }
        _ => Err("GIT_STUDIO_READ_ACTION_DENIED".into()),
    }
}
fn stash_id(root: &Path, name: &str) -> Result<String, String> {
    if !name.starts_with("stash@{")
        || !name.ends_with('}')
        || !name[7..name.len() - 1].bytes().all(|b| b.is_ascii_digit())
    {
        return Err("GIT_STUDIO_STASH_INVALID".into());
    }
    oid(root, name)
}
// Rebase state contains a second source of intent beyond HEAD/index/worktree.
// Hash only the fixed, bounded Git-owned metadata paths; never return todo
// commands or commit messages. The existing native safe-path reader pins
// directory handles and refuses symlink/reparse escapes.
fn rebase_recovery_pin(root:&Path)->Result<String,String>{
    let repo=git2::Repository::open(root).map_err(|_|"GIT_STUDIO_REPOSITORY_MISSING")?;
    let directory=repo.path().canonicalize().map_err(|_|"GIT_STUDIO_REBASE_STATE_READ_FAILED")?;
    use git2::RepositoryState::*;
    let files:&[&str]=match repo.state(){
        RebaseInteractive|RebaseMerge=>&["rebase-merge/head-name","rebase-merge/orig-head",
            "rebase-merge/onto","rebase-merge/git-rebase-todo","rebase-merge/done",
            "rebase-merge/stopped-sha","rebase-merge/msgnum","rebase-merge/end",
            "rebase-merge/message","rebase-merge/message-squash","rebase-merge/message-fixup"],
        Rebase=>&["rebase-apply/head-name","rebase-apply/orig-head","rebase-apply/onto",
            "rebase-apply/next","rebase-apply/last","rebase-apply/original-commit",
            "rebase-apply/patch","rebase-apply/final-commit"],
        _=>return Err("GIT_STUDIO_OPERATION_STATE_MISMATCH".into())
    };
    let mut digest=Sha256::new();
    digest.update(format!("{:?}",repo.state()));
    for relative in files{
        digest.update(relative.as_bytes());
        let path=directory.join(relative);
        // Match the worktree snapshot's per-file bound for apply patches.
        // Other recovery metadata remains limited to one MiB.
        let limit=if *relative=="rebase-apply/patch"{8*1024*1024}else{1024*1024};
        match read_worktree_file(&directory,&path,limit)?{
            Some(bytes)=>{digest.update([1u8]);digest.update((bytes.len() as u64).to_be_bytes());digest.update(bytes);}
            None=>digest.update([0u8])
        }
    }
    Ok(format!("{:x}",digest.finalize()))
}

fn validate(root: &Path, input: &StudioInput) -> Result<Option<String>, String> {
    let action = input.action.as_str();
    if matches!(action, "index_edit" | "resolve") {
        let expected = input
            .expected_fingerprint
            .as_deref()
            .ok_or("GIT_STUDIO_READ_BASIS_REQUIRED")?;
        if snapshot(root)? != expected {
            return Err("GIT_STUDIO_READ_BASIS_CHANGED".into());
        }
    }
    let target = input.target.as_deref().unwrap_or("");
    if input
        .message
        .as_ref()
        .is_some_and(|x| x.len() > 8000 || x.contains('\0'))
        || input
            .content
            .as_ref()
            .is_some_and(|x| x.len() > TEXT_CAP || x.contains('\0'))
    {
        return Err("GIT_STUDIO_INPUT_LIMIT".into());
    }
    match action {
        "init" => {
            if root.join(".git").exists() {
                return Err("GIT_STUDIO_REPOSITORY_ALREADY_EXISTS".into());
            }
            Ok(None)
        }
        "stage" | "unstage" | "discard" | "commit" | "amend" | "index_edit" => {
            for p in paths(input)? {
                check_file(root, &p, true)?;
            }
            if action == "commit" || action == "amend" {
                ensure_scoped_commit_allowed(root)?;
                if input.message.as_deref().unwrap_or("").trim().is_empty() {
                    return Err("GIT_STUDIO_COMMIT_MESSAGE_REQUIRED".into());
                }
                if status(root)?.iter().any(|s| s["conflicted"] == true) {
                    return Err("GIT_STUDIO_UNRESOLVED_CONFLICTS".into());
                }
            }
            if action == "amend"
                && !git(root, &["branch", "-r", "--contains", "HEAD"])?
                    .trim()
                    .is_empty()
            {
                return Err("GIT_STUDIO_PUBLISHED_AMEND_DENIED".into());
            }
            if action == "index_edit" && (input.paths.len() != 1 || input.content.is_none()) {
                return Err("GIT_STUDIO_INDEX_CONTENT_REQUIRED".into());
            }
            if action == "index_edit"
                && status(root)?
                    .iter()
                    .any(|s| s["conflicted"] == true && input.paths.iter().any(|p| s["path"] == *p))
            {
                return Err("GIT_STUDIO_USE_CONFLICT_RESOLVER".into());
            }
            Ok(None)
        }
        "branch_create" => {
            is_clean(root)?;
            branch(root, target)?;
            Ok(Some(oid(root, input.revision.as_deref().unwrap_or("HEAD"))?))
        }
        "checkout" | "branch_delete" => {
            is_clean(root)?;
            branch(root, target)?;
            Ok(None)
        }
        "tag_create" => {
            is_clean(root)?;
            if target.is_empty()
                || target.len() > 240
                || git(root, &["check-ref-format", &format!("refs/tags/{target}")]).is_err()
            {
                return Err("GIT_STUDIO_TAG_INVALID".into());
            }
            if git(
                root,
                &["rev-parse", "--verify", &format!("refs/tags/{target}")],
            )
            .is_ok()
            {
                return Err("GIT_STUDIO_TAG_EXISTS".into());
            }
            let revision = input.revision.as_deref().unwrap_or("HEAD");
            Ok(Some(oid(root, revision)?))
        }
        "fetch" | "pull" | "update" | "push" => {
            origin(root)?;
            if action == "pull" || action == "update" {
                is_clean(root)?;
                if let Some(strategy) = input.strategy.as_deref() {
                    if !["Merge", "Rebase", "Fast-forward only"].contains(&strategy) {
                        return Err("GIT_STUDIO_UPDATE_STRATEGY_INVALID".into());
                    }
                }
            }
            if action == "push" {
                let repo =
                    git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
                if repo.head_detached().unwrap_or(true) {
                    return Err("GIT_STUDIO_DETACHED_HEAD".into());
                }
                let verify = match input.other.as_deref() {
                    None => false,
                    Some("verify_remote") => true,
                    _ => return Err("GIT_STUDIO_PUSH_MODE_INVALID".into()),
                };
                let plan = push_preview_plan_with_remote(root,verify)?;
                return Ok(Some(plan.to_string()));
            }
            Ok(None)
        }
        "rebase_interactive" => Ok(Some(validate_interactive_rebase(root,input)?.to_string())),
        "merge" | "rebase" | "cherry_pick" => {
            is_clean(root)?;
            if action == "rebase"
                && !git(root, &["branch", "-r", "--contains", "HEAD"])?
                    .trim()
                    .is_empty()
            {
                return Err("GIT_STUDIO_PUBLISHED_REBASE_DENIED".into());
            }
            Ok(Some(oid(root, target)?))
        }
        "revert" => {
            is_clean(root)?;
            let commit = oid(root, target)?;
            let parents = git(root, &["rev-list", "--parents", "-n", "1", &commit])?;
            if parents.split_whitespace().count() > 2 {
                return Err("GIT_STUDIO_REVERT_MERGE_PARENT_REQUIRED".into());
            }
            Ok(Some(commit))
        }
        "reset" => {
            let mode = input.other.as_deref().unwrap_or("mixed");
            if !["soft", "mixed", "hard"].contains(&mode) {
                return Err("GIT_STUDIO_RESET_MODE_INVALID".into());
            }
            let commit = oid(root, target)?;
            if mode == "hard" {
                // Hard reset is deliberately explicit; the confirmation ticket still
                // pins the repository fingerprint before execution.
                if input.message.as_deref().unwrap_or("") != "I_UNDERSTAND_HARD_RESET" {
                    return Err("GIT_STUDIO_HARD_RESET_ACK_REQUIRED".into());
                }
            }
            Ok(Some(commit))
        }
        "merge_continue"
        | "merge_abort"
        | "rebase_continue"
        | "rebase_abort"
        | "cherry_pick_continue"
        | "cherry_pick_abort" => {
            let state = git2::Repository::open(root)
                .map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?
                .state();
            use git2::RepositoryState::*;
            let matches_operation = match state {
                Merge => matches!(action, "merge_continue" | "merge_abort"),
                Rebase | RebaseInteractive | RebaseMerge => matches!(action, "rebase_continue" | "rebase_abort"),
                CherryPick | CherryPickSequence => matches!(action, "cherry_pick_continue" | "cherry_pick_abort"),
                _ => false,
            };
            if !matches_operation {
                return Err("GIT_STUDIO_OPERATION_STATE_MISMATCH".into());
            }
            if action.ends_with("_continue") && status(root)?.iter().any(|entry| entry["conflicted"] == true) {
                return Err("GIT_STUDIO_UNRESOLVED_CONFLICTS".into());
            }
            if matches!(action,"rebase_continue"|"rebase_abort"){return Ok(Some(rebase_recovery_pin(root)?));}
            Ok(None)
        }
        "stash_save" => {
            if status(root)?.is_empty() {
                return Err("GIT_STUDIO_NO_CHANGES".into());
            }
            Ok(None)
        }
        "stash_apply" | "stash_pop" | "stash_drop" => Ok(Some(stash_id(root, target)?)),
        "resolve" => {
            let p = paths(input)?;
            if p.len() != 1 || input.content.is_none() {
                return Err("GIT_STUDIO_RESOLUTION_REQUIRED".into());
            }
            check_file(root, &p[0], false)?;
            if !status(root)?
                .iter()
                .any(|x| x["path"] == p[0] && x["conflicted"] == true)
            {
                return Err("GIT_STUDIO_NO_CONFLICT".into());
            }
            Ok(None)
        }
        "worktree_add" => {
            is_clean(root)?;
            safe_path(target)?;
            if target.contains('/') || root.join(target).exists() {
                return Err("GIT_STUDIO_NEW_CHILD_DIRECTORY_REQUIRED".into());
            }
            Ok(Some(oid(
                root,
                input.revision.as_deref().unwrap_or("HEAD"),
            )?))
        }
        "worktree_remove" => {
            safe_path(target)?;
            let path = check_file(root, target, false)?
                .canonicalize()
                .map_err(|_| "GIT_STUDIO_WORKTREE_MISSING")?;
            let authorized_root = crate::security_policy::canonical_root(root)
                .map_err(|_| "GIT_STUDIO_ROOT_INVALID")?;
            if crate::security_policy::same_path(&path, &authorized_root)
                || !crate::security_policy::within_root(&path, &authorized_root)
            {
                return Err("GIT_STUDIO_WORKTREE_REMOVE_DENIED".into());
            }
            is_clean(&path)?;
            let repo = git2::Repository::open(&path).map_err(|_| "GIT_STUDIO_WORKTREE_MISSING")?;
            if !repo.is_worktree() {
                return Err("GIT_STUDIO_NOT_LINKED_WORKTREE".into());
            }
            Ok(None)
        }
        "pr_merge" => Ok(Some(pr_pin(
            root,
            input.pr.ok_or("GIT_STUDIO_PR_INVALID")?,
        )?)),
        "pr_create" | "pr_comment" | "pr_approve" | "pr_request_changes" => {
            slug(root)?;
            if input.message.as_deref().unwrap_or("").trim().is_empty() {
                return Err("GIT_STUDIO_PR_TEXT_REQUIRED".into());
            }
            if action == "pr_create" {
                branch(root, target)?;
            } else if input.pr.unwrap_or(0) == 0 {
                return Err("GIT_STUDIO_PR_INVALID".into());
            }
            Ok(None)
        }
        _ => Err("GIT_STUDIO_WRITE_ACTION_DENIED".into()),
    }
}
// Use the exact verified source object and destination ref, not a later HEAD.
fn verified_push_args(pin: Option<&str>) -> Result<Vec<String>, String> {
    let plan: Value = serde_json::from_str(pin.ok_or("GIT_STUDIO_PIN_MISSING")?)
        .map_err(|_|"GIT_STUDIO_PUSH_PLAN_INVALID")?;
    if plan["remote_verified"] != true || plan["state"] != "known" {
        return Err("GIT_STUDIO_REMOTE_PUSH_PLAN_INCOMPLETE".into());
    }
    let sha=plan["source_oid"].as_str().ok_or("GIT_STUDIO_PIN_MISSING")?;
    let dest=plan["remote_ref"].as_str().ok_or("GIT_STUDIO_PIN_MISSING")?;
    if ![40,64].contains(&sha.len())||!sha.bytes().all(|b|b.is_ascii_hexdigit())||
        !dest.starts_with("refs/heads/")||plan["source_ref"].as_str()!=Some(dest)||
        dest.chars().any(|c|c.is_control()||c==':'||c.is_whitespace()){
        return Err("GIT_STUDIO_PUSH_PLAN_INVALID".into());
    }
    Ok(vec!["push".into(),"--no-force".into(),"--no-follow-tags".into(),
        "--recurse-submodules=no".into(),"origin".into(),format!("{sha}:{dest}")])
}
fn execute(
    root: &Path,
    input: &StudioInput,
    pin: Option<&str>,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    let target = input.target.as_deref().unwrap_or("");
    let message = input.message.as_deref().unwrap_or("");
    let selected = input.paths.clone();
    let (program, mut args) = match input.action.as_str() {
        "init" => ("git", vec!["init".into()]),
        "stage" => ("git", vec!["add".into(), "--".into()]),
        "unstage" => (
            "git",
            vec!["restore".into(), "--staged".into(), "--".into()],
        ),
        "discard" => (
            "git",
            vec!["restore".into(), "--worktree".into(), "--".into()],
        ),
        "commit" | "amend" => return commit_selected(root, input, cancel),
        "rebase_interactive" => return execute_interactive_rebase(root,pin,cancel),
        "index_edit" => {
            return write_index(root, &selected[0], input.content.as_deref().unwrap_or(""))
        }
        "branch_create" => (
            "git",
            vec!["branch".into(), target.into(), pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into()],
        ),
        "branch_delete" => ("git", vec!["branch".into(), "-d".into(), target.into()]),
        "checkout" => ("git", vec!["switch".into(), target.into()]),
        "tag_create" => (
            "git",
            vec![
                "tag".into(),
                target.into(),
                pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
            ],
        ),
        "fetch" => ("git", vec!["fetch".into(), "origin".into()]),
        "pull" | "update" => {
            let strategy = input.strategy.as_deref().unwrap_or("Fast-forward only");
            let flag = match strategy {
                "Merge" => "--no-rebase",
                "Rebase" => "--rebase",
                _ => "--ff-only",
            };
            ("git", vec!["pull".into(), flag.into()])
        }
        // A local-only list is for inspection, never write admission. All
        // Git Studio pushes must carry the verified, exact single-ref plan.
        "push" => ("git", verified_push_args(pin)?),
        "merge" => (
            "git",
            vec![
                "merge".into(),
                "--no-edit".into(),
                pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
            ],
        ),
        "rebase" => (
            "git",
            vec!["rebase".into(), pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into()],
        ),
        "cherry_pick" => (
            "git",
            vec![
                "cherry-pick".into(),
                pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
            ],
        ),
        "revert" => (
            "git",
            vec![
                "revert".into(),
                "--no-edit".into(),
                pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
            ],
        ),
        "reset" => {
            let mode = input.other.as_deref().unwrap_or("mixed");
            (
                "git",
                vec![
                    "reset".into(),
                    format!("--{mode}"),
                    pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
                ],
            )
        }
        "merge_continue" => ("git", vec!["merge".into(), "--continue".into()]),
        "merge_abort" => ("git", vec!["merge".into(), "--abort".into()]),
        "rebase_continue" => ("git", vec!["rebase".into(), "--continue".into()]),
        "rebase_abort" => ("git", vec!["rebase".into(), "--abort".into()]),
        "cherry_pick_continue" => ("git", vec!["cherry-pick".into(), "--continue".into()]),
        "cherry_pick_abort" => ("git", vec!["cherry-pick".into(), "--abort".into()]),
        "stash_save" => (
            "git",
            vec![
                "stash".into(),
                "push".into(),
                "--include-untracked".into(),
                "-m".into(),
                if message.is_empty() {
                    "BrowserOS stash".into()
                } else {
                    message.into()
                },
            ],
        ),
        "stash_apply" => (
            "git",
            vec![
                "stash".into(),
                "apply".into(),
                pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
            ],
        ),
        "stash_pop" => ("git", vec!["stash".into(), "pop".into(), target.into()]),
        "stash_drop" => ("git", vec!["stash".into(), "drop".into(), target.into()]),
        "resolve" => {
            let path = check_file(root, &selected[0], false)?;
            // Windows std::fs::rename does not replace an existing file.
            // The GUI's conflict resolver must also reject symlink/junction
            // redirects on BOTH platforms, not write before authorization.
            let roots = [root.to_path_buf()];
            let before =
                crate::capabilities::workspace::safe_paths::read_regular(&path, &roots, TEXT_CAP)
                    .map_err(|_| "GIT_STUDIO_FILE_READ")?;
            crate::capabilities::workspace::safe_paths::save_if_unchanged(
                &path,
                &roots,
                &before,
                input.content.as_deref().unwrap_or("").as_bytes(),
                TEXT_CAP,
            )
            .map_err(|_| "GIT_STUDIO_RESOLUTION_WRITE")?;
            ("git", vec!["add".into(), "--".into()])
        }
        "worktree_add" => (
            "git",
            vec![
                "worktree".into(),
                "add".into(),
                "--detach".into(),
                root.join(target).to_string_lossy().into_owned(),
                pin.ok_or("GIT_STUDIO_PIN_MISSING")?.into(),
            ],
        ),
        "worktree_remove" => (
            "git",
            vec![
                "worktree".into(),
                "remove".into(),
                root.join(target).to_string_lossy().into_owned(),
            ],
        ),
        "pr_merge" => {
            let current = pr_pin(root, input.pr.unwrap_or(0))?;
            if Some(current.as_str()) != pin {
                return Err("GIT_STUDIO_PR_CHANGED".into());
            }
            (
                "gh",
                vec![
                    "pr".into(),
                    "merge".into(),
                    input.pr.unwrap_or(0).to_string(),
                    "--repo".into(),
                    slug(root)?,
                    "--merge".into(),
                    "--match-head-commit".into(),
                    current,
                ],
            )
        }
        "pr_create" => (
            "gh",
            vec![
                "pr".into(),
                "create".into(),
                "--repo".into(),
                slug(root)?,
                "--base".into(),
                target.into(),
                "--title".into(),
                message
                    .lines()
                    .next()
                    .unwrap_or("BrowserOS change")
                    .chars()
                    .take(200)
                    .collect(),
                "--body".into(),
                message.into(),
            ],
        ),
        "pr_comment" => (
            "gh",
            vec![
                "pr".into(),
                "comment".into(),
                input.pr.unwrap_or(0).to_string(),
                "--repo".into(),
                slug(root)?,
                "--body".into(),
                message.into(),
            ],
        ),
        "pr_approve" | "pr_request_changes" => (
            "gh",
            vec![
                "pr".into(),
                "review".into(),
                input.pr.unwrap_or(0).to_string(),
                "--repo".into(),
                slug(root)?,
                if input.action == "pr_approve" {
                    "--approve".into()
                } else {
                    "--request-changes".into()
                },
                "--body".into(),
                message.into(),
            ],
        ),
        _ => return Err("GIT_STUDIO_WRITE_ACTION_DENIED".into()),
    };
    if ["stage", "unstage", "discard", "resolve"].contains(&input.action.as_str()) {
        args.extend(selected);
    }
    if matches!(input.action.as_str(),"rebase_continue"|"rebase_abort")&&
        Some(rebase_recovery_pin(root)?.as_str())!=pin {
        return Err("GIT_STUDIO_REBASE_PLAN_CHANGED".into());
    }
    let output = process(root, program, &args, None, None, cancel)?;
    let state = git2::Repository::open(root)
        .map(|r| format!("{:?}", r.state()))
        .unwrap_or_else(|_| "Unknown".into());
    let rebase_recovery=matches!(input.action.as_str(),"rebase_continue"|"rebase_abort");
    let success=output.code==0&&(!rebase_recovery||state=="Clean");
    Ok(
        json!({"success":success,"exit_code":output.code,"state":state,"action":input.action,"recovery_required":!success,"message":if success{"GIT_STUDIO_COMPLETED"}else if rebase_recovery{"GIT_STUDIO_INTERACTIVE_REBASE_INSPECT_STATE"}else if output.stderr.is_empty(){"GIT_STUDIO_FAILED_INSPECT_STATE"}else{output.stderr.as_str()}}),
    )
}
fn write_index(root: &Path, path: &str, contents: &str) -> Result<Value, String> {
    let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
    let mut index = repo.index().map_err(|_| "GIT_STUDIO_INDEX_READ")?;
    if index.get_path(Path::new(path), 0).is_none() {
        index
            .add_path(Path::new(path))
            .map_err(|_| "GIT_STUDIO_INDEX_FILE_REQUIRED")?;
    }
    let mut entry = index
        .get_path(Path::new(path), 0)
        .ok_or("GIT_STUDIO_INDEX_FILE_REQUIRED")?;
    entry.id = repo
        .blob(contents.as_bytes())
        .map_err(|_| "GIT_STUDIO_BLOB_WRITE")?;
    entry.file_size = contents.len() as u32;
    index.add(&entry).map_err(|_| "GIT_STUDIO_INDEX_WRITE")?;
    index.write().map_err(|_| "GIT_STUDIO_INDEX_WRITE")?;
    Ok(json!({"success":true,"action":"index_edit","message":"GIT_STUDIO_INDEX_UPDATED"}))
}
fn ensure_scoped_commit_allowed(root: &Path) -> Result<(), String> {
    let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
    if repo.state() != git2::RepositoryState::Clean {
        return Err("GIT_STUDIO_OPERATION_IN_PROGRESS_USE_CONTINUE".into());
    }
    Ok(())
}
fn commit_selected(root: &Path, input: &StudioInput, cancel: &AtomicBool) -> Result<Value, String> {
    // Recheck at the actual write boundary, not only at preview time. A merge
    // must commit its complete real index, never a HEAD-based partial index.
    ensure_scoped_commit_allowed(root)?;
    let mut selected = paths(input)?;
    let repo = git2::Repository::open(root).map_err(|_| "GIT_STUDIO_REPOSITORY_MISSING")?;
    let source = repo.index().map_err(|_| "GIT_STUDIO_INDEX_READ")?;
    let temp_path = repo
        .path()
        .join(format!("browseros-index-{}", uuid::Uuid::new_v4()));
    struct Cleanup(PathBuf);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
            let _ = fs::remove_file(self.0.with_extension("lock"));
        }
    }
    let _cleanup = Cleanup(temp_path.clone());
    let mut temp = git2::Index::open(&temp_path).map_err(|_| "GIT_STUDIO_TEMP_INDEX")?;
    if let Ok(head) = repo.head() {
        let tree = head.peel_to_tree().map_err(|_| "GIT_STUDIO_HEAD_TREE")?;
        temp.read_tree(&tree).map_err(|_| "GIT_STUDIO_TEMP_INDEX")?;
    }
    let changes = status(root)?;
    for change in &changes {
        if selected.iter().any(|p| change["path"] == *p) {
            if let Some(original) = change["original"].as_str() {
                safe_path(original)?;
                if !selected.iter().any(|p| p == original) {
                    selected.push(original.into());
                }
            }
        }
    }
    let staged = changes
        .into_iter()
        .filter(|s| s["staged"] == true)
        .flat_map(|s| {
            [
                s["path"].as_str().map(str::to_owned),
                s["original"].as_str().map(str::to_owned),
            ]
            .into_iter()
            .flatten()
        })
        .collect::<HashSet<_>>();
    for path in &selected {
        if !staged.contains(path) {
            return Err("GIT_STUDIO_SELECT_STAGED_FILES".into());
        }
        if let Some(entry) = source.get_path(Path::new(path), 0) {
            temp.add(&entry).map_err(|_| "GIT_STUDIO_TEMP_INDEX")?;
        } else {
            let _ = temp.remove_path(Path::new(path));
        }
    }
    temp.write().map_err(|_| "GIT_STUDIO_TEMP_INDEX")?;
    let mut args = vec![
        "commit".into(),
        "-m".into(),
        input.message.clone().unwrap_or_default(),
    ];
    if input.action == "amend" {
        args.push("--amend".into());
    }
    let config=commit_hook_status(root).ok();
    let result = process_with_receipts(root, "git", &args, None, Some(&temp_path), cancel,true,None)?;
    let receipts=result.hook_receipts.unwrap_or_else(||json!({"complete":false,"hooks":[]}));
    if result.code != 0 {
        return Ok(
            json!({"success":false,"action":input.action,"message":"GIT_STUDIO_COMMIT_OR_HOOK_REJECTED","hook_receipts":receipts,"hook_config":config}),
        );
    }
    // Preserve unrelated staged changes; never reset the working tree.
    let mut args = vec![
        "restore".into(),
        "--staged".into(),
        "--source=HEAD".into(),
        "--".into(),
    ];
    args.extend(selected);
    let reconciled = process(root, "git", &args, None, None, &AtomicBool::new(false))?;
    Ok(
        json!({"success":reconciled.code==0,"commit_created":true,"head":oid(root,"HEAD")?,"recovery_required":reconciled.code!=0,"hook_receipts":receipts,"hook_config":config,"message":if reconciled.code==0{"GIT_STUDIO_COMMITTED"}else{"GIT_STUDIO_COMMIT_CREATED_INDEX_REPAIR_REQUIRED"}}),
    )
}
#[tauri::command]
pub async fn git_studio_read(
    app: AppHandle,
    webview: Webview,
    source: StudioSource,
    input: StudioInput,
) -> Result<Value, String> {
    check_invocation_source(&webview, "git_studio_read", None, &app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = resolve(&app, &source)?;
        read(&root, &input)
    })
    .await
    .map_err(|_| "GIT_STUDIO_WORKER_FAILED".to_string())?
}
#[tauri::command]
pub async fn git_studio_preview(
    app: AppHandle,
    webview: Webview,
    source: StudioSource,
    input: StudioInput,
) -> Result<Value, String> {
    check_invocation_source(&webview, "git_studio_preview", None, &app)?;
    tauri::async_runtime::spawn_blocking(move||{
        let root=resolve(&app,&source)?;let runtime=app.state::<GitStudioRuntime>();if runtime.active.lock().map_err(|_|"GIT_STUDIO_LOCK_FAILED")?.contains_key(&root){return Err("GIT_STUDIO_REPOSITORY_BUSY".into());}
        let remote_pin=validate(&root,&input)?;let fingerprint=snapshot(&root)?;let id=uuid::Uuid::new_v4().to_string();let mut tickets=runtime.tickets.lock().map_err(|_|"GIT_STUDIO_LOCK_FAILED")?;tickets.retain(|_,t|t.expires>Instant::now());if tickets.len()>=32{return Err("GIT_STUDIO_PREVIEW_LIMIT".into());}
        let push_plan=if input.action=="push" {serde_json::from_str::<Value>(remote_pin.as_deref().ok_or("GIT_STUDIO_PIN_MISSING")?).map_err(|_|"GIT_STUDIO_PUSH_PLAN_INVALID")?}else{Value::Null};
        let rebase_plan=if input.action=="rebase_interactive"{serde_json::from_str::<Value>(remote_pin.as_deref().ok_or("GIT_STUDIO_PIN_MISSING")?).map_err(|_|"GIT_STUDIO_REBASE_PLAN_INVALID")?}else{Value::Null};
        let reply=json!({"rebase_plan":rebase_plan,"push_plan":push_plan,"job_id":id,"root":root,"action":input.action,"paths":input.paths,"target":input.target,"message":input.message,"expires_in_seconds":300,"requires_confirmation":true,"scope":if input.action=="stash_save"{"whole_worktree_including_untracked"}else{"explicit_operation"},"start_oid":if input.action=="branch_create"{remote_pin.as_deref()}else{None}});
        tickets.insert(id,Ticket{source,input,fingerprint,root,expires:Instant::now()+Duration::from_secs(300),remote_pin});Ok(reply)
    }).await.map_err(|_|"GIT_STUDIO_WORKER_FAILED".to_string())?
}
#[tauri::command]
pub async fn git_studio_confirm(
    app: AppHandle,
    webview: Webview,
    job_id: String,
    confirmed: bool,
) -> Result<Value, String> {
    check_invocation_source(&webview, "git_studio_confirm", None, &app)?;
    if !confirmed {
        return Err("GIT_STUDIO_CONFIRMATION_REQUIRED".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = app.state::<GitStudioRuntime>();
        let ticket = runtime
            .tickets
            .lock()
            .map_err(|_| "GIT_STUDIO_LOCK_FAILED")?
            .remove(&job_id)
            .ok_or("GIT_STUDIO_PREVIEW_MISSING")?;
        if ticket.expires <= Instant::now() {
            return Err("GIT_STUDIO_PREVIEW_EXPIRED".into());
        }
        if ticket.input.action=="push"&&ticket.input.other.as_deref()!=Some("verify_remote"){
            return Err("GIT_STUDIO_REMOTE_PUSH_VERIFICATION_REQUIRED".into());
        }
        let root = resolve(&app, &ticket.source)?;
        if root != ticket.root {
            return Err("GIT_STUDIO_SOURCE_CHANGED".into());
        }
        let cancel = Arc::new(AtomicBool::new(false));
        {
            let mut active = runtime
                .active
                .lock()
                .map_err(|_| "GIT_STUDIO_LOCK_FAILED")?;
            if active.contains_key(&root) {
                return Err("GIT_STUDIO_REPOSITORY_BUSY".into());
            }
            active.insert(root.clone(), cancel.clone());
        }
        let _active = ActiveGuard {
            runtime: &runtime,
            root: root.clone(),
        };
        if snapshot(&root)? != ticket.fingerprint {
            return Err("GIT_STUDIO_CHANGED_SINCE_PREVIEW".into());
        }
        let current_pin = validate(&root, &ticket.input)?;
        if current_pin != ticket.remote_pin {
            return Err("GIT_STUDIO_TARGET_CHANGED".into());
        }
        // A live verification may take seconds. Recheck local source after it.
        if ticket.input.action == "push" {
            let plan: Value = serde_json::from_str(current_pin.as_deref().ok_or("GIT_STUDIO_PIN_MISSING")?)
                .map_err(|_|"GIT_STUDIO_PUSH_PLAN_INVALID")?;
            if plan["remote_verified"] != true || plan["state"] != "known" {
                return Err("GIT_STUDIO_REMOTE_PUSH_PLAN_INCOMPLETE".into());
            }
            if snapshot(&root)? != ticket.fingerprint {
                return Err("GIT_STUDIO_CHANGED_SINCE_PREVIEW".into());
            }
            if ticket.expires <= Instant::now(){return Err("GIT_STUDIO_PREVIEW_EXPIRED".into());}
        }
        if matches!(ticket.input.action.as_str(),"rebase_interactive"|"rebase_continue"|"rebase_abort"){
            if snapshot(&root)?!=ticket.fingerprint{return Err("GIT_STUDIO_CHANGED_SINCE_PREVIEW".into());}
            if ticket.expires<=Instant::now(){return Err("GIT_STUDIO_PREVIEW_EXPIRED".into());}
        }
        if cancel.load(Ordering::Relaxed){return Err("GIT_STUDIO_INTERRUPTED_CHECK_REPOSITORY_STATE".into());}
        let result = execute(&root, &ticket.input, ticket.remote_pin.as_deref(), &cancel);
        crate::workspace::log_audit(
            &app,
            "git.studio.write",
            format!(
                "action={} success={}",
                ticket.input.action,
                result.as_ref().is_ok_and(|v| v["success"] == true)
            ),
        );
        result
    })
    .await
    .map_err(|_| "GIT_STUDIO_WORKER_FAILED".to_string())?
}
#[tauri::command]
pub fn git_studio_cancel(app: AppHandle, webview: Webview, job_id: String) -> Result<bool, String> {
    check_invocation_source(&webview, "git_studio_cancel", None, &app)?;
    let runtime = app.state::<GitStudioRuntime>();
    let removed = runtime
        .tickets
        .lock()
        .map_err(|_| "GIT_STUDIO_LOCK_FAILED")?
        .remove(&job_id)
        .is_some();
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compare_rename_records_keep_both_exact_paths_and_fail_closed() {
        let rows = parse_compare_paths("R100\0old name.txt\0new name.txt\0M\0plain.txt\0").unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["previous_path"], "old name.txt");
        assert_eq!(rows[0]["path"], "new name.txt");
        assert!(rows[1]["previous_path"].is_null());
        assert!(parse_compare_paths("R100\0old.txt\0").is_err());
        assert!(parse_compare_paths("M\0plain.txt").is_err());
        assert!(parse_compare_paths("R100\0.git/config\0new.txt\0").is_err());
    }
    #[test]
    fn studio_check_states_fail_closed() {
        for x in [
            json!({}),
            json!({"state":"FAILURE"}),
            json!({"conclusion":"SUCCESS"}),
            json!({"status":"COMPLETED","conclusion":"SKIPPED"}),
            json!({"status":"IN_PROGRESS","conclusion":"SUCCESS"}),
        ] {
            assert!(!studio_check_passed(&x));
        }
        assert!(studio_check_passed(&json!({"state":"SUCCESS"})));
        assert!(studio_check_passed(
            &json!({"status":"COMPLETED","conclusion":"SUCCESS"})
        ));
    }
    #[test]
    fn studio_path_rejects_escape_and_git_internal() {
        for p in [
            "",
            "/tmp/file",
            "../file",
            "src/../file",
            ".git/config",
            "src/.git/config",
            "src\\x",
            "x\nfile",
        ] {
            assert!(safe_path(p).is_err(), "{p}");
        }
        assert!(safe_path("src/a b.txt").is_ok());
    }
    #[test]
    fn process_preserves_git_stderr_for_failed_operations() {
        let root = std::env::temp_dir();
        let output = process(
            &root,
            "git",
            &["--definitely-invalid-browseros-option".into()],
            None,
            None,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_ne!(output.code, 0);
        assert!(!output.stderr.is_empty());
    }
    #[test]
    fn history_hash_targets_commit_identity_and_rejects_invalid_or_filtered_lookup() {
        let root=fixture();
        let head=oid(&root,"HEAD").unwrap();
        assert_eq!(exact_history_hash(&root,&head[..8]).unwrap(),head);
        assert_eq!(exact_history_hash(&root,"-option").unwrap_err(),"GIT_STUDIO_HASH_INVALID");
        let input=StudioInput {action:"log".into(),search:Some(format!("hash:{}",head)),..Default::default()};
        let result=read(&root,&input).unwrap();
        assert_eq!(result["commits"][0]["oid"].as_str(),Some(head.as_str()));
        assert_eq!(result["has_more"],false);
        let restricted=StudioInput {revision:Some("HEAD".into()),..input};
        assert_eq!(read(&root,&restricted).unwrap_err(),"GIT_STUDIO_HASH_CLEAR_FILTERS");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn history_date_validation_is_strict_and_utc_bounded() {
        let (start,end)=history_date_bounds("date:2026-12-04").unwrap();
        assert_eq!(end-start,86399);
        assert!(history_date_bounds("date:2026-02-30").is_err());
        assert!(history_date_bounds("--all").is_err());
    }
    #[test]
    fn reset_requires_valid_mode_and_explicit_hard_ack() {
        let root = fixture();
        let head = git(&root, &["rev-parse", "HEAD"])
            .unwrap()
            .trim()
            .to_string();
        for mode in ["soft", "mixed"] {
            let input = StudioInput {
                action: "reset".into(),
                target: Some(head.clone()),
                other: Some(mode.into()),
                ..Default::default()
            };
            assert!(validate(&root, &input).is_ok());
        }
        let hard = StudioInput {
            action: "reset".into(),
            target: Some(head.clone()),
            other: Some("hard".into()),
            ..Default::default()
        };
        assert_eq!(
            validate(&root, &hard).unwrap_err(),
            "GIT_STUDIO_HARD_RESET_ACK_REQUIRED"
        );
        let invalid = StudioInput {
            action: "reset".into(),
            target: Some(head),
            other: Some("unsafe".into()),
            ..Default::default()
        };
        assert_eq!(
            validate(&root, &invalid).unwrap_err(),
            "GIT_STUDIO_RESET_MODE_INVALID"
        );
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn init_rejects_existing_repository() {
        let root = fixture();
        let input = StudioInput {
            action: "init".into(),
            ..Default::default()
        };
        assert_eq!(
            validate(&root, &input).unwrap_err(),
            "GIT_STUDIO_REPOSITORY_ALREADY_EXISTS"
        );
        fs::remove_dir_all(root).unwrap();
    }
    fn fixture() -> PathBuf {
        let path = std::env::temp_dir().join(format!("browseros-studio-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&path).unwrap();
        git(&path, &["init"]).unwrap();
        git(&path, &["config", "user.name", "Fixture"]).unwrap();
        git(&path, &["config", "user.email", "fixture@example.invalid"]).unwrap();
        fs::write(path.join("a.txt"), "one\n").unwrap();
        fs::write(path.join("b.txt"), "two\n").unwrap();
        git(&path, &["add", "--", "a.txt", "b.txt"]).unwrap();
        git(&path, &["commit", "-m", "initial"]).unwrap();
        path
    }
    #[test]
    fn verified_push_uses_pinned_source_and_only_one_destination() {
        let sha="a".repeat(40);
        let plan=json!({"remote_verified":true,"state":"known","source_oid":sha,"source_ref":"refs/heads/main","remote_ref":"refs/heads/main"});
        let args=verified_push_args(Some(&plan.to_string())).unwrap();
        assert!(args.contains(&"--no-force".to_string()));
        assert!(args.contains(&"--no-follow-tags".to_string()));
        assert!(args.contains(&"--recurse-submodules=no".to_string()));
        assert_eq!(args.last().unwrap(),&format!("{sha}:refs/heads/main"));
        let mut changed=plan.clone();changed["remote_ref"]=json!("refs/heads/other");
        assert!(verified_push_args(Some(&changed.to_string())).is_err());
        changed=plan.clone();changed["remote_verified"]=json!(false);
        assert!(verified_push_args(Some(&changed.to_string())).is_err());
        changed=plan;changed["state"]=json!("limited");
        assert!(verified_push_args(Some(&changed.to_string())).is_err());
        assert!(verified_push_args(None).is_err());
    }
    #[test]
    fn exact_remote_ref_parser_rejects_wrong_refs_or_ambiguous_answers() {
        let sha = "a".repeat(40);
        assert_eq!(parse_remote_head("", "refs/heads/main").unwrap(),None);
        assert_eq!(parse_remote_head(&format!("{sha}\trefs/heads/main\n"),"refs/heads/main").unwrap(),Some(sha.clone()));
        assert!(parse_remote_head(&format!("{sha}\trefs/heads/other\n"),"refs/heads/main").is_err());
        assert!(parse_remote_head(&format!("{sha}\trefs/heads/main\n{sha}\trefs/heads/main\n"),"refs/heads/main").is_err());
    }
    #[test]
    fn hook_receipts_correlate_direct_children_and_do_not_guess_absence() {
        let trace = [
            r#"{"event":"version","sid":"root"}"#,
            r#"{"event":"start","sid":"root","argv":["git","commit","sensitive"]}"#,
            r#"{"event":"child_start","sid":"root","child_class":"hook","hook_name":"pre-commit","child_id":1}"#,
            r#"{"event":"child_exit","sid":"root/nested","child_id":1,"code":99}"#,
            r#"{"event":"child_exit","sid":"root","child_id":1,"code":0}"#,
            r#"{"event":"child_start","sid":"root","child_class":"hook","hook_name":"commit-msg","child_id":2}"#,
            r#"{"event":"child_exit","sid":"root","child_id":2,"code":1}"#,
            r#"{"event":"exit","sid":"root","code":1}"#,
        ].join("\n");
        let receipt=commit_hook_receipts(&trace,false);
        assert_eq!(receipt["complete"],true);
        assert_eq!(receipt["hooks"][0]["state"],"passed");
        assert_eq!(receipt["hooks"][2]["state"],"failed");
        assert_eq!(receipt["hooks"][3]["state"],"not_observed");
        assert!(!receipt.to_string().contains("sensitive"));
        assert_eq!(commit_hook_receipts(&trace,true)["hooks"][0]["state"],"unknown");
        assert_eq!(commit_hook_receipts("",false)["complete"],false);
        let incomplete=trace.lines().filter(|line|!line.contains("\"child_exit\",\"sid\":\"root\",\"child_id\":2")).collect::<Vec<_>>().join("\n");
        assert_eq!(commit_hook_receipts(&incomplete,false)["complete"],false);
    }
    #[test]
    fn hook_metadata_does_not_execute_hook() {
        let root=fixture();
        let hooks=root.join(".git").join("hooks");
        fs::create_dir_all(&hooks).unwrap();
        fs::write(hooks.join("pre-commit"),"this is not an executable hook").unwrap();
        let before=oid(&root,"HEAD").unwrap();
        let result=commit_hook_status(&root).unwrap();
        assert_eq!(result["executed"],false);
        assert_eq!(result["hooks"][0]["name"],"pre-commit");
        assert_ne!(result["hooks"][0]["state"],"not_configured");
        assert_eq!(oid(&root,"HEAD").unwrap(),before);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn push_preview_uses_local_upstream_and_changes_when_ref_moves() {
        let root = fixture();
        let initial = oid(&root, "HEAD").unwrap();
        git(&root, &["branch", "-M", "main"]).unwrap();
        git(&root, &["remote", "add", "origin", "https://example.invalid/fixture.git"]).unwrap();
        assert_eq!(push_preview_plan(&root).unwrap()["state"], "unknown");
        git(&root, &["update-ref", "refs/remotes/origin/main", &initial]).unwrap();
        git(&root, &["config", "branch.main.remote", "origin"]).unwrap();
        git(&root, &["config", "branch.main.merge", "refs/heads/main"]).unwrap();
        let empty = push_preview_plan(&root).unwrap();
        assert_eq!(empty["state"], "known");
        assert_eq!(empty["commits"].as_array().unwrap().len(), 0);
        fs::write(root.join("a.txt"), "new\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "outgoing"]).unwrap();
        let head = oid(&root, "HEAD").unwrap();
        let pending = push_preview_plan(&root).unwrap();
        assert_eq!(pending["commits"][0]["oid"], head);
        git(&root, &["update-ref", "refs/remotes/origin/main", &head]).unwrap();
        assert_ne!(pending, push_preview_plan(&root).unwrap());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rebase_plan_is_read_only() {
        let root = fixture();
        let initial = oid(&root, "HEAD").unwrap();
        fs::write(root.join("a.txt"), "new\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "next"]).unwrap();
        let before = snapshot(&root).unwrap();
        let plan = rebase_read_plan(&root, &initial).unwrap();
        assert_eq!(plan["commits"].as_array().unwrap().len(), 1);
        assert_eq!(plan["execution_supported"], cfg!(any(target_os="linux",target_os="windows",target_os="macos")));
        assert_eq!(snapshot(&root).unwrap(), before);
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(any(target_os="linux",target_os="windows",target_os="macos"))]
    #[test]
    fn interactive_plan_reorders_and_rewords_without_interpreting_message_as_shell() {
        let root=fixture();
        let initial=oid(&root,"HEAD").unwrap();
        fs::write(root.join("a.txt"),"first\n").unwrap();
        git(&root,&["add","--","a.txt"]).unwrap();
        git(&root,&["commit","-m","first"]).unwrap();
        let first=oid(&root,"HEAD").unwrap();
        fs::write(root.join("b.txt"),"second\n").unwrap();
        git(&root,&["add","--","b.txt"]).unwrap();
        git(&root,&["commit","-m","second"]).unwrap();
        let second=oid(&root,"HEAD").unwrap();
        let plan=rebase_read_plan(&root,&initial).unwrap();
        let message="literal $(touch browseros-injected) ' quote\nsecond line";
        let content=json!({"source_ref":plan["source_ref"],"source_oid":plan["source_oid"],"target_oid":plan["target_oid"],
            "rows":[{"oid":second,"action":"pick"},{"oid":first,"action":"reword","description":message}]});
        let input=StudioInput{action:"rebase_interactive".into(),target:Some(initial.clone()),content:Some(content.to_string()),..Default::default()};
        let pinned=validate(&root,&input).unwrap();
        assert_eq!(oid(&root,"HEAD").unwrap(),second);
        let todo=interactive_rebase_todo(&serde_json::from_str(pinned.as_deref().unwrap()).unwrap()).unwrap();
        assert!(!todo.contains("browseros-injected"));
        let result=execute(&root,&input,pinned.as_deref(),&AtomicBool::new(false)).unwrap();
        assert_eq!(result["success"],true);
        assert_eq!(result["sequence_editor_observed"],true);
        assert_eq!(git(&root,&["log","-1","--format=%B"]).unwrap().trim(),message);
        assert!(!root.join("browseros-injected").exists());
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(),"first\n");
        assert_eq!(fs::read_to_string(root.join("b.txt")).unwrap(),"second\n");
        fs::remove_dir_all(root).unwrap();
    }
    #[cfg(any(target_os="linux",target_os="windows",target_os="macos"))]
    fn conflicting_interactive_rebase_fixture()->(PathBuf,String,String,String){
        let root=fixture();
        let base=oid(&root,"HEAD").unwrap();
        git(&root,&["branch","-M","work"]).unwrap();
        git(&root,&["switch","-c","upstream"]).unwrap();
        fs::write(root.join("a.txt"),"upstream\n").unwrap();
        git(&root,&["add","--","a.txt"]).unwrap();
        git(&root,&["commit","-m","upstream"]).unwrap();
        let upstream=oid(&root,"HEAD").unwrap();
        git(&root,&["switch","work"]).unwrap();
        assert_eq!(oid(&root,"HEAD").unwrap(),base);
        fs::write(root.join("a.txt"),"work\n").unwrap();
        git(&root,&["add","--","a.txt"]).unwrap();
        git(&root,&["commit","-m","work"]).unwrap();
        let original=oid(&root,"HEAD").unwrap();
        let plan=rebase_read_plan(&root,&upstream).unwrap();
        let content=json!({"source_ref":plan["source_ref"],"source_oid":plan["source_oid"],"target_oid":plan["target_oid"],
            "rows":[{"oid":original,"action":"pick"}]});
        let input=StudioInput{action:"rebase_interactive".into(),target:Some(upstream.clone()),content:Some(content.to_string()),..Default::default()};
        let pinned=validate(&root,&input).unwrap();
        let result=execute(&root,&input,pinned.as_deref(),&AtomicBool::new(false)).unwrap();
        assert_eq!(result["success"],false);
        assert_eq!(result["sequence_editor_observed"],true);
        assert_eq!(result["recovery_required"],true);
        assert_ne!(git2::Repository::open(&root).unwrap().state(),git2::RepositoryState::Clean);
        (root,original,upstream,base)
    }

    #[cfg(any(target_os="linux",target_os="windows",target_os="macos"))]
    #[test]
    fn interactive_conflict_abort_pins_todo_and_restores_original_branch(){
        let (root,original,_,_)=conflicting_interactive_rebase_fixture();
        let abort=StudioInput{action:"rebase_abort".into(),..Default::default()};
        let continuation=StudioInput{action:"rebase_continue".into(),..Default::default()};
        assert!(validate(&root,&continuation).is_err());
        let pin=validate(&root,&abort).unwrap();
        let todo=git2::Repository::open(&root).unwrap().path().join("rebase-merge/git-rebase-todo");
        let original_todo=fs::read(&todo).unwrap();
        let mut changed=original_todo.clone();changed.extend_from_slice(b"\n# external edit\n");fs::write(&todo,changed).unwrap();
        assert_ne!(validate(&root,&abort).unwrap(),pin);
        assert!(execute(&root,&abort,pin.as_deref(),&AtomicBool::new(false)).is_err());
        fs::write(&todo,original_todo).unwrap();
        let pin=validate(&root,&abort).unwrap();
        let result=execute(&root,&abort,pin.as_deref(),&AtomicBool::new(false)).unwrap();
        assert_eq!(result["success"],true);assert_eq!(oid(&root,"HEAD").unwrap(),original);
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(),"work\n");
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(any(target_os="linux",target_os="windows",target_os="macos"))]
    #[test]
    fn interactive_conflict_continue_finishes_only_after_resolution(){
        let (root,_,upstream,_)=conflicting_interactive_rebase_fixture();
        fs::write(root.join("a.txt"),"resolved\n").unwrap();git(&root,&["add","--","a.txt"]).unwrap();
        let continuation=StudioInput{action:"rebase_continue".into(),..Default::default()};
        let pin=validate(&root,&continuation).unwrap();
        let result=execute(&root,&continuation,pin.as_deref(),&AtomicBool::new(false)).unwrap();
        assert_eq!(result["success"],true);
        assert_eq!(git(&root,&["merge-base",&upstream,"HEAD"]).unwrap().trim(),upstream);
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(),"resolved\n");
        assert_eq!(git2::Repository::open(&root).unwrap().state(),git2::RepositoryState::Clean);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn branch_creation_pins_selected_commit_without_switching_head() {
        let root = fixture();
        let initial = oid(&root, "HEAD").unwrap();
        fs::write(root.join("a.txt"), "second\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "second"]).unwrap();
        let head = oid(&root, "HEAD").unwrap();
        let input = StudioInput {
            action: "branch_create".into(),
            target: Some("from-history".into()),
            revision: Some(initial.clone()),
            ..Default::default()
        };
        let pin = validate(&root, &input).unwrap();
        assert_eq!(pin.as_deref(), Some(initial.as_str()));
        assert_eq!(
            execute(&root, &input, pin.as_deref(), &AtomicBool::new(false)).unwrap()["success"],
            true
        );
        assert_eq!(oid(&root, "from-history").unwrap(), initial);
        assert_eq!(oid(&root, "HEAD").unwrap(), head);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn commit_history_returns_real_changed_paths_and_per_file_diffs() {
        let root = fixture();
        let initial = git(&root, &["rev-parse", "HEAD"])
            .unwrap()
            .trim()
            .to_string();
        let input = StudioInput {
            action: "commit_files".into(),
            revision: Some(initial.clone()),
            ..Default::default()
        };
        let list = read(&root, &input).unwrap();
        let files = list["files"].as_array().unwrap();
        assert_eq!(files.len(), 2);
        assert!(files.iter().any(|x| x["path"] == "a.txt"));
        let diff = read(
            &root,
            &StudioInput {
                action: "commit_file_diff".into(),
                revision: Some(initial.clone()),
                paths: vec!["a.txt".into()],
                ..Default::default()
            },
        )
        .unwrap();
        assert!(diff["patch"].as_str().unwrap().contains("+one"));
        let content = read(
            &root,
            &StudioInput {
                action: "commit_file_content".into(),
                revision: Some(initial.clone()),
                paths: vec!["a.txt".into()],
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(content["content"], "one\n");
        fs::remove_file(root.join("b.txt")).unwrap();
        git(&root, &["add", "--", "b.txt"]).unwrap();
        git(&root, &["commit", "-m", "remove b"]).unwrap();
        let deleted = git(&root, &["rev-parse", "HEAD"])
            .unwrap()
            .trim()
            .to_string();
        let deleted_content = read(
            &root,
            &StudioInput {
                action: "commit_file_content".into(),
                revision: Some(deleted.clone()),
                paths: vec!["b.txt".into()],
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(deleted_content["available"], false);
        assert_eq!(deleted_content["reason"], "deleted_in_revision");
        let deleted_diff = read(
            &root,
            &StudioInput {
                action: "commit_file_diff".into(),
                revision: Some(deleted),
                paths: vec!["b.txt".into()],
                ..Default::default()
            },
        )
        .unwrap();
        assert!(deleted_diff["patch"].as_str().unwrap().contains("-two"));
        fs::write(root.join("a.txt"), "changed in worktree\n").unwrap();
        let compare = read(
            &root,
            &StudioInput {
                action: "commit_file_worktree_diff".into(),
                revision: Some(initial),
                paths: vec!["a.txt".into()],
                ..Default::default()
            },
        )
        .unwrap();
        assert!(compare["patch"]
            .as_str()
            .unwrap()
            .contains("+changed in worktree"));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn studio_snapshot_observes_unstaged_bytes() {
        let root = fixture();
        let a = snapshot(&root).unwrap();
        fs::write(root.join("a.txt"), "changed\n").unwrap();
        let b = snapshot(&root).unwrap();
        assert_ne!(a, b);
        fs::write(root.join("a.txt"), "changed again\n").unwrap();
        assert_ne!(b, snapshot(&root).unwrap());
        fs::remove_dir_all(root).unwrap();
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn case_variant_symlink_never_exposes_other_git_workspace() {
        use std::os::unix::fs::symlink;
        let root = fixture();
        let sibling_name = root
            .file_name()
            .unwrap()
            .to_string_lossy()
            .to_ascii_uppercase();
        let sibling = root.with_file_name(sibling_name);
        fs::create_dir_all(&sibling).unwrap();
        fs::write(sibling.join("secret.txt"), "outside workspace").unwrap();
        symlink(&sibling, root.join("other-project")).unwrap();
        assert_eq!(
            check_file(&root, "other-project/secret.txt", true).unwrap_err(),
            "GIT_STUDIO_PATH_ESCAPE"
        );
        assert!(
            read_worktree_file(&root, &root.join("other-project/secret.txt"), TEXT_CAP).is_err()
        );
        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(sibling).unwrap();
    }

    #[test]
    fn conflict_read_returns_explicit_hunk_metadata() {
        let root = fixture();
        git(&root, &["branch", "-M", "base"]).unwrap();
        fs::write(root.join("a.txt"), "base change\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "base change"]).unwrap();
        git(&root, &["switch", "-c", "incoming"]).unwrap();
        fs::write(root.join("a.txt"), "incoming change\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "incoming change"]).unwrap();
        git(&root, &["switch", "base"]).unwrap();
        fs::write(root.join("a.txt"), "local change\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "local change"]).unwrap();
        assert!(git(&root, &["merge", "incoming"]).is_err());
        let result = read(
            &root,
            &StudioInput {
                action: "conflict".into(),
                paths: vec!["a.txt".into()],
                ..Default::default()
            },
        )
        .unwrap();
        let hunks = result["hunks"].as_array().unwrap();
        assert!(!hunks.is_empty());
        assert!(hunks[0]["index"].is_number());
        assert_eq!(hunks[0]["ours"], "local change");
        assert_eq!(hunks[0]["theirs"], "incoming change");
        let resolved = StudioInput {
            action: "resolve".into(),
            paths: vec!["a.txt".into()],
            content: Some("resolved change\n".into()),
            ..Default::default()
        };
        assert_eq!(
            execute(&root, &resolved, None, &AtomicBool::new(false)).unwrap()["success"],
            true
        );
        assert!(!status(&root)
            .unwrap()
            .iter()
            .any(|entry| entry["path"] == "a.txt" && entry["conflicted"] == true));
        assert_eq!(
            fs::read_to_string(root.join("a.txt")).unwrap(),
            "resolved change\n"
        );
        git(&root, &["merge", "--abort"]).unwrap();
        fs::remove_dir_all(root).unwrap();
    }
    fn assert_in_progress_commit_is_safe(operation: &str, continuation: &str, parents: usize) {
        let root = fixture();
        git(&root, &["branch", "-M", "base"]).unwrap();
        git(&root, &["switch", "-c", "incoming"]).unwrap();
        fs::write(root.join("a.txt"), "incoming a\n").unwrap();
        fs::write(root.join("b.txt"), "incoming b\n").unwrap();
        git(&root, &["add", "--", "a.txt", "b.txt"]).unwrap();
        git(&root, &["commit", "-m", "incoming changes"]).unwrap();
        git(&root, &["switch", "base"]).unwrap();
        fs::write(root.join("a.txt"), "base a\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        git(&root, &["commit", "-m", "base changes"]).unwrap();
        assert!(git(&root, &[operation, "incoming"]).is_err());
        let wrong = if continuation == "merge_continue" { "rebase_abort" } else { "merge_abort" };
        assert!(validate(&root, &StudioInput { action: wrong.into(), ..Default::default() }).is_err());
        assert!(validate(&root, &StudioInput { action: continuation.into(), ..Default::default() }).is_err());
        fs::write(root.join("a.txt"), "resolved a\n").unwrap();
        git(&root, &["add", "--", "a.txt"]).unwrap();
        let before = snapshot(&root).unwrap();
        for action in ["commit", "amend"] {
            let input = StudioInput {
                action: action.into(),
                paths: vec!["a.txt".into()],
                message: Some("partial denied".into()),
                ..Default::default()
            };
            assert_eq!(
                validate(&root, &input).unwrap_err(),
                "GIT_STUDIO_OPERATION_IN_PROGRESS_USE_CONTINUE"
            );
            assert_eq!(
                commit_selected(&root, &input, &AtomicBool::new(false)).unwrap_err(),
                "GIT_STUDIO_OPERATION_IN_PROGRESS_USE_CONTINUE"
            );
            assert_eq!(snapshot(&root).unwrap(), before);
        }
        let input = StudioInput {
            action: continuation.into(),
            ..Default::default()
        };
        let pin = validate(&root, &input).unwrap();
        assert_eq!(
            execute(&root, &input, pin.as_deref(), &AtomicBool::new(false)).unwrap()["success"],
            true
        );
        assert_eq!(git(&root, &["show", "HEAD:b.txt"]).unwrap(), "incoming b\n");
        assert_eq!(git(&root, &["show", "HEAD:a.txt"]).unwrap(), "resolved a\n");
        assert_eq!(
            git(&root, &["show", "-s", "--format=%P", "HEAD"])
                .unwrap()
                .split_whitespace()
                .count(),
            parents
        );
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn studio_merge_rejects_partial_commit_and_keeps_complete_tree() {
        assert_in_progress_commit_is_safe("merge", "merge_continue", 2);
    }
    #[test]
    fn studio_rebase_rejects_partial_commit_and_keeps_complete_tree() {
        assert_in_progress_commit_is_safe("rebase", "rebase_continue", 1);
    }
    #[test]
    fn studio_cherry_pick_rejects_partial_commit_and_keeps_complete_tree() {
        assert_in_progress_commit_is_safe("cherry-pick", "cherry_pick_continue", 1);
    }
    #[test]
    fn studio_scoped_commit_preserves_unselected_index() {
        let root = fixture();
        fs::write(root.join("a.txt"), "new a\n").unwrap();
        fs::write(root.join("b.txt"), "new b\n").unwrap();
        git(&root, &["add", "--", "a.txt", "b.txt"]).unwrap();
        let input = StudioInput {
            action: "commit".into(),
            paths: vec!["a.txt".into()],
            message: Some("only a".into()),
            ..Default::default()
        };
        let out = commit_selected(&root, &input, &AtomicBool::new(false)).unwrap();
        assert_eq!(out["success"], true);
        assert_eq!(git(&root, &["show", "HEAD:b.txt"]).unwrap(), "two\n");
        assert_eq!(git(&root, &["show", ":b.txt"]).unwrap(), "new b\n");
        assert_eq!(status(&root).unwrap().len(), 1);
        fs::remove_dir_all(root).unwrap();
    }
}
