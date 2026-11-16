use crate::{model::*, planner};
use chrono::{TimeZone, Utc};
use std::collections::BTreeMap;

pub fn report(state: &Workspace, date: &str, at: i64) -> AppResult<Report> {
    let (start, end) = planner::day_bounds(date, &state.meta.calendar)?;
    let cutoff = at.min(end);
    let tz = planner::zone(&state.meta.calendar)?;
    let mut totals: BTreeMap<String, i64> = BTreeMap::new();
    let mut entries = vec![];
    for s in state
        .segments
        .iter()
        .filter(|s| !s.superseded && s.start < cutoff && s.end.unwrap_or(cutoff) > start)
    {
        let finish = s
            .end
            .unwrap_or(if state.meta.recovery_required {
                state.meta.heartbeat
            } else {
                cutoff
            })
            .min(cutoff);
        let millis = (finish - s.start.max(start)).max(0);
        let seconds = millis / 1000;
        let category = if s.end.is_none() {
            "running (provisional)".into()
        } else {
            s.activity.category.clone()
        };
        *totals.entry(category).or_default() += millis;
        let time = Utc
            .timestamp_millis_opt(s.start.max(start))
            .single()
            .unwrap_or_default()
            .with_timezone(&tz)
            .format("%H:%M")
            .to_string();
        entries.push(format!(
            "- {} · {} · {} min{}",
            time,
            s.activity.title,
            if seconds < 60 {
                "<1".into()
            } else {
                (seconds / 60).to_string()
            },
            if s.status == "approximate" {
                " (approximate)"
            } else {
                ""
            }
        ));
    }
    let totals: Vec<Total> = totals
        .into_iter()
        .map(|(category, millis)| Total {
            category,
            seconds: millis / 1000,
        })
        .collect();
    let mut text = format!(
        "# Work report · {date}\n\nTimezone: {}. Actual work through {}.\n\n## Time recorded\n",
        state.meta.calendar.timezone,
        Utc.timestamp_millis_opt(cutoff)
            .single()
            .unwrap_or_default()
            .with_timezone(&tz)
            .format("%H:%M")
    );
    for t in &totals {
        text.push_str(&format!("- {}: {} min\n", t.category, t.seconds / 60));
    }
    text.push_str("\n## Work and interruptions\n");
    text.push_str(&entries.join("\n"));
    text.push_str("\n\n## Current task outlook\nForecasts use the current estimates and calendar, not a historical reconstruction.\n\n| Task | Remaining | Original deadline | Agreed deadline | Forecast | Shift (working) |\n| --- | --- | --- | --- | --- | --- |\n");
    let preview = planner::current(state, at, "Daily report")?;
    let fmt = |v: Option<i64>| {
        v.map(|v| {
            Utc.timestamp_millis_opt(v)
                .single()
                .unwrap_or_default()
                .with_timezone(&tz)
                .format("%d %b %H:%M")
                .to_string()
        })
        .unwrap_or_else(|| "—".into())
    };
    for task in state.tasks.iter().filter(|t| t.deleted_at.is_none()) {
        let f = preview.forecasts.iter().find(|f| f.task_id == task.id);
        text.push_str(&format!(
            "| {} | {} min | {} | {} | {} | {} min |\n",
            task.title.replace('|', "/"),
            f.map(|f| f.remaining_seconds / 60)
                .unwrap_or_else(|| planner::remaining(task, &state.segments, at) / 60),
            fmt(task.original_deadline),
            fmt(task.deadline),
            fmt(f.and_then(|f| f.finish)),
            f.map(|f| f.shift_seconds / 60).unwrap_or(0)
        ));
    }
    let unresolved = state
        .allocations
        .iter()
        .filter(|a| a.state != "submitted" && a.state != "user_reconciled")
        .count();
    text.push_str(&format!("\n## Review\n- {} time-log allocations are pending or need review.\n- Timer gap review: {}.\n- Unrecorded gaps have not been classified as work.\n\n## Next steps\nEdit this section before sharing.\n",unresolved,if state.meta.recovery_required{"required"}else{"none"}));
    Ok(Report {
        id: id(),
        date: date.into(),
        timezone: state.meta.calendar.timezone.clone(),
        cutoff,
        text,
        totals,
        version: state.meta.version,
    })
}
pub fn csv_cell(value: &str) -> String {
    let safe = if value.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{value}")
    } else {
        value.into()
    };
    format!("\"{}\"", safe.replace('"', "\"\""))
}
pub fn csv(state: &Workspace, date: &str, at: i64) -> AppResult<String> {
    let (start, end) = planner::day_bounds(date, &state.meta.calendar)?;
    let mut out = String::from("id,title,category,start_utc,end_utc,seconds,status\n");
    for s in state.segments.iter().filter(|s| {
        !s.superseded && s.end.is_some() && s.start < end && s.end.unwrap_or(at) > start
    }) {
        let finish = s.end.unwrap_or(at).min(end);
        let from = s.start.max(start);
        out.push_str(&format!(
            "{},{},{},{},{},{},{}\n",
            csv_cell(&s.id),
            csv_cell(&s.activity.title),
            csv_cell(&s.activity.category),
            csv_cell(
                &Utc.timestamp_millis_opt(from)
                    .single()
                    .unwrap_or_default()
                    .to_rfc3339()
            ),
            csv_cell(
                &Utc.timestamp_millis_opt(finish)
                    .single()
                    .unwrap_or_default()
                    .to_rfc3339()
            ),
            (finish - from).max(0) / 1000,
            csv_cell(&s.status)
        ));
    }
    Ok(out)
}
