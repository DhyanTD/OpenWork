use crate::{model::*, store::Store};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
async fn dispatch(
    request: Request,
    window: WebviewWindow,
    store: tauri::State<'_, Arc<Mutex<Store>>>,
) -> Result<Reply, String> {
    let store = store.inner().clone();
    Ok(tauri::async_runtime::spawn_blocking(move || match request {
        Request::ExportReport {
            date,
            file,
            project_id,
        } => save_report(&window, &store, date, file, project_id).unwrap_or_else(|error| Reply {
            error: Some(error),
            ..Reply::default()
        }),
        Request::Zoho { command } => {
            crate::zoho::dispatch(&mut crate::integration::Shared(store), command).unwrap_or_else(
                |error| Reply {
                    error: Some(error),
                    ..Reply::default()
                },
            )
        }
        Request::Integration {
            connection_id,
            operation,
            allocation_ids,
        } => crate::integration::operate(
            &mut crate::integration::Shared(store),
            &connection_id,
            &operation,
            &allocation_ids,
        )
        .unwrap_or_else(|error| Reply {
            error: Some(error),
            ..Reply::default()
        }),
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

fn save_report(
    window: &WebviewWindow,
    store: &Mutex<Store>,
    date: String,
    file: ReportFile,
    project_id: Option<String>,
) -> AppResult<Reply> {
    let filename = {
        let store = store
            .lock()
            .map_err(|_| AppError::new("persistence", "The database worker is unavailable"))?;
        let project = crate::reports::resolve_project(&store.state, project_id.as_deref())?;
        file.filename(&date, project)?
    };
    let extension = file.extension();
    let (title, filter) = match file {
        ReportFile::Excel { .. } => ("Save Excel report", "Excel workbook"),
        ReportFile::Markdown { .. } => ("Save Markdown report", "Markdown document"),
    };
    let Some(selection) = window
        .dialog()
        .file()
        .set_title(title)
        .set_parent(window)
        .add_filter(filter, &[extension])
        .set_file_name(filename)
        .blocking_save_file()
    else {
        return Ok(Reply::default());
    };
    let destination = selection
        .into_path()
        .map_err(|_| AppError::new("filesystem", "Choose a local file for the report"))?;
    let mut reply = store
        .lock()
        .map_err(|_| AppError::new("persistence", "The database worker is unavailable"))?
        .handle(Request::ExportReport {
            date,
            file,
            project_id,
        });
    if let Some(download) = reply.report_download.take() {
        let path = crate::reports::save_file(destination, extension, &download.bytes)?;
        reply.artifact = Some(path.to_string_lossy().into());
    }
    Ok(reply)
}

#[tauri::command]
async fn read_clipboard_image(window: WebviewWindow) -> Result<Option<TaskImage>, String> {
    #[cfg(target_os = "linux")]
    {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let Some(display) = gtk::gdk::Display::default() else {
                    let _ = tx.send(Err("The desktop clipboard is unavailable.".into()));
                    return;
                };
                let clipboard =
                    gtk::Clipboard::for_display(&display, &gtk::gdk::SELECTION_CLIPBOARD);
                clipboard.request_image(move |_, image| {
                    let bytes = image
                        .map(|image| image.save_to_bufferv("png", &[]))
                        .transpose()
                        .map_err(|_| "Could not read the clipboard image.".to_owned());
                    let _ = tx.send(bytes);
                });
            })
            .map_err(|_| "The desktop clipboard is unavailable.".to_owned())?;
        let bytes = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(5))
        })
        .await
        .map_err(|_| "The desktop clipboard is unavailable.".to_owned())?
        .map_err(|_| "Could not read the clipboard. Try copying the image again.".to_owned())??;
        let Some(bytes) = bytes else {
            return Ok(None);
        };
        if bytes.len() > crate::task_images::MAX_BYTES {
            return Err("Each image can be up to 5 MB.".into());
        }
        Ok(Some(TaskImage {
            name: "Pasted image.png".into(),
            media_type: "image/png".into(),
            data: STANDARD.encode(bytes),
        }))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        Ok(None)
    }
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
        .plugin(tauri_plugin_dialog::init())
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
        .invoke_handler(tauri::generate_handler![dispatch, read_clipboard_image])
        .run(tauri::generate_context!())
        .expect("Open Work could not start");
}
