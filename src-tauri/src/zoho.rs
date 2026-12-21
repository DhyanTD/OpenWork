use crate::{
    actions::{prepare_allocation, ExportDraft},
    integration::{self, Access, Submission},
    model::*,
    store::hash,
};
use reqwest::{
    blocking::{Client, RequestBuilder, Response},
    redirect::Policy,
    Method, StatusCode, Url,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

#[derive(Default)]
pub(crate) struct Session {
    pending: Option<Pending>,
    credentials: Option<Credentials>,
    loaded: bool,
    access: Option<(String, Instant)>,
    projects: HashMap<String, (Instant, Vec<ZohoName>)>,
    vault: Option<keyring::Entry>,
}

struct Pending {
    broker: Url,
    login: ZohoLogin,
    next_poll: i64,
    remember: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceCode {
    attempt_id: uuid::Uuid,
    user_code: String,
    verification_url: String,
    verification_url_complete: Option<String>,
    interval_ms: u64,
    expires_in_ms: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CredentialFields {
    refresh_token: String,
    broker_credential: String,
    accounts_server: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginTokens {
    #[serde(flatten)]
    fields: CredentialFields,
    projects_api_origin: String,
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccessToken {
    access_token: String,
    expires_in: u64,
}

#[derive(Serialize, Deserialize)]
struct Credentials {
    account: ZohoAccount,
    broker: String,
    api: String,
    fields: CredentialFields,
}

fn err(code: &str, message: &str) -> AppError {
    AppError::new(code, message)
}

fn invalid_data() -> AppError {
    err("integration", "Zoho returned an unexpected response.")
}

fn auth_required() -> AppError {
    err("auth_required", "Sign in to Zoho in Integrations.")
}

fn keyring_error() -> AppError {
    err(
        "integration",
        "Open Work could not access the OS keyring. Unlock it or turn off Keep me signed in.",
    )
}

#[cfg(target_os = "linux")]
fn activate_keyring() {
    if let Ok(bus) = dbus::blocking::Connection::new_session() {
        let proxy = bus.with_proxy(
            "org.freedesktop.DBus",
            "/org/freedesktop/DBus",
            Duration::from_secs(3),
        );
        let _: Result<(u32,), _> = proxy.method_call(
            "org.freedesktop.DBus",
            "StartServiceByName",
            ("org.kde.secretservicecompat", 0u32),
        );
    }
}

#[cfg(not(target_os = "linux"))]
fn activate_keyring() {}

const KEYRING_SERVICE: &str = "io.dhyantd.openwork.zoho";

fn read_keyring(entry: &keyring::Entry) -> keyring::Result<Option<String>> {
    match entry.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error),
    }
}

#[cfg(target_os = "linux")]
fn default_wallet_missing() -> bool {
    let Ok(bus) = dbus::blocking::Connection::new_session() else {
        return false;
    };
    let proxy = bus.with_proxy(
        "org.freedesktop.secrets",
        "/org/freedesktop/secrets",
        Duration::from_secs(3),
    );
    let result: Result<(dbus::Path<'static>,), _> =
        proxy.method_call("org.freedesktop.Secret.Service", "ReadAlias", ("default",));
    result.is_ok_and(|(path,)| path == "/")
}

#[cfg(target_os = "linux")]
fn linux_vault(
    default: keyring::Entry,
    dedicated: keyring::Entry,
    missing_default: impl FnOnce() -> bool,
) -> AppResult<(keyring::Entry, Option<String>)> {
    if let Some(secret) = read_keyring(&dedicated).map_err(|_| keyring_error())? {
        return Ok((dedicated, Some(secret)));
    }
    match read_keyring(&default) {
        Ok(secret) => Ok((default, secret)),
        // The keyring library maps the missing default collection to NoStorageAccess.
        Err(keyring::Error::NoStorageAccess(_)) if missing_default() => Ok((dedicated, None)),
        Err(_) => Err(keyring_error()),
    }
}

fn platform_vault(directory: &Path) -> AppResult<(keyring::Entry, Option<String>)> {
    let user = hash(&directory.to_string_lossy());
    let default = keyring::Entry::new(KEYRING_SERVICE, &user).map_err(|_| keyring_error())?;
    #[cfg(target_os = "linux")]
    {
        let dedicated = keyring::Entry::new_with_target("Open Work", KEYRING_SERVICE, &user)
            .map_err(|_| keyring_error())?;
        linux_vault(default, dedicated, default_wallet_missing)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let credentials = read_keyring(&default).map_err(|_| keyring_error())?;
        Ok((default, credentials))
    }
}

fn is_test_fixture() -> bool {
    cfg!(debug_assertions) && std::env::var_os("OPEN_WORK_TEST_ZOHO").is_some()
}

fn loopback(url: &Url) -> bool {
    matches!(url.host_str(), Some("127.0.0.1" | "[::1]"))
}

fn origin(value: &str) -> Option<Url> {
    Url::parse(value.trim()).ok().filter(|url| {
        url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none()
    })
}

fn broker_origin(value: &str) -> AppResult<Url> {
    origin(value)
        .filter(|url| url.scheme() == "https" || (url.scheme() == "http" && loopback(url)))
        .ok_or_else(|| {
            err(
                "validation",
                "Enter a trusted HTTPS broker URL or a local http://127.0.0.1 URL.",
            )
        })
}

fn zoho_host(host: &str, prefix: &str) -> bool {
    host.strip_prefix(prefix).is_some_and(|domain| {
        matches!(
            domain,
            ".zoho.com"
                | ".zoho.eu"
                | ".zoho.in"
                | ".zoho.com.au"
                | ".zoho.jp"
                | ".zohocloud.ca"
                | ".zoho.sa"
                | ".zoho.uk"
        )
    })
}

fn zoho_origin(value: &str, prefix: &str) -> AppResult<Url> {
    origin(value)
        .filter(|url| {
            (url.scheme() == "https"
                && url.port().is_none()
                && url.host_str().is_some_and(|host| zoho_host(host, prefix)))
                || (is_test_fixture() && url.scheme() == "http" && loopback(url))
        })
        .ok_or_else(invalid_data)
}

fn verification_url(value: &str) -> AppResult<String> {
    Url::parse(value)
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.port().is_none()
                && url.username().is_empty()
                && url.password().is_none()
                && url
                    .host_str()
                    .is_some_and(|host| zoho_host(host, "accounts"))
        })
        .map(|url| url.to_string())
        .ok_or_else(invalid_data)
}

fn http() -> AppResult<&'static Client> {
    static HTTP: OnceLock<Option<Client>> = OnceLock::new();
    HTTP.get_or_init(|| {
        Client::builder()
            .redirect(Policy::none())
            .retry(reqwest::retry::never())
            .no_proxy()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(15))
            .build()
            .ok()
    })
    .as_ref()
    .ok_or_else(|| err("integration", "Could not start the Zoho HTTPS client."))
}

fn send(request: RequestBuilder) -> AppResult<Response> {
    request.send().map_err(|_| {
        err(
            "integration",
            "Could not reach Zoho or the sign-in broker. Check the connection.",
        )
    })
}

fn json_body<T: serde::de::DeserializeOwned>(response: Response) -> AppResult<T> {
    let mut bytes = Vec::new();
    response
        .take(8 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| invalid_data())?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err(invalid_data());
    }
    serde_json::from_slice(&bytes).map_err(|_| invalid_data())
}

fn read_success(response: Response) -> AppResult<Value> {
    match response.status() {
        StatusCode::UNAUTHORIZED => Err(auth_required()),
        StatusCode::FORBIDDEN => Err(err("integration", "Zoho denied access to this project.")),
        StatusCode::NOT_FOUND => Err(err(
            "zoho_missing",
            "Zoho could not find this project or task.",
        )),
        StatusCode::TOO_MANY_REQUESTS => Err(err(
            "integration",
            "Zoho is rate limiting requests. Try again shortly.",
        )),
        status if status.is_success() => json_body(response),
        _ => Err(err(
            "integration",
            "Zoho could not complete the request. Try again.",
        )),
    }
}

fn remote_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|byte| byte.is_ascii_digit())
}

fn value_id(value: &Value) -> Option<String> {
    value
        .as_str()
        .filter(|s| remote_id(s))
        .map(str::to_owned)
        .or_else(|| value.as_u64().map(|id| id.to_string()))
}

fn names(rows: &[Value], keys: &[&str]) -> AppResult<Vec<ZohoName>> {
    let mut seen = HashSet::new();
    let mut choices = Vec::new();
    for row in rows {
        let id = value_id(&row["id"]).ok_or_else(invalid_data)?;
        let name = keys
            .iter()
            .filter_map(|key| row[key].as_str())
            .find(|name| !name.trim().is_empty())
            .ok_or_else(invalid_data)?;
        if seen.insert(id.clone()) {
            choices.push(ZohoName {
                id,
                name: name.to_owned(),
            });
        }
    }
    choices.sort_by_key(|entry| entry.name.to_lowercase());
    Ok(choices)
}

fn body_rows<'a>(body: &'a Value, key: &str) -> AppResult<&'a Vec<Value>> {
    body.as_array()
        .or_else(|| body[key].as_array())
        .ok_or_else(invalid_data)
}

fn task_path(connection: &Connection) -> AppResult<String> {
    if !remote_id(&connection.portal) || !remote_id(&connection.project) {
        return Err(err("validation", "Choose a valid Zoho project."));
    }
    Ok(format!(
        "/api/v3/portal/{}/projects/{}",
        connection.portal, connection.project
    ))
}

impl Session {
    fn load(&mut self, directory: &Path) -> AppResult<()> {
        if !self.loaded {
            self.open_vault(directory)?;
        }
        Ok(())
    }

    fn open_vault(&mut self, directory: &Path) -> AppResult<()> {
        let (vault, stored) = if is_test_fixture() {
            (
                keyring::Entry::new_with_credential(Box::new(
                    keyring::mock::MockCredential::default(),
                )),
                None,
            )
        } else {
            platform_vault(directory)?
        };
        if !self.loaded {
            self.credentials = stored
                .map(|secret| serde_json::from_str(&secret).map_err(|_| keyring_error()))
                .transpose()?;
        }
        self.vault = Some(vault);
        self.loaded = true;
        Ok(())
    }

    fn vault(&self) -> AppResult<&keyring::Entry> {
        self.vault.as_ref().ok_or_else(keyring_error)
    }

    fn begin(&mut self, directory: &Path, broker: &str, remember: bool) -> AppResult<ZohoLogin> {
        let broker = broker_origin(broker)?;
        if remember && self.vault.is_none() && self.open_vault(directory).is_err() {
            activate_keyring();
            self.open_vault(directory)?;
        }
        if !remember
            && self
                .credentials
                .as_ref()
                .is_some_and(|c| !c.account.session_only)
        {
            return Err(err(
                "validation",
                "Sign out first to connect for this session only.",
            ));
        }
        let response = send(
            http()?.post(
                broker
                    .join("/v1/oauth/device/start")
                    .map_err(|_| invalid_data())?,
            ),
        )?;
        if !response.status().is_success() {
            return Err(err(
                "integration",
                "The broker could not start Zoho sign-in.",
            ));
        }
        let code: DeviceCode = json_body(response)?;
        let url = verification_url(
            code.verification_url_complete
                .as_deref()
                .unwrap_or(&code.verification_url),
        )?;
        let poll_ms = code.interval_ms.clamp(5_000, 60_000);
        let login = ZohoLogin {
            id: code.attempt_id.to_string(),
            code: code.user_code,
            url,
            poll_ms,
            expires_at: now() + code.expires_in_ms.clamp(10_000, 900_000) as i64,
        };
        self.pending = Some(Pending {
            broker,
            login: login.clone(),
            next_poll: now() + poll_ms as i64,
            remember,
        });
        Ok(login)
    }

    fn poll(&mut self, id: &str) -> AppResult<Reply> {
        let pending = self
            .pending
            .as_mut()
            .filter(|pending| pending.login.id == id)
            .ok_or_else(|| err("auth_required", "Start a new Zoho sign-in."))?;
        if pending.login.expires_at <= now() {
            self.pending = None;
            return Err(err(
                "auth_required",
                "The Zoho sign-in expired. Start again.",
            ));
        }
        if pending.next_poll > now() {
            return Ok(Reply {
                zoho_login: Some(pending.login.clone()),
                ..Reply::default()
            });
        }
        pending.next_poll = now() + pending.login.poll_ms as i64;
        let url = pending
            .broker
            .join(&format!("/v1/oauth/device/{id}"))
            .map_err(|_| invalid_data())?;
        let response = send(http()?.get(url))?;
        if response.status() == StatusCode::ACCEPTED {
            let hint: Value = json_body(response)?;
            if hint["error"] == "slow_down" {
                pending.login.poll_ms = (pending.login.poll_ms + 5_000).min(60_000);
                pending.next_poll = now() + pending.login.poll_ms as i64;
            }
            return Ok(Reply {
                zoho_login: Some(pending.login.clone()),
                ..Reply::default()
            });
        }
        if !response.status().is_success() {
            self.pending = None;
            return Err(err(
                "auth_required",
                "Zoho sign-in did not complete. Start again.",
            ));
        }
        let broker = pending.broker.to_string();
        let remember = pending.remember;
        self.pending = None;
        let tokens: LoginTokens = json_body(response)?;
        if tokens.fields.refresh_token.is_empty()
            || tokens.fields.broker_credential.is_empty()
            || tokens.access_token.is_empty()
        {
            return Err(invalid_data());
        }
        let accounts = zoho_origin(&tokens.fields.accounts_server, "accounts")?;
        let api = zoho_origin(&tokens.projects_api_origin, "projectsapi")?;
        let profile = read_success(send(
            http()?
                .get(
                    accounts
                        .join("/oauth/user/info")
                        .map_err(|_| invalid_data())?,
                )
                .header(
                    "Authorization",
                    format!("Zoho-oauthtoken {}", tokens.access_token),
                ),
        )?)?;
        let zuid = value_id(&profile["ZUID"]).ok_or_else(invalid_data)?;
        let account = ZohoAccount {
            session_only: !remember,
            id: hash(&format!(
                "{}:{zuid}",
                accounts.origin().ascii_serialization()
            )),
            name: profile["Display_Name"]
                .as_str()
                .or_else(|| profile["Email"].as_str())
                .filter(|name| !name.trim().is_empty())
                .unwrap_or("Zoho account")
                .into(),
        };
        let credentials = Credentials {
            account: account.clone(),
            broker,
            api: api.to_string(),
            fields: tokens.fields,
        };
        if remember {
            let serialized = serde_json::to_string(&credentials).map_err(|_| keyring_error())?;
            self.vault()?
                .set_password(&serialized)
                .map_err(|_| keyring_error())?;
        }
        self.credentials = Some(credentials);
        self.loaded = true;
        self.projects.clear();
        self.access = Some((tokens.access_token, token_expiry(tokens.expires_in)));
        Ok(Reply {
            zoho_account: Some(account),
            ..Reply::default()
        })
    }

    fn disconnect(&mut self, directory: &Path) -> AppResult<()> {
        self.load(directory)?;
        if self
            .credentials
            .as_ref()
            .is_some_and(|c| !c.account.session_only)
        {
            match self.vault()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(_) => return Err(keyring_error()),
            }
        }
        self.pending = None;
        self.credentials = None;
        self.loaded = true;
        self.access = None;
        self.projects.clear();
        Ok(())
    }

    fn account(&self) -> AppResult<&ZohoAccount> {
        self.credentials
            .as_ref()
            .map(|value| &value.account)
            .ok_or_else(auth_required)
    }

    fn token(&mut self) -> AppResult<&str> {
        let credentials = self.credentials.as_ref().ok_or_else(auth_required)?;
        if self
            .access
            .as_ref()
            .is_none_or(|(_, expiry)| *expiry <= Instant::now() + Duration::from_secs(30))
        {
            let broker = broker_origin(&credentials.broker)?;
            let response = send(
                http()?
                    .post(
                        broker
                            .join("/v1/oauth/refresh")
                            .map_err(|_| invalid_data())?,
                    )
                    .json(&credentials.fields),
            )?;
            if response.status() == StatusCode::UNAUTHORIZED {
                return Err(auth_required());
            }
            if !response.status().is_success() {
                return Err(err(
                    "integration",
                    "The Zoho broker could not renew your sign-in. Try again or reconnect.",
                ));
            }
            let token: AccessToken = json_body(response)?;
            if token.access_token.is_empty() {
                return Err(invalid_data());
            }
            self.access = Some((token.access_token, token_expiry(token.expires_in)));
        }
        Ok(&self.access.as_ref().unwrap().0)
    }

    fn request(
        &mut self,
        method: Method,
        path: &str,
        payload: Option<&Value>,
    ) -> AppResult<Response> {
        let credentials = self.credentials.as_ref().ok_or_else(auth_required)?;
        let url = zoho_origin(&credentials.api, "projectsapi")?
            .join(path)
            .map_err(|_| invalid_data())?;
        let token = self.token()?;
        let request = http()?.request(method, url);
        let request = match payload {
            Some(body) => request.json(body),
            None => request,
        };
        let response = send(request.bearer_auth(token))?;
        if response.status() == StatusCode::UNAUTHORIZED {
            self.access = None;
        }
        Ok(response)
    }

    fn get(&mut self, path: &str) -> AppResult<Value> {
        read_success(self.request(Method::GET, path, None)?)
    }

    fn pages(&mut self, path: &str, key: &str) -> AppResult<Vec<Value>> {
        let mut result = Vec::new();
        let separator = if path.contains('?') { '&' } else { '?' };
        for page in 1..=100 {
            let body = self.get(&format!("{path}{separator}page={page}&per_page=200"))?;
            let batch = body_rows(&body, key)?;
            result.extend(batch.iter().cloned());
            let next = &body["page_info"]["has_next_page"];
            if next == false || next == "false" || (next.is_null() && batch.len() < 200) {
                return Ok(result);
            }
            if batch.is_empty() {
                return Err(invalid_data());
            }
        }
        Err(err(
            "integration",
            "The Zoho list is too large to load completely.",
        ))
    }

    fn portals(&mut self) -> AppResult<Vec<ZohoName>> {
        let body = match self.get("/api/v3.1/portals") {
            Err(error) if error.code == "zoho_missing" => self.get("/api/v3/portals")?,
            result => result?,
        };
        names(
            body_rows(&body, "portals")?,
            &["portal_name", "name", "org_name", "company_name"],
        )
    }

    fn projects(&mut self, portal: &str) -> AppResult<Vec<ZohoName>> {
        if !remote_id(portal) {
            return Err(err("validation", "Choose a valid Zoho portal."));
        }
        if let Some((_, names)) = self
            .projects
            .get(portal)
            .filter(|(expiry, _)| *expiry > Instant::now())
        {
            return Ok(names.clone());
        }
        let rows = self.pages(&format!("/api/v3/portal/{portal}/projects"), "projects")?;
        let choices = names(&rows, &["name"])?;
        self.projects.insert(
            portal.into(),
            (Instant::now() + Duration::from_secs(30), choices.clone()),
        );
        Ok(choices)
    }

    fn verify_connection(&self, connection: &Connection) -> AppResult<()> {
        if connection.direct_zoho.as_ref().is_some_and(|direct| {
            self.account()
                .is_ok_and(|account| account.id == direct.account_id)
        }) {
            return Ok(());
        }
        Err(err(
            "auth_required",
            "Sign in with the Zoho account that owns this project connection.",
        ))
    }

    fn tasks(&mut self, connection: &Connection) -> AppResult<ZohoTaskList> {
        let rows = self.pages(&format!("{}/tasks", task_path(connection)?), "tasks")?;
        let mut list = integration::parse_zoho_tasks(connection, Value::Array(rows))?;
        if let Some(direct) = &connection.direct_zoho {
            list.project_name = Some(direct.project_name.clone());
        }
        Ok(list)
    }

    fn task_lists(
        &mut self,
        connection: &Connection,
        include_closed: bool,
    ) -> AppResult<Vec<ZohoName>> {
        let rows = self.pages(
            &format!("{}/tasklists", task_path(connection)?),
            "tasklists",
        )?;
        let available = rows
            .into_iter()
            .filter(|row| {
                include_closed
                    || (row["status"] != "archived"
                        && row["status"] != "closed"
                        && row["meta_info"]["is_completed"] != true)
            })
            .collect::<Vec<_>>();
        names(&available, &["name"])
    }

    fn verify_target(&mut self, path: &str, target: &str, project: &str) -> AppResult<bool> {
        if !remote_id(target) {
            return Ok(false);
        }
        let body = match self.get(&format!("{path}/tasks/{target}")) {
            Ok(body) => body,
            Err(error) if error.code == "zoho_missing" => return Ok(false),
            Err(error) => return Err(error),
        };
        let task = body
            .as_array()
            .or_else(|| body["tasks"].as_array())
            .and_then(|rows| rows.first())
            .unwrap_or(&body);
        Ok(value_id(&task["id"]).as_deref() == Some(target)
            && (task["project"].is_null()
                || value_id(&task["project"]["id"]).as_deref() == Some(project)))
    }

    fn submit(
        &mut self,
        connection: &Connection,
        path: &str,
        allocation: &Allocation,
    ) -> Submission {
        if !allocation.general {
            match self.verify_target(path, &allocation.target, &connection.project) {
                Ok(true) => {}
                Ok(false) => return Submission::InvalidTarget,
                Err(error) => return Submission::NotSent(error),
            }
        }
        let mut log = json!({
            "date": allocation.date,
            "hours": format!("{:02}:{:02}", allocation.minutes / 60, allocation.minutes % 60),
            "bill_status": allocation.billing,
            "notes": integration::reviewed_notes(allocation),
            "module": if allocation.general { json!({"type": "general"}) }
                      else { json!({"type": "task", "id": allocation.target}) },
        });
        if allocation.general {
            log["log_name"] = json!(allocation.target);
        }
        if let Err(error) = self.token() {
            return Submission::NotSent(error);
        }
        self.request(Method::POST, &format!("{path}/log"), Some(&log))
            .ok()
            .filter(|response| matches!(response.status(), StatusCode::OK | StatusCode::CREATED))
            .and_then(|response| json_body(response).ok())
            .and_then(|body| receipt(&body))
            .map_or(Submission::Uncertain, Submission::Confirmed)
    }
}

fn token_expiry(seconds: u64) -> Instant {
    Instant::now() + Duration::from_secs(seconds.min(86_400))
}

fn receipt(body: &Value) -> Option<String> {
    if !body["error"].is_null() || !body["errors"].is_null() {
        return None;
    }
    value_id(&body["id"])
        .or_else(|| value_id(&body[0]["id"]))
        .or_else(|| value_id(&body["time_logs"][0]["id"]))
        .or_else(|| value_id(&body["time_logs"][0]["log_details"][0]["id"]))
        .or_else(|| value_id(&body["timelogs"]["tasklogs"][0]["id"]))
        .or_else(|| value_id(&body["timelogs"]["generallogs"][0]["id"]))
}
