---
status: accepted
---

# Keep actual history separate from the schedule

The tracker must explain why commitments changed without rewriting what happened. Use a local SQLite application model with append-only revisions/audit records, and a Rust planner that produces versioned previews before accepted plan changes; this avoids the complexity of a general event-sourcing system while retaining an inspectable history.

Original commitments, latest agreed deadlines and forecast finishes are separate concepts. Mutable current records support ordinary queries; corrections, undo, calendar changes and report snapshots retain prior evidence. SQLite is authoritative, React state is a view, and optional Zoho synchronization never determines whether local work can be saved.

The user has confirmed preview-and-apply rescheduling. The complete plan was approved on 30 October 2026. A local audit is not tamper-proof evidence against the owner of the database.
