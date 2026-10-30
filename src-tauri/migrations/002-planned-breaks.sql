-- Planned break entities replace the legacy hidden calendar gap. Their data
-- and the calendar conversion are written in the same upgrade transaction.
INSERT INTO schema_versions(version) VALUES(2);
