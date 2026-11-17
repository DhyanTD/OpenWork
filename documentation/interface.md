# Workspace interface

The approved Workspace direction is implemented as a desktop window with a compact title bar, a project/task sidebar, a scrollable center pane and a task inspector. The activity timer and local-save status remain visible across navigation. There are no page-level hero sections or metric cards. Sidebar and inspector sizes, visibility, selected task and appearance are remembered as presentation preferences on this device; business records remain in SQLite.

Select a task from its sidebar row, task table or planned block. The inspector shows its original estimate, remaining effort, original/latest deadline, forecast, optional low/high scenarios and recent recorded impact entries. Selecting actual work opens activity details; closed records can be corrected there. No inferred causes or deadlines are written by selection.

Start work with a task's play control. Capture an interruption to keep the prior activity's place, then resume it or explicitly record recovery. The bottom timer stays visible in Reports, Activity, Integrations and Settings. Restart/suspend gaps still need review. Closing a native window while tracking offers Cancel, Stop and close, or Keep tracking in background.

At smaller desktop sizes, secondary toolbar actions move to More actions so the date controls and capture remain on one row.

The center timeline retains separate planned/actual lanes. Pointer move, bottom-handle resize, Enter/double-click editing, five-minute arrow-key moves and Shift+arrow resize all open schedule review before Apply. Numeric fields allow cross-day moves and split/pin operations. Fixed events reserve capacity without creating actual work. Dotted outlines retain the original accepted plan. Small adjacent actual records have staggered selection targets so they remain accessible; their timestamps/accounting are unchanged and their details show exact times.

`Ctrl+K` opens searchable commands and tasks; arrow keys navigate and Enter executes the selected command. `Ctrl+Shift+I` opens quick interruption capture, `Ctrl+B` toggles the sidebar, and `Ctrl+Shift+B` toggles the task inspector. Escape closes dialogs. Shortcuts do not replace a form that is already open. Selecting a task through command search does not start its timer.

Drag a pane divider, or focus it and use arrow keys, Home or End, to resize. Settings provides Follow system, Light and Dark themes. The native title bar supports dragging/double-click maximize and real minimize/maximize/close buttons. Browser development omits native window controls. Window operations have narrowly scoped Tauri permissions; the renderer still has no arbitrary filesystem, shell or SQL access.

Reports can be edited, copied and saved as exact snapshots. CSV contains closed effective records; JSON retains complete history and may contain private notes. OZT remains optional and requires its own profile and separate explicit batch review.

The task tree/table shows at most 100 matching tasks; refine search for larger workspaces. The audit display and snapshot impact tail show the latest 200 entries; full history remains in SQLite and JSON export. The example workspace can be loaded only into an empty database and contains synthetic data.

## Timer controls and timeline reading (0.1.2)

Start becomes Stop for the active task in the project tree, task list and inspector. The task row shows Running and a distinct icon; the inspector shows the timer state explicitly. Stop closes the recorded session without completing the task. Controls wait for the current save and remain disabled during unresolved timer-gap review.

A task may reserve several blocks when work spans a break, another reservation or another workday. Today shows unique task counts and block counts separately, and labels split reservations as parts of one task. The task list remains one row per task. Dashed, hatched calendar blocks are planned time; solid activity blocks are actual sessions, with a Live indicator for an open timer. Dotted outlines mark the original plan. Select an actual session for its exact times. Existing actual sessions are retained independently of planned parts.

## Explicit work starts and due dates (0.1.3)

The task editor's Due by field is an optional finish-by deadline. It never reserves a date. Select a task and choose Schedule task in the inspector, or use Schedule selected task from an empty day or command search. Choose Scheduled start, inspect the preview and Apply. The day view opens that date and displays the manual reservation. The reservation covers the current remaining estimate and splits around breaks/other reserved time. Other automatic placements may move; pinned work is preserved.

Task rows, task details and schedule review distinguish Scheduled start, Forecast finish and Due by. Review shows real due-date values plus any overrun. Cancelling the proposal changes nothing. A concurrent workspace write invalidates it and requires a fresh preview. Existing deadline values are never reinterpreted as starts; revise/clear a mistaken deadline explicitly. After changing remaining effort, review the forecast and reservations again.

## Visible breaks and duration controls (0.1.4)

The day workspace has Planned, Breaks and Actual lanes on one time axis. Coffee, Lunch, Short break and Custom presets open an editable form; five-minute drag/resize gestures and keyboard controls produce a review. Short adjacent blocks stagger so their minimum clickable targets stay individually selectable without altering timestamps. Exact task-duration editing offers a separate remaining-effort checkbox. Deadline extensions are per-task and opt-in. Every proposal can be cancelled without writing records.

## Linked task timing (0.1.12)

Due by and Remaining effort share one row in New/Edit task. Changing effort or Start at proposes a due time; picking Due by calculates remaining minutes from Start at. A passed/absent start uses the next whole minute. Rust performs timezone-aware elapsed-time calculation and rejects negative/oversized intervals and ambiguous/nonexistent local times. These draft requests do not save task, plan, actual or audit records. The latest edit wins if replies arrive out of order, and saving waits for successful calculation. Opening existing tasks does not recalculate them. Save revision commits both visible fields with a reason while retaining originals; Cancel preserves the saved task. A Standard task may clear its optional deadline.

## Continuous task resizing and rescheduling (0.1.13)

The planner joins adjacent generated continuations to their reservation. This also repairs existing adjoining fragments on reviewed Apply. It preserves intentional splits, pinned boundaries and real calendar gaps. Resize/move previews replace the edited task's automatic remainder instead of keeping it at the old location; deliberately moved future reservations are retained. Planner arithmetic keeps millisecond precision so repeated live reviews do not create fractional-second cards. Current category totals accumulate elapsed time before conversion to whole seconds; source segments and saved reports remain unchanged.

Task-time review shows the resulting block count and explains when an unchanged effort estimate still requires time after a shortened reservation. Positive sub-minute reservations read <1m. Enter opens the editor without submitting it; Review change and Apply remain explicit actions. No schema migration is required.

## Visible resize previews (0.1.14)

Both task handles resize from the accepted planned finish. Dragging the live Actual handle updates the corresponding Planned card as well as its planned-end marker; recorded time keeps its real elapsed height. The proposed card remains visible while its schedule request is pending and during review. Day/week views label candidate blocks Preview and the lane says Apply or cancel. Cancel restores the accepted geometry; Apply and reload retain the changed reservation.

An ongoing reservation keeps its accepted start instead of being visually clipped to the preview time. Capacity, effort and forecasts still use only the future portion, so preserving the historical prefix cannot credit it as additional work. No actual records or commitments are edited by the visual preview.

## Timer gaps and deadline clarity (0.1.15)

An open source interval awaiting recovery is presented as paused, with an amber outline and pause icon. Its displayed times and duration stop at the last confirmed heartbeat, capped by an auto-stop deadline; a closed corrected record keeps its actual saved interval. The timer strip, lane heading, sidebar, task table, activity list and inspector no longer imply active recording during recovery. Double-click and Enter cannot open a time editor while recovery is required.

The banner names the affected activity and confirmed boundary. After its auto-stop deadline, it says Deadline reached, disables resuming and offers Discard gap & stop or I worked until the deadline. These invoke the existing audited Rust resolutions: discard ends at the heartbeat, confirmation clips at the deadline. The gap is never automatically classified as work, and the task stays open. The inspector explains that Auto-stop follows Agreed due rather than the resized planned finish. Persistence, schema 5 and exact normal background stops are unchanged.

## Full-day timelines (0.1.16)

Day snapshots now span local midnight through the next local midnight, independent of working hours or existing records. Day and Week render all those hours, with 00:00 at the start and 24:00 at the closing boundary. The center pane scrolls through the range while the bottom timer remains visible. Scheduling availability, forecasts, calendar settings, plan geometry and actual timestamps are unchanged. Local daylight-saving days retain their real 23/25 elapsed hours rather than clipping or extending into an adjacent date. Schema remains 5.

## Open at the current hour (0.1.17)

When today's timeline mounts or the viewed date changes back to today, its current-time marker is brought into view before painting. This works in Day and today's Week column, including horizontal week scrolling when needed. Today and the Go to today command explicitly request recentering even when today's date is already selected. Clock ticks, workspace refreshes and schedule proposal updates do not repeat this focus, so manual browsing keeps its scroll position. Historical/future days without a current-time marker are not moved by this behavior. The full-day range and persisted work stay unchanged.

## Project hours and lifecycle (0.1.18)

Every project header has a keyboard-accessible three-dot menu for editing working hours or archiving. Manage projects is available beside the Projects heading and in Settings, with separate active/archived lists and add/edit/restore controls. The editor supports name, color, inherited hours, all-day availability, custom daytime/overnight periods, starting weekdays and extra days off. Task creation and task details show the effective period; task details also link directly to its editor.

Review freezes the fields and shows previous/revised forecasts, unchanged due dates, deadline warnings and conflicts. Back returns to editable settings; closing cancels the draft. Rebuild future schedule is selected when hours change, and may be cleared to preserve accepted reservations. Rebuilding changes only that project's movable future work, retaining other reservations, pins and started work. A stale review cannot overwrite newer work. Archive review explains retained history, timer stopping and released reservations; restoration keeps old starts disarmed.

## Bottom history and project accordion (0.1.19)

Active projects scroll above a bottom history area. Unsettled and Settled each have a labelled disclosure and count, start collapsed and remember the user's choice. Their contents have bounded scrolling so the two history headings and utility buttons remain available in the minimum desktop layout. A single stored project key controls expansion across Active, Unsettled and Settled; old independent open flags cannot reopen multiple projects. Task-section choices still persist per project/scope. Empty Unscheduled sections are omitted in all scopes, while Scheduled remains visible inside an expanded project.

Search reveals one matching project and its containing groups without changing saved browsing preferences. Other matches remain accessible through their project headers. Clearing search restores the prior project and history state. Disclosure controls retain Enter/Space operation, aria-expanded and aria-controls. Only local presentation preferences change; work records, scheduling and schema remain unchanged.

## Explain and repair deadline-blocked auto-starts (0.1.20)

Task details distinguish an upcoming start blocked by the current cutoff, a passed deadline, and the latest applicable task-version skip record. The explanation points to Schedule task and reviewing Due by. Disabled/manual-stop states, an already running task and timer-gap review keep their separate labels.

Rust marks deadline-extension options that block a proposed auto-start. Review disables Apply until the user selects an appropriate extension or explicitly keeps the deadlines and accepts skipped starts. Extensions are available in explicit Schedule task reviews as well as timeline edits, including moves earlier or buffer resizes where the forecast did not worsen. Targeted reviews omit unrelated unchanged extension choices. Cancelling changes nothing; stale workspace versions cannot apply. Agreed due may change only for selected reviewed extensions, while original commitments, accepted baseline history and actual work remain preserved.

## Hide deleted reservations (0.1.21)

Day and Week exclude deleted task IDs before laying out accepted/proposed planned blocks, counting tasks/parts or drawing original-plan outlines. This applies to existing stored past reservations as well as fresh deletion. Refreshes, new task creation and rescheduling cannot reveal these retained records as planned cards. Actual sessions stay visible and inspectable, and non-deleted tasks keep their existing presentation. This is a display rule; no stored task, plan baseline, actual record, audit entry or saved report is rewritten by rendering.

## Timeline review stays within reserved work (0.1.22)

A break review explains that only already scheduled work is adjusted and other unfinished/unscheduled tasks are not added. With no scheduled work, its table says No scheduled tasks are affected by this change, and Planned remains empty through preview, cancel, apply and reload. The flexible break stays at its requested start when no accepted work overlaps it. Targeted task-duration reviews likewise omit unrelated backlog. These limits are calculated by Rust and apply to the persisted result as well as the visible preview; the separate Review schedule command still opens a broader planning proposal.

## Resizing a new ticket without extra cards (0.1.23)

Task-time review explains that other tasks keep their reserved duration even if their forecasts change. An earlier task with a passed planned start but no tracked time keeps its original card, rather than gaining a later continuation or a longer reservation when a new ticket is resized. The preview, applied plan and reloaded view share the same Rust layout. Break previews also move only already reserved capacity, independently of untracked remaining effort. Already-saved unwanted blocks from an older revision remain available to Undo schedule or explicit task rescheduling; no historical plan is silently rewritten.
