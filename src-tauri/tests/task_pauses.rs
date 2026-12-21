use chrono::{TimeZone, Utc};
use open_work::{actions, auto_start, model::*, planner, store::Store};

fn at(minutes: i64) -> i64 {
    Utc.with_ymd_and_hms(2026, 11, 30, 9, 0, 0)
        .unwrap()
        .timestamp_millis()
        + minutes * 60_000
}

fn execute(store: &mut Store, action: Action, minute: i64) -> AppResult<()> {
    store.execute_at(&id(), store.state.meta.version, action, at(minute))
}

fn setup() -> (tempfile::TempDir, Store, Task) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    execute(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "UTC".into(),
                accepted: true,
                ..Calendar::default()
            },
        },
        0,
    )
    .unwrap();
    execute(
        &mut store,
        Action::CreateProject {
            name: "Work".into(),
            color: "#527ec0".into(),
        },
        0,
    )
    .unwrap();
    let project_id = store.state.projects[0].id.clone();
    execute(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            auto_start: Some(true),
            project_id,
            title: "Review project".into(),
            estimate_seconds: 3600,
            deadline: Some(at(55)),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Deadline),
            planned_start: Some(at(0)),
        },
        0,
    )
    .unwrap();
    let task = store.state.tasks[0].clone();
    (dir, store, task)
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
fn pause_survives_reopening_and_resume_records_only_new_work() {
    let (dir, mut store, task) = setup();
    let booked = store.state.meta.plan.clone();
    execute(&mut store, start(&task), 0).unwrap();
    let first = actions::active(&store.state).unwrap().id.clone();
    execute(
        &mut store,
        Action::PauseTask {
            segment_id: first.clone(),
        },
        10,
    )
    .unwrap();
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.segments[0].end, Some(at(10)));
    assert_eq!(store.state.meta.plan, booked);
    assert_eq!(store.state.tasks[0].status, "open");
    auto_start::arm(&mut store.state, &task.id, at(15));
    assert!(store.state.tasks[0].auto_start_at.is_none());
    drop(store);

    let mut store = Store::open(dir.path()).unwrap();
    assert!(!store.state.meta.recovery_required);
    assert_eq!(store.state.meta.paused_task_ids, vec![task.id.clone()]);
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, at(25)),
        3000
    );
    execute(
        &mut store,
        Action::Start {
            activity: Activity {
                task_id: None,
                project_id: None,
                title: "Call".into(),
                category: "meeting".into(),
                notes: String::new(),
                manual_stop: None,
            },
        },
        20,
    )
    .unwrap();
    let resume = Action::ResumeTask {
        task_id: task.id.clone(),
    };
    let before = store.state.clone();
    assert!(execute(&mut store, resume.clone(), 21).is_err());
    assert_eq!(store.state, before);
    execute(&mut store, Action::Stop, 22).unwrap();
    execute(&mut store, resume, 25).unwrap();
    let resumed = actions::active(&store.state).unwrap();
    assert_ne!(resumed.id, first);
    assert_eq!(resumed.start, at(25));
    assert!(store.state.meta.paused_task_ids.is_empty());
    assert_eq!(store.state.meta.plan, booked);
    assert_eq!(store.state.tasks[0].deadline, task.deadline);
    assert_eq!(
        planner::remaining(&store.state.tasks[0], &store.state.segments, at(30)),
        2700
    );
    assert!(execute(&mut store, Action::PauseTask { segment_id: first }, 30).is_err());
    assert!(actions::active(&store.state).is_some());
}

#[test]
fn resume_respects_the_cutoff_and_settling_clears_the_pause() {
    let (_dir, mut store, task) = setup();
    execute(&mut store, start(&task), 0).unwrap();
    let segment_id = actions::active(&store.state).unwrap().id.clone();
    execute(&mut store, Action::PauseTask { segment_id }, 10).unwrap();
    let before = store.state.clone();
    let error = execute(
        &mut store,
        Action::ResumeTask {
            task_id: task.id.clone(),
        },
        55,
    )
    .unwrap_err();
    assert_eq!(error.code, "deadline_passed");
    assert_eq!(store.state, before);
    execute(
        &mut store,
        Action::UpdateTask {
            id: task.id,
            status: Some("done".into()),
            priority: None,
            deleted: None,
            reason: "Finished work".into(),
        },
        56,
    )
    .unwrap();
    assert!(store.state.meta.paused_task_ids.is_empty());
}

#[test]
fn version_seven_workspace_is_backed_up_and_loads_without_paused_tasks() {
    let (dir, store, _) = setup();
    let before = store.state.clone();
    let mut metadata = serde_json::to_value(&store.state.meta).unwrap();
    metadata.as_object_mut().unwrap().remove("paused_task_ids");
    store
        .conn
        .execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [metadata.to_string()],
        )
        .unwrap();
    store
        .conn
        .execute("DELETE FROM schema_versions WHERE version>=8", [])
        .unwrap();
    drop(store);
    let upgraded = Store::open(dir.path()).unwrap();
    let version = |conn: &rusqlite::Connection| {
        conn.query_row("SELECT max(version) FROM schema_versions", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap()
    };
    assert_eq!(version(&upgraded.conn), 15);
    assert_eq!(upgraded.state, before);
    assert!(std::fs::read_dir(dir.path().join("backups"))
        .unwrap()
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
        .any(|entry| version(&rusqlite::Connection::open(entry.path()).unwrap()) == 7));
}
