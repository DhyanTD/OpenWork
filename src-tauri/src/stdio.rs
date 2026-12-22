use open_work::{model::*, profiles::ProfileHost};
use std::io::{self, BufRead, Write};
fn main() {
    let path = std::env::args()
        .nth(1)
        .expect("An explicit data directory is required");
    let host =
        ProfileHost::open(std::path::Path::new(&path)).expect("Cannot open the local database");
    for line in io::stdin().lock().lines() {
        let result = line
            .map_err(AppError::from)
            .and_then(|s| serde_json::from_str(&s).map_err(AppError::from))
            .and_then(|r| {
                host.dispatch(r, |store, request| {
                    let mut store = store
                        .lock()
                        .map_err(|_| AppError::new("persistence", "Database worker unavailable"))?;
                    Ok(store.handle(request))
                })
            });
        let reply = result.unwrap_or_else(|e| Reply {
            error: Some(e),
            ..Reply::default()
        });
        println!("{}", serde_json::to_string(&reply).unwrap());
        let _ = io::stdout().flush();
    }
}
