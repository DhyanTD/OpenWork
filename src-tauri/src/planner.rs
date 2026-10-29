use crate::model::*;
use chrono::{Datelike, Duration, NaiveDate, TimeZone, Utc};
use chrono_tz::Tz;

pub fn zone(calendar: &Calendar) -> AppResult<Tz> {
    calendar
        .timezone
        .parse()
        .map_err(|_| AppError::new("validation", "Choose a valid IANA timezone"))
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
    let mut result = vec![];
    for offset in 0..days {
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
            if b > a {
                let start = local_instant(date, a, tz)?.max(from);
                let end = local_instant(date, b, tz)?;
                if end > start {
                    result.push((start, end));
                }
            }
        }
    }
    Ok(result)
}
pub fn working_seconds(calendar: &Calendar, a: i64, b: i64) -> i64 {
    if a == b {
        return 0;
    }
    if a > b {
        return -working_seconds(calendar, b, a);
    }
    let days = ((b - a) / 86_400_000 + 3).min(3700);
    windows(calendar, a, days)
        .unwrap_or_default()
        .iter()
        .map(|(s, e)| (e.min(&b) - s).max(0) / 1000)
        .sum()
}
pub fn remaining(task: &Task, segments: &[Segment], at: i64) -> i64 {
    let spent = segments
        .iter()
        .filter(|s| {
            !s.superseded
                && s.status == "confirmed"
                && s.activity.task_id.as_deref() == Some(&task.id)
                && s.activity.category != "recovery"
                && s.activity.category != "break"
        })
        .map(|s| ((s.end.unwrap_or(at).min(at) - s.start.max(task.estimate_at)).max(0)) / 1000)
        .sum::<i64>();
    (task.estimate_seconds - spent).max(0)
}
fn subtract(windows: Vec<(i64, i64)>, occupied: &[(i64, i64)]) -> Vec<(i64, i64)> {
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
pub fn preview(
    state: &Workspace,
    anchor: i64,
    placements: &[Block],
    reason: &str,
) -> AppResult<Preview> {
    let mut conflicts = vec![];
    if !state.meta.calendar.accepted {
        conflicts.push("Review your working hours before applying a schedule".into());
    }
    if state.meta.calendar.workdays.is_empty() {
        conflicts.push("No working days configured".into());
    }
    let mut occupied = vec![];
    let mut blocks = vec![];
    for block in placements.iter().filter(|b| b.end > anchor) {
        if block.end <= block.start || !state.tasks.iter().any(|t| t.id == block.task_id) {
            return Err(AppError::new("validation", "Invalid planned block"));
        }
        if block.start < anchor {
            continue;
        }
        if occupied
            .iter()
            .any(|(s, e)| block.start < *e && block.end > *s)
        {
            conflicts.push("Planned reservations overlap".into());
        }
        let capacity = working_seconds(&state.meta.calendar, block.start, block.end) * 1000;
        if capacity < block.end - block.start {
            conflicts.push("A reservation falls outside working hours".into());
        }
        occupied.push((block.start, block.end));
        blocks.push(block.clone());
    }
    if let Some(active) = state
        .segments
        .iter()
        .find(|s| s.end.is_none() && !s.superseded)
    {
        if active.activity.category != "focus" && active.activity.category != "break" {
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
    let mut free = subtract(windows(&state.meta.calendar, anchor, 90)?, &occupied);
    let mut tasks: Vec<_> = state.tasks.iter().filter(|t| t.status != "done").collect();
    tasks.sort_by_key(|t| (t.order, t.id.clone()));
    let mut forecasts = vec![];
    for task in tasks {
        let left = remaining(
            task,
            &state.segments,
            if state.meta.recovery_required {
                state.meta.heartbeat
            } else {
                anchor
            },
        );
        let reserved: i64 = blocks
            .iter()
            .filter(|b| b.task_id == task.id)
            .map(|b| (b.end - b.start) / 1000)
            .sum();
        let mut need = (left - reserved).max(0) * 1000;
        if reserved > left {
            conflicts.push(format!(
                "{} has more reserved time than its remaining estimate",
                task.title
            ));
        }
        let mut next_free = vec![];
        for (s, e) in free {
            let used = (e - s).min(need);
            if used > 0 {
                blocks.push(Block {
                    id: format!("{}-{s}", task.id),
                    task_id: task.id.clone(),
                    start: s,
                    end: s + used,
                    pinned: false,
                });
                need -= used;
            }
            if s + used < e {
                next_free.push((s + used, e));
            }
        }
        free = next_free;
        let finish = if need > 0 || left == 0 {
            None
        } else {
            blocks
                .iter()
                .filter(|b| b.task_id == task.id)
                .map(|b| b.end)
                .max()
        };
        if need > 0 {
            conflicts.push(format!(
                "{} exceeds the 90-day planning horizon",
                task.title
            ));
        }
        let baseline = state
            .meta
            .baseline
            .iter()
            .find(|f| f.task_id == task.id)
            .and_then(|f| f.finish);
        forecasts.push(Forecast {
            task_id: task.id.clone(),
            finish,
            remaining_seconds: left,
            late_seconds: finish
                .zip(task.deadline)
                .map(|(f, d)| ((f - d) / 1000).max(0))
                .unwrap_or(0),
            shift_seconds: finish
                .zip(baseline)
                .map(|(f, b)| {
                    working_seconds(
                        state
                            .meta
                            .baseline_calendar
                            .as_ref()
                            .unwrap_or(&state.meta.calendar),
                        b,
                        f,
                    )
                })
                .unwrap_or(0),
        });
    }
    blocks.sort_by_key(|b| b.start);
    Ok(Preview {
        version: state.meta.version,
        anchor,
        blocks,
        forecasts,
        conflicts,
        reason: reason.into(),
    })
}
