use crate::{actions, model::*, planner};
use std::sync::Arc;

// A pending start is consumed once. A manual stop must not restart the same task.
pub fn arm(state: &mut Workspace, task_id: &str, at: i64) {
    let running =
        actions::active(state).is_some_and(|s| s.activity.task_id.as_deref() == Some(task_id));
    let boundary = state
        .meta
        .plan
        .iter()
        .filter(|b| b.task_id == task_id && b.end > at)
        .map(|b| b.start.max(at))
        .min();
    let project_active = state
        .tasks
        .iter()
        .find(|t| t.id == task_id)
        .is_some_and(|t| crate::projects::available(state, &t.project_id));
    let paused = state.meta.paused_task_ids.iter().any(|id| id == task_id);
    if let Some(task) = state.tasks.iter_mut().find(|t| t.id == task_id) {
        task.auto_start_at =
            if task.auto_start && task.plannable() && project_active && !running && !paused {
                boundary
            } else {
                None
            };
    }
}

// The floor advances after startup or a clock/suspend gap. Never backfill work.
pub fn service(state: &mut Workspace, at: i64, floor: i64) -> AppResult<bool> {
    if state.meta.recovery_required {
        return Ok(false);
    }
    let mut due: Vec<_> = state
        .tasks
        .iter()
        .filter_map(|task| {
            task.auto_start_at
                .filter(|start| *start <= at)
                .map(|start| (start, task.order, task.id.clone()))
        })
        .collect();
    due.sort();
    let mut changed = false;
    for (scheduled, _, task_id) in due {
        let task = state
            .tasks
            .iter()
            .find(|t| t.id == task_id)
            .unwrap()
            .clone();
        let within_reservation = state
            .meta
            .plan
            .iter()
            .any(|b| b.task_id == task_id && b.start <= at && b.end > at);
        let reason = if state.meta.paused_task_ids.contains(&task_id) {
            Some("Auto-start skipped while the task is paused")
        } else if !task.auto_start
            || !task.plannable()
            || !crate::projects::available(state, &task.project_id)
        {
            Some("Auto-start disabled or task inactive")
        } else if scheduled < floor {
            Some("Auto-start missed while the app was closed or its clock was interrupted")
        } else if !within_reservation {
            Some("Auto-start reservation has ended or was removed")
        } else if task.timer_mode == TimerMode::Deadline
            && task.deadline.is_none_or(|due| due <= at)
        {
            Some("Auto-start skipped because the task deadline has passed")
        } else if planner::remaining(&task, &state.segments, at) == 0 {
            Some("Auto-start skipped because no estimated work remains")
        } else {
            None
        };
        if reason.is_none() && actions::active(state).is_some() {
            continue;
        }
        let before = serde_json::to_string(&task)?;
        if reason.is_none() {
            actions::begin_auto_start(state, &task, at)?;
        }
        let current = state.tasks.iter_mut().find(|t| t.id == task_id).unwrap();
        current.auto_start_at = None;
        current.version += 1;
        state.audit.push(Arc::new(Audit {
            id: id(),
            sequence: state.audit.len() as u64 + 1,
            at,
            kind: if reason.is_some() {
                "task_auto_start_skipped"
            } else {
                "task_auto_started"
            }
            .into(),
            reason: reason
                .unwrap_or(
                    "Started the task at its reserved time while no other activity was running",
                )
                .into(),
            before,
            after: serde_json::to_string(current)?,
        }));
        changed = true;
    }
    Ok(changed)
}
