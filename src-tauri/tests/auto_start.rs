use open_work::{actions, model::*, store::Store, timeline, timer};
use std::sync::{Arc, Mutex};

fn apply(store: &mut Store, action: Action, at: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, at)
        .unwrap();
}
fn setup() -> (tempfile::TempDir, Store, i64) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let at = now();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "UTC".into(),
                accepted: true,
                workdays: vec![1, 2, 3, 4, 5, 6, 7],
                start_minute: 0,
                end_minute: 1440,
                break_start: 0,
                break_end: 0,
                ..Calendar::default()
            },
        },
        at,
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Automatic timer fixture".into(),
            color: "#648ed6".into(),
        },
        at,
    );
    (dir, store, at)
}
fn create(store: &mut Store, at: i64, start: i64, due: i64) -> Task {
    let project_id = store.state.projects[0].id.clone();
    apply(
        store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: Some(true),
            project_id,
            title: "Scheduled timer".into(),
            estimate_seconds: 600,
            deadline: Some(due),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Deadline),
            planned_start: Some(start),
        },
        at,
    );
    store.state.tasks.last().unwrap().clone()
}
fn activity(task: &Task) -> Activity {
    Activity {
        task_id: Some(task.id.clone()),
        project_id: Some(task.project_id.clone()),
        title: task.title.clone(),
        category: "focus".into(),
        notes: String::new(),
        manual_stop: None,
    }
}
fn edit(store: &mut Store, task: &Task, enabled: bool, at: i64) {
    apply(
        store,
        Action::EditTask {
            description: None,
            auto_start: Some(enabled),
            id: task.id.clone(),
            title: task.title.clone(),
            estimate_seconds: 600,
            low_seconds: None,
            high_seconds: None,
            deadline: task.deadline,
            warn_if_overdue: None,
            status: "open".into(),
            reason: "Reviewed auto-start choice".into(),
            timer_mode: None,
            priority: None,
            schedule: None,
        },
        at,
    );
}

#[test]
fn background_worker_starts_once_without_renderer_and_stops_at_deadline() {
    let (_dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 1_500, at + 4_000);
    assert_eq!(task.auto_start_at, Some(at + 1_500));
    assert!(store.state.segments.is_empty());
    assert!(!store.service_timers(at + 1_499).unwrap());
    let shared = Arc::new(Mutex::new(store));
    let (send, receive) = std::sync::mpsc::channel();
    let worker = timer::spawn_worker(Arc::downgrade(&shared), move |outcome| {
        let _ = send.send(outcome);
    });
    receive
        .recv_timeout(std::time::Duration::from_secs(6))
        .unwrap()
        .unwrap();
    {
        let store = shared.lock().unwrap();
        let running = actions::active(&store.state).unwrap();
        assert_eq!(running.activity.task_id.as_deref(), Some(task.id.as_str()));
        assert!(running.start >= at + 1_500 && running.start < at + 4_000);
        assert_eq!(store.state.tasks[0].auto_start_at, None);
    }
    receive
        .recv_timeout(std::time::Duration::from_secs(6))
        .unwrap()
        .unwrap();
    {
        let store = shared.lock().unwrap();
        assert!(actions::active(&store.state).is_none());
        assert_eq!(store.state.segments.len(), 1);
        assert_eq!(store.state.segments[0].end, Some(at + 4_000));
        assert_eq!(store.state.tasks[0].status, "open");
        assert_eq!(store.state.tasks[0].original_deadline, Some(at + 4_000));
    }
    drop(shared);
    worker.join().unwrap();
}

#[test]
fn waits_for_other_activity_and_starts_now_without_backfilling_or_restarting() {
    let (_dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 1_000, at + 20_000);
    apply(
        &mut store,
        Action::Interrupt {
            title: "Client support".into(),
            category: "support".into(),
            reason: "Client call".into(),
            requester: String::new(),
            estimated_seconds: 10,
            task_id: None,
        },
        at,
    );
    let other = actions::active(&store.state).unwrap().clone();
    assert!(!store.service_timers(at + 5_000).unwrap());
    assert_eq!(actions::active(&store.state).unwrap(), &other);
    assert_eq!(store.state.tasks[0].auto_start_at, task.auto_start_at);
    apply(&mut store, Action::Stop, at + 6_000);
    assert!(store.service_timers(at + 6_100).unwrap());
    assert_eq!(actions::active(&store.state).unwrap().start, at + 6_100);
    assert_eq!(store.state.segments[0].end, Some(at + 6_000));
    apply(&mut store, Action::Stop, at + 7_000);
    assert!(!store.service_timers(at + 8_000).unwrap());
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.segments.len(), 2);
}

#[test]
fn manual_start_consumes_pending_and_disabling_or_inactive_tasks_cannot_start() {
    let (_dir, mut store, at) = setup();
    let before = store.state.clone();
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::CreateTask {
                extend_hours: None,
                external: None,
                description: None,
                auto_start: Some(true),
                project_id: before.projects[0].id.clone(),
                title: "Unscheduled auto-start".into(),
                estimate_seconds: 600,
                deadline: Some(at + 20_000),
                warn_if_overdue: None,
                priority: "normal".into(),
                timer_mode: Some(TimerMode::Deadline),
                planned_start: None,
            },
            at
        )
        .is_err());
    assert_eq!(store.state, before);
    let task = create(&mut store, at, at + 1_000, at + 20_000);
    apply(
        &mut store,
        Action::Start {
            activity: activity(&task),
        },
        at + 100,
    );
    apply(&mut store, Action::Stop, at + 200);
    edit(&mut store, &task, true, at + 300);
    assert_eq!(store.state.tasks[0].auto_start_at, None);
    assert!(!store.service_timers(at + 1_100).unwrap());
    edit(&mut store, &task, false, at + 1_200);
    edit(&mut store, &task, true, at + 1_300);
    assert_eq!(store.state.tasks[0].auto_start_at, Some(at + 1_300));
    apply(
        &mut store,
        Action::UpdateTask {
            id: task.id,
            status: Some("blocked".into()),
            priority: None,
            deleted: None,
            reason: "Blocked by client".into(),
        },
        at + 1_400,
    );
    assert_eq!(store.state.tasks[0].auto_start_at, None);
    assert!(!store.service_timers(at + 2_000).unwrap());
    assert!(actions::active(&store.state).is_none());
}

#[test]
fn clock_gaps_expired_deadlines_and_restart_skip_missed_starts() {
    for mode in ["clock", "deadline", "restart", "recovery", "reservation"] {
        let (dir, mut store, at) = setup();
        create(&mut store, at, at + 1_000, at + 20_000);
        if mode == "restart" {
            let previous = store.state.clone();
            store.state.tasks[0].auto_start_at = Some(at - 1_000);
            store.persist(&previous, None).unwrap();
            drop(store);
            store = Store::open(dir.path()).unwrap();
        } else if mode == "recovery" {
            store.state.meta.recovery_required = true;
        } else if mode == "reservation" {
            store.state.meta.plan[0].end = at + 1_500;
        }
        let time = at
            + if mode == "clock" {
                35_000
            } else if mode == "deadline" {
                21_000
            } else {
                2_000
            };
        assert_eq!(store.service_timers(time).unwrap(), mode != "recovery");
        assert!(store.state.segments.is_empty());
        if mode != "recovery" {
            assert_eq!(store.state.tasks[0].auto_start_at, None);
            assert!(store
                .state
                .audit
                .iter()
                .any(|a| a.kind == "task_auto_start_skipped"));
        }
    }
}

#[test]
fn future_auto_start_survives_reopen_and_current_schema_restore() {
    let (dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 10_000, at + 20_000);
    let backup = store.backup().unwrap();
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert_eq!(store.state.tasks[0].auto_start_at, task.auto_start_at);
    assert!(store
        .handle(Request::Restore { path: backup })
        .error
        .is_none());
    assert_eq!(store.state.tasks[0].auto_start_at, task.auto_start_at);
    assert!(store.state.segments.is_empty());
    assert!(store.service_timers(at + 10_100).unwrap());
    assert_eq!(actions::active(&store.state).unwrap().start, at + 10_100);
    assert_eq!(store.state.segments.len(), 1);
}

#[test]
fn reviewed_moves_update_pending_start_and_undo_restores_it() {
    let (_dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 10_000, at + 25_000);
    let mut blocks = store.state.meta.plan.clone();
    blocks[0].start += 5_000;
    blocks[0].end += 5_000;
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks,
            anchor: at,
            reason: "Reviewed later start".into(),
        },
        at,
    );
    assert_eq!(store.state.tasks[0].auto_start_at, Some(at + 15_000));
    let audit_id = store
        .state
        .audit
        .iter()
        .rev()
        .find(|a| a.kind == "apply_plan")
        .unwrap()
        .id
        .clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at);
    assert_eq!(store.state.tasks[0].auto_start_at, task.auto_start_at);
    assert!(store.state.segments.is_empty());
}

#[test]
fn failed_auto_start_rolls_back_task_segment_and_audit_then_retry_starts_once() {
    let (_dir, mut store, at) = setup();
    create(&mut store, at, at + 1_000, at + 20_000);
    store.conn.execute_batch("CREATE TRIGGER reject_start BEFORE INSERT ON entities WHEN NEW.kind='segment' BEGIN SELECT RAISE(ABORT,'fixture rejects start'); END;").unwrap();
    let before = store.state.clone();
    assert!(store.service_timers(at + 1_100).is_err());
    assert_eq!(store.state, before);
    store
        .conn
        .execute_batch("DROP TRIGGER reject_start")
        .unwrap();
    assert!(store.service_timers(at + 1_200).unwrap());
    assert_eq!(store.state.segments[0].start, at + 1_200);
    assert!(!store.service_timers(at + 1_300).unwrap());
    assert_eq!(store.state.segments.len(), 1);
    assert_eq!(
        store
            .state
            .audit
            .iter()
            .filter(|a| a.kind == "task_auto_started")
            .count(),
        1
    );
}

#[test]
fn schema_four_upgrade_disarms_legacy_tasks_and_failure_rolls_back_with_backup() {
    for fail in [false, true] {
        let (dir, mut store, at) = setup();
        let task = create(&mut store, at, at + 10_000, at + 20_000);
        let mut legacy = serde_json::to_value(&task).unwrap();
        legacy.as_object_mut().unwrap().remove("auto_start");
        legacy.as_object_mut().unwrap().remove("auto_start_at");
        store
            .conn
            .execute(
                "UPDATE entities SET data=?1 WHERE id=?2",
                rusqlite::params![legacy.to_string(), task.id],
            )
            .unwrap();
        store
            .conn
            .execute("DELETE FROM schema_versions WHERE version>=5", [])
            .unwrap();
        if fail {
            store.conn.execute_batch("CREATE TRIGGER reject_upgrade BEFORE INSERT ON schema_versions WHEN NEW.version=5 BEGIN SELECT RAISE(ABORT,'fixture rejects upgrade'); END;").unwrap();
        }
        drop(store);
        let upgraded = Store::open(dir.path());
        let backup = std::fs::read_dir(dir.path().join("backups"))
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .find(|p| p.extension().is_some_and(|e| e == "sqlite"))
            .unwrap();
        if fail {
            assert!(upgraded.is_err());
            let conn = rusqlite::Connection::open(dir.path().join("open-work.sqlite")).unwrap();
            assert_eq!(
                conn.query_row("SELECT max(version) FROM schema_versions", [], |r| r
                    .get::<_, i64>(0))
                    .unwrap(),
                4
            );
            assert_eq!(
                conn.query_row("SELECT data FROM entities WHERE id=?1", [&task.id], |r| {
                    r.get::<_, String>(0)
                })
                .unwrap(),
                legacy.to_string()
            );
        } else {
            let mut upgraded = upgraded.unwrap();
            assert!(!upgraded.state.tasks[0].auto_start);
            assert_eq!(upgraded.state.tasks[0].auto_start_at, None);
            assert_eq!(upgraded.state.tasks[0].timer_mode, TimerMode::Deadline);
            assert_eq!(upgraded.state.meta.plan[0].start, at + 10_000);
            assert!(upgraded
                .handle(Request::Restore {
                    path: backup.to_string_lossy().into()
                })
                .error
                .is_none());
            assert!(!upgraded.state.tasks[0].auto_start);
        }
    }
}

#[test]
fn moving_earlier_but_after_deadline_offers_extension_and_tracks_only_new_work() {
    let (_dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 10_000, at + 20_000);
    let baseline = store.state.meta.baseline_blocks.clone();
    let original = store.state.meta.plan[0].clone();
    let mut far = original.clone();
    far.start += 3_600_000;
    far.end += 3_600_000;
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: TimelineEdit::TaskTime {
                original,
                block: far,
                revise_estimate: false,
                split: false,
                extend_hours: None,
            },
            anchor: at,
            extend_deadlines: vec![],
            reason: "Keep the original agreement".into(),
        },
        at,
    );
    let original = store.state.meta.plan[0].clone();
    let mut earlier = original.clone();
    earlier.start = at + 60_000;
    earlier.end = earlier.start + 600_000;
    let edit = TimelineEdit::TaskTime {
        original,
        block: earlier,
        revise_estimate: false,
        split: false,
        extend_hours: None,
    };
    let before = store.state.clone();
    let review = timeline::preview(&store.state, at, &edit).unwrap();
    let option = review
        .deadline_options
        .iter()
        .find(|o| o.task_id == task.id)
        .unwrap();
    assert!(option.blocks_auto_start);
    assert_eq!(option.before, task.deadline.unwrap());
    assert_eq!(option.after, at + 660_000);
    assert!(review
        .warnings
        .iter()
        .any(|w| w.contains("will be skipped")));
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at,
            extend_deadlines: vec![task.id.clone()],
            reason: "Explicitly extend the current agreement".into(),
        },
        at,
    );
    assert_eq!(store.state.tasks[0].deadline, Some(option.after));
    assert_eq!(
        store.state.tasks[0].original_deadline,
        task.original_deadline
    );
    assert_eq!(store.state.meta.baseline_blocks, baseline);
    assert!(store.state.segments.is_empty());
    store.service_timers(at + 25_000).unwrap();
    store.service_timers(at + 50_000).unwrap();
    store.service_timers(at + 60_000).unwrap();
    assert_eq!(actions::active(&store.state).unwrap().start, at + 60_000);
    for tick in (75_000..=660_000).step_by(15_000) {
        store.service_timers(at + tick).unwrap();
    }
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.segments[0].end, Some(at + 660_000));
    assert_eq!(store.state.tasks[0].status, "open");
}

#[test]
fn explicit_reschedule_can_repair_a_skipped_deadline_without_backfilling_or_restarting() {
    let (_dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 10_000, at + 20_000);
    let mut blocks = store.state.meta.plan.clone();
    blocks[0].start = at + 30_000;
    blocks[0].end = at + 630_000;
    apply(
        &mut store,
        Action::ApplyPlan {
            blocks,
            anchor: at,
            reason: "Keep deadline despite later start".into(),
            extend_deadlines: None,
        },
        at,
    );
    store.service_timers(at + 30_000).unwrap();
    assert!(store.state.segments.is_empty());
    assert_eq!(store.state.tasks[0].auto_start_at, None);
    assert_eq!(
        store.state.audit.last().unwrap().reason,
        "Auto-start skipped because the task deadline has passed"
    );
    let review = timeline::schedule_task(&store.state, at + 31_000, &task.id, at + 40_000).unwrap();
    let option = review
        .deadline_options
        .iter()
        .find(|o| o.task_id == task.id)
        .unwrap();
    assert!(option.blocks_auto_start);
    let before = store.state.clone();
    let invalid = store.execute_at(
        &id(),
        before.meta.version,
        Action::ApplyTimeline {
            edit: review.edit.clone().unwrap(),
            anchor: review.anchor,
            extend_deadlines: vec![id()],
            reason: "Unknown extension rejected".into(),
        },
        at + 31_000,
    );
    assert!(invalid.is_err());
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: review.edit.unwrap(),
            anchor: review.anchor,
            extend_deadlines: vec![task.id.clone()],
            reason: "Reschedule and extend after explicit review".into(),
        },
        at + 31_000,
    );
    assert_eq!(store.state.tasks[0].auto_start_at, Some(at + 40_000));
    assert_eq!(
        store.state.tasks[0].original_deadline,
        task.original_deadline
    );
    assert_eq!(store.state.tasks[0].deadline, Some(option.after));
    assert!(store.state.segments.is_empty());
    store.service_timers(at + 40_000).unwrap();
    assert_eq!(store.state.segments[0].start, at + 40_000);
    apply(&mut store, Action::Stop, at + 41_000);
    store.service_timers(at + 42_000).unwrap();
    assert_eq!(store.state.segments.len(), 1);
    assert!(actions::active(&store.state).is_none());
}

#[test]
fn failed_deadline_extension_rolls_back_deadline_plan_pending_start_and_audit() {
    let (_dir, mut store, at) = setup();
    let task = create(&mut store, at, at + 10_000, at + 20_000);
    let review = timeline::schedule_task(&store.state, at, &task.id, at + 30_000).unwrap();
    let before = store.state.clone();
    store.conn.execute_batch("CREATE TRIGGER reject_deadline BEFORE UPDATE OF data ON entities WHEN NEW.kind='task' BEGIN SELECT RAISE(ABORT,'reject fixture'); END;").unwrap();
    let result = store.execute_at(
        &id(),
        before.meta.version,
        Action::ApplyTimeline {
            edit: review.edit.unwrap(),
            anchor: review.anchor,
            extend_deadlines: vec![task.id],
            reason: "Atomic extension".into(),
        },
        at,
    );
    assert!(result.is_err());
    assert_eq!(store.state, before);
}
