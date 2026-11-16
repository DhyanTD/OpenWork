use crate::{model::*, planner};
use chrono::{TimeZone, Utc};

/// Draft form arithmetic, not a scheduling preview or a saved commitment.
pub fn calculate(
    calendar: &Calendar,
    at: i64,
    start: Option<&str>,
    change: &TaskTimingChange,
) -> AppResult<TaskTiming> {
    let next_minute =
        at.div_euclid(60_000) * 60_000 + i64::from(at.rem_euclid(60_000) != 0) * 60_000;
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
        from,
        deadline,
        remaining_seconds: seconds,
    })
}
