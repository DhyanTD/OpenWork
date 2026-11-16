# Backup and recovery

Use **Settings → Create a consistent backup**. Keep the generated `.sqlite` file and matching `.manifest.json` together. The snapshot uses SQLite's backup API, which includes committed data even while WAL is active. Keep backups private; work records are not encrypted. OZT profile credentials are excluded and need a separate login after recovery.

To restore, enter the absolute backup path in Settings and confirm. Open Work checks the manifest checksum, database integrity and supported schema before replacing local state. It saves the current workspace first. Restored time-log allocations enter reconciliation so a backup cannot silently cause repeat remote submission. A restored running timer requires gap review.

If startup refuses an unsupported schema, preserve the database and use a compatible app or known supported backup. Do not edit the schema-version record to force it open. Schema version 5 is shipped. Earlier upgrades expose legacy lunch breaks, preserve timer choices, and add planned starts and lifecycle dates. Schema 5 adds auto-start permission while keeping it disabled for existing tasks. Original commitments, actual records and saved reports are retained. Modified/populated workspaces receive a consistent backup before upgrade. Versions 1–4 backups can be restored and upgraded. Older builds reject schema 5; use the new app or recover from a matching pre-upgrade backup with its compatible build. Later schema changes require numbered migrations and upgrade fixtures.

Never copy just an active SQLite main file and assume it includes the WAL. Use the app backup operation. For manual file-level recovery, stop the app and preserve the whole data directory before making any changes.

For an uncertain OZT submission, inspect Zoho before choosing a reconciliation outcome. Keep local evidence. Do not remove an OZT lock while its process might be running, change a connection's portal, or edit the queue JSON to permit replay. A replacement profile is appropriate only after explicit reconciliation; the old evidence remains retained.

The pre-upgrade snapshot and matching manifest remain in the app's backup directory. Legacy baseline calendars are preserved to keep historical deadline-impact comparisons consistent; only the current hidden break window is replaced. No break plan automatically creates an actual break record.

Schema 5 adds explicit auto-start permission, disabled for every existing task during upgrade. Existing manual/auto-stop task types and recorded history are preserved. Backups from schemas 1–4 can be restored and upgraded; earlier app builds cannot open schema 5. A restored or reopened pending start whose time has passed is skipped, never backfilled. Future starts remain armed; an active restored timer still requires gap review before further automatic tracking.
