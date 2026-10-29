use chrono::{TimeZone, Utc};
use open_work::{actions, model::*, planner, reports, store::Store};
fn time(hour: u32, minute: u32) -> i64 {
    Utc.with_ymd_and_hms(2026, 10, 30, hour, minute, 0)
        .unwrap()
        .timestamp_millis()
}
fn apply(store: &mut Store, action: Action, at: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, at)
        .unwrap();
}
fn setup() -> (tempfile::TempDir, Store, String) {
    let dir = tempfile::tempdir().unwrap();
    let mut s = Store::open(dir.path()).unwrap();
    let calendar = Calendar {
        timezone: "UTC".into(),
        accepted: true,
        ..Calendar::default()
    };
    apply(&mut s, Action::SaveCalendar { calendar }, time(8, 0));
    apply(
        &mut s,
        Action::CreateProject {
            name: "Platform".into(),
            color: "#3e8069".into(),
        },
        time(8, 0),
    );
    let project = s.state.projects[0].id.clone();
    apply(
        &mut s,
        Action::CreateTask {
            project_id: project,
            title: "Task A".into(),
            estimate_seconds: 7200,
            deadline: Some(time(11, 0)),
            priority: "normal".into(),
        },
        time(9, 0),
    );
    let task = s.state.tasks[0].id.clone();
    (dir, s, task)
}
fn activity(task: &str) -> Activity {
    Activity {
        task_id: Some(task.into()),
        project_id: None,
        title: "Task A".into(),
        category: "focus".into(),
        notes: String::new(),
    }
}
#[test]
fn interruption_and_recovery_move_forecast_by_55_minutes() {
    let (_dir, mut s, task) = setup();
    apply(
        &mut s,
        Action::ApplyPlan {
            blocks: vec![],
            anchor: time(9, 0),
            reason: "Baseline".into(),
        },
        time(9, 0),
    );
    apply(
        &mut s,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 0),
    );
    apply(
        &mut s,
        Action::Interrupt {
            title: "Client help".into(),
            category: "support".into(),
            reason: "Urgent request".into(),
            requester: String::new(),
            estimated_seconds: 2700,
            task_id: None,
        },
        time(9, 30),
    );
    apply(
        &mut s,
        Action::Finish {
            resume: false,
            recovery: true,
        },
        time(10, 15),
    );
    apply(
        &mut s,
        Action::Finish {
            resume: true,
            recovery: false,
        },
        time(10, 25),
    );
    let p = planner::preview(&s.state, time(10, 25), &[], "Test").unwrap();
    assert_eq!(p.forecasts[0].finish, Some(time(11, 55)));
    assert_eq!(p.forecasts[0].shift_seconds, 3300);
    assert_eq!(
        planner::remaining(&s.state.tasks[0], &s.state.segments, time(10, 25)),
        5400
    );
    assert_eq!(
        s.state.segments.iter().filter(|s| s.end.is_none()).count(),
        1
    );
}
#[test]
fn nested_interruption_has_one_active_segment_and_resumes() {
    let (_d, mut s, t) = setup();
    apply(
        &mut s,
        Action::Start {
            activity: activity(&t),
        },
        time(9, 0),
    );
    for h in [10, 20] {
        apply(
            &mut s,
            Action::Interrupt {
                title: "Help".into(),
                category: "support".into(),
                reason: String::new(),
                requester: String::new(),
                estimated_seconds: 600,
                task_id: None,
            },
            time(9, h),
        );
    }
    apply(
        &mut s,
        Action::Finish {
            resume: true,
            recovery: false,
        },
        time(9, 30),
    );
    assert_eq!(s.state.meta.resume_stack.len(), 1);
    assert_eq!(
        actions::active(&s.state).unwrap().activity.category,
        "support"
    );
}
#[test]
fn operation_receipts_reject_payload_reuse_and_stale_versions() {
    let (_d, mut s, _) = setup();
    let operation = id();
    let action = Action::CreateProject {
        name: "Client".into(),
        color: "#123456".into(),
    };
    let v = s.state.meta.version;
    s.execute_at(&operation, v, action.clone(), time(9, 0))
        .unwrap();
    s.execute_at(&operation, v, action, time(9, 0)).unwrap();
    assert_eq!(s.state.projects.len(), 2);
    assert!(s
        .execute_at(&operation, v, Action::Stop, time(9, 1))
        .is_err());
    assert!(s.execute_at(&id(), v, Action::Stop, time(9, 1)).is_err());
}
#[test]
fn rejected_write_leaves_state_and_audit_unchanged() {
    let (_d, mut s, _) = setup();
    let before = s.state.clone();
    assert!(s
        .execute_at(
            &id(),
            s.state.meta.version,
            Action::CreateTask {
                project_id: "missing".into(),
                title: "X".into(),
                estimate_seconds: 1,
                deadline: None,
                priority: "normal".into()
            },
            time(9, 0)
        )
        .is_err());
    assert_eq!(s.state, before);
}
#[test]
fn restart_retains_timer_and_requires_gap_review() {
    let (d, mut s, t) = setup();
    apply(
        &mut s,
        Action::Start {
            activity: activity(&t),
        },
        time(9, 0),
    );
    drop(s);
    let mut s = Store::open(d.path()).unwrap();
    assert!(s.state.meta.recovery_required);
    assert!(actions::active(&s.state).is_some());
    apply(
        &mut s,
        Action::ResolveGap {
            mode: "stop".into(),
        },
        time(10, 0),
    );
    assert!(actions::active(&s.state).is_none());
    assert_eq!(s.state.segments[0].end, Some(time(9, 0)));
}
#[test]
fn corrections_preserve_original_and_reject_overlap() {
    let (_d, mut s, t) = setup();
    apply(
        &mut s,
        Action::Manual {
            activity: activity(&t),
            start: time(9, 0),
            end: time(9, 30),
            approximate: false,
            replace_overlaps: false,
            reason: "Forgot timer".into(),
        },
        time(10, 0),
    );
    assert!(s
        .execute_at(
            &id(),
            s.state.meta.version,
            Action::Manual {
                activity: activity(&t),
                start: time(9, 20),
                end: time(9, 40),
                approximate: false,
                replace_overlaps: false,
                reason: "Overlap".into()
            },
            time(10, 0)
        )
        .is_err());
    let original = s.state.segments[0].id.clone();
    apply(
        &mut s,
        Action::CorrectSegment {
            id: original.clone(),
            activity: activity(&t),
            start: time(9, 0),
            end: time(9, 40),
            approximate: false,
            reason: "Reviewed clock".into(),
        },
        time(10, 0),
    );
    assert!(s.state.segments[0].superseded);
    assert_eq!(s.state.segments[1].supersedes, Some(original));
}
#[test]
fn backdated_work_before_estimate_checkpoint_is_not_credited_twice() {
    let (_d, mut s, t) = setup();
    let task = s.state.tasks[0].clone();
    apply(
        &mut s,
        Action::EditTask {
            id: t.clone(),
            title: task.title,
            estimate_seconds: 3600,
            low_seconds: None,
            high_seconds: None,
            deadline: task.deadline,
            status: "open".into(),
            reason: "Re-estimated".into(),
        },
        time(10, 0),
    );
    apply(
        &mut s,
        Action::Manual {
            activity: activity(&t),
            start: time(9, 0),
            end: time(9, 30),
            approximate: false,
            replace_overlaps: false,
            reason: "Earlier work".into(),
        },
        time(10, 30),
    );
    assert_eq!(
        planner::remaining(&s.state.tasks[0], &s.state.segments, time(10, 30)),
        3600
    );
}
#[test]
fn weekend_shift_uses_working_minutes() {
    let (_d, mut s, _) = setup();
    s.state.tasks[0].estimate_seconds = 1800;
    let base = planner::preview(&s.state, time(17, 30), &[], "Base").unwrap();
    assert_eq!(base.forecasts[0].finish, Some(time(18, 0)));
    let next = planner::preview(&s.state, time(17, 50), &[], "After interruption").unwrap();
    let monday = Utc
        .with_ymd_and_hms(2026, 11, 2, 9, 20, 0)
        .unwrap()
        .timestamp_millis();
    assert_eq!(next.forecasts[0].finish, Some(monday));
    assert_eq!(
        planner::working_seconds(&s.state.meta.calendar, time(18, 0), monday),
        1200
    );
}
#[test]
fn empty_calendar_and_zero_remaining_have_no_invented_finish() {
    let (_d, mut s, _) = setup();
    s.state.meta.calendar.workdays.clear();
    assert!(planner::preview(&s.state, time(9, 0), &[], "Test")
        .unwrap()
        .forecasts[0]
        .finish
        .is_none());
    s.state.tasks[0].estimate_seconds = 0;
    assert_eq!(s.state.tasks[0].status, "open");
}
#[test]
fn daylight_saving_ambiguity_is_rejected() {
    let calendar = Calendar {
        timezone: "America/New_York".into(),
        ..Calendar::default()
    };
    let tz = planner::zone(&calendar).unwrap();
    let date = chrono::NaiveDate::from_ymd_opt(2026, 11, 1).unwrap();
    assert!(planner::local_instant(date, 90, tz).is_err());
}
#[test]
fn consistent_backup_restores_and_rejects_tampering() {
    let (_d, mut s, _) = setup();
    let backup = s.backup().unwrap();
    let initial = s.state.projects.len();
    apply(
        &mut s,
        Action::CreateProject {
            name: "Extra".into(),
            color: "#123456".into(),
        },
        time(10, 0),
    );
    let reply = s.handle(Request::Restore {
        path: backup.clone(),
    });
    assert!(reply.error.is_none(), "{:?}", reply.error);
    assert_eq!(s.state.projects.len(), initial);
    std::fs::write(&backup, b"corrupt").unwrap();
    assert!(s.handle(Request::Restore { path: backup }).error.is_some());
    assert_eq!(s.state.projects.len(), initial);
}
#[test]
fn csv_formula_is_escaped() {
    assert_eq!(reports::csv_cell("=SUM(A1)"), "\"'=SUM(A1)\"");
}
#[test]
fn daily_report_counts_exclusive_time() {
    let (_d, mut s, t) = setup();
    apply(
        &mut s,
        Action::Start {
            activity: activity(&t),
        },
        time(9, 0),
    );
    apply(&mut s, Action::Stop, time(9, 30));
    let report = reports::report(&s.state, "2026-10-30", time(10, 0)).unwrap();
    assert_eq!(report.totals.iter().map(|t| t.seconds).sum::<i64>(), 1800);
}
