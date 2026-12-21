use open_work::{model::*, store::Store};

const PNG: &str =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwatgOAAJpAXJgUYQsAAAAAElFTkSuQmCC";

#[test]
fn saved_images_are_atomic_and_restored_with_the_workspace() {
    let directory = tempfile::tempdir().unwrap();
    let mut store = Store::open(directory.path()).unwrap();
    store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::CreateProject {
                name: "Fixture work".into(),
                color: "#345678".into(),
            },
            now(),
        )
        .unwrap();
    let project = store.state.projects[0].id.clone();
    store
        .conn
        .execute_batch("DROP TABLE task_images; DELETE FROM schema_versions WHERE version>=13;")
        .unwrap();
    drop(store);

    let mut store = Store::open(directory.path()).unwrap();
    let old_backup = std::fs::read_dir(directory.path().join("backups"))
        .unwrap()
        .flatten()
        .find(|file| file.path().extension().is_some_and(|ext| ext == "sqlite"))
        .unwrap()
        .path();
    let old = rusqlite::Connection::open(old_backup).unwrap();
    let version: u8 = old
        .query_row("SELECT max(version) FROM schema_versions", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(version, 12);

    let action = Action::CreateTask {
        extend_hours: None,
        project_id: project,
        title: "Check attachment".into(),
        description: Some("Task text".into()),
        estimate_seconds: 600,
        deadline: None,
        warn_if_overdue: None,
        priority: "normal".into(),
        timer_mode: None,
        planned_start: None,
        auto_start: None,
        external: None,
    };
    let image = TaskImage {
        name: "screenshot.png".into(),
        media_type: "image/png".into(),
        data: PNG.into(),
    };
    let operation = id();
    let expected = store.state.meta.version;
    let create = |image| Request::Execute {
        operation: operation.clone(),
        expected,
        action: action.clone(),
        images: Some(vec![image]),
    };
    let mut bad = image.clone();
    bad.media_type = "image/svg+xml".into();
    assert_eq!(store.handle(create(bad)).error.unwrap().code, "validation");
    assert!(store.state.tasks.is_empty());

    store.conn.execute_batch("CREATE TRIGGER fail_task_image BEFORE INSERT ON task_images BEGIN SELECT RAISE(ABORT, 'image failure'); END;").unwrap();
    assert!(store.handle(create(image.clone())).error.is_some());
    assert!(store.state.tasks.is_empty());
    assert_eq!(store.state.meta.version, expected);
    store
        .conn
        .execute_batch("DROP TRIGGER fail_task_image")
        .unwrap();

    let reply = store.handle(create(image.clone()));
    assert!(reply.error.is_none());
    let task_id = store.state.tasks[0].id.clone();
    assert_eq!(reply.created_task_id.as_ref(), Some(&task_id));
    let replay = store.handle(create(image.clone()));
    assert!(replay.error.is_none());
    assert_eq!(replay.created_task_id, reply.created_task_id);
    assert_eq!(store.state.tasks.len(), 1);
    assert!(!serde_json::to_string(&reply).unwrap().contains(PNG));
    let attachments = || Request::TaskImages {
        task_id: task_id.clone(),
    };
    assert_eq!(
        store.handle(attachments()).task_images.unwrap().as_slice(),
        std::slice::from_ref(&image)
    );

    let backup = store.backup().unwrap();
    let edit = Action::EditTask {
        id: task_id.clone(),
        title: "Check attachment".into(),
        description: None,
        estimate_seconds: 600,
        low_seconds: None,
        high_seconds: None,
        deadline: None,
        warn_if_overdue: None,
        status: "open".into(),
        reason: "Remove screenshot".into(),
        timer_mode: None,
        priority: None,
        schedule: None,
        auto_start: None,
    };
    assert!(store
        .handle(Request::Execute {
            operation: id(),
            expected: store.state.meta.version,
            action: edit,
            images: Some(vec![]),
        })
        .error
        .is_none());
    assert!(store.handle(attachments()).task_images.unwrap().is_empty());
    assert!(store
        .handle(Request::Restore { path: backup })
        .error
        .is_none());
    drop(store);
    let mut store = Store::open(directory.path()).unwrap();
    assert_eq!(store.handle(attachments()).task_images.unwrap(), [image]);
    assert_eq!(store.state.tasks[0].description, "Task text");
}
