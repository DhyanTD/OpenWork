#![cfg(unix)]
use open_work::{
    integration::{self, Shared},
    model::*,
    store::Store,
};
use std::{
    os::unix::fs::PermissionsExt,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
fn execute(s: &mut Store, action: Action) {
    s.execute_at(&id(), s.state.meta.version, action, now())
        .unwrap();
}
fn setup(mode: &str) -> (tempfile::TempDir, Store, String) {
    let root = tempfile::tempdir().unwrap();
    let binary = root.path().join("ozt");
    std::fs::write(&binary, include_str!("fixtures/fake_ozt.py")).unwrap();
    std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700)).unwrap();
    std::fs::write(root.path().join("fake-mode"), mode).unwrap();
    let mut store = Store::open(&root.path().join("data")).unwrap();
    execute(
        &mut store,
        Action::AddConnection {
            executable: binary.to_string_lossy().into(),
            broker: "https://example.test".into(),
            portal: "7".into(),
            project: "9".into(),
            account: "Synthetic test account".into(),
        },
    );
    let connection = store.state.connections[0].id.clone();
    (root, store, connection)
}
fn prepare(store: &mut Store, connection: &str) -> String {
    let at = now();
    execute(
        store,
        Action::Manual {
            activity: Activity {
                task_id: None,
                project_id: None,
                title: "Synthetic work".into(),
                category: "support".into(),
                notes: String::new(),
                manual_stop: None,
            },
            start: at - 600_000,
            end: at - 60_000,
            approximate: false,
            replace_overlaps: false,
            reason: "Synthetic integration fixture".into(),
        },
    );
    let date = open_work::planner::date_at(
        at,
        open_work::planner::zone(&store.state.meta.calendar).unwrap(),
    )
    .to_string();
    execute(
        store,
        Action::PrepareExport {
            connection_id: connection.into(),
            segment_ids: vec![store.state.segments[0].id.clone()],
            target: "31".into(),
            general: false,
            date,
            billing: "Non Billable".into(),
            notes: "Synthetic fixture".into(),
        },
    );
    store.state.allocations[0].id.clone()
}
#[test]
fn sync_exit_zero_with_pending_is_uncertain_and_cannot_replay() {
    let (_root, mut store, connection) = setup("uncertain");
    let allocation = prepare(&mut store, &connection);
    integration::operate(
        &mut store,
        &connection,
        "sync",
        std::slice::from_ref(&allocation),
    )
    .unwrap();
    assert_eq!(store.state.allocations[0].state, "uncertain");
    assert!(integration::operate(&mut store, &connection, "sync", &[allocation]).is_err());
    let count = std::fs::read_to_string(
        store
            .directory
            .join("integrations/ozt")
            .join(connection)
            .join("sync-count.txt"),
    )
    .unwrap();
    assert_eq!(count, "1");
}
#[test]
fn confirmed_submission_requires_a_remote_id() {
    let (_r, mut store, c) = setup("success");
    let a = prepare(&mut store, &c);
    integration::operate(&mut store, &c, "sync", &[a]).unwrap();
    assert_eq!(store.state.allocations[0].state, "submitted");
    assert_eq!(
        store.state.allocations[0].zoho_id.as_deref(),
        Some("remote-1")
    );
}
#[test]
fn slow_process_does_not_lock_native_tracking() {
    let (root, store, c) = setup("slow");
    let shared = Arc::new(Mutex::new(store));
    let worker = shared.clone();
    let thread =
        std::thread::spawn(move || integration::operate(&mut Shared(worker), &c, "status", &[]));
    let deadline = Instant::now() + Duration::from_secs(3);
    while !root.path().join("slow-started").exists() {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(10));
    }
    let start = Instant::now();
    {
        let mut store = shared.lock().unwrap();
        execute(
            &mut store,
            Action::CreateProject {
                name: "Captured while OZT was slow".into(),
                color: "#123456".into(),
            },
        );
    }
    assert!(start.elapsed() < Duration::from_millis(250));
    assert!(thread.join().unwrap().is_ok());
}

#[test]
fn list_tasks_checks_identity_and_omits_unneeded_ozt_data() {
    let (root, mut store, connection) = setup("wrapped-task-list");
    let state_version = store.state.meta.version;
    let read = Request::Ozt {
        connection_id: connection,
        operation: "tasks".into(),
        allocation_ids: vec![],
    };
    let reply = store.handle(read.clone());
    assert!(reply.output.is_none());
    assert!(!serde_json::to_string(&reply)
        .unwrap()
        .contains("private fixture detail"));
    let list = reply.zoho_tasks.unwrap();
    assert_eq!(list.tasks.len(), 120);
    assert_eq!(list.project_name.as_deref(), Some("Warehouse operations"));
    assert_eq!(list.tasks[119].id, "123456789012345679019");
    assert_eq!(list.tasks[119].key.as_deref(), Some("OPS-T120"));
    assert_eq!(list.tasks[119].status.as_deref(), Some("Open"));
    assert_eq!(store.state.meta.version, state_version);
    assert!(store.state.tasks.is_empty() && store.state.allocations.is_empty());
    for (mode, code) in [
        ("malformed-task-list", "integration"),
        ("wrong-project", "integration_identity"),
        ("signed-out", "auth_required"),
    ] {
        std::fs::write(root.path().join("fake-mode"), mode).unwrap();
        let failed = store.handle(read.clone());
        assert!(failed.zoho_tasks.is_none());
        assert_eq!(failed.error.unwrap().code, code);
    }
    assert!(!root.path().join("queue.json").exists());
    let profile = std::fs::read_dir(store.directory.join("integrations/ozt"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert!(!profile.join("queue.json").exists());
    std::fs::write(
        profile.join("config.json"),
        r#"{"portalId":"8","projectId":"9"}"#,
    )
    .unwrap();
    assert_eq!(
        store.handle(read).error.unwrap().code,
        "integration_identity"
    );
}

#[test]
fn linked_task_creation_is_atomic_and_keeps_remote_metadata_separate() {
    let (_root, mut store, connection) = setup("success");
    execute(
        &mut store,
        Action::CreateProject {
            name: "Local operations".into(),
            color: "#123456".into(),
        },
    );
    let at = now();
    let link = ExternalTask {
        connection_id: connection,
        task_id: "123456789012345679019".into(),
        key: Some("OPS-T120".into()),
        due_date: Some("2027-01-08".into()),
        status: Some("Open".into()),
        fetched_at: at - 60_000,
    };
    let create = Action::CreateTask {
        external: Some(link.clone()),
        title: "Local task title".into(),
        description: Some("Local notes".into()),
        project_id: store.state.projects[0].id.clone(),
        estimate_seconds: 1800,
        deadline: None,
        priority: "normal".into(),
        timer_mode: Some(TimerMode::Manual),
        planned_start: None,
        auto_start: Some(false),
    };
    execute(&mut store, create.clone());
    let version = store.state.meta.version;
    assert!(store.execute_at(&id(), version, create, at).is_err());
    assert_eq!(store.state.meta.version, version);
    assert_eq!(store.state.tasks.len(), 1);
    let directory = store.directory.clone();
    drop(store);
    let store = Store::open(&directory).unwrap();
    let task = &store.state.tasks[0];
    assert_eq!(task.external.as_ref(), Some(&link));
    assert_eq!(task.title, "Local task title");
    assert_eq!(task.description, "Local notes");
    assert_eq!(task.estimate_seconds, 1800);
    assert!(task.deadline.is_none() && store.state.segments.is_empty());
}
