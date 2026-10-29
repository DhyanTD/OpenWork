PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  task_id TEXT REFERENCES entities(id) DEFERRABLE INITIALLY DEFERRED,
  project_id TEXT REFERENCES entities(id) DEFERRABLE INITIALLY DEFERRED,
  data TEXT NOT NULL CHECK(json_valid(data))
);
CREATE INDEX IF NOT EXISTS entities_kind ON entities(kind);
CREATE INDEX IF NOT EXISTS entities_task ON entities(task_id);
CREATE UNIQUE INDEX IF NOT EXISTS single_open_segment ON entities((1)) WHERE kind='segment' AND json_extract(data,'$.end') IS NULL AND json_extract(data,'$.superseded')=0;
CREATE TABLE IF NOT EXISTS metadata (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, response TEXT NOT NULL CHECK(json_valid(response)));
CREATE TABLE IF NOT EXISTS schema_versions (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO schema_versions(version) VALUES(1);
