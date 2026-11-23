use crate::model::*;
use chrono::{Datelike, Duration, NaiveDate, TimeZone, Utc};
use chrono_tz::Tz;

pub fn zone(calendar: &Calendar) -> AppResult<Tz> {
    calendar
        .timezone
        .parse()
        .map_err(|_| AppError::new("validation", "Choose a valid IANA timezone"))
}
pub fn parse_local(value: &str, calendar: &Calendar) -> AppResult<i64> {
    let datetime = chrono::NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M")
        .map_err(|_| AppError::new("validation", "Invalid local date and time"))?;
    zone(calendar)?
        .from_local_datetime(&datetime)
        .single()
        .map(|d| d.timestamp_millis())
        .ok_or_else(|| {
            AppError::new(
                "validation",
                "This local time is ambiguous or does not exist",
            )
        })
}
pub fn local_instant(date: NaiveDate, minute: u32, tz: Tz) -> AppResult<i64> {
    if minute > 1440 {
        return Err(AppError::new("validation", "Invalid local time"));
    }
    let day = date + Duration::days(i64::from(minute / 1440));
    let naive = day
        .and_hms_opt((minute % 1440) / 60, minute % 60, 0)
        .ok_or_else(|| AppError::new("validation", "Invalid time"))?;
    tz.from_local_datetime(&naive)
        .single()
        .map(|d| d.timestamp_millis())
        .ok_or_else(|| {
            AppError::new(
                "validation",
                "This local time is ambiguous or does not exist",
            )
        })
}
pub fn date_at(at: i64, tz: Tz) -> NaiveDate {
    Utc.timestamp_millis_opt(at)
        .single()
        .unwrap_or_default()
        .with_timezone(&tz)
        .date_naive()
}
pub fn day_bounds(date: &str, calendar: &Calendar) -> AppResult<(i64, i64)> {
    let date = NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map_err(|_| AppError::new("validation", "Invalid date"))?;
    let tz = zone(calendar)?;
    Ok((local_instant(date, 0, tz)?, local_instant(date, 1440, tz)?))
}
pub fn windows(calendar: &Calendar, from: i64, days: i64) -> AppResult<Vec<(i64, i64)>> {
    let tz = zone(calendar)?;
    let first = date_at(from, tz);
    let mut result: Vec<(i64, i64)> = vec![];
    let overnight = calendar.end_minute < calendar.start_minute;
    for offset in (if overnight { -1 } else { 0 })..days {
        let date = first + Duration::days(offset);
        if !calendar
            .workdays
            .contains(&date.weekday().number_from_monday())
            || calendar.holidays.contains(&date.to_string())
        {
            continue;
        }
        let ranges = if calendar.break_end > calendar.break_start {
            vec![
                (calendar.start_minute, calendar.break_start),
                (calendar.break_end, calendar.end_minute),
            ]
        } else {
            vec![(calendar.start_minute, calendar.end_minute)]
        };
        for (a, b) in ranges {
            if b != a {
                let start = local_instant(date, a, tz)?.max(from);
                let next = date + Duration::days(1);
                let end = if b < a {
                    if calendar.holidays.contains(&next.to_string()) {
                        local_instant(date, 1440, tz)?
                    } else {
                        local_instant(next, b, tz)?
                    }
                } else {
                    local_instant(date, b, tz)?
                };
                if end > start {
                    if let Some(last) = result.last_mut().filter(|last| last.1 == start) {
                        last.1 = end;
                    } else {
                        result.push((start, end));
                    }
                }
            }
        }
    }
    Ok(result)
}
pub fn working_seconds(calendar: &Calendar, a: i64, b: i64) -> i64 {
    working_millis(calendar, a, b) / 1000
}
pub(crate) fn working_millis(calendar: &Calendar, a: i64, b: i64) -> i64 {
    if a == b {
        return 0;
    }
    if a > b {
        return -working_millis(calendar, b, a);
    }
    let Ok(tz) = zone(calendar) else {
        return 0;
    };
    // Count local dates rather than padding by three days for every tiny shift.
    // Calendar dates also handle 23/25-hour DST days correctly.
    let days = (date_at(b - 1, tz) - date_at(a, tz))
        .num_days()
        .saturating_add(1)
        .min(3700);
    windows(calendar, a, days)
        .unwrap_or_default()
        .iter()
        .map(|(s, e)| (e.min(&b) - s).max(0))
        .sum()
}
fn intersect(a: &[(i64, i64)], b: &[(i64, i64)]) -> Vec<(i64, i64)> {
    let (mut i, mut j) = (0, 0);
    let mut result = vec![];
    while i < a.len() && j < b.len() {
        let start = a[i].0.max(b[j].0);
        let end = a[i].1.min(b[j].1);
        if end > start {
            result.push((start, end));
        }
        if a[i].1 < b[j].1 {
            i += 1;
        } else {
            j += 1;
        }
    }
    result
}
pub fn remaining(task: &Task, segments: &[std::sync::Arc<Segment>], at: i64) -> i64 {
    (remaining_millis(task, segments, at) + 999) / 1000
}
pub fn remaining_millis(task: &Task, segments: &[std::sync::Arc<Segment>], at: i64) -> i64 {
    let spent = segments
        .iter()
        .filter(|s| {
            !s.superseded
                && s.status == "confirmed"
                && s.activity.task_id.as_deref() == Some(&task.id)
                && s.activity.category != "recovery"
                && s.activity.category != "break"
        })
        .map(|s| (s.end.unwrap_or(at).min(at) - s.start.max(task.estimate_at)).max(0))
        .sum::<i64>();
    (task.estimate_seconds * 1000 - spent).max(0)
}

// Existing automatic remainder IDs are task-id + start-instant, optionally
// followed by a break-part suffix. Explicit reservations/splits use fresh UUIDs.
// Recognise old continuations too, so a reviewed plan repairs saved fragments
// without changing the schema, actual records or historical plan snapshots.
pub(crate) fn continuation(block: &Block) -> bool {
    continuation_start(block).is_some()
}
pub(crate) fn continuation_start(block: &Block) -> Option<i64> {
    block
        .id
        .strip_prefix(&format!("{}-", block.task_id))
        .and_then(|suffix| suffix.split("-part-").next()?.parse().ok())
}
fn coalesce_continuations(mut blocks: Vec<Block>) -> Vec<Block> {
    blocks.sort_by(|a, b| (&a.task_id, a.start, &a.id).cmp(&(&b.task_id, b.start, &b.id)));
    let mut joined: Vec<Block> = Vec::with_capacity(blocks.len());
    for block in blocks {
        if let Some(previous) = joined.last_mut() {
            if previous.task_id == block.task_id
                && previous.end == block.start
                && previous.end > previous.start
                && block.end > block.start
                && !previous.pinned
                && !block.pinned
                && previous.manual == block.manual
                && (continuation(previous) || continuation(&block))
            {
                if continuation(previous) && !continuation(&block) {
                    previous.id = block.id;
                }
                previous.end = block.end;
                continue;
            }
        }
        joined.push(block);
    }
    joined.sort_by_key(|block| block.start);
    joined
}
pub(crate) fn subtract(windows: Vec<(i64, i64)>, occupied: &[(i64, i64)]) -> Vec<(i64, i64)> {
    let mut free = windows;
    for &(a, b) in occupied {
        free = free
            .into_iter()
            .flat_map(|(s, e)| {
                let mut out = vec![];
                if b <= s || a >= e {
                    out.push((s, e));
                } else {
                    if s < a {
                        out.push((s, a));
                    }
                    if b < e {
                        out.push((b, e));
                    }
                }
                out
            })
            .collect();
    }
    free
}
fn interruption_end(state: &Workspace, anchor: i64) -> i64 {
    state
        .segments
        .iter()
        .find(|s| {
            s.end.is_none()
                && !s.superseded
                && s.activity.category != "focus"
                && s.activity.category != "recovery"
        })
        .and_then(|s| {
            state
                .interruptions
                .iter()
                .find(|i| Some(&i.id) == s.interruption_id.as_ref())
                .map(|i| s.start + i.estimated_seconds * 1000)
        })
        .unwrap_or(anchor)
        .max(anchor)
}

// Reserve the current remaining effort from an explicitly chosen start. This
// is a pure preview; ApplyPlan remains the only persistence boundary.
pub fn schedule_task(state: &Workspace, at: i64, task_id: &str, start: i64) -> AppResult<Preview> {
    if state.meta.recovery_required {
        return Err(AppError::new(
            "recovery_required",
            "Review the timer gap before scheduling work",
        ));
    }
    let task = state
        .tasks
        .iter()
        .find(|t| {
            t.id == task_id && t.plannable() && crate::projects::available(state, &t.project_id)
        })
        .ok_or_else(|| AppError::new("validation", "Choose an open task"))?;
    let calendar = crate::projects::calendar(state, &task.project_id);
    let horizon = windows(&calendar, at, 90)?
        .last()
        .map(|w| w.1)
        .unwrap_or(at);
    if start < at || start >= horizon {
        return Err(AppError::new(
            "validation",
            "Choose a future start within the 90-day planning horizon",
        ));
    }
    let mut need = remaining_millis(task, &state.segments, at);
    if need == 0 {
        return Err(AppError::new(
            "validation",
            "Re-estimate the remaining work before scheduling this task",
        ));
    }
    if state
        .meta
        .plan
        .iter()
        .any(|b| b.task_id == task_id && b.pinned && b.end > at)
    {
        return Err(AppError::new(
            "schedule_conflict",
            "Unpin this task's future reservations before rescheduling it",
        ));
    }
    let mut placements: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| b.task_id != task_id && (b.pinned || b.manual) && b.end > at)
        .cloned()
        .collect();
    let mut occupied: Vec<_> = placements.iter().map(|b| (b.start, b.end)).collect();
    occupied.extend(
        state
            .events
            .iter()
            .filter(|e| !e.archived)
            .map(|e| (e.start, e.end)),
    );
    occupied.extend(
        state
            .breaks
            .iter()
            .filter(|b| !b.archived && b.mode == "at_time")
            .map(|b| (b.start, b.end)),
    );
    occupied.push((at, interruption_end(state, at)));
    let free = subtract(windows(&calendar, start, 90)?, &occupied);
    if free.first().map(|w| w.0) != Some(start) {
        return Err(AppError::new(
            "schedule_conflict",
            "That start is outside working time or already reserved. Choose another start.",
        ));
    }
    for (s, e) in free {
        if s >= horizon || need == 0 {
            break;
        }
        let used = (e.min(horizon) - s).min(need);
        placements.push(Block {
            id: id(),
            task_id: task_id.into(),
            start: s,
            end: s + used,
            pinned: false,
            manual: true,
        });
        need -= used;
    }
    if need > 0 {
        return Err(AppError::new(
            "schedule_conflict",
            "The remaining work exceeds the 90-day planning horizon",
        ));
    }
    let mut result = preview(state, at, &placements, "Scheduled task from selected start")?;
    if !result.deadline_options.is_empty() {
        let before = current(state, at, "Before scheduling this task")?;
        scope_deadlines(&before, &mut result, Some(task_id));
    }
    Ok(result)
}

pub(crate) fn scope_deadlines(before: &Preview, result: &mut Preview, target: Option<&str>) {
    let finishes: std::collections::HashMap<_, _> = before
        .forecasts
        .iter()
        .map(|f| (f.task_id.as_str(), f.finish))
        .collect();
    result.deadline_options.retain(|option| {
        target == Some(option.task_id.as_str())
            || finishes.get(option.task_id.as_str()).copied().flatten() != Some(option.after)
    });
}

pub(crate) fn schedule(
    state: &Workspace,
    anchor: i64,
    placements: &[Block],
    reason: &str,
    capacity: Option<&std::collections::HashMap<String, i64>>,
) -> AppResult<Preview> {
    let mut conflicts = vec![];
    let mut warnings = vec![];
    if !state.meta.calendar.accepted {
        conflicts.push("Review your working hours before applying a schedule".into());
    }
    if state.meta.calendar.workdays.is_empty()
        && state
            .projects
            .iter()
            .all(|p| p.archived || p.hours.is_none())
    {
        conflicts.push("No working days configured".into());
    }
    let mut occupied: Vec<(i64, i64)> = state
        .events
        .iter()
        .filter(|e| !e.archived && e.end > anchor)
        .map(|e| (e.start.max(anchor), e.end))
        .collect();
    let break_ranges: Vec<_> = state
        .breaks
        .iter()
        .filter(|b| !b.archived && b.end > anchor)
        .map(|b| (b.start.max(anchor), b.end))
        .collect();
    for (index, entry) in state
        .breaks
        .iter()
        .filter(|b| !b.archived && b.end > anchor)
        .enumerate()
    {
        if occupied
            .iter()
            .any(|(s, e)| entry.start < *e && entry.end > *s)
        {
            conflicts.push(format!("{} overlaps a fixed event", entry.title));
        }
        if state
            .breaks
            .iter()
            .filter(|b| !b.archived && b.end > anchor)
            .take(index)
            .any(|b| entry.start < b.end && entry.end > b.start)
        {
            conflicts.push("Planned breaks overlap".into());
        }
    }
    let mut blocks = vec![];
    let mut retained_starts = std::collections::HashMap::new();
    let mut earliest: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    let busy_end = interruption_end(state, anchor);
    let original_count = placements.len();
    let placements = coalesce_continuations(placements.to_vec());
    let joined_placements = placements.len() < original_count;
    for original in placements.iter().filter(|b| {
        b.end > anchor
            && state.tasks.iter().any(|t| {
                t.id == b.task_id
                    && t.plannable()
                    && crate::projects::available(state, &t.project_id)
            })
    }) {
        let mut block = original.clone();
        let derived = continuation_start(original)
            .is_some_and(|start| start == original.start || original.start <= anchor);
        block.start = block.start.max(anchor);
        if !block.pinned && block.start < busy_end {
            let duration = block.end - block.start;
            block.start = busy_end;
            block.end = busy_end + duration;
        }
        if block.end <= block.start || !state.tasks.iter().any(|t| t.id == block.task_id) {
            return Err(AppError::new("validation", "Invalid planned block"));
        }
        earliest
            .entry(block.task_id.clone())
            .and_modify(|s| *s = (*s).min(block.start))
            .or_insert(block.start);
        if occupied
            .iter()
            .any(|(s, e)| block.start < *e && block.end > *s)
        {
            conflicts.push("Planned reservations overlap".into());
        }
        let project_id = &state
            .tasks
            .iter()
            .find(|t| t.id == block.task_id)
            .unwrap()
            .project_id;
        let calendar = crate::projects::calendar(state, project_id);
        if working_millis(&calendar, block.start, block.end) < block.end - block.start {
            // Exact after-hours reservations remain valid in later previews.
            let accepted: Vec<_> = state
                .meta
                .plan
                .iter()
                .filter(|b| {
                    b.task_id == block.task_id && b.start < block.end && b.end > block.start
                })
                .map(|b| (b.start, b.end))
                .collect();
            if subtract(vec![(block.start, block.end)], &accepted)
                .into_iter()
                .any(|(start, end)| working_millis(&calendar, start, end) < end - start)
            {
                conflicts.push("A reservation falls outside its project's working hours".into());
            }
        }
        let ranges = if block.pinned {
            if break_ranges
                .iter()
                .any(|(s, e)| block.start < *e && block.end > *s)
            {
                conflicts.push(
                    "A break overlaps pinned work; move the break or explicitly unpin the task"
                        .into(),
                );
            }
            vec![(block.start, block.end)]
        } else {
            subtract(vec![(block.start, block.end)], &break_ranges)
        };
        for (index, (start, end)) in ranges.into_iter().enumerate() {
            let mut part = block.clone();
            if start != block.start || end != block.end {
                part.id = format!("{}-part-{index}", block.id);
            }
            part.start = start;
            part.end = end;
            if start == anchor && original.start < anchor {
                retained_starts.insert(part.task_id.clone(), original.start);
            }
            if derived {
                // Automatic displacement keeps an automatic identity at its
                // new boundary. Deliberately moved legacy placements stay put.
                part.id = format!("{}-{start}", part.task_id);
            }
            occupied.push((start, end));
            blocks.push(part);
        }
    }
    occupied.extend(break_ranges);
    if let Some(active) = state
        .segments
        .iter()
        .find(|s| s.end.is_none() && !s.superseded)
    {
        if active.activity.category != "focus"
            && active.activity.category != "break"
            && active.activity.category != "recovery"
        {
            let seconds = state
                .interruptions
                .iter()
                .find(|i| Some(&i.id) == active.interruption_id.as_ref())
                .map(|i| i.estimated_seconds)
                .unwrap_or(0);
            let end = active.start + seconds * 1000;
            if end > anchor {
                occupied.push((anchor, end));
            }
        }
    }
    let tz = zone(&state.meta.calendar)?;
    let horizon = local_instant(date_at(anchor, tz) + Duration::days(90), 0, tz)?;
    let mut free = subtract(vec![(anchor, horizon)], &occupied);
    let active_projects: std::collections::HashSet<_> = state
        .projects
        .iter()
        .filter(|p| !p.archived)
        .map(|p| p.id.as_str())
        .collect();
    let calendars: std::collections::HashMap<_, _> = state
        .projects
        .iter()
        .filter(|p| !p.archived)
        .map(|p| {
            Ok((
                p.id.as_str(),
                windows(&crate::projects::calendar(state, &p.id), anchor, 90)?,
            ))
        })
        .collect::<AppResult<_>>()?;
    let mut tasks: Vec<_> = state
        .tasks
        .iter()
        .filter(|t| t.plannable() && active_projects.contains(t.project_id.as_str()))
        .collect();
    tasks.sort_by_key(|t| (t.order, t.id.clone()));
    let mut forecasts = vec![];
    let mut deadline_options = vec![];
    let mut reservations: std::collections::HashMap<String, Vec<Block>> =
        std::collections::HashMap::new();
    for block in &blocks {
        reservations
            .entry(block.task_id.clone())
            .or_default()
            .push(block.clone());
    }
    let task_map: std::collections::HashMap<_, _> =
        state.tasks.iter().map(|t| (t.id.as_str(), t)).collect();
    let mut spent: std::collections::HashMap<&str, i64> = std::collections::HashMap::new();
    let evaluation = if state.meta.recovery_required {
        state.meta.heartbeat
    } else {
        anchor
    };
    for segment in state.segments.iter().filter(|s| {
        !s.superseded
            && s.status == "confirmed"
            && s.activity.category != "recovery"
            && s.activity.category != "break"
    }) {
        if let Some(task) = segment
            .activity
            .task_id
            .as_deref()
            .and_then(|id| task_map.get(id))
        {
            *spent.entry(task.id.as_str()).or_default() +=
                (segment.end.unwrap_or(evaluation).min(evaluation)
                    - segment.start.max(task.estimate_at))
                .max(0);
        }
    }
    let baseline_map: std::collections::HashMap<_, _> = state
        .meta
        .baseline
        .iter()
        .map(|f| (f.task_id.as_str(), f.finish))
        .collect();
    for task in tasks {
        let left_millis = (task.estimate_seconds * 1000
            - spent.get(task.id.as_str()).copied().unwrap_or(0))
        .max(0);
        let left = (left_millis + 999) / 1000;
        let mut task_blocks: Vec<Block> = reservations
            .get(task.id.as_str())
            .cloned()
            .unwrap_or_default();
        let reserved: i64 = task_blocks.iter().map(|b| b.end - b.start).sum();
        let requested = capacity
            .and_then(|limits| limits.get(&task.id).copied())
            .unwrap_or(left_millis);
        let mut need = (requested - reserved).max(0);
        if reserved > left_millis {
            warnings.push(format!(
                "{} has more reserved time than its remaining estimate",
                task.title
            ));
        }
        let mut used_ranges = vec![];
        let floor = earliest
            .get(&task.id)
            .copied()
            .unwrap_or(task.planned_start.unwrap_or(anchor).max(anchor));
        for (s, e) in intersect(&free, &calendars[task.project_id.as_str()]) {
            if need == 0 {
                break;
            }
            if e <= floor {
                continue;
            }
            let begin = s.max(floor);
            let used = (e - begin).min(need);
            if used > 0 {
                let new_block = Block {
                    id: format!("{}-{begin}", task.id),
                    task_id: task.id.clone(),
                    start: begin,
                    end: begin + used,
                    pinned: false,
                    manual: earliest.contains_key(&task.id),
                };
                task_blocks.push(new_block.clone());
                blocks.push(new_block);
                used_ranges.push((begin, begin + used));
                need -= used;
            }
        }
        free = subtract(free, &used_ranges);
        let first_start = task_blocks.iter().map(|b| b.start).min();
        let finish = if need > 0 || left == 0 {
            None
        } else {
            let mut effort = left_millis;
            let mut finish = None;
            task_blocks.sort_by_key(|b| b.start);
            for block in task_blocks {
                let used = (block.end - block.start).min(effort);
                if used > 0 {
                    finish = Some(block.start + used);
                    effort -= used;
                }
            }
            finish
        };
        if need > 0 {
            conflicts.push(format!(
                "{} exceeds the 90-day planning horizon",
                task.title
            ));
        }
        let baseline = baseline_map.get(task.id.as_str()).copied().flatten();
        if let Some((finish, deadline)) = finish.zip(task.deadline).filter(|(f, d)| f > d) {
            let running = crate::actions::active(state)
                .is_some_and(|s| s.activity.task_id.as_deref() == Some(task.id.as_str()));
            let would_arm = task.auto_start_at.is_some()
                || first_start
                    .is_some_and(|start| start > anchor && task.planned_start != Some(start));
            let blocks_auto_start = task.auto_start
                && would_arm
                && task.timer_mode == TimerMode::Deadline
                && !running
                && first_start.is_some_and(|start| start.max(anchor) >= deadline);
            if blocks_auto_start {
                warnings.push(format!("Auto-start for {} will be skipped if you keep its current deadline: its reserved start is at or after the auto-stop cutoff. Extend its agreed due time or explicitly keep the deadline and skip auto-start.", task.title));
            }
            deadline_options.push(DeadlineOption {
                task_id: task.id.clone(),
                before: deadline,
                after: finish,
                blocks_auto_start,
            });
        }
        forecasts.push(Forecast {
            task_id: task.id.clone(),
            finish,
            remaining_seconds: left,
            low_finish: None,
            high_finish: None,
            late_seconds: finish
                .zip(task.deadline)
                .map(|(f, d)| ((f - d) / 1000).max(0))
                .unwrap_or(0),
            shift_seconds: finish
                .zip(baseline)
                .map(|(f, b)| {
                    working_seconds(
                        crate::projects::baseline_calendar(state, &task.project_id),
                        b,
                        f,
                    )
                })
                .unwrap_or(0),
        });
    }
    let original_count = blocks.len();
    let mut blocks = coalesce_continuations(blocks);
    // Capacity and effort above use only future time. Keep the accepted past
    // prefix in the displayed/stored reservation so reviewing a running task
    // does not move its start to now or visually shrink the card.
    for block in &mut blocks {
        if block.start == anchor {
            if let Some(start) = retained_starts.get(&block.task_id) {
                block.start = *start;
            }
        }
    }
    blocks.sort_by_key(|block| block.start);
    if joined_placements || blocks.len() < original_count {
        warnings.push("Adjacent continuation pieces are joined into one planned block; recorded work is unchanged".into());
    }
    Ok(Preview {
        version: state.meta.version,
        anchor,
        blocks,
        forecasts,
        conflicts,
        warnings,
        reason: reason.into(),
        breaks: state.breaks.clone(),
        edit: None,
        task_changes: vec![],
        deadline_options,
        offer_hours_extension: false,
        forecast_changes: None,
    })
}

pub fn current(state: &Workspace, at: i64, reason: &str) -> AppResult<Preview> {
    let placements: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| b.pinned || b.manual)
        .cloned()
        .collect();
    preview(state, at, &placements, reason)
}
fn evaluate(
    state: &Workspace,
    anchor: i64,
    placements: &[Block],
    reason: &str,
    capacity: Option<&std::collections::HashMap<String, i64>>,
) -> AppResult<Preview> {
    let mut result = schedule(state, anchor, placements, reason, capacity)?;
    // Reservation layout is followed by a separate effort forecast below.
    if capacity.is_some() {
        return Ok(result);
    }
    for high in [false, true] {
        if !state.tasks.iter().any(|t| {
            if high {
                t.high_seconds.is_some()
            } else {
                t.low_seconds.is_some()
            }
        }) {
            continue;
        }
        let mut scenario = state.clone();
        for task in &mut scenario.tasks {
            task.estimate_seconds = if high {
                task.high_seconds
            } else {
                task.low_seconds
            }
            .unwrap_or(task.estimate_seconds);
        }
        let bound = schedule(&scenario, anchor, placements, reason, None)?;
        let finishes: std::collections::HashMap<_, _> = bound
            .forecasts
            .iter()
            .map(|f| (f.task_id.as_str(), f.finish))
            .collect();
        for forecast in &mut result.forecasts {
            let value = finishes.get(forecast.task_id.as_str()).copied().flatten();
            if high {
                forecast.high_finish = value;
            } else {
                forecast.low_finish = value;
            }
        }
    }
    Ok(result)
}

pub fn preview(
    state: &Workspace,
    anchor: i64,
    placements: &[Block],
    reason: &str,
) -> AppResult<Preview> {
    preview_with_capacity(state, anchor, placements, reason, None)
}

// Existing reservations constrain a targeted edit independently of remaining
// effort. Re-forecast that effort separately; speculative tails are not new
// accepted blocks and cannot push a flexible break out of its reserved time.
pub(crate) fn preview_reservations(
    state: &Workspace,
    anchor: i64,
    placements: &[Block],
    reason: &str,
    capacity: &std::collections::HashMap<String, i64>,
) -> AppResult<Preview> {
    let mut result = preview_with_capacity(state, anchor, placements, reason, Some(capacity))?;
    let mut forecast_state = state.clone();
    forecast_state.breaks = result.breaks.clone();
    let forecast = evaluate(&forecast_state, anchor, &result.blocks, reason, None)?;
    result.forecasts = forecast.forecasts;
    result.deadline_options = forecast.deadline_options;
    for warning in forecast.warnings {
        if warning.starts_with("Auto-start for ") && !result.warnings.contains(&warning) {
            result.warnings.push(warning);
        }
    }
    for conflict in forecast.conflicts {
        if !result.conflicts.contains(&conflict) {
            result
                .warnings
                .push(format!("Forecast needs review: {conflict}"));
        }
    }
    Ok(result)
}

fn preview_with_capacity(
    state: &Workspace,
    anchor: i64,
    placements: &[Block],
    reason: &str,
    capacity: Option<&std::collections::HashMap<String, i64>>,
) -> AppResult<Preview> {
    if !state
        .breaks
        .iter()
        .any(|b| !b.archived && b.mode == "after_task" && b.start > anchor)
    {
        return evaluate(state, anchor, placements, reason, capacity);
    }
    let mut draft = state.clone();
    draft
        .breaks
        .retain(|b| b.archived || b.mode == "at_time" || b.start <= anchor);
    let task_plan = evaluate(&draft, anchor, placements, reason, capacity)?;
    let mut effective = state.clone();
    let mut order: Vec<_> = (0..effective.breaks.len()).collect();
    order.sort_by_key(|i| {
        (
            effective.breaks[*i].preferred_start,
            effective.breaks[*i].id.clone(),
        )
    });
    let mut busy: Vec<_> = effective
        .events
        .iter()
        .filter(|e| !e.archived)
        .map(|e| (e.start, e.end))
        .collect();
    busy.extend(
        placements
            .iter()
            .filter(|b| b.pinned)
            .map(|b| (b.start, b.end)),
    );
    busy.extend(
        effective
            .breaks
            .iter()
            .filter(|b| !b.archived && (b.mode == "at_time" || b.start <= anchor))
            .map(|b| (b.start, b.end)),
    );
    let mut moved = vec![];
    for index in order {
        let entry = &mut effective.breaks[index];
        if entry.archived || entry.mode != "after_task" || entry.start <= anchor {
            continue;
        }
        let duration = entry.end - entry.start;
        let mut start = entry.preferred_start.max(anchor);
        if let Some(block) = task_plan
            .blocks
            .iter()
            .find(|b| b.start <= start && b.end > start)
        {
            start = block.end;
        }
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
        if start != entry.preferred_start {
            moved.push(format!(
                "{} moves after overlapping work; its duration is unchanged",
                entry.title
            ));
        }
        busy.push((entry.start, entry.end));
    }
    let mut result = evaluate(&effective, anchor, placements, reason, capacity)?;
    result.warnings.extend(moved);
    Ok(result)
}
