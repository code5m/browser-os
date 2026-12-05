//! Task 能力原生命令层（CAPABILITY_NATIVE_ADAPTER）。
//!
//! 承载 `task_list` / `task_add` / `task_update` / `task_remove` / `task_run_now`
//! 五个命令及其私有 helper（`task_trigger_label` / `task_target_params`）。
//! 命令体委托 `crate::tasks`（持久化 + 校验）与 `crate::scheduler`（执行引擎）；
//! 触发语义归属 `scheduler.rs`，本层只做 CRUD 与「立即跑一次」入口，执行唯一入口
//! 仍是 `script_runner`（F6）。
//!
//! 迁移自 `src-tauri/src/bridge.rs`（Native Physical Boundary Matrix /
//! native-physical-batch-task）。

use std::collections::HashMap;

use tauri::{AppHandle, Webview};

use crate::domain::{
    MissedRunPolicy, RetryPolicy, ScriptParam, TaskDef, TaskKind, TaskRunRecord, TaskTrigger,
    SCHED_MAX_HISTORY,
};
use crate::images::check_id;
use crate::script_runner::RunSnapshot;
use crate::shared::invocation::check_invocation_source;
use crate::workspace;

/// 触发方式的审计标签。**不含**用户输入的表达式正文（避免把任意字符串塞进审计）。
fn task_trigger_label(trigger: &TaskTrigger) -> &'static str {
    match trigger {
        TaskTrigger::Cron { .. } => "cron",
        TaskTrigger::Interval { .. } => "interval",
    }
}

/// 取目标（脚本 / 命令片段）的参数定义，用于 R-3 / R-4 校验。
fn task_target_params(
    app: &AppHandle,
    kind: TaskKind,
    target_id: &str,
) -> Result<Vec<ScriptParam>, String> {
    match kind {
        TaskKind::Script => {
            let script = workspace::load_scripts(app)?
                .into_iter()
                .find(|s| s.id == target_id)
                .ok_or_else(|| crate::tasks::TASK_TARGET_NOT_FOUND.to_string())?;
            if !script.enabled {
                return Err("SCRIPT_DISABLED".to_string());
            }
            Ok(script.params)
        }
        TaskKind::Command => {
            let snippet = workspace::load_snippets(app)?
                .into_iter()
                .find(|s| s.id == target_id)
                .ok_or_else(|| crate::tasks::TASK_TARGET_NOT_FOUND.to_string())?;
            if !snippet.enabled {
                return Err("SNIPPET_DISABLED".to_string());
            }
            Ok(snippet.params)
        }
        TaskKind::Agent => {
            crate::framework::ai::scheduled_agent_exists(app,target_id)?;
            Ok(vec![ScriptParam{name:"prompt".into(),label:"任务指令（不含敏感信息）".into(),
                param_type:crate::domain::ParamType::String,required:true,default:None,options:vec![],raw:false,secret:false}])
        }
    }
}

/// A6 §6 already permits task_list to include the recent task-run receipts.
/// Keep the same command, permissions and task-store lock. History is not a
/// scheduling watermark and an unreadable history never becomes an empty success.
#[derive(serde::Serialize)]
pub struct TaskListView {
    tasks: Vec<TaskDef>,
    runs: Option<Vec<TaskRunRecord>>,
    history_error: Option<&'static str>,
    active_runs: Vec<crate::scheduler::ActiveTaskRun>,
    reconciled_runs: Vec<crate::tasks::TaskAdmission>,
    agent_targets: Option<Vec<crate::framework::ai::ScheduledAgentTarget>>,
}

fn task_history_view(mut rows: Vec<TaskRunRecord>) -> Vec<TaskRunRecord> {
    if rows.len() > SCHED_MAX_HISTORY {
        let keep_from = rows.len() - SCHED_MAX_HISTORY;
        rows.drain(..keep_from);
    }
    // Expose only bounded, code-shaped failure labels, not arbitrary
    // process stderr, arguments or error details from historical records.
    for row in &mut rows {
        if let Some(code) = row.error_code.as_mut() {
            if !matches!(
                code.as_str(),
                "reentrant"
                    | "target_busy"
                    | "global_limit"
                    | "TASK_TARGET_NOT_FOUND"
                    | "TASK_SECRET_PARAM_FORBIDDEN"
                    | "TASK_PARAM_INVALID"
                    | "TASK_ALREADY_RUNNING"
                    | "TASK_PERSIST_FAILED"
                    | "SCRIPT_ALREADY_RUNNING"
                    | "SCRIPT_DISABLED"
                    | "SNIPPET_DISABLED"
                    | "SCRIPT_NOT_FOUND"
                    | "SNIPPET_NOT_FOUND"
                    | "SCRIPT_TIMEOUT"
                    | "SCRIPT_CANCELLED"
                    | "TIMEOUT"
                    | "CANCELLED"
            ) {
                *code = "TASK_RUN_ERROR".to_string();
            }
        }
    }
    rows
}

/// 任务列表及原生持久运行回执。secret 参数仍在定义期被拒绝落盘。
#[tauri::command]
pub fn task_list(app: AppHandle, webview: Webview) -> Result<TaskListView, String> {
    check_invocation_source(&webview, "task_list", None, &app)?;
    let _store_guard = crate::tasks::task_store_lock();
    let list = crate::tasks::load_tasks_at(&crate::tasks::tasks_file(&app))?;
    let (runs, history_error) =
        match crate::tasks::load_task_runs_at(&crate::tasks::task_runs_file(&app)) {
            Ok(rows) => (Some(task_history_view(rows)), None),
            Err(_) => (None, Some("TASK_HISTORY_UNAVAILABLE")),
        };
    let count = list.len();
    workspace::log_audit(&app, "task.runs.list", format!("count={count}"));
    Ok(TaskListView {
        tasks: list,
        runs,
        history_error,
        active_runs: crate::scheduler::active_task_runs(&app)?,
        reconciled_runs: crate::tasks::task_admission_reviews(&crate::tasks::task_admissions_file(&app))?,
        agent_targets: crate::framework::ai::scheduled_agent_targets(&app).ok(),
    })
}

/// Opt-in delivery settings. Reading is side-effect-free; changing either
/// channel requires a main-window confirmation. No task can set these.
#[tauri::command]
pub fn task_notification_config(app:AppHandle,webview:Webview,local:Option<bool>,cross_device:Option<bool>,confirmed:Option<bool>)
    ->Result<super::notifications::NotificationView,String>{
    check_invocation_source(&webview,"task_notification_config",None,&app)?;
    if webview.label()!="main"{return Err("NATIVE_SOURCE_DENIED".into());}
    super::notifications::configure(&workspace::data_dir(&app),local,cross_device,confirmed.unwrap_or(false))
}

/// 新建任务。默认 **不启用**（裁定 R-A6-1：自动执行必须是显式动作）；
/// 创建时即计算并落盘 `next_run_at`，便于 UI 展示「下次执行时间」。
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn task_add(
    app: AppHandle,
    webview: Webview,
    name: String,
    kind: TaskKind,
    target_id: String,
    trigger: TaskTrigger,
    params: Option<HashMap<String, String>>,
    missed_run_policy: Option<MissedRunPolicy>,
    catch_up_limit: Option<u32>,
    misfire_grace_secs: Option<u64>,
    retry: Option<RetryPolicy>,
    timeout_secs: Option<u32>,
    enabled: Option<bool>,
) -> Result<TaskDef, String> {
    check_invocation_source(&webview, "task_add", None, &app)?;
    let _store_guard = crate::tasks::task_store_lock();
    let supplied = params.unwrap_or_default();
    let path = crate::tasks::tasks_file(&app);
    let mut list = crate::tasks::load_tasks_at(&path)?;
    crate::tasks::check_capacity(list.len()).map_err(|e| e.code().to_string())?;
    let meta = task_target_params(&app, kind, &target_id)?;
    crate::tasks::validate_params(&meta, &supplied).map_err(|e| e.code().to_string())?;

    let now = chrono::Utc::now();
    let mut task = TaskDef {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        kind,
        target_id,
        params: supplied,
        enabled: enabled.unwrap_or(false),
        trigger,
        missed_run_policy: missed_run_policy.unwrap_or_default(),
        catch_up_limit: catch_up_limit.unwrap_or(3),
        misfire_grace_secs: misfire_grace_secs.unwrap_or(60),
        retry: retry.unwrap_or_default(),
        timeout_secs: timeout_secs.unwrap_or(0),
        last_fired_at: None,
        next_run_at: None,
        created_at: now,
        updated_at: now,
    };
    crate::tasks::validate_task(&task).map_err(|e| e.code().to_string())?;
    task.next_run_at = crate::tasks::next_fire_after(&task.trigger, now);
    list.push(task.clone());
    crate::tasks::save_tasks_at(&path, &list)
        .map_err(|_| crate::tasks::TASK_PERSIST_FAILED.to_string())?;

    let kind_label = task.kind.as_str();
    let trig_label = task_trigger_label(&task.trigger);
    let id = task.id.clone();
    workspace::log_audit(
        &app,
        "task.add",
        format!("id={id} kind={kind_label} trigger={trig_label}"),
    );
    Ok(task)
}

/// Merge user-editable fields while preserving the scheduler-owned watermark.
/// Recompute display schedule only on trigger changes or explicit re-enable.
fn merge_task_update(
    current: &TaskDef,
    mut next: TaskDef,
    now: chrono::DateTime<chrono::Utc>,
) -> TaskDef {
    let plan_changed = current.trigger != next.trigger || (!current.enabled && next.enabled);
    next.created_at = current.created_at;
    next.last_fired_at = current.last_fired_at;
    next.updated_at = now;
    next.next_run_at = if plan_changed {
        crate::tasks::next_fire_after(&next.trigger, now.max(current.last_fired_at.unwrap_or(now)))
    } else {
        current.next_run_at
    };
    next
}

/// 全量更新（按 id 替换）。`created_at` 由服务端保留，不可被前端改写；
/// 改 `trigger` 后重算 `next_run_at`（契约 §5.4）。
#[tauri::command]
pub fn task_update(app: AppHandle, webview: Webview, task: TaskDef) -> Result<TaskDef, String> {
    check_invocation_source(&webview, "task_update", None, &app)?;
    let _store_guard = crate::tasks::task_store_lock();
    let path = crate::tasks::tasks_file(&app);
    let mut list = crate::tasks::load_tasks_at(&path)?;
    let index = list
        .iter()
        .position(|t| t.id == task.id)
        .ok_or_else(|| crate::tasks::TASK_NOT_FOUND.to_string())?;
    // A10 R-4：参数校验在**更新期同样复跑** —— 防止脚本事后把参数改标 secret，
    // 而既有任务仍持有明文值。
    // A changed/deleted Agent must still be pausable without reauthorizing it.
    let unchanged_pause=task.kind==TaskKind::Agent&&!task.enabled&&list[index].kind==task.kind&&
        list[index].target_id==task.target_id&&list[index].params==task.params;
    if !unchanged_pause{
        let meta = task_target_params(&app, task.kind, &task.target_id)?;
        crate::tasks::validate_params(&meta, &task.params).map_err(|e| e.code().to_string())?;
    }
    crate::tasks::validate_task(&task).map_err(|e| e.code().to_string())?;

    // The scheduler owns both time fields. Never let an old edit draft
    // roll back a slot reserved durably after the user opened the editor.
    let next = merge_task_update(&list[index], task, chrono::Utc::now());
    list[index] = next.clone();
    crate::tasks::save_tasks_at(&path, &list)
        .map_err(|_| crate::tasks::TASK_PERSIST_FAILED.to_string())?;
    crate::scheduler::invalidate_task_retries(&next.id);

    let kind_label = next.kind.as_str();
    let trig_label = task_trigger_label(&next.trigger);
    let id = next.id.clone();
    workspace::log_audit(
        &app,
        "task.update",
        format!("id={id} kind={kind_label} trigger={trig_label}"),
    );
    Ok(next)
}

/// 删除任务：**先取消该任务的在飞运行**，再删持久化条目（契约 §5.4）。
/// `task-runs.json` 的历史**保留**（审计与排障需要），不随任务删除。
/// 幂等：id 不存在返回稳定错误码，不 panic。
#[tauri::command]
pub fn task_remove(app: AppHandle, webview: Webview, id: String) -> Result<bool, String> {
    check_invocation_source(&webview, "task_remove", None, &app)?;
    let _store_guard = crate::tasks::task_store_lock();
    check_id(&id, "任务 id")?;
    let path = crate::tasks::tasks_file(&app);
    let mut list = crate::tasks::load_tasks_at(&path)?;
    let before = list.len();
    let cancelled = crate::scheduler::cancel_in_flight(&app, &id);
    list.retain(|t| t.id != id);
    if list.len() == before {
        return Err(crate::tasks::TASK_NOT_FOUND.to_string());
    }
    crate::tasks::save_tasks_at(&path, &list)
        .map_err(|_| crate::tasks::TASK_PERSIST_FAILED.to_string())?;
    crate::scheduler::invalidate_task_retries(&id);
    workspace::log_audit(
        &app,
        "task.remove",
        format!("id={id} cancelled={cancelled}"),
    );
    Ok(true)
}

/// 立即触发一次（`trigger = Manual`）。**不推进** `last_fired_at` / `next_run_at`；
/// 同样受「同任务 in_flight」与全局并发约束，冲突时返回 `TASK_ALREADY_RUNNING`。
#[tauri::command]
pub fn task_run_now(app: AppHandle, webview: Webview, id: String) -> Result<RunSnapshot, String> {
    check_invocation_source(&webview, "task_run_now", None, &app)?;
    let _store_guard = crate::tasks::task_store_lock();
    check_id(&id, "任务 id")?;
    crate::scheduler::fire_now(&app, &id)
}

/// Explicitly authorized recovery of one unknown admission. This command
/// does not run a task, cancel a process, or manufacture a terminal receipt.
#[tauri::command]
pub fn task_reconcile_unknown(app:AppHandle,webview:Webview,task_id:String,run_id:String,
    outcome:crate::tasks::ReconciledOutcome,confirmed_ended:bool)->Result<bool,String>{
    check_invocation_source(&webview,"task_reconcile_unknown",None,&app)?;
    let _store_guard=crate::tasks::task_store_lock();
    check_id(&task_id,"任务 id")?;
    if run_id.len()!=40||run_id.strip_prefix("run-").and_then(|id|uuid::Uuid::parse_str(id).ok()).is_none_or(|id|id.get_version_num()!=4){
        return Err("TASK_ADMISSION_ID_INVALID".into());
    }
    crate::scheduler::reconcile_unknown(&app,&task_id,&run_id,outcome,confirmed_ended)?;
    workspace::log_audit(&app,"task.run.reconcile",format!("task_id={task_id} run_id={run_id}"));
    Ok(true)
}

#[cfg(test)]
mod task_command_receipt_tests {
    use super::*;
    use chrono::{Duration, TimeZone, Utc};

    fn fixture() -> TaskDef {
        let t = Utc.with_ymd_and_hms(2026, 12, 4, 8, 0, 0).single().unwrap();
        TaskDef {
            id: "task-a".into(),
            name: "test".into(),
            kind: TaskKind::Script,
            target_id: "script-a".into(),
            params: HashMap::new(),
            enabled: true,
            trigger: TaskTrigger::Interval { every_secs: 3600 },
            missed_run_policy: MissedRunPolicy::Skip,
            catch_up_limit: 3,
            misfire_grace_secs: 60,
            retry: RetryPolicy::default(),
            timeout_secs: 0,
            last_fired_at: Some(t),
            next_run_at: Some(t + Duration::hours(1)),
            created_at: t - Duration::days(1),
            updated_at: t,
        }
    }

    #[test]
    fn stale_edit_cannot_rewind_scheduler_watermark_or_reset_unchanged_plan() {
        let current = fixture();
        let mut stale = current.clone();
        stale.last_fired_at = None;
        stale.next_run_at = None;
        stale.name = "renamed".into();
        let now = current.updated_at + Duration::minutes(10);
        let result = merge_task_update(&current, stale, now);
        assert_eq!(result.last_fired_at, current.last_fired_at);
        assert_eq!(result.next_run_at, current.next_run_at);
        assert_eq!(result.created_at, current.created_at);
        assert_eq!(result.name, "renamed");
    }

    #[test]
    fn changed_plan_uses_server_time_without_rewriting_last_fired_at() {
        let current = fixture();
        let mut stale = current.clone();
        stale.trigger = TaskTrigger::Interval { every_secs: 1800 };
        stale.last_fired_at = None;
        let now = current.updated_at + Duration::minutes(10);
        let result = merge_task_update(&current, stale, now);
        assert_eq!(result.last_fired_at, current.last_fired_at);
        assert_eq!(result.next_run_at, Some(now + Duration::minutes(30)));
    }

    #[test]
    fn task_history_is_bounded_and_unknown_error_details_are_not_returned() {
        use crate::domain::{RunStatus, TaskRunTrigger};
        let t = fixture().updated_at;
        let rows = (0..SCHED_MAX_HISTORY + 1)
            .map(|i| TaskRunRecord {
                task_id: "task-a".into(),
                run_id: format!("run-{i}"),
                trigger: TaskRunTrigger::Scheduled,
                scheduled_at: t,
                attempt: 1,
                started_at: t,
                finished_at: Some(t),
                status: RunStatus::Failed,
                exit_code: Some(1),
                error_code: Some("SENSITIVE_IDENTIFIER".into()),
            })
            .collect();
        let view = task_history_view(rows);
        assert_eq!(view.len(), SCHED_MAX_HISTORY);
        assert_eq!(view[0].run_id, "run-1");
        assert_eq!(view[0].error_code.as_deref(), Some("TASK_RUN_ERROR"));
    }

}
