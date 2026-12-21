use crate::model::{AppError, AppResult, TaskImage};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, Transaction};

const MAX_IMAGES: usize = 4;
pub(crate) const MAX_BYTES: usize = 5 * 1024 * 1024;

pub(crate) struct StoredImage {
    name: String,
    media_type: String,
    data: Vec<u8>,
}

pub(crate) fn decode(images: Vec<TaskImage>) -> AppResult<Vec<StoredImage>> {
    if images.len() > MAX_IMAGES {
        return Err(AppError::new(
            "validation",
            "Attach up to 4 images per task.",
        ));
    }
    images
        .into_iter()
        .map(|image| {
            let bad_image =
                || AppError::new("validation", "Choose a valid PNG, JPEG, WebP or GIF image.");
            if image.name.trim().is_empty() || image.name.len() > 1024 {
                return Err(AppError::new("validation", "Use a shorter image name."));
            }
            if image.data.len() > MAX_BYTES.div_ceil(3) * 4 {
                return Err(AppError::new("validation", "Each image can be up to 5 MB."));
            }
            let data = STANDARD.decode(&image.data).map_err(|_| bad_image())?;
            if data.len() > MAX_BYTES {
                return Err(AppError::new("validation", "Each image can be up to 5 MB."));
            }
            let valid_type = match image.media_type.as_str() {
                "image/png" => data.starts_with(b"\x89PNG\r\n\x1a\n"),
                "image/jpeg" => data.starts_with(b"\xff\xd8\xff"),
                "image/webp" => data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP"),
                "image/gif" => data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a"),
                _ => false,
            };
            if !valid_type {
                return Err(bad_image());
            }
            Ok(StoredImage {
                name: image.name,
                media_type: image.media_type,
                data,
            })
        })
        .collect()
}

pub(crate) fn read(conn: &Connection, task_id: &str) -> AppResult<Vec<TaskImage>> {
    let mut stmt = conn.prepare_cached(
        "SELECT name, media_type, data FROM task_images WHERE task_id=?1 ORDER BY position",
    )?;
    let rows = stmt.query_map([task_id], |row| {
        let bytes: Vec<u8> = row.get(2)?;
        Ok(TaskImage {
            name: row.get(0)?,
            media_type: row.get(1)?,
            data: STANDARD.encode(bytes),
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn replace(tx: &Transaction, task_id: &str, images: &[StoredImage]) -> AppResult<()> {
    tx.execute("DELETE FROM task_images WHERE task_id=?1", [task_id])?;
    let mut insert = tx.prepare_cached(
        "INSERT INTO task_images(task_id, position, name, media_type, data) VALUES(?1,?2,?3,?4,?5)",
    )?;
    for (position, image) in images.iter().enumerate() {
        insert.execute(params![
            task_id,
            position as i64,
            image.name,
            image.media_type,
            image.data
        ])?;
    }
    Ok(())
}
