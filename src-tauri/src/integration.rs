use crate::{model::*, store::Store};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
    sync::{Arc, Mutex},
};
// Network/process I/O never holds the native database mutex.
pub trait Access {
    fn access<T>(&mut self, f: impl FnOnce(&mut Store) -> AppResult<T>) -> AppResult<T>;
}
impl Access for Store {
    fn access<T>(&mut self, f: impl FnOnce(&mut Store) -> AppResult<T>) -> AppResult<T> {
        f(self)
    }
}
pub struct Shared(pub Arc<Mutex<Store>>);
impl Access for Shared {
    fn access<T>(&mut self, f: impl FnOnce(&mut Store) -> AppResult<T>) -> AppResult<T> {
        let mut store = self
            .0
            .lock()
            .map_err(|_| AppError::new("persistence", "Database worker unavailable"))?;
        f(&mut store)
    }
}
pub(crate) fn update<A: Access, T>(
    access: &mut A,
    reason: &str,
    f: impl FnOnce(&mut Workspace) -> AppResult<T>,
) -> AppResult<T> {
    access.access(|store| {
        let old = store.state.clone();
        let result = match f(&mut store.state) {
            Ok(result) => result,
            Err(e) => {
                store.state = old;
                return Err(e);
            }
        };
        store.state.meta.version += 1;
        store.state.audit.push(Arc::new(Audit {
            id: id(),
            sequence: store.state.audit.len() as u64 + 1,
            at: now(),
            kind: "integration".into(),
            reason: reason.into(),
            before: String::new(),
            after: String::new(),
        }));
        if let Err(e) = store.persist(&old, None) {
            store.state = old;
            return Err(e);
        }
        Ok(result)
    })
}
#[derive(Deserialize)]
struct RemoteTask {
    id: String,
    key: Option<String>,
    prefix: Option<String>,
    name: String,
    description: Option<String>,
    priority: Option<String>,
    status: Option<RemoteTaskStatus>,
    tasklist: Option<RemoteTaskList>,
    is_completed: Option<Value>,
    project: Option<RemoteTaskProject>,
    due_date: Option<String>,
    end_date: Option<String>,
}

#[derive(Deserialize)]
struct RemoteTaskStatus {
    id: Option<String>,
    name: String,
    is_closed_type: Option<Value>,
}

fn task_flag(value: &Value) -> Option<bool> {
    match value {
        Value::Bool(flag) => Some(*flag),
        Value::String(flag) => flag.parse().ok(),
        _ => None,
    }
}

impl RemoteTask {
    fn is_closed(&self) -> bool {
        let closed_status = self
            .status
            .as_ref()
            .and_then(|status| status.is_closed_type.as_ref())
            .and_then(task_flag);
        let completed = self.is_completed.as_ref().and_then(task_flag) == Some(true);
        completed
            || closed_status.unwrap_or_else(|| {
                self.status.as_ref().is_some_and(|status| {
                    status.name.trim().eq_ignore_ascii_case("closed")
                        || status.name.trim().eq_ignore_ascii_case("completed")
                })
            })
    }
}

#[derive(Deserialize)]
struct RemoteTaskList {
    id: Option<String>,
}

#[derive(Deserialize)]
struct RemoteTaskProject {
    id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RemoteTaskResponse {
    Rows(Vec<RemoteTask>),
    Wrapped { tasks: Vec<RemoteTask> },
}

fn invalid_task_list() -> AppError {
    AppError::new("integration", "Zoho returned an invalid task list.")
}

pub(crate) fn parse_zoho_tasks(
    connection: &Connection,
    response: Value,
) -> AppResult<ZohoTaskList> {
    parse_tasks(
        connection,
        serde_json::from_value(response).map_err(|_| invalid_task_list())?,
    )
}

fn parse_tasks(connection: &Connection, response: RemoteTaskResponse) -> AppResult<ZohoTaskList> {
    let rows = match response {
        RemoteTaskResponse::Rows(rows) | RemoteTaskResponse::Wrapped { tasks: rows } => rows,
    };
    let mut ids = HashSet::new();
    let mut tasks = Vec::new();
    let mut project_name = None;
    for row in rows {
        if row.id.is_empty()
            || !row.id.bytes().all(|c| c.is_ascii_digit())
            || text(&row.name, "Zoho task name").is_err()
        {
            return Err(invalid_task_list());
        }
        let closed = row.is_closed();
        if let Some(project) = row.project {
            if project.id != connection.project {
                return Err(AppError::new(
                    "integration_identity",
                    "Zoho returned a task from a different Zoho project.",
                ));
            }
            if project_name.is_none() && !project.name.trim().is_empty() {
                project_name = Some(project.name);
            }
        }
        if ids.insert(row.id.clone()) {
            tasks.push(ZohoTask {
                id: row.id,
                key: row.key.or(row.prefix).filter(|key| !key.trim().is_empty()),
                name: row.name,
                description: row.description,
                priority: row.priority,
                status_id: row.status.as_ref().and_then(|status| status.id.clone()),
                tasklist_id: row.tasklist.and_then(|list| list.id),
                status: row
                    .status
                    .map(|status| status.name.trim().to_owned())
                    .filter(|name| !name.is_empty()),
                closed,
                due_date: row.due_date.or(row.end_date),
            });
        }
    }
    Ok(ZohoTaskList {
        tasks,
        project_name,
        fetched_at: now(),
    })
}

pub(crate) fn closed_task_record(segment: &Segment, at: i64) -> bool {
    !segment.superseded
        && segment.status == "confirmed"
        && segment
            .end
            .is_some_and(|end| end <= at && end > segment.start)
        && !matches!(segment.activity.category.as_str(), "break" | "recovery")
}

pub(crate) fn task_time_days(
    state: &Workspace,
    task_id: &str,
    at: i64,
) -> AppResult<Vec<ZohoTimeDay>> {
    unallocated_days(
        state,
        state.segments.iter().map(Arc::as_ref).filter(|segment| {
            segment.activity.task_id.as_deref() == Some(task_id) && closed_task_record(segment, at)
        }),
    )
}

fn unallocated_days<'a>(
    state: &Workspace,
    segments: impl IntoIterator<Item = &'a Segment>,
) -> AppResult<Vec<ZohoTimeDay>> {
    let mut days = BTreeMap::new();
    for segment in segments {
        let end = segment.end.unwrap();
        let zone = segment
            .timezone
            .parse()
            .map_err(|_| AppError::new("validation", "A recording has an invalid timezone."))?;
        let mut date = crate::planner::date_at(segment.start, zone);
        let last = crate::planner::date_at(end - 1, zone);
        while date <= last {
            let from = crate::planner::local_instant(date, 0, zone)?;
            let to = crate::planner::local_instant(date, 1440, zone)?;
            let portion = Portion {
                segment_id: segment.id.clone(),
                start: from.max(segment.start),
                end: to.min(end),
            };
            if portion.end > portion.start
                && !crate::actions::portion_allocated(
                    state,
                    &portion,
                    segment.supersedes.as_deref(),
                )
            {
                let row = days.entry(date).or_insert_with(|| ZohoTimeDay {
                    date: date.to_string(),
                    segment_ids: Vec::new(),
                    millis: 0,
                });
                row.segment_ids.push(segment.id.clone());
                row.millis += portion.end - portion.start;
            }
            date += chrono::Duration::days(1);
        }
    }
    Ok(days.into_values().rev().collect())
}

pub(crate) fn task_time_summary(
    state: &Workspace,
    account_id: &str,
    at: i64,
) -> AppResult<BTreeMap<String, ZohoTimeSummary>> {
    let mut recordings: BTreeMap<&str, Vec<&Segment>> = BTreeMap::new();
    let mut owners = BTreeMap::new();
    for segment in &state.segments {
        if let Some(task_id) = segment.activity.task_id.as_deref() {
            owners.insert(segment.id.as_str(), task_id);
            if closed_task_record(segment, at) {
                recordings.entry(task_id).or_default().push(segment);
            }
        }
    }
    let mut totals = BTreeMap::new();
    for (task_id, segments) in recordings {
        let pending_millis = unallocated_days(state, segments)?
            .iter()
            .map(|day| day.millis)
            .sum();
        totals.insert(
            task_id.to_owned(),
            ZohoTimeSummary {
                pending_millis,
                ..Default::default()
            },
        );
    }
    for allocation in &state.allocations {
        if !state.connections.iter().any(|connection| {
            connection.id == allocation.connection_id
                && connection
                    .direct_zoho
                    .as_ref()
                    .is_some_and(|direct| direct.account_id == account_id)
        }) {
            continue;
        }
        let task_ids = allocation
            .segment_ids
            .iter()
            .filter_map(|id| owners.get(id.as_str()).copied())
            .chain(allocation.source_task_id.as_deref());
        for task_id in task_ids {
            let row = totals.entry(task_id.to_owned()).or_default();
            row.needs_review |= matches!(
                allocation.state.as_str(),
                "ready" | "submitting" | "uncertain" | "review_required"
            );
            row.uploaded |= matches!(allocation.state.as_str(), "submitted" | "user_reconciled");
        }
    }
    Ok(totals)
}

pub(crate) fn active_connection(state: &Workspace, connection_id: &str) -> AppResult<Connection> {
    state
        .connections
        .iter()
        .find(|connection| {
            connection.id == connection_id
                && !connection.retired
                && connection.direct_zoho.is_some()
        })
        .cloned()
        .ok_or_else(|| {
            AppError::new(
                "integration_unavailable",
                "Choose an active Zoho project connection.",
            )
        })
}

pub fn operate<A: Access>(
    access: &mut A,
    connection_id: &str,
    operation: &str,
    ids: &[String],
) -> AppResult<Reply> {
    let connection = access.access(|store| active_connection(&store.state, connection_id))?;
    crate::zoho::operate(access, &connection, operation, ids)
}

pub(crate) enum Submission {
    Confirmed(String),
    NotSent(AppError),
    InvalidTarget,
    Uncertain,
}

pub(crate) fn reviewed_notes(allocation: &Allocation) -> String {
    format!("{} [WIT:{}:r1]", allocation.notes, allocation.id)
}

pub(crate) fn submit_reviewed<A: Access>(
    access: &mut A,
    connection: &Connection,
    ids: &[String],
    mut send: impl FnMut(&Allocation) -> Submission,
) -> AppResult<()> {
    if ids.is_empty() || ids.len() > 50 || ids.iter().collect::<HashSet<_>>().len() != ids.len() {
        return Err(AppError::new(
            "validation",
            "Select 1–50 distinct reviewed allocations",
        ));
    }
    for allocation_id in ids {
        let allocation = update(access, "Starting reviewed Zoho submission", |state| {
            if !state
                .connections
                .iter()
                .any(|c| c == connection && !c.retired)
            {
                return Err(AppError::new(
                    "integration_unavailable",
                    "This Zoho connection changed. Reload it before submitting.",
                ));
            }
            let allocation = state
                .allocations
                .iter_mut()
                .find(|a| {
                    a.id == *allocation_id && a.connection_id == connection.id && a.state == "ready"
                })
                .ok_or_else(|| {
                    AppError::new("review_required", "Choose new, reviewed allocations.")
                })?;
            allocation.state = "submitting".into();
            allocation.error = None;
            Ok(allocation.clone())
        })?;
        finish_reviewed_submission(access, &allocation.id, send(&allocation))?;
    }
    Ok(())
}

fn finish_reviewed_submission<A: Access>(
    access: &mut A,
    allocation_id: &str,
    result: Submission,
) -> AppResult<()> {
    let invalid_target = matches!(result, Submission::InvalidTarget);
    let (remote_id, not_sent) = match result {
        Submission::Confirmed(id) => (Some(id), None),
        Submission::NotSent(error) => (None, Some(error)),
        _ => (None, None),
    };
    let confirmed = remote_id.is_some();
    let state = update(access, "Recorded Zoho submission result", |state| {
        let allocation = state
            .allocations
            .iter_mut()
            .find(|a| a.id == allocation_id)
            .ok_or_else(|| {
                AppError::new(
                    "review_required",
                    "The submission record is unavailable. Check Zoho before retrying.",
                )
            })?;
        let corrected = allocation.error.is_some();
        allocation.zoho_id = remote_id;
        allocation.state = if corrected || invalid_target {
            "review_required"
        } else if confirmed {
            "submitted"
        } else if not_sent.is_some() {
            "ready"
        } else {
            "uncertain"
        }
        .into();
        if !corrected && !confirmed {
            allocation.error = Some(if let Some(error) = &not_sent {
                error.message.clone()
            } else if invalid_target {
                "Zoho could not verify this task in the reviewed project. No time was sent.".into()
            } else {
                "Zoho did not confirm this submission. Check the remote log before retrying.".into()
            });
        }
        Ok(allocation.state.clone())
    })?;
    match state.as_str() {
        "submitted" => Ok(()),
        "ready" => Err(not_sent.expect("Only requests that were not sent return to ready")),
        _ if invalid_target => Err(AppError::new(
            "validation",
            "Zoho could not verify the selected task. No time was sent.",
        )),
        _ => Err(AppError::new(
            "submission_uncertain",
            "Review the Zoho result before submitting any replacement.",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actions::{prepare_allocation, ExportDraft};

    #[test]
    fn task_time_keeps_each_recorded_date_and_uses_each_portion_once() {
        let connection = Connection {
            id: "direct".into(),
            portal: "1".into(),
            project: "2".into(),
            account: "Test account".into(),
            retired: false,
            direct_zoho: Some(DirectZoho {
                account_id: "3".into(),
                project_name: "Test project".into(),
            }),
        };
        let mut state = Workspace {
            connections: vec![connection],
            ..Workspace::default()
        };
        let (midnight, _) = crate::planner::day_bounds("2026-12-09", &Calendar::default()).unwrap();
        state.segments.push(Arc::new(Segment {
            id: "overnight".into(),
            activity: Activity {
                title: "Reviewed work".into(),
                task_id: Some("task".into()),
                project_id: None,
                category: "focus".into(),
                notes: String::new(),
                manual_stop: None,
            },
            start: midnight - 18 * 60_000,
            end: Some(midnight + 12 * 60_000),
            timezone: "Asia/Kolkata".into(),
            interruption_id: None,
            status: "confirmed".into(),
            source: "timer".into(),
            supersedes: None,
            superseded: false,
        }));
        let at = midnight + 20 * 60_000;
        let days = task_time_days(&state, "task", at).unwrap();
        assert_eq!(
            days.iter()
                .map(|day| (day.date.as_str(), day.millis))
                .collect::<Vec<_>>(),
            [("2026-12-09", 720_000), ("2026-12-08", 1_080_000)]
        );
        let draft = || ExportDraft {
            source_task_id: None,
            connection_id: "direct".into(),
            segment_ids: days[0].segment_ids.clone(),
            target: "4".into(),
            general: false,
            date: days[0].date.clone(),
            billing: "Non Billable".into(),
            notes: String::new(),
        };
        prepare_allocation(&mut state, draft(), Some(16)).unwrap();
        assert_eq!(state.allocations[0].seconds, 720);
        assert_eq!(state.allocations[0].minutes, 16);
        assert!(prepare_allocation(&mut state, draft(), Some(18)).is_err());
        assert_eq!(
            task_time_days(&state, "task", at).unwrap()[0].date,
            "2026-12-08"
        );
    }
}
