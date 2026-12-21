use crate::model::{Segment, TaskTime, Workspace};
use std::collections::BTreeMap;

fn closed_work(state: &Workspace, at: i64) -> impl Iterator<Item = (&Segment, &str, i64)> {
    state.segments.iter().filter_map(move |segment| {
        if segment.superseded
            || !matches!(segment.status.as_str(), "confirmed" | "approximate")
            || matches!(segment.activity.category.as_str(), "break" | "recovery")
        {
            return None;
        }
        Some((
            segment.as_ref(),
            segment.activity.task_id.as_deref()?,
            segment.end?.min(at),
        ))
    })
}

pub fn has_recorded_work(state: &Workspace, task_id: &str, at: i64) -> bool {
    closed_work(state, at).any(|(segment, id, end)| id == task_id && end > segment.start)
}

// Compute before day filtering. Estimate checkpoints and reservations never
// change actual work already recorded for the task.
pub fn closed_totals(state: &Workspace, at: i64, today_start: i64) -> BTreeMap<String, TaskTime> {
    let mut totals: BTreeMap<String, TaskTime> = BTreeMap::new();
    for (segment, task_id, end) in closed_work(state, at) {
        let millis = (end - segment.start).max(0);
        let total = totals.entry(task_id.to_owned()).or_default();
        total.today_millis += (end - segment.start.max(today_start)).max(0);
        if segment.status == "approximate" {
            total.approximate_millis += millis;
        } else {
            total.confirmed_millis += millis;
        }
    }
    totals
}
