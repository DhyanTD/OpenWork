use crate::model::{AppError, AppResult, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct Profile {
    pub portal: String,
    pub project: String,
    pub session: String,
}

impl Profile {
    fn valid(&self) -> bool {
        [&self.portal, &self.project]
            .iter()
            .all(|id| !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_digit()))
            && self.session.len() == 64
            && self.session.bytes().all(|b| b.is_ascii_hexdigit())
    }
}

#[derive(Deserialize)]
pub(crate) struct Response {
    version: u8,
    profile: Option<Profile>,
    pub tasks: Option<Value>,
    pub zoho_id: Option<String>,
    pub error: Option<String>,
}

pub(crate) struct Endpoint {
    path: PathBuf,
    pub profile: Profile,
}

impl Endpoint {
    pub fn tasks(&self) -> AppResult<Response> {
        self.request(json!({"method": "tasks", "profile": self.profile}))
    }

    pub fn submit(&self, log: Value) -> AppResult<Response> {
        self.request(json!({"method": "submit", "profile": self.profile, "log": log}))
    }

    fn request(&self, payload: Value) -> AppResult<Response> {
        exchange(&self.path, &payload, 90)
    }
}

fn unavailable() -> AppError {
    AppError::new(
        "integration_unavailable",
        "Open OZT with an updated version, or run ozt app-server, then reconnect.",
    )
}

pub(crate) fn discover(connection: Option<&Connection>) -> AppResult<Endpoint> {
    let expected = connection.and_then(|c| {
        Some(Profile {
            portal: c.portal.clone(),
            project: c.project.clone(),
            session: c.local_session.clone()?,
        })
    });
    let mut found_other = false;
    let mut setup_required = false;
    for path in sockets()? {
        let Ok(reply) = exchange(&path, &json!({"method": "profile"}), 1) else {
            continue;
        };
        if reply.error.as_deref() == Some("setup_required") {
            setup_required = true;
            continue;
        }
        let Some(profile) = reply.profile.filter(Profile::valid) else {
            continue;
        };
        if expected
            .as_ref()
            .is_none_or(|expected| expected == &profile)
        {
            return Ok(Endpoint { path, profile });
        }
        found_other = true;
    }
    if found_other {
        return Err(AppError::new("integration_identity", "OZT is using a different sign-in or project. Select the original project in OZT or connect again."));
    }
    if setup_required {
        return Err(AppError::new(
            "auth_required",
            "Sign in and select a project in OZT, then try again.",
        ));
    }
    Err(unavailable())
}

#[cfg(unix)]
fn sockets() -> AppResult<Vec<PathBuf>> {
    use std::os::unix::fs::{FileTypeExt, MetadataExt};
    let runtime = std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::home_dir().map(|p| p.join(".cache")))
        .ok_or_else(unavailable)?;
    let directory = runtime.join("ozt-app");
    let metadata = std::fs::symlink_metadata(&directory).map_err(|_| unavailable())?;
    if !metadata.is_dir() || metadata.mode() & 0o077 != 0 {
        return Err(AppError::new(
            "integration_unavailable",
            "OZT's local service directory is not private.",
        ));
    }
    let mut sockets = std::fs::read_dir(&directory)
        .map_err(|_| unavailable())?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let path = entry.path();
            let socket = std::fs::symlink_metadata(&path).ok()?;
            (socket.file_type().is_socket()
                && socket.uid() == metadata.uid()
                && path.extension().is_some_and(|e| e == "sock"))
            .then_some((socket.modified().ok(), path))
        })
        .collect::<Vec<_>>();
    sockets.sort_unstable_by(|left, right| right.0.cmp(&left.0).then_with(|| left.1.cmp(&right.1)));
    Ok(sockets.into_iter().take(16).map(|(_, path)| path).collect())
}

#[cfg(unix)]
fn exchange(path: &std::path::Path, payload: &Value, seconds: u64) -> AppResult<Response> {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::os::unix::net::UnixStream;
    use std::time::Duration;
    let mut stream = UnixStream::connect(path).map_err(|_| unavailable())?;
    let timeout = Some(Duration::from_secs(seconds));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)?;
    writeln!(stream, "{payload}")?;
    let mut line = String::new();
    const LIMIT: u64 = 32 * 1024 * 1024;
    BufReader::new(stream)
        .take(LIMIT + 1)
        .read_line(&mut line)?;
    let invalid = || AppError::new("integration", "OZT returned an invalid service response.");
    if line.len() as u64 > LIMIT || !line.ends_with('\n') {
        return Err(invalid());
    }
    let response: Response = serde_json::from_str(&line).map_err(|_| invalid())?;
    if response.version != 1 {
        return Err(invalid());
    }
    Ok(response)
}

#[cfg(not(unix))]
fn sockets() -> AppResult<Vec<PathBuf>> {
    Err(AppError::new(
        "integration_unavailable",
        "Use an isolated OZT connection on this platform.",
    ))
}

#[cfg(not(unix))]
fn exchange(_: &std::path::Path, _: &Value, _: u64) -> AppResult<Response> {
    Err(unavailable())
}
