use chrono::{TimeZone, Utc};
use open_work::{actions, model::*, planner, reports, store::Store, timeline};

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
fn setup() -> (tempfile::TempDir, Store, Task) {
    let directory = tempfile::tempdir().unwrap();
    let mut store = Store::open(directory.path()).unwrap();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "UTC".into(),
                accepted: true,
                break_start: 0,
                break_end: 0,
                ..Calendar::default()
            },
        },
        at(10, 0),
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Continuity fixture".into(),
            color: "#648ed6".into(),
        },
        at(10, 0),
    );
    let project_id = store.state.projects[0].id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id,
            title: "Continuous task".into(),
            estimate_seconds: 3600,
            deadline: Some(at(12, 0)),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: None,
            auto_start: None,
            planned_start: Some(at(11, 0)),
        },
        at(10, 0),
    );
    let task = store.state.tasks[0].clone();
    (directory, store, task)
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
fn resizing_a_new_ticket_keeps_untracked_earlier_reservations_out_of_new_tails() {
    let (directory, mut store, earlier) = setup();
    let project_id = earlier.project_id.clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id: project_id.clone(),
            title: "New ticket".into(),
            estimate_seconds: 3600,
            deadline: Some(at(14, 0)),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Deadline),
            auto_start: Some(false),
            planned_start: Some(at(13, 0)),
        },
        at(11, 5),
    );
    let ticket = store.state.tasks[1].clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id,
            title: "Tomorrow's accepted work".into(),
            estimate_seconds: 1800,
            deadline: None,
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: None,
            auto_start: Some(false),
            planned_start: Some(at(11, 0) + 86_400_000),
        },
        at(11, 5),
    );
    // Accepted automatic blocks are reservations too, even without manual/pin flags.
    store.state.meta.plan.last_mut().unwrap().manual = false;
    let before = store.state.clone();
    let unchanged: Vec<_> = before
        .meta
        .plan
        .iter()
        .filter(|b| b.task_id != ticket.id)
        .cloned()
        .collect();
    for (anchor, added) in [(at(11, 5) + 125, 30), (at(11, 6) + 875, 5)] {
        let original = store
            .state
            .meta
            .plan
            .iter()
            .find(|b| b.task_id == ticket.id)
            .unwrap()
            .clone();
        let mut block = original.clone();
        block.end += added * 60_000;
        let edit = TimelineEdit::TaskTime {
            original,
            block: block.clone(),
            revise_estimate: false,
            split: false,
            extend_hours: None,
        };
        let prior = store.state.clone();
        let preview = timeline::preview(&store.state, anchor, &edit).unwrap();
        assert_eq!(store.state, prior);
        assert!(preview.conflicts.is_empty(), "{:?}", preview.conflicts);
        assert_eq!(
            preview
                .blocks
                .iter()
                .filter(|b| b.task_id != ticket.id)
                .cloned()
                .collect::<Vec<_>>(),
            unchanged,
            "Resizing a new ticket must not reserve untracked elapsed time for another task"
        );
        assert_eq!(
            preview
                .blocks
                .iter()
                .filter(|b| b.task_id == ticket.id)
                .count(),
            1
        );
        assert_eq!(
            preview
                .blocks
                .iter()
                .find(|b| b.task_id == ticket.id)
                .unwrap()
                .end,
            block.end
        );
        assert_eq!(
            preview
                .forecasts
                .iter()
                .find(|f| f.task_id == earlier.id)
                .unwrap()
                .remaining_seconds,
            3600
        );
        assert!(
            preview
                .forecasts
                .iter()
                .find(|f| f.task_id == earlier.id)
                .unwrap()
                .finish
                .unwrap()
                > at(12, 0),
            "A later forecast must remain an estimate rather than another reservation"
        );
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit,
                anchor,
                extend_deadlines: vec![],
                reason: "Extend only the new ticket".into(),
            },
            anchor,
        );
        assert_eq!(store.state.tasks[0], before.tasks[0]);
        assert_eq!(store.state.tasks[2], before.tasks[2]);
        assert_eq!(
            store.state.meta.baseline_blocks,
            before.meta.baseline_blocks
        );
        assert_eq!(store.state.segments, before.segments);
    }
    drop(store);
    let reopened = Store::open(directory.path()).unwrap();
    assert_eq!(
        reopened
            .state
            .meta
            .plan
            .iter()
            .filter(|b| b.task_id != ticket.id)
            .cloned()
            .collect::<Vec<_>>(),
        unchanged
    );
}

#[test]
fn break_edits_displace_reserved_capacity_without_accepting_untracked_time() {
    for mode in ["after_task", "at_time"] {
        let (_directory, mut store, task) = setup();
        let anchor = at(11, 5) + 125;
        let before = store.state.clone();
        let edit = TimelineEdit::Break {
            entry: PlannedBreak {
                id: format!("break-{}", id()),
                title: "Coffee".into(),
                break_type: "coffee".into(),
                preferred_start: at(11, 30),
                start: at(11, 30),
                end: at(11, 50),
                mode: mode.into(),
                archived: false,
            },
        };
        let preview = timeline::preview(&store.state, anchor, &edit).unwrap();
        assert!(preview.conflicts.is_empty());
        assert_eq!(store.state, before);
        assert_eq!(
            preview.blocks.iter().map(|b| b.end - b.start).sum::<i64>(),
            3_600_000,
            "Only displaced reserved capacity belongs in the new plan"
        );
        if mode == "after_task" {
            assert_eq!(preview.blocks, before.meta.plan);
            assert_eq!(preview.breaks[0].start, at(12, 0));
        } else {
            assert_eq!(preview.blocks.len(), 2);
            assert_eq!(preview.blocks.last().unwrap().end, at(12, 20));
        }
        assert_eq!(
            preview
                .forecasts
                .iter()
                .find(|f| f.task_id == task.id)
                .unwrap()
                .remaining_seconds,
            3600
        );
        apply(
            &mut store,
            Action::ApplyTimeline {
                edit,
                anchor,
                extend_deadlines: vec![],
                reason: "Review break without accepting extra work".into(),
            },
            anchor,
        );
        assert_eq!(store.state.segments, before.segments);
        assert_eq!(
            store.state.tasks[0].original_deadline,
            before.tasks[0].original_deadline
        );
    }
}

#[test]
fn repeated_live_reviews_do_not_create_subsecond_continuation_cards() {
    let (_directory, mut store, task) = setup();
    apply(&mut store, start(&task), at(11, 0));
    let actual = store.state.segments.clone();
    let baseline = store.state.meta.baseline_blocks.clone();
    for milliseconds in [125, 875, 1432, 2125] {
        let anchor = at(11, 5) + milliseconds;
        let preview = planner::current(&store.state, anchor, "Repeated live review").unwrap();
        assert!(preview.conflicts.is_empty());
        assert_eq!(
            preview.blocks.len(),
            1,
            "a fractional second must not create another card"
        );
        assert_eq!(preview.blocks[0].end, at(12, 0));
        assert_eq!(
            preview.blocks[0].start,
            at(11, 0),
            "review must retain the visible start of an ongoing reservation"
        );
        assert_eq!(preview.forecasts[0].finish, Some(at(12, 0)));
        apply(
            &mut store,
            Action::ApplyPlan {
                extend_deadlines: None,
                blocks: preview.blocks,
                anchor,
                reason: "Repeated live review".into(),
            },
            anchor,
        );
    }
    assert_eq!(store.state.segments, actual);
    assert_eq!(store.state.meta.baseline_blocks, baseline);
    assert_eq!(store.state.tasks[0].original_deadline, Some(at(12, 0)));
}

#[test]
fn legacy_continuations_and_new_remaining_allocations_rejoin_without_erasing_explicit_splits() {
    let (directory, mut store, task) = setup();
    let original = store.state.meta.plan[0].clone();
    let mut first = original.clone();
    first.end = at(11, 40);
    let mut second = original.clone();
    second.id = format!("{}-{}", task.id, first.end);
    second.start = first.end;
    second.end = at(12, 0) - 500;
    let mut third = second.clone();
    third.id = format!("{}-{}", task.id, second.end);
    third.start = second.end;
    third.end = at(12, 0);
    store.state.meta.plan = vec![first, second, third];
    store.persist(&Workspace::default(), None).unwrap();
    let before = store.state.clone();
    let preview =
        planner::current(&store.state, at(10, 30), "Repair continuation fragments").unwrap();
    assert_eq!(store.state, before);
    assert_eq!(preview.blocks, vec![original.clone()]);
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: preview.blocks,
            anchor: at(10, 30),
            reason: "Repair continuation fragments".into(),
        },
        at(10, 30),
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
    apply(&mut store, Action::UndoPlan { audit_id }, at(10, 30));
    assert_eq!(store.state.meta.plan, before.meta.plan);
    // A fresh review can repair again and survive reopening; audit retains the old fragments.
    let preview = planner::current(&store.state, at(10, 30), "Repair again").unwrap();
    apply(
        &mut store,
        Action::ApplyPlan {
            extend_deadlines: None,
            blocks: preview.blocks,
            anchor: at(10, 30),
            reason: "Repair again".into(),
        },
        at(10, 30),
    );
    drop(store);
    let mut store = Store::open(directory.path()).unwrap();
    assert_eq!(store.state.meta.plan, vec![original.clone()]);
    // Explicitly reserved capacity can be shorter than effort; its automatic continuation is one card.
    store.state.meta.plan[0].end = at(11, 40);
    let preview = planner::current(&store.state, at(10, 30), "Fill remaining effort").unwrap();
    assert_eq!(preview.blocks, vec![original]);
}

#[test]
fn expanding_and_moving_a_fragment_replaces_its_old_continuation_instead_of_overlapping_it() {
    let (_directory, mut store, task) = setup();
    let mut original = store.state.meta.plan[0].clone();
    original.end = at(11, 40);
    let mut tail = original.clone();
    tail.id = format!("{}-{}", task.id, original.end);
    tail.start = original.end;
    tail.end = at(12, 0);
    store.state.meta.plan = vec![original.clone(), tail];
    let before = store.state.clone();
    for (start, end, revise) in [(at(11, 0), at(12, 0), false), (at(13, 0), at(14, 0), false)] {
        let mut block = original.clone();
        block.start = start;
        block.end = end;
        let edit = TimelineEdit::TaskTime {
            original: original.clone(),
            block,
            revise_estimate: revise,
            split: false,
            extend_hours: None,
        };
        let preview = timeline::preview(&store.state, at(10, 30), &edit).unwrap();
        assert!(preview.conflicts.is_empty(), "{:?}", preview.conflicts);
        assert_eq!(preview.blocks.len(), 1);
        assert_eq!(
            (preview.blocks[0].start, preview.blocks[0].end),
            (start, end)
        );
        assert_eq!(store.state, before);
    }
}

#[test]
fn intentional_splits_pins_and_real_fixed_gaps_keep_their_boundaries() {
    let (_directory, mut store, task) = setup();
    let original = store.state.meta.plan[0].clone();
    let edit = TimelineEdit::TaskTime {
        original: original.clone(),
        block: original.clone(),
        revise_estimate: false,
        split: true,
        extend_hours: None,
    };
    let preview = timeline::preview(&store.state, at(10, 30), &edit).unwrap();
    assert_eq!(preview.blocks.len(), 2);
    assert_eq!(preview.blocks[0].end, preview.blocks[1].start);
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at(10, 30),
            extend_deadlines: vec![],
            reason: "Deliberate split".into(),
        },
        at(10, 30),
    );
    assert_eq!(
        planner::current(&store.state, at(10, 30), "Keep split")
            .unwrap()
            .blocks
            .len(),
        2
    );
    store.state.meta.plan = vec![Block {
        end: at(11, 30),
        pinned: true,
        ..original.clone()
    }];
    let pinned = planner::current(&store.state, at(10, 30), "Keep pin boundary").unwrap();
    assert_eq!(pinned.blocks.len(), 2);
    assert!(pinned.blocks[0].pinned);
    store.state.meta.plan.clear();
    store.state.events.push(CalendarEvent {
        id: id(),
        title: "Fixed meeting".into(),
        start: at(11, 30),
        end: at(12, 0),
        archived: false,
    });
    let preview = timeline::schedule_task(&store.state, at(10, 30), &task.id, at(11, 0)).unwrap();
    assert!(preview.conflicts.is_empty());
    assert_eq!(preview.blocks.len(), 2);
    assert_eq!(
        (preview.blocks[0].start, preview.blocks[0].end),
        (at(11, 0), at(11, 30))
    );
    assert_eq!(
        (preview.blocks[1].start, preview.blocks[1].end),
        (at(12, 0), at(12, 30))
    );
}

#[test]
fn a_deliberately_moved_continuation_keeps_its_separate_reservation() {
    let (_directory, mut store, task) = setup();
    let mut original = store.state.meta.plan[0].clone();
    original.end = at(11, 40);
    let mut tail = original.clone();
    // A move saved by an older build retained the generated ID for 11:40.
    tail.id = format!("{}-{}", task.id, original.end);
    tail.start = at(13, 0);
    tail.end = at(13, 20);
    store.state.meta.plan = vec![original.clone(), tail.clone()];
    let mut block = original.clone();
    block.end = at(11, 45);
    let edit = TimelineEdit::TaskTime {
        original,
        block,
        revise_estimate: false,
        split: false,
        extend_hours: None,
    };
    let preview = timeline::preview(&store.state, at(10, 30), &edit).unwrap();
    assert!(preview.conflicts.is_empty());
    assert!(preview.blocks.contains(&tail));
    // A new deliberate move also gets an explicit identity, so later edits
    // cannot mistake it for disposable automatic remainder.
    let mut block = tail.clone();
    block.start = at(14, 0);
    block.end = at(14, 20);
    let preview = timeline::preview(
        &store.state,
        at(10, 30),
        &TimelineEdit::TaskTime {
            original: tail,
            block,
            revise_estimate: false,
            split: false,
            extend_hours: None,
        },
    )
    .unwrap();
    let moved = preview
        .blocks
        .iter()
        .find(|b| b.start == at(14, 0))
        .unwrap();
    assert!(uuid::Uuid::parse_str(&moved.id).is_ok());
}

#[test]
fn short_confirmed_segments_credit_their_combined_elapsed_time_once() {
    let (_directory, mut store, task) = setup();
    for offset in [0, 500, 1000] {
        apply(&mut store, start(&task), at(11, 0) + offset);
        apply(&mut store, Action::Stop, at(11, 0) + offset + 400);
    }
    assert!(actions::active(&store.state).is_none());
    assert_eq!(
        planner::remaining(&task, &store.state.segments, at(11, 1)),
        3599
    );
    let report = reports::report(&store.state, "2026-11-16", at(11, 1)).unwrap();
    assert_eq!(
        report
            .totals
            .iter()
            .find(|t| t.category == "focus")
            .unwrap()
            .seconds,
        1
    );
}

fn reserve_task(store: &mut Store, project_id: &str, title: &str, start: i64) -> String {
    apply(
        store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id: project_id.into(),
            title: title.into(),
            estimate_seconds: 3600,
            deadline: Some(start + 3_600_000),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: None,
            auto_start: Some(false),
            planned_start: Some(start),
        },
        at(10, 0),
    );
    store.state.tasks.last().unwrap().id.clone()
}

fn spans(blocks: &[Block], task_id: &str) -> Vec<(i64, i64)> {
    blocks
        .iter()
        .filter(|b| b.task_id == task_id)
        .map(|b| (b.start, b.end))
        .collect()
}

#[test]
fn inserting_a_task_splits_occupied_work_and_pushes_following_reservations() {
    let (directory, mut store, first) = setup();
    let second = reserve_task(&mut store, &first.project_id, "Next task", at(12, 0));
    let moved = reserve_task(&mut store, &first.project_id, "Moved task", at(15, 0));
    let original = store.state.meta.plan.last().unwrap().clone();
    let edit = TimelineEdit::TaskTime {
        block: Block {
            start: at(11, 30),
            end: at(12, 30),
            ..original.clone()
        },
        original,
        revise_estimate: false,
        split: false,
        extend_hours: None,
    };
    let before = store.state.clone();
    let preview = timeline::preview(&store.state, at(10, 30), &edit).unwrap();
    assert_eq!(store.state, before);
    assert!(preview.conflicts.is_empty(), "{:?}", preview.conflicts);
    assert_eq!(
        spans(&preview.blocks, &first.id),
        vec![(at(11, 0), at(11, 30)), (at(12, 30), at(13, 0))]
    );
    assert_eq!(
        spans(&preview.blocks, &moved),
        vec![(at(11, 30), at(12, 30))]
    );
    assert_eq!(
        spans(&preview.blocks, &second),
        vec![(at(13, 0), at(14, 0))]
    );
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit,
            anchor: at(10, 30),
            extend_deadlines: vec![],
            reason: preview.reason,
        },
        at(10, 30),
    );
    assert_eq!(store.state.meta.plan, preview.blocks);
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    for (previous, task) in before.tasks.iter().zip(&store.state.tasks) {
        assert_eq!(task.estimate_seconds, previous.estimate_seconds);
        assert_eq!(task.deadline, previous.deadline);
        assert_eq!(task.original_deadline, previous.original_deadline);
    }
    drop(store);
    let mut store = Store::open(directory.path()).unwrap();
    assert_eq!(store.state.meta.plan, preview.blocks);
    let audit_id = store.state.audit.last().unwrap().id.clone();
    apply(&mut store, Action::UndoPlan { audit_id }, at(10, 30));
    assert_eq!(store.state.meta.plan, before.meta.plan);
    let original = store.state.meta.plan[0].clone();
    let resized = timeline::preview(
        &store.state,
        at(10, 30),
        &TimelineEdit::TaskTime {
            block: Block {
                end: at(12, 30),
                ..original.clone()
            },
            original,
            revise_estimate: true,
            split: false,
            extend_hours: None,
        },
    )
    .unwrap();
    assert!(resized.conflicts.is_empty(), "{:?}", resized.conflicts);
    assert_eq!(
        spans(&resized.blocks, &first.id),
        vec![(at(11, 0), at(12, 30))]
    );
    assert_eq!(
        spans(&resized.blocks, &second),
        vec![(at(12, 30), at(13, 30))]
    );
    assert_eq!(resized.task_changes[0].estimate_seconds, 5400);
}

#[test]
fn after_hours_edits_preserve_pins_and_offer_same_day_overtime_without_changing_hours() {
    let (_directory, mut store, task) = setup();
    let moved = reserve_task(&mut store, &task.project_id, "Moved after hours", at(15, 0));
    let displaced = reserve_task(&mut store, &task.project_id, "Late work", at(17, 0));
    let tomorrow = 86_400_000;
    let booking = reserve_task(
        &mut store,
        &task.project_id,
        "Tomorrow booking",
        at(9, 0) + tomorrow,
    );
    let original = store
        .state
        .meta
        .plan
        .iter()
        .find(|b| b.task_id == moved)
        .unwrap()
        .clone();
    let change = |extend_hours| TimelineEdit::TaskTime {
        original: original.clone(),
        block: Block {
            start: at(17, 30),
            end: at(18, 30),
            ..original.clone()
        },
        revise_estimate: false,
        split: false,
        extend_hours: Some(extend_hours),
    };
    let anchor = at(10, 30);
    let normal = timeline::preview(&store.state, anchor, &change(false)).unwrap();
    assert!(normal.offer_hours_extension);
    assert!(normal.conflicts.is_empty(), "{:?}", normal.conflicts);
    assert_eq!(
        spans(&normal.blocks, &moved),
        vec![(at(17, 30), at(18, 30))]
    );
    assert_eq!(
        spans(&normal.blocks, &displaced),
        vec![
            (at(17, 0), at(17, 30)),
            (at(10, 0) + tomorrow, at(10, 30) + tomorrow)
        ]
    );
    assert_eq!(
        spans(&normal.blocks, &booking),
        vec![(at(9, 0) + tomorrow, at(10, 0) + tomorrow)]
    );

    let mut pinned = store.state.clone();
    pinned
        .meta
        .plan
        .iter_mut()
        .find(|b| b.task_id == displaced)
        .unwrap()
        .pinned = true;
    let conflict = timeline::preview(&pinned, anchor, &change(true)).unwrap();
    assert!(conflict
        .conflicts
        .iter()
        .any(|c| c == "Planned reservations overlap"));
    assert_eq!(
        spans(&conflict.blocks, &displaced),
        vec![(at(17, 0), at(18, 0))]
    );

    apply(
        &mut store,
        Action::SaveEvent {
            id: None,
            title: "Late meeting".into(),
            start: at(18, 40),
            end: at(19, 0),
            archived: false,
            reason: "Protect a fixed meeting".into(),
        },
        anchor,
    );
    let overtime = timeline::preview(&store.state, anchor, &change(true)).unwrap();
    assert!(overtime.conflicts.is_empty(), "{:?}", overtime.conflicts);
    assert_eq!(
        spans(&overtime.blocks, &displaced),
        vec![
            (at(17, 0), at(17, 30)),
            (at(18, 30), at(18, 40)),
            (at(19, 0), at(19, 20))
        ]
    );
    let before = store.state.clone();
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: change(true),
            anchor,
            extend_deadlines: vec![],
            reason: overtime.reason,
        },
        anchor,
    );
    assert_eq!(store.state.meta.plan, overtime.blocks);
    assert_eq!(store.state.meta.calendar, before.meta.calendar);
    assert_eq!(store.state.projects, before.projects);
    assert_eq!(store.state.segments, before.segments);
    let forecast = planner::current(&store.state, anchor, "After applying overtime").unwrap();
    assert!(forecast.conflicts.is_empty(), "{:?}", forecast.conflicts);
    // A later automatic reservation still uses ordinary project hours.
    let future = reserve_task(&mut store, &task.project_id, "Regular hours", at(19, 30));
    assert_eq!(
        spans(&store.state.meta.plan, &future),
        vec![(at(10, 0) + tomorrow, at(11, 0) + tomorrow)]
    );
}

#[test]
fn timeline_reports_only_forecast_changes_caused_by_the_edit() {
    let (_directory, mut store, first) = setup();
    let moved = reserve_task(&mut store, &first.project_id, "Edited task", at(15, 0));
    let tomorrow = 86_400_000;
    let booking = reserve_task(
        &mut store,
        &first.project_id,
        "Next morning",
        at(10, 30) + tomorrow,
    );
    let task = store
        .state
        .tasks
        .iter_mut()
        .find(|t| t.id == booking)
        .unwrap();
    task.estimate_seconds = 5400;
    task.planned_start = Some(at(10, 0));
    let unchanged = task.clone();
    store.state.meta.plan.push(Block {
        id: id(),
        task_id: booking.clone(),
        start: at(10, 0),
        end: at(10, 30),
        manual: true,
        pinned: false,
    });
    store.state.tasks.push(Task {
        description: String::new(),
        id: id(),
        title: "Unscheduled work".into(),
        estimate_seconds: 86_400,
        planned_start: None,
        order: -1,
        ..first
    });
    let original = store
        .state
        .meta
        .plan
        .iter()
        .find(|b| b.task_id == moved)
        .unwrap()
        .clone();
    let change = |start| TimelineEdit::TaskTime {
        original: original.clone(),
        block: Block {
            start,
            end: start + 3_600_000,
            ..original.clone()
        },
        revise_estimate: false,
        split: false,
        extend_hours: None,
    };
    let forecast_finish = |preview: &Preview| {
        preview
            .forecasts
            .iter()
            .find(|f| f.task_id == booking)
            .unwrap()
            .finish
            .unwrap()
    };
    let anchor = at(13, 0);
    let global = planner::current(&store.state, anchor, "Workspace forecast").unwrap();
    for start in [at(19, 30), at(9, 29) + tomorrow] {
        let preview = timeline::preview(&store.state, anchor, &change(start)).unwrap();
        assert!(preview.conflicts.is_empty(), "{:?}", preview.conflicts);
        assert_eq!(
            spans(&preview.blocks, &booking),
            vec![(at(10, 30) + tomorrow, at(11, 30) + tomorrow)]
        );
        assert_eq!(forecast_finish(&preview), at(12, 0) + tomorrow);
        assert!(forecast_finish(&global) > forecast_finish(&preview));
        assert!(!preview.forecast_changes.unwrap().contains(&booking));
        assert!(!preview
            .deadline_options
            .iter()
            .any(|option| option.task_id == booking));
    }
    let later = timeline::preview(&store.state, anchor, &change(at(11, 30) + tomorrow)).unwrap();
    assert_eq!(
        spans(&later.blocks, &booking),
        vec![(at(10, 30) + tomorrow, at(11, 30) + tomorrow)]
    );
    assert_eq!(forecast_finish(&later), at(13, 0) + tomorrow);
    assert!(later.forecast_changes.unwrap().contains(&booking));
    assert!(later
        .deadline_options
        .iter()
        .any(|option| option.task_id == booking));
    apply(
        &mut store,
        Action::ApplyTimeline {
            edit: change(at(9, 29) + tomorrow),
            anchor,
            extend_deadlines: vec![],
            reason: "Use the free time before the next booking".into(),
        },
        anchor,
    );
    assert_eq!(
        store.state.tasks.iter().find(|t| t.id == booking),
        Some(&unchanged)
    );
    assert_eq!(
        spans(&store.state.meta.plan, &booking),
        vec![
            (at(10, 0), at(10, 30)),
            (at(10, 30) + tomorrow, at(11, 30) + tomorrow),
        ]
    );
}
