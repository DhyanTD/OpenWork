use crate::{
    local_ozt,
    model::*,
    store::{private_directory, Store},
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::HashSet,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

// Network/process I/O never holds the native database mutex.
pub trait Access {
    fn access<T>(&mut self, f: impl FnOnce(&mut Store) -> AppResult<T>) -> AppResult<T>;
}
impl Access for Store {
    fn access<T>(&mut self, f: impl FnOnce(&mut Store) -> AppResult<T>) -> AppResult<T> {
        f(self)
    }
}
pub struct Shared(pub Arc<Mutex<Store>>);
impl Access for Shared {
    fn access<T>(&mut self, f: impl FnOnce(&mut Store) -> AppResult<T>) -> AppResult<T> {
        let mut store = self
            .0
            .lock()
            .map_err(|_| AppError::new("persistence", "Database worker unavailable"))?;
        f(&mut store)
    }
}
struct ProfileLock(PathBuf);
impl Drop for ProfileLock {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}
fn lock(profile: &Path) -> AppResult<ProfileLock> {
    let path = profile.join("open-work.lock");
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| {
            AppError::new(
                "integration_busy",
                "This profile is busy or has an unresolved process lock",
            )
        })?;
    Ok(ProfileLock(path))
}
fn command(c: &Connection, p: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new(&c.executable);
    cmd.args(["--json", "--no-input"])
        .args(args)
        .env_remove("OZT_CREDENTIAL_KEY")
        .env("OZT_DATA_DIR", p)
        .env("OZT_BROKER_URL", &c.broker)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd
}
fn run(c: &Connection, p: &Path, args: &[&str]) -> AppResult<String> {
    let mut child = command(c, p, args)
        .spawn()
        .map_err(|e| AppError::new("integration_unavailable", format!("Cannot launch OZT: {e}")))?;
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let read = std::thread::spawn(move || {
        let mut data = vec![];
        stdout
            .take(32 * 1024 * 1024 + 1)
            .read_to_end(&mut data)
            .map(|_| data)
    });
    let err = std::thread::spawn(move || {
        let mut data = vec![];
        stderr.take(16 * 1024).read_to_end(&mut data).map(|_| data)
    });
    let deadline = Instant::now() + Duration::from_secs(120);
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() > deadline {
            child.kill()?;
            let _ = child.wait();
            return Err(AppError::new(
                "submission_uncertain",
                "OZT timed out. Reconcile before repeating a write.",
            ));
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    let bytes = read
        .join()
        .map_err(|_| AppError::new("integration", "OZT output reader failed"))??;
    let _ = err.join();
    if bytes.len() > 32 * 1024 * 1024 {
        return Err(AppError::new(
            "integration",
            "OZT output exceeded the limit",
        ));
    }
    let output = String::from_utf8(bytes)
        .map_err(|_| AppError::new("integration", "OZT output was not UTF-8"))?;
    if !status.success() {
        return Err(AppError::new(
            "integration",
            format!(
                "OZT exited with {}. Check the isolated profile authentication and configuration.",
                status.code().unwrap_or(1)
            ),
        ));
    }
    Ok(output)
}
fn initialize(c: &Connection, p: &Path) -> AppResult<()> {
    let version = run(c, p, &["--version"])?;
    if !version.trim().starts_with("0.1.") {
        return Err(AppError::new(
            "integration_version",
            "This OZT release has not been validated. Expected the 0.1 command contract.",
        ));
    }
    let help = run(c, p, &["time", "add", "--help"])?;
    if !help.contains("--duration") || !help.contains("--general") {
        return Err(AppError::new(
            "integration_version",
            "Required OZT time-add capabilities are missing",
        ));
    }
    let _: Value = serde_json::from_str(&run(
        c,
        p,
        &["init", "--portal", &c.portal, "--project", &c.project],
    )?)?;
    verify(c, p)
}
fn verify(c: &Connection, p: &Path) -> AppResult<()> {
    let config: Value = serde_json::from_str(&run(c, p, &["config", "get"])?)?;
    if config["portalId"].as_str() != Some(&c.portal)
        || config["projectId"].as_str() != Some(&c.project)
    {
        return Err(AppError::new(
            "integration_identity",
            "The isolated profile configuration changed. Review it before continuing.",
        ));
    }
    Ok(())
}
fn update<A: Access, T>(
    access: &mut A,
    reason: &str,
    f: impl FnOnce(&mut Workspace) -> AppResult<T>,
) -> AppResult<T> {
    access.access(|store| {
        let old = store.state.clone();
        let result = match f(&mut store.state) {
            Ok(result) => result,
            Err(e) => {
                store.state = old;
                return Err(e);
            }
        };
        store.state.meta.version += 1;
        store.state.audit.push(Arc::new(Audit {
            id: id(),
            sequence: store.state.audit.len() as u64 + 1,
            at: now(),
            kind: "integration".into(),
            reason: reason.into(),
            before: String::new(),
            after: String::new(),
        }));
        if let Err(e) = store.persist(&old, None) {
            store.state = old;
            return Err(e);
        }
        Ok(result)
    })
}
fn login(c: &Connection, p: &Path, guard: ProfileLock) -> AppResult<String> {
    let mut child = command(c, p, &["auth", "login"]).spawn()?;
    let stdout = child.stdout.take().unwrap();
    let profile = p.to_owned();
    std::thread::spawn(move || {
        let _guard = guard;
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        while reader.read_line(&mut line).unwrap_or(0) > 0 {
            if line.len() > 16_384 {
                let _ = child.kill();
                break;
            }
            if let Ok(value) = serde_json::from_str::<Value>(&line) {
                let safe = serde_json::json!({"verificationUrl":value.get("verificationUrlComplete").or(value.get("verificationUrl")),"userCode":value.get("userCode"),"authenticated":value.get("authenticated")});
                let _ = std::fs::write(profile.join("device-status.json"), safe.to_string());
            }
            line.clear();
        }
        let _ = child.wait();
    });
    Ok("Device login started. Check login status to get the verification URL and code.".into())
}
#[derive(Deserialize)]
struct Queued {
    id: String,
    state: String,
    #[serde(default)]
    notes: String,
    #[serde(rename = "zohoId")]
    zoho_id: Option<String>,
}
fn queue(c: &Connection, p: &Path) -> AppResult<Vec<Queued>> {
    Ok(serde_json::from_str(&run(c, p, &["time", "list"])?)?)
}
fn submit<A: Access>(
    access: &mut A,
    c: &Connection,
    p: &Path,
    ids: &[String],
) -> AppResult<String> {
    if ids.is_empty() || ids.len() > 50 {
        return Err(AppError::new(
            "validation",
            "Select 1–50 reviewed allocations",
        ));
    }
    for allocation_id in ids {
        let allocation = access.access(|s| {
            s.state
                .allocations
                .iter()
                .find(|a| a.id == *allocation_id && a.connection_id == c.id && a.state == "ready")
                .cloned()
                .ok_or_else(|| {
                    AppError::new(
                        "review_required",
                        "Only new, reviewed allocations can be handed off",
                    )
                })
        })?;
        let marker = format!("[WIT:{}:r1]", allocation.id);
        let matches: Vec<_> = queue(c, p)?
            .into_iter()
            .filter(|q| q.notes.contains(&marker))
            .collect();
        if matches.len() > 1 {
            return Err(AppError::new(
                "review_required",
                "Multiple OZT records match this allocation",
            ));
        }
        if let Some(record) = matches.first() {
            update(access, "Reconciled local handoff", |s| {
                let a = s
                    .allocations
                    .iter_mut()
                    .find(|a| a.id == allocation.id)
                    .unwrap();
                a.local_id = Some(record.id.clone());
                a.state = "queued".into();
                Ok(())
            })?;
            continue;
        }
        update(access, "Starting local OZT handoff", |s| {
            s.allocations
                .iter_mut()
                .find(|a| a.id == allocation.id)
                .unwrap()
                .state = "handing_off".into();
            Ok(())
        })?;
        let notes = format!("--notes={} {}", allocation.notes, marker);
        let minutes = allocation.minutes.to_string();
        let general = format!("--general={}", allocation.target);
        let target = if allocation.general {
            general.as_str()
        } else {
            allocation.target.as_str()
        };
        let result = run(
            c,
            p,
            &[
                "time",
                "add",
                target,
                "--duration",
                &minutes,
                "--date",
                &allocation.date,
                "--billing",
                &allocation.billing,
                &notes,
            ],
        );
        let matched = queue(c, p).ok().and_then(|r| {
            let mut found = r.into_iter().filter(|q| q.notes.contains(&marker));
            let first = found.next();
            if found.next().is_some() {
                None
            } else {
                first
            }
        });
        let queued = update(access, "Completed OZT handoff check", |s| {
            let a = s
                .allocations
                .iter_mut()
                .find(|a| a.id == allocation.id)
                .unwrap();
            if let Some(record) = matched {
                a.local_id = Some(record.id);
                a.state = "queued".into();
                Ok(true)
            } else {
                a.state = "uncertain".into();
                a.error = Some("Handoff outcome requires local queue reconciliation".into());
                Ok(false)
            }
        })?;
        if result.is_err() || !queued {
            return Err(AppError::new(
                "submission_uncertain",
                "Local handoff needs review. It will not be repeated automatically.",
            ));
        }
    }
    let pending = queue(c, p)?;
    let allowed = access.access(|s| {
        Ok(s.state
            .allocations
            .iter()
            .filter(|a| ids.contains(&a.id) && a.state == "queued")
            .filter_map(|a| a.local_id.clone())
            .collect::<Vec<_>>())
    })?;
    if pending
        .iter()
        .any(|q| q.state == "pending" && !allowed.contains(&q.id))
    {
        return Err(AppError::new(
            "review_required",
            "This profile has a pending record outside the reviewed batch. Bulk sync is paused.",
        ));
    }
    update(access, "Starting reviewed remote sync", |s| {
        for a in s.allocations.iter_mut().filter(|a| ids.contains(&a.id)) {
            a.state = "submitting".into();
        }
        Ok(())
    })?;
    let sync = run(c, p, &["time", "sync"]);
    let result = queue(c, p);
    update(access, "Checked each remote submission result", |s| {
        for a in s.allocations.iter_mut().filter(|a| ids.contains(&a.id)) {
            let remote = result
                .as_ref()
                .ok()
                .and_then(|rows| rows.iter().find(|q| Some(&q.id) == a.local_id.as_ref()));
            if let Some(remote) = remote.filter(|q| {
                q.state == "submitted" && q.zoho_id.as_ref().is_some_and(|s| !s.is_empty())
            }) {
                a.state = if a.error.is_some() {
                    "review_required"
                } else {
                    "submitted"
                }
                .into();
                a.zoho_id = remote.zoho_id.clone();
            } else {
                a.state = "uncertain".into();
                a.error = Some(
                    "Remote outcome needs manual reconciliation. Bulk retry is blocked.".into(),
                );
            }
        }
        Ok(())
    })?;
    if sync.is_err() {
        return Err(AppError::new(
            "submission_uncertain",
            "OZT sync did not complete cleanly. Check the allocation review states.",
        ));
    }
    Ok("Submission finished. Each allocation has its own confirmed or uncertain result.".into())
}
#[derive(Deserialize)]
struct OztTask {
    id: String,
    key: Option<String>,
    name: String,
    status: Option<OztTaskStatus>,
    project: Option<OztTaskProject>,
    due_date: Option<String>,
}

#[derive(Deserialize)]
struct OztTaskStatus {
    name: String,
}

#[derive(Deserialize)]
struct OztTaskProject {
    id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum OztTaskResponse {
    Rows(Vec<OztTask>),
    Wrapped { tasks: Vec<OztTask> },
}

fn list_tasks(connection: &Connection, profile: &Path) -> AppResult<ZohoTaskList> {
    let output = run(connection, profile, &["task", "list"]).map_err(|error| {
        if error.code == "integration_unavailable" {
            return error;
        }
        if error.code == "submission_uncertain" {
            return AppError::new("integration", "The Zoho task list timed out. Try again.");
        }
        let status = run(connection, profile, &["auth", "status"])
            .ok()
            .and_then(|output| serde_json::from_str::<Value>(&output).ok());
        if status.as_ref().and_then(|s| s["authenticated"].as_bool()) == Some(false) {
            AppError::new(
                "auth_required",
                "Sign in to Zoho in Integrations, then retry.",
            )
        } else {
            AppError::new(
                "integration",
                "Could not load Zoho tasks. Check the OZT connection in Integrations.",
            )
        }
    })?;
    verify(connection, profile)?;
    parse_tasks(
        connection,
        serde_json::from_str(&output).map_err(|_| invalid_task_list())?,
    )
}

fn invalid_task_list() -> AppError {
    AppError::new("integration", "OZT returned an invalid task list.")
}

fn parse_tasks(connection: &Connection, response: OztTaskResponse) -> AppResult<ZohoTaskList> {
    let rows = match response {
        OztTaskResponse::Rows(rows) | OztTaskResponse::Wrapped { tasks: rows } => rows,
    };
    let mut ids = HashSet::new();
    let mut tasks = Vec::new();
    let mut project_name = None;
    for row in rows {
        if row.id.is_empty()
            || !row.id.bytes().all(|c| c.is_ascii_digit())
            || text(&row.name, "Zoho task name").is_err()
        {
            return Err(invalid_task_list());
        }
        if let Some(project) = row.project {
            if project.id != connection.project {
                return Err(AppError::new(
                    "integration_identity",
                    "OZT returned a task from a different Zoho project.",
                ));
            }
            if project_name.is_none() && !project.name.trim().is_empty() {
                project_name = Some(project.name);
            }
        }
        if ids.insert(row.id.clone()) {
            tasks.push(ZohoTask {
                id: row.id,
                key: row.key.filter(|key| !key.trim().is_empty()),
                name: row.name,
                status: row.status.map(|status| status.name),
                due_date: row.due_date,
            });
        }
    }
    Ok(ZohoTaskList {
        tasks,
        project_name,
        fetched_at: now(),
    })
}

pub fn operate<A: Access>(
    access: &mut A,
    connection_id: &str,
    operation: &str,
    ids: &[String],
) -> AppResult<Reply> {
    let (c, dir) = access.access(|s| {
        let c = s
            .state
            .connections
            .iter()
            .find(|c| c.id == connection_id && !c.retired)
            .cloned()
            .ok_or_else(|| {
                AppError::new("integration_unavailable", "Choose an active OZT connection")
            })?;
        Ok((c, s.directory.clone()))
    })?;
    if c.local_session.is_some() {
        return operate_local(access, &c, operation, ids);
    }
    let profile = dir.join("integrations/ozt").join(&c.id);
    private_directory(&profile)?;
    if operation == "login_status" {
        return Ok(Reply {
            output: Some(
                std::fs::read_to_string(profile.join("device-status.json"))
                    .unwrap_or_else(|_| "No device login status yet".into()),
            ),
            ..Reply::default()
        });
    }
    let guard = lock(&profile)?;
    if !profile.join("config.json").exists() {
        initialize(&c, &profile)?;
    } else {
        verify(&c, &profile)?;
    }
    if operation == "tasks" {
        return Ok(Reply {
            zoho_tasks: Some(list_tasks(&c, &profile)?),
            ..Reply::default()
        });
    }
    let output = match operation {
        "status" => run(&c, &profile, &["auth", "status"]),
        "login" => login(&c, &profile, guard),
        "queue" => run(&c, &profile, &["time", "list"]),
        "sync" => submit(access, &c, &profile, ids),
        "logout" => run(&c, &profile, &["auth", "logout"]),
        _ => Err(AppError::new("validation", "Unsupported OZT operation")),
    }?;
    Ok(Reply {
        output: Some(output),
        ..Reply::default()
    })
}

pub fn connect_local<A: Access>(access: &mut A) -> AppResult<Reply> {
    let profile = local_ozt::discover(None)?.profile;
    update(access, "Connected existing OZT", |state| {
        if let Some(connection) = state.connections.iter_mut().find(|c| {
            c.local_session.as_ref() == Some(&profile.session)
                && c.portal == profile.portal
                && c.project == profile.project
        }) {
            connection.retired = false;
        } else {
            state.connections.push(Connection {
                id: id(),
                executable: String::new(),
                broker: String::new(),
                portal: profile.portal,
                project: profile.project,
                account: "Existing OZT sign-in".into(),
                retired: false,
                local_session: Some(profile.session),
            });
        }
        Ok(())
    })?;
    Ok(Reply {
        output: Some("Connected to OZT".into()),
        ..Reply::default()
    })
}

fn operate_local<A: Access>(
    access: &mut A,
    connection: &Connection,
    operation: &str,
    ids: &[String],
) -> AppResult<Reply> {
    let endpoint = local_ozt::discover(Some(connection))?;
    let mut reply = Reply::default();
    match operation {
        "tasks" => {
            let response = endpoint.tasks()?;
            let tasks = response.tasks.ok_or_else(|| {
                AppError::new(
                    "integration",
                    "OZT could not read this project. Check the sign-in and project in OZT.",
                )
            })?;
            reply.zoho_tasks = Some(parse_tasks(
                connection,
                serde_json::from_value(tasks).map_err(|_| invalid_task_list())?,
            )?);
        }
        "status" => reply.output = Some("Connected to the running OZT project".into()),
        "sync" => {
            submit_local(access, connection, &endpoint, ids)?;
            reply.output = Some("Reviewed time submitted to Zoho".into());
        }
        _ => {
            return Err(AppError::new(
                "validation",
                "Manage this sign-in and terminal queue in OZT.",
            ))
        }
    }
    Ok(reply)
}

fn submit_local<A: Access>(
    access: &mut A,
    connection: &Connection,
    endpoint: &local_ozt::Endpoint,
    ids: &[String],
) -> AppResult<()> {
    if ids.is_empty() || ids.len() > 50 || ids.iter().collect::<HashSet<_>>().len() != ids.len() {
        return Err(AppError::new(
            "validation",
            "Select 1–50 distinct reviewed allocations",
        ));
    }
    for allocation_id in ids {
        let allocation = update(access, "Starting reviewed OZT submission", |state| {
            if !state
                .connections
                .iter()
                .any(|c| c.id == connection.id && !c.retired)
            {
                return Err(AppError::new(
                    "integration_unavailable",
                    "This OZT connection was retired.",
                ));
            }
            let allocation = state
                .allocations
                .iter_mut()
                .find(|a| {
                    a.id == *allocation_id && a.connection_id == connection.id && a.state == "ready"
                })
                .ok_or_else(|| {
                    AppError::new("review_required", "Choose new, reviewed allocations.")
                })?;
            allocation.state = "submitting".into();
            allocation.error = None;
            Ok(allocation.clone())
        })?;
        let result = endpoint.submit(serde_json::json!({
            "target": allocation.target,
            "general": allocation.general,
            "date": allocation.date,
            "minutes": allocation.minutes,
            "billing": allocation.billing,
            "notes": format!("{} [WIT:{}:r1]", allocation.notes, allocation.id),
        }));
        finish_local_submission(access, &allocation.id, result)?;
    }
    Ok(())
}

fn finish_local_submission<A: Access>(
    access: &mut A,
    allocation_id: &str,
    result: AppResult<local_ozt::Response>,
) -> AppResult<()> {
    let not_sent = result
        .as_ref()
        .ok()
        .and_then(|r| r.error.as_deref())
        .is_some_and(|code| matches!(code, "setup_required" | "profile_changed"));
    let invalid_target =
        result.as_ref().ok().and_then(|r| r.error.as_deref()) == Some("target_unavailable");
    let remote_id = result
        .ok()
        .filter(|r| r.error.is_none())
        .and_then(|r| r.zoho_id)
        .filter(|value| !value.trim().is_empty() && value.len() <= 128);
    let confirmed = remote_id.is_some();
    let state = update(access, "Recorded Zoho submission result", |state| {
        let allocation = state
            .allocations
            .iter_mut()
            .find(|a| a.id == allocation_id)
            .ok_or_else(|| {
                AppError::new(
                    "review_required",
                    "The submission record is unavailable. Check Zoho before retrying.",
                )
            })?;
        let corrected = allocation.error.is_some();
        allocation.zoho_id = remote_id;
        allocation.state = if corrected || invalid_target {
            "review_required"
        } else if confirmed {
            "submitted"
        } else if not_sent {
            "ready"
        } else {
            "uncertain"
        }
        .into();
        if !corrected && !confirmed {
            allocation.error = Some(if not_sent {
                "OZT's sign-in or project changed before submission. Restore the connection and submit again."
            } else if invalid_target {
                "OZT could not verify this task in the selected project. No time was sent."
            } else {
                "Zoho did not confirm this submission. Check the remote log before retrying."
            }.into());
        }
        Ok(allocation.state.clone())
    })?;
    match state.as_str() {
        "submitted" => Ok(()),
        "ready" => Err(AppError::new(
            "integration_identity",
            "OZT's sign-in or project changed before submission.",
        )),
        _ if invalid_target => Err(AppError::new(
            "validation",
            "OZT could not verify the selected task. No time was sent.",
        )),
        _ => Err(AppError::new(
            "submission_uncertain",
            "Review the Zoho result before submitting any replacement.",
        )),
    }
}
