use chrono::{TimeZone, Utc};
#[test]
fn bundled_sqlite_contains_wal_reset_fix() {
    assert!(
        rusqlite::version_number() >= 3_051_003,
        "SQLite {} is too old",
        rusqlite::version()
    );
}
fn connection(s: &mut Store) -> String {
    let previous = s.state.clone();
    let connection_id = id();
    s.state.connections.push(Connection {
        id: connection_id.clone(),
        portal: "7".into(),
        project: "9".into(),
        account: "Test".into(),
        retired: false,
        direct_zoho: Some(DirectZoho {
            account_id: "fixture".into(),
            project_name: "Fixture project".into(),
        }),
    });
    s.persist(&previous, None).unwrap();
    connection_id
}
fn allocate(s: &mut Store, connection_id: &str, ids: Vec<String>, date: &str, at: i64) {
    apply(
        s,
        Action::PrepareExport {
            connection_id: connection_id.into(),
            segment_ids: ids,
            target: "31".into(),
            general: false,
            date: date.into(),
            billing: "Non Billable".into(),
            notes: String::new(),
        },
        at,
    );
}
#[test]
fn aggregate_rounding_and_source_coverage() {
    let (_d, mut s, _) = setup();
    let c = connection(&mut s);
    for i in 0..3 {
        apply(
            &mut s,
            Action::Manual {
                activity: Activity {
                    task_id: None,
                    project_id: None,
                    title: "Support".into(),
                    category: "support".into(),
                    notes: String::new(),
                    manual_stop: None,
                },
                start: time(9, 0) + i * 20_000,
                end: time(9, 0) + (i + 1) * 20_000,
                approximate: false,
                replace_overlaps: false,
                reason: "Test fixture".into(),
            },
            time(10, 0),
        );
    }
    let ids = s.state.segments.iter().map(|s| s.id.clone()).collect();
    allocate(&mut s, &c, ids, "2026-10-30", time(10, 0));
    assert_eq!(s.state.allocations[0].minutes, 1);
    assert_eq!(s.state.allocations[0].portions.len(), 3);
    let again = Action::PrepareExport {
        connection_id: c,
        segment_ids: vec![s.state.segments[0].id.clone()],
        target: "31".into(),
        general: false,
        date: "2026-10-30".into(),
        billing: "Non Billable".into(),
        notes: String::new(),
    };
    assert!(s
        .execute_at(&id(), s.state.meta.version, again, time(10, 0))
        .is_err());
}
#[test]
fn midnight_export_preserves_two_date_portions() {
    let (_d, mut s, t) = setup();
    let c = connection(&mut s);
    let end = Utc
        .with_ymd_and_hms(2026, 10, 31, 0, 20, 0)
        .unwrap()
        .timestamp_millis();
    apply(
        &mut s,
        Action::Manual {
            activity: activity(&t),
            start: time(23, 50),
            end,
            approximate: false,
            replace_overlaps: false,
            reason: "Evening support".into(),
        },
        end + 60_000,
    );
    let ids = vec![s.state.segments.last().unwrap().id.clone()];
    allocate(&mut s, &c, ids.clone(), "2026-10-30", end + 60_000);
    allocate(&mut s, &c, ids, "2026-10-31", end + 60_000);
    assert_eq!(
        s.state
            .allocations
            .iter()
            .map(|a| a.minutes)
            .collect::<Vec<_>>(),
        vec![10, 20]
    );
}
#[test]
fn extra_reservation_does_not_inflate_effort() {
    let (_d, s, t) = setup();
    let block = Block {
        id: id(),
        task_id: t,
        start: time(9, 0),
        end: time(12, 0),
        pinned: false,
        manual: true,
    };
    let p = planner::preview(&s.state, time(9, 0), &[block], "Resize").unwrap();
    assert!(p.conflicts.is_empty());
    assert_eq!(p.warnings.len(), 1);
    assert_eq!(p.forecasts[0].finish, Some(time(11, 0)));
}
#[test]
fn accepted_manual_placement_changes_live_forecast() {
    let (_d, mut s, t) = setup();
    let block = Block {
        id: id(),
        task_id: t,
        start: time(10, 0),
        end: time(12, 0),
        pinned: false,
        manual: true,
    };
    apply(
        &mut s,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![block],
            anchor: time(9, 0),
            reason: "Move after review".into(),
        },
        time(9, 0),
    );
    assert_eq!(
        planner::current(&s.state, time(9, 0), "Current")
            .unwrap()
            .forecasts[0]
            .finish,
        Some(time(12, 0))
    );
}
#[test]
fn optional_estimate_scenarios_use_same_planner() {
    let (_d, mut s, _) = setup();
    s.state.tasks[0].low_seconds = Some(3600);
    s.state.tasks[0].high_seconds = Some(10800);
    let p = planner::preview(&s.state, time(9, 0), &[], "Bounds").unwrap();
    assert_eq!(p.forecasts[0].low_finish, Some(time(10, 0)));
    assert_eq!(p.forecasts[0].high_finish, Some(time(12, 0)));
}
use open_work::{actions, model::*, planner, reports, store::Store, timeline};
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
        break_start: 780,
        break_end: 840,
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
            extend_hours: None,
            external: None,
            description: None,
            auto_start: None,
            timer_mode: None,
            project_id: project,
            title: "Task A".into(),
            estimate_seconds: 7200,
            deadline: Some(time(11, 0)),
            warn_if_overdue: None,
            priority: "normal".into(),
            planned_start: None,
        },
        time(9, 0),
    );
    let task = s.state.tasks[0].id.clone();
    (dir, s, task)
}

#[test]
fn existing_task_rows_can_omit_the_description() {
    let (directory, store, task_id) = setup();
    store
        .conn
        .execute(
            "UPDATE entities SET data = json_remove(data, '$.description') WHERE id = ?1",
            [&task_id],
        )
        .unwrap();
    drop(store);
    let reopened = Store::open(directory.path()).unwrap();
    assert_eq!(reopened.state.tasks[0].id, task_id);
    assert!(reopened.state.tasks[0].description.is_empty());
}

fn activity(task: &str) -> Activity {
    Activity {
        task_id: Some(task.into()),
        project_id: None,
        title: "Task A".into(),
        category: "focus".into(),
        notes: String::new(),
        manual_stop: None,
    }
}
#[test]
fn interruption_and_recovery_move_forecast_by_55_minutes() {
    let (_dir, mut s, task) = setup();
    apply(
        &mut s,
        Action::ApplyPlan {
            extend_deadlines: None,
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
                extend_hours: None,
                external: None,
                description: None,
                auto_start: None,
                timer_mode: None,
                project_id: "missing".into(),
                title: "X".into(),
                estimate_seconds: 1,
                deadline: None,
                warn_if_overdue: None,
                priority: "normal".into(),
                planned_start: None,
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
fn manual_replacement_preserves_a_running_timer_and_closed_records_on_conflict() {
    let (_dir, mut store, task) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 0),
    );
    apply(&mut store, Action::Stop, time(9, 30));
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 30),
    );

    let before = store.state.clone();
    let error = store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::Manual {
                activity: activity(&task),
                start: time(9, 20),
                end: time(9, 40),
                approximate: false,
                replace_overlaps: true,
                reason: "Reviewed replacement".into(),
            },
            time(10, 0),
        )
        .unwrap_err();
    assert_eq!(error.code, "overlap");
    assert!(error.message.contains("open timer session"));
    assert_eq!(store.state, before);
}

#[test]
fn missed_pause_shortens_a_timer_even_after_a_manual_split() {
    for split in [false, true] {
        let (dir, mut store, task) = setup();
        let start = time(12, 21) + 57_500;
        let end = time(13, 0);
        let recorded_end = time(13, 26) + 36_000;
        let at = time(13, 27);
        apply(
            &mut store,
            Action::Start {
                activity: activity(&task),
            },
            start,
        );
        apply(
            &mut store,
            Action::Start {
                activity: Activity {
                    task_id: None,
                    title: "Other work".into(),
                    ..activity(&task)
                },
            },
            recorded_end,
        );
        if split {
            apply(
                &mut store,
                Action::Manual {
                    activity: activity(&task),
                    start: time(12, 56),
                    end,
                    approximate: false,
                    replace_overlaps: true,
                    reason: "Tried to fix a late stop".into(),
                },
                at,
            );
        }
        let before = store.snapshot("2026-10-30", at).unwrap();
        assert_eq!(
            before.task_times[&task].confirmed_millis,
            recorded_end - start
        );
        let tail = before
            .state
            .segments
            .iter()
            .find(|s| s.end == Some(recorded_end))
            .unwrap();
        let connection = connection(&mut store);
        allocate(
            &mut store,
            &connection,
            vec![tail.id.clone()],
            "2026-10-30",
            at,
        );
        apply(
            &mut store,
            Action::TrimTaskTime {
                task_id: task.clone(),
                start,
                recorded_end,
                end,
            },
            at,
        );
        let after = store.snapshot("2026-10-30", at).unwrap();
        assert_eq!(after.active, before.active);
        assert_eq!(after.state.meta.plan, before.state.meta.plan);
        assert_eq!(after.task_times[&task].confirmed_millis, end - start);
        assert_eq!(after.state.allocations[0].state, "review_required");
        assert!(after
            .state
            .segments
            .iter()
            .filter(|s| s.activity.task_id.as_ref() == Some(&task))
            .all(|s| s.end.unwrap() <= end));
        assert!(store
            .state
            .segments
            .iter()
            .any(|s| s.id == tail.id && s.superseded));
        assert_eq!(store.state.audit.last().unwrap().kind, "trim_task_time");
        drop(store);
        let store = Store::open(dir.path()).unwrap();
        assert_eq!(
            store.snapshot("2026-10-30", at).unwrap().task_times[&task].confirmed_millis,
            end - start
        );
    }
}

#[test]
fn missed_pause_rejects_gaps_other_work_and_open_timers_atomically() {
    let (_dir, mut store, task) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 0),
    );
    apply(&mut store, Action::Stop, time(9, 10));
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 15),
    );
    apply(
        &mut store,
        Action::Start {
            activity: Activity {
                task_id: None,
                ..activity(&task)
            },
        },
        time(9, 30),
    );
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 35),
    );
    let before = store.state.clone();
    for (from, to, stop) in [
        (0, 30, 5),
        (15, 35, 20),
        (35, 45, 40),
        (15, 30, 15),
        (15, 30, 31),
        (15, 25, 20),
    ] {
        let result = store.execute_at(
            &id(),
            before.meta.version,
            Action::TrimTaskTime {
                task_id: task.clone(),
                start: time(9, from),
                recorded_end: time(9, to),
                end: time(9, stop),
            },
            time(9, 50),
        );
        assert!(result.is_err());
        assert_eq!(store.state, before);
    }
}

#[test]
fn day_view_includes_after_hours_actual_work() {
    let (_d, mut store, task) = setup();
    let empty = store.snapshot("2026-10-30", time(9, 0)).unwrap();
    assert_eq!(empty.view_start, time(0, 0));
    assert_eq!(empty.view_end, time(0, 0) + 86_400_000);
    apply(
        &mut store,
        Action::Manual {
            activity: activity(&task),
            start: time(22, 0),
            end: time(22, 30),
            approximate: false,
            replace_overlaps: false,
            reason: "Work after ordinary hours".into(),
        },
        time(23, 0),
    );
    let view = store.snapshot("2026-10-30", time(23, 0)).unwrap();
    assert_eq!(view.view_start, empty.view_start);
    assert_eq!(view.view_end, empty.view_end);
    assert_eq!(view.state.segments.len(), 1);
}
#[test]
fn full_day_views_follow_local_midnight_on_empty_days_and_clock_change_days() {
    let (_dir, mut store, _) = setup();
    for (zone, date, start, hours) in [
        ("Asia/Kolkata", "2026-11-21", "2026-11-20T18:30:00Z", 24),
        ("America/New_York", "2026-03-08", "2026-03-08T05:00:00Z", 23),
        ("America/New_York", "2026-11-01", "2026-11-01T04:00:00Z", 25),
    ] {
        store.state.meta.calendar.timezone = zone.into();
        store.state.meta.calendar.start_minute = 630;
        store.state.meta.calendar.end_minute = 1170;
        let before = store.state.clone();
        let expected = chrono::DateTime::parse_from_rfc3339(start)
            .unwrap()
            .timestamp_millis();
        let view = store.snapshot(date, expected).unwrap();
        assert_eq!(view.view_start, expected);
        assert_eq!(view.view_end, expected + hours * 3_600_000);
        assert_eq!(store.state, before);
        assert_eq!(view.state.meta.calendar, before.meta.calendar);
    }
}
#[test]
fn timeline_actual_duration_corrections_recompute_credit_and_reports_and_keep_plans() {
    for (from, end, credited) in [
        (time(9, 0) + 12345, time(9, 15) + 12345, 900),
        (time(9, 0) + 12345, time(9, 45) + 12345, 2700),
        (time(9, 15) + 12345, time(9, 45) + 12345, 1800),
    ] {
        let (_d, mut s, task) = setup();
        let plan = planner::current(&s.state, time(9, 0), "Baseline").unwrap();
        apply(
            &mut s,
            Action::ApplyPlan {
                extend_deadlines: None,
                blocks: plan.blocks,
                anchor: time(9, 0),
                reason: "Keep the accepted plan".into(),
            },
            time(9, 0),
        );
        apply(
            &mut s,
            Action::Manual {
                activity: activity(&task),
                start: time(9, 0) + 12345,
                end: time(9, 30) + 12345,
                approximate: false,
                replace_overlaps: false,
                reason: "Recorded work".into(),
            },
            time(10, 0),
        );
        let original = s.state.segments[0].clone();
        let accepted = s.state.meta.plan.clone();
        let commitment = s.state.tasks[0].original_deadline;
        let c = connection(&mut s);
        allocate(
            &mut s,
            &c,
            vec![original.id.clone()],
            "2026-10-30",
            time(10, 0),
        );
        let version = s.state.meta.version;
        let correction = Action::CorrectSegment {
            id: original.id.clone(),
            activity: original.activity.clone(),
            start: from,
            end,
            approximate: false,
            reason: "Reviewed timeline correction".into(),
        };
        apply(&mut s, correction.clone(), time(10, 0));
        assert!(s.state.segments[0].superseded);
        let current = s
            .state
            .segments
            .iter()
            .find(|r| !r.superseded)
            .unwrap()
            .clone();
        assert_eq!((current.start, current.end), (from, Some(end)));
        assert_eq!(current.supersedes, Some(original.id.clone()));
        assert_eq!(
            planner::remaining(&s.state.tasks[0], &s.state.segments, time(10, 0)),
            7200 - credited
        );
        let report = reports::report(&s.state, "2026-10-30", time(10, 0)).unwrap();
        assert_eq!(
            report
                .totals
                .iter()
                .find(|t| t.category == "focus")
                .unwrap()
                .seconds,
            credited
        );
        assert_eq!(s.state.meta.plan, accepted);
        assert_eq!(s.state.tasks[0].original_deadline, commitment);
        assert_eq!(s.state.allocations[0].state, "review_required");
        assert!(s
            .state
            .audit
            .iter()
            .any(|a| a.kind == "correct_segment" && a.reason == "Reviewed timeline correction"));
        let before = s.state.clone();
        assert!(s
            .execute_at(&id(), version, correction, time(10, 0))
            .is_err());
        assert_eq!(s.state, before);
        let bad = Action::CorrectSegment {
            id: current.id.clone(),
            activity: current.activity.clone(),
            start: from,
            end: time(10, 5),
            approximate: false,
            reason: "Cannot create future actual work".into(),
        };
        assert!(s
            .execute_at(&id(), s.state.meta.version, bad, time(10, 0))
            .is_err());
        assert_eq!(s.state, before);
    }
}
#[test]
fn backdated_work_before_estimate_checkpoint_is_not_credited_twice() {
    let (_d, mut s, t) = setup();
    let task = s.state.tasks[0].clone();
    apply(
        &mut s,
        Action::EditTask {
            description: None,
            auto_start: None,
            timer_mode: None,
            id: t.clone(),
            title: task.title,
            estimate_seconds: 3600,
            low_seconds: None,
            high_seconds: None,
            deadline: task.deadline,
            warn_if_overdue: None,
            status: "open".into(),
            reason: "Re-estimated".into(),
            priority: None,
            schedule: None,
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

#[test]
fn project_report_counts_only_activity_recorded_for_that_project() {
    let (_directory, mut store, task) = setup();
    let platform = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateProject {
            name: "Client / services".into(),
            color: "#3e8069".into(),
        },
        time(9, 0),
    );
    let client = store.state.projects[1].id.clone();
    for (start, title, project_id, task_id) in [
        (0, "Platform focus", None, Some(task)),
        (10, "Client call", Some(client.clone()), None),
        (20, "Unassigned work", None, None),
    ] {
        apply(
            &mut store,
            Action::Manual {
                activity: Activity {
                    title: title.into(),
                    category: "focus".into(),
                    project_id,
                    task_id,
                    notes: "Private note".into(),
                    manual_stop: None,
                },
                start: time(9, start),
                end: time(9, start + 10),
                approximate: false,
                replace_overlaps: false,
                reason: "Test fixture".into(),
            },
            time(10, 0),
        );
    }
    let date = "2026-10-30";
    let at = time(10, 0);
    let state = &store.state;
    let unfiltered = reports::report(state, date, at).unwrap();
    let project = reports::resolve_project(state, Some(&platform)).unwrap();
    let scoped = reports::scoped_report(state, date, at, project).unwrap();
    assert_eq!(unfiltered.totals[0].seconds, 1800);
    assert_eq!(scoped.totals[0].seconds, 600);
    assert_eq!(scoped.project_id, Some(platform));
    assert!(scoped.text.contains("Platform focus"));
    assert!(scoped.text.contains("Task A"));
    for excluded in ["Client call", "Unassigned work", "Private note"] {
        assert!(!scoped.text.contains(excluded));
    }
    let client = reports::resolve_project(state, Some(&client)).unwrap();
    let download =
        reports::download(state, date, at, ReportFile::Excel { text: None }, client).unwrap();
    assert_eq!(
        download.name,
        "open-work-report-2026-10-30-client-services.xlsx"
    );
    assert!(download.bytes.starts_with(b"PK"));
    assert!(reports::resolve_project(state, Some("unknown")).is_err());
}

#[test]
fn fixed_meeting_and_commitment_revisions_preserve_baseline() {
    let (_d, mut s, t) = setup();
    apply(
        &mut s,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![],
            anchor: time(9, 0),
            reason: "First commitment".into(),
        },
        time(9, 0),
    );
    let baseline = s.state.meta.baseline_blocks.clone();
    apply(
        &mut s,
        Action::SaveEvent {
            id: None,
            title: "Client meeting".into(),
            start: time(10, 0),
            end: time(10, 30),
            archived: false,
            reason: "Client reserved this time".into(),
        },
        time(9, 0),
    );
    let forecast = planner::current(&s.state, time(9, 0), "After meeting").unwrap();
    assert_eq!(forecast.forecasts[0].finish, Some(time(11, 30)));
    assert_eq!(forecast.forecasts[0].shift_seconds, 1800);
    assert!(forecast
        .blocks
        .iter()
        .all(|b| b.end <= time(10, 0) || b.start >= time(10, 30)));
    apply(
        &mut s,
        Action::EditTask {
            description: None,
            auto_start: None,
            timer_mode: None,
            id: t,
            title: "Task A".into(),
            estimate_seconds: 7200,
            low_seconds: None,
            high_seconds: None,
            deadline: Some(time(12, 0)),
            warn_if_overdue: None,
            status: "open".into(),
            reason: "Manager approved new commitment".into(),
            priority: None,
            schedule: None,
        },
        time(9, 0),
    );
    assert_eq!(s.state.tasks[0].original_deadline, Some(time(11, 0)));
    assert_eq!(s.state.tasks[0].deadline, Some(time(12, 0)));
    assert_eq!(s.state.meta.baseline_blocks, baseline);
}

#[test]
fn unsupported_database_schema_is_preserved() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("open-work.sqlite");
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch("CREATE TABLE schema_versions(version INTEGER PRIMARY KEY); INSERT INTO schema_versions VALUES(99);").unwrap();
    drop(conn);
    let before = std::fs::read(&path).unwrap();
    assert!(Store::open(dir.path()).is_err());
    assert_eq!(std::fs::read(path).unwrap(), before);
}

#[test]
fn csv_does_not_export_an_open_or_unreviewed_timer_gap() {
    let (_d, mut s, t) = setup();
    apply(
        &mut s,
        Action::Start {
            activity: activity(&t),
        },
        time(9, 0),
    );
    s.state.meta.recovery_required = true;
    s.state.meta.heartbeat = time(9, 30);
    let csv = open_work::reports::csv(&s.state, "2026-10-30", time(18, 0)).unwrap();
    assert_eq!(csv.lines().count(), 1);
    let report = open_work::reports::report(&s.state, "2026-10-30", time(18, 0)).unwrap();
    assert_eq!(report.totals[0].seconds, 1800);
}

#[test]
fn applying_live_preview_preserves_subsecond_capacity_across_lunch() {
    let (_d, mut store, _) = setup();
    let anchor = time(12, 15) + 123;
    let preview = planner::preview(&store.state, anchor, &[], "Live preview").unwrap();
    assert!(preview.conflicts.is_empty());
    assert_eq!(preview.blocks.len(), 2);
    let finish = preview.forecasts[0].finish.unwrap();
    assert_eq!(
        planner::working_seconds(&store.state.meta.calendar, anchor, finish),
        7200
    );
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: preview.blocks,
            anchor,
            reason: "Apply live preview".into(),
        },
        anchor,
    );
    assert_eq!(store.state.meta.plan.len(), 2);
}

#[test]
fn repeated_start_preserves_one_continuous_session_and_its_history() {
    let (_dir, mut store, task) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(9, 0),
    );
    let original = store.state.clone();
    // Distinct operation IDs model repeated clicks, not a network retry.
    for minute in [1, 2, 5] {
        apply(
            &mut store,
            Action::Start {
                activity: activity(&task),
            },
            time(9, minute),
        );
    }
    assert_eq!(store.state, original);
    assert_eq!(actions::active(&store.state).unwrap().start, time(9, 0));
    apply(&mut store, Action::Stop, time(9, 30));
    assert_eq!(store.state.segments.len(), 1);
    assert_eq!(store.state.segments[0].end, Some(time(9, 30)));
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, time(9, 30)),
        5400
    );

    // An intentional category switch still closes/opens at the same boundary.
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        time(10, 0),
    );
    let mut meeting = activity(&task);
    meeting.category = "meeting".into();
    apply(
        &mut store,
        Action::Start { activity: meeting },
        time(10, 15),
    );
    assert_eq!(store.state.segments.len(), 3);
    assert_eq!(store.state.segments[1].end, Some(time(10, 15)));
    assert_eq!(actions::active(&store.state).unwrap().start, time(10, 15));
}

#[test]
fn explicit_future_start_is_separate_from_due_date_and_persists_on_the_selected_day() {
    let (_dir, mut store, _) = setup();
    let monday = Utc
        .with_ymd_and_hms(2026, 11, 2, 11, 0, 0)
        .unwrap()
        .timestamp_millis();
    let project_id = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![],
            anchor: time(9, 0),
            reason: "Existing plan".into(),
        },
        time(9, 0),
    );
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: None,
            timer_mode: None,
            project_id,
            title: "Deploy feature".into(),
            estimate_seconds: 1800,
            deadline: Some(monday),
            warn_if_overdue: None,
            priority: "normal".into(),
            planned_start: None,
        },
        time(9, 0),
    );
    let task = store.state.tasks[1].clone();
    let automatic = planner::current(&store.state, time(9, 0), "Automatic").unwrap();
    assert!(
        automatic
            .forecasts
            .iter()
            .find(|f| f.task_id == task.id)
            .unwrap()
            .finish
            .unwrap()
            < monday
    );
    let before = store.state.clone();
    let preview = timeline::schedule_task(&store.state, time(9, 0), &task.id, monday).unwrap();
    assert_eq!(store.state, before); // Cancel/preview makes no durable changes.
    let reservation = preview
        .blocks
        .iter()
        .find(|b| b.task_id == task.id)
        .unwrap();
    assert_eq!(
        (reservation.start, reservation.end),
        (monday, monday + 1_800_000)
    );
    apply(
        &mut store,
        Action::ApplyTimeline {
            extend_deadlines: vec![],
            edit: preview.edit.unwrap(),
            anchor: preview.anchor,
            reason: preview.reason,
        },
        time(9, 0),
    );
    let mut scheduled_task = task.clone();
    scheduled_task.planned_start = Some(monday);
    scheduled_task.version += 1;
    assert_eq!(store.state.tasks[1], scheduled_task); // No deadline/estimate rewrite.
    assert!(store.state.segments.is_empty());
    let snapshot = store.snapshot("2026-11-02", time(9, 0)).unwrap();
    let placed = snapshot
        .state
        .meta
        .plan
        .iter()
        .find(|b| b.task_id == task.id)
        .unwrap();
    assert!(placed.start >= snapshot.view_start && placed.end <= snapshot.view_end);
    let forecast = snapshot
        .forecast
        .forecasts
        .iter()
        .find(|f| f.task_id == task.id)
        .unwrap();
    assert_eq!(forecast.finish, Some(monday + 1_800_000));
    assert_eq!(forecast.late_seconds, 1800); // A real finish-by deadline is still separate.
    let reflow = planner::current(&store.state, time(10, 0), "Later forecast").unwrap();
    assert_eq!(
        reflow
            .forecasts
            .iter()
            .find(|f| f.task_id == task.id)
            .unwrap()
            .finish,
        Some(monday + 1_800_000)
    );
}

#[test]
fn scheduled_remaining_work_skips_breaks_fixed_events_and_other_manual_reservations() {
    let (_dir, mut store, task) = setup();
    let monday = Utc
        .with_ymd_and_hms(2026, 11, 2, 12, 30, 0)
        .unwrap()
        .timestamp_millis();
    let project_id = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: None,
            timer_mode: None,
            project_id,
            title: "Protected work".into(),
            estimate_seconds: 1800,
            deadline: None,
            warn_if_overdue: None,
            priority: "normal".into(),
            planned_start: None,
        },
        time(9, 0),
    );
    let protected = Block {
        id: id(),
        task_id: store.state.tasks[1].id.clone(),
        start: monday + 5_400_000,
        end: monday + 7_200_000,
        pinned: true,
        manual: true,
    };
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![protected.clone()],
            anchor: time(9, 0),
            reason: "Protected placement".into(),
        },
        time(9, 0),
    );
    apply(
        &mut store,
        Action::SaveEvent {
            id: None,
            title: "Fixed meeting".into(),
            start: monday + 9_000_000,
            end: monday + 10_800_000,
            archived: false,
            reason: "Calendar event".into(),
        },
        time(9, 0),
    );
    let preview = timeline::schedule_task(&store.state, time(9, 0), &task, monday).unwrap();
    assert!(preview.conflicts.is_empty());
    assert!(preview.blocks.contains(&protected));
    let parts: Vec<_> = preview
        .blocks
        .iter()
        .filter(|b| b.task_id == task)
        .map(|b| (b.start - monday, b.end - monday))
        .collect();
    assert_eq!(
        parts,
        vec![
            (0, 1_800_000),
            (7_200_000, 9_000_000),
            (10_800_000, 14_400_000)
        ]
    );
    assert_eq!(
        preview
            .forecasts
            .iter()
            .find(|f| f.task_id == task)
            .unwrap()
            .finish,
        Some(monday + 14_400_000)
    );
}

#[test]
fn explicit_schedule_rejects_unavailable_starts_and_preserves_task_pins() {
    let (_dir, mut store, task) = setup();
    let before = store.state.clone();
    for start in [time(8, 0), time(13, 15), time(9, 0) + 100 * 86_400_000] {
        assert!(timeline::schedule_task(&store.state, time(9, 0), &task, start).is_err());
    }
    let preview = timeline::schedule_task(&store.state, time(9, 0), &task, time(20, 0)).unwrap();
    assert_eq!(preview.outside_hours.unwrap().finish, time(22, 0));
    assert_eq!(preview.blocks[0].start, time(20, 0));
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![Block {
                id: id(),
                task_id: task.clone(),
                start: time(10, 0),
                end: time(12, 0),
                pinned: true,
                manual: true,
            }],
            anchor: time(9, 0),
            reason: "Pinned work".into(),
        },
        time(9, 0),
    );
    let pinned = store.state.clone();
    assert!(timeline::schedule_task(&store.state, time(9, 0), &task, time(15, 0)).is_err());
    assert_eq!(store.state, pinned);
}
