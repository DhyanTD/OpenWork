use open_work::{model::*, store::Store};
#[test]
#[ignore = "Run explicitly in release mode to measure the agreed volume budget"]
fn volume_budget() {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let at = 1_793_430_000_000_i64;
    store.state.meta.calendar = Calendar {
        timezone: "UTC".into(),
        accepted: true,
        ..Calendar::default()
    };
    let project = id();
    store.state.projects.push(Project {
        id: project.clone(),
        name: "Volume fixture".into(),
        color: "#123456".into(),
        archived: false,
        hours: None,
        last_archived_at: None,
    });
    for i in 0..10_000 {
        store.state.tasks.push(Task {
            description: String::new(),
            id: format!("task-{i}"),
            project_id: project.clone(),
            title: format!("Synthetic task {i}"),
            original_seconds: 60,
            estimate_seconds: 60,
            estimate_at: at,
            low_seconds: None,
            high_seconds: None,
            original_deadline: None,
            deadline: None,
            warn_if_overdue: false,
            priority: "normal".into(),
            timer_mode: TimerMode::Manual,
            auto_start: false,
            auto_start_at: None,
            status: "open".into(),
            order: i,
            version: 0,
            zoho_create: None,
            external: None,
            planned_start: None,
            later: false,
            created_at: at,
            settled_at: None,
            deleted_at: None,
        });
    }
    for i in 0..100_000 {
        let start = at - (100_000 - i) * 300_000;
        store.state.segments.push(std::sync::Arc::new(Segment {
            id: format!("segment-{i}"),
            activity: Activity {
                task_id: Some(format!("task-{}", i % 10_000)),
                project_id: Some(project.clone()),
                title: "Historical fixture".into(),
                category: "focus".into(),
                notes: String::new(),
                manual_stop: None,
            },
            start,
            end: Some(start + 300_000),
            timezone: "UTC".into(),
            interruption_id: None,
            status: "confirmed".into(),
            source: "synthetic".into(),
            supersedes: None,
            superseded: false,
        }));
    }
    store.persist(&Workspace::default(), None).unwrap();
    let date = open_work::planner::date_at(at, chrono_tz::UTC).to_string();
    let mut times = vec![];
    for n in 0..20 {
        let started = std::time::Instant::now();
        let activity = Activity {
            task_id: Some("task-0".into()),
            project_id: Some(project.clone()),
            title: "Capture benchmark".into(),
            category: "focus".into(),
            notes: String::new(),
            manual_stop: None,
        };
        store
            .execute_at(
                &id(),
                store.state.meta.version,
                Action::Start { activity },
                at + n * 1000,
            )
            .unwrap();
        let snapshot = store.snapshot(&date, at + n * 1000).unwrap();
        let _ = serde_json::to_vec(&snapshot).unwrap();
        times.push(started.elapsed().as_secs_f64() * 1000.0);
    }
    let view_started = std::time::Instant::now();
    let snapshot = store.snapshot(&date, at + 30_000).unwrap();
    let _ = serde_json::to_vec(&snapshot).unwrap();
    let day_ms = view_started.elapsed().as_secs_f64() * 1000.0;
    let report_started = std::time::Instant::now();
    let report = open_work::reports::report(&store.state, &date, at + 30_000).unwrap();
    let _ = serde_json::to_vec(&report).unwrap();
    let report_ms = report_started.elapsed().as_secs_f64() * 1000.0;
    times.sort_by(f64::total_cmp);
    let p95 = times[18];
    let result = serde_json::json!({"tasks":10_000,"segments":100_000,"samples":20,"median_capture_ms":times[10],"p95_capture_ms":p95,"mode":"release","includes":"transaction, forecast, day snapshot and serialization","sqlite":rusqlite::version(), "day_view_ms":day_ms, "report_ms":report_ms});
    println!("{result}");
    std::fs::write(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../documentation/performance.json"),
        serde_json::to_vec_pretty(&result).unwrap(),
    )
    .unwrap();
    assert!(
        day_ms < 1000.0 && report_ms < 1000.0,
        "Day/report view exceeds one second"
    );
    assert!(
        p95 < 250.0,
        "Capture p95 {p95:.2}ms exceeds the agreed 250ms budget"
    );
}
