use open_work::{actions, model::*, store::Store, task_time};
use std::sync::Arc;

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
        Action::CreateProject {
            name: "Task time fixture".into(),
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
            title: "Measured task".into(),
            estimate_seconds: 3600,
            deadline: None,
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Manual),
            auto_start: Some(false),
            planned_start: None,
        },
        AT,
    );
    let activity = Activity {
        task_id: Some(store.state.tasks[0].id.clone()),
        project_id: Some(project_id),
        title: "Measured task".into(),
        category: "focus".into(),
        notes: String::new(),
        manual_stop: None,
    };
    (dir, store, activity)
}
fn manual(store: &mut Store, activity: &Activity, start: i64, end: i64, approximate: bool) {
    apply(
        store,
        Action::Manual {
            activity: activity.clone(),
            start,
            end,
            approximate,
            replace_overlaps: false,
            reason: "Private timing fixture".into(),
        },
        AT,
    );
}

#[test]
fn totals_span_dates_preserve_milliseconds_and_follow_corrections_after_reload() {
    let (dir, mut store, activity) = setup();
    let task_id = activity.task_id.as_ref().unwrap();
    manual(
        &mut store,
        &activity,
        AT - 86_400_000,
        AT - 86_399_400,
        false,
    );
    let original = store.state.segments[0].id.clone();
    manual(&mut store, &activity, AT - 1000, AT - 400, false);
    manual(&mut store, &activity, AT - 100_000, AT - 40_000, true);
    let total = &store.snapshot("2026-10-30", AT).unwrap().task_times[task_id];
    assert_eq!(total.confirmed_millis, 1200);
    assert_eq!(total.approximate_millis, 60_000);
    assert_eq!(total.today_millis, 60_600);
    // The day response contains just one day, but task totals contain all dates.
    assert_eq!(
        store
            .snapshot("2026-10-30", AT)
            .unwrap()
            .state
            .segments
            .len(),
        2
    );
    assert!(store
        .snapshot("2026-11-02", AT)
        .unwrap()
        .state
        .segments
        .is_empty());
    assert_eq!(
        store.snapshot("2026-11-02", AT).unwrap().task_times[task_id],
        *total
    );
    let history = store.state.clone();
    apply(
        &mut store,
        Action::CorrectSegment {
            id: original,
            activity: activity.clone(),
            start: AT - 86_400_000,
            end: AT - 86_398_400,
            approximate: false,
            reason: "Correct one measured second".into(),
        },
        AT,
    );
    assert_eq!(
        store.snapshot("2026-11-02", AT).unwrap().task_times[task_id].confirmed_millis,
        2200
    );
    assert!(store.state.segments[0].superseded);
    assert_eq!(store.state.tasks, history.tasks);
    drop(store);
    let store = Store::open(dir.path()).unwrap();
    let total = &store.snapshot("2026-11-02", AT).unwrap().task_times[task_id];
    assert_eq!(total.confirmed_millis, 2200);
    assert_eq!(total.approximate_millis, 60_000);
    assert_eq!(total.today_millis, 60_600);
}

#[test]
fn daily_clock_clips_overnight_work_at_workspace_midnight_on_any_viewed_date() {
    let (_dir, mut store, activity) = setup();
    let task_id = activity.task_id.as_ref().unwrap();
    store.state.meta.calendar.timezone = "Asia/Kolkata".into();
    // AT is 12:30 in Kolkata.
    let midnight = AT - 750 * 60_000;
    manual(
        &mut store,
        &activity,
        midnight - 600_000,
        midnight + 900_000,
        false,
    );
    manual(&mut store, &activity, AT - 3_600_000, AT, false);
    let snapshot = store.snapshot("2026-10-29", AT).unwrap();
    assert_eq!(snapshot.today_start, midnight);
    assert_eq!(snapshot.task_times[task_id].today_millis, 4_500_000);
    assert_eq!(snapshot.task_times[task_id].confirmed_millis, 5_100_000);
    let next = store.snapshot("2026-10-30", midnight + 86_400_000).unwrap();
    assert_eq!(next.task_times[task_id].today_millis, 0);
    assert_eq!(next.task_times[task_id].confirmed_millis, 5_100_000);
}

#[test]
fn breaks_and_interruptions_pause_task_sessions_without_double_counting_on_resume() {
    let (_dir, mut store, activity) = setup();
    let task_id = activity.task_id.as_ref().unwrap();
    apply(
        &mut store,
        Action::Start {
            activity: activity.clone(),
        },
        AT,
    );
    let snapshot = store.snapshot("2026-10-30", AT + 10_000).unwrap();
    assert!(!snapshot.task_times.contains_key(task_id));
    assert_eq!(snapshot.active.unwrap().start, AT);
    apply(
        &mut store,
        Action::Interrupt {
            title: "Coffee".into(),
            category: "break".into(),
            reason: "Pause work".into(),
            requester: String::new(),
            estimated_seconds: 20,
            task_id: None,
        },
        AT + 10_000,
    );
    assert_eq!(
        task_time::closed_totals(&store.state, AT + 30_000, snapshot.today_start)[task_id]
            .confirmed_millis,
        10_000
    );
    apply(
        &mut store,
        Action::Finish {
            resume: true,
            recovery: false,
        },
        AT + 30_000,
    );
    assert_eq!(actions::active(&store.state).unwrap().start, AT + 30_000);
    apply(&mut store, Action::Stop, AT + 45_500);
    let totals = task_time::closed_totals(&store.state, AT + 60_000, snapshot.today_start);
    assert_eq!(totals[task_id].confirmed_millis, 25_500);
    assert_eq!(totals[task_id].today_millis, 25_500);
    assert_eq!(store.state.segments.len(), 3);
}

#[test]
fn totals_exclude_unknown_work_recovery_breaks_and_future_time_without_resetting_at_estimates() {
    let (_dir, mut store, activity) = setup();
    let task_id = activity.task_id.as_ref().unwrap();
    manual(&mut store, &activity, AT - 60_000, AT - 30_000, false);
    store.state.tasks[0].estimate_at = AT;
    let base = store.state.segments[0].as_ref().clone();
    for (category, status) in [
        ("break", "confirmed"),
        ("recovery", "confirmed"),
        ("focus", "unallocated"),
    ] {
        let mut excluded = base.clone();
        excluded.id = id();
        excluded.activity.category = category.into();
        excluded.status = status.into();
        store.state.segments.push(Arc::new(excluded));
    }
    let mut future = base;
    future.id = id();
    future.start = AT - 1000;
    future.end = Some(AT + 60_000);
    store.state.segments.push(Arc::new(future));
    let totals = task_time::closed_totals(&store.state, AT, AT - 60_000);
    assert_eq!(totals[task_id].confirmed_millis, 31_000);
    assert_eq!(totals[task_id].today_millis, 31_000);
    assert!(task_time::has_recorded_work(&store.state, task_id, AT));
    assert!(!task_time::has_recorded_work(
        &store.state,
        task_id,
        AT - 60_000
    ));
    assert_eq!(store.state.tasks[0].estimate_seconds, 3600);
    assert!(store.state.meta.plan.is_empty());
}
