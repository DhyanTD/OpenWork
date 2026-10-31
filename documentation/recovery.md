# Backup and recovery

Use **Settings → Create a consistent backup**. Keep the generated `.sqlite` file and matching `.manifest.json` together. The snapshot uses SQLite's backup API, which includes committed data even while WAL is active. Keep backups private; work records are not encrypted. OZT profile credentials are excluded and need a separate login after recovery.

To restore, enter the absolute backup path in Settings and confirm. Open Work checks the manifest checksum, database integrity and supported schema before replacing local state. It saves the current workspace first. Restored time-log allocations enter reconciliation so a backup cannot silently cause repeat remote submission. A restored running timer requires gap review.

If startup refuses an unsupported schema, preserve the database and use a compatible app or known supported backup. Do not edit the schema-version record to force it open. Schema version 3 is shipped. Opening version 1 first migrates legacy lunch settings into visible breaks; version 2 then gains optional deadline timers with existing tasks kept in manual-stop mode. Modified/populated workspaces receive a consistent backup before upgrade. Versions 1 and 2 backups can be restored and upgraded. Older app builds reject schema 3; use the new app or recover from a matching pre-upgrade backup with its compatible build. Later schema changes require numbered migration code and upgrade fixtures.

Never copy just an active SQLite main file and assume it includes the WAL. Use the app backup operation. For manual file-level recovery, stop the app and preserve the whole data directory before making any changes.

For an uncertain OZT submission, inspect Zoho before choosing a reconciliation outcome. Keep local evidence. Do not remove an OZT lock while its process might be running, change a connection's portal, or edit the queue JSON to permit replay. A replacement profile is appropriate only after explicit reconciliation; the old evidence remains retained.

The pre-upgrade snapshot and matching manifest remain in the app's backup directory. Legacy baseline calendars are preserved to keep historical deadline-impact comparisons consistent; only the current hidden break window is replaced. No break plan automatically creates an actual break record.
