# Local tracking engine

Rust owns all state transitions. The native Tauri command and development-only stdio entry point call the same `Store`; neither React nor the browser development server executes SQL or schedules work independently.

SQLite stores typed records by aggregate in an `entities` table, indexed by kind and task, with deferred task/project foreign keys. Metadata stores calendar, accepted plan, baseline and resume stack. This implements the approved domain records without one SQL table per Rust DTO. A transaction persists changed records, audit history and the operation receipt together; rejected writes restore the previous in-memory state. WAL and FULL synchronous commits are enabled. The bundled SQLite version is shown in Settings.

Closed intervals use half-open boundaries. Work corrections supersede records and re-evaluate credited task work after the latest estimate checkpoint. Immutable journal rows use shared references internally so capturing work does not copy their text. Persistence compares stable row positions before falling back to an identity map. The forecast calculated during a transition is reused in its response. Day snapshots include that date’s effective segments and the latest 200 audit/impact entries; the complete journal remains in SQLite and JSON export.

The native app uses one mutex-protected SQLite connection on blocking workers. It never shares a live database with browser development, which uses `.dev-data/`.

Current verification: 27 core scenario tests, seven planned-break/migration scenarios, three isolated fake-OZT tests and generated-contract validation pass. These cover the 55-minute interruption/recovery example, nested interruption resume, receipts/stale versions, overlap correction, estimate checkpoints, weekend capacity, DST ambiguity, restart gap review, backup integrity and CSV formula escaping. This is not yet acceptance of every item in the implementation plan. OZT has not been run against a real account.

Work database and exported notes are not encrypted. Backup snapshots use SQLite's backup API with a matching checksum manifest; OZT profile files are excluded. Restored submission allocations require reconciliation.

Calendar capacity and accepted reservations retain millisecond precision internally. Converting each reservation fragment to whole seconds before validation could reject a live preview around a break or introduce a spurious extra second; a regression covers the preview/apply round trip.

Repeated identical Start requests retain the existing active session and its original start time, without adding an audit or impact checkpoint. This applies across distinct operation IDs; receipt replay and intentional activity switches retain their existing behavior.

Explicit task scheduling is a read-only `schedule_task` request: Rust validates the requested future start, allocates current remaining effort across free working windows, retains other manual/pinned reservations and returns the ordinary versioned plan preview. No deadline or actual-time record changes. The existing audited `apply_plan` transaction persists the reservations after review. Apply uses the preview version, so a concurrent write cannot silently replace the reviewed inputs.


Schema 2 stores planned breaks as typed entities. The version 1 migration creates a checksum-backed SQLite snapshot before a single transaction converts the accepted legacy lunch setting into future movable records and clears the hidden gap. The baseline calendar and actual/audit records are preserved. Restoring a version 1 snapshot upgrades the destination without modifying the source backup. Upgrade rollback and restoration are covered by isolated tests.

`preview_timeline` evaluates a break or task reservation edit without writing. Flexible breaks resolve after overlapping work, while fixed-time breaks reserve capacity and may split future unpinned work. `apply_timeline` recomputes the versioned proposal at its reviewed anchor, validates selected deadline extensions, and atomically records plan/break/estimate/deadline changes and impact/audit history. Reservation changes do not alter actual intervals. Effort revisions checkpoint the current remaining estimate to avoid crediting already-recorded work twice. Undo restores the relevant plan, breaks and tasks only if no newer workspace revision would be overwritten.
