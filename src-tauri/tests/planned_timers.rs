use open_work::{actions, model::*, planner, store::Store, timeline};
const AT: i64 = 1_793_343_600_000;
fn apply(store: &mut Store, action: Action, at: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, at)
        .unwrap();
}
fn setup() -> (tempfile::TempDir, Store, Activity) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "UTC".into(),
                accepted: true,
                start_minute: 0,
                end_minute: 1440,
                workdays: vec![1, 2, 3, 4, 5, 6, 7],
                break_start: 0,
                break_end: 0,
                ..Calendar::default()
            },
        },
        AT,
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Planned timer fixture".into(),
            color: "#648ed6".into(),
        },
        AT,
    );
    let project_id = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id: project_id.clone(),
            title: "Planned work".into(),
            estimate_seconds: 3600,
            deadline: Some(AT + 1800000),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Planned),
            auto_start: Some(false),
            planned_start: Some(AT),
        },
        AT,
    );
    let activity = Activity {
        task_id: Some(store.state.tasks[0].id.clone()),
        project_id: Some(project_id),
        title: "Planned work".into(),
        category: "focus".into(),
        notes: String::new(),
        manual_stop: None,
    };
    (dir, store, activity)
}
fn coffee() -> TimelineEdit {
    TimelineEdit::Break {
        entry: PlannedBreak {
            id: format!("break-{}", id()),
            title: "Coffee".into(),
            break_type: "coffee".into(),
            preferred_start: AT + 1800000,
            start: AT + 1800000,
            end: AT + 3000000,
            mode: "at_time".into(),
            archived: false,
        },
    }
}
#[test]
fn break_moves_planned_cutoff_without_changing_effort_deadline_or_actuals() {
    let (_dir, mut store, activity) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT,
    );
    let before = store.state.clone();
    let edit = coffee();
    let preview = timeline::preview(&store.state, AT + 600000, &edit).unwrap();
    assert!(preview.conflicts.is_empty());
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: AT + 600000,
            extend_deadlines: vec![],
            reason: "Keep coffee time".into(),
        },
        AT + 600000,
    );
    assert_eq!(
        actions::activity_timer_limit(&store.state, &activity),
        Some(AT + 4800000)
    );
    assert_eq!(store.state.tasks[0], before.tasks[0]);
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    store.state.meta.heartbeat = AT + 3600000;
    assert!(!store.service_timers(AT + 3600000).unwrap());
    assert!(actions::active(&store.state).is_some());
    store.state.meta.heartbeat = AT + 4800000;
    assert!(store.service_timers(AT + 4800100).unwrap());
    assert_eq!(store.state.segments[0].end, Some(AT + 4800000));
    assert!(store.state.tasks[0].plannable());
    assert!(store
        .state
        .audit
        .iter()
        .any(|entry| entry.kind == "stop_at_timer_limit"));
    assert!(store
        .state
        .audit
        .iter()
        .any(|e| e.kind == "task_auto_stopped" && e.reason.contains("planned finish")));
}
#[test]
fn resize_matches_future_reserved_effort_including_legacy_buffer_and_preserves_history() {
    let (_dir, mut store, activity) = setup();
    let original = store.state.meta.plan[0].clone();
    // Simulate an accepted older buffer without changing the original estimate.
    let mut buffer = original.clone();
    buffer.end += 3600000;
    apply(
        &mut store,
        Action::ApplyPlan {
            blocks: vec![buffer.clone()],
            anchor: AT,
            reason: "Reserve buffer".into(),
            extend_deadlines: None,
        },
        AT,
    );
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT,
    );
    let before = store.state.clone();
    let mut changed = buffer.clone();
    changed.end += 600000;
    let edit = TimelineEdit::TaskTime {
        original: buffer,
        block: changed,
        revise_estimate: true,
        split: false,
        extend_hours: None,
    };
    let preview = timeline::preview(&store.state, AT + 600000, &edit).unwrap();
    assert_eq!(preview.task_changes[0].estimate_seconds, 7200);
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: AT + 600000,
            extend_deadlines: vec![],
            reason: "Extend future work".into(),
        },
        AT + 600000,
    );
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, AT + 600000),
        7200
    );
    assert_eq!(
        actions::activity_timer_limit(&store.state, &activity),
        Some(AT + 7800000)
    );
    assert_eq!(store.state.tasks[0].deadline, before.tasks[0].deadline);
    assert_eq!(store.state.tasks[0].original_seconds, 3600);
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    // Contraction also reduces work, with no automatic continuation from the old estimate.
    let original = store.state.meta.plan[0].clone();
    let mut changed = original.clone();
    changed.end = AT + 1800000;
    let edit = TimelineEdit::TaskTime {
        original,
        block: changed,
        revise_estimate: true,
        split: false,
        extend_hours: None,
    };
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: AT + 600000,
            extend_deadlines: vec![],
            reason: "Reduce future work".into(),
        },
        AT + 600000,
    );
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, AT + 600000),
        1200
    );
    assert_eq!(store.state.meta.plan.len(), 1);
}
#[test]
fn recorded_coffee_pauses_work_and_resumes_without_creating_future_actuals() {
    let (_dir, mut store, activity) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT,
    );
    let TimelineEdit::Break { entry } = coffee() else {
        unreachable!()
    };
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: TimelineEdit::Break {
                entry: entry.clone(),
            },
            anchor: AT + 600000,
            extend_deadlines: vec![],
            reason: "Plan coffee".into(),
        },
        AT + 600000,
    );
    let plan = store.state.meta.plan.clone();
    let estimate = store.state.tasks[0].clone();
    apply(
        &mut store,
        Action::StartBreak { id: entry.id },
        AT + 1800000,
    );
    assert_eq!(store.state.segments[0].end, Some(AT + 1800000));
    assert_eq!(
        actions::active(&store.state).unwrap().activity.category,
        "break"
    );
    assert_eq!(actions::active(&store.state).unwrap().start, AT + 1800000);
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, AT + 3000000),
        1800
    );
    assert!(store.state.interruptions.is_empty());
    apply(
        &mut store,
        Action::Finish {
            resume: true,
            recovery: false,
        },
        AT + 3000000,
    );
    assert_eq!(store.state.segments[1].end, Some(AT + 3000000));
    assert_eq!(actions::active(&store.state).unwrap().start, AT + 3000000);
    assert_eq!(actions::active(&store.state).unwrap().activity, activity);
    assert_eq!(store.state.meta.plan, plan);
    assert_eq!(store.state.tasks[0], estimate);
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, AT + 3300000),
        1500
    );
}
#[test]
fn planned_limit_requires_a_reservation_and_failed_removal_rolls_back() {
    let (_dir, mut store, activity) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT,
    );
    let before = store.state.clone();
    let task = store.state.tasks[0].clone();
    let remove = || Action::EditTask {
        description: None,
        auto_start: Some(false),
        id: task.id.clone(),
        title: task.title.clone(),
        estimate_seconds: task.estimate_seconds,
        low_seconds: None,
        high_seconds: None,
        deadline: task.deadline,
        warn_if_overdue: None,
        status: "open".into(),
        reason: "Remove reservation".into(),
        timer_mode: None,
        priority: None,
        schedule: Some(TaskSchedule::Backlog),
    };
    assert!(store
        .execute_at(&id(), before.meta.version, remove(), AT)
        .is_err());
    assert_eq!(store.state, before);
    apply(&mut store, Action::Stop, AT + 1000);
    apply(&mut store, remove(), AT + 1000);
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::Start { activity },
            AT + 2000
        )
        .is_err());
}
#[test]
fn planned_gap_recovery_caps_all_resolutions_and_never_restarts_expired_work() {
    for mode in ["continue", "split", "stop"] {
        let (_dir, mut store, activity) = setup();
        apply(&mut store, Action::Start { activity }, AT);
        store.state.meta.heartbeat = AT + 300000;
        store.state.meta.recovery_required = true;
        apply(
            &mut store,
            Action::ResolveGap { mode: mode.into() },
            AT + 7200000,
        );
        assert!(actions::active(&store.state).is_none());
        assert_eq!(
            store.state.segments[0].end,
            Some(if mode == "continue" {
                AT + 3600000
            } else {
                AT + 300000
            })
        );
    }
}
#[test]
fn schema_six_upgrade_preserves_choices_and_rolls_back_with_a_consistent_backup() {
    for fail in [false, true] {
        let (dir, mut store, _) = setup();
        let task = store.state.tasks[0].clone();
        apply(
            &mut store,
            Action::EditTask {
                description: None,
                auto_start: None,
                id: task.id,
                title: task.title,
                estimate_seconds: task.estimate_seconds,
                low_seconds: None,
                high_seconds: None,
                deadline: task.deadline,
                warn_if_overdue: None,
                status: task.status,
                reason: "Keep existing deadline policy".into(),
                timer_mode: Some(TimerMode::Deadline),
                priority: None,
                schedule: None,
            },
            AT,
        );
        let before = store.state.clone();
        store
            .conn
            .execute("DELETE FROM schema_versions WHERE version>=7", [])
            .unwrap();
        if fail {
            store.conn.execute_batch("CREATE TRIGGER fail_planned BEFORE INSERT ON schema_versions WHEN NEW.version=7 BEGIN SELECT RAISE(ABORT,'fixture failure'); END;").unwrap();
        }
        drop(store);
        let result = Store::open(dir.path());
        if fail {
            assert!(result.is_err());
            let conn = rusqlite::Connection::open(dir.path().join("open-work.sqlite")).unwrap();
            assert_eq!(
                conn.query_row("SELECT max(version) FROM schema_versions", [], |r| r
                    .get::<_, i64>(0))
                    .unwrap(),
                6
            );
        } else {
            let mut upgraded = result.unwrap();
            assert_eq!(upgraded.state.tasks, before.tasks);
            assert_eq!(upgraded.state.meta.plan, before.meta.plan);
            assert_eq!(
                upgraded.state.meta.baseline_blocks,
                before.meta.baseline_blocks
            );
            let backup = upgraded.backup().unwrap();
            assert!(upgraded
                .handle(Request::Restore { path: backup })
                .error
                .is_none());
            assert_eq!(upgraded.state.tasks, before.tasks);
            let legacy = std::fs::read_dir(dir.path().join("backups"))
                .unwrap()
                .filter_map(Result::ok)
                .map(|e| e.path())
                .find(|path| {
                    path.extension().is_some_and(|e| e == "sqlite")
                        && rusqlite::Connection::open_with_flags(
                            path,
                            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
                        )
                        .unwrap()
                        .query_row("SELECT max(version) FROM schema_versions", [], |r| {
                            r.get::<_, i64>(0)
                        })
                        .unwrap()
                            == 6
                })
                .unwrap();
            assert!(upgraded
                .handle(Request::Restore {
                    path: legacy.to_string_lossy().into_owned()
                })
                .error
                .is_none());
            assert_eq!(upgraded.state.tasks, before.tasks);
            assert_eq!(upgraded.state.meta.plan, before.meta.plan);
            assert_eq!(
                upgraded
                    .conn
                    .query_row("SELECT max(version) FROM schema_versions", [], |r| r
                        .get::<_, i64>(0))
                    .unwrap(),
                15
            );
        }
        assert!(std::fs::read_dir(dir.path().join("backups"))
            .unwrap()
            .next()
            .is_some());
    }
}

#[test]
fn reopening_planned_work_keeps_its_cutoff_and_requires_explicit_gap_review() {
    let (dir, mut store, activity) = setup();
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT,
    );
    let baseline = store.state.meta.baseline_blocks.clone();
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert!(store.state.meta.recovery_required);
    assert_eq!(
        actions::activity_timer_limit(&store.state, &activity),
        Some(AT + 3600000)
    );
    assert!(!store.service_timers(AT + 7200000).unwrap());
    assert!(actions::active(&store.state).is_some());
    apply(
        &mut store,
        Action::ResolveGap {
            mode: "continue".into(),
        },
        AT + 7200000,
    );
    assert_eq!(store.state.segments[0].end, Some(AT + 3600000));
    assert_eq!(store.state.meta.baseline_blocks, baseline);
}

#[test]
fn background_worker_stops_at_planned_finish_without_renderer_requests() {
    use std::sync::{Arc, Mutex};
    let (_dir, mut store, activity) = setup();
    let at = now();
    let task = store.state.tasks[0].clone();
    apply(
        &mut store,
        Action::EditTask {
            description: None,
            auto_start: None,
            id: task.id,
            title: task.title,
            estimate_seconds: 3,
            low_seconds: None,
            high_seconds: None,
            deadline: None,
            warn_if_overdue: None,
            status: "open".into(),
            reason: "Three second worker fixture".into(),
            timer_mode: None,
            priority: None,
            schedule: Some(TaskSchedule::Start {
                at,
                extend_hours: None,
            }),
        },
        at,
    );
    apply(&mut store, Action::Start { activity }, at);
    let shared = Arc::new(Mutex::new(store));
    let (send, recv) = std::sync::mpsc::channel();
    let worker = open_work::timer::spawn_worker(Arc::downgrade(&shared), move |r| {
        let _ = send.send(r);
    });
    recv.recv_timeout(std::time::Duration::from_secs(8))
        .unwrap()
        .unwrap();
    {
        let store = shared.lock().unwrap();
        assert!(actions::active(&store.state).is_none());
        assert_eq!(store.state.segments[0].end, Some(at + 3000));
    }
    drop(shared);
    worker.join().unwrap();
}

#[test]
fn break_pause_survives_reopen_and_ending_it_leaves_other_work_running() {
    let (dir, mut store, activity) = setup();
    let TimelineEdit::Break { entry } = coffee() else {
        unreachable!()
    };
    let break_id = entry.id.clone();
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: TimelineEdit::Break { entry },
            anchor: AT,
            extend_deadlines: vec![],
            reason: "Plan coffee".into(),
        },
        AT,
    );
    let before = store.state.clone();
    let mut metadata = serde_json::to_value(&before.meta).unwrap();
    metadata.as_object_mut().unwrap().remove("paused_break_ids");
    store
        .conn
        .execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [metadata.to_string()],
        )
        .unwrap();
    store
        .conn
        .execute("DELETE FROM schema_versions WHERE version>=9", [])
        .unwrap();
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert_eq!(store.state, before);
    let version = |conn: &rusqlite::Connection| {
        conn.query_row("SELECT max(version) FROM schema_versions", [], |row| {
            row.get::<_, i64>(0)
        })
        .unwrap()
    };
    assert_eq!(version(&store.conn), 15);
    assert!(std::fs::read_dir(dir.path().join("backups"))
        .unwrap()
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
        .any(|entry| version(&rusqlite::Connection::open(entry.path()).unwrap()) == 8));
    let start = || Action::StartBreak {
        id: break_id.clone(),
    };
    let pause = || Action::PauseBreak {
        id: break_id.clone(),
    };
    apply(&mut store, start(), AT + 1000);
    apply(&mut store, pause(), AT + 2000);
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.segments[0].end, Some(AT + 2000));
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert_eq!(store.state.meta.paused_break_ids, vec![break_id.clone()]);
    assert!(!store.state.meta.recovery_required);
    apply(&mut store, start(), AT + 5000);
    assert!(store.state.meta.paused_break_ids.is_empty());
    assert_eq!(actions::active(&store.state).unwrap().start, AT + 5000);
    apply(&mut store, pause(), AT + 6000);
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT + 7000,
    );
    apply(
        &mut store,
        Action::EndPausedBreak { id: break_id },
        AT + 8000,
    );
    assert_eq!(actions::active(&store.state).unwrap().activity, activity);
    assert!(store.state.meta.paused_break_ids.is_empty());
    assert_eq!(store.state.segments[1].end, Some(AT + 6000));
    assert_eq!(store.state.breaks, before.breaks);
    assert_eq!(store.state.meta.plan, before.meta.plan);
}

#[test]
fn a_task_can_resume_manually_after_its_planned_finish() {
    let (dir, mut store, activity) = setup();
    let task_id = activity.task_id.clone().unwrap();
    let plan = store.state.meta.plan.clone();
    let finish = plan.iter().map(|block| block.end).max().unwrap();
    let task = store.state.tasks[0].clone();
    let resume = Action::ResumeTaskManually { task_id };
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        finish - 5000,
    );
    apply(&mut store, Action::StopAtDeadline, finish);
    let first = store.state.segments[0].clone();
    assert_eq!(first.end, Some(finish));

    // A legacy install retains the previous timed session through the upgrade.
    store
        .conn
        .execute("DELETE FROM schema_versions WHERE version>=10", [])
        .unwrap();
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert!(std::fs::read_dir(dir.path().join("backups"))
        .unwrap()
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
        .any(|entry| rusqlite::Connection::open(entry.path())
            .unwrap()
            .query_row("SELECT max(version) FROM schema_versions", [], |row| row
                .get::<_, i64>(0))
            .unwrap()
            == 9));

    let after_gap = finish + 60_000;
    let mut ordinary_activity = activity.clone();
    ordinary_activity.manual_stop = Some(true);
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::Start {
                activity: ordinary_activity
            },
            after_gap
        )
        .is_err());
    apply(&mut store, resume, after_gap);
    assert_eq!(store.state.segments[0], first);
    let second = actions::active(&store.state).unwrap();
    assert_eq!(second.start, after_gap);
    assert_eq!(second.activity.manual_stop, Some(true));
    assert!(actions::due_timer_limit(&store.state, after_gap + 5000).is_none());

    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert!(store.state.meta.recovery_required);
    apply(
        &mut store,
        Action::ResolveGap {
            mode: "split".into(),
        },
        after_gap + 8000,
    );
    assert_eq!(store.state.segments[1].end, Some(after_gap));
    assert_eq!(
        actions::active(&store.state).unwrap().start,
        after_gap + 8000
    );
    assert!(actions::due_timer_limit(&store.state, after_gap + 9000).is_none());
    apply(&mut store, Action::Stop, after_gap + 10_000);
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.tasks[0], task);
    assert_eq!(store.state.meta.plan, plan);
}
