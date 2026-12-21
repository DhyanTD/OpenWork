use chrono::TimeZone;
use open_work::{actions, model::*, planner, projects, reports, store::Store};

fn at(day: u32, hour: u32, minute: u32) -> i64 {
    chrono_tz::Asia::Kolkata
        .with_ymd_and_hms(2026, 11, day, hour, minute, 0)
        .unwrap()
        .timestamp_millis()
}
fn apply(store: &mut Store, action: Action, when: i64) {
    store
        .execute_at(&id(), store.state.meta.version, action, when)
        .unwrap();
}
fn setup() -> (tempfile::TempDir, Store, Project) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    apply(
        &mut store,
        Action::SaveCalendar {
            calendar: Calendar {
                timezone: "Asia/Kolkata".into(),
                accepted: true,
                start_minute: 630,
                end_minute: 1170,
                ..Calendar::default()
            },
        },
        at(16, 22, 30),
    );
    apply(
        &mut store,
        Action::CreateProject {
            name: "Project hours fixture".into(),
            color: "#648ed6".into(),
        },
        at(16, 22, 30),
    );
    let project = store.state.projects[0].clone();
    (dir, store, project)
}
fn all_day(project: &Project) -> Project {
    Project {
        hours: Some(WorkHours {
            workdays: vec![1, 2, 3, 4, 5, 6, 7],
            start_minute: 0,
            end_minute: 1440,
            holidays: vec![],
        }),
        ..project.clone()
    }
}
fn save(store: &mut Store, project: Project, replan: bool, when: i64) {
    apply(
        store,
        Action::SaveProject {
            project,
            replan,
            reason: "Reviewed project hours".into(),
            anchor: when,
        },
        when,
    );
}
fn task(store: &mut Store, project: &Project, title: &str, start: i64, seconds: i64) -> Task {
    apply(
        store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id: project.id.clone(),
            title: title.into(),
            estimate_seconds: seconds,
            deadline: Some(start + seconds * 1000),
            warn_if_overdue: None,
            priority: "normal".into(),
            timer_mode: Some(TimerMode::Deadline),
            auto_start: Some(true),
            planned_start: Some(start),
        },
        at(16, 22, 30),
    );
    store.state.tasks.last().unwrap().clone()
}
#[test]
fn late_work_can_use_project_all_day_hours_with_review_and_unchanged_commitments() {
    let (dir, mut store, project) = setup();
    let task = task(&mut store, &project, "Late work", at(16, 22, 40), 180);
    assert_eq!(store.state.meta.plan[0].start, at(17, 10, 30));
    let before = store.state.clone();
    let draft = all_day(&project);
    let review = projects::preview(
        &store.state,
        &draft,
        true,
        "Allow late work",
        at(16, 22, 30),
    )
    .unwrap();
    assert!(review.conflicts.is_empty(), "{:?}", review.conflicts);
    assert_eq!(store.state, before);
    assert_eq!(review.blocks[0].start, at(16, 22, 40));
    assert_eq!(review.blocks[0].end, at(16, 22, 43));
    assert_eq!(review.forecasts[0].shift_seconds, -180);
    save(&mut store, draft, true, at(16, 22, 30));
    assert_eq!(store.state.meta.plan, review.blocks);
    assert_eq!(
        store.state.tasks[0].original_deadline,
        task.original_deadline
    );
    assert_eq!(store.state.tasks[0].estimate_seconds, 180);
    assert_eq!(store.state.tasks[0].auto_start_at, Some(at(16, 22, 40)));
    assert_eq!(store.state.segments, before.segments);
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
    assert_eq!(
        store.state.meta.baseline_project_calendars,
        before.meta.baseline_project_calendars
    );
    drop(store);
    let reopened = Store::open(dir.path()).unwrap();
    assert_eq!(reopened.state.meta.plan, review.blocks);
    assert_eq!(
        reopened.state.projects[0]
            .hours
            .as_ref()
            .unwrap()
            .end_minute,
        1440
    );
}
#[test]
fn projects_have_independent_calendars_but_share_one_exclusive_schedule() {
    let (_dir, mut store, project) = setup();
    let evening = task(&mut store, &project, "Evening work", at(16, 22, 40), 180);
    save(&mut store, all_day(&project), true, at(16, 22, 30));
    apply(
        &mut store,
        Action::CreateProject {
            name: "Office hours".into(),
            color: "#123456".into(),
        },
        at(16, 22, 30),
    );
    let office = store.state.projects[1].clone();
    let office_task = task(&mut store, &office, "Office work", at(16, 22, 40), 600);
    assert_eq!(
        store
            .state
            .meta
            .plan
            .iter()
            .find(|b| b.task_id == office_task.id)
            .unwrap()
            .start,
        at(17, 10, 30)
    );
    save(&mut store, all_day(&office), true, at(16, 22, 30));
    let review = planner::current(&store.state, at(16, 22, 30), "Shared schedule").unwrap();
    assert!(review.conflicts.is_empty());
    let first = review
        .blocks
        .iter()
        .find(|b| b.task_id == evening.id)
        .unwrap();
    let second = review
        .blocks
        .iter()
        .find(|b| b.task_id == office_task.id)
        .unwrap();
    assert_eq!(first.start, at(16, 22, 40));
    assert_eq!(second.start, first.end);
    assert_eq!(store.state.meta.calendar.end_minute, 1170);
}
#[test]
fn overnight_periods_follow_start_days_and_respect_days_off_and_dst() {
    let (_dir, mut store, mut project) = setup();
    project.hours = Some(WorkHours {
        workdays: vec![1],
        start_minute: 1320,
        end_minute: 120,
        holidays: vec![],
    });
    save(&mut store, project.clone(), false, at(16, 22, 30));
    let calendar = projects::calendar(&store.state, &project.id);
    assert_eq!(
        planner::windows(&calendar, at(17, 1, 0), 1).unwrap(),
        vec![(at(17, 1, 0), at(17, 2, 0))]
    );
    project
        .hours
        .as_mut()
        .unwrap()
        .holidays
        .push("2026-11-17".into());
    save(&mut store, project.clone(), false, at(16, 22, 30));
    assert!(planner::windows(
        &projects::calendar(&store.state, &project.id),
        at(17, 1, 0),
        1
    )
    .unwrap()
    .is_empty());
    let mut calendar = projects::calendar(&store.state, &project.id);
    calendar.timezone = "America/New_York".into();
    calendar.holidays.clear();
    calendar.workdays = vec![6];
    calendar.start_minute = 1320;
    calendar.end_minute = 240;
    let from = chrono::DateTime::parse_from_rfc3339("2026-03-08T03:00:00Z")
        .unwrap()
        .timestamp_millis();
    let ranges = planner::windows(&calendar, from, 1).unwrap();
    assert_eq!(ranges[0].1 - ranges[0].0, 5 * 3_600_000);
}
#[test]
fn archive_stops_only_its_timer_and_preserves_tasks_reports_and_restore_does_not_rearm() {
    let (_dir, mut store, project) = setup();
    save(&mut store, all_day(&project), false, at(16, 22, 30));
    let task = task(
        &mut store,
        &project,
        "Retained history",
        at(16, 22, 40),
        600,
    );
    apply(
        &mut store,
        Action::Start {
            activity: Activity {
                title: task.title.clone(),
                task_id: Some(task.id.clone()),
                project_id: Some(project.id.clone()),
                category: "focus".into(),
                notes: "".into(),
                manual_stop: None,
            },
        },
        at(16, 22, 40),
    );
    let report = reports::report(&store.state, "2026-11-16", at(16, 22, 41)).unwrap();
    apply(
        &mut store,
        Action::SaveReport {
            report: report.clone(),
        },
        at(16, 22, 41),
    );
    let report = (*store.state.reports[0]).clone();
    let baseline = store.state.meta.baseline_blocks.clone();
    let mut archived = store.state.projects[0].clone();
    archived.archived = true;
    save(&mut store, archived.clone(), false, at(16, 22, 42));
    assert!(actions::active(&store.state).is_none());
    assert_eq!(store.state.segments[0].end, Some(at(16, 22, 42)));
    assert!(store.state.tasks[0].auto_start_at.is_none());
    assert_eq!(store.state.tasks[0].status, "open");
    assert_eq!(*store.state.reports[0], report);
    assert_eq!(store.state.meta.baseline_blocks, baseline);
    assert!(!store.state.meta.plan.iter().any(|b| b.end > at(16, 22, 42)));
    let before = store.state.clone();
    assert!(store
        .execute_at(
            &id(),
            store.state.meta.version,
            Action::Start {
                activity: store.state.segments[0].activity.clone()
            },
            at(16, 22, 43)
        )
        .is_err());
    assert_eq!(store.state, before);
    archived.archived = false;
    save(&mut store, archived, false, at(16, 22, 43));
    assert!(actions::active(&store.state).is_none());
    assert!(store.state.tasks[0].auto_start_at.is_none());
    assert_eq!(
        store.state.tasks[0].original_deadline,
        task.original_deadline
    );
    assert_eq!(*store.state.reports[0], report);
}
#[test]
fn pins_stale_reviews_and_failed_project_writes_are_atomic() {
    let (_dir, mut store, project) = setup();
    let _task = task(
        &mut store,
        &project,
        "Pinned office work",
        at(16, 22, 40),
        180,
    );
    store.state.meta.plan[0].pinned = true;
    let mut draft = project.clone();
    draft.hours = Some(WorkHours {
        workdays: vec![1, 2, 3, 4, 5],
        start_minute: 1200,
        end_minute: 1380,
        holidays: vec![],
    });
    let before = store.state.clone();
    let review = projects::preview(
        &store.state,
        &draft,
        true,
        "Different hours",
        at(16, 22, 30),
    )
    .unwrap();
    assert!(!review.conflicts.is_empty());
    let action = Action::SaveProject {
        project: draft,
        replan: true,
        reason: "Different hours".into(),
        anchor: at(16, 22, 30),
    };
    assert!(store
        .execute_at(&id(), store.state.meta.version, action, at(16, 22, 30))
        .is_err());
    assert_eq!(store.state, before);
    let old = store.state.meta.version;
    apply(
        &mut store,
        Action::CreateProject {
            name: "Concurrent write".into(),
            color: "#123456".into(),
        },
        at(16, 22, 30),
    );
    let action = Action::SaveProject {
        project: all_day(&project),
        replan: false,
        reason: "Rename".into(),
        anchor: at(16, 22, 30),
    };
    assert!(store
        .execute_at(&id(), old, action.clone(), at(16, 22, 30))
        .is_err());
    let before = store.state.clone();
    store.conn.execute_batch("CREATE TRIGGER reject_project BEFORE UPDATE OF data ON entities WHEN NEW.kind='project' BEGIN SELECT RAISE(ABORT,'reject project'); END;").unwrap();
    assert!(store
        .execute_at(&id(), store.state.meta.version, action, at(16, 22, 30))
        .is_err());
    assert_eq!(store.state, before);
}
#[test]
fn schema_five_upgrade_backs_up_inheritance_and_failure_preserves_original_rows() {
    for fail in [false, true] {
        let (dir, mut store, project) = setup();
        let _task = task(&mut store, &project, "Legacy work", at(16, 22, 40), 180);
        let before = store.state.clone();
        let mut legacy = serde_json::to_value(&project).unwrap();
        legacy.as_object_mut().unwrap().remove("hours");
        store
            .conn
            .execute(
                "UPDATE entities SET data=?1 WHERE id=?2",
                rusqlite::params![legacy.to_string(), project.id],
            )
            .unwrap();
        let mut meta = serde_json::to_value(&store.state.meta).unwrap();
        meta.as_object_mut()
            .unwrap()
            .remove("baseline_project_calendars");
        store
            .conn
            .execute("UPDATE metadata SET data=?1 WHERE id=1", [meta.to_string()])
            .unwrap();
        store
            .conn
            .execute("DELETE FROM schema_versions WHERE version>=6", [])
            .unwrap();
        if fail {
            store.conn.execute_batch("CREATE TRIGGER fail_hours BEFORE INSERT ON schema_versions WHEN NEW.version=6 BEGIN SELECT RAISE(ABORT,'reject upgrade'); END;").unwrap();
        }
        drop(store);
        let result = Store::open(dir.path());
        if fail {
            assert!(result.is_err());
            let conn = rusqlite::Connection::open(dir.path().join("open-work.sqlite")).unwrap();
            assert_eq!(
                conn.query_row("SELECT max(version) FROM schema_versions", [], |r| r
                    .get::<_, i64>(0))
                    .unwrap(),
                5
            );
            let raw: String = conn
                .query_row(
                    "SELECT data FROM entities WHERE id=?1",
                    [&project.id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(serde_json::from_str::<serde_json::Value>(&raw)
                .unwrap()
                .get("hours")
                .is_none());
        } else {
            let mut upgraded = result.unwrap();
            assert_eq!(upgraded.state.tasks, before.tasks);
            assert_eq!(upgraded.state.meta.plan, before.meta.plan);
            assert_eq!(upgraded.state.projects[0].hours, None);
            assert_eq!(
                upgraded.state.meta.baseline_project_calendars[&project.id],
                before.meta.baseline_calendar.unwrap()
            );
            let backups: Vec<_> = std::fs::read_dir(dir.path().join("backups"))
                .unwrap()
                .filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|e| e == "sqlite"))
                .collect();
            assert!(!backups.is_empty());
            let legacy_backup = backups
                .iter()
                .find(|path| {
                    let conn = rusqlite::Connection::open(path).unwrap();
                    conn.query_row("SELECT max(version) FROM schema_versions", [], |r| {
                        r.get::<_, i64>(0)
                    })
                    .unwrap()
                        == 5
                })
                .unwrap();
            let reply = upgraded.handle(Request::Restore {
                path: legacy_backup.to_string_lossy().into_owned(),
            });
            assert!(reply.error.is_none(), "{:?}", reply.error);
            assert_eq!(upgraded.state.meta.plan, before.meta.plan);
            assert_eq!(upgraded.state.projects[0].hours, None);
            let source = rusqlite::Connection::open(legacy_backup).unwrap();
            assert_eq!(
                source
                    .query_row("SELECT max(version) FROM schema_versions", [], |r| r
                        .get::<_, i64>(0))
                    .unwrap(),
                5
            );
        }
    }
}

#[test]
fn archiving_another_project_keeps_active_work_and_clears_only_archived_resume_entries() {
    let (_dir, mut store, project) = setup();
    save(&mut store, all_day(&project), false, at(16, 22, 30));
    let first = task(
        &mut store,
        &project,
        "Suspended project work",
        at(16, 22, 40),
        600,
    );
    let activity = Activity {
        task_id: Some(first.id.clone()),
        project_id: Some(project.id.clone()),
        title: first.title,
        category: "focus".into(),
        notes: "".into(),
        manual_stop: None,
    };
    store.state.meta.resume_stack.push(activity);
    apply(
        &mut store,
        Action::CreateProject {
            name: "Unaffected project".into(),
            color: "#123456".into(),
        },
        at(16, 22, 30),
    );
    let other = store.state.projects[1].clone();
    let next = task(&mut store, &other, "Unrelated work", at(17, 10, 30), 600);
    apply(
        &mut store,
        Action::Start {
            activity: Activity {
                task_id: Some(next.id.clone()),
                project_id: Some(other.id),
                title: next.title,
                category: "focus".into(),
                notes: "".into(),
                manual_stop: None,
            },
        },
        at(16, 22, 40),
    );
    let active = actions::active(&store.state).unwrap().clone();
    let mut archived = project;
    archived.archived = true;
    save(&mut store, archived, false, at(16, 22, 42));
    assert_eq!(actions::active(&store.state), Some(&active));
    assert!(store.state.meta.resume_stack.is_empty());
}

#[test]
fn project_review_keeps_future_start_floor_and_rejects_invalid_hours_and_expired_review() {
    let (_dir, mut store, project) = setup();
    let task = task(&mut store, &project, "Future intent", at(20, 11, 0), 600);
    let review = projects::preview(
        &store.state,
        &all_day(&project),
        true,
        "All day",
        at(16, 22, 30),
    )
    .unwrap();
    assert_eq!(
        review
            .blocks
            .iter()
            .find(|b| b.task_id == task.id)
            .unwrap()
            .start,
        at(20, 11, 0)
    );
    let before = store.state.clone();
    let mut invalid = all_day(&project);
    invalid.hours.as_mut().unwrap().workdays.clear();
    assert!(projects::preview(&store.state, &invalid, true, "No days", at(16, 22, 30)).is_err());
    invalid.hours.as_mut().unwrap().workdays = vec![1];
    invalid.hours.as_mut().unwrap().holidays = vec!["not-a-date".into()];
    assert!(
        projects::preview(&store.state, &invalid, true, "Invalid date", at(16, 22, 30)).is_err()
    );
    assert!(store
        .execute_at(
            &id(),
            before.meta.version,
            Action::SaveProject {
                project: all_day(&project),
                replan: true,
                reason: "Expired review".into(),
                anchor: at(16, 22, 30)
            },
            at(16, 22, 36)
        )
        .is_err());
    assert_eq!(store.state, before);
}

#[test]
fn restoring_unstarted_today_work_does_not_auto_schedule_or_rearm_it() {
    let (_dir, mut store, project) = setup();
    save(&mut store, all_day(&project), false, at(16, 22, 30));
    let task = task(&mut store, &project, "Not started", at(16, 22, 40), 600);
    let mut archived = store.state.projects[0].clone();
    archived.archived = true;
    save(&mut store, archived.clone(), false, at(16, 22, 31));
    archived.archived = false;
    save(&mut store, archived, false, at(16, 22, 32));
    assert!(!open_work::task_planning::reserve_today(&mut store.state, at(16, 22, 33)).unwrap());
    assert!(store.state.meta.plan.is_empty());
    assert!(store.state.tasks[0].auto_start_at.is_none());
    assert_eq!(store.state.tasks[0].planned_start, task.planned_start);
    open_work::task_planning::reserve(&mut store.state, &task.id, at(16, 22, 40), at(16, 22, 33))
        .unwrap();
    assert_eq!(store.state.tasks[0].auto_start_at, Some(at(16, 22, 40)));
}

#[test]
fn rebuilding_project_hours_never_accepts_unrelated_backlog_as_reserved_work() {
    let (_dir, mut store, project) = setup();
    apply(
        &mut store,
        Action::CreateProject {
            name: "Backlog project".into(),
            color: "#123456".into(),
        },
        at(16, 22, 30),
    );
    let other = store.state.projects[1].clone();
    apply(
        &mut store,
        Action::CreateTask {
            extend_hours: None,
            external: None,
            description: None,
            project_id: other.id,
            title: "Leave in backlog".into(),
            estimate_seconds: 600,
            deadline: None,
            warn_if_overdue: None,
            priority: "normal".into(),
            planned_start: None,
            auto_start: Some(false),
            timer_mode: Some(TimerMode::Manual),
        },
        at(16, 22, 30),
    );
    let backlog = store.state.tasks[0].id.clone();
    let _scheduled = task(&mut store, &project, "Scheduled work", at(16, 22, 40), 180);
    save(&mut store, all_day(&project), true, at(16, 22, 30));
    assert!(!store.state.meta.plan.iter().any(|b| b.task_id == backlog));
}

#[test]
fn current_schema_backup_restores_project_hours_archive_history_and_baselines() {
    let (_dir, mut store, project) = setup();
    save(&mut store, all_day(&project), false, at(16, 22, 30));
    let _task = task(&mut store, &project, "Restore calendar", at(17, 11, 0), 180);
    let mut archived = store.state.projects[0].clone();
    archived.archived = true;
    save(&mut store, archived, false, at(16, 22, 31));
    let before = store.state.clone();
    let backup = store.backup().unwrap();
    save(&mut store, project, false, at(16, 22, 32));
    let reply = store.handle(Request::Restore { path: backup });
    assert!(reply.error.is_none(), "{:?}", reply.error);
    assert_eq!(store.state.projects, before.projects);
    assert_eq!(store.state.tasks, before.tasks);
    assert_eq!(
        store.state.meta.baseline_project_calendars,
        before.meta.baseline_project_calendars
    );
    assert_eq!(
        store.state.meta.baseline_blocks,
        before.meta.baseline_blocks
    );
}
