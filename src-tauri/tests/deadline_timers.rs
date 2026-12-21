use open_work::{actions, model::*, planner, store::Store, timer};
use std::sync::{Arc, Mutex};
const START: i64 = 1_793_343_600_000; // 2026-10-30 09:00 UTC
fn apply(store: &mut Store, action: Action, at: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, at)
        .unwrap();
}
fn setup(mode: TimerMode, deadline: Option<i64>, at: i64) -> (tempfile::TempDir, Store, Activity) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "UTC".into(),
                accepted: true,
                ..Calendar::default()
            },
        },
        at,
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Deadline fixture".into(),
            color: "#648ed6".into(),
        },
        at,
    );
    let project = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: None,
            project_id: project.clone(),
            title: "Bounded work".into(),
            estimate_seconds: 600,
            deadline,
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(mode),
            planned_start: None,
        },
        at,
    );
    let activity = Activity {
        title: "Bounded work".into(),
        task_id: Some(store.state.tasks[0].id.clone()),
        project_id: Some(project),
        category: "focus".into(),
        notes: String::new(),
        manual_stop: None,
    };
    (dir, store, activity)
}
fn edit(store: &mut Store, due: Option<i64>, mode: Option<TimerMode>, at: i64) {
    let task = store.state.tasks[0].clone();
    let remaining = planner::remaining(&task, &store.state.segments, at);
    apply(
        store,
        Action::EditTask {
            description: None,
            auto_start: None,
            id: task.id,
            title: task.title,
            estimate_seconds: remaining,
            low_seconds: None,
            high_seconds: None,
            deadline: due,
            warn_if_overdue: None,
            status: "open".into(),
            reason: "Reviewed timer limit".into(),
            timer_mode: mode,
            priority: None,
            schedule: None,
        },
        at,
    );
}
#[test]
fn deadline_stop_is_exact_durable_audited_and_does_not_complete_the_task() {
    let due = START + 10_123;
    let (dir, mut store, activity) = setup(TimerMode::Deadline, Some(due), START);
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        START,
    );
    let version = store.state.meta.version;
    assert!(!store.service_timers(due - 1).unwrap());
    assert!(store.service_timers(due + 2_000).unwrap());
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.segments[0].end, Some(due));
    assert_eq!(store.state.tasks[0].status, "open");
    assert_eq!(store.state.tasks[0].original_deadline, Some(due));
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, due),
        590
    );
    assert_eq!(
        store
            .state
            .audit
            .iter()
            .filter(|a| a.kind == "task_auto_stopped")
            .count(),
        1
    );
    assert!(!store.service_timers(due + 3_000).unwrap());
    let before = store.state.clone();
    assert!(store
        .execute_at(&id(), version, Action::Stop, due + 4_000)
        .is_err());
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::Start { activity },
            due + 4_000
        )
        .is_err());
    assert_eq!(store.state, before);
    drop(store);
    let reopened = Store::open(dir.path()).unwrap();
    assert_eq!(reopened.state.segments[0].end, Some(due));
    assert!(!reopened.state.meta.recovery_required);
}
#[test]
fn standard_tasks_do_not_stop_and_deadline_changes_or_manual_mode_take_effect() {
    for manual in [false, true] {
        let (_d, mut store, activity) = setup(TimerMode::Deadline, Some(START + 10_000), START);
        apply(&mut store, Action::Start { activity }, START);
        edit(
            &mut store,
            Some(START + 20_000),
            if manual {
                Some(TimerMode::Manual)
            } else {
                None
            },
            START + 5_000,
        );
        store.service_timers(START + 12_000).unwrap();
        assert!(actions::active(&store.state).is_some());
        store.service_timers(START + 21_000).unwrap();
        assert_eq!(actions::active(&store.state).is_some(), manual);
        if !manual {
            assert_eq!(store.state.segments[0].end, Some(START + 20_000));
        }
        assert_eq!(store.state.tasks[0].original_deadline, Some(START + 10_000));
    }
    let (_d, mut store, activity) = setup(TimerMode::Manual, Some(START + 10_000), START);
    apply(&mut store, Action::Start { activity }, START);
    store.service_timers(START + 20_000).unwrap();
    assert!(actions::active(&store.state).is_some());
}
#[test]
fn an_expired_displaced_task_does_not_stop_other_work_or_resume_after_interruption() {
    let (_d, mut store, activity) = setup(TimerMode::Deadline, Some(START + 10_000), START);
    apply(&mut store, Action::Start { activity }, START);
    apply(
        &mut store,
        Action::Interrupt {
            title: "Other work".into(),
            category: "support".into(),
            reason: "Help a teammate".into(),
            requester: String::new(),
            estimated_seconds: 30,
            task_id: None,
        },
        START + 5_000,
    );
    store.service_timers(START + 12_000).unwrap();
    assert_eq!(
        actions::active(&store.state).unwrap().activity.title,
        "Other work"
    );
    apply(
        &mut store,
        Action::Finish {
            resume: true,
            recovery: false,
        },
        START + 15_000,
    );
    assert!(actions::active(&store.state).is_none());
    assert!(store.state.meta.resume_stack.is_empty());
    assert_eq!(store.state.segments[0].end, Some(START + 5_000));
    assert_eq!(store.state.segments[1].end, Some(START + 15_000));
}
#[test]
fn uncertain_gaps_require_review_and_every_resolution_respects_the_deadline() {
    for mode in ["continue", "stop", "split"] {
        let (dir, mut store, activity) = setup(TimerMode::Deadline, Some(START + 10_000), START);
        apply(&mut store, Action::Start { activity }, START);
        // Reopening must keep the existing restart-gap review contract.
        drop(store);
        let mut store = Store::open(dir.path()).unwrap();
        store.service_timers(START + 120_000).unwrap();
        assert!(store.state.meta.recovery_required);
        assert!(actions::active(&store.state).is_some());
        apply(
            &mut store,
            Action::ResolveGap { mode: mode.into() },
            START + 120_000,
        );
        assert!(!store.state.meta.recovery_required);
        assert!(actions::active(&store.state).is_none());
        assert!(store
            .state
            .segments
            .iter()
            .all(|s| s.end.is_some_and(|end| end <= START + 10_000)));
        if mode == "continue" {
            assert_eq!(store.state.segments[0].end, Some(START + 10_000));
        }
    }
}
#[test]
fn rejected_deadline_stop_rolls_back_and_retry_records_one_stop() {
    let (_d, mut store, activity) = setup(TimerMode::Deadline, Some(START + 10_000), START);
    apply(&mut store, Action::Start { activity }, START);
    let before = store.state.clone();
    store.conn.execute_batch("CREATE TRIGGER reject_stop BEFORE UPDATE OF data ON entities WHEN NEW.kind='segment' BEGIN SELECT RAISE(ABORT,'fixture rejects stop'); END;").unwrap();
    assert!(store.service_timers(START + 10_500).is_err());
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(store.state.audit, before.audit);
    assert_eq!(store.state.meta.version, before.meta.version);
    store
        .conn
        .execute_batch("DROP TRIGGER reject_stop")
        .unwrap();
    store.service_timers(START + 11_000).unwrap();
    assert_eq!(store.state.segments[0].end, Some(START + 10_000));
    assert_eq!(
        store
            .state
            .audit
            .iter()
            .filter(|a| a.kind == "task_auto_stopped")
            .count(),
        1
    );
}
#[test]
fn background_worker_stops_without_renderer_requests() {
    let at = now();
    let due = at + 1_700;
    let (_d, mut store, activity) = setup(TimerMode::Deadline, Some(due), at);
    apply(&mut store, Action::Start { activity }, at);
    let shared = Arc::new(Mutex::new(store));
    let (send, receive) = std::sync::mpsc::channel();
    let worker = timer::spawn_worker(Arc::downgrade(&shared), move |outcome| {
        let _ = send.send(outcome);
    });
    receive
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap()
        .unwrap();
    {
        let store = shared.lock().unwrap();
        assert!(actions::active(&store.state).is_none());
        assert_eq!(store.state.segments[0].end, Some(due));
    }
    drop(shared);
    worker.join().unwrap();
}
#[test]
fn schema_two_upgrade_preserves_manual_defaults_and_failure_preserves_database() {
    for fail in [false, true] {
        let (dir, store, _) = setup(TimerMode::Manual, Some(START + 10_000), START);
        let task = store.state.tasks[0].clone();
        let mut legacy = serde_json::to_value(&task).unwrap();
        legacy.as_object_mut().unwrap().remove("timer_mode");
        store
            .conn
            .execute(
                "UPDATE entities SET data=?1 WHERE id=?2",
                rusqlite::params![legacy.to_string(), task.id],
            )
            .unwrap();
        store
            .conn
            .execute("DELETE FROM schema_versions WHERE version>=3", [])
            .unwrap();
        if fail {
            store.conn.execute_batch("CREATE TRIGGER reject_timer_upgrade BEFORE INSERT ON schema_versions WHEN NEW.version=3 BEGIN SELECT RAISE(ABORT,'reject upgrade'); END;").unwrap();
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
                2
            );
            let row: String = conn
                .query_row("SELECT data FROM entities WHERE id=?1", [&task.id], |r| {
                    r.get(0)
                })
                .unwrap();
            assert!(!row.contains("timer_mode"));
        } else {
            let mut upgraded = result.unwrap();
            assert_eq!(upgraded.state.tasks[0], task);
            assert_eq!(
                upgraded
                    .conn
                    .query_row("SELECT max(version) FROM schema_versions", [], |r| r
                        .get::<_, i64>(0))
                    .unwrap(),
                15
            );
            let backup = std::fs::read_dir(dir.path().join("backups"))
                .unwrap()
                .filter_map(Result::ok)
                .map(|e| e.path())
                .find(|p| p.extension().is_some_and(|e| e == "sqlite"))
                .unwrap();
            assert!(upgraded
                .handle(Request::Restore {
                    path: backup.to_string_lossy().into()
                })
                .error
                .is_none());
            assert_eq!(upgraded.state.tasks[0].timer_mode, TimerMode::Manual);
        }
    }
}
#[test]
fn auto_stop_tasks_reject_missing_or_past_due_times() {
    let (_d, mut store, _) = setup(TimerMode::Manual, None, START);
    for due in [None, Some(START)] {
        let task = store.state.tasks[0].clone();
        let before = store.state.clone();
        assert!(store
            .execute_at(
                &id(),
                store.state.meta.version,
                Action::EditTask {
                    description: None,
                    auto_start: None,
                    id: task.id,
                    title: task.title,
                    estimate_seconds: 600,
                    low_seconds: None,
                    high_seconds: None,
                    deadline: due,
                    warn_if_overdue: None,
                    status: "open".into(),
                    reason: "Missing future due time".into(),
                    timer_mode: Some(TimerMode::Deadline),
                    priority: None,
                    schedule: None,
                },
                START
            )
            .is_err());
        assert_eq!(store.state, before);
    }
}
