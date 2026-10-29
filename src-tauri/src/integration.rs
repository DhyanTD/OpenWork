use crate::{
    model::*,
    store::{private_directory, Store},
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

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
fn command(connection: &Connection, profile: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new(&connection.executable);
    cmd.args(["--json", "--no-input"])
        .args(args)
        .env_remove("OZT_CREDENTIAL_KEY")
        .env("OZT_DATA_DIR", profile)
        .env("OZT_BROKER_URL", &connection.broker)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd
}
fn run(connection: &Connection, profile: &Path, args: &[&str]) -> AppResult<String> {
    let mut child = command(connection, profile, args)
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
fn initialize(connection: &Connection, profile: &Path) -> AppResult<()> {
    let output = run(
        connection,
        profile,
        &[
            "init",
            "--portal",
            &connection.portal,
            "--project",
            &connection.project,
            "--timezone",
            "Asia/Kolkata",
        ],
    )?;
    let _: Value = serde_json::from_str(&output)?;
    verify(connection, profile)
}
fn verify(connection: &Connection, profile: &Path) -> AppResult<()> {
    let output = run(connection, profile, &["config", "get"])?;
    let config: Value = serde_json::from_str(&output)?;
    if config["portalId"].as_str() != Some(&connection.portal)
        || config["projectId"].as_str() != Some(&connection.project)
    {
        return Err(AppError::new(
            "integration_identity",
            "The isolated profile configuration changed. Review it before continuing.",
        ));
    }
    Ok(())
}
fn commit(store: &mut Store, old: Workspace, reason: &str) -> AppResult<()> {
    store.state.meta.version += 1;
    store.state.audit.push(Audit {
        id: id(),
        sequence: store.state.audit.len() as u64 + 1,
        at: now(),
        kind: "integration".into(),
        reason: reason.into(),
        before: String::new(),
        after: String::new(),
    });
    if let Err(e) = store.persist(&old, None) {
        store.state = old;
        return Err(e);
    }
    Ok(())
}
fn login(connection: &Connection, profile: &Path, guard: ProfileLock) -> AppResult<String> {
    let mut child = command(connection, profile, &["auth", "login"]).spawn()?;
    let stdout = child.stdout.take().unwrap();
    let profile = profile.to_owned();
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
fn queue(connection: &Connection, profile: &Path) -> AppResult<Vec<Queued>> {
    Ok(serde_json::from_str(&run(
        connection,
        profile,
        &["time", "list"],
    )?)?)
}
fn submit(
    store: &mut Store,
    connection: &Connection,
    profile: &Path,
    ids: &[String],
) -> AppResult<String> {
    if ids.is_empty() || ids.len() > 50 {
        return Err(AppError::new(
            "validation",
            "Select 1–50 reviewed allocations",
        ));
    }
    for allocation_id in ids {
        let index = store
            .state
            .allocations
            .iter()
            .position(|a| {
                a.id == *allocation_id && a.connection_id == connection.id && a.state == "ready"
            })
            .ok_or_else(|| {
                AppError::new(
                    "review_required",
                    "Only new, reviewed allocations can be handed off",
                )
            })?;
        let allocation = store.state.allocations[index].clone();
        let marker = format!("[WIT:{}:r1]", allocation.id);
        let matches: Vec<_> = queue(connection, profile)?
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
            let old = store.state.clone();
            store.state.allocations[index].local_id = Some(record.id.clone());
            store.state.allocations[index].state = "queued".into();
            commit(store, old, "Reconciled local handoff")?;
            continue;
        }
        let old = store.state.clone();
        store.state.allocations[index].state = "handing_off".into();
        commit(store, old, "Starting local OZT handoff")?;
        let notes = format!("--notes={} {}", allocation.notes, marker);
        let minutes = allocation.minutes.to_string();
        let general = format!("--general={}", allocation.target);
        let target = if allocation.general {
            general.as_str()
        } else {
            allocation.target.as_str()
        };
        let result = run(
            connection,
            profile,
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
        let records = queue(connection, profile);
        let matched = records.ok().and_then(|r| {
            let mut found = r.into_iter().filter(|q| q.notes.contains(&marker));
            let first = found.next();
            if found.next().is_some() {
                None
            } else {
                first
            }
        });
        let old = store.state.clone();
        if let Some(record) = matched {
            store.state.allocations[index].local_id = Some(record.id);
            store.state.allocations[index].state = "queued".into();
        } else {
            store.state.allocations[index].state = "uncertain".into();
            store.state.allocations[index].error =
                Some("Handoff outcome requires local queue reconciliation".into());
        }
        commit(store, old, "Completed OZT handoff check")?;
        if result.is_err() || store.state.allocations[index].state != "queued" {
            return Err(AppError::new(
                "submission_uncertain",
                "Local handoff needs review. It will not be repeated automatically.",
            ));
        }
    }
    let pending = queue(connection, profile)?;
    for record in pending.iter().filter(|q| q.state == "pending") {
        if !store.state.allocations.iter().any(|a| {
            ids.contains(&a.id) && a.local_id.as_deref() == Some(&record.id) && a.state == "queued"
        }) {
            return Err(AppError::new("review_required","This profile has a pending record outside the reviewed batch. Bulk sync is paused."));
        }
    }
    let old = store.state.clone();
    for a in store
        .state
        .allocations
        .iter_mut()
        .filter(|a| ids.contains(&a.id))
    {
        a.state = "submitting".into();
    }
    commit(store, old, "Starting reviewed remote sync")?;
    let sync = run(connection, profile, &["time", "sync"]);
    let result = queue(connection, profile);
    let old = store.state.clone();
    for a in store
        .state
        .allocations
        .iter_mut()
        .filter(|a| ids.contains(&a.id))
    {
        let remote = result
            .as_ref()
            .ok()
            .and_then(|rows| rows.iter().find(|q| Some(&q.id) == a.local_id.as_ref()));
        if let Some(remote) = remote
            .filter(|q| q.state == "submitted" && q.zoho_id.as_ref().is_some_and(|s| !s.is_empty()))
        {
            a.state = "submitted".into();
            a.zoho_id = remote.zoho_id.clone();
            a.error = None;
        } else {
            a.state = "uncertain".into();
            a.error =
                Some("Remote outcome needs manual reconciliation. Bulk retry is blocked.".into());
        }
    }
    commit(store, old, "Checked each remote submission result")?;
    if sync.is_err() {
        return Err(AppError::new(
            "submission_uncertain",
            "OZT sync did not complete cleanly. Check the allocation review states.",
        ));
    }
    Ok("Submission finished. Each allocation has its own confirmed or uncertain result.".into())
}
pub fn operate(
    store: &mut Store,
    connection_id: &str,
    operation: &str,
    ids: &[String],
) -> AppResult<String> {
    let connection = store
        .state
        .connections
        .iter()
        .find(|c| c.id == connection_id && !c.retired)
        .cloned()
        .ok_or_else(|| {
            AppError::new("integration_unavailable", "Choose an active OZT connection")
        })?;
    let profile = store
        .directory
        .join("integrations/ozt")
        .join(&connection.id);
    private_directory(&profile)?;
    if operation == "login_status" {
        return Ok(std::fs::read_to_string(profile.join("device-status.json"))
            .unwrap_or_else(|_| "No device login status yet".into()));
    }
    let guard = lock(&profile)?;
    if !profile.join("config.json").exists() {
        initialize(&connection, &profile)?;
    } else {
        verify(&connection, &profile)?;
    }
    match operation {
        "status" => run(&connection, &profile, &["auth", "status"]),
        "login" => login(&connection, &profile, guard),
        "tasks" => run(&connection, &profile, &["task", "list"]),
        "queue" => run(&connection, &profile, &["time", "list"]),
        "sync" => submit(store, &connection, &profile, ids),
        "logout" => run(&connection, &profile, &["auth", "logout"]),
        _ => Err(AppError::new("validation", "Unsupported OZT operation")),
    }
}
