use crate::{model::*, planner};

pub fn validate_time(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<()> {
    match edit {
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

pub fn preview(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<Preview> {
    if state.meta.recovery_required {
        return Err(AppError::new(
            "recovery_required",
            "Review the timer gap before changing the plan",
        ));
    }
    validate_time(state, at, edit)?;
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
    match edit {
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
    if !result.deadline_options.is_empty() {
        let before = planner::preview_reservations(
            &scoped,
            at,
            &state.meta.plan,
            "Before timeline change",
            &capacity,
        )?;
        planner::scope_deadlines(&before, &mut result, target);
    }
    Ok(result)
}
