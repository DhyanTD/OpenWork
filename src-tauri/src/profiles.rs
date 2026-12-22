use crate::{
    actions,
    model::*,
    store::{private_directory, Store},
    zoho::Session,
};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, RwLock, Weak},
};

const WORK: &str = "work";
const PERSONAL: &str = "personal";
const INDEX: &str = "profiles.json";

// A renderer keeps its original profile ID for its lifetime. A delayed request
// from a previous workspace must never run against the new one.
#[derive(serde::Deserialize)]
pub struct ScopedRequest {
    pub profile_id: Option<String>,
    #[serde(flatten)]
    pub request: Request,
}

struct Registry {
    list: ProfileList,
    // Preserve session-only Zoho sign-ins until exit without writing secrets.
    sessions: HashMap<String, Arc<Mutex<Session>>>,
}

pub struct ProfileHost {
    root: PathBuf,
    registry: RwLock<Registry>,
    store: Arc<Mutex<Store>>,
}

fn invalid_profile() -> AppError {
    AppError::new(
        "profile",
        "Profile unavailable. Reopen Open Work and try again.",
    )
}

fn load_profiles(root: &Path) -> AppResult<ProfileList> {
    let bytes = match std::fs::read(root.join(INDEX)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(ProfileList {
                active_id: WORK.into(),
                items: vec![
                    Profile {
                        id: WORK.into(),
                        name: "Work".into(),
                    },
                    Profile {
                        id: PERSONAL.into(),
                        name: "Personal".into(),
                    },
                ],
            })
        }
        Err(e) => return Err(e.into()),
    };
    let list: ProfileList = serde_json::from_slice(&bytes)?;
    let mut ids = HashSet::new();
    for item in &list.items {
        if !ids.insert(item.id.as_str())
            || (!matches!(item.id.as_str(), WORK | PERSONAL)
                && !uuid::Uuid::parse_str(&item.id).is_ok_and(|uuid| uuid.to_string() == item.id))
        {
            return Err(invalid_profile());
        }
    }
    if !ids.contains(WORK) || !ids.contains(PERSONAL) || !ids.contains(list.active_id.as_str()) {
        return Err(invalid_profile());
    }
    Ok(list)
}

fn save_profiles(root: &Path, list: &ProfileList) -> AppResult<()> {
    let mut file = tempfile::NamedTempFile::new_in(root)?;
    serde_json::to_writer(file.as_file_mut(), list)?;
    file.as_file().sync_all()?;
    file.persist(root.join(INDEX)).map_err(|e| e.error)?;
    Ok(())
}

fn open_profile(root: &Path, id: &str, new: bool) -> AppResult<Store> {
    // Work stays at the original path, including its backups and keyring ID.
    let directory = if id == WORK {
        root.to_owned()
    } else {
        let profiles = root.join("profiles");
        let path = profiles.join(id);
        if profiles.is_symlink() || path.is_symlink() {
            return Err(invalid_profile());
        }
        private_directory(&profiles)?;
        path
    };
    let database = directory.join("open-work.sqlite");
    if !new && !database.is_file() && !(id == PERSONAL && !directory.exists()) {
        return Err(AppError::new(
            "profile",
            "This profile’s database is missing.",
        ));
    }
    Store::open(&directory)
}

fn checked_name(list: &ProfileList, except: Option<&str>, name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
        return Err(AppError::new(
            "validation",
            "Enter a profile name of 1–40 characters.",
        ));
    }
    if list.items.iter().any(|item| {
        Some(item.id.as_str()) != except && item.name.to_lowercase() == name.to_lowercase()
    }) {
        return Err(AppError::new(
            "validation",
            "A profile with this name already exists.",
        ));
    }
    Ok(name.to_owned())
}

impl ProfileHost {
    pub fn open(root: &Path) -> AppResult<Self> {
        private_directory(root)?;
        let list = load_profiles(root)?;
        let store = open_profile(root, &list.active_id, !root.join(INDEX).try_exists()?)?;
        Ok(Self {
            root: root.into(),
            registry: RwLock::new(Registry {
                list,
                sessions: HashMap::new(),
            }),
            store: Arc::new(Mutex::new(store)),
        })
    }

    pub fn timer_store(&self) -> Weak<Mutex<Store>> {
        Arc::downgrade(&self.store)
    }

    pub fn dispatch(
        &self,
        input: ScopedRequest,
        run: impl FnOnce(Arc<Mutex<Store>>, Request) -> AppResult<Reply>,
    ) -> AppResult<Reply> {
        let scope = input.profile_id.as_deref().unwrap_or(WORK);
        match input.request {
            Request::Profiles { command } => {
                let profiles = if matches!(command, ProfileCommand::List) {
                    self.registry
                        .read()
                        .map_err(|_| invalid_profile())?
                        .list
                        .clone()
                } else {
                    self.change(scope, command)?
                };
                Ok(Reply {
                    profiles: Some(profiles),
                    ..Reply::default()
                })
            }
            request => {
                // Keep the read guard through the entire operation, including
                // native save dialogs and Zoho calls that release the DB lock.
                let registry = self.registry.read().map_err(|_| invalid_profile())?;
                if registry.list.active_id != scope {
                    return Err(invalid_profile());
                }
                run(self.store.clone(), request)
            }
        }
    }

    fn change(&self, scope: &str, command: ProfileCommand) -> AppResult<ProfileList> {
        let mut registry = self.registry.try_write().map_err(|_| {
            AppError::new(
                "busy",
                "Wait for the current operation to finish and try again.",
            )
        })?;
        let mut next = registry.list.clone();
        if scope != next.active_id {
            return Err(invalid_profile());
        }
        let creating = matches!(command, ProfileCommand::Create { .. });
        match command {
            ProfileCommand::Create { name } => {
                let name = checked_name(&next, None, &name)?;
                next.active_id = id();
                next.items.push(Profile {
                    id: next.active_id.clone(),
                    name,
                });
            }
            ProfileCommand::Rename { id, name } => {
                let name = checked_name(&next, Some(&id), &name)?;
                next.items
                    .iter_mut()
                    .find(|item| item.id == id)
                    .ok_or_else(invalid_profile)?
                    .name = name;
            }
            ProfileCommand::Switch { id } if next.items.iter().any(|item| item.id == id) => {
                next.active_id = id;
            }
            _ => return Err(invalid_profile()),
        }
        if next.active_id != scope {
            let mut store = self.store.lock().map_err(|_| invalid_profile())?;
            store.service_timers(now())?;
            if store.state.meta.recovery_required || actions::active(&store.state).is_some() {
                return Err(AppError::new(
                    "active",
                    "Pause or stop the timer before switching profiles.",
                ));
            }
            let mut target = open_profile(&self.root, &next.active_id, creating)?;
            save_profiles(&self.root, &next)?;
            registry
                .sessions
                .insert(scope.to_owned(), store.zoho.clone());
            if let Some(session) = registry.sessions.remove(&next.active_id) {
                target.zoho = session;
            }
            // Keep the same mutex so the one timer worker follows the switch.
            *store = target;
        } else {
            save_profiles(&self.root, &next)?;
        }
        registry.list = next.clone();
        Ok(next)
    }
}
