use crate::{actions, model::*, planner, reports, task_images};
use rusqlite::{params, Connection as SqlConnection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

pub fn hash(input: &str) -> String {
    format!("{:x}", Sha256::digest(input.as_bytes()))
}
fn backup_checksum(path: &Path) -> AppResult<String> {
    let mut file = std::fs::File::open(path)?;
    let mut digest = Sha256::new();
    std::io::copy(&mut file, &mut digest)?;
    Ok(format!("{:x}", digest.finalize()))
}
pub fn private_directory(path: &Path) -> AppResult<()> {
    std::fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}
#[derive(serde::Deserialize, Serialize)]
struct ExecutionReceipt {
    #[serde(skip_serializing_if = "Option::is_none")]
    created_task_id: Option<String>,
}

pub struct Store {
    pub conn: SqlConnection,
    pub state: Workspace,
    pub directory: PathBuf,
    pub(crate) zoho: Arc<Mutex<crate::zoho::Session>>,
    last_tick: std::time::Instant,
    auto_start_floor: i64,
    auto_start_check: i64,
    forecast_cache: Option<(u64, i64, Preview)>,
}
fn configure(conn: &SqlConnection) -> AppResult<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    conn.execute_batch(
        "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
    )?;
    Ok(())
}
impl Store {
    pub fn open(directory: &Path) -> AppResult<Self> {
        private_directory(directory)?;
        let conn = SqlConnection::open(directory.join("open-work.sqlite"))?;
        check_schema(&conn)?;
        configure(&conn)?;
        conn.execute_batch(include_str!("../migrations/001-initial.sql"))?;
        let mut store = Self {
            conn,
            state: Workspace::default(),
            directory: directory.into(),
            last_tick: std::time::Instant::now(),
            auto_start_floor: now(),
            auto_start_check: now(),
            forecast_cache: None,
            zoho: Default::default(),
        };
        store.load()?;
        store.upgrade_planned_breaks()?;
        store.upgrade_deadline_timers()?;
        store.upgrade_task_planning()?;
        store.upgrade_auto_start()?;
        store.upgrade_project_hours()?;
        store.upgrade_planned_timers()?;
        store.upgrade_task_pauses()?;
        store.upgrade_break_pauses()?;
        store.upgrade_manual_resumes()?;
        store.upgrade_direct_zoho()?;
        store.upgrade_zoho_publication()?;
        store.upgrade_task_storage()?;
        let recovering_timer = actions::active(&store.state).is_some();
        if recovering_timer
            || store
                .state
                .allocations
                .iter()
                .any(|a| a.state == "submitting")
        {
            let previous = store.state.clone();
            if recovering_timer {
                store.state.meta.recovery_required = true;
            }
            for allocation in store
                .state
                .allocations
                .iter_mut()
                .filter(|a| a.state == "submitting")
            {
                allocation.state = "uncertain".into();
                allocation.error = Some("Open Work closed before receiving the Zoho result. Check Zoho before retrying.".into());
            }
            store.persist(&previous, None)?;
        }
        Ok(store)
    }
    fn upgrade_planned_breaks(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |r| r.get(0))?;
        if version >= 2 {
            return Ok(());
        }
        let has_metadata: i64 = self
            .conn
            .query_row("SELECT count(*) FROM metadata", [], |r| r.get(0))?;
        if has_metadata > 0 {
            self.backup()?;
        }
        let old_calendar = self.state.meta.calendar.clone();
        let mut upgraded = self.state.clone();
        if old_calendar.accepted && old_calendar.break_end > old_calendar.break_start {
            use chrono::{Datelike, Duration};
            let zone = planner::zone(&old_calendar)?;
            let first = planner::date_at(now(), zone);
            for offset in 0..90 {
                let date = first + Duration::days(offset);
                if !old_calendar
                    .workdays
                    .contains(&date.weekday().number_from_monday())
                    || old_calendar.holidays.contains(&date.to_string())
                {
                    continue;
                }
                let start = planner::local_instant(date, old_calendar.break_start, zone)?;
                let end = planner::local_instant(date, old_calendar.break_end, zone)?;
                upgraded.breaks.push(PlannedBreak {
                    id: format!("break-{}", id()),
                    title: "Lunch".into(),
                    break_type: "lunch".into(),
                    preferred_start: start,
                    start,
                    end,
                    mode: "after_task".into(),
                    archived: false,
                });
            }
        }
        upgraded.meta.calendar.break_start = 0;
        upgraded.meta.calendar.break_end = 0;
        upgraded.meta.calendar.version += 1;
        upgraded.meta.version += 1;
        if has_metadata > 0 {
            upgraded.audit.push(std::sync::Arc::new(Audit {
                id: id(), sequence: upgraded.audit.len() as u64 + 1, at: now(), kind: "schema_migration".into(),
                reason: "Upgraded to visible, movable planned breaks; legacy lunch settings preserved for the next 90 calendar days".into(),
                before: serde_json::to_string(&old_calendar)?, after: serde_json::to_string(&upgraded.meta.calendar)?,
            }));
        }
        let tx = self.conn.transaction()?;
        for entry in &upgraded.breaks {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'break',?2)",
                params![entry.id, serde_json::to_string(entry)?],
            )?;
        }
        if let Some(entry) = upgraded.audit.last().filter(|_| has_metadata > 0) {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'audit',?2)",
                params![entry.id, serde_json::to_string(entry)?],
            )?;
        }
        tx.execute("INSERT INTO metadata(id,data) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET data=excluded.data", [serde_json::to_string(&upgraded.meta)?])?;
        tx.execute_batch(include_str!("../migrations/002-planned-breaks.sql"))?;
        tx.commit()?;
        self.state = upgraded;
        Ok(())
    }
    fn load(&mut self) -> AppResult<()> {
        self.forecast_cache = None;
        self.state = Workspace::default();
        let mut query = self
            .conn
            .prepare("SELECT kind,data FROM entities ORDER BY rowid")?;
        let rows = query.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (kind, data) = row?;
            match kind.as_str() {
                "project" => self.state.projects.push(serde_json::from_str(&data)?),
                "task" => self.state.tasks.push(serde_json::from_str(&data)?),
                "segment" => self.state.segments.push(serde_json::from_str(&data)?),
                "interruption" => self.state.interruptions.push(serde_json::from_str(&data)?),
                "impact" => self.state.impacts.push(serde_json::from_str(&data)?),
                "audit" => self.state.audit.push(serde_json::from_str(&data)?),
                "report" => self.state.reports.push(serde_json::from_str(&data)?),
                "connection" => self.state.connections.push(serde_json::from_str(&data)?),
                "allocation" => self.state.allocations.push(serde_json::from_str(&data)?),
                "event" => self.state.events.push(serde_json::from_str(&data)?),
                "break" => self.state.breaks.push(serde_json::from_str(&data)?),
                _ => return Err(AppError::new("persistence", "Unsupported stored entity")),
            }
        }
        let metadata = self
            .conn
            .query_row("SELECT data FROM metadata WHERE id=1", [], |r| {
                r.get::<_, String>(0)
            });
        match metadata {
            Ok(data) => self.state.meta = serde_json::from_str(&data)?,
            Err(rusqlite::Error::QueryReturnedNoRows) => {}
            Err(e) => return Err(e.into()),
        }
        Ok(())
    }
    fn upgrade_deadline_timers(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |r| r.get(0))?;
        if version >= 3 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |r| r.get(0))?;
        if populated || self.state.meta.version > 1 {
            self.backup()?;
        }
        let mut upgraded = self.state.clone();
        upgraded.meta.version += 1;
        let audit = Audit {
            id: id(),
            sequence: upgraded.audit.len() as u64 + 1,
            at: now(),
            kind: "schema_migration".into(),
            reason: "Enabled optional deadline timers; existing tasks keep manual stop".into(),
            before: "2".into(),
            after: "3".into(),
        };
        if populated {
            upgraded.audit.push(std::sync::Arc::new(audit.clone()));
        }
        let tx = self.conn.transaction()?;
        for task in &upgraded.tasks {
            tx.execute(
                "UPDATE entities SET data=?1 WHERE id=?2 AND kind='task'",
                params![serde_json::to_string(task)?, task.id],
            )?;
        }
        if populated {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'audit',?2)",
                params![audit.id, serde_json::to_string(&audit)?],
            )?;
        }
        tx.execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [serde_json::to_string(&upgraded.meta)?],
        )?;
        tx.execute_batch(include_str!("../migrations/003-deadline-timers.sql"))?;
        tx.commit()?;
        self.state = upgraded;
        Ok(())
    }
    fn upgrade_task_planning(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |r| r.get(0))?;
        if version >= 4 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |r| r.get(0))?;
        if populated || self.state.meta.version > 2 {
            self.backup()?;
        }
        let mut upgraded = self.state.clone();
        let at = now();
        let zone = planner::zone(&upgraded.meta.calendar)?;
        let today = planner::date_at(at, zone);
        for task in &mut upgraded.tasks {
            if task.created_at == 0 {
                task.created_at = task.estimate_at;
            }
            if task.planned_start.is_none() {
                task.planned_start = upgraded
                    .meta
                    .plan
                    .iter()
                    .filter(|b| b.task_id == task.id)
                    .map(|b| b.start)
                    .min();
                if task.plannable()
                    && task.planned_start.is_none()
                    && planner::date_at(task.created_at, zone) == today
                {
                    task.planned_start = Some(task.created_at);
                }
            }
            if task.status == "done" && task.settled_at.is_none() {
                task.settled_at = Some(task.created_at);
            }
        }
        crate::task_planning::reserve_today(&mut upgraded, at)?;
        upgraded.meta.version += 1;
        let audit = Audit { id: id(), sequence: upgraded.audit.len() as u64 + 1, at,
            kind: "schema_migration".into(), reason: "Preserved work dates; previous open work remains unsettled; enabled task planning and menus".into(), before: "3".into(), after: "4".into() };
        if populated {
            upgraded.audit.push(std::sync::Arc::new(audit));
        }
        let tx = self.conn.transaction()?;
        for task in &upgraded.tasks {
            tx.execute(
                "UPDATE entities SET data=?1 WHERE id=?2 AND kind='task'",
                params![serde_json::to_string(task)?, task.id],
            )?;
        }
        for entry in &upgraded.breaks {
            tx.execute(
                "UPDATE entities SET data=?1 WHERE id=?2 AND kind='break'",
                params![serde_json::to_string(entry)?, entry.id],
            )?;
        }
        for entry in upgraded.audit.iter().skip(self.state.audit.len()) {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'audit',?2)",
                params![entry.id, serde_json::to_string(entry)?],
            )?;
        }
        tx.execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [serde_json::to_string(&upgraded.meta)?],
        )?;
        tx.execute_batch(include_str!("../migrations/004-task-planning.sql"))?;
        tx.commit()?;
        self.state = upgraded;
        Ok(())
    }
    fn upgrade_auto_start(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |r| r.get(0))?;
        if version >= 5 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |r| r.get(0))?;
        if populated || self.state.meta.version > 3 {
            self.backup()?;
        }
        let mut upgraded = self.state.clone();
        for task in &mut upgraded.tasks {
            task.auto_start = false;
            task.auto_start_at = None;
        }
        upgraded.meta.version += 1;
        let audit = Audit {
            id: id(),
            sequence: upgraded.audit.len() as u64 + 1,
            at: now(),
            kind: "schema_migration".into(),
            reason:
                "Preserved existing timer choices; auto-start remains disabled for existing tasks"
                    .into(),
            before: "4".into(),
            after: "5".into(),
        };
        let tx = self.conn.transaction()?;
        for task in &upgraded.tasks {
            tx.execute(
                "UPDATE entities SET data=?1 WHERE id=?2 AND kind='task'",
                params![serde_json::to_string(task)?, task.id],
            )?;
        }
        if populated {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'audit',?2)",
                params![audit.id, serde_json::to_string(&audit)?],
            )?;
            upgraded.audit.push(std::sync::Arc::new(audit));
        }
        tx.execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [serde_json::to_string(&upgraded.meta)?],
        )?;
        tx.execute_batch(include_str!("../migrations/005-auto-start.sql"))?;
        tx.commit()?;
        self.state = upgraded;
        Ok(())
    }
    fn upgrade_planned_timers(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |r| r.get(0))?;
        if version >= 7 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |r| r.get(0))?;
        if populated || self.state.meta.version > 5 {
            self.backup()?;
        }
        let mut upgraded = self.state.clone();
        upgraded.meta.version += 1;
        let entry = Audit {
            id: id(),
            sequence: upgraded.audit.len() as u64 + 1,
            at: now(),
            kind: "schema_migration".into(),
            reason:
                "Enabled planned-finish timers; preserved existing timer choices and accepted work"
                    .into(),
            before: "6".into(),
            after: "7".into(),
        };
        let tx = self.conn.transaction()?;
        if populated {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'audit',?2)",
                params![entry.id, serde_json::to_string(&entry)?],
            )?;
            upgraded.audit.push(std::sync::Arc::new(entry));
        }
        tx.execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [serde_json::to_string(&upgraded.meta)?],
        )?;
        tx.execute_batch(include_str!("../migrations/007-planned-timers.sql"))?;
        tx.commit()?;
        self.state = upgraded;
        Ok(())
    }
    fn upgrade_task_pauses(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |row| {
                    row.get(0)
                })?;
        if version >= 8 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |row| {
                    row.get(0)
                })?;
        if populated || self.state.meta.version > 6 {
            self.backup()?;
        }
        // Version 7 metadata decodes with an empty pause list. The version
        // prevents older apps from dropping the new field when saving.
        self.conn
            .execute_batch(include_str!("../migrations/008-task-pauses.sql"))?;
        Ok(())
    }
    fn upgrade_break_pauses(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |row| {
                    row.get(0)
                })?;
        if version >= 9 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |row| {
                    row.get(0)
                })?;
        if populated || self.state.meta.version > 6 {
            self.backup()?;
        }
        self.conn
            .execute_batch(include_str!("../migrations/009-break-pauses.sql"))?;
        Ok(())
    }
    fn upgrade_manual_resumes(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |row| {
                    row.get(0)
                })?;
        if version >= 10 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |row| {
                    row.get(0)
                })?;
        if populated || self.state.meta.version > 6 {
            self.backup()?;
        }
        self.conn
            .execute_batch(include_str!("../migrations/010-manual-resumes.sql"))?;
        Ok(())
    }
    fn upgrade_direct_zoho(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |row| {
                    row.get(0)
                })?;
        if version >= 11 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |row| {
                    row.get(0)
                })?;
        if populated || self.state.meta.version > 6 {
            self.backup()?;
        }
        self.conn
            .execute_batch(include_str!("../migrations/011-direct-zoho.sql"))?;
        Ok(())
    }
    fn upgrade_zoho_publication(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |row| {
                    row.get(0)
                })?;
        if version >= 12 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |row| {
                    row.get(0)
                })?;
        if populated || self.state.meta.version > 6 {
            self.backup()?;
        }
        self.conn
            .execute_batch(include_str!("../migrations/012-zoho-publication.sql"))?;
        for connection in &mut self.state.connections {
            if connection.direct_zoho.is_none() {
                connection.retired = true;
            }
        }
        Ok(())
    }
    fn upgrade_task_storage(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |row| {
                    row.get(0)
                })?;
        if version < 15 {
            let populated: bool =
                self.conn
                    .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |row| {
                        row.get(0)
                    })?;
            if populated || self.state.meta.version > 6 {
                self.backup()?;
            }
            if version < 13 {
                self.conn
                    .execute_batch(include_str!("../migrations/013-task-images.sql"))?;
            }
            if version < 14 {
                self.conn
                    .execute_batch(include_str!("../migrations/014-task-later.sql"))?;
            }
            self.conn
                .execute_batch(include_str!("../migrations/015-deadline-warnings.sql"))?;
        }
        Ok(())
    }
    fn upgrade_project_hours(&mut self) -> AppResult<()> {
        let version: i64 =
            self.conn
                .query_row("SELECT max(version) FROM schema_versions", [], |r| r.get(0))?;
        if version >= 6 {
            return Ok(());
        }
        let populated: bool =
            self.conn
                .query_row("SELECT EXISTS(SELECT 1 FROM entities)", [], |r| r.get(0))?;
        if populated || self.state.meta.version > 4 {
            self.backup()?;
        }
        let mut upgraded = self.state.clone();
        let baseline = upgraded
            .meta
            .baseline_calendar
            .clone()
            .unwrap_or_else(|| upgraded.meta.calendar.clone());
        upgraded.meta.baseline_project_calendars = upgraded
            .projects
            .iter()
            .map(|p| (p.id.clone(), baseline.clone()))
            .collect();
        upgraded.meta.version += 1;
        let audit = Audit { id: id(), sequence: upgraded.audit.len() as u64 + 1, at: now(), kind: "schema_migration".into(), reason: "Enabled project working hours; existing projects inherit workspace hours and preserve their baseline".into(), before: "5".into(), after: "6".into() };
        let tx = self.conn.transaction()?;
        for project in &upgraded.projects {
            tx.execute(
                "UPDATE entities SET data=?1 WHERE id=?2 AND kind='project'",
                params![serde_json::to_string(project)?, project.id],
            )?;
        }
        if populated {
            tx.execute(
                "INSERT INTO entities(id,kind,data) VALUES(?1,'audit',?2)",
                params![audit.id, serde_json::to_string(&audit)?],
            )?;
            upgraded.audit.push(std::sync::Arc::new(audit));
        }
        tx.execute(
            "UPDATE metadata SET data=?1 WHERE id=1",
            [serde_json::to_string(&upgraded.meta)?],
        )?;
        tx.execute_batch(include_str!("../migrations/006-project-hours.sql"))?;
        tx.commit()?;
        self.state = upgraded;
        Ok(())
    }
    pub fn persist(
        &mut self,
        previous: &Workspace,
        receipt: Option<(&str, &str, &str)>,
    ) -> AppResult<()> {
        self.persist_task_changes(previous, receipt, None)
    }
    fn persist_task_changes(
        &mut self,
        previous: &Workspace,
        receipt: Option<(&str, &str, &str)>,
        images: Option<(&str, &[task_images::StoredImage])>,
    ) -> AppResult<()> {
        let tx = self.conn.transaction()?;
        macro_rules! save {
            ($field:ident,$kind:literal,$task:expr,$project:expr) => {
                persist_rows(
                    &tx,
                    $kind,
                    &previous.$field,
                    &self.state.$field,
                    |x| &x.id,
                    $task,
                    $project,
                )?;
            };
        }
        save!(projects, "project", |_| None, |_| None);
        save!(tasks, "task", |_| None, |x| Some(x.project_id.as_str()));
        if let Some((task_id, images)) = images {
            task_images::replace(&tx, task_id, images)?;
        }
        save!(
            segments,
            "segment",
            |x| x.activity.task_id.as_deref(),
            |x| x.activity.project_id.as_deref()
        );
        save!(interruptions, "interruption", |_| None, |_| None);
        save!(impacts, "impact", |x| Some(x.task_id.as_str()), |_| None);
        save!(audit, "audit", |_| None, |_| None);
        save!(reports, "report", |_| None, |_| None);
        save!(connections, "connection", |_| None, |_| None);
        save!(allocations, "allocation", |_| None, |_| None);
        save!(events, "event", |_| None, |_| None);
        save!(breaks, "break", |_| None, |_| None);
        tx.execute("INSERT INTO metadata(id,data) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET data=excluded.data",[serde_json::to_string(&self.state.meta)?])?;
        if let Some((id, hash, response)) = receipt {
            tx.execute(
                "INSERT INTO receipts(id,request_hash,response) VALUES(?1,?2,?3)",
                params![id, hash, response],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn execute_at(
        &mut self,
        operation: &str,
        expected: u64,
        action: Action,
        at: i64,
    ) -> AppResult<()> {
        self.execute_with_images(operation, expected, action, None, at)
            .map(|_| ())
    }
    fn execute_with_images(
        &mut self,
        operation: &str,
        expected: u64,
        action: Action,
        images: Option<Vec<TaskImage>>,
        at: i64,
    ) -> AppResult<ExecutionReceipt> {
        text(operation, "Operation UUID")?;
        let creates_task = matches!(action, Action::CreateTask { .. });
        let image_task = match (&images, &action) {
            (Some(_), Action::EditTask { id, .. }) => Some(id.clone()),
            (None, _) | (Some(_), Action::CreateTask { .. }) => None,
            (Some(_), _) => {
                return Err(AppError::new(
                    "validation",
                    "Attach images when creating or editing a task.",
                ))
            }
        };
        let request_hash = match &images {
            Some(images) => hash(&serde_json::to_string(&(&action, images))?),
            None => hash(&serde_json::to_string(&action)?),
        };
        let stored = self
            .conn
            .query_row(
                "SELECT request_hash, response FROM receipts WHERE id=?1",
                [operation],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?;
        if let Some((previous, response)) = stored {
            return if previous == request_hash {
                Ok(serde_json::from_str(&response)?)
            } else {
                Err(AppError::new(
                    "validation",
                    "Operation UUID was reused with different content",
                ))
            };
        }
        if expected != self.state.meta.version {
            return Err(AppError::new(
                "stale_version",
                "The workspace changed. Refresh and try again.",
            ));
        }
        let images = images.map(task_images::decode).transpose()?;
        let old = self.state.clone();
        let outcome = actions::apply(&mut self.state, action, at).and_then(|forecast| {
            let receipt = ExecutionReceipt {
                created_task_id: creates_task.then(|| self.state.tasks[old.tasks.len()].id.clone()),
            };
            let image_task = image_task.as_deref().or(receipt.created_task_id.as_deref());
            self.persist_task_changes(
                &old,
                Some((operation, &request_hash, &serde_json::to_string(&receipt)?)),
                image_task.zip(images.as_deref()),
            )?;
            self.forecast_cache = forecast.map(|f| (self.state.meta.version, at, f));
            Ok(receipt)
        });
        if outcome.is_err() {
            self.state = old;
        }
        outcome
    }
    pub fn snapshot(&self, date: &str, at: i64) -> AppResult<Snapshot> {
        let (start, end) = planner::day_bounds(date, &self.state.meta.calendar)?;
        let zone = planner::zone(&self.state.meta.calendar)?;
        let today_start = planner::local_instant(planner::date_at(at, zone), 0, zone)?;
        let mut state = self.state.clone();
        state
            .segments
            .retain(|s| !s.superseded && s.start < end && s.end.unwrap_or(at) > start);
        state.audit = state.audit.into_iter().rev().take(200).collect();
        state.audit.reverse();
        state.impacts = state.impacts.into_iter().rev().take(200).collect();
        state.impacts.reverse();
        state.meta.checkpoint.clear();
        let active = actions::active(&self.state).cloned();
        let interrupted_break_ids = state
            .breaks
            .iter()
            .filter(|entry| !entry.archived && entry.start < end.min(at) && entry.end > start)
            .filter(|entry| {
                crate::timeline::break_interruption_cut(&self.state, entry, at)
                    .is_some_and(|cut| cut < entry.end)
            })
            .map(|entry| entry.id.clone())
            .collect();
        Ok(Snapshot {
            state,
            now: at,
            today_start,
            view_start: start,
            view_end: end,
            active,
            interrupted_break_ids,
            task_times: crate::task_time::closed_totals(&self.state, at, today_start),
            forecast: match &self.forecast_cache {
                Some((version, instant, forecast))
                    if *version == self.state.meta.version && *instant == at =>
                {
                    forecast.clone()
                }
                _ => planner::current(&self.state, at, "Current forecast")?,
            },
            sqlite_version: rusqlite::version().into(),
            data_path: self.directory.to_string_lossy().into(),
        })
    }
    fn heartbeat(&mut self, at: i64) -> AppResult<()> {
        let elapsed = self.last_tick.elapsed().as_millis() as i64;
        self.last_tick = std::time::Instant::now();
        if actions::active(&self.state).is_some() && !self.state.meta.recovery_required {
            if self.state.meta.heartbeat > 0
                && ((at - self.state.meta.heartbeat - elapsed).abs() > 30_000
                    || at - self.state.meta.heartbeat > 45_000)
            {
                self.state.meta.recovery_required = true;
            } else {
                self.state.meta.heartbeat = at;
            }
            self.conn.execute(
                "UPDATE metadata SET data=?1 WHERE id=1",
                [serde_json::to_string(&self.state.meta)?],
            )?;
        }
        Ok(())
    }
    pub fn service_timers(&mut self, at: i64) -> AppResult<bool> {
        let before = (self.state.meta.version, self.state.meta.recovery_required);
        if actions::active(&self.state).is_some() {
            if at - self.state.meta.heartbeat >= 15_000
                || self.last_tick.elapsed().as_secs() >= 15
                || actions::due_timer_limit(&self.state, at).is_some()
            {
                self.heartbeat(at)?;
            }
            if !self.state.meta.recovery_required
                && actions::due_timer_limit(&self.state, at).is_some()
            {
                self.execute_at(&id(), self.state.meta.version, Action::StopAtDeadline, at)?;
            }
        }
        if (at - self.auto_start_check).abs() > 30_000 {
            self.auto_start_floor = at;
        }
        if self
            .state
            .tasks
            .iter()
            .any(|t| t.auto_start_at.is_some_and(|start| start <= at))
        {
            let previous = self.state.clone();
            match crate::auto_start::service(&mut self.state, at, self.auto_start_floor) {
                Ok(true) => {
                    self.state.meta.version += 1;
                    if let Err(error) = self.persist(&previous, None) {
                        self.state = previous;
                        return Err(error);
                    }
                    if actions::active(&previous).is_none()
                        && actions::active(&self.state).is_some()
                    {
                        self.last_tick = std::time::Instant::now();
                    }
                    self.forecast_cache = None;
                }
                Ok(false) => {}
                Err(error) => {
                    self.state = previous;
                    return Err(error);
                }
            }
        }
        self.auto_start_check = at;
        Ok(before != (self.state.meta.version, self.state.meta.recovery_required))
    }
    pub fn backup(&self) -> AppResult<String> {
        let dir = self.directory.join("backups");
        private_directory(&dir)?;
        let path = dir.join(format!("open-work-{}-{}.sqlite", now(), id()));
        self.conn.backup(rusqlite::MAIN_DB, &path, None)?;
        let checksum = backup_checksum(&path)?;
        std::fs::write(
            path.with_extension("manifest.json"),
            serde_json::to_vec_pretty(
                &serde_json::json!({"format":1,"checksum":checksum,"schema":self.conn.query_row("SELECT max(version) FROM schema_versions", [], |r| r.get::<_, i64>(0))?,"created_at":now(),"credentials_included":false}),
            )?,
        )?;
        Ok(path.to_string_lossy().into())
    }
    fn restore(&mut self, path: &str) -> AppResult<()> {
        if self
            .state
            .tasks
            .iter()
            .any(|task| task.zoho_create.is_some())
        {
            return Err(AppError::new(
                "review_required",
                "Review the pending Zoho task before restoring a backup.",
            ));
        }
        if self
            .state
            .allocations
            .iter()
            .any(|a| a.state == "submitting")
        {
            return Err(AppError::new(
                "review_required",
                "Wait for Zoho submission to finish before restoring a backup.",
            ));
        }
        let source = Path::new(path);
        let manifest: serde_json::Value =
            serde_json::from_slice(&std::fs::read(source.with_extension("manifest.json"))?)?;
        if manifest["format"] != 1
            || manifest["checksum"].as_str() != Some(backup_checksum(source)?.as_str())
        {
            return Err(AppError::new(
                "validation",
                "Backup checksum or format is invalid",
            ));
        }
        let source_conn =
            SqlConnection::open_with_flags(source, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        check_schema(&source_conn)?;
        let integrity: String =
            source_conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
        if integrity != "ok" {
            return Err(AppError::new("validation", "Backup integrity check failed"));
        }
        let mut candidate = Self::open_for_validation(source)?;
        candidate.load()?;
        self.backup()?;
        let backup = rusqlite::backup::Backup::new(&source_conn, &mut self.conn)?;
        backup.run_to_completion(100, std::time::Duration::from_millis(10), None)?;
        drop(backup);
        self.load()?;
        self.upgrade_planned_breaks()?;
        self.upgrade_deadline_timers()?;
        self.upgrade_task_planning()?;
        self.upgrade_auto_start()?;
        self.upgrade_project_hours()?;
        self.upgrade_planned_timers()?;
        self.upgrade_task_pauses()?;
        self.upgrade_break_pauses()?;
        self.upgrade_manual_resumes()?;
        self.upgrade_direct_zoho()?;
        self.upgrade_zoho_publication()?;
        self.upgrade_task_storage()?;
        self.auto_start_floor = now();
        self.auto_start_check = self.auto_start_floor;
        let old = self.state.clone();
        self.state.meta.recovery_required = actions::active(&self.state).is_some();
        for allocation in &mut self.state.allocations {
            allocation.state = "review_required".into();
            allocation.error =
                Some("Restored backup. Reconcile external submissions before continuing.".into());
        }
        self.state.meta.version += 1;
        self.persist(&old, None)?;
        Ok(())
    }
    fn open_for_validation(path: &Path) -> AppResult<Self> {
        Ok(Self {
            conn: SqlConnection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?,
            state: Workspace::default(),
            directory: PathBuf::new(),
            last_tick: std::time::Instant::now(),
            auto_start_floor: now(),
            auto_start_check: now(),
            forecast_cache: None,
            zoho: Default::default(),
        })
    }
    pub fn handle(&mut self, request: Request) -> Reply {
        match self.handle_result(request) {
            Ok(reply) => reply,
            Err(e) => Reply {
                error: Some(e),
                ..Reply::default()
            },
        }
    }
    fn handle_result(&mut self, request: Request) -> AppResult<Reply> {
        let at = now();
        self.service_timers(at)?;
        let today = planner::date_at(at, planner::zone(&self.state.meta.calendar)?).to_string();
        let mut reply = Reply::default();
        match request {
            Request::Profiles { .. } => {
                return Err(AppError::new(
                    "validation",
                    "Open profiles through the app.",
                ))
            }
            Request::PreviewProject {
                project,
                replan,
                reason,
            } => {
                reply.preview = Some(crate::projects::preview(
                    &self.state,
                    &project,
                    replan,
                    &reason,
                    at,
                )?);
            }
            Request::SuggestTaskStart { date, project_id } => {
                let suggested =
                    crate::task_timing::suggest_start(&self.state, at, &date, &project_id)?;
                reply.output = suggested.regular;
                reply.outside_hours_start = suggested.outside_hours;
            }
            Request::TaskTiming {
                start,
                change,
                project_id,
                task_id,
            } => {
                let mut timing = crate::task_timing::calculate(
                    &self.state.meta.calendar,
                    at,
                    start.as_deref(),
                    &change,
                )?;
                if let (Some(project), Some(_)) = (project_id, start) {
                    timing.outside_hours = crate::task_planning::outside_hours_option(
                        &self.state,
                        task_id.as_deref(),
                        &project,
                        at,
                        timing.from,
                        timing.remaining_seconds * 1000,
                    )?;
                }
                reply.task_timing = Some(timing);
            }
            Request::ExportReport {
                date,
                file,
                project_id,
            } => {
                let project = reports::resolve_project(&self.state, project_id.as_deref())?;
                reply.report_download =
                    Some(reports::download(&self.state, &date, at, file, project)?);
            }
            Request::ExportPreview { date, segment_ids } => {
                reply.allocation_preview =
                    Some(actions::export_preview(&self.state, &segment_ids, &date)?)
            }
            Request::Snapshot { date } => {
                let old = self.state.clone();
                if crate::task_planning::reserve_today(&mut self.state, at)? {
                    self.state.meta.version += 1;
                    if let Err(error) = self.persist(&old, None) {
                        self.state = old;
                        return Err(error);
                    }
                    self.forecast_cache = None;
                }
                reply.snapshot = Some(self.snapshot(&date, at)?);
            }
            Request::Execute {
                operation,
                expected,
                action,
                images,
            } => {
                self.heartbeat(at)?;
                reply.created_task_id = self
                    .execute_with_images(&operation, expected, action, images, at)?
                    .created_task_id;
                reply.snapshot = Some(self.snapshot(&today, at)?);
            }
            Request::TaskImages { task_id } => {
                if !self
                    .state
                    .tasks
                    .iter()
                    .any(|task| task.id == task_id && task.deleted_at.is_none())
                {
                    return Err(AppError::new(
                        "validation",
                        "This Open Work task is unavailable.",
                    ));
                }
                reply.task_images = Some(task_images::read(&self.conn, &task_id)?);
            }
            Request::Preview {
                anchor,
                blocks,
                reason,
            } => reply.preview = Some(planner::preview(&self.state, anchor, &blocks, &reason)?),
            Request::PreviewTimeline { edit } => {
                reply.preview = Some(crate::timeline::preview(&self.state, at, &edit)?);
            }
            Request::ScheduleTask { task_id, start } => {
                reply.preview = Some(crate::timeline::schedule_task(
                    &self.state,
                    at,
                    &task_id,
                    start,
                )?);
            }
            Request::Report { date, project_id } => {
                let project = reports::resolve_project(&self.state, project_id.as_deref())?;
                reply.report = Some(reports::scoped_report(&self.state, &date, at, project)?)
            }
            Request::LocalInstant { value } => {
                reply.output =
                    Some(planner::parse_local(&value, &self.state.meta.calendar)?.to_string());
            }
            Request::Heartbeat => self.heartbeat(at)?,
            Request::Backup => reply.artifact = Some(self.backup()?),
            Request::Restore { path } => {
                self.restore(&path)?;
                reply.snapshot = Some(self.snapshot(&today, at)?);
            }
            Request::Export { format, date } => {
                let directory = self.directory.join("exports");
                private_directory(&directory)?;
                let (extension, content) = match format.as_str() {
                    "json" => ("json", serde_json::to_string_pretty(&self.state)?),
                    "csv" => ("csv", reports::csv(&self.state, &date, at)?),
                    "markdown" => ("md", reports::report(&self.state, &date, at)?.text),
                    _ => return Err(AppError::new("validation", "Unsupported export format")),
                };
                let path = directory.join(format!("open-work-{}-{}.{}", date, at, extension));
                std::fs::write(&path, content)?;
                reply.artifact = Some(path.to_string_lossy().into());
            }
            Request::Zoho { command } => reply = crate::zoho::dispatch(self, command)?,
            Request::Integration {
                connection_id,
                operation,
                allocation_ids,
            } => {
                reply =
                    crate::integration::operate(self, &connection_id, &operation, &allocation_ids)?;
            }
        }
        Ok(reply)
    }
}
fn persist_rows<T: Serialize + PartialEq>(
    tx: &rusqlite::Transaction<'_>,
    kind: &str,
    old: &[T],
    new: &[T],
    id: impl Fn(&T) -> &str,
    task: impl Fn(&T) -> Option<&str>,
    project: impl Fn(&T) -> Option<&str>,
) -> AppResult<()> {
    let mut previous: Option<HashMap<&str, &T>> = None;
    let mut statement=tx.prepare_cached("INSERT INTO entities(id,kind,task_id,project_id,data) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET task_id=excluded.task_id,project_id=excluded.project_id,data=excluded.data")?;
    for (index, row) in new.iter().enumerate() {
        // Domain collections retain stable insertion order. The common append/edit
        // path can compare directly, without hashing the entire immutable journal.
        let unchanged = if let Some(prior) = old.get(index).filter(|x| id(x) == id(row)) {
            prior == row
        } else if index >= old.len() {
            false
        } else {
            previous
                .get_or_insert_with(|| old.iter().map(|x| (id(x), x)).collect())
                .get(id(row))
                .is_some_and(|x| *x == row)
        };
        if unchanged {
            continue;
        }
        statement.execute(params![
            id(row),
            kind,
            task(row),
            project(row),
            serde_json::to_string(row)?
        ])?;
    }
    Ok(())
}

fn check_schema(conn: &SqlConnection) -> AppResult<()> {
    let exists: i64 = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_versions'",
        [],
        |r| r.get(0),
    )?;
    if exists > 0 {
        let version: i64 = conn.query_row(
            "SELECT coalesce(max(version),0) FROM schema_versions",
            [],
            |r| r.get(0),
        )?;
        if !(1..=15).contains(&version) {
            return Err(AppError::new(
                "schema_version",
                "This database belongs to an unsupported schema version. It has been preserved.",
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod timer_tests {
    use super::*;

    #[test]
    fn auto_start_after_long_idle_does_not_turn_idle_time_into_a_timer_gap() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(dir.path()).unwrap();
        let at = now();
        let apply = |store: &mut Store, action| {
            store
                .execute_at(&id(), store.state.meta.version, action, at)
                .unwrap()
        };
        apply(
            &mut store,
            Action::SaveCalendar {
                calendar: Calendar {
                    timezone: "UTC".into(),
                    accepted: true,
                    workdays: vec![1, 2, 3, 4, 5, 6, 7],
                    start_minute: 0,
                    end_minute: 1440,
                    break_start: 0,
                    break_end: 0,
                    ..Calendar::default()
                },
            },
        );
        apply(
            &mut store,
            Action::CreateProject {
                name: "Idle timer fixture".into(),
                color: "#648ed6".into(),
            },
        );
        let project_id = store.state.projects[0].id.clone();
        apply(
            &mut store,
            Action::CreateTask {
                extend_hours: None,
                external: None,
                description: None,
                auto_start: Some(true),
                project_id,
                title: "Start after idle".into(),
                estimate_seconds: 600,
                deadline: Some(at + 60_000),
                warn_if_overdue: None,
                priority: "normal".into(),
                timer_mode: Some(TimerMode::Deadline),
                planned_start: Some(at),
            },
        );
        store.last_tick = std::time::Instant::now() - std::time::Duration::from_secs(120);
        assert!(store.service_timers(at + 1).unwrap());
        store.service_timers(at + 15_001).unwrap();
        assert!(actions::active(&store.state).is_some());
        assert!(!store.state.meta.recovery_required);
        assert_eq!(store.state.segments.len(), 1);
        assert_eq!(store.state.segments[0].start, at + 1);
    }
}
