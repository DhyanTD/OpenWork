use crate::{actions, model::*, planner, projects, task_planning};
use chrono::Duration;
use std::collections::HashMap;

pub fn validate_time(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<()> {
    match edit {
        TimelineEdit::TaskSchedule {
            start: Some(start), ..
        } if *start < at => {
            return Err(AppError::new(
                "validation",
                "That start has passed. Drop the task again to find a new time.",
            ));
        }
        TimelineEdit::Break { entry } if !entry.archived => {
            let existing = state
                .breaks
                .iter()
                .find(|b| b.id == entry.id && !b.archived);
            let started = existing.filter(|b| b.start <= at);
            if entry.end < at
                || (entry.start < at && started.is_none())
                || started.is_some_and(|b| {
                    entry.start != b.start || entry.preferred_start != b.preferred_start
                })
            {
                return Err(AppError::new(
                    "validation",
                    "Keep the started break's start unchanged and its end at or after now. Refresh an expired preview.",
                ));
            }
        }
        TimelineEdit::TaskTime {
            original, block, ..
        } if block.end < at
            || (block.start < at && block.start != original.start)
            || (original.start <= at && block.start != original.start) =>
        {
            return Err(AppError::new(
                    "validation",
                    "Keep the started task's start unchanged and its end at or after now. Refresh an expired preview.",
                ));
        }
        _ => {}
    }
    Ok(())
}

pub fn snapshot(state: &Workspace, task_ids: &[String]) -> TimelineSnapshot {
    TimelineSnapshot {
        plan: state.meta.plan.clone(),
        breaks: state.breaks.clone(),
        tasks: state
            .tasks
            .iter()
            .filter(|t| task_ids.contains(&t.id))
            .cloned()
            .collect(),
        version: state.meta.version,
    }
}

fn reflow(
    state: &Workspace,
    at: i64,
    edited: &Block,
    extend_hours: bool,
    placements: &mut Vec<Block>,
) -> AppResult<(bool, Vec<String>)> {
    let tz = planner::zone(&state.meta.calendar)?;
    let horizon = planner::local_instant(planner::date_at(at, tz) + Duration::days(90), 0, tz)?;
    let edit_start = edited.start.max(at);
    let day_end = planner::local_instant(planner::date_at(edited.end - 1, tz), 1440, tz)?;
    let edit_day = planner::local_instant(planner::date_at(edit_start, tz), 0, tz)?;
    let mut claims = vec![(edit_start, edited.end)];
    let tasks: HashMap<_, _> = state
        .tasks
        .iter()
        .filter(|t| t.plannable() && crate::projects::available(state, &t.project_id))
        .map(|t| (t.id.as_str(), t))
        .collect();
    placements.retain(|block| tasks.contains_key(block.task_id.as_str()));
    // Spillover uses free time around the reservations on later dates.
    let mut occupied: Vec<_> = placements
        .iter()
        .filter(|block| block.pinned || block.start >= day_end)
        .map(|block| (block.start, block.end))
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
    let mut offer_extension = false;
    let mut conflicts = vec![];
    placements.sort_by(|a, b| (a.start, &a.id).cmp(&(b.start, &b.id)));
    for block in std::mem::take(placements) {
        if block.pinned
            || !claims
                .iter()
                .any(|&(s, e)| block.start < e && block.end > s)
        {
            occupied.push((block.start, block.end));
            placements.push(block);
            continue;
        }
        let task = tasks[block.task_id.as_str()];
        let calendar = crate::projects::calendar(state, &task.project_id);
        let from = block.start.max(at);
        let mut need = block.end - from;
        let mut windows = planner::windows(&calendar, from, 90)?;
        // Keep the part of the accepted reservation that still fits, including overtime.
        windows.push((from, block.end));
        if extend_hours && from < day_end {
            windows.push((edit_day.max(from), day_end));
        }
        windows.sort_unstable();
        let mut merged: Vec<(i64, i64)> = vec![];
        for (start, end) in windows {
            if let Some(last) = merged.last_mut().filter(|last| last.1 >= start) {
                last.1 = last.1.max(end);
            } else {
                merged.push((start, end));
            }
        }
        let busy: Vec<_> = occupied.iter().chain(&claims).copied().collect();
        for (index, (start, end)) in planner::subtract(merged, &busy).into_iter().enumerate() {
            let used = (end.min(horizon) - start).min(need);
            if used <= 0 {
                break;
            }
            let end = start + used;
            offer_extension |= !extend_hours && from < day_end && end > day_end;
            let mut part = Block {
                start: if start == at { block.start } else { start },
                end,
                manual: true,
                ..block.clone()
            };
            if index > 0
                || (planner::continuation_start(&block) == Some(block.start)
                    && part.start != block.start)
            {
                part.id = format!("{}-{start}", block.task_id);
            }
            placements.push(part);
            claims.push((start, end));
            need -= used;
        }
        if need > 0 {
            offer_extension |= from < day_end;
            conflicts.push(format!(
                "{} exceeds the 90-day planning horizon",
                task.title
            ));
        }
    }
    Ok((offer_extension, conflicts))
}

fn preview_task_schedule(
    state: &Workspace,
    at: i64,
    edit: &TimelineEdit,
    task_id: &str,
    start: Option<i64>,
) -> AppResult<Preview> {
    let index = state
        .tasks
        .iter()
        .position(|task| {
            task.id == task_id && task.plannable() && projects::available(state, &task.project_id)
        })
        .ok_or_else(|| AppError::new("validation", "Choose an open task"))?;
    if actions::active(state)
        .is_some_and(|segment| segment.activity.task_id.as_deref() == Some(task_id))
    {
        return Err(AppError::new(
            "validation",
            "Pause or stop this task before changing its schedule",
        ));
    }
    let future = |block: &Block| block.task_id == task_id && block.end > at;
    let scheduled = state.meta.plan.iter().any(|block| {
        block.task_id == task_id && (state.tasks[index].planned_start.is_some() || future(block))
    });
    if scheduled == start.is_some() {
        return Err(AppError::new(
            "validation",
            "This task's schedule has already changed",
        ));
    }
    let mut next = state.clone();
    let reason = if let Some(start) = start {
        task_planning::reserve(&mut next, task_id, start, at)?;
        next.tasks[index].planned_start = next
            .meta
            .plan
            .iter()
            .filter(|block| future(block))
            .map(|block| block.start)
            .min();
        if next.tasks[index].planned_start.is_none() {
            return Err(AppError::new(
                "validation",
                "Re-estimate the remaining work before scheduling this task",
            ));
        }
        "Scheduled from the day board"
    } else {
        if state
            .meta
            .plan
            .iter()
            .any(|block| future(block) && block.pinned)
        {
            return Err(AppError::new(
                "schedule_conflict",
                "Unpin this task before unscheduling it",
            ));
        }
        next.meta.plan.retain_mut(|block| {
            if block.task_id == task_id {
                block.end = block.end.min(at);
            }
            block.task_id != task_id || block.end > block.start
        });
        next.tasks[index].planned_start = None;
        next.tasks[index].auto_start_at = None;
        "Moved to Unscheduled"
    };
    next.tasks[index].version += 1;
    let mut result = planner::current(&next, at, reason)?;
    // Other bookings stay accepted as-is. The planner contributes an effort forecast only.
    result.blocks = next.meta.plan;
    result.conflicts.clear();
    result.warnings.clear();
    result.forecast_changes = Some(vec![]);
    result
        .deadline_options
        .retain(|option| start.is_some() && option.task_id == task_id);
    result.task_changes.push(next.tasks.swap_remove(index));
    result.edit = Some(edit.clone());
    Ok(result)
}

pub fn preview(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<Preview> {
    if state.meta.recovery_required {
        return Err(AppError::new(
            "recovery_required",
            "Review the timer gap before changing the plan",
        ));
    }
    validate_time(state, at, edit)?;
    if let TimelineEdit::TaskSchedule { task_id, start } = edit {
        return preview_task_schedule(state, at, edit, task_id, *start);
    }
    // A timeline edit revises accepted reservations, not the whole backlog.
    // Expired reservations do not opt earlier unfinished work into a new day.
    // An explicitly edited task may be included without a future reservation.
    let target = match edit {
        TimelineEdit::TaskTime { block, .. } => Some(block.task_id.as_str()),
        _ => None,
    };
    let reserved: std::collections::HashSet<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| b.end > at)
        .map(|b| b.task_id.as_str())
        .collect();
    let mut scoped = state.clone();
    scoped
        .tasks
        .retain(|t| reserved.contains(t.id.as_str()) || target == Some(t.id.as_str()));
    let mut candidate = scoped.clone();
    let mut capacity = std::collections::HashMap::new();
    for block in state.meta.plan.iter().filter(|b| b.end > at) {
        if target != Some(block.task_id.as_str()) {
            *capacity.entry(block.task_id.clone()).or_insert(0) += block.end - block.start.max(at);
        }
    }
    let mut placements: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| b.end > at)
        .cloned()
        .collect();
    let mut task_changes = vec![];
    let mut offer_hours_extension = false;
    let mut reflow_conflicts = vec![];
    match edit {
        TimelineEdit::TaskSchedule { .. } => unreachable!(),
        TimelineEdit::Break { entry } => {
            text(&entry.title, "Break label")?;
            if !entry.id.starts_with("break-")
                || uuid::Uuid::parse_str(&entry.id[6..]).is_err()
                || !["coffee", "lunch", "short", "custom"].contains(&entry.break_type.as_str())
                || !["after_task", "at_time"].contains(&entry.mode.as_str())
                || entry.end.saturating_sub(entry.start) <= 0
                || entry.end.saturating_sub(entry.start) > 8 * 3_600_000
                || (!entry.archived && entry.start > at.saturating_add(90 * 86_400_000))
            {
                return Err(AppError::new(
                    "validation",
                    "Use a break of up to eight hours within the planning horizon",
                ));
            }
            if let Some(previous) = candidate.breaks.iter_mut().find(|b| b.id == entry.id) {
                *previous = entry.clone();
            } else {
                candidate.breaks.push(entry.clone());
            }
        }
        TimelineEdit::TaskTime {
            original,
            block,
            revise_estimate,
            split,
            extend_hours,
        } => {
            let task = candidate
                .tasks
                .iter_mut()
                .find(|t| t.id == block.task_id && t.plannable())
                .ok_or_else(|| AppError::new("validation", "Choose an open task"))?;
            if original.id != block.id
                || original.task_id != block.task_id
                || original.end <= original.start
                || (!state.meta.plan.is_empty() && !state.meta.plan.iter().any(|b| b == original))
            {
                return Err(AppError::new(
                    "stale_version",
                    "The planned block changed. Refresh and try again.",
                ));
            }
            if block.end <= block.start {
                return Err(AppError::new(
                    "validation",
                    "Adjust future time; recorded work cannot be moved here",
                ));
            }
            if original.pinned
                && block.pinned
                && (original.start != block.start || original.end != block.end)
            {
                return Err(AppError::new(
                    "schedule_conflict",
                    "Unpin the reservation before changing its time",
                ));
            }
            let tz = planner::zone(&candidate.meta.calendar)?;
            let horizon =
                planner::local_instant(planner::date_at(at, tz) + Duration::days(90), 0, tz)?;
            if block.end > horizon {
                return Err(AppError::new(
                    "validation",
                    "Keep the reservation within the 90-day planning horizon",
                ));
            }
            let project_id = task.project_id.clone();
            if *revise_estimate {
                // Match the work still reserved, excluding elapsed time and derived tails
                // that this edit replaces. Moving a task or adding a break does not use this path.
                let kept_millis: i64 = placements
                    .iter()
                    .filter(|b| {
                        b.task_id == block.task_id
                            && b.id != original.id
                            && !(!b.pinned
                                && planner::continuation(b)
                                && (planner::continuation_start(b) == Some(b.start)
                                    || b.start <= at))
                            && b.end > at
                    })
                    .map(|b| b.end - b.start.max(at))
                    .sum();
                let future_millis = kept_millis + (block.end - block.start.max(at)).max(0);
                let next = (future_millis + 999) / 1000;
                let left = planner::remaining(task, &state.segments, at);
                let delta = next - left;
                capacity.insert(block.task_id.clone(), future_millis);
                if !(0..=31_536_000).contains(&next) {
                    return Err(AppError::new(
                        "validation",
                        "The change must leave a valid remaining effort estimate",
                    ));
                }
                for high in [false, true] {
                    let old = if high {
                        task.high_seconds
                    } else {
                        task.low_seconds
                    };
                    if let Some(old) = old {
                        let mut scenario = task.clone();
                        scenario.estimate_seconds = old;
                        let value =
                            (planner::remaining(&scenario, &state.segments, at) + delta).max(0);
                        if high {
                            task.high_seconds = Some(value.max(next));
                        } else {
                            task.low_seconds = Some(value.min(next));
                        }
                    }
                }
                task.estimate_seconds = next;
                task.estimate_at = at;
                task.version += 1;
                task_changes.push(task.clone());
            }
            // Recompute this task's derived remainder after the edit. Keeping
            // it as another manual reservation can overlap the extended block
            // or leave a tail at the old location after a move.
            placements.retain(|b| {
                b.id != original.id
                    && !(b.task_id == block.task_id
                        && !b.pinned
                        && planner::continuation(b)
                        // Older builds kept the generated ID after a deliberate
                        // move. A future placement at a different start is kept.
                        && (planner::continuation_start(b) == Some(b.start) || b.start <= at)
                        && b.end > at)
            });
            if block.start != original.start || block.end != original.end {
                let calendar = crate::projects::calendar(&candidate, &project_id);
                let start = block.start.max(at);
                let outside_hours =
                    planner::working_millis(&calendar, start, block.end) < block.end - start;
                let extend_hours = extend_hours.unwrap_or(false);
                let (limited_by_hours, conflicts) =
                    reflow(&candidate, at, block, extend_hours, &mut placements)?;
                offer_hours_extension = outside_hours || limited_by_hours || extend_hours;
                reflow_conflicts = conflicts;
            }
            let mut changed = block.clone();
            changed.manual = true;
            if planner::continuation(&changed) && changed.start != original.start {
                // A deliberate move is now an explicit placement, not a
                // derived tail that another task-time edit may discard.
                changed.id = id();
            }
            if *split {
                let middle = changed.start + (changed.end - changed.start) / 2;
                let mut second = changed.clone();
                second.id = id();
                second.start = middle;
                changed.id = id();
                changed.end = middle;
                placements.push(changed);
                placements.push(second);
            } else {
                placements.push(changed);
            }
            // Exact reviewed overtime is accepted as reservations without altering recurring hours.
            candidate.meta.plan.clone_from(&placements);
        }
    }
    let mut result = planner::preview_reservations(
        &candidate,
        at,
        &placements,
        "Reviewed timeline change",
        &capacity,
    )?;
    result.edit = Some(edit.clone());
    result.task_changes = task_changes;
    result.conflicts.extend(reflow_conflicts);
    result.offer_hours_extension = offer_hours_extension;
    // Compare at the same instant and with the same task scope as the edit.
    let before = planner::schedule(
        &scoped,
        at,
        &state.meta.plan,
        "Before timeline change",
        None,
    )?;
    let finishes: HashMap<_, _> = before
        .forecasts
        .iter()
        .map(|forecast| (forecast.task_id.as_str(), forecast.finish))
        .collect();
    result.forecast_changes = Some(
        result
            .forecasts
            .iter()
            .filter(|forecast| finishes.get(forecast.task_id.as_str()) != Some(&forecast.finish))
            .map(|forecast| forecast.task_id.clone())
            .collect(),
    );
    planner::scope_deadlines(&before, &mut result, target);
    Ok(result)
}
