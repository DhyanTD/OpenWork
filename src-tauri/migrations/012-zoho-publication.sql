BEGIN IMMEDIATE;
UPDATE entities
SET data = json_remove(
    CASE WHEN json_extract(data, '$.direct_zoho') IS NULL
        THEN json_set(data, '$.retired', json('true'))
        ELSE data
    END,
    '$.executable', '$.broker', '$.local_session'
)
WHERE kind = 'connection';
INSERT INTO schema_versions(version) VALUES(12);
COMMIT;
