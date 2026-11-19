use crate::model::{TaskTime, Workspace};
use std::collections::BTreeMap;

// Compute before day filtering. Estimate checkpoints and reservations never
// change actual work already recorded for the task.
pub fn closed_totals(state: &Workspace, at: i64) -> BTreeMap<String, TaskTime> {
    let mut totals: BTreeMap<String, TaskTime> = BTreeMap::new();
    for segment in &state.segments {
        if segment.superseded
            || !matches!(segment.status.as_str(), "confirmed" | "approximate")
            || matches!(segment.activity.category.as_str(), "break" | "recovery")
        {
            continue;
        }
        let (Some(task_id), Some(end)) = (&segment.activity.task_id, segment.end) else {
            continue;
        };
        let millis = (end.min(at) - segment.start).max(0);
        let total = totals.entry(task_id.clone()).or_default();
        if segment.status == "approximate" {
            total.approximate_millis += millis;
        } else {
            total.confirmed_millis += millis;
        }
    }
    totals
}
