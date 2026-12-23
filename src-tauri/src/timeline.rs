use crate::{actions, model::*, planner, projects, task_planning, task_timing};
use chrono::Duration;
use std::collections::HashMap;

pub fn validate_time(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<()> {
    match edit {
        TimelineEdit::TaskSchedule {
            start: Some(start), ..
        } if *start < at => {
            return Err(AppError::new(
                "validation",
                "That start has passed. Choose a new time.",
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

/// Restore just the selected task's booking. Other task edits and timer
/// activity may have advanced the workspace version since the move.
pub(crate) fn undo_task_move(
    state: &mut Workspace,
    task_id: &str,
    source_day: &str,
    at: i64,
) -> AppResult<()> {
    let stale = || {
        AppError::new(
            "stale_version",
            "This booking has changed. Use Reschedule to choose a new time.",
        )
    };
    let (from, to) = planner::day_bounds(source_day, &state.meta.calendar)?;
    let task = state
        .tasks
        .iter()
        .find(|t| t.id == task_id && t.plannable() && projects::available(state, &t.project_id))
        .ok_or_else(stale)?;
    if actions::active(state).is_some_and(|s| s.activity.task_id.as_deref() == Some(task_id)) {
        return Err(AppError::new(
            "validation",
            "Pause this task before undoing its move.",
        ));
    }
    let start = task.planned_start.filter(|s| *s >= to).ok_or_else(stale)?;
    let current: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| b.task_id == task_id)
        .collect();
    let source = current
        .iter()
        .find(|b| b.start < to && b.end > from && b.end <= at)
        .ok_or_else(stale)?;
    let destination = current
        .iter()
        .find(|b| b.start == start)
        .ok_or_else(stale)?;

    // A reviewed move gives the destination a new reservation ID. Find the
    // revision that introduced it, then compare the full task reservation set.
    let revision = state
        .audit
        .iter()
        .rev()
        .find(|entry| {
            entry.kind == "apply_timeline"
                && entry.after.contains(&destination.id)
                && !entry.before.contains(&destination.id)
        })
        .ok_or_else(stale)?;
    let before: TimelineSnapshot = serde_json::from_str(&revision.before)?;
    let after: TimelineSnapshot = serde_json::from_str(&revision.after)?;
    let previous = before
        .tasks
        .iter()
        .find(|t| t.id == task_id)
        .ok_or_else(stale)?;
    let moved = after
        .tasks
        .iter()
        .find(|t| t.id == task_id)
        .ok_or_else(stale)?;
    let original: Vec<_> = before
        .plan
        .into_iter()
        .filter(|b| b.task_id == task_id)
        .collect();
    if moved.planned_start != Some(start)
        || !previous.planned_start.is_some_and(|old| old < start)
        || !original.iter().any(|b| b.id == source.id)
        || !after
            .plan
            .iter()
            .filter(|b| b.task_id == task_id)
            .eq(current)
    {
        return Err(stale());
    }

    // Never displace newer work to make room for a restored block.
    for block in &original {
        if state.meta.plan.contains(block) {
            continue;
        }
        let overlaps = |s, e| s < block.end && e > block.start;
        if state
            .meta
            .plan
            .iter()
            .any(|b| b.task_id != task_id && overlaps(b.start, b.end))
            || state
                .breaks
                .iter()
                .any(|b| !b.archived && overlaps(b.start, b.end))
            || state
                .events
                .iter()
                .any(|e| !e.archived && overlaps(e.start, e.end))
        {
            return Err(AppError::new(
                "schedule_conflict",
                "The original slot is occupied. Use Reschedule to pick another time.",
            ));
        }
    }

    let task = state.tasks.iter_mut().find(|t| t.id == task_id).unwrap();
    task.planned_start = previous.planned_start;
    // Undo the estimate made with the move, but keep any later re-estimate.
    if task.estimate_at == moved.estimate_at
        && task.estimate_seconds == moved.estimate_seconds
        && task.low_seconds == moved.low_seconds
        && task.high_seconds == moved.high_seconds
    {
        task.estimate_at = previous.estimate_at;
        task.estimate_seconds = previous.estimate_seconds;
        task.low_seconds = previous.low_seconds;
        task.high_seconds = previous.high_seconds;
    }
    if task.deadline == moved.deadline && task.warn_if_overdue == moved.warn_if_overdue {
        task.deadline = previous.deadline;
        task.warn_if_overdue = previous.warn_if_overdue;
    }
    task.auto_start_at = previous.auto_start_at.filter(|start| {
        *start > at && task.auto_start && !state.meta.paused_task_ids.contains(&task.id)
    });
    task.version += 1;
    state.meta.plan.retain(|b| b.task_id != task_id);
    state.meta.plan.extend(original);
    state.meta.plan.sort_by_key(|b| b.start);
    Ok(())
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
        let merged = planner::merge_windows(windows);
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

pub(crate) fn moving_session<'a>(state: &'a Workspace, edit: &TimelineEdit) -> Option<&'a Segment> {
    let TimelineEdit::TaskSchedule {
        task_id,
        start,
        move_to_day,
        ..
    } = edit
    else {
        return None;
    };
    actions::active(state).filter(|s| {
        (start.is_some() || move_to_day.is_some()) && s.activity.task_id.as_ref() == Some(task_id)
    })
}

// A new estimate is what is left at this instant. Earlier work stays recorded
// and must not be deducted again. Shift the low/high scenarios by the same delta.
fn revise_remaining(
    task: &mut Task,
    segments: &[std::sync::Arc<Segment>],
    at: i64,
    seconds: i64,
) -> AppResult<()> {
    if !(0..=31_536_000).contains(&seconds) {
        return Err(AppError::new(
            "validation",
            "The change must leave a valid remaining effort estimate",
        ));
    }
    let delta = seconds - planner::remaining(task, segments, at);
    let adjusted = |old| {
        let mut scenario = task.clone();
        scenario.estimate_seconds = old;
        (planner::remaining(&scenario, segments, at) + delta).max(0)
    };
    let low = task.low_seconds.map(adjusted);
    let high = task.high_seconds.map(adjusted);
    task.low_seconds = low.map(|value| value.min(seconds));
    task.high_seconds = high.map(|value| value.max(seconds));
    task.estimate_seconds = seconds;
    task.estimate_at = at;
    Ok(())
}

fn preview_task_schedule(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<Preview> {
    let TimelineEdit::TaskSchedule {
        task_id,
        start,
        move_to_day,
        remaining_seconds,
        exact,
        extend_hours,
        later,
    } = edit
    else {
        unreachable!()
    };
    let task_id = task_id.as_str();
    let mut start = *start;
    let exact = exact.unwrap_or(false);
    let mut extend_hours = extend_hours.unwrap_or(false);
    let later = later.unwrap_or(false);
    let booking = start.is_some() || move_to_day.is_some();
    if later && booking {
        return Err(AppError::new("validation", "Choose Later or a start time."));
    }
    let index = state
        .tasks
        .iter()
        .position(|task| {
            task.id == task_id && task.plannable() && projects::available(state, &task.project_id)
        })
        .ok_or_else(|| AppError::new("validation", "Choose an open task"))?;
    if !booking
        && actions::active(state)
            .is_some_and(|segment| segment.activity.task_id.as_deref() == Some(task_id))
    {
        return Err(AppError::new(
            "validation",
            "Pause or stop this task before changing its schedule",
        ));
    }
    let future = |block: &Block| block.task_id == task_id && block.end > at;
    // An intended start can exist before its first block has been reserved.
    let scheduled = (later && state.tasks[index].planned_start.is_some())
        || state.meta.plan.iter().any(|block| {
            block.task_id == task_id
                && (state.tasks[index].planned_start.is_some() || future(block))
        });
    let rescheduling = move_to_day.is_some() || (exact && start.is_some());
    if !rescheduling && scheduled == booking {
        return Err(AppError::new(
            "validation",
            "This task's schedule has already changed",
        ));
    }
    if state
        .meta
        .plan
        .iter()
        .any(|block| future(block) && block.pinned)
    {
        return Err(AppError::new(
            "schedule_conflict",
            "Unpin this task's future reservations before changing its schedule",
        ));
    }
    let mut next = state.clone();
    if let Some(segment) = moving_session(state, edit) {
        actions::pause_task(&mut next, &segment.id, at)?;
    }
    if let Some(seconds) = remaining_seconds {
        if !booking || *seconds <= 0 {
            return Err(AppError::new(
                "validation",
                "Choose a start and enter a positive remaining effort.",
            ));
        }
        revise_remaining(&mut next.tasks[index], &next.segments, at, *seconds)?;
    }
    next.meta.plan.retain_mut(|block| {
        if block.task_id == task_id {
            block.end = block.end.min(at);
        }
        block.task_id != task_id || block.end > block.start
    });
    // Look for capacity after releasing this task in the draft. On Apply
    // the reviewed start is already populated, including any hours override.
    if let (Some(day), None) = (move_to_day, start) {
        let calendar = &next.meta.calendar;
        if planner::day_bounds(day, calendar)?.1 <= at {
            return Err(AppError::new("validation", "Choose today or a future day."));
        }
        let suggested = task_timing::suggest_start(&next, at, day, &next.tasks[index].project_id)?;
        extend_hours |= suggested.regular.is_none();
        let slot = suggested
            .outside_hours
            .or(suggested.regular)
            .ok_or_else(|| AppError::new("validation", "No available start within 90 days."))?;
        start = Some(planner::parse_local(&slot, calendar)?);
    }
    let mut outside_hours = None;
    let mut exact_outside = false;
    let reason = if let Some(start) = start {
        let task = &next.tasks[index];
        outside_hours = task_planning::outside_hours_option(
            &next,
            Some(task_id),
            &task.project_id,
            at,
            start,
            planner::remaining_millis(task, &next.segments, at),
        )?;
        // An explicit drop outside hours is reviewed at that time. A busy
        // start still fails the exact check below. Board suggestions stay opt-in.
        if exact && outside_hours.is_some() {
            let calendar = projects::calendar(state, &task.project_id);
            exact_outside = planner::working_millis(&calendar, start, start.saturating_add(1)) == 0;
        }
        let extend_hours = extend_hours || exact_outside;
        task_planning::reserve_with_hours(&mut next, task_id, start, at, extend_hours)?;
        let booked_start = next
            .meta
            .plan
            .iter()
            .filter(|block| future(block))
            .map(|block| block.start)
            .min()
            .ok_or_else(|| {
                AppError::new(
                    "validation",
                    "Re-estimate the remaining work before scheduling this task",
                )
            })?;
        if exact && booked_start != start {
            return Err(AppError::new(
                "schedule_conflict",
                "That start is already reserved or falls in a break. Choose another start.",
            ));
        }
        next.tasks[index].planned_start = Some(booked_start);
        if extend_hours && outside_hours.is_some() {
            "Scheduled outside working hours for this task only"
        } else if exact {
            "Scheduled task from selected start"
        } else {
            "Scheduled from the day board"
        }
    } else {
        next.tasks[index].planned_start = None;
        next.tasks[index].auto_start_at = None;
        if later {
            "Moved to Later"
        } else {
            "Moved to Unscheduled"
        }
    };
    next.tasks[index].later = later;
    next.tasks[index].version += 1;
    let mut result = planner::current(&next, at, reason)?;
    // Other bookings stay accepted as-is. The planner contributes an effort forecast only.
    result.blocks = next.meta.plan;
    result.breaks = next.breaks;
    result.conflicts.clear();
    result.warnings.clear();
    result.forecast_changes = Some(vec![]);
    result
        .deadline_options
        .retain(|option| start.is_some() && option.task_id == task_id);
    result.offer_hours_extension = outside_hours.is_some() && !exact_outside;
    result.outside_hours = outside_hours;
    // The earlier, optional slot may expire during review. Apply should validate
    // the chosen reservation, not an alternative the user left unchecked.
    let mut reviewed = edit.clone();
    if let TimelineEdit::TaskSchedule {
        start,
        extend_hours: reviewed_hours,
        ..
    } = &mut reviewed
    {
        if !extend_hours || start.is_none() {
            *start = next.tasks[index].planned_start;
        }
        if extend_hours {
            *reviewed_hours = Some(true);
        }
    }
    result.task_changes.push(next.tasks.swap_remove(index));
    result.edit = Some(reviewed);
    Ok(result)
}

pub(crate) fn break_interruption_cut(
    state: &Workspace,
    entry: &PlannedBreak,
    at: i64,
) -> Option<i64> {
    let note = format!("Planned break {}", entry.id);
    let mut recorded_stop = None;
    let mut work_start: Option<i64> = None;
    for segment in state.segments.iter().filter(|s| !s.superseded) {
        if segment.activity.category == "break" && segment.activity.notes == note {
            if let Some(end) = segment.end.filter(|end| entry.start < *end && *end <= at) {
                recorded_stop = recorded_stop.max(Some(end));
            }
        } else if segment.activity.category != "break"
            && segment.source == "timer"
            && entry.start < segment.start
            && segment.start < entry.end
            && segment.start <= at
            && segment.end.is_none_or(|end| segment.start < end)
        {
            work_start = Some(work_start.map_or(segment.start, |start| start.min(segment.start)));
        }
    }
    // A recorded stop takes precedence over a work timer crossing an untracked break.
    recorded_stop.or(work_start)
}

fn preview_move_remaining(
    state: &Workspace,
    at: i64,
    edit: &TimelineEdit,
    reservation_id: &str,
    requested: i64,
    remainder_id: &str,
) -> AppResult<Preview> {
    if requested < at {
        return Err(AppError::new("validation", "Choose a future time"));
    }
    let task_block = state.meta.plan.iter().find(|b| {
        b.id == reservation_id
            && !b.pinned
            && state.tasks.iter().any(|t| {
                t.id == b.task_id && t.plannable() && projects::available(state, &t.project_id)
            })
    });
    let break_block = state
        .breaks
        .iter()
        .find(|b| b.id == reservation_id && !b.archived);
    let (start, end) = task_block
        .map(|b| (b.start, b.end))
        .or_else(|| break_block.map(|b| (b.start, b.end)))
        .filter(|(start, end)| *start < at && (break_block.is_some() || at < *end))
        .ok_or_else(|| AppError::new("validation", "Choose a started block with time left"))?;
    let break_note = break_block.map(|b| format!("Planned break {}", b.id));
    let matches_activity = |activity: &Activity| {
        if let Some(block) = task_block {
            activity.task_id.as_ref() == Some(&block.task_id)
        } else {
            activity.category == "break" && break_note.as_ref() == Some(&activity.notes)
        }
    };
    let active = actions::active(state);
    if active.is_some_and(|s| matches_activity(&s.activity)) {
        return Err(AppError::new(
            "validation",
            "Pause or stop this activity before moving its remaining time",
        ));
    }
    let new_break_id = format!("break-{remainder_id}");
    if uuid::Uuid::parse_str(remainder_id).is_err()
        || state.meta.plan.iter().any(|b| b.id == remainder_id)
        || state.breaks.iter().any(|b| b.id == new_break_id)
    {
        return Err(AppError::new(
            "validation",
            "The new block already exists or has an invalid ID",
        ));
    }
    let cut = if let Some(entry) = break_block {
        break_interruption_cut(state, entry, at).unwrap_or(at)
    } else {
        state
            .segments
            .iter()
            .filter(|s| !s.superseded && matches_activity(&s.activity))
            .filter_map(|s| s.end)
            .filter(|end| start < *end && *end <= at)
            .max()
            .or_else(|| {
                active
                    .map(|s| s.start)
                    .filter(|time| start < *time && *time <= at)
            })
            .unwrap_or(at)
    };
    if cut >= end {
        return Err(AppError::new(
            "validation",
            "Choose a started block with time left",
        ));
    }
    let duration = end - cut;
    let zone = planner::zone(&state.meta.calendar)?;
    let horizon = planner::local_instant(planner::date_at(at, zone) + Duration::days(90), 0, zone)?;
    let occupied = task_timing::occupied_times(state, at, Some(reservation_id));
    let destination = planner::subtract(vec![(requested, horizon)], &occupied)
        .into_iter()
        .find(|(start, end)| end - start >= duration)
        .map(|(start, _)| start)
        .ok_or_else(|| {
            AppError::new(
                "schedule_conflict",
                "No room for the remaining time within 90 days",
            )
        })?;

    let mut next = state.clone();
    if let Some(original) = task_block {
        if let Some(block) = next.meta.plan.iter_mut().find(|b| b.id == reservation_id) {
            block.end = cut;
        }
        next.meta.plan.push(Block {
            id: remainder_id.into(),
            start: destination,
            end: destination + duration,
            manual: true,
            ..original.clone()
        });
        next.meta.plan.sort_by_key(|b| b.start);
    } else if let Some(original) = break_block {
        if let Some(block) = next.breaks.iter_mut().find(|b| b.id == reservation_id) {
            block.end = cut;
        }
        next.breaks.push(PlannedBreak {
            id: new_break_id,
            preferred_start: destination,
            start: destination,
            end: destination + duration,
            ..original.clone()
        });
    }
    let mut result = planner::current(&next, at, "Moved remaining planned time")?;
    result.blocks = next.meta.plan;
    result.breaks = next.breaks;
    result.conflicts.clear();
    result.warnings.clear();
    result.forecast_changes = Some(vec![]);
    result.deadline_options.clear();
    result.edit = Some(edit.clone());
    Ok(result)
}

pub fn schedule_task(state: &Workspace, at: i64, task_id: &str, start: i64) -> AppResult<Preview> {
    preview(
        state,
        at,
        &TimelineEdit::TaskSchedule {
            move_to_day: None,
            remaining_seconds: None,
            later: None,
            extend_hours: None,
            task_id: task_id.into(),
            start: Some(start),
            exact: Some(true),
        },
    )
}

pub fn preview(state: &Workspace, at: i64, edit: &TimelineEdit) -> AppResult<Preview> {
    if state.meta.recovery_required {
        return Err(AppError::new(
            "recovery_required",
            "Review the timer gap before changing the plan",
        ));
    }
    validate_time(state, at, edit)?;
    if matches!(edit, TimelineEdit::TaskSchedule { .. }) {
        return preview_task_schedule(state, at, edit);
    }
    if let TimelineEdit::MoveRemaining {
        reservation_id,
        start,
        remainder_id,
    } = edit
    {
        return preview_move_remaining(state, at, edit, reservation_id, *start, remainder_id);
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
    let mut outside_hours = None;
    let mut reflow_conflicts = vec![];
    match edit {
        TimelineEdit::TaskSchedule { .. } | TimelineEdit::MoveRemaining { .. } => unreachable!(),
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
                capacity.insert(block.task_id.clone(), future_millis);
                revise_remaining(task, &state.segments, at, next)?;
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
                if planner::working_millis(&calendar, start, block.end) < block.end - start {
                    outside_hours = Some(OutsideHours {
                        start: block.start,
                        finish: block.end,
                    });
                }
                let extend_hours = extend_hours.unwrap_or(false);
                let (limited_by_hours, conflicts) =
                    reflow(&candidate, at, block, extend_hours, &mut placements)?;
                offer_hours_extension = outside_hours.is_some() || limited_by_hours || extend_hours;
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
    result.outside_hours = outside_hours;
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
