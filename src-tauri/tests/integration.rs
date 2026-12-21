use open_work::{model::*, store::Store};

fn execute(s: &mut Store, action: Action) {
    s.execute_at(&id(), s.state.meta.version, action, now())
        .unwrap();
}

fn setup() -> (tempfile::TempDir, Store, String) {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let previous = store.state.clone();
    let connection = id();
    store.state.connections.push(Connection {
        id: connection.clone(),
        portal: "7".into(),
        project: "9".into(),
        account: "Fixture Zoho account".into(),
        retired: false,
        direct_zoho: Some(DirectZoho {
            account_id: "fixture".into(),
            project_name: "Stock".into(),
        }),
    });
    store.persist(&previous, None).unwrap();
    (root, store, connection)
}

fn prepare(store: &mut Store, connection: &str) -> String {
    let at = now();
    let date = open_work::planner::date_at(
        at,
        open_work::planner::zone(&store.state.meta.calendar).unwrap(),
    )
    .to_string();
    let start = open_work::planner::day_bounds(&date, &store.state.meta.calendar)
        .unwrap()
        .0
        + 600_000
        - 86_400_000;
    let date = open_work::planner::date_at(
        start,
        open_work::planner::zone(&store.state.meta.calendar).unwrap(),
    )
    .to_string();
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
            start,
            end: start + 540_000,
            approximate: false,
            replace_overlaps: false,
            reason: "Synthetic integration fixture".into(),
        },
    );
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
fn linked_task_creation_is_atomic_and_keeps_remote_metadata_separate() {
    let (_root, mut store, connection) = setup();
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
        published: None,
        zoho_synced: None,
    };
    let create = Action::CreateTask {
        extend_hours: None,
        external: Some(link.clone()),
        title: "Local task title".into(),
        description: Some("Local notes".into()),
        project_id: store.state.projects[0].id.clone(),
        estimate_seconds: 1800,
        deadline: None,
        warn_if_overdue: None,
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

#[test]
fn retires_legacy_connector_without_losing_receipts_or_local_links() {
    let (_root, mut store, connection) = setup();
    execute(
        &mut store,
        Action::CreateProject {
            name: "Old local project".into(),
            color: "#123456".into(),
        },
    );
    let project_id = store.state.projects[0].id.clone();
    let link = ExternalTask {
        connection_id: connection.clone(),
        task_id: "31".into(),
        key: None,
        due_date: None,
        status: None,
        fetched_at: now(),
        published: None,
        zoho_synced: None,
    };
    execute(
        &mut store,
        Action::ImportTask {
            project_id,
            title: "Existing linked task".into(),
            estimate_seconds: 600,
            external: link.clone(),
        },
    );
    prepare(&mut store, &connection);
    let previous = store.state.clone();
    store.state.allocations[0].state = "submitted".into();
    store.state.allocations[0].zoho_id = Some("32913500000000000331".into());
    store.persist(&previous, None).unwrap();
    let original_allocation = store.state.allocations[0].clone();

    let legacy = serde_json::json!({
        "id": connection, "portal": "7", "project": "9", "account": "Previous account",
        "retired": false, "executable": "/obsolete/ozt", "broker": "https://example.test",
        "local_session": "old session"
    });
    store
        .conn
        .execute(
            "UPDATE entities SET data=?1 WHERE id=?2",
            (legacy.to_string(), &connection),
        )
        .unwrap();
    store
        .conn
        .execute("DELETE FROM schema_versions WHERE version>=12", [])
        .unwrap();
    let directory = store.directory.clone();
    drop(store);

    let mut upgraded = Store::open(&directory).unwrap();
    assert!(upgraded.state.connections[0].retired);
    assert_eq!(upgraded.state.tasks[0].external.as_ref(), Some(&link));
    assert_eq!(upgraded.state.allocations[0], original_allocation);
    let raw: String = upgraded
        .conn
        .query_row(
            "SELECT data FROM entities WHERE id=?1",
            [&connection],
            |row| row.get(0),
        )
        .unwrap();
    assert!(
        !raw.contains("executable") && !raw.contains("broker") && !raw.contains("local_session")
    );
    let reply = upgraded.handle(Request::Integration {
        connection_id: connection,
        operation: "tasks".into(),
        allocation_ids: vec![],
    });
    assert_eq!(reply.error.unwrap().code, "integration_unavailable");
    assert!(std::fs::read_dir(directory.join("backups"))
        .unwrap()
        .flatten()
        .any(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite")));
}
