use chrono::{TimeZone, Utc};
use open_work::{actions, model::*, planner, store::Store, timeline};

fn at(hour: u32, minute: u32) -> i64 {
    Utc.with_ymd_and_hms(2026, 10, 30, hour, minute, 0)
        .unwrap()
        .timestamp_millis()
}
fn apply(store: &mut Store, action: Action, at: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, at)
        .unwrap();
}
fn setup(running: bool) -> (tempfile::TempDir, Store, Block) {
    let directory = tempfile::tempdir().unwrap();
    let mut store = Store::open(directory.path()).unwrap();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "UTC".into(),
                accepted: true,
                ..Calendar::default()
            },
        },
        at(10, 0),
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Platform".into(),
            color: "#648ed6".into(),
        },
        at(10, 0),
    );
    let project = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: None,
            timer_mode: None,
            project_id: project,
            title: "Feature work".into(),
            estimate_seconds: 3600,
            deadline: Some(at(12, 0)),
            warn_if_overdue: None,
            priority: "normal".into(),
            planned_start: None,
        },
        at(10, 0),
    );
    let task = store.state.tasks[0].clone();
    let block = Block {
        id: id(),
        task_id: task.id.clone(),
        start: at(11, 0),
        end: at(12, 0),
        manual: true,
        pinned: false,
    };
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![block.clone()],
            anchor: at(10, 0),
            reason: "Accepted work slot".into(),
        },
        at(10, 0),
    );
    if running {
        apply(
            &mut store,
            Action::Start {
                activity: Activity {
                    task_id: Some(task.id),
                    project_id: Some(task.project_id),
                    title: task.title,
                    category: "focus".into(),
                    notes: String::new(),
                    manual_stop: None,
                },
            },
            at(11, 0),
        );
    }
    (directory, store, block)
}
fn pause(mode: &str, minutes: i64) -> TimelineEdit {
    TimelineEdit::Break {
        entry: PlannedBreak {
            id: format!("break-{}", id()),
            title: "Coffee".into(),
            break_type: "coffee".into(),
            preferred_start: at(11, 30),
            start: at(11, 30),
            end: at(11, 30) + minutes * 60_000,
            mode: mode.into(),
            archived: false,
        },
    }
}

#[test]
fn moving_lunch_reuses_its_remaining_minutes_after_the_intervening_task() {
    let (directory, mut store, task_block) = setup(false);
    let lunch_id = format!("break-{}", id());
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: TimelineEdit::Break {
                entry: PlannedBreak {
                    id: lunch_id.clone(),
                    title: "Lunch".into(),
                    break_type: "lunch".into(),
                    preferred_start: at(10, 0),
                    start: at(10, 0),
                    end: at(11, 0),
                    mode: "after_task".into(),
                    archived: false,
                },
            },
            anchor: at(10, 0),
            extend_deadlines: vec![],
            reason: "Reserve lunch".into(),
        },
        at(10, 0),
    );
    let edit = TimelineEdit::MoveRemaining {
        reservation_id: lunch_id.clone(),
        start: at(11, 10),
        remainder_id: id(),
    };
    assert!(timeline::preview(&store.state, at(11, 5), &edit).is_err());
    let task = store.state.tasks[0].clone();
    apply(
        &mut store,
        Action::Start {
            activity: Activity {
                task_id: Some(task.id),
                project_id: Some(task.project_id),
                title: task.title,
                category: "focus".into(),
                notes: String::new(),
                manual_stop: None,
            },
        },
        at(10, 32),
    );
    let running = timeline::preview(&store.state, at(10, 35), &edit).unwrap();
    assert_eq!(running.breaks[0].end, at(10, 32));
    apply(&mut store, Action::Stop, at(11, 4));
    let anchor = at(11, 5);
    let before = store.state.clone();
    assert_eq!(
        store
            .snapshot("2026-10-30", anchor)
            .unwrap()
            .interrupted_break_ids,
        vec![lunch_id]
    );
    let preview = timeline::preview(&store.state, anchor, &edit).unwrap();
    assert_eq!(store.state, before);
    assert_eq!(preview.blocks, vec![task_block]);
    assert_eq!(preview.breaks[0].end, at(10, 32));
    assert_eq!(preview.breaks[1].start, at(12, 0));
    assert_eq!(preview.breaks[1].end, at(12, 28));
    assert_eq!(preview.breaks[1].title, "Lunch");
    assert_eq!(preview.breaks[1].mode, "after_task");
    assert!(timeline::preview(&store.state, at(11, 11), &edit).is_err());
    let action = Action::ApplyTimeline {
        edit,
        anchor,
        extend_deadlines: vec![],
        reason: "Move remaining lunch".into(),
    };
    assert!(store
        .execute_at(&id(), store.state.meta.version, action.clone(), at(12, 1))
        .is_err());
    assert_eq!(store.state, before);
    apply(&mut store, action, at(11, 11));
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(store.state.tasks, before.tasks);
    assert_eq!(store.state.breaks, preview.breaks);
    let reopened = Store::open(directory.path()).unwrap();
    assert_eq!(reopened.state.breaks, preview.breaks);
    assert!(reopened
        .snapshot("2026-10-30", at(11, 11))
        .unwrap()
        .interrupted_break_ids
        .is_empty());
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(11, 11));
    assert_eq!(store.state.breaks, before.breaks);
    assert_eq!(store.state.segments, before.segments);
}

#[test]
fn moving_a_recorded_break_uses_its_stop_and_rejects_a_consumed_break() {
    for stop in [at(12, 30), at(13, 5)] {
        let (_directory, mut store, _) = setup(false);
        let TimelineEdit::Break { mut entry } = pause("at_time", 60) else {
            unreachable!();
        };
        entry.start = at(12, 0);
        entry.end = at(13, 0);
        entry.preferred_start = entry.start;
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit: TimelineEdit::Break {
                    entry: entry.clone(),
                },
                anchor: at(10, 0),
                extend_deadlines: vec![],
                reason: "Reserve a break".into(),
            },
            at(10, 0),
        );
        apply(
            &mut store,
            Action::StartBreak {
                id: entry.id.clone(),
            },
            entry.start,
        );
        let edit = TimelineEdit::MoveRemaining {
            reservation_id: entry.id,
            start: at(14, 0),
            remainder_id: id(),
        };
        assert!(timeline::preview(&store.state, at(12, 10), &edit).is_err());
        apply(&mut store, Action::Stop, stop);
        let result = timeline::preview(&store.state, at(13, 15), &edit);
        if stop < entry.end {
            let preview = result.unwrap();
            assert_eq!(preview.breaks[0].end, stop);
            assert_eq!(preview.breaks[1].start, at(14, 0));
            assert_eq!(preview.breaks[1].end, at(14, 0) + entry.end - stop);
        } else {
            assert!(result.is_err());
        }
    }
}

#[test]
fn moving_a_paused_task_preserves_its_effort_actual_time_and_pause() {
    let (_directory, mut store, block) = setup(true);
    let edit = TimelineEdit::MoveRemaining {
        reservation_id: block.id.clone(),
        start: at(12, 30),
        remainder_id: id(),
    };
    let anchor = at(11, 25);
    assert!(timeline::preview(&store.state, anchor, &edit).is_err());
    let segment_id = actions::active(&store.state).unwrap().id.clone();
    apply(&mut store, Action::PauseTask { segment_id }, at(11, 20));
    let before = store.state.clone();
    let preview = timeline::preview(&store.state, anchor, &edit).unwrap();
    assert_eq!(preview.blocks[0].start, block.start);
    assert_eq!(preview.blocks[0].end, at(11, 20));
    assert_eq!(preview.blocks[1].start, at(12, 30));
    assert_eq!(preview.blocks[1].end, at(13, 10));
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor,
            extend_deadlines: vec![],
            reason: "Move remaining focus time".into(),
        },
        anchor,
    );
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(
        store.state.meta.paused_task_ids,
        before.meta.paused_task_ids
    );
    assert_eq!(store.state.tasks[0].planned_start, Some(at(12, 30)));
    assert_eq!(
        store.state.tasks[0].estimate_seconds,
        before.tasks[0].estimate_seconds
    );
    assert_eq!(store.state.tasks[0].deadline, before.tasks[0].deadline);
    assert_eq!(store.state.meta.plan, preview.blocks);
}

#[test]
fn break_edits_do_not_reserve_backlog_or_carry_expired_work_forward() {
    for mode in ["after_task", "at_time", "remove"] {
        let (directory, mut store, _) = setup(false);
        let anchor = at(12, 40) + 3 * 86_400_000;
        let project_id = store.state.projects[0].id.clone();
        apply(
            &mut store,
            Action::CreateTask {
                extend_hours: None,
                external: None,
                description: None,
                project_id,
                title: "Unscheduled backlog".into(),
                estimate_seconds: 1800,
                deadline: Some(anchor + 600_000),
                warn_if_overdue: None,
                priority: "high".into(),
                planned_start: None,
                auto_start: Some(false),
                timer_mode: Some(TimerMode::Deadline),
            },
            anchor,
        );
        let lunch = PlannedBreak {
            id: format!("break-{}", id()),
            title: "Lunch".into(),
            break_type: "lunch".into(),
            preferred_start: at(13, 0) + 3 * 86_400_000,
            start: at(13, 0) + 3 * 86_400_000,
            end: at(14, 0) + 3 * 86_400_000,
            mode: "after_task".into(),
            archived: false,
        };
        store.state.breaks = vec![lunch.clone()];
        let before = store.state.clone();
        let mut entry = lunch.clone();
        entry.end += 30 * 60_000;
        if mode == "remove" {
            entry.archived = true;
        } else {
            entry.mode = mode.into();
        }
        let edit = TimelineEdit::Break { entry };
        let preview = timeline::preview(&store.state, anchor, &edit).unwrap();
        assert_eq!(store.state, before);
        assert!(
            preview.blocks.is_empty(),
            "A break edit accepted unrelated work"
        );
        assert!(preview.forecasts.is_empty());
        assert!(preview.deadline_options.is_empty());
        assert!(preview.conflicts.is_empty());
        assert_eq!(preview.breaks[0].start, lunch.start);
        assert_eq!(preview.breaks[0].end, lunch.end + 30 * 60_000);
        assert!(store
            .execute_at(
                &id(),
                store.state.meta.version,
                Action::ApplyTimeline {
                    edit: edit.clone(),
                    anchor,
                    extend_deadlines: vec![store.state.tasks[1].id.clone()],
                    reason: "Reject an unrelated backlog deadline extension".into(),
                },
                anchor,
            )
            .is_err());
        assert_eq!(store.state, before);
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit,
                anchor,
                extend_deadlines: vec![],
                reason: "Change only lunch".into(),
            },
            anchor,
        );
        assert_eq!(store.state.meta.plan, before.meta.plan);
        assert_eq!(store.state.tasks, before.tasks);
        assert_eq!(store.state.segments, before.segments);
        assert_eq!(store.state.reports, before.reports);
        assert_eq!(store.state.meta.baseline, before.meta.baseline);
        assert_eq!(
            store.state.meta.baseline_blocks,
            before.meta.baseline_blocks
        );
        drop(store);
        let reopened = Store::open(directory.path()).unwrap();
        assert_eq!(reopened.state.meta.plan, before.meta.plan);
        assert_eq!(reopened.state.tasks, before.tasks);
    }
}

#[test]
fn task_duration_edits_adjust_reserved_work_without_accepting_other_backlog() {
    let (_directory, mut store, block) = setup(false);
    let project_id = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id,
            title: "Leave unscheduled".into(),
            estimate_seconds: 7200,
            deadline: None,
            warn_if_overdue: None,
            priority: "high".into(),
            planned_start: None,
            auto_start: Some(false),
            timer_mode: Some(TimerMode::Manual),
        },
        at(10, 0),
    );
    let before = store.state.clone();
    let mut changed = block.clone();
    changed.end += 15 * 60_000;
    let edit = TimelineEdit::TaskTime {
        original: block.clone(),
        block: changed,
        revise_estimate: true,
        split: false,
        extend_hours: None,
    };
    let preview = timeline::preview(&store.state, at(10, 0), &edit).unwrap();
    assert_eq!(store.state, before);
    assert!(preview.blocks.iter().all(|b| b.task_id == block.task_id));
    assert_eq!(preview.forecasts.len(), 1);
    assert_eq!(preview.forecasts[0].task_id, block.task_id);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at(10, 0),
            extend_deadlines: vec![],
            reason: "Extend only reserved work".into(),
        },
        at(10, 0),
    );
    assert!(store
        .state
        .meta
        .plan
        .iter()
        .all(|b| b.task_id == block.task_id));
    assert_eq!(store.state.tasks[1], before.tasks[1]);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    assert_eq!(store.state.segments, before.segments);
}

#[test]
fn flexible_break_moves_after_ongoing_work_without_splitting_or_deadline_changes() {
    let (_d, mut store, _) = setup(true);
    let before = store.state.clone();
    let active = actions::active(&store.state).unwrap().clone();
    let edit = pause("after_task", 30);
    let preview = timeline::preview(&store.state, at(11, 10), &edit).unwrap();
    assert_eq!(store.state, before);
    assert!(preview.conflicts.is_empty());
    assert_eq!(
        (preview.breaks[0].start, preview.breaks[0].end),
        (at(12, 0), at(12, 30))
    );
    assert_eq!(preview.forecasts[0].finish, Some(at(12, 0)));
    assert!(preview.deadline_options.is_empty());
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at(11, 10),
            extend_deadlines: vec![],
            reason: "Move coffee after the task".into(),
        },
        at(11, 10),
    );
    assert_eq!(actions::active(&store.state).unwrap(), &active);
    assert_eq!(store.state.tasks[0].deadline, Some(at(12, 0)));
    assert_eq!(store.state.meta.plan.len(), 1);
    assert_eq!(store.state.meta.plan[0].end, at(12, 0));
}
#[test]
fn started_flexible_break_can_resize_without_moving_its_start_or_actual_history() {
    for end in [at(12, 45), at(12, 15), at(12, 10)] {
        let (_d, mut store, _) = setup(true);
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit: pause("after_task", 30),
                anchor: at(11, 10),
                extend_deadlines: vec![],
                reason: "Coffee after work".into(),
            },
            at(11, 10),
        );
        // A future flexible break exercises the resolver as well as its fast path.
        let mut later = store.state.breaks[0].clone();
        later.id = format!("break-{}", id());
        later.preferred_start = at(14, 0);
        later.start = at(14, 0);
        later.end = at(14, 20);
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit: TimelineEdit::Break { entry: later },
                anchor: at(11, 10),
                extend_deadlines: vec![],
                reason: "Later pause".into(),
            },
            at(11, 10),
        );
        let original = store.state.breaks[0].clone();
        assert_eq!(original.start, at(12, 0));
        let before = store.state.clone();
        let mut entry = original.clone();
        entry.end = end;
        let edit = TimelineEdit::Break { entry };
        let preview = timeline::preview(&store.state, at(12, 10), &edit).unwrap();
        assert_eq!(store.state, before);
        assert_eq!(preview.breaks[0].start, original.start);
        assert_eq!(preview.breaks[0].preferred_start, original.preferred_start);
        assert_eq!(preview.breaks[0].end, end);
        assert!(preview.conflicts.is_empty());
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit,
                anchor: at(12, 10),
                extend_deadlines: vec![],
                reason: "Resize ongoing coffee".into(),
            },
            at(12, 10),
        );
        assert_eq!(store.state.breaks[0].start, original.start);
        assert_eq!(store.state.breaks[0].end, end);
        assert_eq!(store.state.segments, before.segments);
        assert_eq!(
            store.state.tasks[0].original_deadline,
            before.tasks[0].original_deadline
        );
    }
}

#[test]
fn ongoing_break_cannot_end_in_the_past_or_move_its_start_and_expired_review_is_atomic() {
    let (_d, mut store, _) = setup(false);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: pause("at_time", 30),
            anchor: at(10, 0),
            extend_deadlines: vec![],
            reason: "Coffee".into(),
        },
        at(10, 0),
    );
    let before = store.state.clone();
    for (start, end, preferred) in [
        (at(11, 30), at(11, 39), at(11, 30)),
        (at(11, 45), at(12, 15), at(11, 45)),
        (at(11, 30), at(12, 15), at(11, 0)),
    ] {
        let mut entry = store.state.breaks[0].clone();
        entry.start = start;
        entry.end = end;
        entry.preferred_start = preferred;
        assert!(
            timeline::preview(&store.state, at(11, 40), &TimelineEdit::Break { entry }).is_err()
        );
    }
    let mut entry = store.state.breaks[0].clone();
    entry.end = at(11, 45);
    let edit = TimelineEdit::Break { entry };
    assert!(timeline::preview(&store.state, at(11, 40), &edit).is_ok());
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::ApplyTimeline {
                edit,
                anchor: at(11, 40),
                extend_deadlines: vec![],
                reason: "Expired review".into()
            },
            at(11, 46)
        )
        .is_err());
    assert_eq!(store.state, before);
    assert!(timeline::preview(&store.state, at(11, 40), &pause("at_time", 30)).is_err());
}

#[test]
fn ongoing_task_end_respects_live_time_in_preview_and_apply_without_rewriting_actuals() {
    let (_d, mut store, original) = setup(true);
    let before = store.state.clone();
    for (start, end) in [(at(11, 0), at(11, 9)), (at(11, 15), at(12, 15))] {
        let mut block = original.clone();
        block.start = start;
        block.end = end;
        assert!(timeline::preview(
            &store.state,
            at(11, 10),
            &TimelineEdit::TaskTime {
                original: original.clone(),
                block,
                revise_estimate: false,
                split: false,
                extend_hours: None,
            }
        )
        .is_err());
    }
    for end in [at(11, 10), at(11, 15), at(12, 30)] {
        let mut block = original.clone();
        block.end = end;
        let edit = TimelineEdit::TaskTime {
            original: original.clone(),
            block,
            revise_estimate: false,
            split: false,
            extend_hours: None,
        };
        assert!(timeline::preview(&store.state, at(11, 10), &edit).is_ok());
        if end == at(11, 15) {
            assert!(store
                .execute_at(
                    &id(),
                    store.state.meta.version,
                    Action::ApplyTimeline {
                        edit,
                        anchor: at(11, 10),
                        extend_deadlines: vec![],
                        reason: "Expired task resize".into()
                    },
                    at(11, 16)
                )
                .is_err());
        }
    }
    assert_eq!(store.state, before);
}
#[test]
fn keeping_break_time_extends_finish_and_deadline_only_with_explicit_selection() {
    for extend in [false, true] {
        let (_d, mut store, _) = setup(true);
        let edit = pause("at_time", 30);
        let preview = timeline::preview(&store.state, at(11, 10), &edit).unwrap();
        assert!(preview.conflicts.is_empty());
        assert_eq!(preview.forecasts[0].finish, Some(at(12, 30)));
        assert_eq!(preview.deadline_options.len(), 1);
        assert_eq!(
            (
                preview.deadline_options[0].before,
                preview.deadline_options[0].after
            ),
            (at(12, 0), at(12, 30))
        );
        let task_id = store.state.tasks[0].id.clone();
        let actual = store.state.segments.clone();
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit,
                anchor: at(11, 10),
                extend_deadlines: if extend { vec![task_id] } else { vec![] },
                reason: "Reviewed coffee break".into(),
            },
            at(11, 10),
        );
        assert_eq!(
            store.state.tasks[0].deadline,
            Some(if extend { at(12, 30) } else { at(12, 0) })
        );
        assert_eq!(store.state.tasks[0].warn_if_overdue, extend);
        assert_eq!(store.state.tasks[0].original_deadline, Some(at(12, 0)));
        assert_eq!(store.state.segments, actual);
        assert_eq!(
            store
                .state
                .meta
                .plan
                .iter()
                .map(|b| b.end - b.start.max(at(11, 10)))
                .sum::<i64>(),
            50 * 60_000
        );
        assert_eq!(store.state.meta.plan[0].start, at(11, 0));
        let audit = store
            .state
            .audit
            .iter()
            .rev()
            .find(|a| a.kind == "apply_timeline")
            .unwrap()
            .id
            .clone();
        apply(&mut store, Action::UndoPlan { audit_id: audit }, at(11, 11));
        assert!(store.state.breaks.is_empty());
        assert!(!store.state.tasks[0].warn_if_overdue);
        assert_eq!(store.state.tasks[0].deadline, Some(at(12, 0)));
        assert_eq!(store.state.segments, actual);
    }
}
#[test]
fn resize_can_change_reservation_only_or_revise_remaining_effort_without_double_credit() {
    for (end, revise, expected_remaining) in [
        (at(12, 30), false, 3000),
        (at(12, 30), true, 4800),
        (at(11, 45), true, 2100),
    ] {
        let (_d, mut store, original) = setup(true);
        let mut block = original.clone();
        block.end = end;
        let edit = TimelineEdit::TaskTime {
            original,
            block,
            revise_estimate: revise,
            split: false,
            extend_hours: None,
        };
        let preview = timeline::preview(&store.state, at(11, 10), &edit).unwrap();
        assert!(preview.conflicts.is_empty());
        assert_eq!(preview.forecasts[0].remaining_seconds, expected_remaining);
        let actual = store.state.segments.clone();
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit,
                anchor: at(11, 10),
                extend_deadlines: vec![],
                reason: "Reviewed duration change".into(),
            },
            at(11, 10),
        );
        assert_eq!(
            planner::remaining(&store.state.tasks[0], &store.state.segments, at(11, 10)),
            expected_remaining
        );
        assert_eq!(store.state.tasks[0].original_seconds, 3600);
        assert_eq!(store.state.segments, actual);
        assert_eq!(
            planner::remaining(&store.state.tasks[0], &store.state.segments, at(11, 20)),
            expected_remaining - 600
        );
    }
}
#[test]
fn break_edit_and_remove_are_reviewed_and_stale_undo_is_rejected() {
    let (_d, mut store, _) = setup(false);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: pause("after_task", 20),
            anchor: at(10, 0),
            extend_deadlines: vec![],
            reason: "Coffee".into(),
        },
        at(10, 0),
    );
    let mut entry = store.state.breaks[0].clone();
    entry.break_type = "lunch".into();
    entry.title = "Lunch".into();
    entry.preferred_start = at(14, 0);
    entry.start = at(14, 0);
    entry.end = at(14, 40);
    let edit = TimelineEdit::Break { entry };
    let preview = timeline::preview(&store.state, at(10, 0), &edit).unwrap();
    assert_eq!(
        (preview.breaks[0].start, preview.breaks[0].end),
        (at(14, 0), at(14, 40))
    );
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at(10, 0),
            extend_deadlines: vec![],
            reason: "Changed break type and duration".into(),
        },
        at(10, 0),
    );
    let audit = store.state.audit.last().unwrap().id.clone();
    apply(
        &mut store,
        Action::CreateProject {
            name: "New work".into(),
            color: "#648ed6".into(),
        },
        at(10, 1),
    );
    let before = store.state.clone();
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::UndoPlan { audit_id: audit },
            at(10, 1)
        )
        .is_err());
    assert_eq!(store.state, before);
    let mut archived = store.state.breaks[0].clone();
    archived.archived = true;
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: TimelineEdit::Break { entry: archived },
            anchor: at(10, 2),
            extend_deadlines: vec![],
            reason: "Remove planned lunch".into(),
        },
        at(10, 2),
    );
    assert!(store.state.breaks[0].archived);
    assert!(store
        .state
        .audit
        .iter()
        .any(|a| a.reason == "Changed break type and duration"));
}
#[test]
fn hard_break_cannot_overwrite_pinned_work_or_silently_extend_unreviewed_deadlines() {
    let (_d, mut store, mut block) = setup(false);
    block.pinned = true;
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: vec![block],
            anchor: at(10, 0),
            reason: "Pinned".into(),
        },
        at(10, 0),
    );
    let edit = pause("at_time", 30);
    assert!(!timeline::preview(&store.state, at(10, 0), &edit)
        .unwrap()
        .conflicts
        .is_empty());
    let before = store.state.clone();
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::ApplyTimeline {
                edit,
                anchor: at(10, 0),
                extend_deadlines: vec![],
                reason: "Must not overwrite a pin".into()
            },
            at(10, 0)
        )
        .is_err());
    assert_eq!(store.state, before);
    let edit = pause("after_task", 20);
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::ApplyTimeline {
                edit,
                anchor: at(10, 0),
                extend_deadlines: vec![store.state.tasks[0].id.clone()],
                reason: "Not an eligible deadline extension".into()
            },
            at(10, 0)
        )
        .is_err());
    assert_eq!(store.state, before);
}

fn make_v1(directory: &std::path::Path, fail: bool) {
    let conn = rusqlite::Connection::open(directory.join("open-work.sqlite")).unwrap();
    conn.execute("DELETE FROM schema_versions WHERE version>=2", [])
        .unwrap();
    let data: String = conn
        .query_row("SELECT data FROM metadata WHERE id=1", [], |r| r.get(0))
        .unwrap();
    let mut meta: Meta = serde_json::from_str(&data).unwrap();
    meta.calendar.break_start = 780;
    meta.calendar.break_end = 840;
    meta.baseline_calendar = Some(meta.calendar.clone());
    conn.execute(
        "UPDATE metadata SET data=?1 WHERE id=1",
        [serde_json::to_string(&meta).unwrap()],
    )
    .unwrap();
    if fail {
        conn.execute_batch("CREATE TRIGGER fail_upgrade BEFORE INSERT ON schema_versions WHEN NEW.version=2 BEGIN SELECT RAISE(ABORT,'upgrade rejected'); END;").unwrap();
    }
}
#[test]
fn v1_upgrade_backs_up_and_preserves_original_records_and_calendar_baseline() {
    let (directory, store, _) = setup(false);
    let task = store.state.tasks[0].clone();
    drop(store);
    make_v1(directory.path(), false);
    let mut upgraded = Store::open(directory.path()).unwrap();
    assert_eq!(upgraded.state.tasks[0], task);
    assert_eq!(
        (
            upgraded.state.meta.calendar.break_start,
            upgraded.state.meta.calendar.break_end
        ),
        (0, 0)
    );
    assert_eq!(
        upgraded
            .state
            .meta
            .baseline_calendar
            .as_ref()
            .unwrap()
            .break_start,
        780
    );
    assert!(!upgraded.state.breaks.is_empty());
    assert!(upgraded
        .state
        .breaks
        .iter()
        .all(|b| b.title == "Lunch" && b.mode == "after_task" && b.end - b.start == 3_600_000));
    assert_eq!(
        upgraded
            .conn
            .query_row("SELECT max(version) FROM schema_versions", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        15
    );
    let backup = std::fs::read_dir(directory.path().join("backups"))
        .unwrap()
        .filter_map(Result::ok)
        .map(|e| e.path())
        .find(|p| {
            p.extension().is_some_and(|e| e == "sqlite")
                && rusqlite::Connection::open(p)
                    .unwrap()
                    .query_row("SELECT max(version) FROM schema_versions", [], |r| {
                        r.get::<_, i64>(0)
                    })
                    .unwrap()
                    == 1
        })
        .unwrap();
    let source = rusqlite::Connection::open(&backup).unwrap();
    assert_eq!(
        source
            .query_row("SELECT max(version) FROM schema_versions", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    drop(source);
    assert!(upgraded
        .handle(Request::Restore {
            path: backup.to_string_lossy().into()
        })
        .error
        .is_none());
    assert_eq!(upgraded.state.tasks[0], task);
    assert!(!upgraded.state.breaks.is_empty());
    assert_eq!(
        upgraded
            .conn
            .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
}
#[test]
fn failed_v1_upgrade_rolls_back_all_breaks_and_metadata() {
    let (directory, store, _) = setup(false);
    drop(store);
    make_v1(directory.path(), true);
    assert!(Store::open(directory.path()).is_err());
    let conn = rusqlite::Connection::open(directory.path().join("open-work.sqlite")).unwrap();
    assert_eq!(
        conn.query_row("SELECT max(version) FROM schema_versions", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        conn.query_row(
            "SELECT count(*) FROM entities WHERE kind='break'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        0
    );
    let data: String = conn
        .query_row("SELECT data FROM metadata WHERE id=1", [], |r| r.get(0))
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Meta>(&data)
            .unwrap()
            .calendar
            .break_start,
        780
    );
}
