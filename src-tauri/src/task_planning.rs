use crate::{model::*, planner, projects};
use chrono::Duration;
use std::{collections::HashSet, sync::Arc};

pub fn reserve(state: &mut Workspace, task_id: &str, requested: i64, at: i64) -> AppResult<()> {
    reserve_with_hours(state, task_id, requested, at, false)
}

pub(crate) fn reserve_with_hours(
    state: &mut Workspace,
    task_id: &str,
    requested: i64,
    at: i64,
    extend_hours: bool,
) -> AppResult<()> {
    if !state.meta.calendar.accepted {
        return Err(AppError::new(
            "validation",
            "Review working hours before scheduling a task",
        ));
    }
    let task = state
        .tasks
        .iter()
        .find(|t| {
            t.id == task_id && t.plannable() && crate::projects::available(state, &t.project_id)
        })
        .ok_or_else(|| AppError::new("validation", "Choose an open, active task"))?;
    let zone = planner::zone(&state.meta.calendar)?;
    let horizon = planner::local_instant(planner::date_at(at, zone) + Duration::days(90), 0, zone)?;
    if requested >= horizon || planner::date_at(requested, zone) < planner::date_at(at, zone) {
        return Err(AppError::new(
            "validation",
            "Choose today or a future start within 90 days",
        ));
    }
    let need = planner::remaining_millis(task, &state.segments, at);
    if need == 0 {
        return Ok(());
    }
    let calendar = projects::calendar(state, &task.project_id);
    let slots = reservation_slots(
        state,
        Some(task_id),
        &calendar,
        at,
        requested.max(at),
        need,
        extend_hours,
    )?;
    let blocks: Vec<_> = slots
        .into_iter()
        .map(|(start, end)| Block {
            id: id(),
            task_id: task_id.into(),
            start,
            end,
            manual: true,
            pinned: false,
        })
        .collect();
    // A new task never moves existing reservations or rewrites previous dates.
    state
        .meta
        .plan
        .retain(|b| b.task_id != task_id || b.end <= at);
    state.meta.plan.extend(blocks.clone());
    state.meta.plan.sort_by_key(|b| b.start);
    let old_breaks = state.breaks.clone();
    let mut busy: Vec<_> = state
        .meta
        .plan
        .iter()
        .map(|b| (b.start, b.end))
        .chain(
            state
                .events
                .iter()
                .filter(|e| !e.archived)
                .map(|e| (e.start, e.end)),
        )
        .chain(
            state
                .breaks
                .iter()
                .filter(|b| !b.archived && (b.mode == "at_time" || b.start <= at))
                .map(|b| (b.start, b.end)),
        )
        .collect();
    let mut order: Vec<_> = (0..state.breaks.len()).collect();
    order.sort_by_key(|index| {
        (
            state.breaks[*index].preferred_start,
            state.breaks[*index].id.clone(),
        )
    });
    for index in order {
        let entry = &mut state.breaks[index];
        if entry.archived || entry.mode != "after_task" || entry.start <= at {
            continue;
        }
        let duration = entry.end - entry.start;
        let mut start = entry.preferred_start.max(at);
        for _ in 0..=busy.len() {
            if let Some(end) = busy
                .iter()
                .filter(|(s, e)| start < *e && start + duration > *s)
                .map(|(_, e)| *e)
                .max()
            {
                start = end;
            } else {
                break;
            }
        }
        entry.start = start;
        entry.end = start + duration;
        busy.push((entry.start, entry.end));
    }
    if state.meta.baseline.is_empty() {
        let initial = planner::current(state, at, "First automatic reservation")?;
        state.meta.baseline_blocks = state.meta.plan.clone();
        state.meta.baseline = initial.forecasts;
        state.meta.baseline_calendar = Some(state.meta.calendar.clone());
        crate::projects::remember_baseline(state);
    }
    crate::auto_start::arm(state, task_id, at);
    state.audit.push(Arc::new(Audit {
        id: id(),
        sequence: state.audit.len() as u64 + 1,
        at,
        kind: "task_auto_scheduled".into(),
        reason: if extend_hours {
            "Allowed outside working hours for this task only"
        } else {
            "Reserved available work time from the task's planned start"
        }
        .into(),
        before: serde_json::json!({ "planned_start": requested, "breaks": old_breaks }).to_string(),
        after: serde_json::json!({ "blocks": blocks, "breaks": state.breaks }).to_string(),
    }));
    Ok(())
}

/// Use the same free intervals for the warning, the reviewed plan and the saved task.
pub(crate) fn outside_hours_option(
    state: &Workspace,
    task_id: Option<&str>,
    project_id: &str,
    at: i64,
    from: i64,
    need: i64,
) -> AppResult<Option<OutsideHours>> {
    let calendar = projects::calendar(state, project_id);
    let slots = match reservation_slots(state, task_id, &calendar, at, from, need, true) {
        Ok(slots) => slots,
        Err(error) if error.code == "schedule_conflict" => return Ok(None),
        Err(error) => return Err(error),
    };
    Ok(slots
        .iter()
        .any(|&(s, e)| planner::working_millis(&calendar, s, e) < e - s)
        .then(|| OutsideHours {
            start: slots[0].0,
            finish: slots[slots.len() - 1].1,
        }))
}

fn reservation_slots(
    state: &Workspace,
    task_id: Option<&str>,
    calendar: &Calendar,
    at: i64,
    from: i64,
    mut need: i64,
    extend_hours: bool,
) -> AppResult<Vec<(i64, i64)>> {
    let zone = planner::zone(calendar)?;
    let horizon = planner::local_instant(planner::date_at(at, zone) + Duration::days(90), 0, zone)?;
    if from >= horizon || need <= 0 {
        return Ok(vec![]);
    }
    let mut occupied: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| Some(b.task_id.as_str()) != task_id)
        .map(|b| (b.start, b.end))
        .chain(
            state
                .events
                .iter()
                .filter(|e| !e.archived)
                .map(|e| (e.start, e.end)),
        )
        .chain(
            state
                .breaks
                .iter()
                .filter(|b| !b.archived && (b.mode == "at_time" || b.start <= at))
                .map(|b| (b.start, b.end)),
        )
        .collect();
    if let Some(active) = crate::actions::active(state)
        .filter(|s| task_id.is_none() || s.activity.task_id.as_deref() != task_id)
    {
        let seconds = active
            .activity
            .task_id
            .as_ref()
            .and_then(|id| state.tasks.iter().find(|t| &t.id == id))
            .map(|task| planner::remaining(task, &state.segments, at))
            .or_else(|| {
                state
                    .interruptions
                    .iter()
                    .find(|i| Some(&i.id) == active.interruption_id.as_ref())
                    .map(|i| ((i.start + i.estimated_seconds * 1000 - at) / 1000).max(0))
            })
            .unwrap_or(0);
        if seconds > 0 {
            occupied.push((at, at + seconds * 1000));
        }
    }
    let mut windows = planner::windows(calendar, from, 90)?;
    if extend_hours {
        // Open only this booking's date. A task crossing midnight can finish its
        // requested duration, without opening later days for spillover.
        let day = planner::date_at(from, zone);
        let until = planner::local_instant(day, 1440, zone)?
            .max(from + need)
            .min(horizon);
        let extra = planner::all_hours(calendar);
        let days = (planner::date_at(until - 1, zone) - day).num_days() + 1;
        windows.extend(
            planner::windows(&extra, from, days)?
                .into_iter()
                .map(|(s, e)| (s, e.min(until)))
                .filter(|(s, e)| s < e),
        );
        windows = planner::merge_windows(windows);
    }
    let mut slots = vec![];
    for (start, end) in planner::subtract(windows, &occupied) {
        if start >= horizon || need == 0 {
            break;
        }
        let used = (end.min(horizon) - start).min(need);
        slots.push((start, start + used));
        need -= used;
    }
    if need > 0 {
        return Err(AppError::new(
            "schedule_conflict",
            "No room for this task within 90 days. Reduce the effort or leave it unscheduled.",
        ));
    }
    Ok(slots)
}

pub fn reserve_today(state: &mut Workspace, at: i64) -> AppResult<bool> {
    if !state.meta.calendar.accepted || state.meta.recovery_required {
        return Ok(false);
    }
    let zone = planner::zone(&state.meta.calendar)?;
    let today = planner::date_at(at, zone);
    let reserved: HashSet<_> = state.meta.plan.iter().map(|b| b.task_id.as_str()).collect();
    let mut pending: Vec<_> = state
        .tasks
        .iter()
        .filter(|t| {
            t.plannable()
                && crate::projects::available(state, &t.project_id)
                && !state.projects.iter().any(|p| {
                    p.id == t.project_id && p.last_archived_at.is_some_and(|at| t.created_at <= at)
                })
                && !reserved.contains(t.id.as_str())
        })
        .filter_map(|t| {
            t.planned_start
                .filter(|start| {
                    planner::date_at(*start, zone) == today
                        // Older reviews could have dropped the elapsed reservation.
                        && !state.segments.iter().any(|segment| {
                            let end = segment.end.unwrap_or(at).min(at);
                            !segment.superseded
                                && segment.activity.task_id.as_ref() == Some(&t.id)
                                && !["break", "recovery"].contains(&segment.activity.category.as_str())
                                && end > segment.start.max(*start)
                        })
                        && planner::remaining_millis(t, &state.segments, at) > 0
                })
                .map(|start| (start, t.order, t.id.clone()))
        })
        .collect();
    pending.sort();
    let mut changed = false;
    for (start, _, task_id) in pending {
        if reserve(state, &task_id, start, at).is_ok() {
            changed = true;
        }
    }
    Ok(changed)
}
