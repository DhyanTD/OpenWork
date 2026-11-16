# Open Work

Read `IMPLEMENTATION-PLAN.md`, `GLOSSARY.md` and `documentation/acceptance.md` before changing behavior. This is an initial implementation, not a fully qualified release. Keep acceptance gaps explicit.

- Work in this repository only. Do not modify the separate OpenZohoConnect repository or its normal data/profile/timer/queue. Automated integration tests must use fixtures and private temporary directories.
- Rust owns scheduling, accounting, validation, persistence and process execution. React uses generated DTOs in `src/contracts.ts`; regenerate with `pnpm core:test`, not manual edits.
- Preserve original commitments, superseded actual records, signed impacts, audit history and saved report snapshots. Plans alone never create actual work; explicit auto-start permission can start a live timer at a reservation while the app runs. Never backfill missed starts or replace another active activity. Resolve overlaps and unexplained timer gaps explicitly.
- SQLite schema/migrations are owned by the implementation agent under the approved plan. The current schema is version 6; earlier upgrades expose legacy lunch windows and preserve timer choices. Version 4 adds planned starts and lifecycle dates; version 5 adds one-shot auto-start permission, disabled for existing tasks. Version 6 adds optional project working hours and captures inherited baseline calendars without moving accepted work. Populated/modified workspaces receive a consistent backup before upgrade. Introduce numbered migrations and upgrade tests for later changes. Preserve unsupported databases.
- External submission is separate from local capture. Never infer remote success from exit zero or replay an uncertain POST. OZT is optional and uses a separate immutable-portal profile.
- Keep secrets and real client fixtures out of source, logs and reports. The renderer must not gain arbitrary SQL, shell or filesystem access. The loopback bridge is development-only.
- Use `pnpm verify`, and run relevant workflow/fixture checks for behavior changes. The volume budget is an explicit release-mode ignored test; do not change its fixture to make it pass. Record actual native/live checks separately from browser/fixture evidence.
- Make coherent commits as requested by the user. Do not push or create a remote unless asked.
