BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS task_images (
  task_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 3),
  name TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK(media_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 5242880),
  PRIMARY KEY (task_id, position)
);
INSERT INTO schema_versions(version) VALUES(13);
COMMIT;
