# Implementation and acceptance evidence

Status: **working initial implementation, not a fully qualified first release**. Recorded 30 October 2026 on Dhyan's CachyOS/Hyprland machine. The implementation plan remains the release contract; an implemented behavior is not automatically a passed acceptance scenario.

## Explicit task scheduling · 0.1.3

Dhyan clarified that November 2 at 11:00 meant a work start, not a finish-by deadline. The task form now labels its existing field Due by (optional) and explains its meaning. Schedule task in the inspector, command search or an empty day opens a separate start-time form. Rust previews reservations for the current remaining effort from that exact future start, splitting around breaks, fixed events and other manual/pinned work. Existing pins on the selected task require explicit unpinning first. Automatic placements may reflow; the review shows all affected starts, estimated finishes, due dates and deadline overruns before Apply.

Applying opens the reserved day and displays the task in Planned. Task rows and the inspector show Scheduled start separately from Forecast finish. Browsing another day labels the view Day plan rather than Today. An empty day explains that due dates do not reserve time and offers Schedule selected task. Existing due dates, estimates, actual history and baseline commitments are preserved; a mistaken due date must be explicitly cleared/revised through Edit task. No schema migration is required: these are ordinary manual reservations in the existing plan model.

The renderer now submits the reviewed preview's workspace version on Apply, rather than substituting the latest cached version. A concurrent change rejects the stale proposal and leaves the accepted plan untouched. The browser replay waits for the completed review screen before injecting its concurrent write; this distinguishes an actually stale preview from a request that had not been computed yet.

`pnpm verify` passed with four frontend tests, 27 core scenarios, three fake-OZT scenarios, generated contracts and warning-free core Clippy. Three new core scenarios cover an explicit November 2 start despite an earlier automatic forecast; exact 11:00–11:30 reservation and unchanged deadline/actual work; cancel purity; day visibility and retained placement; breaks/fixed events/another task's pin; unavailable/past/out-of-horizon starts; and selected-task pin protection. The extended browser replay passed in 9.6 seconds including startup, covering future-date selection, a 30-minute task, preview cancellation, stale-version rejection, Apply navigation, forecast finish, and reload persistence. The final UI production build and AppImage build also passed. Remaining native/compositor and live-tenant acceptance gates below still apply.

## Timer controls and timeline clarity · 0.1.2

The task-list, project-tree and task-inspector controls now derive Start/Stop from the same authoritative active segment as the persistent timer. Running task rows also show a distinct status icon and a Running label. Controls disable while a write is pending or a timer gap needs review. A repeated identical Start request, even with a new operation ID, preserves the existing segment, start instant, audit and impacts instead of splitting the session. Intentional switches still close/open at one boundary.

Today counts unique scheduled tasks separately from planned blocks and actual sessions. Split reservations show Part 1 of 2 / Part 2 of 2 with times; they remain one task in the task list. Planned reservations use dashed edges, hatching and calendar icons; actual records use solid edges and recorded/live icons. The legend identifies original-plan dotted outlines separately. Existing accepted blocks, actual sessions and history are preserved; this update does not merge or delete the records created before the fix.

`pnpm verify` passed: four frontend tests, 24 core scenarios, three isolated fake-OZT scenarios, generated contracts and warning-free core Clippy. The new core regression verifies that repeated starts retain one continuous interval and exactly 30 minutes of credit, while a deliberate category switch still works. The extended browser replay passed in 8.6 seconds including startup: task-list stop/start, consistency across sidebar/inspector/timer, reload, task switching, a clock-independent lunch split with three tasks/four blocks, and separate actual-session counts. Browser screenshots also reproduce one task spanning two planned parts with the same controls. Native/compositor and live Zoho qualification below remain incomplete.

## Workspace update · 0.1.1

Dhyan approved the Workspace prototype before implementation. The update replaces the page-style shell with fixed desktop panes, an independently scrolling center, a persistent activity timer, task/activity inspectors, resizable dividers and remembered presentation preferences. Ctrl+K command/task search, Ctrl+Shift+I capture, pane shortcuts and theme selection are implemented. The native window uses real Tauri minimize/maximize/close/drag operations with narrow window-only permissions; browser previews omit those controls. The running-timer close safeguard uses an app dialog rather than browser confirmation boxes.

The UI regression now also exercises command focus/search/Enter, quick capture by keyboard, Escape, task-inspector selection, sidebar/inspector toggles, keyboard pane resizing, preference retention after reload, light/dark appearance, fixed timer position during scrolling and the 1000×700 minimum desktop layout, including a single-row toolbar and secondary-action menu. A separate display-layout unit test ensures short actual records remain selectable without changing their source timestamps.

Live schedule review exposed a pre-existing millisecond-rounding defect: reservations spanning a break could be rejected or gain a spurious extra second. Calendar-capacity checks and accepted reservations now retain millisecond precision; a focused core regression verifies that a live preview applies without adding another block.

These checks do not qualify every native/compositor interaction. The remaining release gates listed below, including live Zoho, still apply.

## Delivered behavior

- Separate native Tauri 2 application and SQLite database; no login needed for local tracking.
- Projects/tasks, original and revised commitments, remaining-effort checkpoints and optional low/high scenarios.
- Atomic timer switches, nested interruptions, explicit recovery, manual entries, overlap splitting/correction and restart/suspend gap review.
- Calendar-aware day/week plan, fixed reservations, baseline outlines, preview/apply/undo, pointer and keyboard move/resize and numeric split/edit controls.
- Immutable audit and impact records, daily report editing/snapshots, CSV/JSON/Markdown exports, checked SQLite backups and restore.
- Optional isolated OZT process adapter, task import, reviewed date portions, aggregate rounding, durable handoff markers and conservative uncertainty/reconciliation states.

## Automated checks

| Command | Observed result |
| --- | --- |
| `pnpm verify` | Formatting, TypeScript/Vite production assets, 4 frontend unit tests, Rust tests and warning-free core Clippy passed. The latest Rust run has 27 core scenarios, 3 fake-OZT integration scenarios and 1 generated-contract check. |
| `pnpm test:e2e` | One multi-step browser workday replay passed against the actual Rust engine and fresh SQLite database (latest explicit-scheduling run: 9.6 s including startup). Covers onboarding, start/interrupt/resume/stop/reload, preview/apply/cancel, keyboard move and pointer resize, report snapshot retention, private-context exclusion, project filtering, CSV and backup. |
| `node scripts/tool.mjs cargo test --release --no-default-features volume_budget -- --ignored --nocapture` | Passed on 10,000 open tasks and 100,000 historical segments; 20 captures, p95 211.87 ms, median 195.53 ms. Day snapshot 25.12 ms; report 140.30 ms. Raw result: `performance.json`. |
| `pnpm desktop:build` | The final 0.1.3 native release binary and x86_64 AppImage built successfully. Final checksum is in `release.json`. |

The volume test includes transaction, full forecast, day snapshot and JSON serialization. It does **not** measure WebKit rendering/input latency or establish a universal hardware guarantee. The benchmark intentionally leaves all 10,000 tasks open. Internal immutable history uses shared references; journal writes do not rebuild a full identity map on every capture. Snapshots bound the displayed audit/impact tail while full records remain persisted.

Target: Intel Core i7-14700HX, 28 logical CPUs; Linux 7.2.11-1-cachyos x86_64; Node 24.22.0, pnpm 12.14.0, Rust 1.99.1; GTK 3.24.52, WebKitGTK 4.1 2.54.1; bundled SQLite 3.51.3. Rust/SQLite work runs on blocking workers. Native OZT process I/O releases the database mutex; a fake 1.5-second external operation was tested concurrently with a local capture under 250 ms.

## Native package evidence

The final 0.1.3 AppImage passed an isolated startup check under a private D-Bus session with fresh data/cache directories. It remained running, created schema version 1, contained zero entity records and passed SQLite integrity checking. The test process group was terminated afterwards. Native interaction/compositor qualification remains separate.

The 0.1.2 AppImage also passed a private-D-Bus startup smoke check with a fresh isolated data/cache directory. It remained running, created schema version 1, had zero entity records and passed SQLite integrity checking. The test process group was terminated afterwards. The smoke observer reads the actual `open-work.sqlite` file, `schema_versions` and `entities`; initial observer attempts assumed a `.db` extension/table and were corrected without modifying application data or code. This is startup evidence, not native interaction qualification.

The 0.1.1 AppImage also passed an isolated startup smoke check with a private D-Bus session and `.dev-data/native-workspace-smoke/` data/cache directories, alongside the existing development app. Its process remained running and its version-1 SQLite database passed integrity checking with zero real records. The isolated bus emitted desktop-portal/accessibility service warnings; this is not qualification of native focus/window-control behavior. The test process group was terminated afterwards.

A delayed AppImage-runtime fetch during bundling was resolved by caching the official x86_64 runtime, verified against its published SHA-256 (`617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46`). The build runner reuses this optional local cache through `LDAI_RUNTIME_FILE`; a repeat bundle completed successfully. TLS verification remained enabled.

The AppImage was launched directly without a development server requirement, with `XDG_DATA_HOME` pointing at a generated `.dev-data/native-smoke/` directory. The main process and WebKit child processes remained running; it created schema version 1 and passed database integrity checking. No real workspace records were written. The test process was stopped afterwards. This establishes a startup smoke check, not native UI acceptance of the full workflow.

Bundling initially timed out downloading official Tauri tools. Retrying the same official downloads over IPv4 succeeded; cached tools are local to `.build-cache/` and excluded from Git. No TLS protections were bypassed. Production assets contain no development bridge.

## Plan acceptance coverage

**Verified** means the specified calculations/invariants have focused automated evidence. **Partial** identifies the missing part of the original scenario. **Pending** requires a native/environment/live exercise. These are not waived requirements.

| IDs | State and evidence / remaining check |
| --- | --- |
| A01 | Partial: standalone browser replay and native startup pass without OZT/account; packaged full workflow under blocked networking pending. |
| A02–A04 | Verified: durable receipts/stale request tests, atomic switches and nested exclusive resume chain. |
| A05 | Partial: explicit recovery and reference totals pass; resume-note-specific native flow needs review. |
| A06 | Partial: rejected transaction rollback and restart persistence pass; process-kill fault injection around commit pending. |
| A07 | Partial: restart enters gap review and CSV excludes open gaps; physical suspend/overnight native exercise pending. |
| A08–A09 | Verified: overlap corrections/splits retain originals; backdated checkpoint credit is not duplicated. |
| A10 | Verified in core: zero remaining stays unfinished with no invented finish; native review messaging needs qualification. |
| A11 | Verified: 11:55 finish and 55 working minutes of shift for the reference support/recovery scenario. |
| A12 | Partial: deadline/shift calculations implemented; exact separate slack reference case not yet recorded as a focused test. |
| A13 | Verified: weekend capacity skips non-working time; working and elapsed deltas are separate fields. |
| A14 | Partial: fixed meeting and default break/calendar calculations pass; explicit holiday matrix still pending. |
| A15 | Partial: empty workdays/zero remaining have explicit unknown/conflict results; full impossible-pin/horizon matrix pending. |
| A16–A17 | Partial: browser preview/cancel and core buffer-versus-effort tests pass; cross-day native gesture exercise pending. |
| A18 | Verified: stale workspace versions are rejected before applying a revision; the browser regression also confirms that Apply uses the reviewed preview version after a concurrent change. |
| A19 | Partial: signed incremental impacts and immutable correction history exist; complete estimate-overrun/correction/undo ledger matrix pending. |
| A20 | Partial: browser keyboard move, pointer resize and numeric split controls implemented; native gesture/focus equivalence pending. |
| A21 | Verified: exact two-date portions preserve the source interval. |
| A22 | Partial: ambiguous DST local input rejected and heartbeat clock/gap review implemented; physical/manual clock-jump exercise pending. |
| A23 | Partial: rejected SQL transaction leaves state/audit unchanged; disk-full and locked-database fault injection pending. |
| A24 | Partial: exclusive report totals and provisional/approximate labels tested; full nested partial-day matrix pending. |
| A25 | Verified: revised commitment retains the original deadline and baseline blocks. |
| A26 | Partial: edited report snapshot retention passes browser replay; correction-after-snapshot cross-check pending. |
| A27–A28 | Verified: three 20-second records round once to one minute; 23:50–00:20 exports as 10/20 minutes. |
| A29 | Partial: duplicate source coverage is rejected and corrections flag allocations for review; full success/new-work/correction matrix pending. |
| A30–A33 | Partial: bounded parsing/version checks/profile identity checks/marker reconciliation implemented; exhaustive malformed-output/device-login/lost-stdout fixture matrix pending. |
| A34 | Partial: exit-zero pending and submitted-with-remote-ID outcomes pass isolated fixtures; mixed-batch fixture pending. |
| A35 | Partial: uncertain state blocks replay and unsafe pending queues block bulk sync; exhaustive timeout/5xx/stale-submission cases pending. |
| A36 | Partial: restore pauses allocations for reconciliation; remote-success-after-backup lifecycle exercise pending. |
| A37 | Partial: fixed argument arrays, bounded output and redacted errors implemented; adversarial process fixture matrix pending. |
| A38 | Partial: retirement and explicit absence reconciliation implemented; replacement-profile lifecycle test pending. |
| A39 | Pending: user-authorized live separate device login and reviewed sandbox submission. No real Zoho time logs created. |
| A40 | Partial: packaged launch smoke passes; fresh offline full workflow with no Node on runtime PATH pending. |
| A41 | Pending native qualification: second-instance quick-interrupt command exists; Hyprland shortcut, focus and multi-monitor scaling need exercise. |
| A42 | Partial: consistent backup/restore and tamper/schema rejection pass; full active-recording/incompatible-manifest matrix pending. |
| A43 | Partial: engine volume budgets pass on recorded hardware; end-to-end native input/render latency still unmeasured. |
| A44 | Partial: multi-step browser workday and core correction/midnight scenarios pass separately; one complete realistic native replay pending. |

## Remaining release work

1. Add the fault-injection, ledger and process-output fixtures identified above; close acceptance gaps without relaxing expected results.
2. Complete the native Hyprland/offline/suspend/multi-monitor replay and compare actual totals, commitments and signed impacts.
3. Perform the separate user-driven OZT device login and one reviewed low-risk remote batch. Until then, label OZT integration experimental and fixture-tested.
4. Keep schema 1–4 upgrades and recovery qualified as changes continue; incompatible future schemas remain rejected and preserved.

There is no automatic scheduled backup policy yet; use Settings to create explicit snapshots. The current audit/impact view is limited to the latest 200 entries and task search to 100 matches; JSON export retains complete history. The first implementation provides local history, not tamper-proof evidence. No direct Zoho connector, colleague account system or additional platform qualification is included.

## OZT preservation

Read-only recheck after implementation: source HEAD remains `cd57dbe55d1e7931ec66d6afcdb117116014cf29`. Its working tree still contains the same pre-existing `AGENTS.md` type change and `AGENTS.md.bak.20261029-233456` untracked file. No OZT executable or normal profile was used by tests; fixtures use private temporary directories. OZT code and its normal configuration/timer/queue were not modified.


## Movable breaks and duration editing — 0.1.4

Seven focused Rust scenarios verify default move-after-task behavior during an active task, fixed-time break splitting with opt-in deadline extensions, extension/contraction with estimate checkpoints, audited break edit/removal and safe undo, pinned conflicts, schema 1 backup/restore/upgrade preservation, and injected upgrade rollback. Original commitments and actual records are unchanged by planning.

The browser workflow adds and cancels breaks, verifies Coffee 20m and Lunch 40m defaults, applies both overlap choices, declines and accepts deadline extensions, edits and removes chips, extends/contracts task effort, and uses pointer resize/drag and keyboard movement. Minimum-width layout is checked separately. This is browser evidence against the real Rust store in a private fixture directory, not native WebKit gesture qualification. The full native/live gaps above remain open.

Final verification: `pnpm verify` passed (5 frontend tests, 27 core cases, 7 break/migration cases, 3 isolated OZT fixtures, generated DTO validation and Clippy); the final browser replay passed both workflows in 13.8 seconds including startup. The unchanged release volume fixture (10,000 tasks and 100,000 segments) passed: capture p95 38.98 ms, day view 21.41 ms, report 127.78 ms. The 0.1.4 AppImage started under a private D-Bus session and temporary app-data directory, remained running, created schema 2, and passed SQLite integrity with zero entity records. Only that smoke process group was stopped. Native window interactions and live Zoho remain unqualified.

## Started break/task resizing — 0.1.5

Started break chips now accept end-handle resizing. Started and overrun task reservations use the same live lower bound. Pointer movement, release and Shift+arrow controls clamp the proposed end to the current time rounded up to the next minute, while Rust rejects an end before its own current time. Apply checks the clock again: an expired review fails atomically instead of saving an end in the past. Started flexible breaks retain their accepted start and preferred-start evidence rather than being moved again by the overlap resolver. Exact break editing locks the started time. Actual timer records, original commitments and the existing optional effort/deadline review rules are preserved. Schema stays at 2.

`pnpm verify` passed: 8 frontend tests, 27 core scenarios, 10 break/migration scenarios, 3 isolated OZT fixtures, generated contracts and warning-free Clippy. The three added Rust regressions cover ongoing flexible break extension/contraction (including the exact-now boundary), unchanged starts/actuals, rejected backdated edits and atomically rejected expired break/task reviews. Three frontend tests cover the shared resize boundary and positive future intervals.

All three browser workflows passed in 21.3 seconds including startup. The added workflow waits for real time to pass the accepted start, starts actual task/break timers, drags both ends longer and shorter, drags past now, cancels/applies/reloads, checks the started-time lock, exact edit and keyboard resize, and verifies actual segment records are unchanged. It uses a synthetic private database and a calendar timezone that keeps the live gesture targets near midday. The older raw-pointer test now waits for Apply to finish before beginning its next drag. These checks are browser/Rust evidence; native WebKit/compositor gesture qualification remains pending.

The unchanged release volume fixture passed again: capture p95 40.44 ms, day view 22.66 ms and report 133.30 ms for 10,000 tasks and 100,000 segments. The 0.1.5 AppImage started under a private D-Bus session and temporary app-data folder, stayed running, created schema 2 and passed SQLite integrity with zero entity records. Only its owned smoke-test process group was stopped. Packaged startup evidence is recorded in `release.json`; the broader native/offline/suspend/live-Zoho gaps above remain open.

## Task grips and actual-time corrections — 0.1.6

Planned and Actual task blocks have visible bottom grips, including short intervals and compact week views. A completed actual record supports body move and end resize with five-minute pointer/keyboard steps. Dragging opens the correction form with recorded/proposed values, requires a reason and preserves millisecond precision in unchanged fields. Rust validates positive past intervals and rejects overlaps; the original record is superseded, retained and linked to its replacement. Actual totals and remaining effort recalculate, while accepted reservations and original commitments remain unchanged. Affected export allocations enter review. The correction form submits its captured workspace version so a concurrent write cannot be overwritten.

A running task's Actual grip adjusts its planned end and displays a dashed **Planned end** marker during dragging. The actual timer continues recording. The proposal uses the existing schedule review, optional effort/deadline choices and current-time floor. An unplanned live task can open Schedule task from the grip; closed actual corrections cannot create future actual work. No schema migration or OZT runtime changes are included.

`pnpm verify` passed with 10 frontend tests, 28 core scenarios, 10 break/migration scenarios, 3 fake-OZT scenarios, generated contracts and warning-free Clippy. The added Rust scenario exercises extension, contraction and movement, exact timestamps, superseded history, report/effort recalculation without duplicate credit, retained reservations/commitments, export review flags and stale/future rejection. Frontend interval tests cover duration-preserving moves and actual end limits.

All four browser workflows passed in 37.4 seconds including startup (run alongside release compilation). New coverage uses real pointer gestures on short Actual blocks, cancellation, extension/contraction/movement, unchanged accepted plans, original timestamp precision, overlap and concurrent-write rejection, reload and week-view handles. The live workflow also drags the Actual handle both ways and verifies the actual segment records are unchanged. Screenshots were inspected for visible grips and short-record layout. This is browser/Rust fixture evidence, not native WebKit gesture qualification.

The unchanged release volume fixture passed: capture p95 39.34 ms, day view 23.77 ms and report 140.04 ms for 10,000 tasks and 100,000 segments. The 0.1.6 AppImage started and stayed running in a private D-Bus session with temporary app data; schema 2, SQLite integrity and zero entity records were verified. Only its owned smoke-test process group was stopped. Packaged startup evidence is recorded in `release.json`. The native gesture, offline/suspend and live Zoho qualification gaps remain open.

## Opt-in deadline timers — 0.1.7

New/Edit task offers **Standard task · manual stop** and **Auto-stop at deadline**. Auto-stop requires a future agreed due time and closes the current task timer at that exact instant, preserving original commitments and leaving the task open. Extending the agreed due time changes the cutoff; resizing a reservation alone does not. Expired tasks cannot restart or resume automatically. An unrelated interruption keeps running. A Rust background worker checks once per second independently of renderer timers; the frontend also wakes at the deadline and listens for worker changes.

Restart/sleep/clock gaps keep explicit recovery review. Confirming work through an expired task's gap closes at its deadline; stopping at the heartbeat or leaving the gap never restarts expired work. Failures preserve the active segment and audit atomically and surface a worker error. Stop history records the exact boundary and a distinct reason. Standard/manual tasks retain their previous behavior. Schema 3 upgrades back up modified/populated workspaces and preserve manual defaults; earlier builds reject the new schema. The timeline also expands to include after-hours records, which the Saturday regression run exposed outside the old fixed display window.

`pnpm verify` passed with 10 frontend tests, 29 core scenarios, 8 new deadline/worker/migration scenarios, 10 break/migration scenarios, 3 isolated OZT fixtures, generated contracts and warning-free Clippy. Coverage includes exact subsecond cutoff, one durable stop, unchanged task status/commitment, changing deadlines and timer mode, interrupted/expired resume behavior, all three recovery resolutions, failed-stop rollback/retry, schema-2 backup/restore/default preservation and injected upgrade failure. The same background-worker function used by Tauri closes a timer in a real-time test without renderer requests.

All five browser workflows passed in 55.4 seconds including startup while other checks/builds ran. The new workflow creates the task type through the form, verifies required Due by and the timer cutoff label, observes a real-time automatic stop and UI refresh, checks exact end/audit/open task, rejects expired restart, and switches back to manual tracking. The deadline-type dialog screenshot was inspected. The unchanged release volume fixture passed at capture p95 75.07 ms, day view 38.87 ms and report 258.82 ms for 10,000 tasks/100,000 segments. The 0.1.7 AppImage started and remained running under a private D-Bus session with temporary app data, created schema 3 and passed SQLite integrity with zero entity records. Only its owned smoke-test group was stopped. Packaged startup evidence is in `release.json`; full native hide/suspend/compositor and live Zoho qualification remain pending.

## Date-based sidebar and Settled — 0.1.8

Each project groups tasks by the first planned date on or after the selected timeline date, using the workspace timezone. The accepted plan is used when available; otherwise the sidebar follows the same forecast fallback as the timeline. Tasks with several planned blocks appear once under their first remaining date. Tasks without a reservation stay in Unscheduled. Completed tasks and tasks with all planned blocks before the selected date appear in Settled, with their project names and existing inspect/start controls. This is presentation only: task status, commitments, actual records and audit history are preserved. Schema remains at 3.

On 2 November, `pnpm verify` passed with 13 frontend tests, 29 core scenarios, 8 deadline/worker/migration scenarios, 10 break/migration scenarios, 3 fake-OZT scenarios, generated contracts and warning-free Clippy. All five browser workflows passed in 31.9 seconds including startup. Added checks cover date grouping, a multi-day task appearing once, unscheduled/completed/previous-date placement, forecast fallback and navigation to the following day and back. The 0.1.8 AppImage passed an isolated private-D-Bus startup check with schema 3, SQLite integrity and zero records; only its owned test process group was stopped.

On 16 November, a separate synthetic browser preview verified current/future/unscheduled/settled groups, selecting an open settled task, search across groups and the 1000 × 700 minimum layout. Both normal and compact screenshots were inspected and included with the build. These layout screenshots use a synthetic response fixture; they are distinct from the earlier browser workflows against the real Rust store. Existing native/compositor and live Zoho acceptance gaps remain open.

The unchanged release volume fixture also passed on 16 November with 10,000 open tasks and 100,000 historical segments: capture p95 35.41 ms, day snapshot 21.57 ms and report 150.21 ms. This measures the Rust transaction/forecast/snapshot/serialization path, not sidebar rendering latency. The packaged artifact checksum was rechecked before delivery.

## Collapsible projects and task sections — 0.1.9

Projects in active work and Settled now share one disclosure layout. Each project can collapse independently and contains Scheduled (initially open) and Unscheduled (initially closed). Date headings have line dividers. Active scheduled dates retain their existing first-remaining-date grouping; settled scheduled work is grouped by its last reserved date, most recent first. Completed tasks without reservations appear under settled Unscheduled. The separate list icon opens the existing project task filter. Empty sections have explicit labels and zero counts.

Collapse preferences are saved locally per project, section and active/settled location. Search temporarily reveals matching collapsed groups and clearing it restores browsing preferences. Buttons expose expansion state and the controlled panel, support Enter/Space, and retain task selection/start/stop controls. This update changes presentation only and needs no migration; schema remains 3.

On 16 November, `pnpm verify` passed with 14 frontend tests, 29 core scenarios, 8 deadline/worker/migration scenarios, 10 break/migration scenarios, 3 isolated OZT fixtures, generated contracts and warning-free Clippy. All six browser workflows passed in 35.4 seconds including startup against the real Rust store in private fixture data. The added workflow checks default states, mouse and keyboard collapse, independent preferences after reload, search disclosure and restoration, inspecting settled backlog, multiple settled date dividers, project filtering and unchanged task/plan/actual/audit records. Normal and 1000 × 700 screenshots were inspected. The existing backend volume evidence in `performance.json` is unchanged from 0.1.8; this is a frontend-only update. Native/compositor interaction and live Zoho qualification gaps remain open.

The 0.1.9 AppImage built successfully and passed the isolated private-D-Bus startup check. It remained running with schema 3, SQLite integrity `ok` and zero fixture records. Only the owned smoke-test process group was stopped. The delivery copy's checksum is verified against `release.json` and `SHA256SUMS`.

## Automatic task starts, Unsettled and task menus — 0.1.10

New task creation offers **Start at** with **Schedule automatically** enabled by default. Saving reserves available work from that time without another schedule dialog or starting actual tracking. Existing accepted reservations and fixed events retain their times; flexible breaks follow continuous work. A passed start today uses the next available slot. Future starts also reserve time immediately. Unscheduled is an explicit opt-out; forecasts alone no longer populate the Planned lane or sidebar Scheduled section. The first automatic reservation preserves a baseline. Reviewed moves update the task's work date, and undo restores it alongside the reservation.

The sidebar uses intended work dates. Earlier unfinished tasks appear in **Unsettled**, with date dividers and independent collapsible projects/Scheduled/Unscheduled controls. Passing a date does not complete or silently replan work. The Today view follows the calendar day across midnight while an explicitly selected historical date remains selected. **Settled** contains completed work. Each sidebar task has a keyboard-accessible three-dot menu for editing, rescheduling, settling/reopening, status, priority and confirmed deletion. Settle marks completed, closes only its running timer and releases future reservations. Blocked work cannot start. Deletion hides the task from current lists while retaining recorded work, allocations, reports, original commitments and audit evidence. Settled tasks retain their scheduled date even when their future reservation was released.

Schema 4 introduces planned start and creation/settlement/deletion dates. Modified/populated databases receive a consistent pre-upgrade backup. Legacy accepted reservations supply the initial start; otherwise the latest estimate checkpoint supplies a date because schema 3 did not record creation separately. Open legacy work dated today is reserved when the accepted calendar has capacity. Completed backlog stays unscheduled. Earlier unfinished work stays Unsettled. Upgrade and restore support schemas 1–3; unsupported databases remain preserved. Failed schema-4 writes roll back task rows, metadata and audit together.

Verification passed with 16 frontend tests, 29 core scenarios, 8 deadline/worker/migration scenarios, 10 break/migration scenarios, 8 task-planning/lifecycle/migration scenarios, 3 isolated OZT scenarios, generated contracts and warning-free Clippy. New core checks cover non-destructive automatic allocation, start ordering/idempotence, future work, flexible breaks, baseline retention, schedule-date undo, settled/deleted timer history, saved reports, unrelated running work, rejected-write rollback, schema-3 backup/restore and upgrade failure, and completed legacy backlog. Frontend checks cover timezone work dates, previous-date unscheduled work, intended date versus displaced reservation, hidden deleted tasks, and clearing future scheduling while keeping historical reservations.

All seven browser workflows passed in 45.6 seconds including startup against the real Rust store in private fixture data. The added workflow creates two tasks through the form, verifies automatic reservations without timer records or moving existing work, exercises menu keyboard focus/Escape, priority/status changes, settling while recording, next-day Unsettled dividers, delete cancellation/confirmation and retained actual records. Normal and 1000 × 700 menu screenshots were inspected. The unchanged volume fixture passed with 10,000 tasks/100,000 segments: capture p95 39.09 ms, day snapshot 23.06 ms and report 137.38 ms. This is backend/browser evidence; native compositor gestures, physical midnight/suspend behavior and live Zoho remain unqualified.

The final 0.1.10 AppImage passed an isolated startup check under a private D-Bus session and temporary app-data/cache folders. It stayed running, created schema 4, passed SQLite integrity with `ok`, and contained zero fixture records. Only the owned smoke-test process group was stopped. The delivered copy's size and checksum match `release.json` and `SHA256SUMS`; normal app data and OZT were not used.

## Default auto-start and deadline stopping — 0.1.11

New task forms default to **Auto-start timer** enabled and **Auto-stop at deadline**. Due by is required for this type and must be in the future; the app does not invent a commitment from the estimate. Automatic scheduling remains a separate choice. Disabling scheduling disables Auto-start. Existing tasks retain their task type and keep Auto-start disabled on upgrade. The inspector shows a pending start, waiting for the current activity, running, or no pending start.

The Rust timer worker starts an armed task at its accepted reservation when the app is running and no other activity is active. A busy task/interruption/break is preserved; the pending start waits while its reservation and deadline remain valid. Actual recording begins at the observed start, never at a backdated reservation boundary. Starts run once. Manual start consumes the pending start; manual stop does not rearm it. Explicit future rescheduling or disabling/re-enabling Auto-start can arm another start. Blocking, settling or deleting cancels it. Startup, clock/suspend gaps, expired reservations and expired deadlines skip missed starts with audit evidence. Unresolved timer gaps block automatic starting. The worker resets its elapsed-time reference after beginning from idle, so old idle time cannot become a false recovery gap.

Schema 5 adds the permission and pending start while retaining original commitments, actual records and existing timer choices. Modified/populated workspaces receive a consistent pre-upgrade backup. Numbered upgrades and restore accept schemas 1–4; failed upgrade writes roll back and unsupported databases remain preserved. Future armed starts survive restart and current-schema restore; past starts are skipped without invented work.

`pnpm verify` passed with 16 frontend tests, generated contracts, warning-free Clippy, the existing 29 core/8 deadline/10 break/8 task-planning/3 isolated OZT scenarios, eight new auto-start scenarios and one idle-time regression. New checks cover the real worker starting and stopping without renderer requests, waiting without preemption/backfill, no restart after manual stop, off/blocked/unscheduled choices, restart/recovery/clock/expired-deadline and expired-reservation handling, durable future starts and restore, reviewed moves/undo, rejected-write rollback/retry, and schema-4 backup/restore/upgrade failure. The idle regression simulates elapsed monotonic idle time without a long sleep.

All eight browser workflows passed in 55.3 seconds including startup against the real Rust store in private fixture data. The added workflow checks both defaults and required Due by, saves a live auto-start task, observes its timer and exact current start, stops it manually, reloads without a restart, changes it to manual settings, verifies unchanged recorded segments and fresh new-task defaults, and disables scheduling. The form screenshot was inspected. A focused rerun checks this form workflow against the final idle-time fix. The unchanged release volume fixture passed with 10,000 tasks/100,000 segments: capture p95 36.59 ms, day snapshot 23.84 ms and report 129.54 ms. Native background/suspend/compositor behavior and live Zoho remain unqualified; the real worker test is Rust evidence rather than full native interaction qualification.

The final 0.1.11 AppImage passed an isolated packaged startup check under a private D-Bus session with temporary app data and cache. It remained running with schema 5, SQLite integrity `ok` and zero fixture records. Only the owned smoke-test process group was stopped. The delivery copy's checksum and size match `release.json` and `SHA256SUMS`. Normal app data and OZT were not used.

## Linked due time and remaining effort — 0.1.12

New/Edit task places Remaining effort beside Due by. New forms calculate the initial due time from Start at plus remaining minutes. Editing effort or Start at recalculates Due by; choosing Due by recalculates effort. A past or absent start uses the next whole minute, so remaining work is not measured from a historical start. Arithmetic uses real elapsed time in the workspace timezone; availability, accepted reservations and forecast finish remain separate. Zero/negative/oversized values retain the existing creation/edit validation, and ambiguous/nonexistent picker times are rejected. Existing task values are preserved on opening. Clearing an optional deadline preserves effort. Save revision confirms both displayed values with a reason and retains originals; Cancel changes nothing. Schema remains 5.

The Rust draft command does not save the form or revise estimates/commitments. React ignores outdated replies and disables saving during calculation or validation errors. An asynchronous-response regression delays an older calculation until after the latest edit and verifies that the saved pair is still the latest one. Date/number controls share a height and stay adjacent at the 1000 × 700 desktop minimum.

`pnpm verify` passed on 0.1.12 with 16 frontend tests, the existing core/worker/migration/integration scenarios, four new task-timing scenarios, generated contracts and warning-free Clippy. The added core checks cover both directions, Asia/Kolkata conversion, midnight/weekend elapsed time, passed/absent starts, minute boundaries, invalid ranges, spring DST elapsed time, ambiguous/nonexistent picker times and draft purity. All nine browser workflows passed in 54.1 seconds including startup against the real Rust store in private fixture data. The new workflow covers initial due calculation, effort/due/start edits, next-day rollover, invalid/empty input, blocked save, out-of-order replies, side-by-side placement, persisted revisions, original estimate/deadline retention, cancellation and clearing an optional due time. Normal and minimum-size screenshots were inspected. Existing scheduling and deadline workflows were updated for the intentionally linked editor; the independent-domain deadline conflict is seeded through Rust.

The unchanged release-mode volume fixture passed with 10,000 tasks/100,000 historical segments: capture p95 37.97 ms, day snapshot 23.83 ms and report 127.86 ms. The 0.1.12 AppImage built and passed an isolated startup check under a private D-Bus session with temporary data/cache directories. It remained running, created schema 5, passed SQLite integrity with `ok` and had zero fixture records. Only the owned smoke-test process group was stopped. The delivery copy's size and checksum match `release.json` and `SHA256SUMS`. Normal app data and OZT were not used. Full native compositor/suspend interaction and live Zoho qualification remain incomplete; browser gestures and packaged startup do not replace those checks.

## Continuous resizing and rescheduling — 0.1.13

The screenshot's extra cards had two reproducible causes: leftover effort was appended as another manual continuation, and per-segment/whole-second truncation could leave a fractional second after a live reservation. Repeated reviews retained those pieces. Editing an earlier piece could also overlap its old continuation or leave it behind at the previous location after a move.

Planner arithmetic now credits elapsed milliseconds before rounding display seconds. Adjacent generated continuations rejoin their reservation during preview, and Apply stores the reviewed result. Existing plan/audit history and original baselines remain intact; Undo can restore the prior fragmented plan. Explicit splits, pinned boundaries and actual gaps remain separate. A deliberately moved future continuation is retained, including legacy placements whose saved start differs from the generated identity; new deliberate moves receive explicit identities. Automatic displacement updates derived identities at their new boundary. Task-time edits recompute the edited task's derived remainder without retaining an overlapping old tail. Current report category totals also aggregate milliseconds before converting to seconds, without rewriting source segments or saved reports. Schema stays at 5.

The review shows the resulting block count and distinguishes a requested end from an unchanged estimate that still needs later capacity. Positive sub-minute reservations display <1m. Enter now prevents its default action while opening the editor, so it cannot immediately submit the newly focused form.

`pnpm verify` passed on 0.1.13 with 16 frontend tests, the existing core/worker/migration/integration scenarios, six new schedule-continuity scenarios, generated contracts and warning-free Clippy. Four of the new regressions failed against 0.1.12 before the fix. They cover repeated fractional-second live review/apply, exact finish/remaining capacity, legacy-fragment repair with preview purity/undo/reopen, resizing/moving a fragment, explicit splits, pins, fixed-event gaps, deliberately moved legacy/new reservations, and combined sub-second credit/current report totals. Actual segments, baselines and original deadline values stay intact.

All ten browser workflows passed in 57.3 seconds including startup against the real Rust store in private fixture data. The new workflow expands a task twice, checks another underallocated task remains one continuous card, cancels and applies rescheduling, opens the time editor with Enter, explicitly splits a task and retains that split through review/reload, preserves effort/actual history and labels a real 15-second reservation <1m. The live-task workflow now rejects adjacent fragments and rounding tails after both lane handles are used. A screenshot of the resulting continuous cards was inspected. The existing break-duration expectation now follows the full joined card rather than an earlier partial card.

The final 0.1.13 AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories. It remained running, created schema 5, passed SQLite integrity with `ok` and contained zero fixture records. Only the owned smoke-test group was stopped. Normal app data and OZT were not used. Full native compositor/suspend and live Zoho qualification remain incomplete; browser gestures and packaged startup are separate evidence.

The unchanged release-mode volume fixture passed on 10,000 tasks/100,000 segments: capture p95 39.83 ms, day snapshot 24.03 ms and report 127.07 ms. The delivered artifact's size and checksum match `release.json` and `SHA256SUMS`.

## Visible task resizing — 0.1.14

The live Actual handle previously applied its delta from the current instant rather than the accepted planned finish. Its draft did not resize the Planned card, and both handles discarded their local preview when opening review. Meanwhile, the planner clipped an ongoing reservation's displayed start to the review instant, hiding part of the added height.

Both handles now display the draft geometry while dragging and the resulting proposal throughout review. Proposal cards have a distinct outline and Preview label; Cancel restores accepted geometry, and Apply retains the reviewed geometry after reload. The live Actual handle extends from the accepted planned finish while the actual record continues to display elapsed work. Rust retains the visible start of a reservation spanning the review instant, while future capacity, remaining effort and forecasts still use only its future portion. Preview remains read-only; actual records, original commitments, baselines and schema 5 remain preserved.

`pnpm verify` passed on 0.1.14 with 16 frontend tests, the existing core/worker/migration/integration scenarios, generated contracts and warning-free Clippy. The strengthened repeated-live-review regression failed against the previous planner before the fix; it now verifies the original start survives each review/apply. The break regression separately checks future capacity and the retained historical prefix. All 11 browser workflows passed in 59.5 seconds including startup against the real Rust store with private fixture data. Pointer coverage verifies Planned card growth during both lane drags, retained review geometry, unchanged accepted state before Apply, Cancel restoration, Apply/reload persistence, and unchanged actual records. The live handle's delta is asserted relative to its accepted planned finish.

The focused live-resize workflow passed again after scrolling its reloaded screenshot to the edited card. Dragging and applied screenshots were visually inspected. The final 0.1.14 AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories: it remained running, created schema 5, passed SQLite integrity with `ok` and contained zero fixture records. Only the owned smoke-test process group was stopped. The unchanged release-mode volume fixture passed on 10,000 tasks/100,000 segments: capture p95 58.51 ms, day snapshot 38.35 ms and report 228.61 ms. The delivery copy's size and checksum match `release.json` and `SHA256SUMS`. Normal app data and OZT were not used. Full native compositor/suspend and live Zoho qualification remain incomplete.
