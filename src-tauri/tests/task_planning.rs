use chrono::{TimeZone, Utc};
use open_work::{actions, model::*, planner, store::Store, task_planning, timeline};

fn at(hour: u32, minute: u32) -> i64 {
    Utc.with_ymd_and_hms(2026, 11, 16, hour, minute, 0)
        .unwrap()
        .timestamp_millis()
}
fn apply(store: &mut Store, action: Action, time: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, time)
        .unwrap();
}
fn setup() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                accepted: true,
                timezone: "UTC".into(),
                break_start: 0,
                break_end: 0,
                ..Calendar::default()
            },
        },
        at(9, 0),
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Planning".into(),
            color: "#648ed6".into(),
        },
        at(9, 0),
    );
    (dir, store)
}
fn create(store: &mut Store, start: Option<i64>) -> Task {
    apply(
        store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: None,
            project_id: store.state.projects[0].id.clone(),
            title: format!("Work {}", store.state.tasks.len()),
            estimate_seconds: 1800,
            deadline: Some(at(17, 0)),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: None,
            planned_start: start,
        },
        at(9, 0),
    );
    store.state.tasks.last().unwrap().clone()
}
fn update(id: &str, status: Option<&str>, deleted: Option<bool>) -> Action {
    Action::UpdateTask {
        id: id.into(),
        status: status.map(str::to_string),
        priority: None,
        deleted,
        reason: "Reviewed task change".into(),
    }
}
fn start(task: &Task) -> Action {
    Action::Start {
        activity: Activity {
            task_id: Some(task.id.clone()),
            project_id: Some(task.project_id.clone()),
            title: task.title.clone(),
            category: "focus".into(),
            notes: String::new(),
            manual_stop: None,
        },
    }
}

#[test]
fn existing_due_times_survive_upgrade_without_assuming_a_deadline_warning() {
    let (dir, mut store) = setup();
    let task = create(&mut store, Some(at(12, 0)));
    let plan = store.state.meta.plan.clone();
    store
        .conn
        .execute_batch(
            "DELETE FROM schema_versions WHERE version=15;
         UPDATE entities SET data=json_remove(data, '$.warn_if_overdue') WHERE kind='task';",
        )
        .unwrap();
    drop(store);
    let store = Store::open(dir.path()).unwrap();
    let version = |db: &rusqlite::Connection| {
        db.query_row("SELECT max(version) FROM schema_versions", [], |row| {
            row.get::<_, i64>(0)
        })
        .unwrap()
    };
    assert_eq!(version(&store.conn), 15);
    assert!(std::fs::read_dir(dir.path().join("backups"))
        .unwrap()
        .flatten()
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
        .any(|entry| version(&rusqlite::Connection::open(entry.path()).unwrap()) == 14));
    assert_eq!(store.state.tasks[0], task);
    assert!(!store.state.tasks[0].warn_if_overdue);
    assert_eq!(store.state.meta.plan, plan);
}

#[test]
fn later_preserves_unscheduled_work_across_upgrade_restart_and_schedule_undo() {
    let (dir, mut store) = setup();
    let task = create(&mut store, None);
    let scheduled = create(&mut store, Some(at(12, 0)));
    store
        .conn
        .execute_batch(
            "DELETE FROM schema_versions WHERE version>=14;
         UPDATE entities SET data=json_remove(data, '$.later') WHERE kind='task';",
        )
        .unwrap();
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    let version = |db: &rusqlite::Connection| {
        db.query_row("SELECT max(version) FROM schema_versions", [], |row| {
            row.get::<_, i64>(0)
        })
        .unwrap()
    };
    assert_eq!(version(&store.conn), 15);
    assert!(std::fs::read_dir(dir.path().join("backups"))
        .unwrap()
        .flatten()
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
        .any(|entry| version(&rusqlite::Connection::open(entry.path()).unwrap()) == 13));
    assert_eq!(store.state.tasks[0], task);
    let before = store.state.clone();
    let defer = |task: &Task| Action::SetTaskLater {
        task_id: task.id.clone(),
        later: true,
    };
    assert!(store
        .execute_at(&id(), store.state.meta.version, defer(&scheduled), at(9, 3))
        .is_err());
    assert_eq!(store.state, before);
    apply(&mut store, defer(&task), at(9, 5));
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    let mut expected = task.clone();
    expected.later = true;
    expected.version += 1;
    assert_eq!(store.state.tasks, vec![expected, scheduled]);
    assert_eq!(store.state.meta.plan, before.meta.plan);
    assert_eq!(store.state.impacts, before.impacts);
    let edit = TimelineEdit::TaskSchedule {
        move_to_day: None,
        remaining_seconds: None,
        later: None,
        task_id: task.id.clone(),
        start: Some(at(11, 0)),
        exact: None,
        extend_hours: None,
    };
    let preview = timeline::preview(&store.state, at(9, 10), &edit).unwrap();
    assert!(store.state.tasks[0].later);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: preview.anchor,
            extend_deadlines: vec![],
            reason: preview.reason,
        },
        at(9, 10),
    );
    assert!(!store.state.tasks[0].later);
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(9, 11));
    assert!(store.state.tasks[0].later);
    assert_eq!(store.state.meta.plan, before.meta.plan);
    apply(&mut store, start(&task), at(9, 12));
    assert!(!store.state.tasks[0].later);
    assert!(store
        .execute_at(&id(), store.state.meta.version, defer(&task), at(9, 13))
        .is_err());
    apply(&mut store, Action::Stop, at(9, 15));
    apply(&mut store, defer(&task), at(9, 16));
    apply(&mut store, update(&task.id, Some("done"), None), at(9, 17));
    assert!(!store.state.tasks[0].later);
    assert_eq!(store.state.segments[0].end, Some(at(9, 15)));
}

fn move_day(task: &Task, day: &str) -> TimelineEdit {
    move_with_estimate(task, day, None)
}

fn move_with_estimate(task: &Task, day: &str, remaining_seconds: Option<i64>) -> TimelineEdit {
    TimelineEdit::TaskSchedule {
        task_id: task.id.clone(),
        move_to_day: Some(day.into()),
        remaining_seconds,
        start: None,
        later: None,
        exact: None,
        extend_hours: None,
    }
}

fn confirm_move(preview: Preview) -> Action {
    Action::ApplyTimeline {
        edit: preview.edit.unwrap(),
        anchor: preview.anchor,
        extend_deadlines: vec![],
        reason: preview.reason,
    }
}

#[test]
fn paused_yesterday_moves_only_unworked_effort_to_the_next_free_slot() {
    let (dir, mut store) = setup();
    let tomorrow = 86_400_000;
    let task = create(&mut store, Some(at(11, 0)));
    let other = create(&mut store, Some(at(9, 0) + tomorrow));
    apply(&mut store, start(&task), at(11, 0));
    let segment_id = actions::active(&store.state).unwrap().id.clone();
    apply(
        &mut store,
        Action::PauseTask { segment_id },
        at(11, 10) + 36000,
    );
    let before = store.state.clone();
    let today = at(9, 2) + tomorrow;
    assert!(timeline::preview(&store.state, today, &move_day(&task, "2026-11-16")).is_err());
    let preview = timeline::preview(&store.state, today, &move_day(&task, "2026-11-17")).unwrap();
    assert_eq!(store.state, before);
    assert_eq!(
        preview.task_changes[0].planned_start,
        Some(at(9, 30) + tomorrow)
    );
    apply(&mut store, confirm_move(preview), today + 12000);
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(store.state.meta.paused_task_ids, vec![task.id.clone()]);
    assert_eq!(store.state.tasks[1], other);
    assert_eq!(store.state.tasks[0].deadline, task.deadline);
    assert_eq!(store.state.meta.plan[..2], before.meta.plan);
    let moved = &store.state.meta.plan[2];
    assert_eq!(moved.start, at(9, 30) + tomorrow);
    assert_eq!(moved.end - moved.start, 19 * 60_000 + 24_000);
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, today + 15000);
    assert_eq!(store.state.meta.plan, before.meta.plan);
    assert_eq!(store.state.segments, before.segments);
}

fn undo_move(task: &Task) -> Action {
    Action::UndoTaskMove {
        task_id: task.id.clone(),
        source_day: "2026-11-16".into(),
    }
}

#[test]
fn exhausted_task_can_be_reestimated_and_moved_together_then_undone() {
    let (dir, mut store) = setup();
    let task = create(&mut store, Some(at(10, 0)));
    let tomorrow = at(9, 0) + 86_400_000;
    let other = create(&mut store, Some(tomorrow));
    apply(&mut store, start(&task), at(10, 0));
    apply(&mut store, Action::Stop, at(10, 35));
    let before = store.state.clone();
    let day = "2026-11-17";
    for amount in [None, Some(0), Some(-60), Some(31_536_001)] {
        let edit = move_with_estimate(&task, day, amount);
        assert!(timeline::preview(&store.state, at(11, 0), &edit).is_err());
    }
    let edit = move_with_estimate(&task, day, Some(25 * 60));
    let preview = timeline::preview(&store.state, at(11, 0), &edit).unwrap();
    assert_eq!(store.state, before);
    assert_eq!(preview.task_changes[0].estimate_seconds, 25 * 60);
    let block = preview.blocks.last().unwrap();
    assert_eq!(block.start, tomorrow + 30 * 60_000);
    assert_eq!(block.end - block.start, 25 * 60_000);
    apply(&mut store, confirm_move(preview), at(11, 1));
    drop(store);

    let mut store = Store::open(dir.path()).unwrap();
    let saved = &store.state.tasks[0];
    assert_eq!(saved.original_seconds, task.original_seconds);
    assert_eq!(saved.deadline, task.deadline);
    assert_eq!(
        planner::remaining(saved, &store.state.segments, at(11, 2)),
        25 * 60
    );
    assert_eq!(store.state.tasks[1], other);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    assert_eq!(store.state.segments, before.segments);
    apply(&mut store, undo_move(&task), at(11, 3));
    assert_eq!(store.state.tasks[0].estimate_at, task.estimate_at);
    assert_eq!(store.state.tasks[0].estimate_seconds, task.estimate_seconds);
    assert_eq!(store.state.meta.plan, before.meta.plan);
    assert_eq!(store.state.segments, before.segments);
}

#[test]
fn explicit_remaining_effort_starts_when_the_live_move_is_confirmed() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(10, 0)));
    apply(&mut store, start(&task), at(10, 0));
    let edit = move_with_estimate(&task, "2026-11-17", Some(45 * 60));
    let preview = timeline::preview(&store.state, at(10, 10), &edit).unwrap();
    assert!(actions::active(&store.state).is_some());
    apply(&mut store, confirm_move(preview), at(10, 12));
    let moved = &store.state.tasks[0];
    assert_eq!(moved.estimate_at, at(10, 12));
    assert_eq!(store.state.segments[0].end, Some(at(10, 12)));
    let block = store.state.meta.plan.last().unwrap();
    assert_eq!(block.end - block.start, 45 * 60_000);
    apply(&mut store, start(&task), at(10, 20));
    apply(&mut store, Action::Stop, at(10, 25));
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, at(10, 25)),
        40 * 60
    );
}

#[test]
fn undo_one_move_preserves_newer_task_edits_other_bookings_and_timer_after_reload() {
    let (dir, mut store) = setup();
    let task = create(&mut store, Some(at(10, 0)));
    let other = create(&mut store, Some(at(11, 0)));
    let original = store.state.meta.plan[0].clone();
    apply(&mut store, start(&task), at(10, 0));
    let move_task =
        timeline::preview(&store.state, at(10, 5), &move_day(&task, "2026-11-17")).unwrap();
    apply(&mut store, confirm_move(move_task), at(10, 6));
    let move_other =
        timeline::preview(&store.state, at(10, 7), &move_day(&other, "2026-11-17")).unwrap();
    apply(&mut store, confirm_move(move_other), at(10, 8));
    apply(
        &mut store,
        Action::UpdateTask {
            id: task.id.clone(),
            status: None,
            priority: Some("high".into()),
            deleted: None,
            reason: "New priority".into(),
        },
        at(10, 9),
    );
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    apply(&mut store, start(&other), at(10, 10));
    let before = store.state.clone();
    apply(&mut store, undo_move(&task), at(10, 11));
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(
        store.state.meta.paused_task_ids,
        before.meta.paused_task_ids
    );
    assert_eq!(store.state.tasks[0].planned_start, task.planned_start);
    assert_eq!(store.state.tasks[0].priority, "high");
    assert_eq!(store.state.tasks[0].auto_start_at, None);
    assert_eq!(store.state.tasks[1], before.tasks[1]);
    assert_eq!(
        store.state.meta.plan,
        vec![original, before.meta.plan.last().unwrap().clone()]
    );
    assert_eq!(store.state.audit.last().unwrap().kind, "undo_task_move");
    let restored = store.state.clone();
    assert!(store
        .execute_at(&id(), restored.meta.version, undo_move(&task), at(10, 12))
        .is_err());
    assert_eq!(store.state, restored);
}

#[test]
fn undo_move_refuses_an_occupied_original_slot_without_displacing_work() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(10, 0)));
    let moved = timeline::preview(&store.state, at(10, 5), &move_day(&task, "2026-11-17")).unwrap();
    apply(&mut store, confirm_move(moved), at(10, 6));
    create(&mut store, Some(at(10, 15)));
    let before = store.state.clone();
    let error = store
        .execute_at(&id(), before.meta.version, undo_move(&task), at(10, 10))
        .unwrap_err();
    assert_eq!(error.code, "schedule_conflict");
    assert_eq!(store.state, before);
}

#[test]
fn live_move_pauses_at_confirmation_and_undo_never_rewrites_actuals() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(10, 0)));
    apply(&mut store, start(&task), at(10, 0));
    let before = store.state.clone();
    let preview =
        timeline::preview(&store.state, at(10, 10), &move_day(&task, "2026-11-17")).unwrap();
    assert_eq!(store.state, before);
    let later = at(9, 0) + 86_400_000;
    assert_eq!(preview.blocks.last().unwrap().end, later + 20 * 60_000);
    let confirmed = at(10, 12) + 1500;
    apply(&mut store, confirm_move(preview), confirmed);
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.meta.paused_task_ids, vec![task.id.clone()]);
    assert_eq!(store.state.segments[0].end, Some(confirmed));
    assert_eq!(store.state.meta.plan[0].end, confirmed);
    assert_eq!(store.state.meta.plan[1].end, later + 18 * 60_000 - 1500);
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(10, 13));
    assert_eq!(store.state.meta.plan, before.meta.plan);
    assert_eq!(store.state.segments[0].end, Some(confirmed));
    assert!(store.state.meta.paused_task_ids.contains(&task.id));
}

#[test]
fn moving_reuses_own_split_slots_but_respects_pins_and_another_timer() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(17, 50)));
    let other = create(&mut store, Some(at(9, 0)));
    apply(&mut store, start(&other), at(9, 1));
    let edit = move_day(&task, "2026-11-17");
    let slot = store
        .state
        .meta
        .plan
        .iter()
        .position(|b| b.task_id == task.id)
        .unwrap();
    store.state.meta.plan[slot].pinned = true;
    assert!(timeline::preview(&store.state, at(9, 2), &edit).is_err());
    store.state.meta.plan[slot].pinned = false;
    let before = store.state.clone();
    let preview = timeline::preview(&store.state, at(9, 2), &edit).unwrap();
    apply(&mut store, confirm_move(preview), at(9, 3));
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(store.state.meta.plan.len(), 2);
    assert_eq!(store.state.meta.plan[1].start, at(9, 0) + 86_400_000);
    assert_eq!(store.state.meta.plan[1].end, at(9, 30) + 86_400_000);
}

#[test]
fn unscheduling_preserves_elapsed_reservations_and_recorded_work() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(11, 0)));
    let other = create(&mut store, Some(at(12, 0)));
    let edit = TimelineEdit::TaskSchedule {
        move_to_day: None,
        remaining_seconds: None,
        later: None,
        task_id: task.id.clone(),
        start: None,
        exact: None,
        extend_hours: None,
    };
    apply(&mut store, start(&task), at(11, 0));
    assert!(timeline::preview(&store.state, at(11, 5), &edit).is_err());
    apply(&mut store, Action::Stop, at(11, 5));
    let before = store.state.clone();
    let preview = timeline::preview(&store.state, at(11, 10), &edit).unwrap();
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: preview.anchor,
            extend_deadlines: vec![],
            reason: preview.reason,
        },
        at(11, 10),
    );
    assert_eq!(store.state.tasks[0].planned_start, None);
    assert_eq!(store.state.tasks[0].deadline, task.deadline);
    assert_eq!(store.state.tasks[0].estimate_seconds, task.estimate_seconds);
    assert_eq!(store.state.tasks[1], other);
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(store.state.meta.plan[0].end, at(11, 10));
    assert_eq!(store.state.meta.plan[1], before.meta.plan[1]);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    assert!(!task_planning::reserve_today(&mut store.state, at(11, 11)).unwrap());
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(11, 11));
    assert_eq!(store.state.tasks[0].planned_start, task.planned_start);
    assert_eq!(store.state.meta.plan, before.meta.plan);
}

#[test]
fn saving_a_start_reserves_once_without_starting_timer_or_changing_existing_work() {
    let (_dir, mut store) = setup();
    let first = create(&mut store, Some(at(11, 0)));
    let existing = store.state.meta.plan.clone();
    assert_eq!(store.state.meta.baseline_blocks, existing);
    let baseline = store.state.meta.baseline.clone();
    let second = create(&mut store, Some(at(11, 0)));
    assert_eq!(store.state.meta.plan[0], existing[0]);
    let block = store
        .state
        .meta
        .plan
        .iter()
        .find(|b| b.task_id == second.id)
        .unwrap();
    assert_eq!((block.start, block.end), (at(11, 30), at(12, 0)));
    assert_eq!(store.state.tasks[1].planned_start, Some(at(11, 0)));
    assert_eq!(store.state.tasks[0], first);
    assert_eq!(store.state.meta.baseline, baseline);
    assert_eq!(store.state.meta.baseline_blocks, existing);
    assert!(store.state.segments.is_empty());
    let before = store.state.clone();
    assert!(!task_planning::reserve_today(&mut store.state, at(9, 0)).unwrap());
    assert_eq!(store.state, before);
}

#[test]
fn today_planning_runs_once_in_start_order_and_never_carries_yesterday_forward() {
    let (_dir, mut store) = setup();
    let later = create(&mut store, None);
    let earlier = create(&mut store, None);
    store.state.tasks[0].planned_start = Some(at(12, 0));
    store.state.tasks[1].planned_start = Some(at(11, 0));
    assert!(task_planning::reserve_today(&mut store.state, at(9, 0)).unwrap());
    assert_eq!(store.state.meta.plan[0].task_id, earlier.id);
    assert_eq!(store.state.meta.plan[1].task_id, later.id);
    assert!(!task_planning::reserve_today(&mut store.state, at(9, 0)).unwrap());
    let before = store.state.clone();
    assert!(!task_planning::reserve_today(&mut store.state, at(9, 0) + 86_400_000).unwrap());
    assert_eq!(store.state, before);
    assert!(store.state.segments.is_empty());
}

#[test]
fn reshuffling_never_rebooks_an_elapsed_meeting_with_a_timer_start_delay() {
    let (dir, mut store) = setup();
    let meeting = create(&mut store, Some(at(11, 0)));
    let later = create(&mut store, Some(at(14, 0)));
    let previous = store.state.meta.plan[0].clone();
    apply(&mut store, start(&meeting), at(11, 0) + 17);
    apply(&mut store, Action::Stop, at(11, 30));
    assert_eq!(
        planner::remaining_millis(&meeting, &store.state.segments, at(13, 0)),
        17
    );
    let segments = store.state.segments.clone();
    let original = store.state.meta.plan[1].clone();
    let block = Block {
        start: at(13, 30),
        end: at(14, 0),
        ..original.clone()
    };
    let edit = TimelineEdit::TaskTime {
        original,
        block: block.clone(),
        revise_estimate: false,
        split: false,
        extend_hours: None,
    };
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at(13, 0),
            extend_deadlines: vec![],
            reason: "Move the afternoon reservation".into(),
        },
        at(13, 0),
    );
    assert!(!task_planning::reserve_today(&mut store.state, at(13, 1)).unwrap());
    assert_eq!(store.state.meta.plan, vec![previous, block.clone()]);
    assert_eq!(store.state.tasks[0], meeting);
    assert_eq!(store.state.tasks[1].planned_start, Some(block.start));
    assert_eq!(store.state.segments, segments);
    drop(store);
    let mut reopened = Store::open(dir.path()).unwrap();
    assert!(!task_planning::reserve_today(&mut reopened.state, at(13, 2)).unwrap());

    // Older builds could already have lost the original reservation.
    reopened.state.meta.plan.retain(|b| b.task_id == later.id);
    assert!(!task_planning::reserve_today(&mut reopened.state, at(13, 3)).unwrap());
    assert_eq!(reopened.state.meta.plan, vec![block]);
    assert_eq!(reopened.state.segments, segments);
}

#[test]
fn reviewed_schedule_dates_are_audited_and_restored_by_undo() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(11, 0)));
    let plan = store.state.meta.plan.clone();
    let mut moved = plan.clone();
    moved[0].start += 86_400_000;
    moved[0].end += 86_400_000;
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: moved,
            anchor: at(9, 0),
            reason: "Move to tomorrow".into(),
        },
        at(9, 0),
    );
    assert_eq!(
        store.state.tasks[0].planned_start,
        Some(at(11, 0) + 86_400_000)
    );
    let audit_id = store
        .state
        .audit
        .iter()
        .rev()
        .find(|a| a.kind == "apply_plan")
        .unwrap()
        .id
        .clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(9, 0));
    assert_eq!(store.state.tasks[0].planned_start, task.planned_start);
    assert_eq!(store.state.meta.plan, plan);
    assert_eq!(
        store.state.tasks[0].original_deadline,
        task.original_deadline
    );
}

#[test]
fn future_starts_backlog_and_flexible_breaks_remain_distinct() {
    let (_dir, mut store) = setup();
    let backlog = create(&mut store, None);
    store.state.breaks.push(PlannedBreak {
        id: format!("break-{}", id()),
        title: "Coffee".into(),
        break_type: "coffee".into(),
        preferred_start: at(11, 15),
        start: at(11, 15),
        end: at(11, 35),
        mode: "after_task".into(),
        archived: false,
    });
    let task = create(&mut store, Some(at(11, 0)));
    let block = store
        .state
        .meta
        .plan
        .iter()
        .find(|b| b.task_id == task.id)
        .unwrap();
    assert_eq!((block.start, block.end), (at(11, 0), at(11, 30)));
    assert_eq!(
        (store.state.breaks[0].start, store.state.breaks[0].end),
        (at(11, 30), at(11, 50))
    );
    assert!(!store
        .state
        .meta
        .plan
        .iter()
        .any(|b| b.task_id == backlog.id));
    let future = create(&mut store, Some(at(11, 0) + 86_400_000));
    assert_eq!(
        store
            .state
            .meta
            .plan
            .iter()
            .find(|b| b.task_id == future.id)
            .unwrap()
            .start,
        at(11, 0) + 86_400_000
    );
    assert!(store.state.segments.is_empty());
}

#[test]
fn settling_closes_only_its_timer_and_keeps_work_commitments_and_saved_reports() {
    let (dir, mut store) = setup();
    let task = create(&mut store, Some(at(11, 0)));
    apply(&mut store, start(&task), at(11, 0));
    let original = store.state.segments[0].clone();
    let report = open_work::reports::report(&store.state, "2026-11-16", at(11, 9)).unwrap();
    apply(&mut store, Action::SaveReport { report }, at(11, 9));
    let saved = store.state.reports.clone();
    apply(&mut store, update(&task.id, Some("done"), None), at(11, 10));
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.tasks[0].settled_at, Some(at(11, 10)));
    assert_eq!(store.state.tasks[0].status, "done");
    assert_eq!(store.state.segments[0].id, original.id);
    assert_eq!(store.state.segments[0].start, original.start);
    assert_eq!(store.state.segments[0].end, Some(at(11, 10)));
    assert_eq!(
        store.state.tasks[0].original_deadline,
        task.original_deadline
    );
    assert_eq!(store.state.reports, saved);
    assert!(store
        .execute_at(&id(), store.state.meta.version, start(&task), at(11, 11))
        .is_err());
    apply(&mut store, update(&task.id, Some("open"), None), at(11, 11));
    assert_eq!(store.state.tasks[0].settled_at, None);
    let reopened = store.state.clone();
    assert!(!task_planning::reserve_today(&mut store.state, at(11, 11) + 86_400_000).unwrap());
    assert_eq!(store.state, reopened); // Earlier work remains unsettled, not silently moved.
    let segments = store.state.segments.clone();
    apply(&mut store, update(&task.id, None, Some(true)), at(11, 12));
    assert_eq!(store.state.tasks[0].deleted_at, Some(at(11, 12)));
    assert_eq!(store.state.segments, segments);
    assert_eq!(store.state.reports, saved);
    drop(store);
    let store = Store::open(dir.path()).unwrap();
    assert_eq!(store.state.tasks[0].deleted_at, Some(at(11, 12)));
    assert_eq!(store.state.segments, segments);
}

#[test]
fn blocked_and_deleted_tasks_release_time_and_failures_roll_back_everything() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, Some(at(11, 0)));
    apply(&mut store, start(&task), at(11, 0));
    store.conn.execute_batch("CREATE TRIGGER reject_task BEFORE UPDATE OF data ON entities WHEN NEW.kind='task' BEGIN SELECT RAISE(ABORT,'fixture failure'); END;").unwrap();
    let before = store.state.clone();
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            update(&task.id, Some("done"), None),
            at(11, 5)
        )
        .is_err());
    assert_eq!(store.state, before);
    store
        .conn
        .execute_batch("DROP TRIGGER reject_task")
        .unwrap();
    apply(
        &mut store,
        update(&task.id, Some("blocked"), None),
        at(11, 5),
    );
    assert!(actions::active(&store.state).is_none());
    assert!(!store.state.meta.plan.iter().any(|b| b.end > at(11, 5)));
    assert!(store
        .execute_at(&id(), store.state.meta.version, start(&task), at(11, 6))
        .is_err());
    let other = create(&mut store, Some(at(12, 0)));
    apply(&mut store, start(&other), at(12, 0));
    let active = actions::active(&store.state).unwrap().clone();
    apply(&mut store, update(&task.id, None, Some(true)), at(12, 1));
    assert_eq!(actions::active(&store.state).unwrap(), &active);
}

#[test]
fn schema_three_upgrade_backs_up_legacy_dates_and_failure_is_atomic() {
    for fail in [false, true] {
        let (dir, store) = setup();
        let mut store = store;
        let task = create(&mut store, Some(at(11, 0)));
        let mut legacy = serde_json::to_value(&task).unwrap();
        for key in ["planned_start", "created_at", "settled_at", "deleted_at"] {
            legacy.as_object_mut().unwrap().remove(key);
        }
        store
            .conn
            .execute(
                "UPDATE entities SET data=?1 WHERE id=?2",
                rusqlite::params![legacy.to_string(), task.id],
            )
            .unwrap();
        store
            .conn
            .execute("DELETE FROM schema_versions WHERE version>=4", [])
            .unwrap();
        if fail {
            store.conn.execute_batch("CREATE TRIGGER reject_upgrade BEFORE INSERT ON schema_versions WHEN NEW.version=4 BEGIN SELECT RAISE(ABORT,'fixture failure'); END;").unwrap();
        }
        let metadata: String = store
            .conn
            .query_row("SELECT data FROM metadata WHERE id=1", [], |r| r.get(0))
            .unwrap();
        drop(store);
        let result = Store::open(dir.path());
        if fail {
            assert!(result.is_err());
            let conn = rusqlite::Connection::open(dir.path().join("open-work.sqlite")).unwrap();
            assert_eq!(
                conn.query_row("SELECT max(version) FROM schema_versions", [], |r| r
                    .get::<_, i64>(0))
                    .unwrap(),
                3
            );
            assert_eq!(
                conn.query_row("SELECT data FROM metadata WHERE id=1", [], |r| r
                    .get::<_, String>(0))
                    .unwrap(),
                metadata
            );
            assert_eq!(
                conn.query_row("SELECT data FROM entities WHERE id=?1", [&task.id], |r| {
                    r.get::<_, String>(0)
                })
                .unwrap(),
                legacy.to_string()
            );
        } else {
            let mut upgraded = result.unwrap();
            assert_eq!(upgraded.state.tasks[0].created_at, task.estimate_at);
            assert_eq!(upgraded.state.tasks[0].planned_start, Some(at(11, 0)));
            assert_eq!(
                upgraded.state.tasks[0].original_deadline,
                task.original_deadline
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
            assert_eq!(upgraded.state.tasks[0].planned_start, Some(at(11, 0)));
        }
    }
}

#[test]
fn schema_three_completed_backlog_stays_unscheduled_even_when_dated_today() {
    let (dir, mut store) = setup();
    let task = create(&mut store, None);
    let checkpoint = now();
    let mut legacy = serde_json::to_value(&task).unwrap();
    for key in ["planned_start", "created_at", "settled_at", "deleted_at"] {
        legacy.as_object_mut().unwrap().remove(key);
    }
    legacy["status"] = serde_json::json!("done");
    legacy["estimate_at"] = serde_json::json!(checkpoint);
    store
        .conn
        .execute(
            "UPDATE entities SET data=?1 WHERE id=?2",
            rusqlite::params![legacy.to_string(), task.id],
        )
        .unwrap();
    store
        .conn
        .execute("DELETE FROM schema_versions WHERE version>=4", [])
        .unwrap();
    drop(store);
    let upgraded = Store::open(dir.path()).unwrap();
    assert_eq!(upgraded.state.tasks[0].planned_start, None);
    assert_eq!(upgraded.state.tasks[0].created_at, checkpoint);
    assert_eq!(upgraded.state.tasks[0].settled_at, Some(checkpoint));
    assert!(upgraded.state.meta.plan.is_empty());
    assert!(upgraded.state.segments.is_empty());
}

#[test]
fn reviewed_extra_hours_use_the_project_calendar_and_keep_fixed_time_and_history() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, None);
    store.state.projects[0].hours = Some(WorkHours {
        start_minute: 630,
        end_minute: 1170,
        workdays: vec![1, 2, 3, 4, 5],
        holidays: vec![],
    });
    store.state.events.push(CalendarEvent {
        id: id(),
        title: "Maintenance".into(),
        start: at(19, 25),
        end: at(19, 35),
        archived: false,
    });
    let before = store.state.clone();
    let edit = |extend_hours| TimelineEdit::TaskSchedule {
        move_to_day: None,
        remaining_seconds: None,
        later: None,
        task_id: task.id.clone(),
        start: Some(at(19, 15)),
        exact: None,
        extend_hours,
    };
    let regular = timeline::preview(&store.state, at(19, 0), &edit(None)).unwrap();
    assert_eq!(regular.blocks[1].start, at(10, 30) + 86_400_000);
    assert_eq!(regular.outside_hours.unwrap().finish, at(19, 55));
    let review = timeline::preview(&store.state, at(19, 0), &edit(Some(true))).unwrap();
    assert_eq!(
        review
            .blocks
            .iter()
            .map(|b| (b.start, b.end))
            .collect::<Vec<_>>(),
        vec![(at(19, 15), at(19, 25)), (at(19, 35), at(19, 55))]
    );
    assert!(timeline::schedule_task(&store.state, at(19, 0), &task.id, at(19, 31)).is_err());
    assert_eq!(store.state, before);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: review.edit.unwrap(),
            anchor: review.anchor,
            extend_deadlines: vec![],
            reason: review.reason,
        },
        at(19, 1),
    );
    assert_eq!(store.state.meta.plan[1].end, at(19, 55));
    assert_eq!(store.state.meta.calendar, before.meta.calendar);
    assert_eq!(store.state.projects, before.projects);
    assert_eq!(store.state.tasks[0].deadline, task.deadline);
    assert_eq!(store.state.segments, before.segments);
    assert!(
        planner::current(&store.state, at(19, 2), "Accepted exception")
            .unwrap()
            .conflicts
            .is_empty()
    );
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(19, 3));
    assert_eq!(store.state.meta.plan, before.meta.plan);
}

#[test]
fn creating_after_hours_can_cross_midnight_without_extending_other_tasks() {
    let (dir, mut store) = setup();
    let project_id = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            project_id,
            title: "Late shift".into(),
            estimate_seconds: 1800,
            deadline: None,
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Planned),
            planned_start: Some(at(23, 45)),
            extend_hours: Some(true),
            auto_start: Some(true),
            external: None,
            description: None,
        },
        at(9, 0),
    );
    let late = store.state.meta.plan[0].clone();
    assert_eq!((late.start, late.end), (at(23, 45), at(0, 15) + 86_400_000));
    assert_eq!(store.state.tasks[0].auto_start_at, Some(late.start));
    let regular = create(&mut store, Some(at(23, 45)));
    assert_eq!(store.state.meta.plan[1].task_id, regular.id);
    assert_eq!(store.state.meta.plan[1].start, at(9, 0) + 86_400_000);
    drop(store);
    let reopened = Store::open(dir.path()).unwrap();
    assert_eq!(reopened.state.meta.plan[0], late);
    assert!(reopened.state.segments.is_empty());
}

#[test]
fn regular_board_slot_survives_an_expired_overtime_alternative() {
    let (_dir, mut store) = setup();
    let task = create(&mut store, None);
    let preview = timeline::preview(
        &store.state,
        at(20, 0),
        &TimelineEdit::TaskSchedule {
            move_to_day: None,
            remaining_seconds: None,
            later: None,
            task_id: task.id,
            start: Some(at(20, 1)),
            exact: None,
            extend_hours: None,
        },
    )
    .unwrap();
    assert_eq!(preview.outside_hours.unwrap().start, at(20, 1));
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: preview.edit.unwrap(),
            anchor: preview.anchor,
            extend_deadlines: vec![],
            reason: preview.reason,
        },
        at(20, 3),
    );
    assert_eq!(store.state.meta.plan[0].start, at(9, 0) + 86_400_000);
}
