use chrono::{TimeZone, Utc};
use open_work::{model::*, planner, store::Store, task_timing};

fn calendar(timezone: &str) -> Calendar {
    Calendar {
        timezone: timezone.into(),
        ..Calendar::default()
    }
}
fn effort(minutes: i64) -> TaskTimingChange {
    TaskTimingChange::Effort {
        seconds: minutes * 60,
    }
}
fn due(value: &str) -> TaskTimingChange {
    TaskTimingChange::Deadline {
        value: value.into(),
    }
}
fn at() -> i64 {
    Utc.with_ymd_and_hms(2026, 11, 16, 9, 0, 15)
        .unwrap()
        .timestamp_millis()
}

#[test]
fn effort_and_due_round_trip_in_the_workspace_timezone_across_midnight() {
    let calendar = calendar("Asia/Kolkata");
    let start = "2026-11-16T17:20";
    let result = task_timing::calculate(&calendar, at(), Some(start), &effort(60)).unwrap();
    assert_eq!(result.deadline, "2026-11-16T18:20");
    assert_eq!(result.from, planner::parse_local(start, &calendar).unwrap());
    let result =
        task_timing::calculate(&calendar, at(), Some(start), &due("2026-11-16T18:00")).unwrap();
    assert_eq!(result.remaining_seconds, 40 * 60);
    let result =
        task_timing::calculate(&calendar, at(), Some("2026-11-16T23:40"), &effort(40)).unwrap();
    assert_eq!(result.deadline, "2026-11-17T00:20");
    assert_eq!(
        task_timing::calculate(
            &calendar,
            at(),
            Some("2026-11-16T23:40"),
            &due(&result.deadline)
        )
        .unwrap()
        .remaining_seconds,
        40 * 60
    );
    // This draft interval is elapsed time; calendar availability is still a separate forecast.
    assert_eq!(
        task_timing::calculate(&calendar, at(), Some("2026-11-20T23:40"), &effort(40))
            .unwrap()
            .deadline,
        "2026-11-21T00:20"
    );
}

#[test]
fn passed_or_unscheduled_starts_use_current_remaining_work_without_negative_effort() {
    let calendar = calendar("UTC");
    let result =
        task_timing::calculate(&calendar, at(), Some("2026-11-16T08:00"), &effort(30)).unwrap();
    assert_eq!(result.deadline, "2026-11-16T09:31");
    assert_eq!(
        task_timing::calculate(&calendar, at(), None, &due(&result.deadline))
            .unwrap()
            .remaining_seconds,
        1800
    );
    assert_eq!(
        task_timing::calculate(&calendar, at() - 15_000, None, &effort(30))
            .unwrap()
            .deadline,
        "2026-11-16T09:30"
    );
    assert_eq!(
        task_timing::calculate(&calendar, at(), None, &effort(0))
            .unwrap()
            .remaining_seconds,
        0
    );
    for change in [
        effort(-1),
        effort(525_601),
        TaskTimingChange::Effort { seconds: 61 },
        due("2026-11-16T09:00"),
        due("not a date"),
    ] {
        assert!(task_timing::calculate(&calendar, at(), None, &change).is_err());
    }
    assert!(task_timing::calculate(&calendar, at(), Some("invalid"), &effort(30)).is_err());
}

#[test]
fn daylight_saving_uses_real_elapsed_time_and_rejects_unrepresentable_picker_values() {
    let calendar = calendar("America/New_York");
    let before = Utc
        .with_ymd_and_hms(2026, 1, 1, 0, 0, 0)
        .unwrap()
        .timestamp_millis();
    let result =
        task_timing::calculate(&calendar, before, Some("2026-03-08T01:30"), &effort(120)).unwrap();
    assert_eq!(result.deadline, "2026-03-08T04:30");
    assert_eq!(
        task_timing::calculate(
            &calendar,
            before,
            Some("2026-03-08T01:30"),
            &due(&result.deadline)
        )
        .unwrap()
        .remaining_seconds,
        7200
    );
    for (start, change) in [
        ("2026-03-08T02:30", effort(30)),
        ("2026-03-08T01:30", due("2026-03-08T02:30")),
        ("2026-11-01T01:30", effort(30)),
        ("2026-11-01T00:30", effort(60)),
        ("2026-11-01T00:30", due("2026-11-01T01:30")),
    ] {
        assert!(task_timing::calculate(&calendar, before, Some(start), &change).is_err());
    }
}

#[test]
fn timing_requests_are_drafts_and_do_not_write_workspace_history() {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let before = store.state.clone();
    let reply = store.handle(Request::TaskTiming {
        task_id: None,
        project_id: None,
        start: None,
        change: effort(60),
    });
    assert!(reply.error.is_none());
    assert_eq!(reply.task_timing.unwrap().remaining_seconds, 3600);
    assert_eq!(store.state, before);
    let reply = store.handle(Request::TaskTiming {
        task_id: None,
        project_id: None,
        start: None,
        change: due("invalid"),
    });
    assert!(reply.error.is_some());
    assert_eq!(store.state, before);
}

#[test]
fn start_suggestion_skips_the_live_cutoff_and_chained_bookings() {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::SaveCalendar {
                calendar: Calendar {
                    accepted: true,
                    ..calendar("UTC")
                },
            },
            at(),
        )
        .unwrap();
    store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::CreateProject {
                name: "Timing".into(),
                color: "#648ed6".into(),
            },
            at(),
        )
        .unwrap();
    let project_id = store.state.projects[0].id.clone();
    let instant = |time: &str| planner::parse_local(time, &calendar("UTC")).unwrap();
    store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::CreateTask {
                extend_hours: None,
                external: None,
                description: None,
                project_id: project_id.clone(),
                title: "Running".into(),
                estimate_seconds: 7200,
                deadline: Some(instant("2026-11-16T10:00")),
                warn_if_overdue: None,
                priority: "normal".into(),
                timer_mode: Some(TimerMode::Deadline),
                planned_start: None,
                auto_start: None,
            },
            at(),
        )
        .unwrap();
    let running = &store.state.tasks[0];
    let task_id = running.id.clone();
    store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::Start {
                activity: Activity {
                    task_id: Some(task_id),
                    project_id: Some(project_id.clone()),
                    title: "Running".into(),
                    category: "focus".into(),
                    notes: "".into(),
                    manual_stop: None,
                },
            },
            at(),
        )
        .unwrap();
    store.state.meta.plan.push(Block {
        id: id(),
        task_id: id(),
        start: instant("2026-11-16T10:00"),
        end: instant("2026-11-16T10:30"),
        pinned: false,
        manual: false,
    });
    store.state.breaks.push(PlannedBreak {
        id: id(),
        title: "Coffee".into(),
        break_type: "coffee".into(),
        preferred_start: instant("2026-11-16T10:30"),
        start: instant("2026-11-16T10:30"),
        end: instant("2026-11-16T10:50"),
        mode: "after_task".into(),
        archived: false,
    });
    store.state.events.push(CalendarEvent {
        id: id(),
        title: "Handoff".into(),
        start: instant("2026-11-16T10:50"),
        end: instant("2026-11-16T11:07") + 10_000,
        archived: false,
    });
    let before = store.state.clone();
    assert_eq!(
        task_timing::suggest_start(&store.state, at(), "2026-11-16", &project_id)
            .unwrap()
            .regular
            .as_deref(),
        Some("2026-11-16T11:08")
    );
    assert_eq!(store.state, before);
    store.state.tasks[0].timer_mode = TimerMode::Manual;
    // With no automatic cutoff, use the active task's remaining estimate.
    assert_eq!(
        task_timing::suggest_start(&store.state, at(), "2026-11-16", &project_id)
            .unwrap()
            .regular
            .as_deref(),
        Some("2026-11-16T11:08")
    );
    store.state.tasks[0].estimate_seconds = 3 * 3600;
    assert_eq!(
        task_timing::suggest_start(&store.state, at(), "2026-11-16", &project_id)
            .unwrap()
            .regular
            .as_deref(),
        Some("2026-11-16T12:01")
    );
    store.state.projects[0].hours = Some(WorkHours {
        workdays: vec![1, 2, 3, 4, 5],
        start_minute: 10 * 60 + 30,
        end_minute: 16 * 60,
        holidays: vec![],
    });
    assert_eq!(
        task_timing::suggest_start(&store.state, at(), "2026-11-21", &project_id)
            .unwrap()
            .regular
            .as_deref(),
        Some("2026-11-23T10:30")
    );
    let weekend =
        task_timing::suggest_start(&store.state, at(), "2026-11-21", &project_id).unwrap();
    assert_eq!(weekend.outside_hours.as_deref(), Some("2026-11-21T10:30"));
}
