# Optional OZT connection

The tracker is fully usable without OZT, Node at runtime, a Zoho account, a broker or Redis. Connecting OZT requires an already-installed executable with the inspected 0.1 command contract and Node 22+ available to that executable.

Create a connection in Integrations with the absolute executable path, trusted HTTPS broker, numeric portal/project IDs and a user-confirmed account label. OZT's CLI cannot list portals/projects or prove the account identity through `auth status`; look up IDs in its TUI/Zoho. Each connection gets `integrations/ozt/<connection-uuid>/` under Open Work's app-data directory. This directory is independent of the normal TUI profile and is excluded from backups.

Use Device login, then Show login URL/status. Copy the verification URL to your browser and complete Zoho's authorization. Secrets stay in OZT's profile; Open Work does not decrypt or copy them. Read project tasks to import a remote ID mapping into a local project. The imported due date is reference metadata, not a new local commitment.

Prepare an allocation from reviewed closed work. The engine splits source portions at their recorded local midnight, rounds the group once and prevents reuse of the same source coverage. Review target, date, billing and shareable notes. A separate submit action creates remote logs. Planned hours, displaced-task delay and context-switch forecasts do not produce logs.

Every approved payload is saved before enqueue. Local queue IDs and an export marker provide reconciliation evidence. Exit zero is insufficient; submitted state plus a Zoho log ID is required. A failed/ambiguous result becomes uncertain and cannot be automatically replayed. The native adapter releases the database lock during external process/network I/O, so capture remains available.

The unchanged OZT CLI syncs all pending entries and has no selective submission, queue editing, remote log lookup or server-enforced external key. An unexpected pending entry blocks bulk sync. Inspect Zoho manually before recording a user reconciliation. If you confirm absence, retain that evidence; retire the blocked profile and use a replacement profile for corrected unsubmitted work. Never directly edit OZT's JSON queue to bypass a block.

Existing-profile portal/project changes and stale process locks need review. Do not remove locks while a process may still run. Losing a submit process creates uncertainty, not permission to send again. This adapter does not promise exactly-once remote delivery.

Automated tests use only a fake executable in temporary directories. Live broker/device-flow and tenant submission acceptance remain pending until the user supplies a low-risk connection and approves a test batch.
