//! M4-7 安全触发与退出：调度循环、重试、退出收口。
//!
//! 契约源：`logs/checkpoints/A6-M4-5-scheduler-contract-20260905-2330.md` §4 / §5（Lane A6 冻结）。
//!
//! 三条硬约束（由 `scripts/check-scheduler-policy.py` 机器守护）：
//!
//! - **F6**：本模块**只做触发**。执行唯一入口是 `script_runner::start_run` / `start_command`，
//!   禁止第二套进程/spawn 路径（`std::process::Command` / `sh -c` / `bash -c`）。
//! - **F7**：退出收口注册在 `bridge::register_shutdown_tasks`，`stop-scheduler` 的索引
//!   必须小于 `kill-running-scripts`（先停触发，再杀运行中的）。
//! - **§7**：tick / 主循环内**不得**逐轮写 `audit.json`（上限 1000 FIFO，每秒 1 条约
//!   17 分钟即把审计冲光）。审计调用一律下沉到 `record_*` 辅助函数，且只在真正
//!   触发 / 跳过 / 错过 / 拒绝 / 自动禁用时写（低频、动作级事件）。
//!
//! 时钟：判定逻辑（`next_fire_after` / `collect_missed_slots` / `is_missed` / `should_fire`）
//! 走 `tasks.rs` 的「时间入参」纯函数（可测性等价且更强）；本模块的 `Clock` trait
//! 供**主循环与 fire 路径**取当前时间，契约 §4.1 允许裸时钟的位置仅限 `SystemClock`
//! 实现与调度主循环。

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use tauri::{AppHandle, Manager};

use crate::bridge::AppState;
use crate::domain::{
    MissedRunPolicy, RunStatus, TaskDef, TaskRunRecord, TaskRunTrigger, SCHED_MAX_ATTEMPTS,
    SCHED_RETRY_TOTAL_BUDGET_SECS,
};
use crate::script_runner::{RunError, RunSnapshot, ScriptProcessTable, StartedRun};
use crate::tasks;

/// 主循环节拍：每轮等待的上界（契约 §4.3：`cap` = 1 秒）。
/// 停止信号由此获得 ≤1 秒（实际 ≤50 ms，见 `SystemClock::sleep_until_or_stop`）的响应上界。
const TICK_SECS: u64 = 1;
/// 停止轮询分片（在 `cap` 内再切分，进一步压低停止延迟）。
const STOP_POLL_MS: u64 = 50;

/// 同任务正在收尾（stop 已置位）时的跳过原因。
const SKIP_STOPPING: &str = "stopping";
static TASK_STORE_ERROR_REPORTED: AtomicBool = AtomicBool::new(false);
static TASK_HISTORY_ERROR_REPORTED: AtomicBool = AtomicBool::new(false);
static TASK_ADMISSION_ERROR_REPORTED: AtomicBool = AtomicBool::new(false);

// ----------------------------- 时钟（契约 §4.1） -----------------------------

/// 可注入时钟。**调度主循环与 fire 路径只经本 trait 取时间**。
pub trait Clock: Send + Sync {
    fn now_utc(&self) -> DateTime<Utc>;
    /// 可中断等待。返回 `true` = 到期；`false` = 被停止信号唤醒（应立即退出循环）。
    /// `cap`：单次等待硬上界，实现必须把 `deadline - now` 截断到 `cap` 以内。
    fn sleep_until_or_stop(&self, deadline: Instant, stop: &AtomicBool, cap: Duration) -> bool;
}

/// 唯一允许读系统时钟的实现。
pub struct SystemClock;

impl Clock for SystemClock {
    fn now_utc(&self) -> DateTime<Utc> {
        Utc::now()
    }

    fn sleep_until_or_stop(&self, deadline: Instant, stop: &AtomicBool, cap: Duration) -> bool {
        let now = Instant::now();
        let target = if deadline.duration_since(now) > cap {
            now + cap
        } else {
            deadline
        };
        loop {
            if stop.load(Ordering::SeqCst) {
                return false;
            }
            let now = Instant::now();
            if now >= target {
                return true;
            }
            std::thread::sleep((target - now).min(Duration::from_millis(STOP_POLL_MS)));
        }
    }
}

// ----------------------------- 触发计划（纯函数，可单测） -----------------------------

/// 一个待触发的计划触发点。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlannedFire {
    pub slot: DateTime<Utc>,
    /// true = 补跑（trigger 记为 `CatchUp`）
    pub catch_up: bool,
}

/// 本轮触发决策：应触发的 slot + 应记录的跳过/错过原因。
#[derive(Debug, Default, PartialEq, Eq)]
pub struct SlotPlan {
    pub fire: Vec<PlannedFire>,
    /// 记 `task.run.missed` 的原因（`skipped` / `over_limit`）
    pub missed: Vec<&'static str>,
    /// 记 `task.run.skipped` 的原因（`reentrant`）
    pub skipped: Vec<&'static str>,
}

/// 把收集到的 slot 转成「本轮该做什么」。
///
/// 纯函数（时间全部由入参给出），契约 §5.1 / §5.2 的决策集中在此，便于假时钟单测。
///
/// **O-A7-2（契约张力，已登记交 A0 裁定）**：契约 §5.1 允许 `CatchUp` 在一轮内补跑多个
/// slot，但 §5.2 同时规定「同任务 in_flight 非空则跳过、且**不排队**」。二者在满足
/// 「F9 同任务不并发」的前提下不可兼得：本函数按契约产出**意图**（`fire` 最多
/// `catch_up_limit` 个），执行层在每次真正触发后再查占用，超出的部分在下一轮
/// 按 `reentrant` 跳过（不消耗重试配额）。
pub fn plan_slots(
    slots: &[DateTime<Utc>],
    now: DateTime<Utc>,
    grace_secs: u64,
    policy: MissedRunPolicy,
    catch_up_limit: u32,
    last_fired_at: Option<DateTime<Utc>>,
    occupied: bool,
) -> SlotPlan {
    let mut plan = SlotPlan::default();
    let pending: Vec<DateTime<Utc>> = slots
        .iter()
        .copied()
        .filter(|s| last_fired_at.map(|l| *s > l).unwrap_or(true))
        .filter(|s| tasks::should_fire(now, *s))
        .collect();
    if pending.is_empty() {
        return plan;
    }
    // 同任务 in_flight：全部记 reentrant（F9；不排队、不消耗重试配额）
    if occupied {
        for _ in &pending {
            plan.skipped.push(tasks::SKIP_REENTRANT);
        }
        return plan;
    }

    let on_time: Vec<DateTime<Utc>> = pending
        .iter()
        .copied()
        .filter(|s| !tasks::is_missed(now, *s, grace_secs))
        .collect();
    let missed: Vec<DateTime<Utc>> = pending
        .iter()
        .copied()
        .filter(|s| tasks::is_missed(now, *s, grace_secs))
        .collect();

    if let Some(first) = on_time.first() {
        // 到点的触发点：正常触发最早的一个（触发后同任务即被占用，其余记 reentrant）
        plan.fire.push(PlannedFire {
            slot: *first,
            catch_up: false,
        });
        for _ in on_time.iter().skip(1) {
            plan.skipped.push(tasks::SKIP_REENTRANT);
        }
        return plan;
    }

    // 全部为错过：按策略决定补跑
    match policy {
        MissedRunPolicy::Skip => {
            for _ in &missed {
                plan.missed.push(tasks::MISSED_SKIPPED);
            }
        }
        MissedRunPolicy::RunOnce => {
            // 只补**最新**那个错过的触发点
            if let Some(latest) = missed.last() {
                plan.fire.push(PlannedFire {
                    slot: *latest,
                    catch_up: true,
                });
                for _ in missed.iter().take(missed.len().saturating_sub(1)) {
                    plan.missed.push(tasks::MISSED_SKIPPED);
                }
            }
        }
        MissedRunPolicy::CatchUp => {
            let limit = catch_up_limit.max(1) as usize;
            for (i, slot) in missed.iter().enumerate() {
                if i < limit {
                    plan.fire.push(PlannedFire {
                        slot: *slot,
                        catch_up: true,
                    });
                } else {
                    plan.missed.push(tasks::MISSED_OVER_LIMIT);
                }
            }
        }
    }
    plan
}

// ----------------------------- 运行态 -----------------------------

/// Under the task-store lock, explicit successful edits invalidate older
/// retry chains, including edit-then-revert. Arc identity cannot be reused
/// while an older chain still retains it. No renderer-supplied authority.
fn retry_generations() -> &'static Mutex<HashMap<String, Arc<()>>> {
    static GENERATIONS: OnceLock<Mutex<HashMap<String, Arc<()>>>> = OnceLock::new();
    GENERATIONS.get_or_init(|| Mutex::new(HashMap::new()))
}
fn retry_generation(id: &str) -> Arc<()> {
    Arc::clone(retry_generations().lock().unwrap_or_else(|p| p.into_inner())
        .entry(id.to_owned()).or_insert_with(|| Arc::new(())))
}
pub(crate) fn invalidate_task_retries(id: &str) {
    retry_generations().lock().unwrap_or_else(|p| p.into_inner()).remove(id);
}
#[derive(Debug, Clone)]
struct RetryOrigin {
    generation: Arc<()>,
    definition: TaskDef,
}
impl RetryOrigin {
    fn capture(task: &TaskDef) -> Self {
        Self { generation: retry_generation(&task.id), definition: task.clone() }
    }
    fn matches_generation(&self, task: &TaskDef, generation: &Arc<()>) -> bool {
        let old = &self.definition;
        Arc::ptr_eq(&self.generation, generation)
            && task.id == old.id && task.created_at == old.created_at
            && task.enabled && old.enabled
            && task.kind == old.kind && task.target_id == old.target_id
            && task.params == old.params && task.trigger == old.trigger
            && task.missed_run_policy == old.missed_run_policy
            && task.catch_up_limit == old.catch_up_limit
            && task.misfire_grace_secs == old.misfire_grace_secs
            && task.retry == old.retry && task.timeout_secs == old.timeout_secs
    }
    fn matches(&self, task: &TaskDef) -> bool {
        self.matches_generation(task, &retry_generation(&task.id))
    }
}
fn retry_eligible(origin: &RetryOrigin, task: &TaskDef, slot: DateTime<Utc>,
    attempt: u32, now: DateTime<Utc>, generation: &Arc<()>) -> bool {
    origin.matches_generation(task, generation)
        && attempt >= 2 && attempt <= task.retry.max_attempts.min(SCHED_MAX_ATTEMPTS)
        && task.last_fired_at.is_none_or(|last| last <= slot)
        && now >= slot
        && retry_within_budget(slot, now, SCHED_RETRY_TOTAL_BUDGET_SECS)
}

// One scheduler owns both existing process supervisors and read-only
// Agent text receipts. No second timer or autonomous tool runtime.
#[derive(Debug)]
struct AgentFlight {
    run_id:String,
    state:Mutex<RunSnapshot>,
    cancel:AtomicBool,
    returned_unknown:AtomicBool,
}
#[derive(Debug)]
enum TaskSupervisor { Script(StartedRun), Agent(Arc<AgentFlight>) }
impl TaskSupervisor {
    fn run_id(&self)->&str {match self{Self::Script(run)=>run.run_id(),Self::Agent(run)=>&run.run_id}}
    fn snapshot(&self)->RunSnapshot{match self{Self::Script(run)=>run.snapshot(),Self::Agent(run)=>run.state.lock().unwrap_or_else(|p|p.into_inner()).clone()}}
    fn unknown(&self)->bool{matches!(self,Self::Agent(run) if run.returned_unknown.load(Ordering::Acquire))}
}
/// 某个任务的在飞运行（同任务不并发的判据）。
#[derive(Debug, Clone)]
struct InFlight {
    run_id: String,
    supervisor: Arc<TaskSupervisor>,
    origin: RetryOrigin,
    scheduled_at: DateTime<Utc>,
    attempt: u32,
    trigger: TaskRunTrigger,
    // Freeze terminal evidence before the process table can evict its snapshot.
    // The entry stays occupied until this exact receipt reaches durable history.
    receipt: Option<TaskRunRecord>,
}

/// 等待重试的运行。
#[derive(Debug, Clone)]
struct PendingRetry {
    task_id: String,
    origin: RetryOrigin,
    scheduled_at: DateTime<Utc>,
    attempt: u32,
    due_at: DateTime<Utc>,
}

fn in_flight() -> &'static Mutex<HashMap<String, InFlight>> {
    static IN_FLIGHT: OnceLock<Mutex<HashMap<String, InFlight>>> = OnceLock::new();
    IN_FLIGHT.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 触发结果。错误码用稳定字符串（`RunError::code()` 或 `TASK_*`）。
enum FireOutcome {
    Started(String),
    /// 跳过（reentrant / target_busy / global_limit）：不消耗重试配额
    Skipped(&'static str),
    /// 持久性错误：自动 `enabled = false`
    Reject(&'static str),
    /// 可重试错误
    Retryable(&'static str),
}

// ----------------------------- 生命周期 -----------------------------

/// 调度器句柄：停止位。注册在 `ShutdownCoordinator`（任务名 `stop-scheduler`）。
pub struct SchedulerHandle {
    stop: AtomicBool,
}

fn handle_slot() -> &'static OnceLock<SchedulerHandle> {
    static HANDLE: OnceLock<SchedulerHandle> = OnceLock::new();
    &HANDLE
}

/// 供 `bridge::register_shutdown_tasks` 调用：置停止位（**不 join 线程、不取消在飞运行**）。
pub fn request_stop() {
    if let Some(h) = handle_slot().get() {
        h.stop.store(true, Ordering::SeqCst);
    }
}

fn stop_requested(app: &AppHandle) -> bool {
    if let Some(h) = handle_slot().get() {
        if h.stop.load(Ordering::SeqCst) {
            return true;
        }
    }
    app.state::<AppState>()
        .shutdown_requested
        .load(Ordering::SeqCst)
}

/// 启动调度线程（整个进程只启动一次）。
pub fn start(app: AppHandle) {
    let slot = handle_slot();
    if slot.get().is_some() {
        return;
    }
    let _ = slot.set(SchedulerHandle {
        stop: AtomicBool::new(false),
    });
    std::thread::spawn(move || run_loop(&app));
}

// ----------------------------- 主循环 -----------------------------

/// 调度主循环。
///
/// ⚠️ 契约 §7：本函数体内**不得**直接写审计（审计下沉到 `record_*`）。
fn run_loop(app: &AppHandle) {
    let clock = SystemClock;
    let mut retries: Vec<PendingRetry> = Vec::new();
    loop {
        if stop_requested(app) {
            break;
        }
        let now = clock.now_utc();
        tick(app, now, &mut retries);
        let stop = handle_slot().get().map(|h| &h.stop);
        match stop {
            Some(stop) => {
                let deadline = Instant::now() + Duration::from_secs(TICK_SECS);
                if !clock.sleep_until_or_stop(deadline, stop, Duration::from_secs(TICK_SECS)) {
                    break;
                }
            }
            None => break,
        }
    }
    eprintln!("[scheduler] 调度线程已退出");
}

/// 一轮扫描：回收已结束运行 → 到期的重试 → 逐任务触发 → 落盘。
///
/// ⚠️ 契约 §7：本函数体内**不得**直接写审计（审计下沉到 `record_*`）。
fn tick(app: &AppHandle, now: DateTime<Utc>, retries: &mut Vec<PendingRetry>) {
    let _store_guard = tasks::task_store_lock();
    retain_terminal_receipts(app, now);
    let path = tasks::tasks_file(app);
    let mut list = match tasks::load_tasks_at(&path) {
        Ok(list) => {
            TASK_STORE_ERROR_REPORTED.store(false, Ordering::Release);
            list
        }
        Err(_) => {
            if !TASK_STORE_ERROR_REPORTED.swap(true, Ordering::AcqRel) {
                eprintln!("[scheduler] TASK_STORE_UNAVAILABLE: scheduling paused; existing bytes preserved");
            }
            return;
        }
    };
    retry_generations().lock().unwrap_or_else(|p| p.into_inner())
        .retain(|id, _| list.iter().any(|task| &task.id == id));
    let mut dirty = false;

    // 1) 回收已结束的运行，并挑出需要自动禁用的任务（持久性错误）
    for task_id in reap_finished(app, &list, retries, now) {
        if let Some(task) = list.iter_mut().find(|t| t.id == task_id) {
            if task.enabled {
                task.enabled = false;
                task.updated_at = now;
                dirty = true;
                record_auto_disabled(app, &task.id, tasks::TASK_TARGET_NOT_FOUND);
            }
        }
    }

    // A corrupt/unavailable admission ledger fails closed; do not advance
    // any more scheduled watermarks or dispatch manual/automatic retries.
    let admissions = match recover_admissions(app) {
        Ok(rows) => { TASK_ADMISSION_ERROR_REPORTED.store(false, Ordering::Release); rows }
        Err(_) => {
            if !TASK_ADMISSION_ERROR_REPORTED.swap(true, Ordering::AcqRel) {
                eprintln!("[scheduler] TASK_ADMISSION_STORE_UNAVAILABLE: scheduling paused");
            }
            if dirty { let _ = tasks::save_tasks_at(&path,&list); }
            return;
        }
    };

    // 2) 到期的重试。Recheck revision and the actual dispatch time.
    let mut deferred: Vec<PendingRetry> = Vec::new();
    for retry in retries.drain(..) {
        let Some(index) = list.iter().position(|t| t.id == retry.task_id) else { continue; };
        let task = &mut list[index];
        if !retry_eligible(&retry.origin, task, retry.scheduled_at, retry.attempt,
            now, &retry_generation(&task.id)) { continue; }
        if retry.due_at > now {
            deferred.push(retry);
            continue;
        }
        if blocked_by_admission(&admissions, task) { continue; }
        if is_occupied(&task.id) {
            record_skip(app, &task.id, tasks::SKIP_REENTRANT);
            continue;
        }
        match fire(app, task, retry.scheduled_at, TaskRunTrigger::Retry, retry.attempt) {
            FireOutcome::Started(_) => {}
            FireOutcome::Skipped(reason) => record_skip(app, &task.id, reason),
            FireOutcome::Reject(code) => {
                record_reject(app, &task.id, code);
                task.enabled = false;
                task.updated_at = now;
                dirty = true;
                record_auto_disabled(app, &task.id, code);
            }
            FireOutcome::Retryable(code) => {
                record_reject(app, &task.id, code);
                if let Some(next) = next_retry(app, task, retry.origin, retry.scheduled_at, retry.attempt, now) {
                    deferred.push(next);
                }
            }
        }
    }
    *retries = deferred;

    // 3) 逐任务扫描
    // Pre-spawn writes must include all earlier task mutations in this tick.
    for index in 0..list.len() {
        let mut owned_task = list[index].clone();
        let task = &mut owned_task;
        if !task.enabled || blocked_by_admission(&admissions, task) {
            continue;
        }
        let anchor = task.last_fired_at.unwrap_or(task.created_at);
        // 时钟回拨：不追补、不倒退（契约 §4.5）
        if let Some(last) = task.last_fired_at {
            if now < last {
                record_clock_rewind(app, &task.id);
                let next = tasks::next_fire_after(&task.trigger, now);
                if task.next_run_at != next {
                    task.next_run_at = next;
                    task.updated_at = now;
                    dirty = true;
                }
                list[index] = task.clone();
                continue;
            }
        }
        if is_occupied(&task.id) {
            continue;
        }
        let slots = tasks::collect_missed_slots(&task.trigger, anchor, now);
        if !slots.is_empty() {
            let plan = plan_slots(
                &slots,
                now,
                task.misfire_grace_secs,
                task.missed_run_policy,
                task.catch_up_limit,
                task.last_fired_at,
                is_occupied(&task.id),
            );
            for reason in &plan.missed {
                record_missed(app, &task.id, reason);
            }
            for reason in &plan.skipped {
                record_skip(app, &task.id, reason);
            }
            for planned in &plan.fire {
                // 每触发一次后任务即被占用：后续计划点下一轮按 reentrant 跳过（O-A7-2）
                if is_occupied(&task.id) {
                    record_skip(app, &task.id, tasks::SKIP_REENTRANT);
                    continue;
                }
                let trigger = if planned.catch_up {
                    TaskRunTrigger::CatchUp
                } else {
                    TaskRunTrigger::Scheduled
                };
                let slot = planned.slot;

                // Reserve the slot durably before spawning. A crash after spawn
                // but before the old end-of-tick save must not replay the slot
                // on restart. The trade-off is intentional: persistence failure
                // skips one run instead of risking duplicate execution.
                let previous = task.clone();
                reserve_scheduled_slot(task, slot, now);
                list[index] = task.clone();
                if tasks::save_tasks_at(&path, &list).is_err() {
                    *task = previous;
                    list[index] = task.clone();
                    record_reject(app, &task.id, tasks::TASK_PERSIST_FAILED);
                    break;
                }
                dirty = false;

                match fire(app, task, slot, trigger, 1) {
                    FireOutcome::Started(_) => {
                        // The reservation above is already durable before spawn.
                    }
                    FireOutcome::Skipped(reason) => record_skip(app, &task.id, reason),
                    FireOutcome::Reject(code) => {
                        record_reject(app, &task.id, code);
                        task.enabled = false;
                        task.updated_at = now;
                        dirty = true;
                        record_auto_disabled(app, &task.id, code);
                        break;
                    }
                    FireOutcome::Retryable(code) => {
                        record_reject(app, &task.id, code);
                        if let Some(retry) = next_retry(app, task, RetryOrigin::capture(task), slot, 1, now) {
                            retries.push(retry);
                        }
                    }
                }
            }
        }
        // 推进 next_run_at（永远指向未来的第一个触发点）
        let base = now.max(anchor);
        let next = tasks::next_fire_after(&task.trigger, base);
        if task.next_run_at != next {
            task.next_run_at = next;
            task.updated_at = now;
            dirty = true;
        }
        list[index] = task.clone();
    }

    if dirty {
        let _ = tasks::save_tasks_at(&path, &list);
    }
}

fn blocked_by_admission(rows: &[tasks::TaskAdmission], task: &TaskDef) -> bool {
    rows.iter().any(|row|row.task_id==task.id||row.target_id==task.target_id)
}
fn receipt_matches(row: &tasks::TaskAdmission, record: &TaskRunRecord) -> bool {
    record.task_id==row.task_id && record.run_id==row.run_id && record.trigger==row.trigger
        && record.scheduled_at==row.scheduled_at && record.attempt==row.attempt
        && record.status.is_terminal() && record.finished_at.is_some_and(|end|end>=record.started_at)
}
fn recover_admissions(app: &AppHandle) -> Result<Vec<tasks::TaskAdmission>,String> {
    let path=tasks::task_admissions_file(app);
    let rows=tasks::load_task_admissions(&path)?;
    let orphaned:Vec<_>=rows.iter().filter(|row|!is_occupied(&row.task_id)).collect();
    if orphaned.is_empty(){return Ok(rows);}
    // No per-second scanning of the bounded but potentially large script output
    // history. Missing/ambiguous data never means that a run did not happen.
    static LAST_RECOVERY: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();
    let mut previous=LAST_RECOVERY.get_or_init(||Mutex::new(None)).lock().unwrap_or_else(|p|p.into_inner());
    if previous.as_ref().is_some_and(|time|time.elapsed()<Duration::from_secs(30)){return Ok(rows);}
    *previous=Some(Instant::now());drop(previous);
    let task_history=tasks::load_task_runs_at(&tasks::task_runs_file(app))?;
    // This is the existing runner's terminal receipt store. No output or raw
    // driver errors are copied into the task ledger.
    let script_history: Vec<crate::script_runner::ScriptRunRecord>=crate::workspace::load_json_list_at(
        &crate::workspace::script_runs_file(app),"脚本终态回执").unwrap_or_default();
    for row in orphaned {
        let recorded=task_history.iter().filter(|record|record.run_id==row.run_id).collect::<Vec<_>>();
        if recorded.len()==1 && receipt_matches(row,recorded[0]){
            tasks::retire_task_admission(&path,&row.task_id,&row.run_id)?;
            continue;
        }
        if !recorded.is_empty(){continue;}
        if crate::framework::ai::scheduled_agent_id_valid(&row.target_id) {
            let Some(run)=row.run_id.strip_prefix("run-").and_then(|v|uuid::Uuid::parse_str(v).ok()) else{continue;};
            if let Ok(Some((status,started_at,finished_at)))=crate::framework::ai::scheduled_agent_receipt(app,&row.target_id,run){
                let record=TaskRunRecord{task_id:row.task_id.clone(),run_id:row.run_id.clone(),
                    trigger:row.trigger,scheduled_at:row.scheduled_at,attempt:row.attempt,started_at,
                    finished_at:Some(finished_at),status,exit_code:None,error_code:if status==RunStatus::Succeeded{None}else{Some("TASK_AGENT_RUN_ERROR".into())}};
                tasks::append_task_run(&tasks::task_runs_file(app),&record)?;
                tasks::retire_task_admission(&path,&row.task_id,&row.run_id)?;
            }
            continue;
        }
        let mut matches=script_history.iter().filter(|record|record.run_id==row.run_id);
        let Some(receipt)=matches.next() else {continue;};
        if matches.next().is_some() || receipt.script_id!=row.target_id || !receipt.status.is_terminal()
            || receipt.finished_at<receipt.started_at { continue; }
        let record=TaskRunRecord{task_id:row.task_id.clone(),run_id:row.run_id.clone(),
            trigger:row.trigger,scheduled_at:row.scheduled_at,attempt:row.attempt,
            started_at:receipt.started_at,finished_at:Some(receipt.finished_at),status:receipt.status,
            exit_code:receipt.exit_code,error_code:if receipt.error.is_some(){Some("TASK_RUN_ERROR".into())}else{None}};
        tasks::append_task_run(&tasks::task_runs_file(app),&record)?;
        tasks::retire_task_admission(&path,&row.task_id,&row.run_id)?;
        // Recovered receipts are history only. Never reconstruct an automatic
        // retry chain from the previous process's task configuration.
    }
    tasks::load_task_admissions(&path)
}

fn is_occupied(task_id: &str) -> bool {
    in_flight()
        .lock()
        .map(|m| m.contains_key(task_id))
        .unwrap_or_else(|p| p.into_inner().contains_key(task_id))
}

/// Advance the durable scheduling cursor before a process is started.
///
/// Keeping this as a small pure state transition makes the crash window
/// explicit: the caller persists these fields before entering `fire`.
fn reserve_scheduled_slot(task: &mut TaskDef, slot: DateTime<Utc>, now: DateTime<Utc>) {
    let fired = task
        .last_fired_at
        .map(|last| last.max(slot))
        .unwrap_or(slot);
    task.last_fired_at = Some(fired);
    task.next_run_at = tasks::next_fire_after(&task.trigger, now.max(fired));
    task.updated_at = now;
}

fn mark_in_flight(
    task: &TaskDef,
    supervisor: TaskSupervisor,
    scheduled_at: DateTime<Utc>,
    attempt: u32,
    trigger: TaskRunTrigger,
) {
    let mut guard = in_flight().lock().unwrap_or_else(|p| p.into_inner());
    guard.insert(
        task.id.clone(),
        InFlight {
            run_id: supervisor.run_id().to_owned(),
            supervisor: Arc::new(supervisor),
            origin: RetryOrigin::capture(task),
            scheduled_at,
            attempt,
            trigger,
            receipt: None,
        },
    );
}

fn retain_terminal_receipts(_app: &AppHandle, now: DateTime<Utc>) {
    let mut guard = in_flight().lock().unwrap_or_else(|p| p.into_inner());
    // Returned without a verifiable terminal receipt: release only the
    // finished worker reference, NOT the durable admission. The next
    // snapshot exposes it as unknown; explicit reconciliation is required.
    guard.retain(|_,flight|!flight.supervisor.unknown());
    for (task_id, flight) in guard.iter_mut() {
        if flight.receipt.is_some() { continue; }
        // Only the exact supervisor can establish a terminal result.
        let snapshot = flight.supervisor.snapshot();
        if !snapshot.status.is_terminal() { continue; }
        flight.receipt = Some(TaskRunRecord {
            task_id: task_id.clone(),
            run_id: flight.run_id.clone(),
            trigger: flight.trigger,
            scheduled_at: flight.scheduled_at,
            attempt: flight.attempt,
            started_at: snapshot.started_at,
            finished_at: snapshot.finished_at.or(Some(now)),
            status: snapshot.status,
            exit_code: snapshot.exit_code,
            error_code: snapshot.error,
        });
    }
}

/// 回收已结束的运行：写 `task-runs.json` + 审计，并安排重试。
/// 返回**需要自动禁用**的任务 id（持久性错误）。
fn reap_finished(
    app: &AppHandle,
    list: &[TaskDef],
    retries: &mut Vec<PendingRetry>,
    now: DateTime<Utc>,
) -> Vec<String> {
    let finished: Vec<(String, InFlight, TaskRunRecord)> = {
        let guard = in_flight().lock().unwrap_or_else(|p| p.into_inner());
        guard
            .iter()
            .filter_map(|(task_id, flight)| {
                flight
                    .receipt
                    .as_ref()
                    .map(|record| (task_id.clone(), flight.clone(), record.clone()))
            })
            .collect()
    };
    let mut to_disable = Vec::new();
    for (task_id, flight, record) in finished {
        let status = record.status;
        let error_code = record.error_code.clone();
        if tasks::append_task_run(&tasks::task_runs_file(app), &record).is_err() {
            if !TASK_HISTORY_ERROR_REPORTED.swap(true, Ordering::AcqRel) {
                eprintln!(
                    "[scheduler] TASK_HISTORY_UNAVAILABLE: terminal receipts retained for retry"
                );
            }
            continue;
        }
        if tasks::retire_task_admission(&tasks::task_admissions_file(app),&task_id,&flight.run_id).is_err(){
            if !TASK_ADMISSION_ERROR_REPORTED.swap(true,Ordering::AcqRel){
                eprintln!("[scheduler] TASK_ADMISSION_RETIRE_UNCONFIRMED: terminal receipt retained");
            }
            continue;
        }
        TASK_HISTORY_ERROR_REPORTED.store(false, Ordering::Release);
        let mut guard = in_flight().lock().unwrap_or_else(|p| p.into_inner());
        if guard
            .get(&task_id)
            .is_some_and(|current| current.run_id == flight.run_id)
        {
            guard.remove(&task_id);
        }
        drop(guard);
        // Delivery is ancillary: only exact durable live terminal receipts
        // enter a bounded worker. No notification can change run state/retry.
        super::notifications::enqueue(crate::workspace::data_dir(app),&record);

        // The old revision's terminal receipt remains in history, but it
        // must never disable or retry the replacement task definition.
        let Some(task) = list.iter().find(|t| t.id == task_id) else { continue; };
        if !flight.origin.matches(task) { continue; }
        if error_code.as_deref().is_some_and(is_persistent_error) {
            to_disable.push(task_id.clone());
            continue;
        }
        if matches!(status, RunStatus::Failed | RunStatus::Timeout) {
            if let Some(retry) = next_retry(app, task, flight.origin, flight.scheduled_at, flight.attempt, now) {
                retries.push(retry);
            }
        }
    }
    to_disable
}

fn is_persistent_error(code: &str) -> bool {
    matches!(
        code,
        "SCRIPT_PATH_REJECTED"
            | "CWD_REJECTED"
            | "TIMEOUT_TOO_LARGE"
            | "INVALID_PARAM_NAME"
            | "PARAM_REQUIRED"
            | "DANGEROUS_NEWLINE"
            | "DANGEROUS_CONTROL_CHAR"
            | tasks::TASK_TARGET_NOT_FOUND
    )
}

fn next_retry(app: &AppHandle, task: &TaskDef, origin: RetryOrigin,
    slot: DateTime<Utc>, attempt: u32, now: DateTime<Utc>) -> Option<PendingRetry> {
    let next_attempt = attempt.checked_add(1)?;
    let due_at = now + chrono::Duration::seconds(retry_delay(app, task, attempt) as i64);
    if !retry_eligible(&origin, task, slot, next_attempt, due_at, &retry_generation(&task.id)) {
        return None;
    }
    Some(PendingRetry { task_id: task.id.clone(), origin, scheduled_at: slot, attempt: next_attempt, due_at })
}

fn retry_delay(app: &AppHandle, task: &TaskDef, attempt: u32) -> u64 {
    let base = tasks::retry_delay_secs(&task.retry, attempt);
    let max = task.retry.max_delay_secs.max(base);
    // seed 取运行计数，保证同一轮不同任务的抖动不整齐对齐
    let seed = app.state::<AppState>().script_runs.running_count() as u64 + attempt as u64;
    tasks::jitter_secs(base, seed, max)
}

/// R-11：重试总时长硬上界（自最初触发点 `scheduled_at` 起算）。
/// `due_at` 落在 `budget_secs` 内才允许继续重试；超出则放弃后续重试，
/// 失败任务保持终态（不自动禁用——属可重试错误，非持久性错误）。
fn retry_within_budget(
    scheduled_at: DateTime<Utc>,
    due_at: DateTime<Utc>,
    budget_secs: u64,
) -> bool {
    (due_at - scheduled_at).num_seconds() <= budget_secs as i64
}

// ----------------------------- 触发（F6：唯一执行入口） -----------------------------

/// 触发一次运行。**只做调度**：真正执行交给 `script_runner`。
fn fire(
    app: &AppHandle,
    task: &TaskDef,
    slot: DateTime<Utc>,
    trigger: TaskRunTrigger,
    attempt: u32,
) -> FireOutcome {
    // 调用 start_* 之前最后一次查停止位（契约 §5.5：TOCTOU 最小化）
    if stop_requested(app) {
        return FireOutcome::Skipped(SKIP_STOPPING);
    }
    let admission_path=tasks::task_admissions_file(app);
    let admissions=match tasks::load_task_admissions(&admission_path){
        Ok(rows)=>rows,
        Err(_)=>return FireOutcome::Skipped("TASK_ADMISSION_STORE_UNAVAILABLE"),
    };
    if blocked_by_admission(&admissions,task){return FireOutcome::Skipped("TASK_ADMISSION_UNRESOLVED");}
    let run_uuid=uuid::Uuid::new_v4();
    let admission=tasks::TaskAdmission{task_id:task.id.clone(),target_id:task.target_id.clone(),
        run_id:format!("run-{run_uuid}"),trigger,scheduled_at:slot,attempt,admitted_at:SystemClock.now_utc(),review:None};
    let before_spawn=||{
        if stop_requested(app){return Err(RunError::AdmissionRejected("TASK_STOPPING".into()));}
        tasks::admit_task_run(&admission_path,admission.clone()).map_err(RunError::AdmissionRejected)
    };
    if task.kind==crate::domain::TaskKind::Agent {
        if tasks::validate_task(task).is_err(){return FireOutcome::Reject("TASK_AGENT_INPUT_DENIED");}
        if in_flight().lock().unwrap_or_else(|p|p.into_inner()).values()
            .filter(|flight|matches!(flight.supervisor.as_ref(),TaskSupervisor::Agent(_))).count()>=2 {
            return FireOutcome::Skipped(tasks::SKIP_GLOBAL_LIMIT);
        }
        let Some(prompt)=task.params.get("prompt") else{return FireOutcome::Reject("TASK_AGENT_INPUT_DENIED");};
        let prepared=match crate::framework::ai::prepare_scheduled_agent(app,&task.target_id,prompt){
            Ok(value)=>value,Err(_)=>return FireOutcome::Reject("TASK_AGENT_REVIEW_REQUIRED"),
        };
        if before_spawn().is_err(){return FireOutcome::Skipped("TASK_ADMISSION_REJECTED");}
        let run_id=admission.run_id.clone();
        let target_id=task.target_id.clone();
        let run=Arc::new(AgentFlight{run_id:run_id.clone(),cancel:AtomicBool::new(false),
            returned_unknown:AtomicBool::new(false),state:Mutex::new(RunSnapshot{
                run_id:run_id.clone(),script_id:target_id.clone(),status:RunStatus::Running,
                started_at:SystemClock.now_utc(),finished_at:None,exit_code:None,error:None,
                output_tail:String::new(),truncated:false,output_seq:0})});
        let worker=Arc::clone(&run);
        let host=app.clone();
        let deadline=Duration::from_secs(if task.timeout_secs==0{60}else{task.timeout_secs} as u64);
        let spawned=std::thread::Builder::new().name("scheduled-agent-text".into()).spawn(move||{
            let start=Instant::now();
            let cancelled=||worker.cancel.load(Ordering::Acquire)||stop_requested(&host)||start.elapsed()>=deadline;
            // Existing ProductionExecution owns the provider lease and
            // encrypted result; never persist prompt or answer in script history.
            let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||prepared.execute(run_uuid,&cancelled)));
            let receipt=crate::framework::ai::scheduled_agent_receipt(&host,&target_id,run_uuid);
            match receipt {
                Ok(Some((status,started_at,finished_at)))=>{
                    let mut state=worker.state.lock().unwrap_or_else(|p|p.into_inner());
                    state.started_at=started_at;state.finished_at=Some(finished_at);
                    state.status=status;
                    if status!=RunStatus::Succeeded{state.error=Some("TASK_AGENT_RUN_ERROR".into());}
                }
                _=>{
                    let _=result;
                    worker.returned_unknown.store(true,Ordering::Release);
                }
            }
        });
        if spawned.is_err(){return FireOutcome::Skipped("TASK_ADMISSION_UNRESOLVED");}
        record_run_start(app,&task.id,&run_id,trigger.as_str());
        mark_in_flight(task,TaskSupervisor::Agent(run),slot,attempt,trigger);
        return FireOutcome::Started(run_id);
    }
    let roots = crate::workspace::allowed_roots(app);
    let home = match app.path().home_dir() {
        Ok(h) => h,
        Err(_) => return FireOutcome::Reject("HOME_UNAVAILABLE"),
    };
    let table: Arc<ScriptProcessTable> = Arc::clone(&app.state::<AppState>().script_runs);
    let records = Some(crate::workspace::script_runs_file(app));

    let result = match task.kind {
        crate::domain::TaskKind::Script => {
            let scripts = match crate::workspace::load_scripts(app) {
                Ok(scripts) => scripts,
                Err(_) => return FireOutcome::Retryable("TASK_STORE_UNAVAILABLE"),
            };
            let script = match scripts.into_iter().find(|s| s.id == task.target_id) {
                Some(s) => s,
                None => return FireOutcome::Reject(tasks::TASK_TARGET_NOT_FOUND),
            };
            if !script.enabled {
                return FireOutcome::Reject("SCRIPT_DISABLED");
            }
            // A10 R-4：复跑 R-3 定义期校验（secret 参数 / 必填 / 键集）。
            // 目标脚本事后把某参数改标 secret，或新增必填参数，既有任务持有明文值
            // 或缺值会在真正执行前被拒，并走 §5.2 持久性错误处置（自动禁用 + 审计）。
            if let Err(e) = tasks::validate_params(&script.params, &task.params) {
                return FireOutcome::Reject(e.code());
            }
            let body = match crate::workspace::script_body_path(app, &script.path) {
                Ok(p) => p,
                Err(_) => return FireOutcome::Reject("SCRIPT_PATH_REJECTED"),
            };
            let mut meta = script;
            if task.timeout_secs > 0 {
                meta.timeout_secs = task.timeout_secs;
            }
            crate::script_runner::start_run_owned_with_admission(
                &table,
                &meta,
                &body,
                &task.params,
                &roots,
                &home,
                Some(app.clone()),
                records,
                Some(run_uuid),
                before_spawn,
            )
        }
        crate::domain::TaskKind::Command => {
            let snippets = match crate::workspace::load_snippets(app) {
                Ok(snippets) => snippets,
                Err(_) => return FireOutcome::Retryable("TASK_STORE_UNAVAILABLE"),
            };
            let snippet = match snippets.into_iter().find(|s| s.id == task.target_id) {
                Some(s) => s,
                None => return FireOutcome::Reject(tasks::TASK_TARGET_NOT_FOUND),
            };
            if !snippet.enabled {
                return FireOutcome::Reject("SNIPPET_DISABLED");
            }
            // A10 R-4：同上，命令片段也复跑 R-3 定义期校验。
            if let Err(e) = tasks::validate_params(&snippet.params, &task.params) {
                return FireOutcome::Reject(e.code());
            }
            let mut snippet = snippet;
            if task.timeout_secs > 0 {
                snippet.timeout_secs = task.timeout_secs;
            }
            crate::script_runner::start_command_owned_with_admission(
                &table,
                &snippet,
                &task.params,
                &roots,
                &home,
                Some(app.clone()),
                records,
                Some(run_uuid),
                before_spawn,
            )
        }
        crate::domain::TaskKind::Agent => unreachable!("Agent uses the reviewed text owner above"),
    };

    match result {
        Ok(supervisor) => {
            let run_id = supervisor.run_id().to_owned();
            record_run_start(app, &task.id, &run_id, trigger.as_str());
            // 触发成功后**立即**登记在飞（含计划触发点与第几次尝试）：
            // 后续 slot 在下一轮按 reentrant 跳过，不排队、不消耗重试配额（F9）。
            mark_in_flight(task, TaskSupervisor::Script(supervisor), slot, attempt, trigger);
            FireOutcome::Started(run_id)
        }
        Err(e) => {
            // If publication was attempted and we cannot exclude a durable
            // fence, retain it. Never auto-retry an uncertain dispatch.
            match tasks::load_task_admissions(&admission_path){
                Ok(rows) if rows.iter().any(|row|row.run_id==admission.run_id)=>return FireOutcome::Skipped("TASK_ADMISSION_UNRESOLVED"),
                Err(_)=>return FireOutcome::Skipped("TASK_ADMISSION_STORE_UNAVAILABLE"),
                _=>{}
            }
            if matches!(&e,RunError::AdmissionRejected(_)){return FireOutcome::Skipped("TASK_ADMISSION_REJECTED");}
            let code = e.code();
            match e {
                RunError::AlreadyRunning { .. } => {
                    record_skip(app, &task.id, tasks::SKIP_TARGET_BUSY);
                    FireOutcome::Skipped(tasks::SKIP_TARGET_BUSY)
                }
                RunError::TooManyRuns { .. } => {
                    record_skip(app, &task.id, tasks::SKIP_GLOBAL_LIMIT);
                    FireOutcome::Skipped(tasks::SKIP_GLOBAL_LIMIT)
                }
                RunError::InvalidParam(_)
                | RunError::ScriptPathRejected(_)
                | RunError::CwdRejected(_)
                | RunError::TimeoutTooLarge { .. }
                | RunError::UnknownRun(_)
                | RunError::AdmissionRejected(_) => {
                    record_reject(app, &task.id, code);
                    FireOutcome::Reject(code)
                }
                RunError::SpawnFailed(_) | RunError::UnsupportedPlatform => {
                    FireOutcome::Retryable(code)
                }
            }
        }
    }
}

// ----------------------------- 命令层入口 -----------------------------

/// `task_run_now`：立即触发一次（`trigger = Manual`）。
///
/// **不推进** `last_fired_at` / `next_run_at`（契约 §5.4：不干扰计划）。
pub fn fire_now(app: &AppHandle, id: &str) -> Result<RunSnapshot, String> {
    crate::images::validate_id(id).map_err(|_| tasks::TASK_NOT_FOUND.to_string())?;
    let task = tasks::load_tasks_at(&tasks::tasks_file(app))?
        .into_iter()
        .find(|t| t.id == id)
        .ok_or_else(|| tasks::TASK_NOT_FOUND.to_string())?;
    if is_occupied(id) {
        return Err(tasks::TASK_ALREADY_RUNNING.to_string());
    }
    let admissions=recover_admissions(app)?;
    if blocked_by_admission(&admissions,&task){return Err("TASK_ADMISSION_UNRESOLVED".into());}
    let now = SystemClock.now_utc();
    match fire(app, &task, now, TaskRunTrigger::Manual, 1) {
        FireOutcome::Started(run_id) => in_flight().lock().unwrap_or_else(|p| p.into_inner())
            .get(id).filter(|flight| flight.run_id == run_id)
            .map(|flight| flight.supervisor.snapshot())
            .ok_or_else(|| "UNKNOWN_RUN".to_string()),
        FireOutcome::Skipped(reason) if reason.starts_with("TASK_ADMISSION_") => Err(reason.to_string()),
        FireOutcome::Skipped(_) => Err(tasks::TASK_ALREADY_RUNNING.to_string()),
        FireOutcome::Reject(code) | FireOutcome::Retryable(code) => Err(code.to_string()),
    }
}

/// Explicit operator recovery under task_store_lock. It only pauses affected
/// tasks, advances their scheduling cursor (not a receipt), and records the
/// attestation. The next execution requires a separate user action.
pub(crate) fn reconcile_unknown(app:&AppHandle,task_id:&str,run_id:&str,
    outcome:tasks::ReconciledOutcome,confirmed_ended:bool)->Result<(),String>{
    if !confirmed_ended||stop_requested(app){return Err("TASK_RECONCILIATION_CONFIRM_REQUIRED".into());}
    let path=tasks::task_admissions_file(app);
    let row=recover_admissions(app)?.into_iter().find(|row|row.task_id==task_id&&row.run_id==run_id)
        .ok_or("TASK_ADMISSION_NOT_PENDING")?;
    if is_occupied(&row.task_id)||app.state::<AppState>().script_runs.has_running_script(&row.target_id){
        return Err("TASK_ADMISSION_OWNER_STILL_RUNNING".into());
    }
    // The current process cannot prove an orphaned external process stopped.
    // This explicit review records the operator's verification, not a native
    // Succeeded/Failed receipt. Pause all matching definitions BEFORE release.
    let task_path=tasks::tasks_file(app);
    let mut list=tasks::load_tasks_at(&task_path)?;
    let now=SystemClock.now_utc();
    for task in list.iter_mut().filter(|task|task.id==row.task_id||task.target_id==row.target_id){
        task.enabled=false;
        reserve_scheduled_slot(task,now,now);
        invalidate_task_retries(&task.id);
    }
    tasks::save_tasks_at(&task_path,&list).map_err(|_|tasks::TASK_PERSIST_FAILED.to_string())?;
    tasks::review_task_admission(&path,task_id,run_id,outcome,now)
}

/// Read-only projection of the scheduler's exact in-flight ownership.
#[derive(serde::Serialize)]
pub struct ActiveTaskRun {
    task_id: String,
    target_id: String,
    run_id: String,
    trigger: TaskRunTrigger,
    scheduled_at: DateTime<Utc>,
    attempt: u32,
    started_at: Option<DateTime<Utc>>,
    state: &'static str,
    cancel_available: bool,
    reconcile_available: bool,
}

/// Called under the existing task-store lock. No new process, command or timer.
/// A missing process snapshot is unknown, not evidence of a running process.
pub fn active_task_runs(app: &AppHandle) -> Result<Vec<ActiveTaskRun>,String> {
    let entries: Vec<_> = in_flight().lock().unwrap_or_else(|p| p.into_inner())
        .iter().map(|(id, flight)| (id.clone(), flight.clone())).collect();
    let admissions=tasks::load_task_admissions(&tasks::task_admissions_file(app))?;
    let mut rows: Vec<_> = entries.into_iter().map(|(task_id, flight)| {
        let snapshot = Some(flight.supervisor.snapshot());
        let state = if flight.receipt.is_some() || snapshot.as_ref().is_some_and(|s| s.status.is_terminal()) {
            "awaiting_history"
        } else if snapshot.as_ref().is_some_and(|s| s.status == RunStatus::Running) {
            "running"
        } else {
            "unknown"
        };
        ActiveTaskRun {
            task_id,
            target_id: flight.origin.definition.target_id.clone(),
            run_id: flight.run_id,
            trigger: flight.trigger,
            scheduled_at: flight.scheduled_at,
            attempt: flight.attempt,
            started_at: snapshot.as_ref().map(|s| s.started_at)
                .or_else(|| flight.receipt.as_ref().map(|r| r.started_at)),
            state,
            cancel_available: state == "running",
            reconcile_available: false,
        }
    }).collect();
    for row in admissions {
        if rows.iter().any(|active|active.run_id==row.run_id){continue;}
        let available=!is_occupied(&row.task_id)&&!app.state::<AppState>().script_runs.has_running_script(&row.target_id);
        rows.push(ActiveTaskRun{task_id:row.task_id,target_id:row.target_id,run_id:row.run_id,trigger:row.trigger,
            scheduled_at:row.scheduled_at,attempt:row.attempt,started_at:None,state:"unknown",cancel_available:false,reconcile_available:available});
    }
    rows.sort_by(|a,b| b.scheduled_at.cmp(&a.scheduled_at).then_with(|| a.task_id.cmp(&b.task_id)));
    Ok(rows)
}

/// `task_remove` 前的收口：取消该任务的在飞运行（契约 §5.4）。
/// 返回被取消的运行数。
pub fn cancel_in_flight(app: &AppHandle, id: &str) -> usize {
    let target = {
        let guard = in_flight().lock().unwrap_or_else(|p| p.into_inner());
        guard.get(id).map(|f| f.run_id.clone())
    };
    let Some(run_id) = target else {
        return 0;
    };
    let table = Arc::clone(&app.state::<AppState>().script_runs);
    let ok = cancel_agent_run(&run_id) || table.cancel(&run_id).is_ok();
    // Cancellation requests do not erase ownership. Reaping records the
    // eventual terminal outcome durably before retiring this in-flight entry.
    if ok {
        1
    } else {
        0
    }
}

/// Main-window cancellation bridge reuses the exact scheduler-owned Run ID.
pub(crate) fn cancel_agent_run(run_id:&str)->bool{
    let guard=in_flight().lock().unwrap_or_else(|p|p.into_inner());
    for flight in guard.values().filter(|flight|flight.run_id==run_id){
        if let TaskSupervisor::Agent(run)=flight.supervisor.as_ref(){
            run.cancel.store(true,Ordering::Release);
            return true;
        }
    }
    false
}

// ----------------------------- 审计（契约 §7，低频动作级） -----------------------------

/// 审计 detail 只含 `task_id` / `run_id` / `reason` / `status` / `error_code`，
/// **不含**参数值、命令正文、脚本正文、输出、任何凭据。
/// 契约 §7（A10 R-1）：每次执行都产生的 start/finish **不进** `audit.json`——
/// 最小间隔 60s 的任务单任务即 1440 次/天，会把 cap 1000 的环形缓冲整体冲掉。
/// 执行明细一律落 `task-runs.json`（见 `reap_finished` 的 `append_task_run`）。
/// 仅「手工触发」是低频用户动作，记一条 `task.run.manual`（契约 §6）。
fn record_run_start(app: &AppHandle, task_id: &str, run_id: &str, trigger: &str) {
    if trigger == "manual" {
        crate::workspace::log_audit(
            app,
            "task.run.manual",
            format!("task_id={task_id} run_id={run_id} trigger=manual"),
        );
    }
}

fn record_skip(app: &AppHandle, task_id: &str, reason: &str) {
    crate::workspace::log_audit(
        app,
        "task.run.skipped",
        format!("task_id={task_id} reason={reason}"),
    );
}

fn record_missed(app: &AppHandle, task_id: &str, reason: &str) {
    crate::workspace::log_audit(
        app,
        "task.run.missed",
        format!("task_id={task_id} reason={reason}"),
    );
}

fn record_reject(app: &AppHandle, task_id: &str, error_code: &str) {
    crate::workspace::log_audit(
        app,
        "task.run.reject",
        format!("task_id={task_id} error_code={error_code}"),
    );
}

fn record_auto_disabled(app: &AppHandle, task_id: &str, error_code: &str) {
    crate::workspace::log_audit(
        app,
        "task.auto_disabled",
        format!("task_id={task_id} error_code={error_code}"),
    );
}

fn record_clock_rewind(app: &AppHandle, task_id: &str) {
    crate::workspace::log_audit(app, "task.clock.rewind", format!("task_id={task_id}"));
}

// ---------------------------------------------------------------------------
// 单测：假时钟下的错过执行 / 重入 / 重试决策（T-sched-c5~c7、c10、c13）
// 真实进程取证归 M4-7.d（`T-trig-*`，需 /proc 与真实子进程，本卡不代签）。
// ---------------------------------------------------------------------------
#[cfg(test)]
mod scheduler_tests {
    use super::*;

    fn slots_from(base: DateTime<Utc>, every_secs: i64, count: usize) -> Vec<DateTime<Utc>> {
        (1..=count)
            .map(|i| base + chrono::Duration::seconds(every_secs * i as i64))
            .collect()
    }

    // ---------- T-sched-c5：Skip 策略不补跑 ----------

    #[test]
    fn t_sched_c5_skip_policy_never_catches_up() {
        let base = Utc::now();
        let slots = slots_from(base, 60, 5);
        let now = base + chrono::Duration::seconds(600);
        let plan = plan_slots(&slots, now, 60, MissedRunPolicy::Skip, 3, None, false);
        assert!(plan.fire.is_empty(), "Skip 策略不得补跑");
        assert_eq!(plan.missed.len(), 5, "5 个错过的触发点各记一条 missed");
        assert!(plan.missed.iter().all(|r| *r == tasks::MISSED_SKIPPED));
    }

    // ---------- T-sched-c6：RunOnce 只补最新一次 ----------

    #[test]
    fn t_sched_c6_run_once_fires_latest_slot_only() {
        let base = Utc::now();
        let slots = slots_from(base, 60, 5);
        let now = base + chrono::Duration::seconds(600);
        let plan = plan_slots(&slots, now, 60, MissedRunPolicy::RunOnce, 3, None, false);
        assert_eq!(plan.fire.len(), 1, "RunOnce 只补跑一次");
        assert_eq!(plan.fire[0].slot, slots[4], "必须补**最新**那个错过的点");
        assert!(plan.fire[0].catch_up);
        assert_eq!(plan.missed.len(), 4);
    }

    // ---------- T-sched-c7：CatchUp 受 catch_up_limit 上界 ----------

    #[test]
    fn t_sched_c7_catch_up_is_bounded_by_limit() {
        let base = Utc::now();
        let slots = slots_from(base, 60, 10);
        let now = base + chrono::Duration::seconds(3600);
        let plan = plan_slots(&slots, now, 60, MissedRunPolicy::CatchUp, 3, None, false);
        assert_eq!(plan.fire.len(), 3, "catch_up_limit=3 → 至多补 3 次");
        assert_eq!(plan.missed.len(), 7);
        assert!(plan.missed.iter().all(|r| *r == tasks::MISSED_OVER_LIMIT));

        let plan_all = plan_slots(&slots, now, 60, MissedRunPolicy::CatchUp, 50, None, false);
        assert_eq!(plan_all.fire.len(), 10, "上限放大后全部补跑");
    }

    // ---------- T-sched-c10：同任务并发触发 → reentrant 跳过 ----------

    #[test]
    fn t_sched_c10_same_task_is_never_reentrant() {
        let base = Utc::now();
        let slots = slots_from(base, 60, 3);
        let now = base + chrono::Duration::seconds(600);
        let plan = plan_slots(&slots, now, 60, MissedRunPolicy::CatchUp, 5, None, true);
        assert!(plan.fire.is_empty(), "占用中不得触发");
        assert_eq!(plan.skipped.len(), 3);
        assert!(plan.skipped.iter().all(|r| *r == tasks::SKIP_REENTRANT));
    }

    #[test]
    fn admission_recovery_requires_exact_terminal_receipt() {
        let now=Utc::now();
        let row=tasks::TaskAdmission{task_id:"task-a".into(),target_id:"target-a".into(),
            run_id:format!("run-{}",uuid::Uuid::new_v4()),trigger:TaskRunTrigger::Scheduled,
            scheduled_at:now,attempt:1,admitted_at:now,review:None};
        let mut record=TaskRunRecord{task_id:row.task_id.clone(),run_id:row.run_id.clone(),
            trigger:row.trigger,scheduled_at:now,attempt:1,started_at:now,finished_at:None,
            status:RunStatus::Running,exit_code:None,error_code:None};
        assert!(!receipt_matches(&row,&record));
        record.status=RunStatus::Succeeded;record.finished_at=Some(now);
        assert!(receipt_matches(&row,&record));
        record.attempt=2;assert!(!receipt_matches(&row,&record));
        record.attempt=1;record.task_id="different-task".into();assert!(!receipt_matches(&row,&record));
    }

    #[test]
    fn scheduled_slot_is_reserved_before_spawn_window() {
        let slot = Utc::now();
        let now = slot + chrono::Duration::seconds(1);
        let mut task = TaskDef {
            id: "reservation-test".into(),
            name: "reservation-test".into(),
            kind: crate::domain::TaskKind::Script,
            target_id: "target".into(),
            params: std::collections::HashMap::new(),
            enabled: true,
            trigger: crate::domain::TaskTrigger::Interval { every_secs: 60 },
            missed_run_policy: MissedRunPolicy::Skip,
            catch_up_limit: 1,
            misfire_grace_secs: 60,
            retry: crate::domain::RetryPolicy::default(),
            timeout_secs: 60,
            last_fired_at: None,
            next_run_at: None,
            created_at: slot,
            updated_at: slot,
        };

        reserve_scheduled_slot(&mut task, slot, now);

        assert_eq!(task.last_fired_at, Some(slot));
        assert_eq!(
            task.next_run_at,
            Some(now + chrono::Duration::seconds(60)),
            "预留槽位后必须立即推进下一次计划"
        );
        assert_eq!(task.updated_at, now);
    }

    #[test]
    fn retry_origin_rejects_revision_changes_reverts_and_expired_budget() {
        let slot = Utc::now();
        let mut task = TaskDef {
            id: "retry-origin-fixture".into(), name: "fixture".into(),
            kind: crate::domain::TaskKind::Script, target_id: "target".into(),
            params: HashMap::new(), enabled: true,
            trigger: crate::domain::TaskTrigger::Interval { every_secs: 60 },
            missed_run_policy: MissedRunPolicy::Skip, catch_up_limit: 1,
            misfire_grace_secs: 60,
            retry: crate::domain::RetryPolicy { max_attempts: 3, ..Default::default() },
            timeout_secs: 60, last_fired_at: Some(slot), next_run_at: None,
            created_at: slot, updated_at: slot,
        };
        let generation = Arc::new(());
        let origin = RetryOrigin { generation: Arc::clone(&generation), definition: task.clone() };
        let now = slot + chrono::Duration::seconds(1);
        assert!(retry_eligible(&origin, &task, slot, 2, now, &generation));
        task.updated_at = now;
        assert!(retry_eligible(&origin, &task, slot, 3, now, &generation));
        assert!(!retry_eligible(&origin, &task, slot, 4, now, &generation));
        task.target_id = "replacement".into();
        assert!(!retry_eligible(&origin, &task, slot, 2, now, &generation));
        task.target_id = "target".into();
        assert!(!retry_eligible(&origin, &task, slot, 2, now, &Arc::new(())));
        task.enabled = false;
        assert!(!retry_eligible(&origin, &task, slot, 2, now, &generation));
        task.enabled = true;
        assert!(!retry_eligible(&origin, &task, slot, 2,
            slot + chrono::Duration::seconds(SCHED_RETRY_TOTAL_BUDGET_SECS as i64 + 1), &generation));
        task.last_fired_at = Some(now);
        assert!(!retry_eligible(&origin, &task, slot, 2, now, &generation));
    }

    // ---------- last_fired_at 判重：已触发的 slot 不再出计划 ----------

    #[test]
    fn already_fired_slots_are_filtered_out() {
        let base = Utc::now();
        let slots = slots_from(base, 60, 5);
        let now = base + chrono::Duration::seconds(600);
        let plan = plan_slots(
            &slots,
            now,
            60,
            MissedRunPolicy::CatchUp,
            5,
            Some(slots[2]),
            false,
        );
        assert!(
            plan.fire.iter().all(|f| f.slot > slots[2]),
            "已触发的 slot 必须被过滤（判重真相源 = last_fired_at）"
        );
    }

    // ---------- 未错过的到点点：正常触发且只触发一次 ----------

    #[test]
    fn on_time_slot_fires_once_and_rest_are_reentrant() {
        let base = Utc::now();
        let slots = slots_from(base, 60, 3);
        // now 距最早 slot 仅 10 秒（≤ grace 60），判为「到点」而非「错过」
        let now = slots[0] + chrono::Duration::seconds(10);
        let plan = plan_slots(&slots, now, 60, MissedRunPolicy::Skip, 3, None, false);
        assert_eq!(plan.fire.len(), 1);
        assert!(!plan.fire[0].catch_up, "到点触发不是补跑");
        assert_eq!(plan.fire[0].slot, slots[0]);
    }

    // ---------- 契约 §4.3：可中断等待在 stop 置位后立即返回 ----------

    #[test]
    fn interruptible_sleep_returns_false_when_stopped() {
        let clock = SystemClock;
        let stop = AtomicBool::new(true);
        let start = Instant::now();
        let fired = clock.sleep_until_or_stop(
            Instant::now() + Duration::from_secs(10),
            &stop,
            Duration::from_secs(1),
        );
        assert!(!fired, "stop 已置位时必须立即返回 false");
        assert!(
            start.elapsed() < Duration::from_millis(500),
            "停止响应必须远快于 cap"
        );

        let stop2 = AtomicBool::new(false);
        let fired2 = clock.sleep_until_or_stop(
            Instant::now() + Duration::from_millis(30),
            &stop2,
            Duration::from_secs(1),
        );
        assert!(fired2, "未 stop 且到期应返回 true");
    }

    // ---------- 持久性错误分类 ----------

    #[test]
    fn persistent_errors_are_recognized() {
        assert!(is_persistent_error("SCRIPT_PATH_REJECTED"));
        assert!(is_persistent_error(tasks::TASK_TARGET_NOT_FOUND));
        assert!(
            !is_persistent_error("SPAWN_FAILED"),
            "可重试错误不得自动禁用"
        );
        assert!(!is_persistent_error("TIMEOUT"));
    }

    // ---------- R-11：重试总时长硬上界 ----------

    #[test]
    fn retry_total_duration_is_bounded() {
        use crate::domain::SCHED_RETRY_TOTAL_BUDGET_SECS;
        let base = Utc::now();
        // 超过预算的 due_at 必须被拒
        let too_late = base + chrono::Duration::seconds(SCHED_RETRY_TOTAL_BUDGET_SECS as i64 + 1);
        assert!(
            !retry_within_budget(base, too_late, SCHED_RETRY_TOTAL_BUDGET_SECS),
            "超出总时长预算必须放弃重试"
        );
        // 边界内（含等号）允许
        let on_edge = base + chrono::Duration::seconds(SCHED_RETRY_TOTAL_BUDGET_SECS as i64);
        assert!(
            retry_within_budget(base, on_edge, SCHED_RETRY_TOTAL_BUDGET_SECS),
            "预算边界内应允许重试"
        );
        // 更小的预算同样生效
        assert!(
            !retry_within_budget(base, base + chrono::Duration::seconds(100), 60),
            "更小的预算必须拒绝超界重试"
        );
    }
}
