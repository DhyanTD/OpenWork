use crate::{model::now, store::Store};
use std::sync::{Mutex, Weak};

// One worker owns timer checks even when renderer timers are throttled/hidden.
pub fn spawn_worker(
    store: Weak<Mutex<Store>>,
    changed: impl Fn(Result<(), String>) + Send + 'static,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut last_error = None;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            let Some(store) = store.upgrade() else {
                break;
            };
            let outcome = store
                .lock()
                .map_err(|_| "The timer worker is unavailable".to_string())
                .and_then(|mut store| store.service_timers(now()).map_err(|e| e.message));
            match outcome {
                Ok(updated) => {
                    last_error = None;
                    if updated {
                        changed(Ok(()));
                    }
                }
                Err(error) => {
                    if last_error.as_ref() != Some(&error) {
                        changed(Err(error.clone()));
                    }
                    last_error = Some(error);
                }
            }
        }
    })
}
