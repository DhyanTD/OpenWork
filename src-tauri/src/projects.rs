use crate::{actions, model::*, planner};

pub fn available(state: &Workspace, project_id: &str) -> bool {
    state
        .projects
        .iter()
        .any(|p| p.id == project_id && !p.archived)
}

pub fn calendar(state: &Workspace, project_id: &str) -> Calendar {
    let mut calendar = state.meta.calendar.clone();
    if let Some(hours) = state
        .projects
        .iter()
        .find(|p| p.id == project_id)
        .and_then(|p| p.hours.as_ref())
    {
        calendar.workdays = hours.workdays.clone();
        calendar.start_minute = hours.start_minute;
        calendar.end_minute = hours.end_minute;
        calendar.break_start = 0;
        calendar.break_end = 0;
        calendar.holidays.extend(hours.holidays.clone());
        calendar.holidays.sort();
        calendar.holidays.dedup();
    }
    calendar
}

pub fn baseline_calendar<'a>(state: &'a Workspace, project_id: &str) -> &'a Calendar {
    state
        .meta
        .baseline_project_calendars
        .get(project_id)
        .or(state.meta.baseline_calendar.as_ref())
        .unwrap_or(&state.meta.calendar)
}

pub fn remember_baseline(state: &mut Workspace) {
    state.meta.baseline_project_calendars = state
        .projects
        .iter()
        .map(|p| (p.id.clone(), calendar(state, &p.id)))
        .collect();
}

fn validate(state: &Workspace, project: &Project) -> AppResult<()> {
    text(&project.name, "Project name")?;
    if uuid::Uuid::parse_str(&project.id).is_err()
        || project.color.len() != 7
        || !project.color.starts_with('#')
        || !project.color[1..].chars().all(|c| c.is_ascii_hexdigit())
    {
        return Err(AppError::new(
            "validation",
            "Use a valid project ID and hex color",
        ));
    }
    if let Some(hours) = &project.hours {
        if hours.workdays.is_empty()
            || hours.workdays.iter().any(|d| !(1..=7).contains(d))
            || hours.start_minute >= 1440
            || hours.end_minute > 1440
            || hours.start_minute == hours.end_minute
        {
            return Err(AppError::new(
                "validation",
                "Choose working days and a positive work period; use 00:00–24:00 for all day",
            ));
        }
        for date in &hours.holidays {
            planner::day_bounds(date, &state.meta.calendar)?;
        }
    }
    Ok(())
}

fn stage(state: &mut Workspace, project: &Project, replan: bool, at: i64) -> AppResult<()> {
    validate(state, project)?;
    if state.meta.recovery_required {
        return Err(AppError::new(
            "recovery_required",
            "Review the timer gap before changing projects",
        ));
    }
    if let Some(existing) = state.projects.iter_mut().find(|p| p.id == project.id) {
        let last_archived_at = if project.archived && !existing.archived {
            Some(at)
        } else if existing.archived {
            Some(existing.last_archived_at.unwrap_or(at))
        } else {
            existing.last_archived_at
        };
        *existing = project.clone();
        existing.last_archived_at = last_archived_at;
    } else {
        if project.archived {
            return Err(AppError::new(
                "validation",
                "Create an active project first",
            ));
        }
        let mut created = project.clone();
        created.last_archived_at = None;
        state.projects.push(created);
        if !state.meta.baseline.is_empty() {
            let initial = calendar(state, &project.id);
            state
                .meta
                .baseline_project_calendars
                .insert(project.id.clone(), initial);
        }
    }
    let task_ids: std::collections::HashSet<_> = state
        .tasks
        .iter()
        .filter(|t| t.project_id == project.id)
        .map(|t| t.id.clone())
        .collect();
    let running = actions::active(state).and_then(|s| s.activity.task_id.clone());
    if project.archived {
        if actions::active(state).is_some_and(|s| {
            s.activity.project_id.as_deref() == Some(&project.id)
                || s.activity
                    .task_id
                    .as_ref()
                    .is_some_and(|id| task_ids.contains(id))
        }) {
            let boundary = actions::due_timer_limit(state, at).unwrap_or(at);
            actions::close(state, boundary);
            for incident in state.interruptions.iter_mut().filter(|i| i.end.is_none()) {
                incident.end = Some(boundary.max(incident.start));
            }
        }
        state
            .meta
            .paused_task_ids
            .retain(|id| !task_ids.contains(id.as_str()));
        state.meta.resume_stack.retain(|a| {
            a.project_id.as_deref() != Some(&project.id)
                && !a.task_id.as_ref().is_some_and(|id| task_ids.contains(id))
        });
        for task in state.tasks.iter_mut().filter(|t| task_ids.contains(&t.id)) {
            if task.auto_start_at.take().is_some() {
                task.version += 1;
            }
        }
        for block in &mut state.meta.plan {
            if task_ids.contains(&block.task_id) && block.start < at && block.end > at {
                block.end = at;
            }
        }
        state
            .meta
            .plan
            .retain(|b| !task_ids.contains(&b.task_id) || b.end <= at);
    } else if replan {
        // A project's unstarted, unpinned reservations may be rebuilt. Other
        // projects, pins and the ongoing task keep their accepted boundaries.
        state.meta.plan.retain(|b| {
            !task_ids.contains(&b.task_id)
                || b.end <= at
                || b.pinned
                || running.as_deref() == Some(&b.task_id)
                || b.start < at
        });
    }
    Ok(())
}

pub fn preview(
    state: &Workspace,
    project: &Project,
    replan: bool,
    reason: &str,
    at: i64,
) -> AppResult<Preview> {
    text(reason, "Project change reason")?;
    let mut draft = state.clone();
    stage(&mut draft, project, replan, at)?;
    if replan && !project.archived {
        let mut work: Vec<_> = draft
            .tasks
            .iter()
            .filter(|t| {
                t.project_id == project.id
                    && t.plannable()
                    && !draft
                        .meta
                        .plan
                        .iter()
                        .any(|b| b.task_id == t.id && b.end > at)
            })
            .filter_map(|t| {
                t.planned_start
                    .or_else(|| {
                        state
                            .meta
                            .plan
                            .iter()
                            .filter(|b| b.task_id == t.id && b.end > at)
                            .map(|b| b.start)
                            .min()
                    })
                    .map(|start| (start.max(at), t.order, t.id.clone()))
            })
            .collect();
        work.sort();
        for (start, _, task_id) in work {
            crate::task_planning::reserve(&mut draft, &task_id, start, at)?;
            for block in draft
                .meta
                .plan
                .iter_mut()
                .filter(|b| b.task_id == task_id && b.end > at)
            {
                block.id = format!("{}-{}", task_id, block.start);
            }
        }
    }
    let blocks: Vec<_> = draft
        .meta
        .plan
        .iter()
        .filter(|b| b.end > at)
        .cloned()
        .collect();
    if replan {
        // An explicit rebuild checks retained reservations against the new hours.
        draft.meta.plan.retain(|b| {
            !draft
                .tasks
                .iter()
                .any(|task| task.id == b.task_id && task.project_id == project.id)
        });
    }
    let mut result = planner::preview(&draft, at, &blocks, reason)?;
    // Keep this project's rebuilt reservations without accepting forecasts for unrelated work.
    result.blocks = blocks;
    result.breaks = draft.breaks;
    if project.archived {
        result.warnings.push("Archiving stops this project's timer, cancels pending starts and releases future work. Tasks and recorded history are retained; restoring does not restart them.".into());
    } else if !replan {
        result.warnings.push("Existing accepted reservations stay in place. Use Rebuild future schedule to apply the project's hours to its movable work.".into());
    }
    Ok(result)
}

pub fn save(
    state: &mut Workspace,
    project: &Project,
    replan: bool,
    reason: &str,
    anchor: i64,
    at: i64,
) -> AppResult<()> {
    if anchor > at || at - anchor > 300_000 {
        return Err(AppError::new(
            "stale_preview",
            "Refresh the project review before applying",
        ));
    }
    let proposed = preview(state, project, replan, reason, anchor)?;
    if replan
        && proposed
            .blocks
            .iter()
            .any(|b| b.end > anchor && b.end <= at)
    {
        return Err(AppError::new(
            "stale_preview",
            "A proposed reservation has passed; refresh the project review",
        ));
    }
    if replan && !project.archived && !proposed.conflicts.is_empty() {
        return Err(AppError::new(
            "schedule_conflict",
            proposed.conflicts.join(". "),
        ));
    }
    stage(state, project, replan, at)?;
    if replan && !project.archived {
        state.meta.plan.retain(|b| b.end <= at);
        state.meta.plan.extend(proposed.blocks);
        state.meta.plan.sort_by_key(|b| b.start);
        state.breaks = proposed.breaks;
        let tasks: Vec<_> = state
            .tasks
            .iter()
            .filter(|t| t.project_id == project.id)
            .map(|t| t.id.clone())
            .collect();
        for task in tasks {
            crate::auto_start::arm(state, &task, at);
        }
    }
    Ok(())
}
