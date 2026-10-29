use crate::{actions, model::*, planner, reports};
use rusqlite::{params, Connection as SqlConnection};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

pub fn hash(input: &str) -> String {
    format!("{:x}", Sha256::digest(input.as_bytes()))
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
pub struct Store {
    pub conn: SqlConnection,
    pub state: Workspace,
    pub directory: PathBuf,
    last_tick: std::time::Instant,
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
        configure(&conn)?;
        conn.execute_batch(include_str!("../migrations/001-initial.sql"))?;
        let mut store = Self {
            conn,
            state: Workspace::default(),
            directory: directory.into(),
            last_tick: std::time::Instant::now(),
        };
        store.load()?;
        if actions::active(&store.state).is_some() {
            store.state.meta.recovery_required = true;
            store.persist(&Workspace::default(), None)?;
        }
        Ok(store)
    }
    fn load(&mut self) -> AppResult<()> {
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
    pub fn persist(
        &mut self,
        previous: &Workspace,
        receipt: Option<(&str, &str, &str)>,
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
        text(operation, "Operation UUID")?;
        let request_hash = hash(&serde_json::to_string(&action)?);
        let stored = self.conn.query_row(
            "SELECT request_hash FROM receipts WHERE id=?1",
            [operation],
            |r| r.get::<_, String>(0),
        );
        if let Ok(previous) = stored {
            return if previous == request_hash {
                Ok(())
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
        let old = self.state.clone();
        let outcome = actions::apply(&mut self.state, action, at)
            .and_then(|()| self.persist(&old, Some((operation, &request_hash, "{}"))));
        if outcome.is_err() {
            self.state = old;
        }
        outcome
    }
    pub fn snapshot(&self, date: &str, at: i64) -> AppResult<Snapshot> {
        let (start, end) = planner::day_bounds(date, &self.state.meta.calendar)?;
        let mut state = self.state.clone();
        state
            .segments
            .retain(|s| !s.superseded && s.start < end && s.end.unwrap_or(at) > start);
        state.audit = state.audit.into_iter().rev().take(200).collect();
        state.audit.reverse();
        let active = actions::active(&self.state).cloned();
        let tz = planner::zone(&state.meta.calendar)?;
        let day = planner::date_at(start, tz);
        let view_start =
            planner::local_instant(day, state.meta.calendar.start_minute.saturating_sub(60), tz)?;
        let view_end =
            planner::local_instant(day, (state.meta.calendar.end_minute + 60).min(1440), tz)?;
        Ok(Snapshot {
            state,
            now: at,
            view_start,
            view_end,
            active,
            forecast: planner::preview(&self.state, at, &[], "Current forecast")?,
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
    pub fn backup(&self) -> AppResult<String> {
        let dir = self.directory.join("backups");
        private_directory(&dir)?;
        let path = dir.join(format!("open-work-{}.sqlite", now()));
        self.conn.backup(rusqlite::MAIN_DB, &path, None)?;
        let bytes = std::fs::read(&path)?;
        let checksum = format!("{:x}", Sha256::digest(&bytes));
        std::fs::write(
            path.with_extension("manifest.json"),
            serde_json::to_vec_pretty(
                &serde_json::json!({"format":1,"checksum":checksum,"schema":1,"created_at":now(),"credentials_included":false}),
            )?,
        )?;
        Ok(path.to_string_lossy().into())
    }
    fn restore(&mut self, path: &str) -> AppResult<()> {
        let source = Path::new(path);
        let manifest: serde_json::Value =
            serde_json::from_slice(&std::fs::read(source.with_extension("manifest.json"))?)?;
        let bytes = std::fs::read(source)?;
        if bytes.len() > 512 * 1024 * 1024
            || manifest["format"] != 1
            || manifest["checksum"].as_str()
                != Some(format!("{:x}", Sha256::digest(&bytes)).as_str())
        {
            return Err(AppError::new(
                "validation",
                "Backup checksum or format is invalid",
            ));
        }
        let source_conn =
            SqlConnection::open_with_flags(source, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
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
        let today = planner::date_at(at, planner::zone(&self.state.meta.calendar)?).to_string();
        let mut reply = Reply::default();
        match request {
            Request::Snapshot { date } => reply.snapshot = Some(self.snapshot(&date, at)?),
            Request::Execute {
                operation,
                expected,
                action,
            } => {
                self.execute_at(&operation, expected, action, at)?;
                reply.snapshot = Some(self.snapshot(&today, at)?);
            }
            Request::Preview {
                anchor,
                blocks,
                reason,
            } => reply.preview = Some(planner::preview(&self.state, anchor, &blocks, &reason)?),
            Request::Report { date } => {
                reply.report = Some(reports::report(&self.state, &date, at)?)
            }
            Request::LocalInstant { value } => {
                let datetime = chrono::NaiveDateTime::parse_from_str(&value, "%Y-%m-%dT%H:%M")
                    .map_err(|_| AppError::new("validation", "Invalid local date and time"))?;
                use chrono::TimeZone;
                let value = planner::zone(&self.state.meta.calendar)?
                    .from_local_datetime(&datetime)
                    .single()
                    .ok_or_else(|| {
                        AppError::new(
                            "validation",
                            "This local time is ambiguous or does not exist",
                        )
                    })?;
                reply.output = Some(value.timestamp_millis().to_string());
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
            Request::Ozt {
                connection_id,
                operation,
                allocation_ids,
            } => {
                reply.output = Some(crate::integration::operate(
                    self,
                    &connection_id,
                    &operation,
                    &allocation_ids,
                )?)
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
    let previous: HashMap<&str, &T> = old.iter().map(|x| (id(x), x)).collect();
    for row in new {
        if previous.get(id(row)).is_some_and(|x| *x == row) {
            continue;
        }
        tx.execute("INSERT INTO entities(id,kind,task_id,project_id,data) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET task_id=excluded.task_id,project_id=excluded.project_id,data=excluded.data",params![id(row),kind,task(row),project(row),serde_json::to_string(row)?])?;
    }
    Ok(())
}
