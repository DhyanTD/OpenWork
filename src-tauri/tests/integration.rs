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
