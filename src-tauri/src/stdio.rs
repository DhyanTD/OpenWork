use open_work::{model::*, store::Store};
use std::io::{self, BufRead, Write};
fn main() {
    let path = std::env::args()
        .nth(1)
        .expect("An explicit data directory is required");
    let mut store =
        Store::open(std::path::Path::new(&path)).expect("Cannot open the local database");
    for line in io::stdin().lock().lines() {
        let result = line
            .map_err(AppError::from)
            .and_then(|s| serde_json::from_str::<Request>(&s).map_err(AppError::from))
            .map(|r| store.handle(r));
        let reply = result.unwrap_or_else(|e| Reply {
            error: Some(e),
            ..Reply::default()
        });
        println!("{}", serde_json::to_string(&reply).unwrap());
        let _ = io::stdout().flush();
    }
}
