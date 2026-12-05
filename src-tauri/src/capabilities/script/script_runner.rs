//! M2-4.b：脚本执行的**进程组与生命周期内核**。
//!
//! 契约依据（唯一）：`logs/checkpoints/M2-4.a-20260903-2233.md`（冻结裁定书）
//! + `logs/checkpoints/M2-4.b-VERDICT-20260904-0705.md`（独立裁定书，与 a 卡冲突时以裁定为追加记录）。
//!
//! 本模块**只做进程/生命周期**，不含任何 `#[tauri::command]`（命令层归 M2-4.c）；
//! M2-4.d 在此补齐输出环形缓冲、事件流与运行记录尾存落盘。
//!
//! ## 三条不可动摇的红线
//! 1. **命令构造**：`Command::new(interpreter_bin).arg(path).args(values)` —— argv 数组，
//!    **任何 `sh -c`/`bash -c`/字符串拼接一律禁止**（a 卡 §8.1 P0）。
//! 2. **进程回收**：必须 `setsid` + `killpg` 杀**进程组**；禁止沿用
//!    `grid_process.rs:677/743` 的 `child.kill()`（只杀直接子进程，留孤儿）。
//! 3. **不加引号**：argv 模式下给值加 `'...'` 会把单引号作字面量传进脚本
//!    （裁定书 §3.1，实测 `printf` 收到 `'/tmp/x'`）。
//!
//! ## 线程模型
//! 每个 run 起 3 个线程：supervisor（轮询 wait + 超时/取消）与 2 个输出 reader
//! （有界环形缓冲 + 事件流）。**进程表不持有 `Child`**——`Child` 在 spawn 后立即移入
//! supervisor 线程，否则任何 `wait` 都得在锁内进行，会阻塞状态查询与并发判定
//! （同 M0-2.b「清理任务持业务锁」的死锁教训）。

use std::collections::HashMap;
use std::collections::VecDeque;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use chrono::Utc;

use crate::domain::{
    CommandSnippet, ParamType, RunStatus, ScriptInterpreter, ScriptMeta, ScriptParam,
};
use crate::scripts::{check_required, validate_enum_value, validate_param_value, ScriptError};
use crate::security_policy::check_path_within_roots;
use tauri::{AppHandle, Emitter};

// ----------------------------- 常量（a 卡冻结值） -----------------------------

/// 全局默认超时（a 卡 §2：`ScriptMeta.timeout_secs == 0` 时取此值）。
pub const DEFAULT_TIMEOUT_SECS: u32 = 60;
// M5-1 切片 0b：超时/宽限上限收口到 `domain.rs`（值逐字不变），此处仅再导出。
pub use crate::domain::{HARD_GRACE_SECS, MAX_TIMEOUT_SECS};
/// 取消（SIGTERM）到 SIGKILL 的宽限（a 卡 §2）。
pub const CANCEL_GRACE_SECS: u32 = 5;
/// 全局并发护栏（a 卡 §3；R14 语义为「≤8 个**不同**脚本并发」）。
pub const MAX_CONCURRENT_RUNS: usize = 8;
/// 进程表容量（对齐 a 卡 §7 `MAX_RUN_RECORDS`；**只淘汰终态**）。
pub const MAX_TABLE_ENTRIES: usize = 200;
/// supervisor 轮询间隔。50 ms 对秒级超时（≥2 s）精度足够，且无需跨线程同步 wait 结果。
pub const POLL_INTERVAL_MS: u64 = 50;
/// D14 后端输出节流：同 run_id 的 `script-output` 发射最小间隔（ms）。前端仍有 rAF 合并。
pub const OUTPUT_THROTTLE_MS: u64 = 30;
/// 内存输出环形缓冲：最多 4 MiB。
pub const RING_MAX_BYTES: usize = 4 * 1024 * 1024;
/// 内存输出环形缓冲：最多 5000 行。
pub const RING_MAX_LINES: usize = 5000;
/// 单片输出事件最大 8 KiB。
pub const CHUNK_MAX_BYTES: usize = 8 * 1024;
/// 落盘运行记录只保留尾部 256 KiB。
pub const SCRIPT_RUN_TAIL_BYTES: usize = 256 * 1024;
/// 运行历史落盘上限。
pub const MAX_RUN_RECORDS: usize = 200;

/// env 固定最小集（a 卡 §5：`env_clear()` + 闭集，防 `LD_PRELOAD`/`SSH_AUTH_SOCK` 泄露）。
pub const MINIMAL_ENV_PATH: &str = "/usr/local/bin:/usr/bin:/bin";

// ----------------------------- 运行期错误 -----------------------------

/// 运行期错误。**与 `scripts::ScriptError` 分工**：后者是定义期/校验期错误（M2-3 领域），
/// 本枚举只表达「进程能不能起、能不能收」的运行期问题。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunError {
    /// 同一个 `script_id` 已有 run 处于 `Running`（a 卡 §3）。
    AlreadyRunning { script_id: String },
    /// 全局并发已达 `MAX_CONCURRENT_RUNS`。
    TooManyRuns { limit: usize },
    /// 脚本级 `timeout_secs` 超过 `MAX_TIMEOUT_SECS`。
    TimeoutTooLarge { limit: u32 },
    /// 脚本正文路径不在允许根目录内，或不存在。
    ScriptPathRejected(String),
    /// cwd（脚本所在目录）锁定失败。
    CwdRejected(String),
    /// 非 Unix 平台：进程组能力缺失（a 卡 §4 显式降级，不做 Windows Job Object）。
    UnsupportedPlatform,
    /// `spawn` 失败。
    SpawnFailed(String),
    /// Trusted host rejected the pre-spawn admission; no process started.
    AdmissionRejected(String),
    /// 参数校验未通过（包装 `ScriptError`，保留其稳定错误码）。
    InvalidParam(ScriptError),
    /// `run_id` 不存在。
    UnknownRun(String),
}

impl RunError {
    /// 稳定错误码（c 卡前端据此选文案，不得随意改名）。
    pub fn code(&self) -> &'static str {
        match self {
            RunError::AlreadyRunning { .. } => "SCRIPT_ALREADY_RUNNING",
            RunError::TooManyRuns { .. } => "TOO_MANY_RUNS",
            RunError::TimeoutTooLarge { .. } => "TIMEOUT_TOO_LARGE",
            RunError::ScriptPathRejected(_) => "SCRIPT_PATH_REJECTED",
            RunError::CwdRejected(_) => "CWD_REJECTED",
            RunError::UnsupportedPlatform => "UNSUPPORTED_PLATFORM",
            RunError::SpawnFailed(_) => "SPAWN_FAILED",
            RunError::AdmissionRejected(_) => "SCRIPT_ADMISSION_REJECTED",
            RunError::InvalidParam(e) => e.code(),
            RunError::UnknownRun(_) => "UNKNOWN_RUN",
        }
    }
}

impl std::fmt::Display for RunError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.code())
    }
}

impl From<ScriptError> for RunError {
    fn from(e: ScriptError) -> Self {
        RunError::InvalidParam(e)
    }
}

// ----------------------------- 状态与进程表 -----------------------------

/// 一次运行的状态快照（供 c 卡 `script_status` 查询；**不含输出正文**，输出归 d 卡）。
///
/// 消费者 = **M2-4.c**（`script_status` 返回）+ **M2-4.d**（`script-runs.json` 落盘）。
/// b 卡只写入、不外露命令层，故字段级标注 `#[allow(dead_code)]`（同 M2-3 口径）。
#[allow(dead_code)]
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RunSnapshot {
    pub run_id: String,
    pub script_id: String,
    pub status: RunStatus,
    pub started_at: chrono::DateTime<Utc>,
    pub finished_at: Option<chrono::DateTime<Utc>>,
    pub exit_code: Option<i32>,
    pub error: Option<String>,
    #[serde(default)]
    pub output_tail: String,
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub output_seq: u64,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ScriptRunRecord {
    pub run_id: String,
    pub script_id: String,
    pub status: RunStatus,
    pub started_at: chrono::DateTime<Utc>,
    pub finished_at: chrono::DateTime<Utc>,
    pub exit_code: Option<i32>,
    pub error: Option<String>,
    pub output_tail: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ScriptOutputEvent {
    pub run_id: String,
    pub chunk: String,
    pub seq: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ScriptFinishedEvent {
    pub snapshot: RunSnapshot,
}

#[derive(Default)]
struct OutputRing {
    lines: VecDeque<String>,
    bytes: usize,
    truncated: bool,
    seq: u64,
}

impl OutputRing {
    fn push(&mut self, text: &str) -> u64 {
        self.seq += 1;
        for part in text.split_inclusive('\n') {
            let line = part.to_string();
            self.bytes += line.len();
            self.lines.push_back(line);
        }
        while self.bytes > RING_MAX_BYTES || self.lines.len() > RING_MAX_LINES {
            if let Some(old) = self.lines.pop_front() {
                self.bytes = self.bytes.saturating_sub(old.len());
                self.truncated = true;
            } else {
                break;
            }
        }
        self.seq
    }

    fn tail(&self) -> (String, bool) {
        let joined: String = self.lines.iter().cloned().collect();
        tail_bytes(&joined, SCRIPT_RUN_TAIL_BYTES, self.truncated)
    }
}

struct RunEntry {
    script_id: String,
    /// Unix：`setsid` 成功后等于 `child.id()`（新会话组长，pid == pgid == sid）。
    /// 非 Unix / 假设不成立：None（降级路径见 `terminate_group`）。
    pgid: Option<i32>,
    /// 取消信号。**cancel 只置位、不阻塞**（ShutdownCoordinator 契约：清理任务不得阻塞）。
    cancel: Arc<AtomicBool>,
    state: Arc<Mutex<RunSnapshot>>,
    output: Arc<Mutex<OutputRing>>,
}

/// Native admission returns the exact supervisor handles, not a later
/// lookup into the bounded UI history. Eviction never revokes a caller's
/// existing ownership or substitutes another run's result.
#[derive(Debug)]
pub(crate) struct StartedRun {
    run_id: String,
    state: Arc<Mutex<RunSnapshot>>,
    cancel: Arc<AtomicBool>,
}
impl StartedRun {
    pub(crate) fn run_id(&self) -> &str {
        &self.run_id
    }
    pub(crate) fn snapshot(&self) -> RunSnapshot {
        self.state.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }
    pub(crate) fn wait_for_supervisor(&self, requested: &AtomicBool) -> RunSnapshot {
        loop {
            if requested.load(Ordering::Acquire) {
                self.cancel.store(true, Ordering::Release);
            }
            {
                let snapshot = self.state.lock().unwrap_or_else(|p| p.into_inner());
                if snapshot.status.is_terminal() {
                    return snapshot.clone();
                }
            }
            // Do not copy the output ring on every poll.
            thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        }
    }
}

/// 脚本进程表：`run_id -> RunEntry`。终态 entry **保留**（供状态查询），超容量只淘汰终态。
pub struct ScriptProcessTable {
    runs: Mutex<HashMap<String, RunEntry>>,
}

impl Default for ScriptProcessTable {
    fn default() -> Self {
        Self::new()
    }
}

/// 消费者 = **M2-4.c**（`script_status`/`cancel_script` 命令）。b 卡只提供内核、
/// 不接命令层（a 卡 §9 边界），故整块标注 `#[allow(dead_code)]`；
/// `evict_if_needed` 除外——它由 `start_run` 真实调用。
#[allow(dead_code)]
impl ScriptProcessTable {
    pub fn new() -> Self {
        Self {
            runs: Mutex::new(HashMap::new()),
        }
    }

    /// 当前处于 `Running` 的 run 数量（并发上限判定用）。
    pub fn running_count(&self) -> usize {
        self.lock_runs()
            .values()
            .filter(|e| {
                e.state
                    .lock()
                    .unwrap_or_else(|p| p.into_inner())
                    .status
                    .is_terminal()
                    == false
            })
            .count()
    }

    /// 该 `script_id` 是否已有运行状态。
    pub fn has_running_script(&self, script_id: &str) -> bool {
        self.lock_runs().values().any(|e| {
            e.script_id == script_id
                && !e
                    .state
                    .lock()
                    .unwrap_or_else(|p| p.into_inner())
                    .status
                    .is_terminal()
        })
    }

    /// 查询快照。
    pub fn snapshot(&self, run_id: &str) -> Option<RunSnapshot> {
        self.lock_runs()
            .get(run_id)
            .map(|e| e.state.lock().unwrap_or_else(|p| p.into_inner()).clone())
    }

    /// Exact project owner, never infer an active run from a history row.
    pub(crate) fn active_project_run(&self, project_id: &str) -> Option<RunSnapshot> {
        let runs = self.lock_runs();
        runs.values().filter(|entry| entry.script_id == project_id)
            .find_map(|entry| {
                let state = entry.state.lock().unwrap_or_else(|p| p.into_inner());
                (!state.status.is_terminal()).then(|| state.clone())
            })
    }

    /// Pin the existing supervisor's state, even if the table later evicts a
    /// finished entry. Only the supervisor publishes a terminal state.
    pub(crate) fn wait_for_supervisor(
        &self,
        run_id: &str,
        requested: &AtomicBool,
    ) -> Result<RunSnapshot, RunError> {
        let started = {
            let runs = self.lock_runs();
            let entry = runs
                .get(run_id)
                .ok_or_else(|| RunError::UnknownRun(run_id.to_owned()))?;
            StartedRun {
                run_id: run_id.to_owned(),
                state: Arc::clone(&entry.state),
                cancel: Arc::clone(&entry.cancel),
            }
        };
        Ok(started.wait_for_supervisor(requested))
    }
    /// 请求取消：**只置信号位，立即返回，不阻塞**（真正的 kill 由 supervisor 线程执行）。
    /// 对已终态的 run 为幂等 no-op（R13）。
    pub fn cancel(&self, run_id: &str) -> Result<(), RunError> {
        let runs = self.lock_runs();
        let entry = runs
            .get(run_id)
            .ok_or(RunError::UnknownRun(run_id.to_string()))?;
        // 终态不可互转（a 卡 §2），且不得重复触发 kill。
        if entry
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .status
            .is_terminal()
        {
            return Ok(());
        }
        entry.cancel.store(true, Ordering::SeqCst);
        Ok(())
    }

    /// 淘汰超容量的**终态** entry（FIFO，丢最旧的）；`Running` 永不淘汰。
    fn evict_if_needed(&self) {
        let mut runs = self.lock_runs();
        if runs.len() <= MAX_TABLE_ENTRIES {
            return;
        }
        // 按 finished_at 排序只淘汰终态；未终态的 finished_at 为 None，排在最后（永不淘汰）。
        let mut terminal: Vec<(chrono::DateTime<Utc>, String)> = runs
            .iter()
            .filter_map(|(id, e)| {
                let st = e.state.lock().unwrap_or_else(|p| p.into_inner());
                st.finished_at.map(|t| (t, id.clone()))
            })
            .collect();
        terminal.sort();
        let excess = runs.len() - MAX_TABLE_ENTRIES;
        for (_, id) in terminal.into_iter().take(excess) {
            runs.remove(&id);
        }
    }

    fn lock_runs(&self) -> std::sync::MutexGuard<'_, HashMap<String, RunEntry>> {
        self.runs.lock().unwrap_or_else(|p| p.into_inner())
    }
}

// ----------------------------- 纯函数 -----------------------------

/// 计算有效超时：`0` → 全局默认 60；`>600` → 拒绝（不静默封顶）。
pub fn effective_timeout(script_timeout: u32) -> Result<u32, RunError> {
    match script_timeout {
        0 => Ok(DEFAULT_TIMEOUT_SECS),
        t if t <= MAX_TIMEOUT_SECS => Ok(t),
        _ => Err(RunError::TimeoutTooLarge {
            limit: MAX_TIMEOUT_SECS,
        }),
    }
}

/// 构造 argv（**纯函数、可单测**）。
///
/// 输出形如 `[interpreter_bin?, script_abs_path, v1, v2, ...]`：
/// - `Shebang` 无解释器位（直接 exec 脚本文件）。
/// - 参数严格按 `params` 声明顺序；**键名不进命令行**（a 卡 §8.1）。
/// - **每个值都是独立 argv 元素，一律不加引号**（裁定书 §3.1）。
pub fn build_argv(
    interpreter: ScriptInterpreter,
    script_abs_path: &Path,
    params: &[ScriptParam],
    values: &HashMap<String, String>,
    roots: &[PathBuf],
) -> Result<Vec<String>, RunError> {
    let mut argv: Vec<String> = Vec::with_capacity(params.len() + 2);

    // 1) 解释器来自枚举白名单，永不来自用户输入（a 卡 §8.1）。
    if let Some(bin) = interpreter.binary() {
        argv.push(bin.to_string());
    }

    // 2) 脚本绝对路径（调用方已 canonicalize + 根目录校验；此处再兜一次底）。
    let script_str = script_abs_path.to_string_lossy().to_string();
    check_path_within_roots(&script_str, roots)
        .map_err(|e| RunError::ScriptPathRejected(format!("脚本路径不在允许根目录内: {e}")))?;
    argv.push(script_str);

    // 3) 参数按声明顺序展开，逐个过校验。
    for param in params {
        let value: Option<&String> = values.get(&param.name).or(param.default.as_ref());
        let value: &str = match value {
            Some(v) => v,
            None => {
                // 未提供的必填参数由 check_required 统一判定，交给它给出稳定错误码。
                check_required(param, None).map_err(RunError::InvalidParam)?;
                continue;
            }
        };

        check_required(param, Some(value)).map_err(RunError::InvalidParam)?;
        validate_param_value(value, param.param_type).map_err(RunError::InvalidParam)?;

        match param.param_type {
            ParamType::Enum => {
                validate_enum_value(value, &param.options).map_err(RunError::InvalidParam)?;
            }
            ParamType::Path => {
                check_path_within_roots(value, roots)
                    .map_err(|_| RunError::InvalidParam(ScriptError::PathEscape))?;
            }
            ParamType::String | ParamType::Int | ParamType::Bool => {}
        }

        // 4) 一律不加引号（裁定书 §3.1）：argv 数组不经 shell，引号会变字面量。
        argv.push(value.to_string());
    }

    Ok(argv)
}

/// 构造命令片段 argv（M2-6.c）。
///
/// 命令片段没有正文文件，故 `snippet.argv` 本身就是完整 argv：
/// - `interpreter` 是沿用契约字段，执行期不把它转成 `bash -c` 或脚本包裹；
/// - `Shebang` 显式拒绝（无正文文件可依赖 shebang 与可执行位）；
/// - 仅当 argv 元素严格等于 `{NAME}` 时替换为一个参数值；
/// - 普通字面量原样传入，不经 shell、不拼接、不加引号。
pub fn build_command_argv(
    snippet: &CommandSnippet,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
) -> Result<Vec<String>, RunError> {
    if matches!(snippet.interpreter, ScriptInterpreter::Shebang) {
        return Err(RunError::ScriptPathRejected(
            "命令片段不支持 shebang".to_string(),
        ));
    }
    crate::snippets::validate_snippet(snippet)
        .map_err(|e| RunError::ScriptPathRejected(e.to_string()))?;

    let mut argv: Vec<String> = Vec::with_capacity(snippet.argv.len());

    for element in &snippet.argv {
        if let Some(name) = CommandSnippet::placeholder_of(element) {
            let param = snippet
                .params
                .iter()
                .find(|p| p.name == name)
                .ok_or_else(|| RunError::ScriptPathRejected("UNKNOWN_PLACEHOLDER".to_string()))?;
            let value: Option<&String> = values.get(&param.name).or(param.default.as_ref());
            let value: &str = match value {
                Some(v) => v,
                None => {
                    check_required(param, None).map_err(RunError::InvalidParam)?;
                    continue;
                }
            };

            check_required(param, Some(value)).map_err(RunError::InvalidParam)?;
            validate_param_value(value, param.param_type).map_err(RunError::InvalidParam)?;

            match param.param_type {
                ParamType::Enum => {
                    validate_enum_value(value, &param.options).map_err(RunError::InvalidParam)?;
                }
                ParamType::Path => {
                    check_path_within_roots(value, roots)
                        .map_err(|_| RunError::InvalidParam(ScriptError::PathEscape))?;
                }
                ParamType::String | ParamType::Int | ParamType::Bool => {}
            }
            argv.push(value.to_string());
        } else if element.contains('{') || element.contains('}') {
            return Err(RunError::ScriptPathRejected(
                "PARTIAL_INTERPOLATION".to_string(),
            ));
        } else {
            argv.push(element.clone());
        }
    }

    Ok(argv)
}

// ----------------------------- 平台分支（进程组） -----------------------------

/// 在新进程组（新会话）中 spawn，使后续可以整组 kill（a 卡 §8.4）。
#[cfg(unix)]
fn spawn_in_new_group(cmd: &mut Command) -> std::io::Result<Child> {
    use std::os::unix::process::CommandExt;
    unsafe {
        cmd.pre_exec(|| {
            if libc::setsid() < 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    cmd.spawn()
}

/// Resolve a Windows interpreter to an absolute executable path using only
/// absolute PATH entries. Command::new("node.exe") may otherwise search the
/// current workspace directory and execute an attacker-planted node.exe.
#[cfg(windows)]
fn resolve_windows_interpreter(program: &str, cwd: &Path) -> Result<PathBuf, RunError> {
    let requested = Path::new(program);
    // Only a bare allow-listed executable name is accepted. Absolute paths,
    // relative paths with separators and drive-relative paths are never
    // treated as an alternate trust source.
    if requested.is_absolute()
        || requested.components().count() != 1
        || requested.file_name().and_then(|name| name.to_str()) != Some(program)
    {
        return Err(RunError::UnsupportedPlatform);
    }
    let cwd = cwd
        .canonicalize()
        .map_err(|_| RunError::UnsupportedPlatform)?;
    let cwd_key = cwd
        .to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase();
    let cwd_prefix = format!("{cwd_key}\\");
    let path = std::env::var_os("PATH").ok_or(RunError::UnsupportedPlatform)?;
    for directory in std::env::split_paths(&path) {
        if !directory.is_absolute() {
            continue;
        }
        let candidate = directory.join(program);
        let Ok(resolved) = candidate.canonicalize() else {
            continue;
        };
        if !resolved.is_file() {
            continue;
        }
        let resolved_key = resolved.to_string_lossy().replace('/', "\\").to_lowercase();
        if resolved_key == cwd_key || resolved_key.starts_with(&cwd_prefix) {
            continue;
        }
        return Ok(resolved);
    }
    Err(RunError::UnsupportedPlatform)
}

/// Windows uses the native Win32 process handle and an owner-scoped Job Object
/// immediately after spawn; no WSL, Bash, or pseudo-Unix process group.
#[cfg(windows)]
fn spawn_in_new_group(cmd: &mut Command) -> std::io::Result<Child> {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(crate::windows_process::CREATE_SUSPENDED);
    cmd.spawn()
}

#[cfg(all(not(unix), not(windows)))]
fn spawn_in_new_group(_cmd: &mut Command) -> std::io::Result<Child> {
    Err(std::io::Error::new(
        std::io::ErrorKind::Unsupported,
        "UNSUPPORTED_PLATFORM",
    ))
}

/// 向整个进程组发信号。
#[cfg(unix)]
fn kill_group(pgid: i32, sig: i32) {
    unsafe {
        libc::killpg(pgid, sig);
    }
}

#[cfg(not(unix))]
fn kill_group(_pgid: i32, _sig: i32) {}

/// 进程组是否仍有存活成员（信号 0 探测；ESRCH 即整组已消失）。
#[cfg(unix)]
pub fn process_group_alive(pgid: i32) -> bool {
    (unsafe { libc::killpg(pgid, 0) == 0 })
        || std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
}

#[cfg(not(unix))]
pub fn process_group_alive(_pgid: i32) -> bool {
    false
}

/// 读取 `/proc/<pid>/stat` 的第 5 字段（pgrp），用于验证 `setsid` 后 `pgid == pid` 的假设。
/// `comm` 可能含空格与括号，故从最后一个 `)` 之后开始切分。
///
/// 仅用于测试取证（B12），非 test 编译不产出，避免 dead_code。
#[cfg(all(test, target_os = "linux"))]
pub fn process_group_id_of(pid: u32) -> Option<i32> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let rest = stat.rsplit_once(')')?.1;
    // rest 形如 " S <ppid> <pgrp> <session> ..."：index 0=state, 1=ppid, 2=pgrp
    rest.split_whitespace().nth(2)?.parse().ok()
}

// ----------------------------- 线程：drain / supervisor -----------------------------

/// 读取管道内容并写入有界环形缓冲，同时发送有限大小的前端事件。
///
/// 目的有两层：防止「piped 而无人读」导致子进程阻塞在 `write`，并落实 M2-4.d
/// 的输出背压/尾存/事件流边界。
fn spawn_output_reader<R: Read + Send + 'static>(
    mut pipe: R,
    run_id: String,
    output: Arc<Mutex<OutputRing>>,
    state: Arc<Mutex<RunSnapshot>>,
    app: Option<AppHandle>,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut buf = [0u8; CHUNK_MAX_BYTES];
        // D14 后端节流：同一 run_id 的 script-output 至少间隔 OUTPUT_THROTTLE_MS 才发射一次，
        // 高频小量输出合并到 pending，避免 IPC 被打满（前端仍有 rAF 合并）。
        let mut last_emit = Instant::now() - Duration::from_millis(OUTPUT_THROTTLE_MS + 1);
        let mut pending = String::new();
        let mut last_seq = 0u64;
        loop {
            match pipe.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                    let (seq, tail, truncated) = {
                        let mut ring = output.lock().unwrap_or_else(|p| p.into_inner());
                        let seq = ring.push(&chunk);
                        let (tail, truncated) = ring.tail();
                        (seq, tail, truncated)
                    };
                    last_seq = seq;
                    {
                        let mut st = state.lock().unwrap_or_else(|p| p.into_inner());
                        st.output_tail = tail;
                        st.truncated = truncated;
                        st.output_seq = seq;
                    }
                    pending.push_str(&chunk);
                    let now = Instant::now();
                    if now.duration_since(last_emit) >= Duration::from_millis(OUTPUT_THROTTLE_MS) {
                        if let Some(app) = &app {
                            let _ = app.emit(
                                "script-output",
                                ScriptOutputEvent {
                                    run_id: run_id.clone(),
                                    chunk: tail_bytes(&pending, CHUNK_MAX_BYTES, false).0,
                                    seq,
                                },
                            );
                        }
                        pending.clear();
                        last_emit = now;
                    }
                }
                Err(_) => break,
            }
        }
        // 收尾：把最后一段未达节流阈值的 pending 也发出来，避免尾部丢数据。
        if !pending.is_empty() {
            if let Some(app) = &app {
                let _ = app.emit(
                    "script-output",
                    ScriptOutputEvent {
                        run_id: run_id.clone(),
                        chunk: tail_bytes(&pending, CHUNK_MAX_BYTES, false).0,
                        seq: last_seq,
                    },
                );
            }
        }
    })
}

fn join_output_readers(readers: Vec<thread::JoinHandle<()>>) {
    for reader in readers {
        let _ = reader.join();
    }
}

/// 终止整个进程组：SIGTERM → 轮询等待 → 超时未死则 SIGKILL。
/// `pgid == None`（非 unix 或 setsid 假设不成立）时无进程组可杀，只登记能力缺口。
#[cfg(unix)]
fn terminate_group(pgid: Option<i32>, grace_secs: u32) {
    let Some(pgid) = pgid else {
        return;
    };
    kill_group(pgid, libc::SIGTERM);
    let deadline = Instant::now() + Duration::from_secs(grace_secs as u64);
    while Instant::now() < deadline {
        if !process_group_alive(pgid) {
            return;
        }
        thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
    }
    kill_group(pgid, libc::SIGKILL);
}

// Windows process termination requires Job Object ownership. Do not launch
// scripts unsandboxed until its native ProcessControl implementation exists.
#[cfg(not(unix))]
fn terminate_group(_pgid: Option<i32>, _grace_secs: u32) {}

/// On Linux observe the owned leader's exit without reaping it. Its PID
/// cannot be recycled while it remains an unreaped child. Never dispatch a
/// group signal after Child::try_wait/Child::wait has reaped the leader.
#[cfg(target_os = "linux")]
fn leader_exited_unreaped(child: &Child) -> std::io::Result<bool> {
    loop {
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        let result = unsafe {
            libc::waitid(
                libc::P_PID,
                child.id() as libc::id_t,
                &mut info,
                libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
            )
        };
        if result == 0 {
            return Ok(unsafe { info.si_pid() } != 0);
        }
        let error = std::io::Error::last_os_error();
        if error.kind() != std::io::ErrorKind::Interrupted {
            return Err(error);
        }
    }
}

fn poll_leader_exit(
    child: &mut Child,
    pgid: Option<i32>,
) -> std::io::Result<Option<std::process::ExitStatus>> {
    #[cfg(target_os = "linux")]
    {
        if !leader_exited_unreaped(child)? {
            return Ok(None);
        }
        // The leader has finished; leftover descendants must not retain
        // its pipes or execute beyond its lifetime. Hard cleanup here
        // avoids a five-second grace wait on the intentionally unreaped
        // zombie leader. Running cancellation/timeout retain TERM grace.
        if let Some(pgid) = pgid {
            kill_group(pgid, libc::SIGKILL);
        }
        child.wait().map(Some)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = pgid;
        child.try_wait()
    }
}

/// The cleanup deadline is diagnostic, not an ownership-release boundary.
/// Keep the original process/domain handle until authoritative confirmation.
fn confirm_owned_cleanup<T>(reason: &str, mut confirm: impl FnMut() -> Option<T>) -> T {
    let mut warned = false;
    loop {
        if let Some(value) = confirm() {
            return value;
        }
        if !warned {
            eprintln!("[script-supervisor] {reason}; retaining original execution owner");
            warned = true;
        }
        thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
    }
}

#[cfg(windows)]
fn confirm_job_empty(job: &crate::windows_process::JobObject) {
    confirm_owned_cleanup("job exit unconfirmed", || {
        if job.is_empty().ok() == Some(true) {
            return Some(());
        }
        let _ = job.terminate();
        None
    });
}

/// supervisor：轮询 wait + 超时/取消 + 收尾状态。
/// **`Child` 的所有权在此线程**，进程表不持 `Child`。
fn supervise(
    mut child: Child,
    pgid: Option<i32>,
    #[cfg(windows)] job: crate::windows_process::JobObject,
    #[cfg(target_os = "linux")] scope: Option<crate::shared::process_scope::ProcessScope>,
    timeout_secs: u32,
    cancel: Arc<AtomicBool>,
    state: Arc<Mutex<RunSnapshot>>,
    output: Arc<Mutex<OutputRing>>,
    readers: Vec<thread::JoinHandle<()>>,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
) {
    let started = Instant::now();

    // Determine the leader's terminal status exactly once. Failed wait
    // observations are not a reason to drop Child or the kernel owner.
    let (status, exit_code, error) = loop {
        match poll_leader_exit(&mut child, pgid) {
            Ok(Some(exit)) => {
                let code = exit.code();
                break (
                    if code == Some(0) {
                        RunStatus::Succeeded
                    } else {
                        RunStatus::Failed
                    },
                    code,
                    None,
                );
            }
            Ok(None) => {
                let outcome = if cancel.load(Ordering::SeqCst) {
                    Some((RunStatus::Cancelled, CANCEL_GRACE_SECS))
                } else if started.elapsed().as_secs() >= timeout_secs as u64 {
                    Some((RunStatus::Timeout, HARD_GRACE_SECS))
                } else {
                    None
                };
                if let Some((status, grace)) = outcome {
                    #[cfg(windows)]
                    {
                        let _ = job.terminate();
                    }
                    // On Linux the original leader is still unreaped here,
                    // so this numeric process group has not been recycled.
                    terminate_group(pgid, grace);
                    #[cfg(target_os = "linux")]
                    if let Some(scope) = &scope {
                        let _ = scope.request_kill();
                    }
                    let exit =
                        confirm_owned_cleanup("child reap unconfirmed", || child.wait().ok());
                    break (status, exit.code(), None);
                }
                thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
            }
            Err(_) => {
                // No numeric group signal after a lost wait observation:
                // the leader may have already been reaped. Only identity-
                // bound handles may request termination in this branch.
                #[cfg(target_os = "linux")]
                if let Some(scope) = &scope {
                    let _ = scope.request_kill();
                }
                #[cfg(windows)]
                {
                    let _ = job.terminate();
                    let _ = child.kill();
                }
                let exit =
                    confirm_owned_cleanup("leader wait receipt unconfirmed", || child.wait().ok());
                break (
                    RunStatus::Failed,
                    exit.code(),
                    Some("SCRIPT_WAIT_OBSERVATION_FAILED".into()),
                );
            }
        }
    };

    // Close the identity-bound native domain BEFORE joining output pipes.
    // A descendant may hold a pipe open after the original leader exits.
    // No attempt is abandoned just because a bounded cleanup round timed out.
    #[cfg(target_os = "linux")]
    if let Some(scope) = &scope {
        confirm_owned_cleanup("delegated scope exit unconfirmed", || {
            scope
                .terminate_and_confirm(Instant::now() + Duration::from_secs(5))
                .ok()
        });
    }
    #[cfg(target_os = "linux")]
    let group_only = scope.is_none();
    #[cfg(all(unix, not(target_os = "linux")))]
    let group_only = true;
    #[cfg(unix)]
    if group_only {
        // Read-only probe only after reaping. No destructive signal to
        // a possibly recycled PGID. This legacy path cannot contain
        // descendants that leave the process group.
        confirm_owned_cleanup("legacy group exit unconfirmed", || {
            (!pgid.is_some_and(process_group_alive)).then_some(())
        });
    }
    #[cfg(windows)]
    confirm_job_empty(&job);
    join_output_readers(readers);

    let mut st = state.lock().unwrap_or_else(|p| p.into_inner());
    if st.status.is_terminal() {
        return;
    }
    st.status = status;
    st.exit_code = exit_code;
    st.error = error;
    st.finished_at = Some(Utc::now());
    let (tail, truncated) = output.lock().unwrap_or_else(|p| p.into_inner()).tail();
    st.output_tail = tail;
    st.truncated = truncated;
    let snapshot = st.clone();
    // UI history is best effort; it is not authoritative external-effect
    // evidence. The original Coding owner still publishes its own receipt.
    if let Some(path) = &records_file {
        persist_run_record(path, &snapshot);
    }
    drop(st);
    if let Some(app) = &app {
        let _ = app.emit("script-finished", ScriptFinishedEvent { snapshot });
    }
}

// ----------------------------- 入口 -----------------------------

fn start_argv_run(
    table: &Arc<ScriptProcessTable>,
    script_id: &str,
    timeout_secs: u32,
    argv: Vec<String>,
    cwd: PathBuf,
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
) -> Result<String, RunError> {
    start_argv_run_owned(
        table,
        script_id,
        timeout_secs,
        argv,
        cwd,
        home_dir,
        app,
        records_file,
        None,
        || Ok(()),
    )
    .map(|started| started.run_id)
}

fn start_argv_run_owned(
    table: &Arc<ScriptProcessTable>,
    script_id: &str,
    timeout_secs: u32,
    argv: Vec<String>,
    cwd: PathBuf,
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
    owned_id: Option<uuid::Uuid>,
    before_spawn: impl FnOnce() -> Result<(), RunError>,
) -> Result<StartedRun, RunError> {
    start_argv_run_inner(table, script_id, timeout_secs, argv, cwd, home_dir, app, records_file, owned_id, before_spawn, false)
}

pub(crate) fn start_project_build(
    table: &Arc<ScriptProcessTable>, project_id: &str, argv: Vec<String>, cwd: PathBuf,
    home_dir: &Path, app: AppHandle, records_file: PathBuf,
) -> Result<StartedRun, RunError> {
    start_argv_run_inner(table, project_id, MAX_TIMEOUT_SECS, argv, cwd, home_dir,
        Some(app), Some(records_file), None, || Ok(()), true)
}

fn start_argv_run_inner(
    table: &Arc<ScriptProcessTable>,
    script_id: &str,
    timeout_secs: u32,
    argv: Vec<String>,
    cwd: PathBuf,
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
    owned_id: Option<uuid::Uuid>,
    before_spawn: impl FnOnce() -> Result<(), RunError>,
    project_build: bool,
) -> Result<StartedRun, RunError> {
    #[cfg(not(windows))]
    let _ = project_build;
    let timeout = effective_timeout(timeout_secs)?;

    // --- 1) 并发检查 + 占位注册（同一锁内，原子） ---
    let run_id = format!("run-{}", owned_id.unwrap_or_else(uuid::Uuid::new_v4));
    let cancel = Arc::new(AtomicBool::new(false));
    let state = Arc::new(Mutex::new(RunSnapshot {
        run_id: run_id.clone(),
        script_id: script_id.to_string(),
        status: RunStatus::Running,
        started_at: Utc::now(),
        finished_at: None,
        exit_code: None,
        error: None,
        output_tail: String::new(),
        truncated: false,
        output_seq: 0,
    }));
    let output = Arc::new(Mutex::new(OutputRing::default()));

    {
        let mut runs = table.lock_runs();
        if runs.contains_key(&run_id)
            || runs
                .values()
                .any(|e| e.script_id == script_id && !is_terminal_entry(e))
        {
            return Err(RunError::AlreadyRunning {
                script_id: script_id.to_string(),
            });
        }
        let running = runs.values().filter(|e| !is_terminal_entry(e)).count();
        if running >= MAX_CONCURRENT_RUNS {
            return Err(RunError::TooManyRuns {
                limit: MAX_CONCURRENT_RUNS,
            });
        }
        runs.insert(
            run_id.clone(),
            RunEntry {
                script_id: script_id.to_string(),
                pgid: None,
                cancel: Arc::clone(&cancel),
                state: Arc::clone(&state),
                output: Arc::clone(&output),
            },
        );
    }
    table.evict_if_needed();

    let (program, rest) = argv.split_first().ok_or_else(|| {
        table.lock_runs().remove(&run_id);
        RunError::ScriptPathRejected("argv 为空".to_string())
    })?;

    #[cfg(windows)]
    let resolved_program = {
        // The Windows run path is opt-in for Node/Python only. Resolve the
        // executable from an absolute PATH entry, never the workspace cwd.
        let executable = Path::new(program)
            .file_name()
            .and_then(|part| part.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ![
            "node",
            "node.exe",
            "python",
            "python.exe",
            "python3",
            "python3.exe",
        ]
        .contains(&executable.as_str())
            && !(project_build && ["cargo.exe", "go.exe"].contains(&executable.as_str()))
        {
            table.lock_runs().remove(&run_id);
            return Err(RunError::UnsupportedPlatform);
        }
        match resolve_windows_interpreter(program, &cwd) {
            Ok(path) => path,
            Err(error) => {
                table.lock_runs().remove(&run_id);
                return Err(error);
            }
        }
    };
    #[cfg(windows)]
    let mut cmd = Command::new(&resolved_program);
    #[cfg(not(windows))]
    let mut cmd = Command::new(program);
    cmd.args(rest).current_dir(&cwd).env_clear();
    #[cfg(windows)]
    {
        // Preserve only variables required for Windows loader, temporary
        // files, and executable discovery. No user secrets/tokens are passed.
        for name in [
            "SystemRoot",
            "WINDIR",
            "PATH",
            "PATHEXT",
            "TEMP",
            "TMP",
            "LOCALAPPDATA",
            "APPDATA",
            "USERPROFILE",
        ] {
            if let Some(value) = std::env::var_os(name) {
                cmd.env(name, value);
            }
        }
        cmd.env("PYTHONUTF8", "1");
    }
    #[cfg(not(windows))]
    cmd.env("PATH", MINIMAL_ENV_PATH)
        .env("HOME", home_dir)
        .env("LANG", "C.UTF-8");
    cmd.env("TERM", "dumb")
        .stdin(Stdio::null())
        // M2-4.d：piped + reader 线程，输出进入有界环形缓冲并发送有限大小事件。
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // --- 3) spawn（新进程组） ---
    #[cfg(target_os = "linux")]
    let mut scope = match crate::shared::process_scope::ProcessScope::prepare().and_then(|scope| {
        if let Some(scope) = &scope {
            scope.attach(&mut cmd)?;
        }
        Ok(scope)
    }) {
        Ok(scope) => scope,
        Err(error) => {
            table.lock_runs().remove(&run_id);
            return Err(RunError::SpawnFailed(format!(
                "BROWSEROS_CGROUP_UNAVAILABLE: {error}"
            )));
        }
    };
    #[cfg(windows)]
    let job = match crate::windows_process::JobObject::create_for_spawn() {
        Ok(job) => job,
        Err(error) => {
            table.lock_runs().remove(&run_id);
            return Err(RunError::SpawnFailed(error));
        }
    };
    // All local validation and the exclusive run reservation precede
    // the trusted durable admission. Never spawn after an admission error.
    // No table mutex is held across the callback's private storage write.
    if cancel.load(Ordering::Acquire) {
        table.lock_runs().remove(&run_id);
        return Err(RunError::AdmissionRejected(
            "AGENT_OPERATION_CANCELLED_BEFORE_DISPATCH".into(),
        ));
    }
    if let Err(error) = before_spawn() {
        table.lock_runs().remove(&run_id);
        return Err(error);
    }
    let mut child = match spawn_in_new_group(&mut cmd) {
        Ok(c) => c,
        Err(e) => {
            table.lock_runs().remove(&run_id);
            return if e.kind() == std::io::ErrorKind::Unsupported {
                Err(RunError::UnsupportedPlatform)
            } else {
                Err(RunError::SpawnFailed(e.to_string()))
            };
        }
    };

    #[cfg(target_os = "linux")]
    if let Some(scope) = &mut scope {
        scope.mark_spawned();
    }

    #[cfg(windows)]
    if let Err(error) = job.assign_suspended_pid(child.id()) {
        // Partial assignment may leave a suspended Child outside the Job.
        // Retain BOTH owners and the reservation until kernel confirmation.
        confirm_owned_cleanup(
            "failed job assignment child exit unconfirmed",
            || match child.try_wait() {
                Ok(Some(status)) => Some(status),
                _ => {
                    let _ = child.kill();
                    let _ = job.terminate();
                    None
                }
            },
        );
        confirm_job_empty(&job);
        table.lock_runs().remove(&run_id);
        return Err(RunError::SpawnFailed(format!(
            "WINDOWS_SCRIPT_JOB_FAILED: {error}"
        )));
    }
    let pgid = child.id() as i32;

    // --- 4) 输出 reader 线程（必须在 supervisor 之前，否则管道无人读） ---
    let mut readers = Vec::new();
    if let Some(out) = child.stdout.take() {
        readers.push(spawn_output_reader(
            out,
            run_id.clone(),
            Arc::clone(&output),
            Arc::clone(&state),
            app.clone(),
        ));
    }
    if let Some(err) = child.stderr.take() {
        readers.push(spawn_output_reader(
            err,
            run_id.clone(),
            Arc::clone(&output),
            Arc::clone(&state),
            app.clone(),
        ));
    }

    // --- 5) 回填 pgid 并交给 supervisor ---
    if let Some(entry) = table.lock_runs().get_mut(&run_id) {
        entry.pgid = Some(pgid);
        entry.output = Arc::clone(&output);
    }
    let started = StartedRun {
        run_id,
        state: Arc::clone(&state),
        cancel: Arc::clone(&cancel),
    };
    let st = Arc::clone(&state);
    thread::spawn(move || {
        supervise(
            child,
            Some(pgid),
            #[cfg(windows)]
            job,
            #[cfg(target_os = "linux")]
            scope,
            timeout,
            cancel,
            st,
            output,
            readers,
            app,
            records_file,
        );
    });

    Ok(started)
}

/// 启动一次脚本运行，返回 `run_id`。
///
/// 并发判定与注册在同一把锁内完成（避免 TOCTOU）：先占位为 `Running`，
/// spawn 失败再移除占位。
#[allow(dead_code)]
pub fn start_run(
    table: &Arc<ScriptProcessTable>,
    meta: &ScriptMeta,
    script_abs_path: &Path,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
) -> Result<String, RunError> {
    start_run_owned(table, meta, script_abs_path, values, roots, home_dir, app, records_file)
        .map(|started| started.run_id)
}

/// Native scheduler retains the exact supervisor instead of depending on
/// the bounded UI process table's terminal history.
pub(crate) fn start_run_owned(
    table: &Arc<ScriptProcessTable>,
    meta: &ScriptMeta,
    script_abs_path: &Path,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
) -> Result<StartedRun, RunError> {
    start_run_owned_with_admission(table, meta, script_abs_path, values, roots, home_dir, app, records_file, None, || Ok(()))
}

/// The native owner reserves a run ID and writes its exact durable fence
/// inside the existing runner's admission window, before external spawn.
pub(crate) fn start_run_owned_with_admission(
    table: &Arc<ScriptProcessTable>,
    meta: &ScriptMeta,
    script_abs_path: &Path,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
    owned_id: Option<uuid::Uuid>,
    before_spawn: impl FnOnce() -> Result<(), RunError>,
) -> Result<StartedRun, RunError> {
    let argv = build_argv(
        meta.interpreter,
        script_abs_path,
        &meta.params,
        values,
        roots,
    )?;
    let cwd = match script_abs_path.parent() {
        Some(p) if check_path_within_roots(&p.to_string_lossy(), roots).is_ok() => p.to_path_buf(),
        _ => {
            return Err(RunError::CwdRejected(
                "脚本所在目录不在允许根目录内".to_string(),
            ));
        }
    };
    start_argv_run_owned(
        table,
        &meta.id,
        meta.timeout_secs,
        argv,
        cwd,
        home_dir,
        app,
        records_file,
        owned_id,
        before_spawn,
    )
}

/// 启动一次命令片段运行（M2-6.c），复用同一进程表、supervisor、输出 reader、
/// 取消/超时与运行记录落盘链路。
pub fn start_command(
    table: &Arc<ScriptProcessTable>,
    snippet: &CommandSnippet,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
) -> Result<String, RunError> {
    start_command_owned(
        table,
        snippet,
        values,
        roots,
        home_dir,
        app,
        records_file,
        None,
    )
}

pub(crate) fn start_command_owned(
    table: &Arc<ScriptProcessTable>,
    snippet: &CommandSnippet,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
    owned_id: Option<uuid::Uuid>,
) -> Result<String, RunError> {
    start_command_owned_with_admission(
        table,
        snippet,
        values,
        roots,
        home_dir,
        app,
        records_file,
        owned_id,
        || Ok(()),
    )
    .map(|started| started.run_id)
}

/// Same reviewed argv/runner path; the optional host-owned fence executes
/// synchronously on the caller before any external process can start.
pub(crate) fn start_command_owned_with_admission(
    table: &Arc<ScriptProcessTable>,
    snippet: &CommandSnippet,
    values: &HashMap<String, String>,
    roots: &[PathBuf],
    home_dir: &Path,
    app: Option<AppHandle>,
    records_file: Option<PathBuf>,
    owned_id: Option<uuid::Uuid>,
    before_spawn: impl FnOnce() -> Result<(), RunError>,
) -> Result<StartedRun, RunError> {
    let argv = build_command_argv(snippet, values, roots)?;
    start_argv_run_owned(
        table,
        &snippet.id,
        snippet.timeout_secs,
        argv,
        home_dir.to_path_buf(),
        home_dir,
        app,
        records_file,
        owned_id,
        before_spawn,
    )
}

/// 退出收口：**遍历 Running → 置取消位 → kill 进程组 → 标记 Cancelled**。
///
/// 消费者 = **M2-4.d**（`kill-running-scripts` shutdown 任务，注册在 `shutdown-grid` 之后，
/// 见 a 卡 §8.6）。b 卡阶段无调用者，故标注 `#[allow(dead_code)]`（同 M2-3 `join_image_path` 口径）。
#[allow(dead_code)]
pub fn kill_all_running(table: &ScriptProcessTable) -> usize {
    // Shutdown coordinator owns the deadline. Signal all supervisors first;
    // never publish Cancelled while a child/output reader may still run.
    let targets: Vec<(Arc<AtomicBool>, Arc<Mutex<RunSnapshot>>)> = {
        let runs = table.lock_runs();
        runs.values()
            .filter(|entry| !is_terminal_entry(entry))
            .map(|entry| (Arc::clone(&entry.cancel), Arc::clone(&entry.state)))
            .collect()
    };
    for (cancel, _) in &targets {
        cancel.store(true, Ordering::SeqCst);
    }
    for (_, state) in &targets {
        loop {
            if state
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .status
                .is_terminal()
            {
                break;
            }
            thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        }
    }
    targets.len()
}

fn is_terminal_entry(entry: &RunEntry) -> bool {
    entry
        .state
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .status
        .is_terminal()
}

fn tail_bytes(input: &str, limit: usize, already_truncated: bool) -> (String, bool) {
    if input.len() <= limit {
        return (input.to_string(), already_truncated);
    }
    let mut start = input.len() - limit;
    while start < input.len() && !input.is_char_boundary(start) {
        start += 1;
    }
    (input[start..].to_string(), true)
}

pub fn load_run_records(path: &Path) -> Vec<ScriptRunRecord> {
    fs::read_to_string(path)
        .ok()
        .and_then(|c| serde_json::from_str(&c).ok())
        .unwrap_or_default()
}

pub fn save_run_records(path: &Path, records: &[ScriptRunRecord]) -> Result<(), String> {
    let mut list = records.to_vec();
    if list.len() > MAX_RUN_RECORDS {
        let keep_from = list.len() - MAX_RUN_RECORDS;
        list = list.split_off(keep_from);
    }
    let content = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
    crate::session::atomic_write(path, &content)
}

fn persist_run_record(path: &Path, snapshot: &RunSnapshot) {
    let Some(finished_at) = snapshot.finished_at else {
        return;
    };
    let mut records = load_run_records(path);
    records.retain(|r| r.run_id != snapshot.run_id);
    records.push(ScriptRunRecord {
        run_id: snapshot.run_id.clone(),
        script_id: snapshot.script_id.clone(),
        status: snapshot.status,
        started_at: snapshot.started_at,
        finished_at,
        exit_code: snapshot.exit_code,
        error: snapshot.error.clone(),
        output_tail: snapshot.output_tail.clone(),
        truncated: snapshot.truncated,
    });
    let _ = save_run_records(path, &records);
}

// ----------------------------- 测试（B1~B14） -----------------------------

#[cfg(all(test, target_os = "linux"))]
mod script_runner_tests {
    use super::*;
    use std::fs;

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("m2_4b_{tag}_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&d).expect("建临时目录");
        d
    }

    fn write_script(dir: &Path, body: &str) -> PathBuf {
        let p = dir.join(format!("{}.sh", uuid::Uuid::new_v4()));
        fs::write(&p, body).expect("写脚本");
        p
    }

    fn param(name: &str, t: ParamType, required: bool) -> ScriptParam {
        ScriptParam {
            name: name.to_string(),
            label: name.to_string(),
            param_type: t,
            required,
            default: None,
            options: vec![],
            raw: false,
            secret: false,
        }
    }

    fn meta_with(interpreter: ScriptInterpreter, params: Vec<ScriptParam>) -> ScriptMeta {
        ScriptMeta {
            id: uuid::Uuid::new_v4().to_string(),
            name: "t".to_string(),
            category: "t".to_string(),
            path: "t.sh".to_string(),
            interpreter,
            params,
            description: String::new(),
            builtin: false,
            enabled: true,
            timeout_secs: 0,
            created_at: Utc::now(),
            updated_at: Utc::now(),
        }
    }

    fn snippet_with(argv: Vec<&str>, params: Vec<ScriptParam>) -> CommandSnippet {
        let now = Utc::now();
        CommandSnippet {
            id: uuid::Uuid::new_v4().to_string(),
            name: "snippet".to_string(),
            category: "text".to_string(),
            interpreter: ScriptInterpreter::Bash,
            argv: argv.into_iter().map(|s| s.to_string()).collect(),
            params,
            description: String::new(),
            dangerous: false,
            builtin: false,
            enabled: true,
            timeout_secs: 0,
            created_at: now,
            updated_at: now,
        }
    }

    /// 轮询等待进入终态（避免测试 flaky）。
    fn wait_terminal(table: &ScriptProcessTable, run_id: &str, millis: u64) -> RunSnapshot {
        let deadline = Instant::now() + Duration::from_millis(millis);
        loop {
            let snap = table.snapshot(run_id).expect("run 应存在");
            if snap.status.is_terminal() {
                return snap;
            }
            assert!(
                Instant::now() < deadline,
                "等待终态超时（仍为 {:?}）",
                snap.status
            );
            thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        }
    }

    // ---------- B1：解释器映射与参数顺序 ----------
    #[test]
    fn b1_build_argv_interpreter_mapping_and_order() {
        let dir = temp_dir("b1");
        let script = write_script(&dir, "echo hi\n");
        let roots = vec![dir.clone()];
        let values = HashMap::new();

        let cases = [
            (ScriptInterpreter::Bash, Some("bash")),
            (ScriptInterpreter::Sh, Some("sh")),
            (ScriptInterpreter::Python3, Some("python3")),
            (ScriptInterpreter::Node, Some("node")),
            (ScriptInterpreter::Shebang, None),
        ];
        for (interp, bin) in cases {
            let argv = build_argv(interp, &script, &[], &values, &roots).expect("构造成功");
            match bin {
                Some(b) => {
                    assert_eq!(argv[0], b, "{interp:?} 应映射到 {b}");
                    assert_eq!(argv[1], script.to_string_lossy(), "脚本路径紧随解释器");
                    assert_eq!(argv.len(), 2);
                }
                None => {
                    assert_eq!(argv[0], script.to_string_lossy(), "Shebang 无解释器位");
                    assert_eq!(argv.len(), 1);
                }
            }
        }

        // 参数顺序严格按声明顺序，键名不进命令行
        let params = vec![
            param("second", ParamType::String, false),
            param("first", ParamType::String, false),
        ];
        let mut values = HashMap::new();
        values.insert("second".to_string(), "2".to_string());
        values.insert("first".to_string(), "1".to_string());
        let argv = build_argv(ScriptInterpreter::Bash, &script, &params, &values, &roots).unwrap();
        assert_eq!(
            argv,
            vec!["bash", &script.to_string_lossy().to_string(), "2", "1"],
            "顺序必须按声明顺序（second 先于 first）"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn c1_build_command_argv_uses_full_argv_without_shell_wrapper() {
        let dir = temp_dir("c1");
        let roots = vec![dir];
        let mut values = HashMap::new();
        values.insert("PATTERN".to_string(), "needle".to_string());
        let snippet = snippet_with(
            vec!["grep", "-r", "{PATTERN}", "/tmp/logs"],
            vec![param("PATTERN", ParamType::String, true)],
        );

        let argv = build_command_argv(&snippet, &values, &roots).expect("command argv");

        assert_eq!(argv, vec!["grep", "-r", "needle", "/tmp/logs"]);
        assert!(!argv.iter().any(|v| v == "bash" || v == "sh" || v == "-c"));
    }

    #[test]
    fn c2_build_command_argv_rejects_partial_interpolation() {
        let dir = temp_dir("c2");
        let roots = vec![dir];
        let mut values = HashMap::new();
        values.insert("PATTERN".to_string(), "needle".to_string());
        let snippet = snippet_with(
            vec!["grep", "-r{PATTERN}"],
            vec![param("PATTERN", ParamType::String, true)],
        );

        let err = build_command_argv(&snippet, &values, &roots).unwrap_err();
        assert_eq!(err.code(), "SCRIPT_PATH_REJECTED");
    }

    #[test]
    fn cleanup_retries_until_authoritative_receipt() {
        let mut attempts = 0;
        let receipt = confirm_owned_cleanup("fixture pending", || {
            attempts += 1;
            (attempts == 3).then_some(42)
        });
        assert_eq!(receipt, 42);
        assert_eq!(attempts, 3);
    }

    #[test]
    fn reviewed_command_denied_admission_removes_only_its_reservation() {
        let dir = temp_dir("admission");
        let table = Arc::new(ScriptProcessTable::default());
        let snippet = snippet_with(vec!["printf", "must-not-start"], vec![]);
        let id = uuid::Uuid::new_v4();
        let run = format!("run-{id}");
        let error = start_command_owned_with_admission(
            &table,
            &snippet,
            &HashMap::new(),
            &[dir.clone()],
            &dir,
            None,
            None,
            Some(id),
            || {
                assert!(table.snapshot(&run).is_some());
                Err(RunError::AdmissionRejected("fixture denied".into()))
            },
        )
        .unwrap_err();
        assert_eq!(error.code(), "SCRIPT_ADMISSION_REJECTED");
        assert!(table.snapshot(&run).is_none());
        assert_eq!(table.running_count(), 0);
        let malformed = snippet_with(
            vec!["grep", "-r{PATTERN}"],
            vec![param("PATTERN", ParamType::String, true)],
        );
        assert!(start_command_owned_with_admission(
            &table,
            &malformed,
            &HashMap::new(),
            &[dir.clone()],
            &dir,
            None,
            None,
            Some(uuid::Uuid::new_v4()),
            || panic!("invalid argv must not reach admission")
        )
        .is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn c3_start_command_reuses_runner_and_persists_record() {
        let dir = temp_dir("c3");
        let records = dir.join("runs.json");
        let roots = vec![dir.clone()];
        let table = Arc::new(ScriptProcessTable::default());
        let snippet = snippet_with(vec!["printf", "cmd-ok"], vec![]);

        let run_id = start_command(
            &table,
            &snippet,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            Some(records.clone()),
        )
        .expect("start command");
        let snap = wait_terminal(&table, &run_id, 3000);

        assert_eq!(snap.status, RunStatus::Succeeded);
        assert_eq!(snap.script_id, snippet.id);
        assert_eq!(snap.output_tail, "cmd-ok");
        let persisted = load_run_records(&records);
        assert_eq!(persisted.len(), 1);
        assert_eq!(persisted[0].script_id, snippet.id);
        assert_eq!(persisted[0].output_tail, "cmd-ok");
    }

    // ---------- B2：危险值拒绝 ----------
    #[test]
    fn b2_build_argv_rejects_dangerous_values() {
        let dir = temp_dir("b2");
        let script = write_script(&dir, "echo hi\n");
        let roots = vec![dir.clone()];
        let params = vec![param("v", ParamType::String, false)];

        for bad in ["; rm -rf /tmp/x", "$(whoami)", "`id`", "a && b", "a | b"] {
            let mut values = HashMap::new();
            values.insert("v".to_string(), bad.to_string());
            let err = build_argv(ScriptInterpreter::Bash, &script, &params, &values, &roots)
                .expect_err("危险值必须被拒");
            assert!(
                matches!(err, RunError::InvalidParam(_)),
                "{bad} 应触发 InvalidParam，实际 {err:?}"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B3：Path 逃逸 ----------
    #[test]
    fn b3_build_argv_rejects_path_escape() {
        let dir = temp_dir("b3");
        let script = write_script(&dir, "echo hi\n");
        let roots = vec![dir.clone()];
        let params = vec![param("p", ParamType::Path, false)];

        let mut values = HashMap::new();
        values.insert("p".to_string(), "../../etc/passwd".to_string());
        let err = build_argv(ScriptInterpreter::Bash, &script, &params, &values, &roots)
            .expect_err("路径逃逸必须被拒");
        assert_eq!(err.code(), "PATH_ESCAPE");
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B4：必填与枚举 ----------
    #[test]
    fn b4_build_argv_required_and_enum() {
        let dir = temp_dir("b4");
        let script = write_script(&dir, "echo hi\n");
        let roots = vec![dir.clone()];

        // 缺必填
        let params = vec![param("need", ParamType::String, true)];
        let err = build_argv(
            ScriptInterpreter::Bash,
            &script,
            &params,
            &HashMap::new(),
            &roots,
        )
        .expect_err("必填缺失必须被拒");
        assert_eq!(err.code(), "PARAM_REQUIRED");

        // Enum 不在 options 内
        let mut ep = param("mode", ParamType::Enum, false);
        ep.options = vec!["a".to_string(), "b".to_string()];
        let mut values = HashMap::new();
        values.insert("mode".to_string(), "c".to_string());
        let err = build_argv(ScriptInterpreter::Bash, &script, &[ep], &values, &roots)
            .expect_err("越界枚举值必须被拒");
        assert_eq!(err.code(), "PARAM_NOT_IN_OPTIONS");
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B5：一律不加引号（裁定书 §3.1 回归锚点） ----------
    #[test]
    fn b5_build_argv_never_quotes() {
        let dir = temp_dir("b5");
        let script = write_script(&dir, "echo hi\n");
        let roots = vec![dir.clone()];
        let params = vec![
            param("s", ParamType::String, false),
            param("sp", ParamType::String, false),
        ];
        let mut values = HashMap::new();
        values.insert("s".to_string(), "it's fine".to_string());
        values.insert("sp".to_string(), "a b 中文".to_string());

        let argv = build_argv(ScriptInterpreter::Bash, &script, &params, &values, &roots).unwrap();
        assert_eq!(argv[2], "it's fine", "含单引号的值必须原样，不得额外加引号");
        assert_eq!(argv[3], "a b 中文", "含空格/中文的值必须原样");
        assert!(
            !argv[2].starts_with('\'') && !argv[2].ends_with('\''),
            "argv 模式下不得出现包裹引号"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B6：超时解析 ----------
    #[test]
    fn b6_effective_timeout() {
        assert_eq!(effective_timeout(0).unwrap(), DEFAULT_TIMEOUT_SECS);
        assert_eq!(DEFAULT_TIMEOUT_SECS, 60, "全局默认必须为 60（a 卡 §2）");
        assert_eq!(effective_timeout(120).unwrap(), 120);
        assert_eq!(
            effective_timeout(601).unwrap_err().code(),
            "TIMEOUT_TOO_LARGE"
        );
        assert_eq!(effective_timeout(MAX_TIMEOUT_SECS).unwrap(), 600);
    }

    // ---------- B7：取消 → 进程组消失（R7） ----------
    #[test]
    fn b7_cancel_kills_process_group() {
        let dir = temp_dir("b7");
        let script = write_script(&dir, "sleep 300\n");
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);

        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("启动成功");
        let pgid = table
            .lock_runs()
            .get(&run_id)
            .expect("entry")
            .pgid
            .expect("pgid");
        assert!(process_group_alive(pgid), "启动后进程组应存活");

        table.cancel(&run_id).expect("取消请求");
        let snap = wait_terminal(&table, &run_id, 8_000);
        assert_eq!(snap.status, RunStatus::Cancelled);
        assert!(
            !process_group_alive(pgid),
            "取消后进程组必须整组消失（不是只杀直接子进程）"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B8：超时（R8） ----------
    #[test]
    fn b8_timeout_kills_process_group() {
        let dir = temp_dir("b8");
        let script = write_script(&dir, "sleep 300\n");
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];
        let mut meta = meta_with(ScriptInterpreter::Bash, vec![]);
        meta.timeout_secs = 2; // 缩短以便测试

        let started = Instant::now();
        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("启动成功");
        let pgid = table
            .lock_runs()
            .get(&run_id)
            .expect("entry")
            .pgid
            .expect("pgid");

        let snap = wait_terminal(&table, &run_id, 15_000);
        assert_eq!(snap.status, RunStatus::Timeout, "2 秒软超时后应为 Timeout");
        assert!(
            started.elapsed() < Duration::from_secs(15),
            "不应长时间挂起（实际 {:?}）",
            started.elapsed()
        );
        assert!(!process_group_alive(pgid), "超时后进程组必须消失");
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B9：子进程树整组回收（R10） ----------
    #[test]
    fn b9_cancel_kills_child_tree() {
        let dir = temp_dir("b9");
        // 脚本自己派生子进程：只有 killpg（进程组）才能整组收掉
        let script = write_script(&dir, "sleep 300 &\nCHILD=$!\nwait \"$CHILD\"\n");
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);

        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("启动成功");
        let pgid = table
            .lock_runs()
            .get(&run_id)
            .expect("entry")
            .pgid
            .expect("pgid");

        table.cancel(&run_id).expect("取消请求");
        let snap = wait_terminal(&table, &run_id, 8_000);
        assert_eq!(snap.status, RunStatus::Cancelled);
        assert!(
            !process_group_alive(pgid),
            "子进程树必须整组回收（child.kill() 做不到这点）"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B10：终态取消幂等（R13） ----------
    #[test]
    fn b10_cancel_terminal_is_idempotent() {
        let dir = temp_dir("b10");
        let script = write_script(&dir, "exit 0\n");
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);

        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("启动成功");
        let snap = wait_terminal(&table, &run_id, 8_000);
        assert_eq!(snap.status, RunStatus::Succeeded);

        // 已终态：取消应幂等返回 Ok，且状态不被改写
        assert!(table.cancel(&run_id).is_ok(), "R13：终态取消必须 Ok(())");
        let after = table.snapshot(&run_id).expect("仍在");
        assert_eq!(
            after.status,
            RunStatus::Succeeded,
            "终态不可被改写成 Cancelled"
        );

        // 未知 run_id 报错
        assert!(matches!(
            table.cancel("run-not-exist"),
            Err(RunError::UnknownRun(_))
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- B11：并发上限 + 同 id 禁并发（R14） ----------
    #[test]
    fn b11_concurrency_limits() {
        let dir = temp_dir("b11");
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];

        let mut run_ids = Vec::new();
        for i in 0..MAX_CONCURRENT_RUNS {
            let script = write_script(&dir, "sleep 30\n");
            let meta = meta_with(ScriptInterpreter::Bash, vec![]);
            let id = start_run(
                &table,
                &meta,
                &script,
                &HashMap::new(),
                &roots,
                &dir,
                None,
                None,
            )
            .unwrap_or_else(|e| panic!("第 {i} 个应能启动：{e:?}"));
            run_ids.push(id);
        }
        assert_eq!(table.running_count(), MAX_CONCURRENT_RUNS);

        // 第 9 个不同脚本：拒绝
        let script9 = write_script(&dir, "sleep 30\n");
        let meta9 = meta_with(ScriptInterpreter::Bash, vec![]);
        let err = start_run(
            &table,
            &meta9,
            &script9,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect_err("第 9 个必须被拒");
        assert_eq!(err.code(), "TOO_MANY_RUNS");

        // 同 script_id 第二次：拒绝（即使未达并发上限）
        let table2 = Arc::new(ScriptProcessTable::new());
        let s = write_script(&dir, "sleep 30\n");
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);
        start_run(
            &table2,
            &meta,
            &s,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("首次应成功");
        let err = start_run(
            &table2,
            &meta,
            &s,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect_err("同 script_id 二次启动必须被拒");
        assert_eq!(err.code(), "SCRIPT_ALREADY_RUNNING");

        // 清理：全部取消，避免留下 sleep 孤儿
        for id in &run_ids {
            let _ = table.cancel(id);
        }
        let _ = table2.cancel(&table2_snapshot_first(&table2));
        let _ = fs::remove_dir_all(&dir);
    }

    /// 取 table2 中第一个 run_id（仅供 B11 清理用）。
    fn table2_snapshot_first(table: &ScriptProcessTable) -> String {
        table
            .lock_runs()
            .keys()
            .next()
            .cloned()
            .expect("至少一个 run")
    }

    // ---------- B12：setsid 生效实测（§3.5 假设） ----------
    #[cfg(target_os = "linux")]
    #[test]
    fn b12_setsid_makes_new_process_group() {
        let dir = temp_dir("b12");
        let script = write_script(&dir, "sleep 300\n");
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);

        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("启动成功");
        let entry = table.lock_runs();
        let e = entry.get(&run_id).expect("entry");
        let pgid = e.pgid.expect("pgid");
        drop(entry);

        // /proc/<pid>/stat 的 pgrp 字段应等于 pid（setsid 后成为新会话组长）
        let observed = process_group_id_of(pgid as u32);
        assert_eq!(
            observed,
            Some(pgid),
            "setsid 后 pgrp 应等于 pid（实测 {:?} vs 期望 {pgid}）",
            observed
        );

        table.cancel(&run_id).expect("取消");
        wait_terminal(&table, &run_id, 8_000);
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- D1：输出尾存按 256 KiB 截断且保持 UTF-8 边界 ----------
    #[test]
    fn d1_tail_bytes_caps_at_char_boundary() {
        let input = format!("{}{}", "a".repeat(SCRIPT_RUN_TAIL_BYTES + 10), "中文");
        let (tail, truncated) = tail_bytes(&input, SCRIPT_RUN_TAIL_BYTES, false);
        assert!(truncated);
        assert!(tail.len() <= SCRIPT_RUN_TAIL_BYTES);
        assert!(tail.ends_with("中文"));
    }

    // ---------- D2：内存环形缓冲同时受 bytes 与 lines 上限约束 ----------
    #[test]
    fn d2_output_ring_caps_bytes_and_lines() {
        let mut ring = OutputRing::default();
        for i in 0..(RING_MAX_LINES + 20) {
            ring.push(&format!("line-{i}\n"));
        }
        assert!(ring.lines.len() <= RING_MAX_LINES);
        assert!(ring.truncated);

        let mut ring = OutputRing::default();
        ring.push(&"x".repeat(RING_MAX_BYTES + CHUNK_MAX_BYTES));
        assert!(ring.bytes <= RING_MAX_BYTES);
        assert!(ring.truncated);
    }

    // ---------- D3：运行记录落盘上限 200，FIFO 丢最旧 ----------
    #[test]
    fn d3_run_records_are_capped() {
        let dir = temp_dir("d3");
        let file = dir.join("script-runs.json");
        let now = Utc::now();
        let records: Vec<ScriptRunRecord> = (0..250)
            .map(|i| ScriptRunRecord {
                run_id: format!("run-{i}"),
                script_id: "s".to_string(),
                status: RunStatus::Succeeded,
                started_at: now,
                finished_at: now,
                exit_code: Some(0),
                error: None,
                output_tail: format!("out-{i}"),
                truncated: false,
            })
            .collect();
        save_run_records(&file, &records).expect("save capped records");
        let loaded = load_run_records(&file);
        assert_eq!(loaded.len(), MAX_RUN_RECORDS);
        assert_eq!(loaded.first().unwrap().run_id, "run-50");
        assert_eq!(loaded.last().unwrap().run_id, "run-249");
        let _ = fs::remove_dir_all(&dir);
    }

    // ---------- D4：真实脚本输出进入快照尾存并落盘 ----------
    #[test]
    fn d4_real_output_is_captured_and_persisted() {
        let dir = temp_dir("d4");
        let script = write_script(&dir, "printf 'hello-out'; printf 'hello-err' >&2\n");
        let records = dir.join("script-runs.json");
        let roots = vec![dir.clone()];
        let table = Arc::new(ScriptProcessTable::new());
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);
        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            Some(records.clone()),
        )
        .expect("启动成功");
        let snap = wait_terminal(&table, &run_id, 3000);
        assert_eq!(snap.status, RunStatus::Succeeded);
        assert!(snap.output_tail.contains("hello-out"));
        assert!(snap.output_tail.contains("hello-err"));
        let loaded = load_run_records(&records);
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].run_id, run_id);
        assert!(loaded[0].output_tail.contains("hello-out"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn leader_exit_observation_does_not_reap_the_owned_pid() {
        let mut command = Command::new("/bin/true");
        let mut child = spawn_in_new_group(&mut command).unwrap();
        let deadline = Instant::now() + Duration::from_secs(3);
        while !leader_exited_unreaped(&child).unwrap() {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(10));
        }
        // WNOWAIT must leave the same exited child observable twice and
        // allow the normal Child owner to reap the original exit status.
        assert!(leader_exited_unreaped(&child).unwrap());
        assert!(child.wait().unwrap().success());
    }

    // ---------- B13：进程表容量只淘汰终态 ----------
    #[test]
    fn b13_table_capacity_evicts_terminal() {
        let table = ScriptProcessTable::new();
        let mk_entry = |id: &str, finished: bool| {
            let state = Arc::new(Mutex::new(RunSnapshot {
                run_id: id.to_string(),
                script_id: "s".to_string(),
                status: if finished {
                    RunStatus::Succeeded
                } else {
                    RunStatus::Running
                },
                started_at: Utc::now(),
                finished_at: if finished { Some(Utc::now()) } else { None },
                exit_code: None,
                error: None,
                output_tail: String::new(),
                truncated: false,
                output_seq: 0,
            }));
            RunEntry {
                script_id: "s".to_string(),
                pgid: None,
                cancel: Arc::new(AtomicBool::new(false)),
                state,
                output: Arc::new(Mutex::new(OutputRing::default())),
            }
        };

        {
            let mut runs = table.lock_runs();
            // 1 个 Running（永不淘汰）+ 250 个终态
            runs.insert("running".to_string(), mk_entry("running", false));
            for i in 0..250 {
                let id = format!("t{i:03}");
                runs.insert(id.clone(), mk_entry(&id, true));
            }
        }
        // Model the original caller retaining its native handle before
        // the bounded UI history evicts the terminal entry.
        let pinned = {
            let runs = table.lock_runs();
            let entry = runs.get("t000").unwrap();
            entry.state.lock().unwrap().finished_at =
                Some(Utc::now() - chrono::Duration::seconds(60));
            StartedRun {
                run_id: "t000".into(),
                state: Arc::clone(&entry.state),
                cancel: Arc::clone(&entry.cancel),
            }
        };
        table.evict_if_needed();
        assert!(table.snapshot("t000").is_none());
        assert_eq!(
            pinned.wait_for_supervisor(&AtomicBool::new(false)).run_id,
            "t000"
        );
        assert_eq!(pinned.snapshot().status, RunStatus::Succeeded);

        let runs = table.lock_runs();
        assert_eq!(runs.len(), MAX_TABLE_ENTRIES, "应淘汰到容量上限");
        assert!(
            runs.contains_key("running"),
            "Running entry 永不淘汰（B13 核心语义）"
        );
    }

    // ---------- B14：持续输出不阻塞（§2.2 路线 B 回归） ----------
    #[test]
    fn b14_large_output_does_not_block() {
        let dir = temp_dir("b14");
        // 输出 ~2.4 MB：远超 64 KiB 管道容量。若无人 drain，子进程会卡死在 write。
        let script = write_script(
            &dir,
            "i=0\nwhile [ $i -lt 30000 ]; do echo '0123456789012345678901234567890123456789012345678901234567890123456789'; i=$((i+1)); done\nexit 0\n",
        );
        let table = Arc::new(ScriptProcessTable::new());
        let roots = vec![dir.clone()];
        let meta = meta_with(ScriptInterpreter::Bash, vec![]);

        let started = Instant::now();
        let run_id = start_run(
            &table,
            &meta,
            &script,
            &HashMap::new(),
            &roots,
            &dir,
            None,
            None,
        )
        .expect("启动成功");
        let snap = wait_terminal(&table, &run_id, 30_000);

        assert_eq!(
            snap.status,
            RunStatus::Succeeded,
            "2.4MB 输出必须能正常跑完（piped 未 drain 会卡死）"
        );
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "不应被管道阻塞（实际 {:?}）",
            started.elapsed()
        );
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(all(test, windows))]
mod windows_script_lifecycle_tests {
    use super::*;

    #[test]
    fn windows_node_script_executes_in_job_and_captures_bounded_output() {
        let dir = std::env::temp_dir().join(format!("windows-node-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("fixture.js");
        std::fs::write(
            &script,
            "setTimeout(() => { console.log('WINDOWS_NODE_JOB_OK'); }, 200);",
        )
        .unwrap();
        let table = Arc::new(ScriptProcessTable::new());
        let run = start_argv_run(
            &table,
            "node-test",
            15,
            vec![
                "node.exe".to_string(),
                script.to_string_lossy().into_owned(),
            ],
            dir.clone(),
            &dir,
            None,
            None,
        )
        .expect("start reviewed Node fixture");
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            let status = table.snapshot(&run).expect("record");
            if status.status.is_terminal() {
                assert_eq!(status.status, RunStatus::Succeeded);
                assert!(
                    status.output_tail.contains("WINDOWS_NODE_JOB_OK"),
                    "expected captured stdout: {}",
                    status.output_tail
                );
                break;
            }
            if Instant::now() >= deadline {
                let _ = table.cancel(&run);
                panic!("Windows Node child did not finish");
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
    fn wait_for_marker_pid(path: &std::path::Path) -> u32 {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Ok(text) = std::fs::read_to_string(path) {
                if let Ok(pid) = text.trim().parse::<u32>() {
                    return pid;
                }
            }
            assert!(
                Instant::now() < deadline,
                "Node child PID marker was not written"
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    fn wait_process_exit(pid: u32, timeout: Duration) -> bool {
        use windows_sys::Win32::Foundation::{CloseHandle, GetLastError};
        use windows_sys::Win32::System::Threading::{OpenProcess, WaitForSingleObject};
        const SYNCHRONIZE: u32 = 0x0010_0000;
        const WAIT_OBJECT_0: u32 = 0;
        unsafe {
            let process = OpenProcess(SYNCHRONIZE, 0, pid);
            if process.is_null() {
                return GetLastError() == 87;
            }
            let result =
                WaitForSingleObject(process, timeout.as_millis().min(u32::MAX as u128) as u32);
            CloseHandle(process);
            result == WAIT_OBJECT_0
        }
    }

    fn write_node_tree_fixture(
        dir: &std::path::Path,
        tail: &str,
    ) -> (std::path::PathBuf, std::path::PathBuf) {
        let script = dir.join("spawn-child.js");
        let marker = dir.join("child.pid");
        let marker_js = serde_json::to_string(&marker.to_string_lossy().to_string()).unwrap();
        let source = format!(
            "const fs=require('node:fs'); const {{spawn}}=require('node:child_process');              const child=spawn(process.execPath,['-e','setTimeout(()=>{{}},60000)'],{{stdio:'ignore'}});              fs.writeFileSync({marker_js},String(child.pid)); {tail}"
        );
        std::fs::write(&script, source).unwrap();
        (script, marker)
    }

    fn wait_run_terminal(table: &ScriptProcessTable, run: &str, timeout: Duration) -> RunStatus {
        let deadline = Instant::now() + timeout;
        loop {
            let status = table.snapshot(run).expect("run snapshot").status;
            if status.is_terminal() {
                return status;
            }
            assert!(
                Instant::now() < deadline,
                "script did not reach terminal state"
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    #[test]
    fn windows_script_cancel_reaps_immediate_node_grandchild() {
        let dir =
            std::env::temp_dir().join(format!("windows-node-cancel-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (script, marker) = write_node_tree_fixture(&dir, "setInterval(()=>{},1000);");
        let table = Arc::new(ScriptProcessTable::new());
        let run = start_argv_run(
            &table,
            "node-cancel",
            20,
            vec!["node.exe".into(), script.to_string_lossy().into_owned()],
            dir.clone(),
            &dir,
            None,
            None,
        )
        .expect("start Node tree");
        let child_pid = wait_for_marker_pid(&marker);
        table.cancel(&run).expect("cancel Node tree");
        assert_eq!(
            wait_run_terminal(&table, &run, Duration::from_secs(10)),
            RunStatus::Cancelled
        );
        assert!(
            wait_process_exit(child_pid, Duration::from_secs(8)),
            "Node grandchild PID {child_pid} survived cancellation"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn windows_script_timeout_reaps_immediate_node_grandchild() {
        let dir =
            std::env::temp_dir().join(format!("windows-node-timeout-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (script, marker) = write_node_tree_fixture(&dir, "setInterval(()=>{},1000);");
        let table = Arc::new(ScriptProcessTable::new());
        let run = start_argv_run(
            &table,
            "node-timeout",
            1,
            vec!["node.exe".into(), script.to_string_lossy().into_owned()],
            dir.clone(),
            &dir,
            None,
            None,
        )
        .expect("start Node tree");
        let child_pid = wait_for_marker_pid(&marker);
        assert_eq!(
            wait_run_terminal(&table, &run, Duration::from_secs(10)),
            RunStatus::Timeout
        );
        assert!(
            wait_process_exit(child_pid, Duration::from_secs(8)),
            "Node grandchild PID {child_pid} survived timeout"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn windows_script_parent_crash_drops_job_and_reaps_grandchild() {
        let dir = std::env::temp_dir().join(format!("windows-node-crash-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (script, marker) = write_node_tree_fixture(&dir, "process.exit(23);");
        let table = Arc::new(ScriptProcessTable::new());
        let run = start_argv_run(
            &table,
            "node-crash",
            20,
            vec!["node.exe".into(), script.to_string_lossy().into_owned()],
            dir.clone(),
            &dir,
            None,
            None,
        )
        .expect("start Node tree");
        let child_pid = wait_for_marker_pid(&marker);
        assert_eq!(
            wait_run_terminal(&table, &run, Duration::from_secs(10)),
            RunStatus::Failed
        );
        assert!(
            wait_process_exit(child_pid, Duration::from_secs(8)),
            "Node grandchild PID {child_pid} survived parent crash"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn windows_script_whitelist_rejects_shell_execution_without_side_effects() {
        let dir = std::env::temp_dir().join(format!("windows-script-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let marker = dir.join("never.txt");
        let table = Arc::new(ScriptProcessTable::new());
        let result = start_argv_run(
            &table,
            "test",
            2,
            vec![
                "powershell.exe".to_string(),
                "-Command".to_string(),
                format!("Set-Content '{}' hello", marker.display()),
            ],
            dir.clone(),
            &dir,
            None,
            None,
        );
        assert!(matches!(result, Err(RunError::UnsupportedPlatform)));
        assert!(!marker.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
