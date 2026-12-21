use crate::{model::*, planner, task_planning, timeline};
use chrono::{Duration, TimeZone};
use std::sync::Arc;

pub fn active(state: &Workspace) -> Option<&Segment> {
    state
        .segments
        .iter()
        .find(|s| s.end.is_none() && !s.superseded)
        .map(AsRef::as_ref)
}

pub(crate) fn validate_task_link(
    state: &Workspace,
    mut link: ExternalTask,
    at: i64,
) -> AppResult<ExternalTask> {
    if !state
        .connections
        .iter()
        .any(|c| c.id == link.connection_id && !c.retired && c.direct_zoho.is_some())
    {
        return Err(AppError::new(
            "validation",
            "Choose an active Zoho connection",
        ));
    }
    if link.task_id.is_empty() || !link.task_id.bytes().all(|c| c.is_ascii_digit()) {
        return Err(AppError::new(
            "validation",
            "Use the exact numeric Zoho task ID",
        ));
    }
    if state.tasks.iter().any(|task| {
        task.external.as_ref().is_some_and(|existing| {
            existing.connection_id == link.connection_id && existing.task_id == link.task_id
        })
    }) {
        return Err(AppError::new(
            "validation",
            "This Zoho task is already linked",
        ));
    }
    if link.fetched_at <= 0 || link.fetched_at > at {
        link.fetched_at = at;
    }
    Ok(link)
}

fn task_description(mut description: String) -> AppResult<String> {
    if description.encode_utf16().count() > 10_000 {
        return Err(AppError::new(
            "validation",
            "Task description must be 10,000 characters or fewer",
        ));
    }
    if description.trim().is_empty() {
        description.clear();
    }
    Ok(description)
}

pub fn validate_activity(state: &Workspace, a: &mut Activity) -> AppResult<()> {
    text(&a.title, "Activity title")?;
    if !["focus", "support", "hotfix", "meeting", "recovery", "break"]
        .contains(&a.category.as_str())
    {
        return Err(AppError::new("validation", "Invalid activity category"));
    }
    if let Some(task_id) = &a.task_id {
        let task = state
            .tasks
            .iter()
            .find(|t| &t.id == task_id)
            .ok_or_else(|| AppError::new("validation", "Task no longer exists"))?;
        a.project_id = Some(task.project_id.clone());
    }
    Ok(())
}
pub fn close(state: &mut Workspace, at: i64) {
    if let Some(segment) = state
        .segments
        .iter_mut()
        .find(|s| s.end.is_none() && !s.superseded)
    {
        let segment = Arc::make_mut(segment);
        segment.end = Some(at.max(segment.start));
    }
}
pub(crate) fn pause_task(state: &mut Workspace, segment_id: &str, at: i64) -> AppResult<()> {
    let segment = active(state)
        .filter(|segment| {
            segment.id == segment_id
                && segment.interruption_id.is_none()
                && segment.activity.category == "focus"
                && segment.activity.task_id.is_some()
        })
        .ok_or_else(|| AppError::new("validation", "This task is no longer running"))?;
    validate_start_time(state, &segment.activity, at)?;
    let task_id = segment.activity.task_id.clone().unwrap();
    close(state, at);
    state.meta.paused_task_ids.push(task_id);
    Ok(())
}
fn stop(state: &mut Workspace, at: i64) {
    close(state, at);
    state.meta.resume_stack.clear();
    for incident in state.interruptions.iter_mut().filter(|i| i.end.is_none()) {
        incident.end = Some(at);
    }
}
pub fn activity_timer_limit(state: &Workspace, activity: &Activity) -> Option<i64> {
    if activity.manual_stop == Some(true) {
        return None;
    }
    let task = state
        .tasks
        .iter()
        .find(|t| Some(&t.id) == activity.task_id.as_ref())?;
    match task.timer_mode {
        TimerMode::Manual => None,
        TimerMode::Deadline => task.deadline,
        TimerMode::Planned => state
            .meta
            .plan
            .iter()
            .filter(|b| b.task_id == task.id)
            .map(|b| b.end)
            .max(),
    }
}
pub fn due_timer_limit(state: &Workspace, at: i64) -> Option<i64> {
    active(state)
        .and_then(|s| activity_timer_limit(state, &s.activity))
        .filter(|due| *due <= at)
}
fn validate_start_time(state: &Workspace, activity: &Activity, at: i64) -> AppResult<()> {
    if activity
        .project_id
        .as_ref()
        .is_some_and(|id| !crate::projects::available(state, id))
    {
        return Err(AppError::new(
            "validation",
            "Restore the archived project before starting work",
        ));
    }
    if activity
        .task_id
        .as_ref()
        .is_some_and(|id| state.tasks.iter().any(|t| &t.id == id && !t.plannable()))
    {
        return Err(AppError::new(
            "validation",
            "Reopen or unblock this task before starting it",
        ));
    }
    if let Some(task) = state
        .tasks
        .iter()
        .find(|t| Some(&t.id) == activity.task_id.as_ref())
    {
        if task.timer_mode == TimerMode::Planned
            && activity.manual_stop != Some(true)
            && activity_timer_limit(state, activity).is_none_or(|end| end <= at)
        {
            return Err(AppError::new(
                "timer_limit_passed",
                "Schedule this task with a future planned finish before starting it.",
            ));
        }
    }
    if activity_timer_limit(state, activity).is_some_and(|due| due <= at) {
        return Err(AppError::new("deadline_passed", "This task's auto-stop deadline has passed. Extend its due time or choose a standard task."));
    }
    Ok(())
}
fn validate_priority(priority: &str) -> AppResult<()> {
    if !["low", "normal", "high"].contains(&priority) {
        return Err(AppError::new(
            "validation",
            "Choose Low, Normal or High priority",
        ));
    }
    Ok(())
}
fn deactivate_task(state: &mut Workspace, task_id: &str, at: i64) {
    state.meta.paused_task_ids.retain(|id| id != task_id);
    if let Some(task) = state.tasks.iter_mut().find(|t| t.id == task_id) {
        task.auto_start_at = None;
        if task.deleted_at.is_some() || task.settled_at.is_some() {
            task.later = false;
        }
    }
    if active(state).is_some_and(|s| s.activity.task_id.as_deref() == Some(task_id)) {
        close(state, due_timer_limit(state, at).unwrap_or(at));
    }
    state
        .meta
        .resume_stack
        .retain(|a| a.task_id.as_deref() != Some(task_id));
    for block in state
        .meta
        .plan
        .iter_mut()
        .filter(|b| b.task_id == task_id && b.start < at && b.end > at)
    {
        block.end = at;
    }
    state
        .meta
        .plan
        .retain(|b| b.task_id != task_id || b.end <= at);
}
fn validate_timer_mode(
    mode: &TimerMode,
    deadline: Option<i64>,
    at: i64,
    status: &str,
) -> AppResult<()> {
    if *mode == TimerMode::Deadline
        && (deadline.is_none() || (status != "done" && deadline.is_some_and(|due| due <= at)))
    {
        return Err(AppError::new(
            "validation",
            "An auto-stop task needs a future due time.",
        ));
    }
    Ok(())
}
fn stop_at_timer_limit(state: &mut Workspace, at: i64) -> AppResult<bool> {
    let Some(due) = due_timer_limit(state, at) else {
        return Ok(false);
    };
    let previous = active(state).unwrap().clone();
    close(state, due);
    state.meta.resume_stack.clear();
    for incident in state.interruptions.iter_mut().filter(|i| i.end.is_none()) {
        incident.end = Some(due.max(incident.start));
    }
    let closed = state.segments.iter().find(|s| s.id == previous.id).unwrap();
    state.audit.push(Arc::new(Audit {
        id: id(),
        sequence: state.audit.len() as u64 + 1,
        at,
        kind: "task_auto_stopped".into(),
        reason: format!(
            "Stopped {} at its {}; task remains open",
            previous.activity.title,
            if state
                .tasks
                .iter()
                .any(|t| Some(&t.id) == previous.activity.task_id.as_ref()
                    && t.timer_mode == TimerMode::Planned)
            {
                "planned finish"
            } else {
                "agreed deadline"
            }
        ),
        before: serde_json::to_string(&previous)?,
        after: serde_json::to_string(closed)?,
    }));
    Ok(true)
}
fn start(
    state: &mut Workspace,
    mut activity: Activity,
    at: i64,
    interruption_id: Option<String>,
) -> AppResult<()> {
    validate_activity(state, &mut activity)?;
    validate_start_time(state, &activity, at)?;
    close(state, at);
    if let Some(task_id) = &activity.task_id {
        state.meta.paused_task_ids.retain(|id| id != task_id);
    }
    if let Some(task) = state
        .tasks
        .iter_mut()
        .find(|t| Some(&t.id) == activity.task_id.as_ref())
    {
        if task.auto_start_at.take().is_some() || task.later {
            task.later = false;
            task.version += 1;
        }
    }
    state.segments.push(Arc::new(Segment {
        id: id(),
        activity,
        start: at,
        end: None,
        timezone: state.meta.calendar.timezone.clone(),
        interruption_id,
        status: "confirmed".into(),
        source: "timer".into(),
        supersedes: None,
        superseded: false,
    }));
    state.meta.heartbeat = at;
    Ok(())
}
fn focus_activity(task: &Task) -> Activity {
    Activity {
        task_id: Some(task.id.clone()),
        project_id: Some(task.project_id.clone()),
        title: task.title.clone(),
        category: "focus".into(),
        notes: String::new(),
        manual_stop: None,
    }
}
pub(crate) fn begin_auto_start(state: &mut Workspace, task: &Task, at: i64) -> AppResult<()> {
    if active(state).is_some() {
        return Err(AppError::new("validation", "Another activity is running"));
    }
    state.meta.resume_stack.clear();
    start(state, focus_activity(task), at, None)
}
fn validate_interval(
    state: &Workspace,
    start: i64,
    end: i64,
    now: i64,
    exclude: Option<&str>,
) -> AppResult<()> {
    if start >= end || end > now + 1000 {
        return Err(AppError::new(
            "validation",
            "Use a positive interval ending in the past",
        ));
    }
    if let Some(record) = state.segments.iter().find(|s| {
        !s.superseded
            && Some(s.id.as_str()) != exclude
            && start < s.end.unwrap_or(now)
            && end > s.start
    }) {
        let message = if record.end.is_none() {
            "This overlaps an open timer session. Stop or resolve the timer, then review the time again."
        } else {
            "This overlaps recorded work. Review or split the existing interval."
        };
        return Err(AppError::new("overlap", message));
    }
    Ok(())
}
fn split_overlaps(state: &mut Workspace, start: i64, end: i64, at: i64) {
    let mut additions = vec![];
    let mut replaced = vec![];
    for s in state
        .segments
        .iter_mut()
        .filter(|s| !s.superseded && s.end.is_some())
    {
        let old_end = s.end.unwrap_or(at);
        if start >= old_end || end <= s.start || old_end <= s.start {
            continue;
        }
        let s = Arc::make_mut(s);
        s.superseded = true;
        replaced.push(s.id.clone());
        for (a, b) in [(s.start, start.min(old_end)), (end.max(s.start), old_end)] {
            if b > a {
                let mut part = s.clone();
                part.id = id();
                part.start = a;
                part.end = Some(b);
                part.supersedes = Some(s.id.clone());
                part.superseded = false;
                additions.push(Arc::new(part));
            }
        }
    }
    state.segments.extend(additions);
    for allocation in &mut state.allocations {
        if allocation
            .segment_ids
            .iter()
            .any(|id| replaced.contains(id))
        {
            if allocation.state != "submitting" {
                allocation.state = "review_required".into();
            }
            allocation.error = Some(
                "Source work was superseded. Reconcile before replacing exported work.".into(),
            );
        }
    }
}

// A previous manual entry can split one timer into several adjacent records.
// Only shorten the exact, uninterrupted run reviewed in the task dialog.
fn trim_task_time(
    state: &mut Workspace,
    task_id: &str,
    start: i64,
    recorded_end: i64,
    end: i64,
    at: i64,
) -> AppResult<()> {
    if end <= start || end >= recorded_end || recorded_end > at {
        return Err(AppError::new(
            "validation",
            "Choose an earlier end within the recorded session.",
        ));
    }
    let mut records: Vec<_> = state
        .segments
        .iter()
        .filter(|s| {
            !s.superseded
                && s.start < recorded_end
                && s.end.is_none_or(|until| until > start && until > s.start)
        })
        .collect();
    records.sort_unstable_by_key(|s| s.start);
    let mut cursor = start;
    for record in records {
        if record.start != cursor
            || record.activity.task_id.as_deref() != Some(task_id)
            || record.activity.category != "focus"
            || record.interruption_id.is_some()
            || !matches!(record.status.as_str(), "confirmed" | "approximate")
        {
            return Err(AppError::new(
                "validation",
                "Choose one continuous recording of this task.",
            ));
        }
        cursor = record.end.ok_or_else(|| {
            AppError::new("validation", "Pause the timer before correcting its end.")
        })?;
    }
    if cursor != recorded_end {
        return Err(AppError::new(
            "validation",
            "Review the recorded time again.",
        ));
    }
    split_overlaps(state, end, recorded_end, at);
    Ok(())
}
fn label(action: &Action) -> (String, String) {
    // Keep the legacy command compatible, but name the recorded action for both policies.
    if matches!(action, Action::StopAtDeadline) {
        return (
            "stop_at_timer_limit".into(),
            "Stopped the timer at its selected limit".into(),
        );
    }
    let kind = serde_json::to_value(action)
        .ok()
        .and_then(|v| v.get("kind").and_then(|v| v.as_str()).map(str::to_string))
        .unwrap_or_default();
    let reason = match action {
        Action::EditTask { reason, .. }
        | Action::UpdateTask { reason, .. }
        | Action::Manual { reason, .. }
        | Action::CorrectSegment { reason, .. }
        | Action::ApplyPlan { reason, .. }
        | Action::ApplyTimeline { reason, .. }
        | Action::SaveEvent { reason, .. }
        | Action::EditInterruption { reason, .. }
        | Action::Reconcile { reason, .. }
        | Action::Interrupt { reason, .. } => reason.clone(),
        Action::SaveProject { reason, .. } => reason.clone(),
        Action::TrimTaskTime { .. } => "Corrected a missed pause".into(),
        Action::SetTaskLater { later, .. } => if *later {
            "Moved to Later"
        } else {
            "Moved to Unscheduled"
        }
        .into(),
        _ => kind.replace('_', " "),
    };
    (kind, reason)
}
fn keep_elapsed_reservations(
    state: &Workspace,
    proposed: &mut Preview,
    edited_id: Option<&str>,
    at: i64,
) {
    // Reviews only calculate future capacity. The accepted plan also carries elapsed bookings.
    let cutoff = proposed.anchor.min(at);
    let mut blocks: Vec<_> = state
        .meta
        .plan
        .iter()
        .filter(|b| b.end <= cutoff && Some(b.id.as_str()) != edited_id)
        .cloned()
        .collect();
    blocks.append(&mut proposed.blocks);
    blocks.sort_by_key(|b| b.start);
    proposed.blocks = blocks;
}
fn update_work_dates(state: &mut Workspace, proposed: &[Block], anchor: i64, at: i64) {
    let running = active(state).and_then(|s| s.activity.task_id.clone());
    for task in state.tasks.iter_mut().filter(|t| t.plannable()) {
        let previous: Vec<_> = state
            .meta
            .plan
            .iter()
            .filter(|b| b.task_id == task.id)
            .collect();
        let next: Vec<_> = proposed.iter().filter(|b| b.task_id == task.id).collect();
        if previous == next
            || (!next.is_empty()
                && previous
                    .into_iter()
                    .filter(|b| b.end > anchor)
                    .eq(next.iter().copied().filter(|b| b.end > anchor)))
        {
            continue;
        }
        if let Some(start) = next.iter().filter(|b| b.end > at).map(|b| b.start).min() {
            if task.auto_start
                && !state.meta.paused_task_ids.contains(&task.id)
                && running.as_deref() != Some(&task.id)
                && (task.auto_start_at.is_some()
                    || (task.planned_start != Some(start) && start > at))
            {
                task.auto_start_at = Some(start.max(at));
            }
            if task.planned_start != Some(start) || task.later {
                task.later = false;
                task.planned_start = Some(start);
                task.version += 1;
            }
        } else {
            task.auto_start_at = None;
        }
    }
}
fn extend_deadlines(
    state: &mut Workspace,
    proposed: &Preview,
    selected: &[String],
) -> AppResult<()> {
    let mut applied = std::collections::HashSet::new();
    for task_id in selected {
        if !applied.insert(task_id) {
            continue;
        }
        let option = proposed
            .deadline_options
            .iter()
            .find(|o| &o.task_id == task_id)
            .ok_or_else(|| {
                AppError::new(
                    "validation",
                    "Only the reviewed deadline extensions can be applied",
                )
            })?;
        let task = state
            .tasks
            .iter_mut()
            .find(|t| &t.id == task_id)
            .ok_or_else(|| AppError::new("validation", "Task no longer exists"))?;
        task.deadline = Some(option.after);
        task.warn_if_overdue = true;
        task.version += 1;
    }
    Ok(())
}
pub fn apply(state: &mut Workspace, action: Action, at: i64) -> AppResult<Option<Preview>> {
    let (kind, reason) = label(&action);
    let changed_tasks: Vec<String> = match &action {
        Action::UndoTaskMove { task_id, .. } => vec![task_id.clone()],
        Action::ApplyPlan { .. } | Action::ApplyTimeline { .. } => {
            state.tasks.iter().map(|t| t.id.clone()).collect()
        }
        _ => vec![],
    };
    let before = match &action {
        Action::ApplyPlan { .. } | Action::ApplyTimeline { .. } | Action::UndoTaskMove { .. } => {
            serde_json::to_string(&timeline::snapshot(state, &changed_tasks))?
        }
        Action::SaveCalendar { .. } => serde_json::to_string(&state.meta.calendar)?,
        Action::SaveProject { .. } => serde_json::to_string(
            &serde_json::json!({"projects": state.projects, "plan": state.meta.plan, "tasks": state.tasks}),
        )?,
        Action::SaveEvent { .. } => serde_json::to_string(&state.events)?,
        Action::EditInterruption { .. } => serde_json::to_string(&state.interruptions)?,
        Action::SetTaskLater { task_id, .. } => {
            let task = state
                .tasks
                .iter()
                .find(|t| &t.id == task_id)
                .ok_or_else(|| AppError::new("validation", "Task not found"))?;
            if task.deleted_at.is_some()
                || task.settled_at.is_some()
                || task.status == "done"
                || !crate::projects::available(state, &task.project_id)
                || task.planned_start.is_some()
                || state
                    .meta
                    .plan
                    .iter()
                    .any(|b| &b.task_id == task_id && b.end > at)
                || active(state).is_some_and(|s| s.activity.task_id.as_ref() == Some(task_id))
            {
                return Err(AppError::new(
                    "validation",
                    "Choose an unscheduled task with no running timer.",
                ));
            }
            serde_json::to_string(&Action::SetTaskLater {
                task_id: task_id.clone(),
                later: task.later,
            })?
        }
        Action::PauseTask { .. } => serde_json::to_string(&active(state))?,
        Action::ResumeTask { .. } => serde_json::to_string(&state.meta.paused_task_ids)?,
        _ => serde_json::to_string(&state.meta.plan)?,
    };
    let action_detail = serde_json::to_string(&action)?;
    if state.meta.recovery_required
        && !matches!(
            action,
            Action::ResolveGap { .. } | Action::SaveReport { .. } | Action::SaveCalendar { .. }
        )
    {
        return Err(AppError::new(
            "recovery_required",
            "Review the timer gap before recording more work",
        ));
    }
    match action {
        Action::EditInterruption {
            id,
            reason,
            requester,
            estimated_seconds,
        } => {
            text(&reason, "Interruption reason")?;
            if estimated_seconds <= 0 {
                return Err(AppError::new(
                    "validation",
                    "Use a positive interruption estimate",
                ));
            }
            let incident = state
                .interruptions
                .iter_mut()
                .find(|i| i.id == id)
                .ok_or_else(|| AppError::new("validation", "Interruption not found"))?;
            incident.reason = reason;
            incident.requester = requester;
            incident.estimated_seconds = estimated_seconds;
        }
        Action::ImportTask {
            project_id,
            title,
            estimate_seconds,
            external,
        } => {
            text(&title, "Imported title")?;
            if !crate::projects::available(state, &project_id) || estimate_seconds <= 0 {
                return Err(AppError::new(
                    "validation",
                    "Choose a project and a positive effort estimate",
                ));
            }
            let external = validate_task_link(state, external, at)?;
            state.tasks.push(Task {
                id: id(),
                project_id,
                title,
                description: String::new(),
                original_seconds: estimate_seconds,
                estimate_seconds,
                estimate_at: at,
                low_seconds: None,
                high_seconds: None,
                original_deadline: None,
                deadline: None,
                warn_if_overdue: false,
                timer_mode: TimerMode::Manual,
                auto_start: false,
                auto_start_at: None,
                planned_start: None,
                created_at: at,
                settled_at: None,
                deleted_at: None,
                priority: "normal".into(),
                status: "open".into(),
                order: state.tasks.len() as i64,
                version: 0,
                external: Some(external),
                zoho_create: None,
                later: false,
            });
        }
        Action::SaveEvent {
            id: event_id,
            title,
            start,
            end,
            archived,
            reason,
        } => {
            text(&title, "Event title")?;
            text(&reason, "Schedule reason")?;
            if end <= start {
                return Err(AppError::new(
                    "validation",
                    "Event end must follow its start",
                ));
            }
            if let Some(id) = event_id {
                let event = state
                    .events
                    .iter_mut()
                    .find(|e| e.id == id)
                    .ok_or_else(|| AppError::new("validation", "Fixed event not found"))?;
                *event = CalendarEvent {
                    id,
                    title,
                    start,
                    end,
                    archived,
                };
            } else {
                state.events.push(CalendarEvent {
                    id: id(),
                    title,
                    start,
                    end,
                    archived,
                });
            }
        }
        Action::CreateProject { name, color } => {
            text(&name, "Project name")?;
            if color.len() != 7
                || !color.starts_with('#')
                || !color[1..].chars().all(|c| c.is_ascii_hexdigit())
            {
                return Err(AppError::new("validation", "Use a hex project color"));
            }
            state.projects.push(Project {
                id: id(),
                name,
                color,
                archived: false,
                hours: None,
                last_archived_at: None,
            });
        }
        Action::SaveProject {
            project,
            replan,
            reason,
            anchor,
        } => {
            crate::projects::save(state, &project, replan, &reason, anchor, at)?;
        }
        Action::CreateTask {
            extend_hours,
            auto_start,
            project_id,
            title,
            description,
            estimate_seconds,
            deadline,
            warn_if_overdue,
            priority,
            timer_mode,
            planned_start,
            external,
        } => {
            text(&title, "Task title")?;
            let external = external
                .map(|link| validate_task_link(state, link, at))
                .transpose()?;
            let description = task_description(description.unwrap_or_default())?;
            let timer_mode = timer_mode.unwrap_or_default();
            validate_timer_mode(&timer_mode, deadline, at, "open")?;
            validate_priority(&priority)?;
            let auto_start = auto_start.unwrap_or(false);
            if auto_start && planned_start.is_none() {
                return Err(AppError::new(
                    "validation",
                    "Auto-start needs a scheduled start",
                ));
            }
            if estimate_seconds <= 0
                || estimate_seconds > 31_536_000
                || !crate::projects::available(state, &project_id)
            {
                return Err(AppError::new(
                    "validation",
                    "Choose a project and a positive effort estimate",
                ));
            }
            state.tasks.push(Task {
                id: id(),
                project_id,
                title,
                description,
                original_seconds: estimate_seconds,
                estimate_seconds,
                estimate_at: at,
                low_seconds: None,
                high_seconds: None,
                original_deadline: deadline,
                deadline,
                warn_if_overdue: deadline.is_some() && warn_if_overdue.unwrap_or(false),
                timer_mode,
                auto_start,
                auto_start_at: None,
                planned_start,
                created_at: at,
                settled_at: None,
                deleted_at: None,
                priority,
                status: "open".into(),
                order: state.tasks.len() as i64,
                version: 0,
                external,
                zoho_create: None,
                later: false,
            });
            if let Some(start) = planned_start {
                let task_id = state.tasks.last().unwrap().id.clone();
                task_planning::reserve_with_hours(
                    state,
                    &task_id,
                    start,
                    at,
                    extend_hours.unwrap_or(false),
                )?;
            }
        }
        Action::EditTask {
            auto_start,
            id,
            title,
            description,
            estimate_seconds,
            low_seconds,
            high_seconds,
            deadline,
            warn_if_overdue,
            status,
            reason,
            timer_mode,
            priority,
            schedule,
        } => {
            text(&title, "Task title")?;
            let description = description.map(task_description).transpose()?;
            text(&reason, "Change reason")?;
            if estimate_seconds < 0
                || low_seconds.is_some_and(|s| s < 0 || s > estimate_seconds)
                || high_seconds.is_some_and(|s| s < estimate_seconds)
                || !["open", "in_progress", "blocked", "done"].contains(&status.as_str())
            {
                return Err(AppError::new(
                    "validation",
                    "Invalid estimate range or status",
                ));
            }
            let current = state
                .tasks
                .iter()
                .find(|t| t.id == id && t.deleted_at.is_none())
                .ok_or_else(|| AppError::new("validation", "Task not found"))?;
            let old_remaining = planner::remaining(current, &state.segments, at);
            let enable_auto_start = auto_start == Some(true) && !current.auto_start;
            let timer_mode = timer_mode.unwrap_or_else(|| current.timer_mode.clone());
            validate_timer_mode(&timer_mode, deadline, at, &status)?;
            let old = serde_json::to_string(current)?;
            let task = state.tasks.iter_mut().find(|t| t.id == id).unwrap();
            task.title = title;
            if let Some(description) = description {
                task.description = description;
            }
            task.status = status;
            task.settled_at = if task.status == "done" {
                Some(task.settled_at.unwrap_or(at))
            } else {
                None
            };
            if let Some(priority) = priority {
                validate_priority(&priority)?;
                task.priority = priority;
            }
            if let Some(schedule) = &schedule {
                task.planned_start = match schedule {
                    TaskSchedule::Backlog => None,
                    TaskSchedule::Start { at, .. } => {
                        task.later = false;
                        Some(*at)
                    }
                };
            }
            task.warn_if_overdue = deadline.is_some()
                && warn_if_overdue.unwrap_or(task.deadline == deadline && task.warn_if_overdue);
            task.deadline = deadline;
            task.timer_mode = timer_mode;
            if let Some(enabled) = auto_start {
                task.auto_start = enabled;
            }
            if !task.auto_start || !task.plannable() {
                task.auto_start_at = None;
            }
            if task.auto_start && task.plannable() && task.planned_start.is_none() {
                return Err(AppError::new(
                    "validation",
                    "Auto-start needs a scheduled start",
                ));
            }
            task.original_deadline = task.original_deadline.or(deadline);
            task.version += 1;
            if old_remaining != estimate_seconds
                || task.low_seconds != low_seconds
                || task.high_seconds != high_seconds
            {
                task.estimate_seconds = estimate_seconds;
                task.estimate_at = at;
                task.low_seconds = low_seconds;
                task.high_seconds = high_seconds;
            }
            if !state.tasks.iter().find(|t| t.id == id).unwrap().plannable() {
                deactivate_task(state, &id, at);
            } else if let Some(schedule) = schedule {
                if state
                    .meta
                    .plan
                    .iter()
                    .any(|b| b.task_id == id && b.pinned && b.end > at)
                {
                    return Err(AppError::new(
                        "schedule_conflict",
                        "Unpin this task before changing its planned start",
                    ));
                }
                match schedule {
                    TaskSchedule::Backlog => {
                        state.meta.plan.retain(|b| b.task_id != id || b.end <= at)
                    }
                    TaskSchedule::Start {
                        at: start,
                        extend_hours,
                    } => task_planning::reserve_with_hours(
                        state,
                        &id,
                        start,
                        at,
                        extend_hours.unwrap_or(false),
                    )?,
                }
            }
            if enable_auto_start {
                crate::auto_start::arm(state, &id, at);
            }
            state.audit.push(Arc::new(Audit {
                id: crate::model::id(),
                sequence: state.audit.len() as u64 + 1,
                at,
                kind: "task_revision".into(),
                reason,
                before: old,
                after: serde_json::to_string(state.tasks.iter().find(|t| t.id == id).unwrap())?,
            }));
        }
        Action::SetTaskLater { task_id, later } => {
            let task = state.tasks.iter_mut().find(|t| t.id == task_id).unwrap();
            task.later = later;
            task.version += 1;
        }
        Action::UpdateTask {
            id: task_id,
            status,
            priority,
            deleted,
            reason,
        } => {
            text(&reason, "Task change reason")?;
            if status
                .as_ref()
                .is_some_and(|s| !["open", "in_progress", "blocked", "done"].contains(&s.as_str()))
            {
                return Err(AppError::new("validation", "Choose a valid task status"));
            }
            if let Some(value) = &priority {
                validate_priority(value)?;
            }
            let task = state
                .tasks
                .iter_mut()
                .find(|t| t.id == task_id)
                .ok_or_else(|| AppError::new("validation", "Task not found"))?;
            if task.deleted_at.is_some() && deleted != Some(false) {
                return Err(AppError::new("validation", "This task has been deleted"));
            }
            if deleted == Some(true) && task.zoho_create.is_some() {
                return Err(AppError::new(
                    "review_required",
                    "Review the pending Zoho ticket before deleting this task.",
                ));
            }
            let before = serde_json::to_string(task)?;
            if let Some(status) = status {
                task.settled_at = if status == "done" {
                    Some(task.settled_at.unwrap_or(at))
                } else {
                    None
                };
                task.status = status;
            }
            if let Some(priority) = priority {
                task.priority = priority;
            }
            if let Some(deleted) = deleted {
                task.deleted_at = if deleted { Some(at) } else { None };
            }
            task.version += 1;
            let deactivate = !task.plannable();
            if deactivate {
                deactivate_task(state, &task_id, at);
            }
            let after =
                serde_json::to_string(state.tasks.iter().find(|t| t.id == task_id).unwrap())?;
            state.audit.push(Arc::new(Audit {
                id: id(),
                sequence: state.audit.len() as u64 + 1,
                at,
                kind: "task_revision".into(),
                reason,
                before,
                after,
            }));
        }
        Action::Start { mut activity } => {
            activity.manual_stop = None;
            validate_activity(state, &mut activity)?;
            validate_start_time(state, &activity, at)?;
            // A repeated start is not a switch. Preserve the running interval,
            // its start instant and history, even with a fresh operation ID.
            if active(state).is_some_and(|segment| {
                segment.interruption_id.is_none() && segment.activity == activity
            }) {
                return Ok(None);
            }
            state.meta.resume_stack.clear();
            for incident in state.interruptions.iter_mut().filter(|i| i.end.is_none()) {
                incident.end = Some(at);
            }
            start(state, activity, at, None)?;
        }
        Action::PauseTask { segment_id } => pause_task(state, &segment_id, at)?,
        Action::ResumeTask { task_id } => {
            if active(state).is_some() {
                return Err(AppError::new(
                    "validation",
                    "Stop the running activity before resuming this task",
                ));
            }
            let task = state
                .tasks
                .iter()
                .find(|task| task.id == task_id && state.meta.paused_task_ids.contains(&task.id))
                .ok_or_else(|| AppError::new("validation", "This task is no longer paused"))?;
            start(state, focus_activity(task), at, None)?;
        }
        Action::ResumeTaskManually { task_id } => {
            if active(state).is_some() {
                return Err(AppError::new(
                    "validation",
                    "Pause or stop the running activity first",
                ));
            }
            let task = state
                .tasks
                .iter()
                .find(|task| task.id == task_id && task.plannable())
                .ok_or_else(|| AppError::new("validation", "Choose an unfinished task"))?;
            let mut activity = focus_activity(task);
            if task.timer_mode != TimerMode::Planned
                || activity_timer_limit(state, &activity).is_some_and(|end| end > at)
            {
                return Err(AppError::new("validation", "Use this task's regular timer"));
            }
            let recorded = crate::task_time::closed_totals(state, at);
            if !state.meta.paused_task_ids.contains(&task_id)
                && !recorded
                    .get(&task_id)
                    .is_some_and(|time| time.confirmed_millis > 0 || time.approximate_millis > 0)
            {
                return Err(AppError::new(
                    "validation",
                    "Schedule a planned finish before starting new work",
                ));
            }
            activity.manual_stop = Some(true);
            start(state, activity, at, None)?;
        }
        Action::StartBreak { id: break_id } => {
            let entry = state
                .breaks
                .iter()
                .find(|b| b.id == break_id && !b.archived)
                .ok_or_else(|| AppError::new("validation", "Choose an existing planned break"))?
                .clone();
            let previous = active(state).cloned();
            if previous
                .as_ref()
                .is_some_and(|s| s.activity.category == "break")
            {
                return Err(AppError::new(
                    "validation",
                    "Finish the current break before starting another",
                ));
            }
            if let Some(previous) = previous {
                if validate_start_time(state, &previous.activity, at).is_ok() {
                    state.meta.resume_stack.push(previous.activity.clone());
                }
                let boundary =
                    activity_timer_limit(state, &previous.activity).map_or(at, |end| end.min(at));
                close(state, boundary);
            }
            start(
                state,
                Activity {
                    task_id: None,
                    project_id: None,
                    title: entry.title,
                    category: "break".into(),
                    notes: format!("Planned break {}", entry.id),
                    manual_stop: None,
                },
                at,
                None,
            )?;
            state.meta.paused_break_ids.retain(|id| id != &break_id);
        }
        Action::PauseBreak { id: break_id } => {
            if !active(state).is_some_and(|segment| {
                segment.activity.category == "break"
                    && segment.activity.notes.strip_prefix("Planned break ")
                        == Some(break_id.as_str())
            }) || !state
                .breaks
                .iter()
                .any(|entry| entry.id == break_id && !entry.archived)
            {
                return Err(AppError::new(
                    "validation",
                    "This planned break is no longer running",
                ));
            }
            stop(state, at);
            state.meta.paused_break_ids.push(break_id);
        }
        Action::EndPausedBreak { id: break_id } => {
            if !state.meta.paused_break_ids.contains(&break_id) {
                return Err(AppError::new(
                    "validation",
                    "This break is no longer paused",
                ));
            }
            state.meta.paused_break_ids.retain(|id| id != &break_id);
        }
        Action::Interrupt {
            title,
            category,
            reason,
            requester,
            estimated_seconds,
            task_id,
        } => {
            text(&title, "Interruption title")?;
            if estimated_seconds <= 0 {
                return Err(AppError::new("validation", "Estimate must be positive"));
            }
            let previous = active(state).cloned();
            if let Some(s) = &previous {
                state.meta.resume_stack.push(s.activity.clone());
            }
            let incident = id();
            state.interruptions.push(Interruption {
                id: incident.clone(),
                title: title.clone(),
                reason,
                requester,
                estimated_seconds,
                start: at,
                end: None,
                displaced_task_id: previous.as_ref().and_then(|s| s.activity.task_id.clone()),
                parent_id: previous.as_ref().and_then(|s| s.interruption_id.clone()),
            });
            start(
                state,
                Activity {
                    task_id,
                    project_id: None,
                    title,
                    category,
                    notes: String::new(),
                    manual_stop: None,
                },
                at,
                Some(incident),
            )?;
        }
        Action::Finish { resume, recovery } => {
            let previous = active(state)
                .cloned()
                .ok_or_else(|| AppError::new("validation", "No active activity"))?;
            close(state, at);
            if let Some(incident) = state
                .interruptions
                .iter_mut()
                .find(|i| Some(&i.id) == previous.interruption_id.as_ref())
            {
                incident.end = Some(at);
            }
            if recovery {
                start(
                    state,
                    Activity {
                        task_id: None,
                        project_id: None,
                        title: "Regaining context".into(),
                        category: "recovery".into(),
                        notes: String::new(),
                        manual_stop: None,
                    },
                    at,
                    previous.interruption_id,
                )?;
            } else if resume {
                if let Some(activity) = state
                    .meta
                    .resume_stack
                    .pop()
                    .filter(|a| validate_start_time(state, a, at).is_ok())
                {
                    let parent = state
                        .interruptions
                        .iter()
                        .rev()
                        .find(|i| i.end.is_none())
                        .map(|i| i.id.clone());
                    start(state, activity, at, parent)?;
                } else {
                    state.meta.resume_stack.clear();
                    for incident in state.interruptions.iter_mut().filter(|i| i.end.is_none()) {
                        incident.end = Some(at);
                    }
                }
            } else {
                state.meta.resume_stack.clear();
                for i in state.interruptions.iter_mut().filter(|i| i.end.is_none()) {
                    i.end = Some(at);
                }
            }
        }
        Action::Stop => stop(state, at),
        Action::StopAtDeadline => {
            if !stop_at_timer_limit(state, at)? {
                return Ok(None);
            }
        }
        Action::ResolveGap { mode } => {
            if !["continue", "stop", "split"].contains(&mode.as_str()) {
                return Err(AppError::new("validation", "Choose a gap resolution"));
            }
            let previous = active(state).cloned();
            if mode != "continue" {
                let boundary = previous
                    .as_ref()
                    .and_then(|s| activity_timer_limit(state, &s.activity))
                    .map_or(state.meta.heartbeat, |due| due.min(state.meta.heartbeat));
                close(state, boundary);
                if mode == "split" {
                    if let Some(s) = previous {
                        if validate_start_time(state, &s.activity, at).is_ok() {
                            start(state, s.activity, at, s.interruption_id)?;
                        } else {
                            state.meta.resume_stack.clear();
                        }
                    }
                } else {
                    state.meta.resume_stack.clear();
                }
            }
            state.meta.recovery_required = false;
            state.meta.heartbeat = at;
            stop_at_timer_limit(state, at)?;
        }
        Action::Manual {
            mut activity,
            start: from,
            end,
            approximate,
            replace_overlaps,
            reason,
        } => {
            text(&reason, "Correction reason")?;
            validate_activity(state, &mut activity)?;
            if replace_overlaps {
                split_overlaps(state, from, end, at);
            }
            validate_interval(state, from, end, at, None)?;
            state.segments.push(Arc::new(Segment {
                id: id(),
                activity,
                start: from,
                end: Some(end),
                timezone: state.meta.calendar.timezone.clone(),
                interruption_id: None,
                status: if approximate {
                    "approximate"
                } else {
                    "confirmed"
                }
                .into(),
                source: "manual".into(),
                supersedes: None,
                superseded: false,
            }));
        }
        Action::TrimTaskTime {
            task_id,
            start,
            recorded_end,
            end,
        } => trim_task_time(state, &task_id, start, recorded_end, end, at)?,
        Action::CorrectSegment {
            id: old_id,
            mut activity,
            start: from,
            end,
            approximate,
            reason,
        } => {
            text(&reason, "Correction reason")?;
            validate_activity(state, &mut activity)?;
            validate_interval(state, from, end, at, Some(&old_id))?;
            let old = state
                .segments
                .iter_mut()
                .find(|s| s.id == old_id && !s.superseded && s.end.is_some())
                .ok_or_else(|| AppError::new("validation", "Closed segment not found"))?;
            let old = Arc::make_mut(old);
            old.superseded = true;
            let mut segment = old.clone();
            segment.id = id();
            segment.activity = activity;
            segment.start = from;
            segment.end = Some(end);
            segment.superseded = false;
            segment.supersedes = Some(old_id.clone());
            segment.status = if approximate {
                "approximate"
            } else {
                "confirmed"
            }
            .into();
            state.segments.push(Arc::new(segment));
            for allocation in state
                .allocations
                .iter_mut()
                .filter(|a| a.segment_ids.contains(&old_id))
            {
                if allocation.state != "submitting" {
                    allocation.state = "review_required".into();
                }
                allocation.error = Some(
                    "Source work was corrected. Reconcile any remote log before replacement."
                        .into(),
                );
            }
        }
        Action::SaveCalendar { mut calendar } => {
            planner::zone(&calendar)?;
            if calendar.start_minute >= calendar.end_minute
                || calendar.end_minute > 1440
                || (calendar.break_end != calendar.break_start
                    && (calendar.break_start < calendar.start_minute
                        || calendar.break_end > calendar.end_minute
                        || calendar.break_start > calendar.break_end))
                || calendar.workdays.iter().any(|d| *d < 1 || *d > 7)
            {
                return Err(AppError::new(
                    "validation",
                    "Working hours and breaks must be in order",
                ));
            }
            for date in &calendar.holidays {
                planner::day_bounds(date, &calendar)?;
            }
            calendar.version = state.meta.calendar.version + 1;
            calendar.accepted = true;
            state.meta.calendar = calendar;
        }
        Action::ApplyPlan {
            blocks,
            anchor,
            reason,
            extend_deadlines: selected_deadlines,
        } => {
            text(&reason, "Schedule reason")?;
            let mut proposed = planner::preview(state, anchor, &blocks, &reason)?;
            if !proposed.conflicts.is_empty() {
                return Err(AppError::new(
                    "schedule_conflict",
                    proposed.conflicts.join(". "),
                ));
            }
            extend_deadlines(
                state,
                &proposed,
                selected_deadlines.as_deref().unwrap_or(&[]),
            )?;
            keep_elapsed_reservations(state, &mut proposed, None, at);
            update_work_dates(state, &proposed.blocks, anchor, at);
            state.meta.plan = proposed.blocks;
            state.breaks = proposed.breaks;
            if state.meta.baseline.is_empty() {
                state.meta.baseline_blocks = state.meta.plan.clone();
                state.meta.baseline = proposed.forecasts;
                state.meta.baseline_calendar = Some(state.meta.calendar.clone());
                crate::projects::remember_baseline(state);
            }
        }
        Action::ApplyTimeline {
            edit,
            anchor,
            extend_deadlines: selected_deadlines,
            reason,
        } => {
            text(&reason, "Schedule reason")?;
            timeline::validate_time(state, at, &edit)?;
            // A live timer keeps counting during review. Reserve only what is
            // still left when the user confirms the move.
            let pause = timeline::moving_session(state, &edit).map(|s| s.id.clone());
            let anchor = if pause.is_some() { at } else { anchor };
            let mut proposed = timeline::preview(state, anchor, &edit)?;
            if let TimelineEdit::MoveRemaining { remainder_id, .. } = &edit {
                let break_id = format!("break-{remainder_id}");
                let slot = proposed
                    .blocks
                    .iter()
                    .find(|b| &b.id == remainder_id)
                    .map(|b| b.start)
                    .or_else(|| {
                        proposed
                            .breaks
                            .iter()
                            .find(|b| b.id == break_id)
                            .map(|b| b.start)
                    });
                if slot.is_none_or(|start| start < at) {
                    return Err(AppError::new(
                        "validation",
                        "The reviewed slot has passed. Choose a future time.",
                    ));
                }
            }
            if !proposed.conflicts.is_empty() {
                return Err(AppError::new(
                    "schedule_conflict",
                    proposed.conflicts.join(". "),
                ));
            }
            if let Some(segment_id) = pause {
                pause_task(state, &segment_id, at)?;
            }
            for task in &proposed.task_changes {
                if let Some(current) = state.tasks.iter_mut().find(|t| t.id == task.id) {
                    *current = task.clone();
                }
            }
            extend_deadlines(state, &proposed, &selected_deadlines)?;
            match &edit {
                TimelineEdit::Break { .. } => {
                    keep_elapsed_reservations(state, &mut proposed, None, at)
                }
                TimelineEdit::TaskTime { original, .. } => {
                    keep_elapsed_reservations(state, &mut proposed, Some(&original.id), at)
                }
                TimelineEdit::TaskSchedule { .. } | TimelineEdit::MoveRemaining { .. } => {}
            }
            update_work_dates(state, &proposed.blocks, anchor, at);
            state.meta.plan = proposed.blocks;
            state.breaks = proposed.breaks;
            if state.meta.baseline.is_empty() {
                state.meta.baseline_blocks = state.meta.plan.clone();
                state.meta.baseline = proposed.forecasts;
                state.meta.baseline_calendar = Some(state.meta.calendar.clone());
                crate::projects::remember_baseline(state);
            }
        }
        Action::UndoTaskMove {
            task_id,
            source_day,
        } => {
            timeline::undo_task_move(state, &task_id, &source_day, at)?;
        }
        Action::UndoPlan { audit_id } => {
            let old = state
                .audit
                .iter()
                .find(|a| {
                    a.id == audit_id && ["apply_plan", "apply_timeline"].contains(&a.kind.as_str())
                })
                .ok_or_else(|| AppError::new("validation", "Schedule revision not found"))?;
            if let Ok(snapshot) = serde_json::from_str::<TimelineSnapshot>(&old.before) {
                let after: TimelineSnapshot = serde_json::from_str(&old.after)?;
                if after.version != state.meta.version {
                    return Err(AppError::new("stale_version", "This plan changed again. Review a new change instead of undoing over newer work."));
                }
                state.meta.plan = snapshot.plan;
                state.breaks = snapshot.breaks;
                for mut previous in snapshot.tasks {
                    if let Some(task) = state.tasks.iter_mut().find(|t| t.id == previous.id) {
                        previous.version = task.version + 1;
                        *task = previous;
                    }
                }
            } else {
                state.meta.plan = serde_json::from_str(&old.before)?;
            }
        }
        Action::SaveReport { mut report } => {
            report.id = id();
            state.reports.push(Arc::new(report));
        }
        Action::Demo => {
            if !state.tasks.is_empty() || !state.segments.is_empty() {
                return Err(AppError::new(
                    "validation",
                    "Examples can only be loaded into an empty workspace",
                ));
            }
            demo(state, at)?;
        }
        Action::RetireConnection { id } => {
            if state.tasks.iter().any(|task| {
                task.zoho_create
                    .as_ref()
                    .is_some_and(|pending| pending.connection_id == id)
            }) {
                return Err(AppError::new(
                    "review_required",
                    "Review the pending Zoho ticket before disconnecting this project.",
                ));
            }
            let c = state
                .connections
                .iter_mut()
                .find(|c| c.id == id)
                .ok_or_else(|| AppError::new("validation", "Connection not found"))?;
            c.retired = true;
        }
        Action::PrepareExport {
            connection_id,
            segment_ids,
            target,
            general,
            date,
            billing,
            notes,
        } => {
            prepare_allocation(
                state,
                ExportDraft {
                    source_task_id: None,
                    connection_id,
                    segment_ids,
                    target,
                    general,
                    date,
                    billing,
                    notes,
                },
                None,
            )?;
        }
        Action::Reconcile {
            id,
            zoho_id,
            confirmed_absent,
            reason,
        } => {
            text(&reason, "Reconciliation evidence")?;
            let a = state
                .allocations
                .iter_mut()
                .find(|a| a.id == id)
                .ok_or_else(|| AppError::new("validation", "Allocation not found"))?;
            if a.state == "submitting" {
                return Err(AppError::new(
                    "review_required",
                    "Wait for the submission result before reconciling.",
                ));
            }
            a.zoho_id = zoho_id;
            a.state = if a.zoho_id.is_some() {
                "user_reconciled"
            } else if confirmed_absent {
                "confirmed_unsubmitted"
            } else {
                "review_required"
            }
            .into();
            a.error = Some(reason);
        }
    }
    if let Some(segment) = active(state) {
        if state.tasks.iter().any(|t| {
            Some(&t.id) == segment.activity.task_id.as_ref() && t.timer_mode == TimerMode::Planned
        }) && segment.activity.manual_stop != Some(true)
            && activity_timer_limit(state, &segment.activity).is_none_or(|end| end < at)
        {
            return Err(AppError::new(
                "validation",
                "Keep a future planned finish for the running task, or stop its timer first.",
            ));
        }
    }
    state.meta.version += 1;
    // Filing a task on the board must not record unrelated forecast shifts.
    let forecast = if kind == "set_task_later" {
        None
    } else {
        checkpoint(state, at, &reason)
    };
    state.audit.push(Arc::new(Audit {
        id: id(),
        sequence: state.audit.len() as u64 + 1,
        at,
        kind: kind.clone(),
        reason,
        before,
        after: match kind.as_str() {
            "edit_interruption" => serde_json::to_string(&state.interruptions)?,
            "save_calendar" => serde_json::to_string(&state.meta.calendar)?,
            "save_project" => serde_json::to_string(&serde_json::json!({"projects": state.projects, "plan": state.meta.plan, "tasks": state.tasks}))?,
            "save_event" => serde_json::to_string(&state.events)?,
            "apply_plan" | "apply_timeline" | "undo_task_move" => {
                serde_json::to_string(&timeline::snapshot(state, &changed_tasks))?
            }
            "undo_plan" | "demo" => serde_json::to_string(&state.meta.plan)?,
            _ => action_detail,
        },
    }));
    Ok(forecast)
}
fn checkpoint(state: &mut Workspace, at: i64, reason: &str) -> Option<Preview> {
    if let Ok(next) = planner::current(state, at, reason) {
        let previous: std::collections::HashMap<_, _> = state
            .meta
            .checkpoint
            .iter()
            .map(|f| (f.task_id.as_str(), f))
            .collect();
        for forecast in &next.forecasts {
            if let Some(old) = previous.get(forecast.task_id.as_str()) {
                if let Some((before, after)) = old.finish.zip(forecast.finish) {
                    if before / 1000 != after / 1000 {
                        state.impacts.push(Arc::new(Impact {
                            id: id(),
                            task_id: forecast.task_id.clone(),
                            before,
                            after,
                            work_seconds: planner::working_seconds(
                                crate::projects::baseline_calendar(
                                    state,
                                    state
                                        .tasks
                                        .iter()
                                        .find(|t| t.id == forecast.task_id)
                                        .map(|t| t.project_id.as_str())
                                        .unwrap_or_default(),
                                ),
                                before,
                                after,
                            ),
                            wall_seconds: (after - before) / 1000,
                            reason: reason.into(),
                            at,
                        }));
                    }
                }
            }
        }
        state.meta.checkpoint = next.forecasts.clone();
        return Some(next);
    }
    None
}
fn demo(state: &mut Workspace, at: i64) -> AppResult<()> {
    state.meta.calendar.accepted = true;
    let tz = planner::zone(&state.meta.calendar)?;
    let date = planner::date_at(at, tz);
    let day = planner::local_instant(date, 540, tz)?;
    let project = Project {
        id: id(),
        name: "Platform".into(),
        color: "#3e8069".into(),
        archived: false,
        hours: None,
        last_archived_at: None,
    };
    let client = Project {
        id: id(),
        name: "Client services".into(),
        color: "#c77c50".into(),
        archived: false,
        hours: None,
        last_archived_at: None,
    };
    for (index, (title, minutes, priority)) in [
        ("Build the authentication flow", 120, "high"),
        ("Review the API contracts", 60, "normal"),
        ("Prepare deployment notes", 45, "normal"),
    ]
    .into_iter()
    .enumerate()
    {
        state.tasks.push(Task {
            id: id(),
            project_id: project.id.clone(),
            title: title.into(),
            description: String::new(),
            original_seconds: minutes * 60,
            estimate_seconds: minutes * 60,
            estimate_at: day - Duration::days(1).num_milliseconds(),
            low_seconds: None,
            high_seconds: None,
            original_deadline: Some(day + 6 * 3_600_000),
            deadline: Some(day + 6 * 3_600_000),
            warn_if_overdue: false,
            timer_mode: TimerMode::Manual,
            auto_start: false,
            auto_start_at: None,
            planned_start: Some(day),
            created_at: day,
            settled_at: None,
            deleted_at: None,
            priority: priority.into(),
            status: "open".into(),
            order: index as i64,
            version: 0,
            external: None,
            zoho_create: None,
            later: false,
        });
    }
    state.projects = vec![project, client];
    let proposed = planner::preview(state, day, &[], "Example plan")?;
    state.meta.plan = proposed.blocks;
    state.meta.baseline_blocks = state.meta.plan.clone();
    state.meta.baseline = proposed.forecasts;
    state.meta.baseline_calendar = Some(state.meta.calendar.clone());
    crate::projects::remember_baseline(state);
    let _ = tz.timestamp_millis_opt(at);
    Ok(())
}

pub fn export_preview(
    state: &Workspace,
    ids: &[String],
    date: &str,
) -> AppResult<AllocationPreview> {
    let mut portions = vec![];
    let mut millis = 0;
    let unique: std::collections::HashSet<_> = ids.iter().collect();
    if unique.len() != ids.len() {
        return Err(AppError::new("validation", "Duplicate source segments"));
    }
    for id in ids {
        let s = state
            .segments
            .iter()
            .find(|s| &s.id == id && !s.superseded && s.status == "confirmed" && s.end.is_some())
            .ok_or_else(|| AppError::new("validation", "Export requires reviewed, closed work"))?;
        let (start, end) = planner::day_bounds(
            date,
            &Calendar {
                timezone: s.timezone.clone(),
                ..state.meta.calendar.clone()
            },
        )?;
        let portion = Portion {
            segment_id: id.clone(),
            start: s.start.max(start),
            end: s.end.unwrap_or(0).min(end),
        };
        if portion.end <= portion.start {
            return Err(AppError::new(
                "validation",
                "Selected work does not fall on the export date",
            ));
        }
        millis += portion.end - portion.start;
        portions.push(portion);
    }
    Ok(AllocationPreview {
        portions,
        seconds: millis / 1000,
        minutes: (millis + 30_000) / 60_000,
    })
}

pub(crate) struct ExportDraft {
    pub source_task_id: Option<String>,
    pub connection_id: String,
    pub segment_ids: Vec<String>,
    pub target: String,
    pub general: bool,
    pub date: String,
    pub billing: String,
    pub notes: String,
}

pub(crate) fn prepare_allocation(
    state: &mut Workspace,
    draft: ExportDraft,
    upload_minutes: Option<i64>,
) -> AppResult<String> {
    let ExportDraft {
        source_task_id,
        connection_id,
        segment_ids,
        target,
        general,
        date,
        billing,
        notes,
    } = draft;
    if !state
        .connections
        .iter()
        .any(|c| c.id == connection_id && !c.retired && c.direct_zoho.is_some())
    {
        return Err(AppError::new("validation", "Connection not found"));
    }
    text(&target, "Export target")?;
    if notes.len() > 9500 {
        return Err(AppError::new(
            "validation",
            "Shareable notes must be under 9,500 characters",
        ));
    }
    if !general && !target.chars().all(|c| c.is_ascii_digit()) {
        return Err(AppError::new(
            "validation",
            "Use the exact numeric Zoho task ID",
        ));
    }
    planner::day_bounds(&date, &state.meta.calendar)?;
    if !["Billable", "Non Billable"].contains(&billing.as_str()) {
        return Err(AppError::new("validation", "Choose billing status"));
    }
    let prepared = export_preview(state, &segment_ids, &date)?;
    let seconds = prepared.seconds;
    let portions = prepared.portions;
    if portions.iter().any(|portion| {
        let parent = state
            .segments
            .iter()
            .find(|segment| segment.id == portion.segment_id)
            .and_then(|segment| segment.supersedes.as_deref());
        portion_allocated(state, portion, parent)
    }) {
        return Err(AppError::new(
            "validation",
            "This source portion already has an export allocation",
        ));
    }
    let minutes = upload_minutes.unwrap_or(prepared.minutes);
    if portions.is_empty() || (upload_minutes.is_none() && minutes == 0) {
        return Err(AppError::new(
            "validation",
            "This group rounds to zero minutes. Add more reviewed work first.",
        ));
    }
    if minutes <= 0 {
        return Err(AppError::new(
            "validation",
            "Choose a positive duration to upload.",
        ));
    }
    if upload_minutes.is_some() && minutes > 1440 {
        return Err(AppError::new(
            "validation",
            "Upload at most 24 hours on one date.",
        ));
    }
    let mut a = Allocation {
        id: id(),
        source_task_id,
        connection_id,
        segment_ids,
        portions,
        target,
        general,
        date,
        billing,
        notes,
        seconds,
        minutes,
        state: "ready".into(),
        local_id: None,
        zoho_id: None,
        error: None,
        payload_hash: String::new(),
    };
    a.payload_hash = crate::store::hash(&serde_json::to_string(&a)?);
    let id = a.id.clone();
    state.allocations.push(a);
    Ok(id)
}

pub(crate) fn portion_allocated<'a>(
    state: &'a Workspace,
    portion: &Portion,
    mut parent: Option<&'a str>,
) -> bool {
    if state.allocations.is_empty() {
        return false;
    }
    // A correction gets a new ID. Keep the original receipt reserved until
    // the user confirms it is absent in Zoho.
    let mut ancestors = Vec::new();
    while let Some(previous) = parent {
        if previous == portion.segment_id || ancestors.contains(&previous) {
            break;
        }
        ancestors.push(previous);
        parent = state
            .segments
            .iter()
            .find(|s| s.id == previous)
            .and_then(|s| s.supersedes.as_deref());
    }
    state
        .allocations
        .iter()
        .filter(|a| a.state != "confirmed_unsubmitted")
        .any(|a| {
            a.portions
                .iter()
                .any(|p| p.start < portion.end && p.end > portion.start)
                || a.segment_ids
                    .iter()
                    .any(|id| ancestors.contains(&id.as_str()))
                || (a.portions.is_empty() && a.segment_ids.contains(&portion.segment_id))
        })
}
