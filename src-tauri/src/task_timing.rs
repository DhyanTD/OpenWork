use crate::{actions, model::*, planner, projects};
use chrono::{Duration, TimeZone, Utc};

fn whole_minute(at: i64) -> i64 {
    at.div_euclid(60_000) * 60_000 + i64::from(at.rem_euclid(60_000) != 0) * 60_000
}

pub struct StartSuggestions {
    pub regular: Option<String>,
    pub outside_hours: Option<String>,
}

/// Prefer working time. Offer a free start on the requested day if the regular
/// suggestion rolled into another date.
pub fn suggest_start(
    state: &Workspace,
    at: i64,
    date: &str,
    project_id: &str,
) -> AppResult<StartSuggestions> {
    if !projects::available(state, project_id) {
        return Err(AppError::new("validation", "Choose an active project"));
    }
    let calendar = projects::calendar(state, project_id);
    let zone = planner::zone(&calendar)?;
    let today = planner::date_at(at, zone);
    let horizon = planner::local_instant(today + Duration::days(90), 0, zone)?;
    let (day_start, day_end) = planner::day_bounds(date, &calendar)?;
    let first = day_start.max(at);
    let mut suggestions = StartSuggestions {
        regular: None,
        outside_hours: None,
    };
    if first >= horizon {
        return Ok(suggestions);
    }
    let occupied = occupied_times(state, at, None);
    let days = 90 - (planner::date_at(first, zone) - today).num_days();
    let regular = planner::subtract(planner::windows(&calendar, first, days)?, &occupied);
    suggestions.regular = first_free_minute(&calendar, regular, horizon)?;
    if first < day_end
        && !suggestions
            .regular
            .as_ref()
            .is_some_and(|s| s.starts_with(date))
    {
        // Avoid suggesting midnight for a future day off.
        let from = if day_start > at {
            planner::local_instant(
                planner::date_at(day_start, zone),
                calendar.start_minute,
                zone,
            )?
        } else {
            at
        };
        let free = planner::subtract(
            planner::windows(&planner::all_hours(&calendar), from, 1)?,
            &occupied,
        );
        suggestions.outside_hours = first_free_minute(&calendar, free, day_end)?;
    }
    Ok(suggestions)
}

fn first_free_minute(
    calendar: &Calendar,
    free: Vec<(i64, i64)>,
    horizon: i64,
) -> AppResult<Option<String>> {
    let zone = planner::zone(calendar)?;
    for (start, end) in free {
        let mut candidate = whole_minute(start);
        while candidate < end.min(horizon) {
            if let Some(value) = Utc.timestamp_millis_opt(candidate).single() {
                let local = value
                    .with_timezone(&zone)
                    .format("%Y-%m-%dT%H:%M")
                    .to_string();
                // A native picker cannot express the offset in a repeated hour.
                if planner::parse_local(&local, calendar).is_ok_and(|at| at == candidate) {
                    return Ok(Some(local));
                }
            }
            candidate += 60_000;
        }
    }
    Ok(None)
}

pub(crate) fn occupied_times(state: &Workspace, at: i64, exclude: Option<&str>) -> Vec<(i64, i64)> {
    let mut occupied: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| Some(b.id.as_str()) != exclude)
        .map(|b| (b.start, b.end))
        .chain(
            state
                .breaks
                .iter()
                .filter(|b| !b.archived && Some(b.id.as_str()) != exclude)
                .map(|b| (b.start, b.end)),
        )
        .chain(
            state
                .events
                .iter()
                .filter(|e| !e.archived)
                .map(|e| (e.start, e.end)),
        )
        .filter(|(_, end)| *end > at)
        .collect();
    if let Some(active) = actions::active(state) {
        let end = actions::activity_timer_limit(state, &active.activity).or_else(|| {
            state
                .tasks
                .iter()
                .find(|t| active.activity.task_id.as_ref() == Some(&t.id))
                .map(|task| at + planner::remaining_millis(task, &state.segments, at))
                .or_else(|| {
                    state
                        .interruptions
                        .iter()
                        .find(|i| active.interruption_id.as_ref() == Some(&i.id))
                        .map(|i| i.start + i.estimated_seconds * 1000)
                })
        });
        if let Some(end) = end.filter(|end| *end > at) {
            occupied.push((at, end));
        }
    }
    occupied
}

/// Draft form arithmetic, not a scheduling preview or a saved commitment.
pub fn calculate(
    calendar: &Calendar,
    at: i64,
    start: Option<&str>,
    change: &TaskTimingChange,
) -> AppResult<TaskTiming> {
    let next_minute = whole_minute(at);
    // Remaining work is measured from now when the chosen start has passed.
    // Use whole minutes so both editable fields round-trip without losing time.
    let from = start
        .map(|value| planner::parse_local(value, calendar))
        .transpose()?
        .unwrap_or(next_minute)
        .max(next_minute);
    let (end, seconds) = match change {
        TaskTimingChange::Effort { seconds } => {
            (from.checked_add(seconds.saturating_mul(1000)), *seconds)
        }
        TaskTimingChange::Deadline { value } => {
            let end = planner::parse_local(value, calendar)?;
            (Some(end), (end - from) / 1000)
        }
    };
    if !(0..=31_536_000).contains(&seconds) || seconds % 60 != 0 {
        return Err(AppError::new(
            "validation",
            "Due by must be at or after the calculation start, with effort between 0 and 525600 whole minutes",
        ));
    }
    let end = end
        .and_then(|end| Utc.timestamp_millis_opt(end).single())
        .ok_or_else(|| AppError::new("validation", "Invalid due time"))?;
    let deadline = end
        .with_timezone(&planner::zone(calendar)?)
        .format("%Y-%m-%dT%H:%M")
        .to_string();
    // A date picker cannot express an offset choice during a repeated DST hour.
    planner::parse_local(&deadline, calendar)?;
    Ok(TaskTiming {
        outside_hours: None,
        from,
        deadline,
        remaining_seconds: seconds,
    })
}
