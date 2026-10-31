-- Task JSON gains an opt-in timer mode; missing modes deserialize as manual.
-- Version 3 prevents older apps silently discarding the selected timer policy.
INSERT INTO schema_versions(version) VALUES(3);
