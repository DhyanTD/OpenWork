use open_work::{
    model::*,
    profiles::{ProfileHost, ScopedRequest},
    reports,
    store::Store,
};

fn profiles(host: &ProfileHost, scope: &str, command: ProfileCommand) -> AppResult<ProfileList> {
    let input = ScopedRequest {
        profile_id: Some(scope.into()),
        request: Request::Profiles { command },
    };
    Ok(host
        .dispatch(input, |_, _| unreachable!())?
        .profiles
        .unwrap())
}

fn switch(host: &ProfileHost, from: &str, to: &str) -> AppResult<ProfileList> {
    profiles(host, from, ProfileCommand::Switch { id: to.into() })
}

fn create(host: &ProfileHost, from: &str, name: &str) -> AppResult<ProfileList> {
    profiles(host, from, ProfileCommand::Create { name: name.into() })
}

#[test]
fn original_data_and_profile_selection_survive_switches_and_restart() {
    let dir = tempfile::tempdir().unwrap();
    let mut original = Store::open(dir.path()).unwrap();
    let at = now();
    original
        .execute_at(&id(), original.state.meta.version, Action::Demo, at)
        .unwrap();
    let report = reports::report(&original.state, "2026-12-22", at).unwrap();
    original
        .execute_at(
            &id(),
            original.state.meta.version,
            Action::SaveReport { report },
            at,
        )
        .unwrap();
    let saved = original.state.clone();
    drop(original);

    let host = ProfileHost::open(dir.path()).unwrap();
    let worker = host.timer_store().upgrade().unwrap();
    assert_eq!(worker.lock().unwrap().state, saved);
    let list = switch(&host, "work", "personal").unwrap();
    assert_eq!(list.items.len(), 2);
    assert_eq!(list.active_id, "personal");
    {
        let mut store = worker.lock().unwrap();
        assert!(store.state.tasks.is_empty() && store.state.reports.is_empty());
        assert!(store.state.meta.plan.is_empty() && store.state.audit.is_empty());
        assert!(!store.state.meta.calendar.accepted);
        let version = store.state.meta.version;
        store
            .execute_at(
                &id(),
                version,
                Action::CreateProject {
                    name: "Garden".into(),
                    color: "#123456".into(),
                },
                at,
            )
            .unwrap();
        let backup = store.backup().unwrap();
        assert!(
            std::path::Path::new(&backup).starts_with(dir.path().join("profiles/personal/backups"))
        );
    }
    let extra = create(&host, "personal", "  Side projects  ").unwrap();
    assert_eq!(extra.items[2].name, "Side projects");
    assert!(worker.lock().unwrap().state.projects.is_empty());
    let custom_id = extra.active_id;
    profiles(
        &host,
        &custom_id,
        ProfileCommand::Rename {
            id: custom_id.clone(),
            name: "Studio".into(),
        },
    )
    .unwrap();
    drop(worker);
    drop(host);

    let host = ProfileHost::open(dir.path()).unwrap();
    let list = profiles(&host, "", ProfileCommand::List).unwrap();
    assert_eq!(list.active_id, custom_id);
    assert_eq!(list.items[2].name, "Studio");
    let worker = host.timer_store().upgrade().unwrap();
    switch(&host, &custom_id, "personal").unwrap();
    assert_eq!(worker.lock().unwrap().state.projects[0].name, "Garden");
    switch(&host, "personal", "work").unwrap();
    let store = worker.lock().unwrap();
    assert_eq!(store.directory, dir.path());
    assert_eq!(store.state, saved);
}

#[test]
fn switching_cannot_orphan_a_live_timer_or_unreviewed_gap() {
    let dir = tempfile::tempdir().unwrap();
    let host = ProfileHost::open(dir.path()).unwrap();
    let worker = host.timer_store().upgrade().unwrap();
    let activity = Activity {
        task_id: None,
        project_id: None,
        title: "Call".into(),
        category: "meeting".into(),
        notes: String::new(),
        manual_stop: None,
    };
    {
        let mut store = worker.lock().unwrap();
        let version = store.state.meta.version;
        store
            .execute_at(&id(), version, Action::Start { activity }, now())
            .unwrap();
    }
    assert_eq!(
        switch(&host, "work", "personal").unwrap_err().code,
        "active"
    );
    assert_eq!(create(&host, "work", "Studio").unwrap_err().code, "active");
    drop(worker);
    drop(host);
    let reopened = ProfileHost::open(dir.path()).unwrap();
    assert!(
        reopened
            .timer_store()
            .upgrade()
            .unwrap()
            .lock()
            .unwrap()
            .state
            .meta
            .recovery_required
    );
    assert_eq!(
        switch(&reopened, "work", "personal").unwrap_err().code,
        "active"
    );
    assert_eq!(
        profiles(&reopened, "", ProfileCommand::List)
            .unwrap()
            .items
            .len(),
        2
    );
}

#[test]
fn stale_requests_invalid_names_and_concurrent_operations_cannot_cross_profiles() {
    let dir = tempfile::tempdir().unwrap();
    let host = ProfileHost::open(dir.path()).unwrap();
    for name in [" ", "  wOrK ", "Personal", "line\nbreak", &"x".repeat(41)] {
        assert!(create(&host, "work", name).is_err());
    }
    assert!(profiles(
        &host,
        "work",
        ProfileCommand::Rename {
            id: "work".into(),
            name: "personal".into()
        }
    )
    .is_err());
    assert!(switch(&host, "work", "../elsewhere").is_err());
    let request = || {
        serde_json::from_str::<ScopedRequest>(r#"{"kind":"backup","profile_id":"work"}"#).unwrap()
    };
    host.dispatch(request(), |_, _| {
        assert_eq!(switch(&host, "work", "personal").unwrap_err().code, "busy");
        Ok(Reply::default())
    })
    .unwrap();
    switch(&host, "work", "personal").unwrap();
    assert_eq!(
        host.dispatch(request(), |_, _| unreachable!())
            .unwrap_err()
            .code,
        "profile"
    );
    assert!(create(&host, "work", "Stale").is_err());
    assert_eq!(
        profiles(&host, "", ProfileCommand::List).unwrap().active_id,
        "personal"
    );
}

#[test]
fn failed_switch_leaves_the_current_database_and_selection_intact() {
    let dir = tempfile::tempdir().unwrap();
    let host = ProfileHost::open(dir.path()).unwrap();
    let id = create(&host, "work", "Test").unwrap().active_id;
    switch(&host, &id, "work").unwrap();
    let path = dir.path().join("profiles").join(&id);
    std::fs::rename(&path, dir.path().join("unavailable")).unwrap();
    assert!(switch(&host, "work", &id).is_err());
    assert!(!path.exists());
    assert_eq!(
        host.timer_store()
            .upgrade()
            .unwrap()
            .lock()
            .unwrap()
            .directory,
        dir.path()
    );
    drop(host);
    let host = ProfileHost::open(dir.path()).unwrap();
    assert_eq!(
        profiles(&host, "", ProfileCommand::List).unwrap().active_id,
        "work"
    );
}
