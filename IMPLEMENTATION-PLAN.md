# Work interruption tracker implementation plan

Status: approved by Dhyan on 30 October 2026. Implementation started under the product name Open Work. Commits were explicitly authorized in a follow-up request; keep them in coherent, reviewable stages.

Prepared on 29 October 2026. Proposed project directory: `/home/dhyan/Documents/Github/dhyan/hobby/open-work/`. This is a descriptive working name, not a settled product brand. Plan documents currently live in the Codex outputs directory, outside OZT and outside the proposed project.

Read [OZT-INSPECTION.md](OZT-INSPECTION.md) for source evidence, [GLOSSARY.md](GLOSSARY.md) for domain language, and [the architecture decision](docs/adr/0001-local-history-and-scheduling.md) plus [the integration decision](docs/adr/0002-optional-ozt-process-adapter.md) for tradeoffs.

## 1. Outcome and agreed scope

Build a desktop app that answers: What did I plan, what actually happened, what displaced my work, when can I now finish, and what should I report to my manager?

The app must work without a network connection, OZT, Zoho, or an account. It must let the user capture junior support, debugging help, client calls and urgent hotfixes while preserving evidence of their effect on planned commitments. Optional Zoho time logging exports actual work already recorded in the tracker.

Confirmed in the design interview:

| Decision | Agreed result |
| --- | --- |
| First-release integration | Optional existing OZT executable; independent Zoho connector deferred |
| Rescheduling | Preview changes and explicitly apply them; preserve original commitments and actual work |
| Release platforms | CachyOS with Hyprland initially; Windows and macOS deferred |
| OZT isolation | Tracker-owned OZT profile and separate login; normal TUI stays separate |
| New database ownership | Implementation agent may create schema and migrations after plan agreement |

The product details below form the approved specification. Implementation progress and test evidence belong in documentation/acceptance.md; this document is not evidence that a requirement already passes.

Approved follow-up: save a chosen planned start with automatic reservation enabled by default; preserve other accepted reservations and keep actual timers manual. Earlier unfinished tasks belong in dated Unsettled groups. Sidebar task menus support status/priority edits, confirmed deletion and explicit Settle, which marks completed and moves to Settled. Preserve recorded work and reports through these actions. Unsettled and Settled share the existing collapsible project/date/section layout.

Subsequent approved follow-up: new tasks default to **Auto-start timer** enabled and **Auto-stop at deadline**, with an explicit future Due by required. Existing task choices remain unchanged. Automatic scheduling and permission to start a live timer remain separate. An armed start follows the accepted reservation, waits for any current activity, records from the actual start instant and is consumed once. Startup, clock gaps and expired reservations/deadlines skip missed starts rather than inventing past work. A manual start consumes the pending start; stopping does not rearm it. Explicitly rescheduling or disabling/re-enabling auto-start can arm another start. No background launch of a fully quit app is included.

Approved task-editor follow-up: place Remaining effort beside Due by and link their draft values in both directions. A new task proposes Due by as Start at plus remaining minutes; editing Due by changes those minutes, and changing Start at recomputes Due by. If the start has passed or scheduling is off, use the next whole minute as the remaining-work reference. Use elapsed time in the selected timezone; calendar availability and forecast finish remain separate. Reject negative intervals and ambiguous/nonexistent local times. Opening an existing task preserves its saved values until a timing field is edited; saving explicitly commits both displayed values with the existing reason/audit/history protections. Cancelling writes neither. Standard tasks may still clear their optional deadline.

Approved timing follow-up, 17 November 2026: new tasks default to **Auto-stop at planned finish**. Keep manual stop and stop at agreed deadline as explicit alternatives; preserve existing task choices. Planned-finish timers follow the last accepted reservation, including break rescheduling, and never use a speculative forecast as their cutoff. Task duration resizing updates remaining effort to match future accepted work by default, with a reservation-only alternative in review. Moving work or adding breaks leaves effort unchanged. Deadlines change only through explicit confirmation. Actuals contain elapsed recorded work only. Starting a planned break explicitly pauses the current activity and records a break; finishing it can resume the previous activity without backfilling gaps. Schema 7 protects the new timer choice from older binaries and backs up populated workspaces before upgrade.

### First-release capabilities

- Local projects and tasks with priorities, original/remaining estimates, optional deadlines, and explicit completion.
- A durable activity timer; quick interruption capture; manual/backdated entry; nested interruptions; optional recorded recovery time.
- Day and week timelines with drag, resize, split, move, keyboard controls, and working-calendar-aware rescheduling previews.
- Original commitment, current agreed deadline, baseline forecast, and current forecast shown separately.
- Auditable corrections, estimate changes, deadline changes, schedule revisions, and interruption evidence.
- A local daily manager report with totals, concrete causes, affected tasks, revised forecasts, and unresolved records.
- Portable backup/restore, JSON export, CSV export, and Markdown report export.
- Optional OZT task import and reviewed time-log submission, with conservative uncertainty handling and a manual-export fallback.
- A packaged CachyOS/Hyprland application and installation/recovery documentation.

### Explicitly deferred

Windows/macOS release qualification, mobile apps, shared team workspaces, cloud sync, automatic manager messaging, calendar-provider integration, task dependency graphs/critical-path planning, employee surveillance, screenshots, application/window tracking, AI-generated causal claims, automatic overtime, editing Zoho deadlines/statuses/tasks, and remote time-log update/delete. Do not add these to complete v1.

## 2. Everyday workflows

### Plan and start work

1. Create local projects, for example Product A, Product B, and Client support.
2. Set an editable work calendar. Offer Monday-Friday, 09:00-18:00 with a 13:00-14:00 break as an onboarding example, never as an accepted schedule without review. Suggest the detected IANA timezone; show Asia/Kolkata when appropriate and let the user change it.
3. Create tasks with a likely remaining estimate, optional low/high estimates, priority, and optional deadline. Save the first accepted plan as a baseline.
4. Start work from a task or general activity. The app records the start locally before showing it as running.

### Capture an interruption

1. Open Quick interrupt using an in-app control or optional Hyprland binding.
2. The first action atomically closes the previous segment and starts a provisional interruption segment. A short title is sufficient to save; category, requester alias, project/task, estimated duration, urgency, and resume note can be completed later.
3. Record the displaced activity, actual activity performed, and a default category such as junior support or client hotfix. Requester identity is optional.
4. Show a live forecast for the interruption's estimated duration. This preview does not move accepted planned blocks.
5. Finish, choose whether to resume the prior activity, switch elsewhere, or take a break. Optionally record recovery time as its own segment. Never add a fixed context-switch penalty automatically.
6. Present a schedule proposal with affected tasks and deadlines. Apply or dismiss it. Dismissal leaves a visible conflict between the accepted plan and the current forecast; it does not erase the interruption.

Capture must take at most two actions when an activity is already selected. Notes can be filled in later. If an interruption starts with no active task, record it without inventing a displaced task.

### Recover after an unrecorded interruption

Add a backdated interruption with start/end or an explicitly marked approximate interval, reason, and displaced activity. Resolve overlaps in the same transaction by splitting/superseding the old records. Show the before-and-after history. Do not count both records or silently subtract time.

### End the day

Review incomplete metadata, running timers, unallocated intervals, estimates that reached zero before completion, and uncertain sync attempts. Generate a report for a selected local work date. Preview/redact it, then copy or save it. The app does not send it to a manager.

## 3. Architecture and stack

Use Tauri 2, a Vite React/TypeScript frontend, a Rust application/domain layer, and a local SQLite database. Lock tested dependency versions and record the toolchain versions at implementation start; do not upgrade to Tauri 3 because it appears in current search results.

```mermaid
flowchart TD
  UI[React timeline, capture, reports] --> IPC[Typed Tauri commands]
  IPC --> APP[Rust application services]
  APP --> DOMAIN[Timer, estimates, planner, impact accounting]
  APP --> DB[(SQLite records and audit history)]
  APP --> FILES[Reports and portable backups]
  APP --> PROVIDER[Optional integration interface]
  PROVIDER --> OZT[Installed OZT process, isolated profile]
  OZT --> BROKER[Existing OAuth broker]
  OZT --> ZOHO[Zoho Projects]
```

| Concern | Implementation choice |
| --- | --- |
| Desktop | Tauri 2, Rust stable, single-instance behavior, desktop identifier independent of OZT |
| UI | React, strict TypeScript, Vite, ordinary CSS and accessible component primitives |
| UI state | TanStack Query for durable-state queries/invalidation; local React state for forms and gesture previews; no second authoritative store |
| Timeline | Custom CSS/SVG day/week grid using Pointer Events, explicit resize handles, pointer capture and keyboard alternatives; disable native file-drop handling on this planning region |
| Domain | Pure Rust functions for interval arithmetic, estimates, scheduling and impact; one authoritative planner shared by preview and commit |
| Persistence | `rusqlite` with bundled SQLite and backup support; one serialized database worker so DB work does not block the UI/runtime thread |
| Time | UTC integer instants and seconds; IANA timezone conversion using maintained Rust time-zone support such as `chrono` + `chrono-tz` |
| Contracts | Concrete Rust/Serde request/response DTOs and generated TypeScript bindings such as `ts-rs`; typed tagged errors |
| Tests | Rust unit/property/integration tests; Vitest and React Testing Library; browser interaction tests; native Tauri acceptance tests |
| Integration | Rust process adapter, argument arrays, dedicated profiles; no mandatory Node sidecar |

All writes go through Rust commands. React cannot execute SQL, spawn arbitrary processes, or write arbitrary filesystem paths. Avoid adding the Tauri SQL or shell plugin to the renderer simply for convenience. Tauri documents [Rust command invocation](https://v2.tauri.app/develop/calling-rust/) and [window/plugin capabilities](https://v2.tauri.app/security/capabilities/); these do not replace validation inside custom Rust commands.

Suggested future repository layout:

```text
src/
  app/                     application shell, query setup, error handling
  features/
    tasks/ capture/ timeline/ interruptions/ reports/ integrations/ settings/
  components/              reusable accessible controls
  contracts/               generated IPC types
src-tauri/
  src/
    commands/              thin validated IPC handlers
    application/           transactions and use cases
    domain/                entities, interval math, planner, impact
    persistence/           repositories, schema, backup/restore
    integrations/          provider interface, OZT process adapter
    platform/              single instance, lifecycle, quick capture
  migrations/
  capabilities/
tests/                     browser/native scenarios and synthetic fixtures
documentation/             feature summaries and operational guides
docs/adr/
GLOSSARY.md
```

There is no server process for local tracking. Cold start, capture, planning, reporting, backup and restore must work with network access blocked. Browser preview can use a mock IPC adapter for UI development, but it is not evidence that native persistence works.

## 4. Domain and persistence contract

Separate mutable current records from append-only revision/audit records. Use transactional application tables plus explicit history, not a general event-sourcing framework. The audit history must explain prior facts, while normal reads remain simple.

| Record | Required contents |
| --- | --- |
| Project | UUID, name, color, archived state; optional external binding |
| Task | UUID, project, title, status, priority/order, original estimate, current remaining estimate, version, optional original/agreed deadline and completed instant |
| Estimate revision | Task, before/after low/likely/high remaining seconds, reason, author, effective/recorded instants |
| Deadline revision | Task, old/new agreed deadline, reason, optional approver/reference, effective/recorded instants; never overwrite original commitment |
| Activity | Category and optional task/project; general activities permitted; billing defaults are explicit |
| Work segment | Activity, UTC start/end, recorded timezone, source, confirmed/approximate/review status, revision lineage, optional interruption |
| Active activity | Singleton slot referring to the open segment, last durable heartbeat, process-session identity |
| Interruption | Stable incident ID, displaced activity/task, performed activity, parent interruption, reason, optional requester alias/urgency, estimate, status and resume note |
| Calendar version | IANA zone, weekly working windows, breaks, holidays/exceptions, effective date; prior versions retained |
| Plan revision/block | Revision ID, task/activity, start/end, allocated effort, pinned state, reason, parent revision, preview input version |
| Baseline | Snapshot of accepted plan, task estimates, commitments, calendar and reference forecasts |
| Forecast/impact entry | Task, before/after finish and lateness, signed working/wall displacement, cause references, planner/calendar versions and input hash |
| Audit entry | Monotonic sequence, actor/device, operation ID, aggregate ID/version, event kind, effective/recorded instants, before/after payload and reason |
| Command receipt | Unique operation UUID, request hash, committed response and commit sequence; replay the same result only for the same request |
| Report snapshot | Date, zone, cutoff, source revision IDs, computed totals, edited/redacted text, report revision |
| Integration connection | Provider, profile ID/path, immutable account label/portal, selected project context, compatible binary/version, enabled state; no copied tokens |
| External binding/cache | Local task/project mapping to string Zoho IDs and provider/account/portal/project tuple; fetched-at time and stale/partial flags |
| Export allocation | Source segment revision portions, provider target/date/billing, raw seconds, reviewed integer minutes, rounding residual and unique export ID |
| Submission/attempt | Immutable payload hash, allocation revision, OZT local ID, Zoho ID, state, timestamps, attempt metadata, sanitized errors, reconciliation decision |

### Persistence invariants

- All IDs, including Zoho IDs, are strings. Do not round large remote IDs through JavaScript numbers.
- Store actual durations in integer seconds, and instants with sufficient precision to close/open segments at the same boundary. Use half-open intervals `[start, end)`.
- At most one active activity and one open work segment exist. Closed confirmed segments cannot overlap for the same person. Breaks participate in overlap validation even though they are not productive work.
- Interruption envelopes may nest; only exclusive work segments contribute time. Summing parent and child envelopes is forbidden.
- A write, its audit record, and any dependent estimate update commit together. Failure commits none of them. Reject stale aggregate versions and refresh the UI.
- Original commitments/estimates and prior revisions survive edits. Corrections supersede records; undo creates a compensating revision. Do not delete history as an undo implementation.
- Interval corrections re-evaluate task effort, reports and export allocations. Submitted time is never silently mutated or resubmitted.
- Rapid switches with no measurable elapsed work may create audit transitions without a positive-duration closed segment; they never receive an artificial minute of work credit.
- Local records never require a remote ID. Missing OZT cannot prevent creating a task, closing a timer or opening a report.
- Add foreign keys, positive-duration checks, singleton/uniqueness constraints, and indexes on segment date range, task/project, audit sequence, export ID and external mapping tuple.

Use SQLite foreign keys, WAL, a busy timeout, and `synchronous=FULL` for acknowledged durable writes. Use a supported bundled SQLite containing the WAL-reset fix, for example 3.51.3 or later, and assert the actual linked version in release diagnostics. SQLite documents the fix and its [WAL constraints](https://sqlite.org/wal.html). Keep the live database on local storage, not a network share or a synchronizing cloud folder.

At implementation time, the agent owns the new repository's schema/bootstrap and forward migrations as agreed. Re-read all applicable guidance first and report any later conflicting policy. Test fresh creation and upgrades from every released schema. Back up before upgrade; on failure preserve the original DB and show recovery instructions. Never rebuild or reset a real database to make a migration pass.

### Audit limits

The audit is an accountable history inside this personal app. It is not proof against a person who can edit the database and all local backups. Do not market it as tamper-proof evidence. Keep private notes separate from shareable summaries, and support redaction in reports without changing source records.

## 5. Timer, interruption and recovery rules

Timer states are idle, task/general activity running, interruption running, recovery running, break running, and recovery review required. The active segment plus durable state determines elapsed work; a React interval merely updates the display.

- Start/stop/switch use one Rust transaction and a single captured boundary instant. `Interrupt(A, B)` closes A and opens B atomically.
- Nested interruption B -> C pauses B. Ending C offers B, A, another activity, or idle; the stored resume chain never runs two timers.
- Record provisional metadata immediately. Missing reason/project can be completed later and is visible in the review queue.
- Track wall-clock instants and process monotonic time to detect clock jumps. Persist a low-frequency heartbeat, for example every 15 seconds, not a database write every displayed second.
- Clean window close offers continue in background or stop. A confirmed quit records its boundary. Closing a window must not silently quit a running timer if the user chose background tracking.
- On crash/restart, suspend/resume, or a large clock discrepancy, preserve the last heartbeat and put the ambiguous interval in review. Offer continue-through-gap, stop at a selected instant, or split into work/break/unallocated. Do not automatically classify overnight downtime as work.
- Linux sleep/lock notifications may assist detection, but a heartbeat discontinuity and restart review remain the fallback. Do not promise compositor-wide idle detection.
- Manual corrections require a reason and preserve original start/end and record time. Approximate entries are marked approximate in reports.
- No work is exported while its interval, identity, overlap, or billing is unresolved.

Task-linked confirmed work normally reduces that task's remaining likely estimate by its confirmed seconds, clamped at zero. Set a review flag when effort is exhausted while the task remains open; never auto-complete it. Work on another support task reduces that task's estimate, not the displaced task's. General support and recovery do not reduce the displaced task's remaining effort.

Implement estimate accounting as a latest explicit estimate checkpoint plus subsequent credited segment revisions. Backdated corrections recompute credited work by effective time. An estimate entered at 14:00 means remaining work at that instant, so earlier work must not be subtracted a second time. Low/high estimates, when present, follow the same checkpoint rule and maintain `0 <= low <= likely <= high`.

## 6. Scheduling and timeline contract

### Timeline interaction

Show project/task rows against a shared single-person calendar. Multiple project rows do not imply parallel capacity. Visually distinguish accepted planned blocks, confirmed actual segments, provisional/approximate actual segments, interruption activity, baseline outlines, deadlines, and forecast finish.

Provide day/week views, a today control, zoom, task filtering, and an always-visible active activity. Start with a configurable 5-minute gesture snap. Snapping never rounds stored actual time. Use text/icons in addition to color.

Dragging a future planned block preserves its effort allocation and proposes a new start. Resizing changes the proposed block's allocation. The review panel shows whether to keep the task's remaining estimate or explicitly revise it by the same delta; default to allocation-only. Show underallocated/overallocated effort. The planner uses the remaining estimate for completion, so reserving more space alone must not pretend the task needs more work.

Support splitting a task across calendar windows and explicit reorder. Pinning means the planner cannot move that reservation. A pinned work reservation is not a second estimate; consume its allocated effort once when planning that task. Fixed meetings/breaks occupy capacity without consuming another task's effort.

Dropping on an actual segment does not alter it. A separate correction form handles historical changes and requires a reason. An accepted deadline marker cannot be dragged into a new commitment without a distinct deadline-change action and audit entry.

For every gesture, show affected blocks, forecast changes, due-date conflicts, estimate changes if selected, and the cause. Escape cancels, Apply commits, Undo compensates. Provide equivalent start/end/duration fields and keyboard move/resize controls so dragging is optional.

### Deterministic planner

Planner inputs are a versioned calendar, evaluation instant, ordered open tasks, remaining estimates, earliest starts, pinned reservations, accepted planned placements, fixed events and proposed changes. The same Rust implementation computes preview and commit.

1. Freeze completed actual intervals and historical plan revisions. Work strictly on remaining future capacity.
2. Expand working windows in the selected IANA timezone and subtract breaks, holidays, fixed events, known active/proposed interruption occupancy and pinned reservations.
3. Respect valid user placements and consume their effort first. Allocate residual effort in stable user-defined work order, with priority/deadline as optional initial sorting suggestions and UUID as final tie-breaker. Never silently reprioritize all projects during reflow.
4. Split tasks at unavailable windows; never add unapproved evening/weekend capacity. Account for a task's pinned allocation only once.
5. Calculate likely forecast; if low/high estimates exist, calculate optimistic/pessimistic scenarios with the same rules. These are scenarios, not calibrated probabilities.
6. Report unschedulable work, contradictory pins, insufficient work windows, and a configurable 90-day forecast horizon as explicit conflicts. Do not produce a confident finish for an infeasible task.
7. Return proposed blocks, input hash/version, per-task forecasts, conflicts and change details. On Apply, revalidate versions and save the complete revision and audit in one transaction. A stale preview must be recomputed.

Live forecasts can change as a timer runs. Accepted plan positions change only on Apply. The UI must make the distinction clear, including overdue blocks still visible after a dismissed proposal.

Examples of edge cases to implement include DST transitions, midnight crossings, a one-hour interruption in an already empty hour, a pinned meeting, Friday work overflowing to Monday, an unestimated task, an overdue task, and no remaining workdays. For ambiguous repeated local times, require an offset choice; reject nonexistent local times rather than silently moving them.

## 7. Deadline impact accounting

Keep interruption handling time, productive work, forecast movement and deadline lateness separate. A 45-minute support call can consume slack without making a deadline late. An interruption can affect several tasks, but that does not multiply the person's actual support hours.

For each committed forecast checkpoint `i`, persist task finish `F_i`, task commitment, inputs, and cause references. Measure working-time displacement using the baseline's saved measurement calendar `W`, so calendar changes do not silently change the unit of previous entries.

```text
delta_work_i = W(F_i) - W(F_previous)
delta_wall_i = F_i - F_previous
total_work_shift = sum(delta_work_i) = W(F_current) - W(F_baseline)
lateness_wall = max(0, F_current - agreed_deadline)
lateness_work = max(0, W(F_current) - W(agreed_deadline))
```

Display working and elapsed displacement with units. For a weekend shift, these intentionally differ. Preserve signed improvements as negative deltas; do not clamp each change to zero. Unknown forecasts stay unknown and require a new comparison checkpoint before arithmetic resumes.

Each forecast change has one primary reason and optional evidence links: interruption, recorded recovery, estimate/scope revision, reprioritization, calendar change, deadline revision, manual scheduling, ordinary progress, or unresolved/unclassified change. A forecast checkpoint records the modeled change, not a scientifically proven counterfactual cause. Label manual attribution accordingly. If a result cannot be reconciled to recorded changes, show the residual explicitly rather than blaming interruptions.

Record active-interruption estimate checkpoints and later actual-duration corrections as deltas from the latest checkpoint. Do not add the full actual duration on top of the already projected duration. Undo/corrections produce new signed entries, preserving the telescoping sum.

Deadline revisions do not remove original lateness. Show against both original commitment and latest agreement. Report the sum of interruption work segments once for the person's daily totals; show per-task forecast shifts in a separate table and never sum them as person-hours lost.

A baseline example for tests: task A needs 120 minutes, scheduled at 09:00 with an 11:00 deadline. Work 09:00-09:30, handle support 09:30-10:15, record recovery 10:15-10:25, then resume. With no other constraints, A finishes 11:55. Actual focus is 120 minutes, support 45, recovery 10; forecast shift and lateness are 55 working minutes. The support time must not also appear as 45 minutes worked on A.

## 8. Daily manager reporting

Generate reports deterministically from reviewed records, with a selected work date, IANA timezone and cutoff. Split midnight-crossing work for reporting without destroying its original segment identity. A report for an open day shows its cutoff and running/provisional work separately.

Include:

- Completed outcomes and task progress by project.
- Actual task work, junior support, client hotfixes, meetings, recovery and breaks as disjoint time categories. Show unrecorded gaps separately; do not invent a reason for them.
- Each interruption's time, shareable summary, affected work and recorded urgency. Requester aliases/private notes stay hidden by default.
- Task table with original deadline, latest agreed deadline, baseline/current forecast, remaining estimate, and explained forecast movement.
- A concise account of estimate/scope changes and reprioritization, rather than attributing every delay to interruptions.
- Unreviewed intervals, approximate records, unschedulable work and pending/uncertain Zoho submissions.
- Tomorrow's intended work and decisions needed from the manager, entered or edited by the user.

Use neutral descriptions such as "Client hotfix, 45 minutes; task A forecast moved to 11:55". Do not infer fault, verify an approver who was only named in a note, or present modeled forecasts as approved changes.

Export Markdown and CSV; copy report text through an explicit user action. JSON export preserves record IDs, revision lineage and timezone metadata. Escape CSV cells that could be interpreted as formulas. The user can redact the report without altering source notes. Save an immutable report snapshot and a new revision after later edits; previously shared reports must remain reproducible from their saved inputs.

## 9. Optional OZT integration

### Provider boundary

Define an internal provider interface for capability checks, connection status, task import, export validation, submission and local reconciliation. Capabilities must distinguish local queue lookup from remote timesheet lookup. Ship `manual export` and `OZT process` implementations. A future direct Zoho connector is a separate phase and must not require changing the timer, planner or reporting model.

Do not add OZT as a mandatory package dependency. Colleagues can install and use the complete tracker without Node, OZT, a Zoho account, Redis or a broker. Connecting OZT requires a user-selected installed executable and its Node 22+ runtime. Do not automatically download a package with `npx` or execute an arbitrary command string.

### Isolated connection and profile lifecycle

1. Resolve a trusted absolute executable path, check executable/runtime availability, inspect `--version` and required command help, and validate supported JSON fixtures. Version `0.1.0` alone is not proof of the inspected behavior.
2. Create a tracker-owned profile under the app data directory, for example `integrations/ozt/{connectionUuid}/`. Bind it to one user-confirmed account label and one immutable portal ID. Portal changes create a new profile. OZT's CLI does not verify account identity through `auth status`; label the account as user-confirmed.
3. Set `OZT_DATA_DIR` explicitly for every command. Use a controlled environment so an inherited data-dir, broker override or credential-key variable cannot silently redirect the profile. A managed key override must be separately configured, not inherited accidentally.
4. Select a trusted broker and perform a separate device login. Parse newline-delimited login records, show the URL/code, and open the validated verification URL in the external browser on user action. Never load the remote login page in the privileged app webview.
5. Obtain portal/project IDs through explicit setup. The current CLI cannot list them. Offer instructions for looking them up in OZT's TUI or Zoho. A user-approved read of normal OZT `config get` may prefill non-secret defaults; never copy credentials or the normal queue.
6. All operations for the profile pass through one process-wide queue and a tracker profile lock. Project changes, task import and time enqueue are serialized as complete operations. Recheck portal/project configuration before and after each operation.
7. Never call `config set portalId` on an established profile or operate on the user's normal profile. An unexpected profile identity/config change pauses the connection.
8. Disconnect stops new work but retains local tracking and submission history. Offer logout/revoke only for the isolated profile; distinguish failed revocation from local disconnect.

Use narrow Rust commands such as `ozt_connect`, `ozt_import_tasks`, `ozt_prepare_batch`, `ozt_submit_batch` and `ozt_reconcile`. Never expose `run_command` or a renderer-supplied environment map. This is ordinary process execution controlled by Rust, not a bundled Tauri sidecar. [Tauri's sidecar guide](https://v2.tauri.app/develop/sidecar/) describes a different packaging option, deferred here.

### Existing OZT sign-in

The updated OZT TUI and `ozt app-server` expose the same-user Unix socket. OZT owns credentials and checks the login session, portal, and project on every request. Open Work stores the connection identity and sends explicit reviewed work through its existing submission ledger. Each request posts one time log independently of the terminal queue. Unknown outcomes require manual reconciliation before any replacement.

### Task import rules

Invoke `ozt --json --no-input task list` in the isolated profile's selected project. Cache a string-ID mapping with provider, account label, portal, project, task and fetch time. Imports never overwrite local actual work, original deadlines, user estimates or audit history.

Display remote title/status/due-date as imported metadata with provenance. Require an explicit action to adopt a changed remote deadline as a new local agreed deadline. A date-only deadline maps to the selected workday's end only after the user reviews that convention. Preserve the original remote value.

Manual entry of a known remote task ID is allowed, with validation before submission. Missing/archived remote tasks preserve local records and enter review. A failed or partial import does not erase cached tasks. Show stale/partial state instead of claiming a complete portal replica.

### Actual-work export and rounding

Export reviewed actual work only. Planned blocks, forecast delays and unused reservations produce no time logs.

1. Split actual work by local date using the recorded timezone, then allocate it to one remote task or one named general activity. The activity done during an interruption is the time-log target; the displaced task is impact context, not an extra billable entry.
2. Group unsent allocations by connection/portal/project/target/date/billing and reviewed note policy. Preserve source segment revisions and portion boundaries. A unique coverage constraint prevents the same source portion from being allocated twice.
3. Keep raw seconds. Round a reviewed group once to the nearest whole minute, half up, with no per-segment one-minute minimum. Show zero-minute groups and rounding residuals; never silently promote them. Freeze the rounded payload when approved.
4. A later addition exports only newly unexported source portions. It must not resend the entire prior daily total. Corrections to previously submitted portions become `remote correction required`; v1 does not silently send negative time or replacement logs.
5. Always pass an explicit work date, duration in whole minutes and billing status. Notes contain only user-reviewed shareable text plus an export marker, for example `[WIT:<exportUuid>:r1]`. The marker is a reconciliation aid, not server-enforced idempotency.

Commands used after approval are the existing `init`/`config` commands, `auth login/status/logout`, `task list/show`, `time add`, `time list` and reviewed `time sync`. Do not use OZT's timer or task mutation commands.

### Durable handoff and submission states

Keep tracker state separate from OZT's state. Use states such as draft, ready, handing-off, queued-in-OZT, submitting, submitted, review-required, uncertain and cancelled-before-handoff. Retain each attempt and payload hash.

1. Persist the approved allocation, unique export ID and payload before starting a child process.
2. Enqueue with `ozt --json --no-input time add <stringTaskId> --duration <minutes> --date <date> --billing <value> --notes=<reviewedTextAndMarker>`, or `--general=<name>` instead of a task. Use argument arrays, not a shell. Treat text beginning with a dash as an option value, never as a new flag.
3. Parse the returned local record ID and reconcile it with `time list`. Queueing is not external acceptance.
4. If the process exits or loses output during handoff, read the local list and search the exact marker. Adopt a single matching ID; multiple matches require review. Never blindly call `time add` again.
5. Before sync, enumerate all `pending` OZT records. Every one must belong to an approved tracker allocation that has not been remotely attempted, or to a specifically reviewed retry. OZT cannot selectively exclude records. Unexpected pending records block the operation.
6. Persist an attempt-start record for every pending item before invoking `time sync`. Hold the profile lock for the complete operation. Disable timer-driven/background POST retries in v1.
7. Inspect each result and re-read `time list`. Mark submitted only with OZT `submitted` plus a valid `zohoId`. Exit 0 alone is insufficient.
8. Any timed-out, abandoned, malformed or failed submission whose remote effect is not proved absent becomes tracker `uncertain` or `review-required`, even if OZT calls it `pending`.

Automatically retry safe reads with bounded backoff. A retryable process exit or HTTP error does not authorize repeating a time-create operation. OZT can return pending after an ambiguous 5xx or successful-but-unparseable response. It also has no remote time-log query command, selective sync, immutable-record edit, or queue-resolution command.

The review screen therefore supports inspecting the original payload, opening Zoho for manual lookup, recording an observed remote log ID, confirming absence before an explicit retry, or leaving the item unresolved. Mark a manually observed ID as user-reconciled, with its evidence, rather than claiming the app verified it remotely.

If an unsafe old `pending` entry would be swept up again, freeze that profile's bulk sync. Do not edit OZT JSON or delete a queue entry behind its back. Keep manual export available. After the user reconciles the old attempts, offer a replacement isolated profile and fresh login; retain the retired profile and ledger. Recreate only confirmed-unsubmitted corrected allocations with new revisions. This limitation must be visible in the feature documentation and release acceptance.

Stale OZT lock files or `submitting` entries require review. Do not delete locks without checking ownership/process state and explicit recovery action. Test process termination as an uncertain outcome. The app must never claim exactly-once remote delivery; it provides durable handoff, duplicate checks and conservative manual reconciliation within the unchanged CLI's limits.

### Process containment

Validate supported subcommands and DTOs in Rust. Bound output, batch size and runtime; initial limits can be 32 MiB for task-list JSON, 50 allocations per reviewed batch and two minutes per ordinary child operation, with login bounded by the device flow expiry. Reject truncated output rather than importing it as a complete response. Terminating a submit process enters uncertainty handling.

Keep profile directories private, redact tokens/authorization and sensitive notes from logs, and sanitize all child output before rendering. A malicious task title or note must remain plain text. No credential or Zoho client secret is added to frontend assets, SQLite, exports or backups.

## 10. Desktop operation, security and data recovery

- Serve bundled frontend assets with a restrictive content security policy; no remote scripts or arbitrary navigation. Render notes as text or sanitized markup.
- Define minimum Tauri capabilities by window. Explicitly restrict custom command availability and validate paths, IDs, sizes and state transitions inside Rust. Custom Rust commands are not protected merely by omitting shell permissions.
- Use standard Tauri app-data paths under the new app identifier. Keep data separate from the source checkout. Default local files/directories to owner permissions where supported.
- The ordinary work database is not encrypted by SQLite in this design. Explain that notes/backups are readable to the local account; full-disk encryption remains an OS option. Secret storage and work-data storage are different concerns.
- No telemetry, uploads or account requirement in the initial release. Integration is opt-in. Diagnostics exclude private notes and credentials.
- Add a local consistent database backup using the [SQLite backup API](https://sqlite.org/backup.html), with a versioned manifest and checksum. Never copy only a live `.db` while ignoring WAL contents. Preserve enough history to restore reports and audit entries.
- Backups exclude OZT credentials and profile secrets. Include only sanitized profile metadata and the export/submission ledger. Preserve the separate OZT profile in place during same-machine recovery when possible; cross-machine restores require fresh login.
- On restore, validate format, size, checksums, schema compatibility and database integrity in staging. Back up the current DB, close active connections, then replace atomically. Invalid backups leave current data untouched. Do not auto-resume an old timer.
- Restored integration attempts enter reconciliation-required state; never automatically replay outbox records from an old backup. This prevents an old ready/queued record from duplicating a submission made after the backup.
- Offer a daily local backup retention policy and manual export. Backups are recovery copies, not multi-device sync.

Hyprland quick capture must have an in-app fallback and a tested compositor binding. Add a narrow application argument such as `--quick-interrupt` that a second instance forwards to the existing instance to open capture; it must not create another timer/database writer. Document a Hyprland binding to that argument and let the user choose the key. Do not edit their compositor configuration automatically.

Global shortcuts, tray icons, background visibility and notifications are optional conveniences. Detect unavailable features and keep capture usable. Test multi-monitor scaling and window focus on real Hyprland. Do not make successful global-shortcut registration on Wayland a prerequisite for recording interruptions.

Build a local Linux x86_64 release and AppImage, testing the actual artifact on the target machine. Record required WebKitGTK/GTK dependencies using [Tauri's Linux prerequisites](https://v2.tauri.app/start/prerequisites/). If distributing beyond CachyOS, build against the oldest supported Linux baseline as described by the [AppImage guide](https://v2.tauri.app/distribute/appimage/); broad Linux compatibility is not implied by an AppImage extension. Windows/macOS packaging is a later scope decision.

## 11. Application commands and transaction boundaries

Implement commands as use cases with concrete request/response types and an operation UUID. Retries of a local write with the same operation UUID return the existing result, rather than creating another segment or revision. External POST idempotency is a separate problem.

Save the command receipt in the same transaction as its effects. Reject reuse of an operation UUID with a different request hash. A process crash between commit and response must therefore be recoverable without repeating the change.

| Command family | Contract |
| --- | --- |
| `get_workspace`, `list_tasks`, `get_day` | Read versioned task, segment, plan and review state; return explicit timezone/cutoff |
| `create_task`, `update_task`, `revise_estimate`, `change_deadline` | Validate fields/version, write current record plus history in one transaction |
| `start_activity`, `switch_activity`, `interrupt_activity`, `finish_interruption` | Close/open segments and maintain resume chain atomically |
| `resolve_timer_gap`, `correct_segment`, `add_backdated_activity` | Validate disjoint intervals, supersede records, recompute credits and flag affected exports |
| `preview_schedule` | Pure calculation over a frozen versioned snapshot; no accepted plan writes |
| `apply_schedule`, `undo_schedule` | Validate input version/hash, write plan and impact revisions; no changes to actual work |
| `get_daily_report`, `save_report_snapshot`, `export_report` | Compute disjoint totals, preserve snapshot provenance, write only to selected export destination |
| `create_backup`, `validate_restore`, `restore_backup` | Consistent snapshots, staged validation, atomic replacement and sync reconciliation gate |
| `integration_status`, `prepare_export`, `submit_export`, `reconcile_export` | Optional provider capability checks, immutable reviewed allocations and durable attempts |

Return tagged errors such as validation, overlap, stale version, persistence unavailable, schedule conflict, integration unavailable, authentication required and submission uncertain. Display actionable messages without raw database internals or secrets. Do not use arbitrary `any`/`unknown` in the new TypeScript contracts; prefer concrete DTOs and a finite typed JSON value representation where an audit payload needs one.

## 12. Delivery phases and exit gates

Complete phases in order. Keep the app usable at each gate. The OZT phase depends on local tracking/export correctness, not the reverse. No phase authorizes OZT code changes, publishing, server deployment, commits or pushes.

### Phase 0. Plan approval and repository setup permission

Deliver this proposal, inspection, glossary and ADRs for review. Record explicit agreement to the complete plan before creating `/home/dhyan/Documents/Github/dhyan/hobby/open-work/` or any application code. Scope answers already received do not count as blanket implementation approval.

After an implementation request, read applicable repository/parent guidance, verify the destination is unused, and copy the agreed design documents into the new repository. Never overwrite an existing directory to make setup work. Respect the execution environment's filesystem/install approvals when implementation begins.

Exit gate: agreed specification, confirmed directory, and no unresolved policy conflict. If a policy changes migration ownership, resolve that conflict before schema work.

### Phase 1. Native foundation and early risk checks

Create the Tauri 2/Vite/React/TypeScript project, pinned lockfiles/toolchain, typed IPC and the single database worker. Implement schema v1, transaction handling, local operation deduplication, calendar setup and synthetic fixtures. Add minimum capabilities/CSP and single-instance routing.

Prove native rendering, a persisted record across restart, a simple timeline gesture in WebKitGTK, and quick-capture window activation under actual Hyprland. Verify SQLite's linked version. Confirm the optional OZT adapter can locate a user-selected binary/runtime using fake output fixtures, without invoking live Zoho.

Exit gate: a packaged or development-native app starts without network/OZT, saves and reloads local data, and demonstrates that timeline input and persistence work on the target compositor. Early platform incompatibility must be reported here, before polishing screens.

### Phase 2. Reliable actual-work recording

Implement project/task management, estimates, timer state machine, quick interruptions, nesting/resume, manual entry, corrections, heartbeat/restart/suspend review and the audit viewer. The audit viewer must expose original values and correction reasons, not just the latest summary.

Exit gate: tests A01-A10 and A21-A23 below pass. A crash cannot lose an acknowledged transition, start two timers or convert an unexplained gap into billable work.

### Phase 3. Planner and impact accounting

Implement pure interval/calendar math, stable work ordering, pinned reservations, split allocations, baseline snapshots, forecast scenarios, deadline comparisons and signed impact entries. Use deterministic clocks and calendars in tests. Expose preview/apply with stale-version rejection.

Exit gate: A11-A19 pass. The 11:55 reference scenario and weekend/calendar cases produce exact expected values. Signed impact entries reconcile to the baseline/current difference.

### Phase 4. Interactive timeline

Implement day/week views, pointer drag/resize/split, numeric and keyboard equivalents, pinned/fixed styling, baseline outlines, deadline/forecast markers and the change preview panel. Integrate undo and conflict handling. Save only when a gesture is committed; do not write on each pointer movement.

Exit gate: A16-A20 and the native timeline interaction checks pass. Pointer and keyboard operations produce the same persisted plan. Actual history and commitments remain unchanged by ordinary plan gestures.

### Phase 5. Reports, export and recovery

Implement daily totals and manager text, private/shareable notes, report snapshots, CSV/JSON/Markdown export, backup retention and staged restore. Add export allocation/rounding before adding any remote submission.

Exit gate: A24-A29 and A36 pass. A restored backup reproduces actual totals and prior report snapshots; old submission records remain paused for reconciliation.

### Phase 6. Optional OZT connection and sync

Implement profile setup/device-login UI, configuration guard, read-only task import, mapping cache, prepared-batch review, durable enqueue, per-record sync checks, uncertainty review and retired-profile recovery. Add the exact limitations to `documentation/ozt-integration.md`. Do not try to solve them by adding commands to OZT.

Use a fake OZT executable to test crash/error paths without credentials. After explicit integration setup and batch review, perform a controlled real test against a user-designated low-risk Zoho project: login, list tasks, submit a reviewed small log, and confirm the remote log ID. Keep normal TUI state unchanged.

Exit gate: A30-A39 pass. Native standalone mode is still complete with OZT absent. If real tenant access is unavailable, mark the integration live acceptance incomplete; do not label fixture-only validation as live validation.

### Phase 7. CachyOS release qualification and handoff

Run the agreed automated checks, native app checks, offline checks and a realistic day replay. Package the release, verify installation/startup on CachyOS/Hyprland, and test the application without a development server or Node/OZT installed for core use. Prepare local artifacts, checksums, release notes and installation/recovery instructions. Do not publish them without a separate request.

Exit gate: A40-A44 and the definition of done pass. Record exact commands/results, target machine details and any residual limitations in `documentation/acceptance.md`. No hidden TODO may stand in for a required capability.

## 13. Acceptance tests

These are behavior requirements, not a demand for a one-test-per-function implementation. Use property tests for interval/ledger invariants and scenario tests for multi-step behavior.

| ID | Scenario | Required result |
| --- | --- | --- |
| A01 | Clean launch with network blocked and no OZT | Create projects/tasks, track work and generate a report without login |
| A02 | Repeated start/switch requests with same operation UUID | One durable transition; no duplicate segment or audit change |
| A03 | Start a second activity while one runs | Atomic close/open at the same boundary; no overlap |
| A04 | Interrupt A for B, then B for C | One active segment; correct resume chain; totals count exclusive B/C time once |
| A05 | Stop interruption with a resume note and recovery | Recovery is explicit and separate; A's productive seconds exclude both |
| A06 | Crash immediately before/after a timer transition commit | State is either complete old or complete new state, with matching audit |
| A07 | Restart after overnight gap or suspend | Gap enters review; no automatic overnight work credit/export |
| A08 | Backdated entry overlaps existing task work | Reject unresolved overlap or create an explicit audited split; totals remain disjoint |
| A09 | Correct an older segment after an estimate checkpoint | Effective-time recomputation credits it once; original record and reason survive |
| A10 | Remaining estimate reaches zero on an unfinished task | Review flag; task remains open until explicitly completed or re-estimated |
| A11 | 09:00 task, 45-minute support and 10-minute recovery reference scenario | Finish 11:55; 120 task + 45 support + 10 recovery minutes; 55-minute impact |
| A12 | Same 120-minute task, deadline 12:00, 30-minute interruption | Finish 11:30, 30-minute shift and zero lateness; slack consumption visible |
| A13 | Friday 17:30 task needs 30 minutes; add 20-minute interruption; work ends 18:00 | Finish Monday 09:20; 20 working minutes of shift, with separate weekend-inclusive elapsed shift |
| A14 | Break, holiday or fixed meeting occupies capacity | Reflow skips it and does not create work outside configured windows |
| A15 | Impossible pins, no workdays, missing estimate or exhausted horizon | Explicit unschedulable/unknown result; no invented deadline |
| A16 | Drag future block, preview then cancel | No accepted-plan, actual-time or deadline mutation |
| A17 | Resize allocation without revising estimate, then with explicit revision | First changes reservation only; second creates an estimate revision and recomputed forecast |
| A18 | Apply preview after another task/timer change | Stale version rejected and recomputed, not applied over newer state |
| A19 | Interruption estimate 30, actual 45; later correction/undo | Add incremental differences; signed ledger sum equals baseline/current forecast change |
| A20 | Keyboard versus pointer move/resize/split | Same result, visible focus, clear accessible labels and no color-only meaning |
| A21 | Task work spans local midnight | Correct date portions; their seconds sum to original segment duration |
| A22 | DST gap/repeated hour and manual clock jump | Reject/resolve ambiguity explicitly; no negative or duplicate duration |
| A23 | Disk full, locked DB, failed transaction | No success acknowledgment for unsaved action; recoverable message and unchanged consistent state |
| A24 | Daily report includes nested interruptions and partial-day cutoff | Disjoint totals, correct local date/cutoff, approximate/open records identified |
| A25 | Deadline revised after delay | Original and latest commitment remain visible; forecast does not masquerade as approval |
| A26 | Edit/redact a report, then correct underlying work | Saved earlier report remains reproducible; new report gets a new revision |
| A27 | Three 20-second segments map to one export group | One minute exported, not three; raw seconds and rounding delta preserved |
| A28 | Midnight-crossing 23:50-00:20 activity | Export 10 minutes to first local date and 20 to next, with explicit dates |
| A29 | Re-export after success, add new work, then correct submitted work | No duplicate source allocation; export only new portions; old corrections need remote review |
| A30 | OZT missing, unsupported, malformed/truncated JSON or nonzero exit | Core app works; integration reports specific failure without false success |
| A31 | OZT device login emits start and final JSON lines | URL/code shown; both records parsed; no token disclosure or whole-output JSON assumption |
| A32 | OZT profile import/enqueue changes project | Whole operation serialized; portal immutable; normal TUI config/timer/queue untouched |
| A33 | `time add` commits locally but stdout/process disappears | Reconcile exact export marker; do not enqueue again automatically |
| A34 | `time sync` exits 0 with one submitted and one failed record | Only record with submitted state and Zoho ID becomes submitted in tracker |
| A35 | Timeout, 5xx, invalid successful response, stale submitting or unexpected pending | Pause unsafe POST replay; show review; later bulk sync cannot sweep unsafe pending entries |
| A36 | Restore backup made before a later remote success | Outbox enters reconciliation; no automatic duplicate remote submission |
| A37 | Malicious title/note, dash-prefixed argument, huge output or missing runtime | Text stays data; no shell/option injection, unbounded buffering or secret logs |
| A38 | Retire blocked profile and connect replacement | Old evidence retained; only confirmed-unsubmitted revised allocations may be queued anew |
| A39 | Real reviewed sandbox task/general time submission | Observed remote ID and correct date/minutes/billing; normal TUI unaffected; tenant limitations recorded |
| A40 | Fresh packaged release on CachyOS/Hyprland, network blocked | Starts without dev server/Node/OZT; persists records and restores backup |
| A41 | Second-instance quick-capture binding and multi-monitor scaling | Existing window opens capture, no second writer/timer; keyboard/in-app fallback works |
| A42 | Consistent backup during recording, plus corrupted/incompatible restore | Valid backup restores; invalid input preserves current database; secrets excluded |
| A43 | Representative dataset of 10,000 tasks and 100,000 segments | On recorded target hardware, p95 capture acknowledgment under 250 ms and typical day/report view under 1 s; no UI-blocking database calls |
| A44 | Realistic day replay with work, junior support, hotfix, meeting, correction and day rollover | Report totals reconcile; forecast/commitment history traceable; end-to-end workflow needs no spreadsheet |

Measure performance with a named machine and fixture distribution. If the proposed budgets fail, fix or explicitly renegotiate them before release; do not report unmeasured targets as results. Timeline pointer feedback should remain local and smooth while authoritative previews debounce through Rust.

Use browser tests for gestures/forms, Rust integration tests for real SQLite and process behavior, and native tests for actual Tauri IPC/lifecycle/window integration. Follow [Tauri's current WebDriver guidance](https://v2.tauri.app/develop/tests/webdriver/) when choosing native automation. Any embedded test server or test command bridge must be absent from the production artifact. A browser mock does not satisfy native acceptance.

## 14. Agent execution rules

After explicit plan approval and an implementation request:

1. Work only in the new project. Read OZT only as reference, and run its installed commands only through the isolated profile during approved integration tests.
2. Copy the agreed glossary/ADRs/plan into the new repo and maintain short feature summaries in `documentation/` as behavior is delivered. Record any changed design decision before depending on it.
3. Implement one phase at a time and complete its exit gate. Continue routine authorized work without asking for implementation choices already settled here.
4. Keep domain calculations in Rust and test deterministically. Generate IPC types; do not maintain a second independent scheduling algorithm in TypeScript.
5. Add a `pnpm verify` aggregate that runs formatting/lint/type validation, frontend tests and Rust checks. Appropriate Rust gates include formatting, Clippy with warnings denied, unit/integration tests, and release compilation. Run browser/native/package checks at their relevant phases and after changes that invalidate them.
6. Use synthetic/redacted fixtures and a fake OZT process for destructive/failure testing. Never test crash recovery against a personal live queue or deliberately duplicate real Zoho logs.
7. Preserve local data on failures. Never clear a real database, alter a migration history, delete OZT state or bypass an uncertainty gate to obtain a passing demonstration.
8. Do not add cloud services, telemetry, paid dependencies, automatic updates, extra release platforms or remote task mutations to satisfy v1. Do not modify Hyprland settings automatically.
9. Do not commit, push, publish, deploy, send reports or trigger remote pipelines without the relevant explicit request. Local packaging and documented test execution are enough for this handoff.
10. At phase completion, report delivered behavior, tests and unresolved gaps. Do not call a phase complete while required tests are skipped or replaced with placeholder UI.

Suggested next implementation instruction, to be used only after agreement: "Implement the approved work-interruption tracker plan in `/home/dhyan/Documents/Github/dhyan/hobby/open-work/`. Start with Phase 1 and continue through the exit gates. Keep OZT code unchanged."

## 15. Definition of done

The first complete release is done only when all of the following are true:

- A packaged CachyOS/Hyprland app supports the entire standalone plan/track/interrupt/reschedule/report/backup workflow offline, without OZT or an account.
- Quick capture, manual correction, restart/suspend review, day/week gestures and keyboard equivalents are functional in the native app.
- One-person time never overlaps; nested interruptions and daily totals do not double-count; estimate and deadline history survives corrections and undo.
- Original commitments, latest agreed deadlines, current forecasts and signed impact entries remain separate and mathematically reconcile where forecasts exist.
- Daily manager reports explain actual work and schedule changes with evidence, preserve saved versions, and allow privacy review before copying/export.
- Optional OZT integration uses its own profile and login, imports task metadata, submits reviewed actual work, verifies per-record outcomes, and stops safely on uncertainty. Its unavoidable CLI limitations and retired-profile recovery are documented and tested.
- Normal OZT source, default configuration, credentials, active timer and queue remain unchanged by implementation and integration acceptance tests.
- Fresh schema creation, supported upgrades, consistent backups, invalid restore rejection and post-restore sync reconciliation pass.
- Acceptance A01-A44 passes with evidence, including a real controlled integration check if the OZT feature is claimed as live-validated. Any unavailable real check is explicitly incomplete, not silently waived.
- Required automated checks and release build pass; native package testing and performance measurements use the recorded target environment.
- Deliverables include source in the approved new directory, lockfiles, migrations, glossary/ADRs, feature summaries, user/install/recovery guides, acceptance evidence, local release artifact and checksums. No secrets or real client fixtures are distributed.
- No unresolved critical data-loss, overlap, duplicate-submission or credential-disclosure defect remains. The handoff lists known nonblocking limitations and deferred scope.

Stop after delivering and verifying this agreed scope. Further integrations, platforms and product expansion require a new decision; they are not a reason to leave the first release indefinitely unfinished.

## Approved follow-up: project working periods and lifecycle

The user requested project-specific working periods and project add/edit/remove controls after late-evening work moved into the next workspace period. Removal archives the project and permits restoration, retaining its task/time/report history. Each project inherits workspace availability or overrides starting weekdays, an all-day/custom daily period (including overnight shifts) and additional days off, using the workspace timezone. Availability is still shared by one person across all projects. Review/apply changes before rebuilding this project's future movable reservations; preserve other projects, pins, ongoing work, original commitments, actuals and baseline calendars. Archive releases future work and disarms starts; restore does not restart timers. Schema 6 upgrades and fixtures, browser workflows and release-mode performance checks cover the change.


## Approved follow-up: visible task timers

On 19 November 2026, Dhyan approved live session clocks and total time spent in the task list and details. Show them in the sidebar too. Totals cover effective task work across dates, independent of plan duration and estimate checkpoints. Identify approximate portions, exclude break/recovery time and freeze ambiguous active time at the heartbeat. Reuse existing start/stop, interruption/resume and auto-stop rules. Rust supplies closed totals; the renderer displays only the bounded live increment. This adds no persisted record or schema migration.


## Approved follow-up: concise schedule review

On 23 November 2026, Dhyan requested a schedule review that a busy person can scan. Remove repeated explanations, show affected tasks with finish and due times, place effort/deadline choices beside each task, and collapse the full timing breakdown under Details. Retain explicit deadline/auto-start decisions and visible conflicts. Disable applying a conflicting preview. Scheduling, actual work and audit history retain their existing rules.


## Approved follow-up: move into occupied time

Moving or resizing a reservation gives the edited span priority over movable work. Keep the earlier portion of displaced reservations and allocate the remainder after the overlap. Reflow preserves reserved effort and uses the same planner for review and Apply. Protect pins, fixed events, original commitments and recorded work. Allow explicit after-hours reservations, and offer extra time for displaced work on the dates of the edit. Keep the one-time exception scoped to the resulting reservations.
