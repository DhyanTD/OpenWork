use crate::{model::*, store::Store};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

#[tauri::command]
async fn dispatch(
    request: Request,
    store: tauri::State<'_, Arc<Mutex<Store>>>,
) -> Result<Reply, String> {
    let store = store.inner().clone();
    Ok(tauri::async_runtime::spawn_blocking(move || match request {
        Request::Ozt {
            connection_id,
            operation,
            allocation_ids,
        } => match crate::integration::operate(
            &mut crate::integration::Shared(store),
            &connection_id,
            &operation,
            &allocation_ids,
        ) {
            Ok(output) => Reply {
                output: Some(output),
                ..Reply::default()
            },
            Err(error) => Reply {
                error: Some(error),
                ..Reply::default()
            },
        },
        other => match store.lock() {
            Ok(mut store) => store.handle(other),
            Err(_) => Reply {
                error: Some(AppError::new(
                    "persistence",
                    "The database worker is unavailable",
                )),
                ..Reply::default()
            },
        },
    })
    .await
    .unwrap_or_else(|_| Reply {
        error: Some(AppError::new("persistence", "The database worker stopped")),
        ..Reply::default()
    }))
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
                if args.iter().any(|a| a == "--quick-interrupt") {
                    let _ = window.emit("quick-interrupt", ());
                }
            }
        }))
        .setup(|app| {
            let path = app.path().app_data_dir()?;
            let store = Store::open(&path).map_err(|e| std::io::Error::other(e.message))?;
            let store = Arc::new(Mutex::new(store));
            app.manage(store.clone());
            let worker = Arc::downgrade(&store);
            let handle = app.handle().clone();
            crate::timer::spawn_worker(worker, move |outcome| match outcome {
                Ok(()) => {
                    let _ = handle.emit("timer-state-changed", ());
                }
                Err(error) => {
                    let _ = handle.emit("timer-error", error);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![dispatch])
        .run(tauri::generate_context!())
        .expect("Open Work could not start");
}
