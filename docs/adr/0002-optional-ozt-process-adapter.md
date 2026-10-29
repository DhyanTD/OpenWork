---
status: accepted
---

# Integrate OZT through an optional isolated process adapter

The user confirmed that the first release will use the existing OZT executable optionally, with a separate login and tracker-owned profile, while colleagues can use the complete tracker without OZT. Keep provider-specific commands and export evidence behind a Rust integration interface rather than importing OZT's private services, sharing its normal queue, or bundling a mandatory Node runtime.

The inspected CLI cannot selectively sync pending records, remotely reconcile time logs, or enforce an external idempotency key. The adapter must inspect each result, retain durable handoff evidence, stop questionable retries, and sometimes retire a blocked profile after manual reconciliation. Unattended robust delivery would require a separately scoped direct connector or an OZT change; neither belongs to this approved integration boundary.

The complete plan was approved on 30 October 2026. Implementation must retain the conservative recovery rules described above.
