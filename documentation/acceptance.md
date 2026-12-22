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

## Timer gap and deadline clarity — 0.1.15

An unresolved timer gap intentionally suspends automatic finalization until the user reviews unknown time. The persisted open interval was already excluded from credit after the heartbeat, but its Actual text still used the current wall clock, retained Live/Recording labels and could open an edit dialog by double-click despite disabled handles. Auto-start also incorrectly said Running during recovery. This made a paused interval appear to have overrun an auto-stop deadline.

Presentation now shares a frozen boundary and explicit paused/deadline labels across Actual, the activity list, timer strip, inspector and task lists. The recovery banner identifies the affected activity and last confirmed boundary. After the deadline it disables resuming and offers discard-at-heartbeat or explicit confirmation-until-deadline. Time editors remain unavailable until recovery is resolved. The inspector explains that changing reserved capacity alone does not change Agreed due. The Rust stopping, recovery, accounting and persistence rules remain unchanged, and no schema migration is needed.

`pnpm verify` passed on 0.1.15: 20 frontend tests, generated contracts, all existing core/worker/migration/integration scenarios and warning-free Clippy. Four added unit cases cover freeze across later clocks/deadlines, pending worker cutoff, manual/general gaps, corrected closed records and input immutability. All 12 browser workflows passed in the reported 1.8 minutes including startup while verification/build ran concurrently. The new workflow creates an isolated active-timer backup and restores it through the real Rust store to trigger recovery. It checks paused state before the deadline, no editable gap record, expired deadline labels, frozen displayed times/elapsed duration even with a later browser clock, disabled resuming, task/auto-start labels, discard at the heartbeat and confirmed exact deadline closure with an audit and open task. This is fixture evidence; it does not simulate physical suspension of the native package.

The backend volume fixture is unchanged from 0.1.14, whose recorded performance.json is retained: capture p95 58.51 ms, day snapshot 38.35 ms and report 228.61 ms on 10,000 tasks/100,000 segments. No new backend performance result is claimed for this presentation-only change. Native compositor/suspend and live Zoho qualification remain incomplete.

The gap screenshot was inspected in the full fixture workspace and after a focused fresh-data rerun (passed in 21.2 seconds including startup), where the frozen Actual time, amber label, inspector and recovery buttons are unobstructed. The final 0.1.15 AppImage built and passed isolated startup with a private D-Bus session and temporary data/cache directories. It stayed running, created schema 5, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivery copy's size and checksum match release.json and SHA256SUMS. Normal workspace records were inspected read-only to distinguish the reported tasks; no normal data or OZT was modified. Packaged startup does not establish native suspend/compositor qualification.

## Full-day timelines — 0.1.16

Snapshots previously used the configured working window plus a one-hour buffer, widening only when an existing record required it. They now always expose the selected local date from midnight to the following midnight. Day and Week render the entire range, including empty/non-working dates; the closing axis label is 24:00. The center pane scrolls independently of the fixed activity timer. Calendar availability, automatic scheduling, forecast calculations and persisted work records are unchanged; schema remains 5.

`pnpm verify` passed with 20 frontend tests, 30 core scenarios, the existing worker/migration/integration scenarios, generated contracts and warning-free Clippy. The strengthened after-hours regression checks the same complete range before and after adding work. An added regression checks empty/non-working days, Asia/Kolkata midnight boundaries, 23/25-hour New York daylight-saving dates and workspace/calendar immutability. All 12 browser workflows passed in the reported 1.8 minutes including startup during release compilation. Axis checks cover 00:00–24:00 and 25 markers on normal days, all seven Week columns, reaching both ends by scrolling and the fixed timer position. An initial replay's break pointer target was outside the viewport after the range expanded; scrolling to it before the gesture corrected the test. The final full replay passed. Start/end screenshots were visually inspected.

The unchanged release-mode volume fixture passed on 10,000 tasks/100,000 segments: capture p95 59.63 ms, day snapshot 36.80 ms and report 215.06 ms. The final 0.1.16 AppImage built and passed isolated startup with a private D-Bus session and temporary data/cache directories. It remained running, created schema 5, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test group was stopped. The delivered artifact's size and checksum match release.json and SHA256SUMS. Normal app data and OZT were not used. Full native compositor/suspend interaction and live Zoho qualification remain incomplete.

## Open at the current hour — 0.1.17

Today's Day and Week views now reveal the current-time marker when opened. Today and Go to today explicitly recenter even when the selected date is already today. The layout effect depends on the viewed range, mode and explicit focus request rather than changing snapshots or clock ticks, preserving manual browsing through refreshes. All 24 hours remain available; no stored work, calendar, estimates, deadlines or schema changed.

`pnpm verify` passed with 20 frontend tests, 30 core scenarios, existing worker/migration/integration scenarios, generated contracts and warning-free Clippy. All 13 browser workflows passed in the reported 1.9 minutes including startup while verification/release compilation ran concurrently. The added workflow controls the browser clock at 22:30 in Asia/Kolkata and verifies the marker is already visible on opening and reload, Today recentering, Day/Week switching, unchanged manual scroll through a clock advance and real heartbeat/snapshot refresh, and visible near-midnight time at 00:15. A focused run also passed before the full suite. The 22:30 screenshot was visually inspected. The backend is unchanged; performance.json retains the recorded 0.1.16 volume fixture rather than claiming a new measurement.

The final 0.1.17 AppImage built and passed isolated startup with a private D-Bus session and temporary data/cache directories. It remained running, created schema 5, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivery copy's size and checksum match release.json and SHA256SUMS. Normal app data and OZT were not used. Native compositor/window-focus and suspend interactions and live Zoho qualification remain incomplete; the startup smoke does not qualify those interactions.

## Project working periods and archive/restore — 0.1.18

Project availability can now inherit workspace hours or specify working weekdays, all-day/custom periods (including overnight shifts) and extra days off in the workspace timezone. All projects share a single free-time ledger. Requested work outside its project's period uses the next available window; hours changes may rebuild only that project's movable future reservations through review/apply. Intended future starts remain floors, other projects' accepted work and pins/started reservations stay retained, and unrelated backlog forecasts never become accepted reservations as a side effect. Effective baseline calendars preserve signed impact accounting independently of later calendar edits.

The project menu, task inspector and Settings expose project management and effective working hours. Names/colors can be edited; removal archives with an explicit review. Archive stops only its running activity, removes its resume entries, cancels pending starts and releases future reservations while preserving task statuses, actuals, commitments and saved reports. Restoration makes work available without automatically reserving or rearming old tasks, including tasks dated today. Schema 6 backs up modified/populated schema-5 workspaces before a transactional upgrade, preserves inherited availability and accepted work, and supports validated older backup restoration.

`pnpm verify` passed on 0.1.18 with 20 frontend tests, 30 existing core scenarios, 11 added project/calendar/lifecycle/upgrade/restore scenarios, existing timer/break/planning/integration suites, generated contracts and warning-free Clippy. Project fixtures cover late-evening placement and exact preview/apply boundaries, independent project calendars with exclusive time, overnight carry and holiday cutoff, DST elapsed capacity, future-start floors, pins/conflicts/stale review rejection, atomic write failure, archive timer/resume isolation, saved-report retention, restore without automatic rearming, unrelated backlog isolation, schema-5 migration rollback/backup/restore and current-schema project restoration. The performance fixture changed only to supply the new optional fields; its 10,000 open tasks, 100,000 segments, 20 samples and budgets remain unchanged. Release-mode results: capture p95 46.59 ms, day snapshot 28.72 ms and report 128.43 ms; raw values are in performance.json.

All 14 browser workflows passed in the reported 1.8 minutes including startup against the real Rust engine and private SQLite fixture workspace. The project workflow covers create, custom weekdays/period, read-only review/cancel, all-day rebuild, original deadline/baseline/actual preservation, Apply/reload, keyboard project menu, task-inspector hours, rename/color/overnight edit, archive, archived-list persistence and restore without timer rearming. The workflow passed again with fresh data in dark appearance in 13.0 seconds including startup. Review and 1000×700 archived-manager screenshots were visually inspected. An initial test exposed a missing explicit accessible selector label; that label was added before the passing runs.

The final 0.1.18 native binary/AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories. It remained running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivered AppImage's size and SHA-256 match release.json and SHA256SUMS. Normal workspace configuration was inspected read-only to diagnose the reported late scheduling; it was not changed. OZT was not used. Full native compositor/suspend interactions and live Zoho qualification remain incomplete; packaged startup and browser fixtures do not qualify them.

## Bottom history and one expanded project — 0.1.19

Unsettled and Settled now sit above the sidebar tools, start collapsed and remember explicit user choices. Their contents scroll independently while both history headings and Settings/Integrations remain accessible. The active list retains a minimum scrollable area in the compact layout. One presentation preference controls the expanded project across all scopes; previous per-project open flags cannot expand several projects on upgrade. Scheduled stays visible inside an expanded project; empty Unscheduled sections are omitted, as clarified by the user. Search reveals one matching project and its parent sections without overwriting the saved browsing state. Date dividers, task menus and section keyboard controls remain available.

`pnpm verify` passed on 0.1.19: formatting, production TypeScript/Vite assets, 20 frontend tests, the existing core/calendar/lifecycle/migration/integration suites, generated contracts and warning-free Clippy. All 14 browser workflows passed against the real Rust store with private SQLite fixture data, in the reported 1.3 minutes including startup. The strengthened sidebar workflow covers old multi-open preferences, at most one project across all scopes, persisted project/history/task-section choices, collapsed history defaults, hidden empty Unscheduled sections, retained Scheduled sections, search reveal/clear, date changes, keyboard toggles, task selection, fixed bottom position and accessible tools at 1000×700. It verifies unchanged workspace revision, tasks, accepted plan, actual records and audit history after browsing. The final compact-layout adjustment retained active-list space and passed the focused workflow again in 9.4 seconds including startup; final formatting and production build passed. Compact collapsed/expanded screenshots were visually inspected.

Existing browser scenarios were updated to open newly collapsed history/projects explicitly. A prior split fixture used the execution host's UTC date, which became the current local date after midnight and left an unchanged view query cached; the fixture now chooses the next weekday from the workspace timezone. Its original two-part reservation checks pass without changing planner behavior. No schema or backend behavior changed. performance.json retains the recorded 0.1.18 release-mode volume measurement; no new backend performance measurement is claimed for this presentation-only update.

The final 0.1.19 native binary/AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories. It remained running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivered artifact size and SHA-256 match release.json and SHA256SUMS. Normal workspace data and OZT were not used. Full native compositor/suspend interaction and live Zoho qualification remain incomplete; packaged startup does not establish those checks.

## Explain and repair skipped auto-starts — 0.1.20

Read-only diagnosis confirmed an auto-start moved after its agreed auto-stop deadline. The worker attempted it at the reserved boundary and correctly recorded a deadline skip. The review did not clearly prevent a silent unusable combination, and its extension option disappeared when work moved earlier or its forecast stayed unchanged while still beyond the cutoff. Task details showed only No pending start.

Shared planner previews now expose deadline extensions and a Rust-calculated blocked-auto-start flag. Explicit Schedule task and timeline reviews retain extension choices for the selected task even without a worsening forecast, plus affected other forecasts, while omitting unrelated unchanged choices. The renderer requires an extension or an explicit keep-deadline/skip choice when the proposed automatic start is blocked. Generic plan application now accepts optional reviewed extension IDs with the same validation as timeline edits. Due changes, reservations, pending starts and audit persist atomically; original commitments and actual records remain retained. Task details show upcoming deadline conflicts, passed cutoffs and the matching task-version skip reason. Disabled tasks, manual stops, running activities and timer gaps retain distinct states. No schema migration is needed; schema remains 6.

`pnpm verify` passed on 0.1.20 with 24 frontend tests, 30 existing core scenarios, 11 auto-start/worker/migration scenarios (three added repair/atomicity regressions), and the existing deadline/break/project/planning/integration suites, generated contracts and warning-free Clippy. New core fixtures reproduce an earlier move still after the cutoff, explicit extension followed by timer start and exact stop at the revised deadline, generic rescheduling after a real skip, no backfilled work, consumed manual stop, unknown extension rejection and injected persistence rollback. Four frontend cases cover future/equal cutoff conflicts, matching versus stale/unrelated skip evidence, normal manual stops, disabled/running/gap states and malformed display evidence.

All 15 browser workflows passed in the reported 1.7 minutes including startup, against the real Rust engine and private SQLite data. The added workflow passed first on fresh data in 27.6 seconds including startup, then in 21.5 seconds within the full suite. It moves work later and earlier, verifies the pre-start conflict label, requires an explicit keep-or-extend choice even for an unchanged forecast, observes the actual worker skip at its boundary with zero task actuals, shows the journal reason, previews/cancels a future repair, applies an explicit extension through Schedule task, and verifies the rearmed start, original deadline/baseline retention, no backfill and reload persistence. Existing browser scenarios make their keep-deadline choice explicitly when needed. The flexible-break regression retains its no-unrelated-extension assertion. The release-mode 10,000-task/100,000-segment volume fixture passed unchanged: capture p95 45.10 ms, day snapshot 33.47 ms, report 135.00 ms; raw values are in performance.json.

The final 0.1.20 native binary/AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories. It remained running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivered artifact size and SHA-256 match release.json and SHA256SUMS. Normal workspace records were inspected read-only to diagnose the skipped start; they were not changed or backfilled. OZT was not used. Full native compositor/suspend interactions and live Zoho qualification remain incomplete; packaged startup and browser fixtures do not qualify them.

## Deleted tasks stay out of Planned — 0.1.21

Read-only diagnosis found deleted tasks correctly tombstoned and absent from the sidebar, with past reservation prefixes still present in the accepted plan. Rendering those retained records on each new snapshot made tasks appear to return after creation or readjustment. Day and Week now filter deleted task IDs before laying out accepted/proposed planned cards, calculating visible counts/parts and drawing original-plan outlines. The rule handles previously stored prefixes without migrating or rewriting them. Actual sessions remain visible and inspectable; original baselines, task commitments, audit records and saved reports stay retained. Non-deleted task behavior and Rust scheduling are unchanged. Schema remains 6.

The added automated browser UI workflow failed against the old renderer because the deleted planned card remained after successful confirmed deletion. It passed with the fix on fresh data in 8.2 seconds including startup, then passed in 4.9 seconds within the full final suite after adding an explicit retained-Actual-card assertion. The workflow creates and starts a task through the UI, confirms deletion from its sidebar menu, verifies the past prefix remains stored but its card and original outline disappear, adds another task, resizes it with the keyboard, applies its reviewed plan, reloads and switches Day/Week. It verifies the deleted task remains tombstoned, actual session timestamps and saved reports stay unchanged, original baseline data survives, and the recorded Actual card remains visible. The full suite's 16 browser workflows passed in the reported 1.9 minutes including startup against the real Rust engine and private SQLite fixture data. The screenshot artifact uses synthetic data.

`pnpm verify` passed on 0.1.21: formatting, production TypeScript/Vite assets, 24 frontend tests, all existing core/calendar/timer/lifecycle/migration/integration scenarios, generated contracts and warning-free Clippy. This presentation-only change retains the recorded 0.1.20 release-mode 10,000-task/100,000-segment performance evidence; no new backend volume result is claimed.

The final 0.1.21 native binary/AppImage built and passed isolated startup with a private D-Bus session and temporary data/cache directories. It remained running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivery copy's size and SHA-256 match release.json and SHA256SUMS. Normal workspace records were inspected read-only for diagnosis and were not changed. OZT was not used. The visible browser control rejected access to the local preview under its URL policy; direct visible-tab testing could not be performed. Automated browser UI testing is recorded separately from that blocked action and from incomplete native compositor/suspend and live Zoho qualification.

## Timeline edits reserve only accepted work — 0.1.22

A lunch-only plan reproduced a separate planner defect from deleted-card rendering. Timeline edits evaluated every plannable task as future capacity, so unscheduled backlog and older unfinished work could delay the flexible break, appear as preview cards and become accepted reservations on Apply. Rust now scopes timeline evaluation to tasks with accepted reservations ending after the review anchor, plus the explicit task-time target. Both the edited candidate and the before-deadline comparison use that scope. Flexible break resolution, continuation allocation, forecast rows and deadline-extension options therefore exclude unrelated backlog. Apply recomputes the same result in the existing atomic transaction. Explicit whole-schedule review remains available separately. No schema migration is needed; original work dates/commitments, baseline snapshots and actual/report history remain retained.

Two added core regressions cover a lunch edit with expired accepted work and unscheduled backlog, flexible/fixed/removal choices, unchanged requested break start, preview purity, rejection and rollback of unrelated deadline extension, Apply/reopen retention, and resizing only an accepted task without reserving other backlog. The break-only fixture failed against the old planner with unrelated blocks. The added browser UI regression also failed against the old planner when dragging lunch's end created two task cards. With the fix it passed on fresh data in 9.8 seconds including startup; the final full-suite variant, including deliberate whole-schedule review, passed in 6.0 seconds. It covers pointer resize, unchanged lunch start, no task cards/rows or unrelated deadline options, Cancel purity, Apply, reload, removal, a reserved task's keyboard resize and the separately invoked whole-schedule review. Tasks, actual records, saved reports and original baselines are checked for retention. The review now explains the limited scope and shows No scheduled tasks are affected by this change when appropriate.

All 17 automated browser UI workflows passed against the real Rust engine and private SQLite fixtures in the reported 2.4 minutes including startup. `pnpm verify` passed on 0.1.22 with formatting, production TypeScript/Vite assets, 24 frontend tests, 12 planned-break/migration scenarios, all existing core/timer/project/planning/integration suites, generated contracts and warning-free Clippy. The unchanged release-mode fixture passed on 10,000 open tasks and 100,000 historical segments: capture p95 60.54 ms, day snapshot 38.20 ms and report 136.13 ms. Raw measurements remain in performance.json.

The final 0.1.22 native binary/AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories. It stayed running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivered package's size and SHA-256 match release.json and SHA256SUMS. The idle development preview on port 1420 was restarted with the current compiled backend and existing data; its child process was checked against the current executable. The separate port-1436 preview had an active timer and was kept running. No task or time data was edited to manufacture a repair. OZT and the normal native database were not used. Direct visible-browser control remained unavailable after the earlier URL-policy rejection; the evidence here is automated UI testing and packaged startup, not full native compositor/suspend or live Zoho qualification.

## Untracked effort does not become another reservation — 0.1.23

Read-only inspection of the reported native workspace's saved changes confirmed that resizing a new ticket appended elapsed, untracked minutes to a different task whose accepted reservation had already begun. That task remained eligible under the 0.1.22 reserved-task filter, so evaluating its full remaining effort still enlarged or split its accepted plan. Unpinned automatic reservations could also be recreated at different identities because timeline placements retained only manual/pinned blocks.

Timeline layout now uses all accepted future reservations. For break edits, each task's layout capacity is its already reserved future milliseconds; for task-time edits that limit applies to other tasks while the explicit target keeps its current estimate/revision choices. A separate effort-forecast pass uses the resulting blocks and resolved break times. Its speculative continuations do not become accepted preview blocks or displace flexible breaks. Deadline comparison uses the same calculation. Only real layout warnings are retained as layout changes; forecast shortfalls remain explanatory warnings. Ordinary whole-schedule forecasting stays unchanged. Actual records, source task estimates/dates/deadlines/versions, original baselines, intentional splits and pins remain protected; schema stays at 6. The task review explains the distinction. Previously saved unwanted blocks are retained for explicit Undo/rescheduling, not silently removed.

Two new core regressions cover repeated new-ticket resizing with an earlier untracked reservation spanning the review instant, fractional-second anchors, preservation of unrelated manual and automatic future blocks/identities, unchanged task records/baselines/actuals, Apply/reopen, and flexible/fixed break displacement of only reserved capacity. The first failed against 0.1.22 because it enlarged the earlier task and recreated a future automatic reservation. Both pass with the separate layout/forecast calculations. Existing deliberate-split, pin, actual-gap and budget checks remain passing.

The new browser UI workflow creates both tasks through the real form. The earlier task's timer stays off; the new ticket queues immediately after it with the default automatic timer type. Pointer resize visibly enlarges only the ticket. It verifies Cancel purity, two successive drags, explicit target deadline extension when offered, exactly one ticket block, exact earlier block start/end/identity and unchanged earlier task fields, no invented actuals, original commitments/report/baseline retention, and reload persistence. It passed on fresh data in 10.7 seconds including startup, then in 5.1 seconds within the full suite. All 18 automated browser UI workflows passed against the real Rust engine/private SQLite data in the reported 2.2 minutes including startup. The captured screenshot uses synthetic fixture data.

`pnpm verify` passed on 0.1.23: formatting, production TypeScript/Vite assets, 24 frontend tests, eight schedule-continuity scenarios, 12 planned-break/migration scenarios and all existing core/timer/project/planning/integration suites, generated contracts and warning-free Clippy. The unchanged release-mode 10,000-task/100,000-segment fixture passed: capture p95 49.34 ms, day snapshot 30.17 ms and report 138.89 ms; raw values are in performance.json.

The final 0.1.23 native binary/AppImage built and passed startup under a private D-Bus session with temporary data/cache directories. It stayed running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. The delivered artifact size and SHA-256 match release.json and SHA256SUMS. Normal native data was inspected read-only for diagnosis and was not modified or copied into source fixtures; OZT was not used. The user's running development session was not stopped by the agent. Automated UI and packaged startup evidence remain separate from unavailable direct visible-tab control and incomplete native compositor/suspend or live Zoho qualification.

## Accurate break/task boundaries and synchronized previews — 0.1.24

Read-only inspection of the reported native workspace found no saved overlap: coffee was reserved 16:45–17:05, with work ending at 16:45 and resuming at 17:05. Two renderer problems explained the presentation. Minimum-height rectangles inflated both short task reservations and break chips (a 20-minute break at 70 pixels/hour was rendered 40 pixels tall, representing about 34 minutes). During review, task cards used proposed blocks while the break lane and count still used saved breaks, so an added break was missing and an edited break could remain at its old position.

Planned reservations, original-plan outlines and breaks now use shared, clipped time-axis geometry. Compact labels fit short spans; very short reservations/breaks use an exact time rail and a separate selectable label. Horizontal staggering still leaves room for labels, while resize handles follow the real end boundary. The break lane/count use the same proposal as the task lane, including overlap-mode changes and removal; Cancel restores the accepted presentation. Actual-record layout, task accounting, scheduling rules, persistence and schema 6 remain unchanged. Existing work before a fixed-time break remains before it, and only the remaining work moves afterward. No saved user records were changed to manufacture this repair.

Three added frontend cases verify touching task/coffee boundaries at Day and Week scales and correct clipping of overnight/sub-minute spans. The new automated browser workflow initially failed because the new break was absent from the timeline preview. It now checks 23-minute work and 20-minute coffee boundaries using real rendered rectangles, switches between both overlap modes before Apply, cancels without writes, applies and checks saved intervals/capacity, reloads, checks Week geometry, previews/cancels a break extension, moves coffee to leave a sub-minute task prefix, and opens/resizes that tiny reservation through the actual UI. It verifies no reserved task span intersects coffee and preserves actuals, task commitments/estimates, baselines and saved reports. Screenshots use synthetic fixture data and are visually reviewed separately from native compositor qualification.

Final `pnpm verify` passed on 0.1.24: formatting, production TypeScript/Vite assets, 27 frontend cases, all existing Rust core/calendar/timer/lifecycle/migration/integration suites, regenerated contracts and warning-free Clippy. All 19 automated browser UI workflows passed against the real Rust engine/private SQLite data in the reported 2.1 minutes including startup; the coffee-boundary workflow passed in 5.9 seconds within that suite (the focused interaction run passed in 8.9 seconds including startup). An initial full run caught a narrowed desktop resize grip; its original 32-pixel width was restored and the unchanged regression passed on the final full run. Day, Week and sub-minute screenshots were inspected. This renderer-only change retains the recorded 0.1.23 volume-fixture results; no new backend volume measurement is claimed.

The final native binary/AppImage built and passed startup under a private D-Bus session with temporary data/cache directories. It remained running, created schema 6, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test process group was stopped. Artifact size and SHA-256 are recorded in release.json and checked against the delivery copy/SHA256SUMS. Normal native data was inspected read-only; OZT was not used, and the user's development session was left under their control. Earlier direct visible-tab access remained unavailable under browser URL policy; these are automated browser UI and packaged-startup results, separate from incomplete full native compositor/suspend and live Zoho qualification.

## Planned-finish timers, effort resizing and recorded breaks — 0.1.25

The approved timing rules separate accepted reservations, remaining effort, recorded work and agreed commitments. New tasks in the UI default to Auto-stop at planned finish. Manual stop and Auto-stop at deadline remain available; existing saved choices and omitted legacy timer fields retain their meaning. Rust derives the planned timer limit from the last accepted reservation, not from its forecast. The worker, start/resume validation, gap recovery, project deactivation and renderer use that rule. Rescheduling an accepted finish changes the cutoff without changing Due by or adding actual work. Task details show Planned finish, Forecast finish and Timer stops separately. The live record and bottom timer show the cutoff. A task remains open when its timer stops.

Task resizing now revises remaining effort by default. The estimate matches future accepted work, including retained deliberate parts, excluding elapsed time and replaceable derived tails. This also resolves earlier buffer/effort mismatches when that task is explicitly resized. Millisecond layout capacity avoids rounding extra reservation fragments. The review can opt out to reserve buffer; pure moves and break edits keep effort unchanged. Original estimates, commitments, actual records, saved reports and baselines remain retained. Deadlines change only through the separate reviewed extension choice.

Opening an existing break and choosing Start [label] now records a break at the current instant. It closes the previous work session and retains its resume choice. Resume previous closes the break and returns to eligible work; expired timers cannot resume. Breaks do not create interruption records and their time does not reduce task effort. Scheduled breaks alone record no actual time. Sub-minute remaining reservations can be adjusted in the exact-duration editor as well as by dragging.

Schema 7 protects the new timer mode from older binaries. Its numbered migration backs up populated/modified workspaces, adds a migration record atomically and preserves existing task choices, accepted work and history. Restore also upgrades supported older backups. Eight new core scenarios cover fixed coffee shifting the timer while leaving effort/deadline/actuals unchanged, enlargement/contraction against an older buffer, actual coffee and resume, rejection/rollback when removing a running reservation, all gap resolutions, reopening and bounded review, schema-6 upgrade/rollback/backup/restore, and a real background-worker stop without renderer requests. Three new frontend cases verify planned cutoffs, rescheduling without future actuals and frozen gap presentation.

The added automated browser UI workflow passed on fresh private data in 39.6 seconds including startup. It creates tasks through the real form, checks the new default, resizes with the keyboard/pointer, cancels without writes, applies an effort revision while keeping Due by, inserts fixed-time coffee, checks the accepted finish and reload persistence, starts a live task, shortens its duration, explicitly records coffee, resumes, and observes its exact worker cutoff ahead of its independent deadline. It verifies separate actual sessions, exclusion of break time, unchanged commitments/original estimates, retained baselines/reports and reload persistence. Existing reservation-only and hard-deadline scenarios retain explicit choices. Controlled effort-checkbox tests wait for the Rust preview response rather than assuming a synchronous checkbox update. Fixture screenshots are separate from native compositor qualification.

Final `pnpm verify` passed: production TypeScript/Vite assets, formatting, 30 frontend cases, all core suites including eight planned-timer scenarios, generated contracts and warning-free Clippy. The schema fixture was then strengthened to restore an actual pre-upgrade schema-6 backup; the eight planned-timer cases, formatting and Clippy passed again. All 20 automated browser workflows passed on private SQLite data against the Rust engine in the reported 2.9 minutes including startup; the new timer/coffee workflow passed in 38.0 seconds within that suite. Its screenshot was inspected. The unchanged release-mode 10,000-task/100,000-segment volume fixture passed with capture p95 51.70 ms, day snapshot 33.37 ms and report 146.30 ms. Raw results are in performance.json.

The final native binary/AppImage built and passed isolated startup under a private D-Bus session with temporary data/cache directories. It remained running, created schema 7, passed SQLite integrity with `ok` and contained zero entity records. Only the owned smoke-test group was stopped. The delivery copy's size/hash and SHA256SUMS were checked. Tests used private synthetic workspaces; no normal task data or OZT profile was used to manufacture a repair. The user's development session stayed under their control. Direct visible-tab control remained unavailable after the earlier URL-policy rejection; automated UI and packaged-startup evidence do not qualify full native compositor/suspend or live Zoho behavior.


## Task clocks and total time spent · 0.1.26

Dhyan approved visible current-session clocks and total time spent on 19 November 2026. Task details and the task list show hours, minutes and seconds. Sidebar entries show the total after work is recorded and the live session while running. The bottom timer separates Session and Task total. Start/stop, interruption/resume, one-active-activity, gap review and the chosen auto-stop rule retain their existing meaning.

Rust aggregates effective closed task records across all dates before filtering the day response. It retains millisecond precision until formatting. Estimate checkpoints and planned reservations do not change recorded time. Superseded records, unknown/unallocated work, breaks and recovery are excluded. Approximate time is identified within the total. The renderer adds the active session once using the existing heartbeat/cutoff bounds. It never counts a future reservation or an unreviewed gap. No database migration or new per-second write is needed.

Three new core scenarios cover historical dates and sub-second accumulation, corrections and reload, break/interruption resume with exclusive task totals, unknown work, estimate checkpoints and future cutoffs. Five frontend scenarios cover exact aggregation/formatting, gap and auto-stop bounds, planned changes, other active activities, stopped/reloaded totals, approximate/superseded work and clocks beyond 24 hours.

The focused automated browser workflow passed in 18.4 seconds including startup. It creates a task through the form, seeds private historical confirmed and approximate work, compares list/sidebar/inspector clocks, starts a task, records a break, checks that its total freezes, resumes, stops through the compact task list, reloads and changes viewed dates. It asserts unchanged accepted reservations and remaining-estimate inputs. The layout check caught clipped controls; the task table now hides secondary columns as its pane narrows while task details retain those properties. The final workflow clicks the stop control at 1000 by 700 and checks for horizontal overflow. Fixture screenshots are separate from native/compositor evidence.


Final 0.1.26 `pnpm verify` passed with formatting, production assets, 35 frontend cases, all Rust suites including three task-time scenarios, generated DTOs and warning-free Clippy. All 21 automated browser workflows passed against private SQLite workspaces; the suite's reported result was 21 passed (2.9m). Both wide and 1000 by 700 task-clock screenshots were inspected. The unchanged release-mode 10,000-task/100,000-segment fixture passed with capture p95 79.36 ms, day snapshot 45.41 ms and report 153.97 ms. Raw results remain in performance.json.

The desktop binary and AppImage built from application source 1e1f5756f5f3. Isolated startup under a private D-Bus session with temporary data/cache directories passed: running process, schema 7, SQLite integrity `ok`, zero entity records and only the owned test group terminated. The delivery copy and checksums were verified. The database schema is unchanged. Tests did not use normal task data or any OZT profile. The user's running development session was left under their control. These are automated UI and startup checks; native compositor/suspend and live Zoho qualification remain as previously listed.


## Compact schedule review · 0.1.27

The 23 November request replaces the explanatory review screen with a compact decision list. The main table shows relevant task names, finish times and due dates. Effort and deadline choices sit beside their task. Unchanged tasks move to the full schedule under Details, which starts collapsed. Explicit effort changes and deadline decisions remain in the main summary. Same-day times omit the repeated date; other dates remain explicit. The dialog is narrower, with Cancel and Apply visible together. Repeated rule paragraphs, the separate deadline fieldset and the repeated footer summary are removed.

Conflicts remain visible once per distinct message. A conflicting preview disables Apply, so an already-known conflict cannot produce a second submit warning. Deadline extensions remain opt-in. A blocked auto-start still needs an explicit deadline/skip decision. Scheduling calculations, accepted commitments, recorded work, audit history and schema 7 retain their existing rules. Informational warnings and the full timing breakdown remain available under Details.

The new private browser scenario verifies a short default view, unchanged tasks hidden from the main table and present in Details, a closed-by-default disclosure that can be opened, duplicated conflict input displayed once, disabled conflicting Apply, cancellation without task/plan writes, explicit deadline extension, original-deadline retention and unchanged actual records/reports. The representative two-task fixture stays below 85 visible words and fits the 1000 by 700 desktop layout. Its screenshots were inspected. Duplicate-conflict input is an injected preview-response fixture; valid preview/apply operations use the actual Rust engine and private SQLite data.

`pnpm verify` passed with production assets, formatting, 35 frontend cases, the existing Rust suites/generated DTOs and warning-free Clippy. After updating old UI assertions, formatting and the TypeScript production build passed again. Removed-prose assertions now check real commitment preservation and planned-part counts; obsolete section selectors now check the corresponding controls. All 22 automated browser workflows passed. The reported suite result was 22 passed (2.9m). No timing/history expectations were relaxed.

The desktop binary and AppImage built from application source 26ffb95e957f and passed isolated startup under a private D-Bus session with empty temporary data/cache directories, using the AppImage's standard extraction mode because FUSE mounting is unavailable in this execution environment. Direct FUSE launch was attempted and failed without changing application data. The process remained running, created schema 7, returned SQLite integrity `ok`, had zero entity records and only the owned test group was terminated. The package copy and checksums were verified. The unchanged engine volume evidence remains the explicit 0.1.26 measurement; no new renderer-performance claim is made. Normal task data and OZT profiles were not used. Native compositor/suspend and live Zoho qualification remain separate from these automated UI/startup checks.


## Move and resize into occupied time

An edited reservation takes priority over movable work. Keep any portion that fits before it and place the remainder afterward, carrying further overlaps forward in chronological order. The edited reservation may use after-hours time. Review can extend project hours for the dates of this change to fit displaced work on the same day. Protect pinned reservations, fixed events, agreed deadlines and recorded work. The existing schema stores the resulting reservations.

`pnpm verify` passed. New engine tests cover a move that splits one task and shifts another, resizing into a reservation, applying and undoing after reopen, plus after-hours placement with a fixed meeting and a pinned conflict. All 23 browser workflows passed (2.9m). The new workflow drags into occupied time, cancels, then reapplies with extra hours. It checks the exact split on screen, persisted intervals, deadlines, calendar settings and reload in a private workspace.


## Preserve unrelated future bookings

A read-only check of the reported plan found the 10:30 reservation in place. The review had compared a forecast for reserved tasks with the workspace-wide forecast, which also scheduled unscheduled effort. Timeline review now compares forecasts at the same instant using the same set of tasks. The summary lists genuine changes. Forecast-only effects are labelled in the summary. Spillover into later dates uses gaps around accepted bookings. Expired pieces are ignored when comparing surviving reservations for scheduled dates and pending timers.

The browser regression reproduced the spurious next-day row before the fix. It checks the row is absent from the summary after the fix and that Apply preserves the exact reservation and task data in a private workspace. Engine tests cover a block ending at 10:29 before a 10:30 booking, spillover around a morning booking, and a real change to forecast finish with the original booking still in place. `pnpm verify` and all 23 browser workflows passed.


## Live cards reach the scheduled stop

A running timer with a scheduled stop draws its Actual card from the recorded start to the stop on the same time axis as Planned. The solid fill and elapsed label follow recorded work. Hatching marks time until the stop. For planned-finish timers the hatched span follows the resize preview, and cancelling restores the accepted stop. The renderer uses the existing timer and recording rules.

The browser regression reproduced the shorter green card before the fix. It checks matching Day and Week heights, a five-minute elapsed boundary, preview and cancellation, and the recorded card after an early stop. Gap-review coverage verifies a frozen card. The checks use private fixture data. `pnpm verify`, the final production build and all 23 browser workflows passed (4.1m).

## Two-day desktop workspace

Today and Tomorrow show the selected day and the following day using local dates and accepted reservations. A task with multiple reservations appears once per day. Unscheduled work is separate. Adding a task from a day sets the initial date. Dropping a task onto Planned opens the existing Rust schedule review. Cancel keeps the accepted reservations and Apply preserves actual records.

Planned work, breaks and fixed events share a lane beside Actual. Tasks retain their resize and exact-time controls. The inspector opens beside the timeline without moving cards during editing. Details and impact history open on demand. Notifications sit above the activity timer, keeping Resume and Stop accessible.

The browser regression exercises day selection, date-specific task creation, board timers, opening and closing details, and cancel/apply of a calendar drop. It also checks the 1000 by 700 layout. The planned-finish timer workflow asserts that a visible notification does not cover Resume. Both workflows use private fixture records.

All 24 Chromium workflows passed in 3.3 minutes. Screenshots at 1440 and 1000 pixels wide were inspected. `pnpm verify` and the Tauri release binary build passed. The UI checks ran in Chromium against the Rust engine and private SQLite data. Native compositor interaction and a new AppImage package are outside this verification.

## Available start in the task form

New-task drafts suggest the first available whole minute from the chosen day. The calculation uses project hours, accepted task reservations, planned breaks and fixed events. A live task's timer limit supplies its expected end. Manual timers use remaining effort when no cutoff exists. The draft accepts a manually chosen earlier start and continues linking Start at, Due by and remaining effort. Suggestions do not reserve time or change how saving schedules work.

The core regression covers a running timer followed by booked work, coffee and a fixed event, a partial-minute boundary, a manual timer estimate and the next day allowed by project hours. The browser regression checks the suggested and manually chosen values, linked Due by, project switching, cancellation against private data and the Create button at 1000 by 700.

All 25 Chromium workflows passed in 3.3 minutes. The minimum-size form screenshot was inspected. `pnpm verify` and the Tauri release binary build passed. Browser tests used private SQLite data.

## Pause and resume planned work

Pause closes the live Actual session at the click and leaves the reservation and deadline in place. Resume starts a new session when the timer is free and the existing cutoff permits it. The pause survives reopening and prevents that task from auto-starting.

`pnpm verify` and all 26 Chromium workflows passed. The new workflow checks the Day and Week controls, an immediate Actual update, reload, and a separate session after resuming. Core tests cover the cutoff, other running work, and the backup from schema 7 to 8. The Tauri release binary built successfully. UI checks ran in Chromium with private SQLite data.

## Schedule and unschedule from the board

Dragging from the shared Unscheduled list onto either day previews its next available start. The day headings stay in view while scrolling a long list. Dragging a booked task back to Unscheduled previews releasing its remaining reservations. Apply preserves recorded work, past reservations, the task's deadline and unrelated bookings. Schedule undo restores the prior reservation.

`pnpm verify`, all 27 Chromium workflows and the Tauri release binary build passed. The browser checks exercise both drop directions with a long backlog, cancel, apply, reload and the existing drag onto the timeline. The core regression also covers a partially elapsed reservation, a running timer guard and undo. Tests use private SQLite data.

## Switch tickets from Planned

After pausing the current ticket, use Resume for other tickets with recorded work or Start for untouched tickets in today's plan. The paused ticket remains resumable when the timer is free. Each start creates a separate Actual session, and the timer still follows its existing cutoff.

`pnpm verify`, all 27 Chromium workflows and the Tauri release build passed. The browser workflow pauses one ticket, resumes earlier work, starts an untouched ticket, reloads, and returns to the first ticket by keyboard. It checks that only one session runs at a time and that the saved plan and earlier Actual boundaries are preserved.

## Task menus on cards and rows

Right-click or Shift+F10 opens the same task actions used by the sidebar's three-dot button. The browser workflow exercises right-click on the board, Tasks list and Day timeline, plus keyboard access in Week. It checks focus restoration, click-away dismissal, a priority change, the Tomorrow date in Reschedule, and the Delete confirmation. Settling and reopening use the existing task lifecycle, and dismissing Delete preserves actual records.

`pnpm verify` and the Tauri release build passed. All 27 existing Chromium workflows passed in the full run. The corrected card-menu regression and five related workflows passed together in the focused run using private SQLite data.

## Exact times in resize review

Task resize review shows editable Planned start and end dates and times. Updating the preview validates the proposed interval and refreshes the timing and effort estimates. Apply saves the reviewed plan. A started block keeps its start locked, and a fresh preview resets selected deadline extensions.

`pnpm verify`, all 28 Chromium workflows and the Tauri release build passed. Browser coverage checks a non-five-minute start and end on another day, invalid ranges, cancel, apply, and the start lock after resizing live Actual work. It also verifies that previewing preserves saved reservations and that applying preserves recorded work. The compact 1000 × 700 review was inspected in Chromium.

## Carry unscheduled work into later day plans

Unfinished tasks without a planned start or active reservation carry into the shared Unscheduled list on later days. The sidebar keeps their original date under Unsettled. Day navigation leaves saved reservations and work history intact.

The Chromium workflow books a task, releases it to Unscheduled, reloads and goes to the next day. It verifies one row on the board, a matching entry under Unsettled and no row when reviewing the day before creation. Five focused Chromium scenarios passed in one batch. The elapsed-meeting scenario passed separately in a fresh fixture after a reservation from an earlier scenario delayed its test timer. `pnpm verify` and the Tauri release build passed.

## Move remaining time from Planned

The calendar-clock button on a partially elapsed task or break previews its remaining time in the first slot that fits on or after the selected start. An interrupted break can still be moved after its original end. The recorded break stop supplies the split point. For an untracked break, the first work timer started during it supplies the split point, even after that timer stops.

Core coverage checks the 28-minute lunch remainder, a paused task, occupied slots, stale previews, persistence, and undo. A completed break and an elapsed break without evidence of interruption have no remainder to move. `pnpm verify` passed. The Chromium workflow checks choosing a future time, cancelling, applying, and reopening a split lunch after the original slot and the intervening ticket have both ended. These checks use a private fixture workspace.

## Keep elapsed bookings out of upcoming work

Schedule reviews keep elapsed reservations in Earlier plan and calculate changes from future reservations. An unrelated edit keeps the existing start and timer settings for an unaffected task. If an earlier build already removed an elapsed booking, recorded work since its scheduled start prevents today's automatic scheduler from creating another reservation. Task completion remains an explicit action.

The engine regression reproduces a 17-millisecond remainder and checks persistence, work history, and an older workspace missing the original reservation. The Chromium workflow starts a meeting slightly late, lets it stop at its planned finish, then moves an afternoon task. The meeting stays in Actual and Earlier plan through rescheduling and reload. The upcoming cards count their visible parts. `pnpm verify` and six focused Chromium workflows passed with private data.

## Grouped sessions in the timeline

Nearby short focus timer sessions use one Actual marker when their labels would collide. Its disclosure shows each original recording with second-precision times and access to inspection and correction. Other activity and the live timer remain separate. **Earlier plan** reveals elapsed reservations at their original positions in Day and Week.

The layout test covers nearby and isolated sessions, interruptions, superseded records and live work. The Chromium pause workflow opens the group by keyboard, inspects and opens correction for an individual recording, switches tickets, and expands earlier Planned blocks against private fixture data.

## Excel report export

Reports can save a local workbook with Summary, Activity and Task outlook tabs. Edited drafts and saved reports export the visible text. The Chromium workday workflow exports all three cases from the Reports screen. A separate workbook readback verifies numeric durations, local times, midnight clipping, empty days, filters, and that private notes and redacted entries stay out of the export. Formula-like titles remain text cells.

The desktop asks for a destination for Excel and Markdown before writing. The browser workflow checks actual downloads and date-based filenames. The core save check verifies suffix handling and preserves an existing workbook when the name entered would resolve to that file after adding the suffix.

The built desktop app was also exercised on a private X11 display. Excel Save As opened the file picker, accepted a custom folder and basename, and produced a readable workbook. Cancelling Excel and Markdown created no report copies.

## Project reports

The Project filter scopes the daily preview, Excel workbook, Markdown and saved reports. Recorded activity follows its saved project assignment. The browser workflow switches projects, downloads an Excel workbook, reopens a project snapshot and verifies its Markdown export. Workbook readback verified two project totals, the combined total including unassigned work and the task outlook rows.

## Clock time picker

A shared picker now serves task start and due time, schedule reviews, break and fixed-event times, actual work and working hours. Browser coverage exercises mouse scrolling, every minute, keyboard selection, cancellation, locked fields and the 24:00 working-day endpoint. All 29 scenarios passed across isolated Chromium batches, and `pnpm verify` passed.

The release desktop app was exercised on a private X11 display. WebKit opened both lists at the current selection, scrolled minutes with the mouse wheel and applied an exact start with the keyboard. The linked due time updated in the form.

## Task descriptions

The task form shows the optional multiline description by default and the inspector displays the saved text. Chromium coverage creates, reloads, edits and clears a description, and checks that the field and Create task are visible at 1000 × 700. A separate core regression reopens a database with a task row that predates the description field.

## Reschedule one ticket

The Reschedule form previews and saves the selected task's reservation. Overdue backlog stays unscheduled and other task bookings keep their original times. The selected task can still extend its due date by explicit choice.

Chromium reproduced the extra backlog row before the fix. It now checks one review row, one deadline option, preserved bookings and recorded time, and persistence after reopening. Nine related Chromium workflows passed across focused runs using private data. `pnpm verify` passed.

The Tauri release binary built successfully.

## Break card actions

Right-click or Shift+F10 opens the break menu from Planned or the live Actual card in Day and Week. Pause closes the current recording and clears the timer. Resume records a new interval at the time of the click. Ending a live break can resume eligible previous work. Ending a paused break leaves any current activity running. Shortening, moving or removing the planned break still requires review and preserves recorded time.

The schema 8 upgrade test verifies a backup before schema 9, a pause across reopen, separate recordings and ending a paused break during other work. Five Chromium workflows passed with private data, including the existing task menu and pointer/keyboard break actions. The new workflow also verifies cancellation and application of a planned early end and removal with the recording history intact. `pnpm verify` and the Tauri release build passed. The menu now says **Finish break…** for an active planned slot without a break timer, and **Finish break** for a running or paused break. The focused Chromium workflow verifies both labels, cancellation, Apply, and finishing with resume. `pnpm verify` passed after the label change.

## Resume after a planned finish

An unfinished task with recorded work or a saved pause can resume after its planned cutoff. Resume now starts a manual-stop session at the click and leaves the accepted plan, agreed due time and previous Actual sessions intact. The normal planned-finish and agreed-deadline timer rules still apply to ordinary starts.

The core check covers a schema 9 backup, exact original auto-stop, a new segment after a gap, restart and split-gap recovery. Chromium verifies cancellation, resume through the inspector, a live elapsed clock and manual stop. Four Chromium workflows passed across focused runs, including normal ticket switching and agreed-deadline auto-stop. `pnpm verify` and the Tauri release build passed.

## New task shortcut

Ctrl+N opens the New task form for the selected date. The command palette and toolbar show the shortcut. The Chromium workday replay checks form focus, opening from the command palette, Escape to close and retention of an open draft. The workday and task start suggestion workflows passed, along with `pnpm verify`.

## Zoho task picker

New Task can browse and search the configured Zoho project's OZT results, including matches beyond the first page. The isolated process adapter validates the portal and project, returns typed task data, and keeps the full record and process output out of the picker. Failed refreshes preserve the last fetched list for the connection. Creating a linked task uses the normal task creation transaction and scheduling controls. The Zoho due date remains source metadata. Existing links reopen the local task, and attempts to save a duplicate roll back.

`pnpm verify` and three focused Chromium workflows passed against private workspaces. Isolated OZT fixtures cover exact large task IDs, wrong project and malformed responses, sign-in recovery, failed refresh, duplicate prevention, and link persistence across reloads. The native desktop binary built successfully. A live Zoho check requires a separate authenticated Open Work connection.

## Running OZT connection

Use running OZT discovers a same-user OZT service and reuses its signed-in project. The isolated connection is still available for separate logins. Open Work sends one entry per reviewed allocation through OZT and keeps the remote ID in its own ledger. A changed project stops submission. A lost response requires reconciliation before replacement work can be sent.

Open Work verification and both Chromium workflows passed, including the isolated profile path, a changed project, a confirmed remote ID, and a lost submission response. OZT's 53 tests and TypeScript check passed. A temporary Open Work workspace connected through the locally installed OZT service and listed 549 live Zoho tasks using the existing sign-in. Reviewed writes were tested with fixtures.

## Zoho task status filter

The task picker and project import list default to Active. The status menu shows named statuses from the fetched project and an All statuses option. The picker applies the status choice before searching and paging. OZT accepts an optional exact status name on the command line and local service.

Open Work verification, the desktop build, and the Chromium picker, import, and running OZT workflows passed with private fixtures. The checks cover standard Closed, a custom closed status, a completed task, and older task responses. OZT's 53 tests and TypeScript check passed.

## Direct Zoho Projects

Open Work can sign in through a broker URL, select a portal and project by name, and call Zoho Projects without OZT. The task picker keeps its status filter. A direct project connection retains the verified account, portal and project. Moving existing OZT links revalidates their exact ticket IDs and keeps reviewed allocations and remote receipts on their original connection.

Schema 11 backs up an existing workspace without rewriting its OZT entities. The Chromium fixture verifies device authorization and refresh, project and portal switching, exact ticket IDs, link migration, and submission to the reviewed project after switching to another. A lost receipt prevents replay. Four Chromium workflows passed, including the two legacy OZT paths and break controls. The local broker health check, `pnpm verify`, and the native desktop build passed. The authenticated workflow and submissions used fixtures.

The Linux first-run check reproduces KWallet with no default collection. Open Work selects an app-specific wallet in that case and keeps reading existing entries in either wallet. The regression covers a missing default, an existing remembered sign-in and an unavailable wallet. A temporary workspace on the actual desktop passed the keyring preflight and got a device code from a private test broker. Wallet creation and credential storage on the actual desktop still require the user's authorization prompt. The Zoho Chromium workflow and `pnpm verify` passed again.

## Add an existing task to Zoho

The shared task menu shows **Add to Zoho…** for an unlinked task when a direct Zoho account is signed in. The user picks a project and task list. Creating the ticket copies the saved title and description and attaches the returned Zoho ID to the same local task. If Zoho fails to confirm creation, review the result before sending another request.

Chromium verified the signed-out and linked menu states, project and task-list selection, the exact ID on the original task, recovery after reloading, and reviewed time export. The right-click and break menu workflows also passed. `pnpm verify` covered the schema 12 upgrade, including retirement of previous connectors with task links and submission receipts preserved. The Zoho tests used fixtures.

## Zoho Projects popup

The top-bar button is enabled when signed in. The popup shows sent tasks and lets users browse a Zoho project's task lists. Chromium verified both views, the signed-out state, a custom status update, and an upload of 21 minutes from 30 recorded minutes. A separate test verified that a recording across midnight can be uploaded by date and each portion can only be allocated once. The original recordings were verified after upload.

The Zoho browser workflow and the existing right-click workflow passed in private workspaces. `pnpm verify` and the desktop build passed. The Zoho workflow used a fixture service.

## General Zoho time from a task

The task menu offers **Log time to Zoho…** when a signed-in user has confirmed time for that task. Chromium verified that a settled meeting produced a general timesheet entry in the selected project, with 20 minutes uploaded from a 15-minute recording. The fixture verified the original task and recording, the upload history after reload, and that the menu option disappears after sign-out.

## Remember the Zoho publication destination

Chromium verified that **Add to Zoho** restores the last confirmed project and task list for the signed-in account after a reload. Cancelling a different selection keeps the saved destination. Archiving the saved list requires an explicit replacement, including when only one other list is available. The workflow used a fixture Zoho service.

## Import from the Zoho Projects popup

Chromium verified that **Add to Open Work** opens the task form with the Zoho title and link filled in. Saving adds one linked task. On returning to Zoho tasks, the same row offers time review. The workflow used a fixture Zoho service.

## Zoho sync review

**From Open Work** separates Synced tasks from tasks with a pending ticket, field changes, or confirmed time to review. A general time upload can sync an unlinked task without creating a ticket. The field review shows the current Zoho title, description, or priority beside the Open Work value.

Chromium verified creation from Unsynced, linked and general time uploads, corrected time requiring reconciliation, and the state after reload. The fixture changed the Zoho description during review and confirmed that Open Work rejected the stale update. A fresh review sent only the named fields and the task returned to Synced. `pnpm verify` passed. All Zoho writes used the fixture.

**From Open Work** now shows Unsynced and Synced side by side above the task list. Chromium verified the Unsynced default, switching in both directions, search retention, and tasks appearing under Synced after a confirmed write. `pnpm verify` passed.

## Images in task descriptions

The task editor accepts images from the clipboard or file chooser. Task details show thumbnails with a larger preview. The editor removes images when the user saves. Schema 13 stores image bytes in SQLite alongside the task transaction and includes them in workspace backups.

Chromium verified both ways to attach an image, persistence after reload, opening a preview, removing one image while preserving the other, and the existing text and scheduling workflow. Core tests verified the schema 12 backup during upgrade, rollback on an image write failure, and image recovery from a workspace backup. `pnpm verify` and the desktop build passed.

## Linux screenshot paste

The task description accepts image clipboard items even when the webview leaves the file list empty. On Linux, an image-only paste without webview data uses the GTK clipboard. **Paste image** also reads the desktop clipboard directly. Text paste still goes through the webview.

Chromium exercised the image-item path with an empty file list. The rebuilt Linux app saved one image via Ctrl+V and a second via **Paste image** on a private X11 display with a generated clipboard image. The same native check preserved a plain-text paste into the description. `pnpm verify` passed. The usual workspace and clipboard were outside the test display.

## Log missed task time

Task details and the task action menu open a manual recording form already linked to the task. If a timer is active, the suggested end is rounded down to a whole minute at or before the timer's start. The form saves through the existing actual recording action with overlap checks.

Chromium verified both entry points, an overlapping interval rejected without writes, a confirmed 20-minute entry attributed to the task and project, and a live timer that kept its session. `pnpm verify` passed and the Linux desktop executable built.

**Replace overlapping recorded time** lets the task form use the existing split-and-supersede action for closed records. Chromium verified explicit selection, both preserved portions of the original interval, the exact time credited to the new task, and the continuing timer. The core test verified an open-timer conflict rolls back the entire change. `pnpm verify` passed.

## Sync a new task to Zoho

**Add a task** offers **Sync to Zoho** for signed-in users creating an unlinked task. It starts unchecked. Open Work saves the local task first. The local operation receipt retains its exact ID, including on replay. **Create & sync** uses the same project, list and publication checks as **Add to Zoho**.

Chromium verified the signed-out, local-only and imported states, remembered selections, two same-name tasks with distinct links, and the controls at 1000 × 700. A rejected request preserved the chosen list and retried against the same local task. A lost response opened review without a second submission. The image and suggested-start workflows and `pnpm verify` also passed. Zoho checks used a private fixture service. No live tickets were created.

## One-time scheduling outside working hours

A day-board drop offers an earlier available slot when regular hours would move work to another day. **Allow for this task only** updates the preview before Apply. The task form uses the same reservation calculation. An exact start outside working hours shows the warning before Apply. Existing project and workspace calendars are unchanged.

Chromium checked the regular and after-hours choices, switching back, cancelling, applying, creating another task after the first, reloading and rescheduling at an exact time. Five existing browser checks passed for project hours, start suggestions, moving between Scheduled and Unscheduled, split reservations with extra hours and unrelated overdue tasks. All used isolated workspaces.

`pnpm verify` passed with 36 frontend and 133 Rust tests. The separate volume test remains ignored. Core coverage includes fixed events, project overrides, crossing midnight, undo, persistence and applying a regular slot after the alternative expired. The Linux desktop executable built without bundling. The new controls were exercised in Chromium only.

## Later on the day board

Only tasks the user sets aside appear in **Later**. Unscheduled moves save immediately. Moving a scheduled task to Later requires review before the app releases its remaining reservations. Starting or scheduling a task takes it out of Later.

Five Chromium workflows passed in isolated workspaces. The Later check covered the collapsed drop target, task counts, keyboard and right-click actions, reopening the page, changing dates, canceling and applying schedule changes and dragging back into an empty Unscheduled list. The other checks covered existing board and timeline drops, unscheduling, task menus and one-time scheduling outside working hours.

Schema 14 preserves existing tasks and defaults their Later flag to false. The upgrade test checked a populated version 13 fixture, its backup, restart, undo, active timer protection and settlement. `pnpm verify` passed with 36 frontend and 134 Rust tests. The separate volume test remains ignored. The Linux desktop executable built without bundling. Interaction checks used Chromium only.

## Move unfinished work to another day

A task can move after its planned start or finish. The day board and **Move to future day…** use the same schedule review. A live task pauses on confirmation. Undo restores the previous plan and keeps the recorded session.

Seven Chromium workflows in isolated workspaces covered moving a running task, canceling and confirming, keyboard controls, reload, the day board, Later, exact drops, task menus, working hours and unrelated backlog. Two additional checks in Asia/Kolkata used a paused one-hour task. Moving it from yesterday to Today and dropping it at 14:00 on the same day both preserved 25m 36s in Actual and booked 34m 24s. The board counted only the new reservation.

The original day now shows a **Moved to** entry with the old start and the destination date. Chromium checks covered opening the task from this entry, keeping it through reload, undoing the move and leaving same-day changes on one card. The earlier entry has no timer or drag controls and adds no planned time.

Rust checks covered exact elapsed time through confirmation, split bookings, pins, deadlines, another active timer, restart and undo. `pnpm verify` passed with 36 frontend and 137 Rust tests. The separate volume test remains ignored. The Linux desktop app built without bundling. Interaction checks ran in Chromium only.

## Undo a task move from the original day

Right-clicking a moved entry or pressing **Shift+F10** opens the task menu with **Undo move** first. The action uses the saved schedule revision that introduced this task’s destination booking. It checks the task’s reservations before restoring the previous ones. It preserves recorded sessions, paused timers and other tasks.

Chromium checks covered keyboard focus, dismissal, right-click, undo, moving the restored task again and the normal task menu. An isolated Asia/Kolkata workspace from the previous build retained the original card, paused state and actual work after undo and reload. Rust tests covered undo after another task moved and started, preserving a newer priority edit, rejecting a repeat undo and leaving an occupied slot untouched. `pnpm verify` passed with 36 frontend and 139 Rust tests. The separate volume test remains ignored. Interaction checks used Chromium only.

## Overdue warnings for scheduled tasks

The board, inspector and footer use the elapsed time since a confirmed due time. A split task counts once. Schedule review distinguishes a forecast overrun from an overdue task and retains timer cutoff warnings.

Schema 15 defaults existing tasks to warnings off because earlier versions did not distinguish estimated due times from user selections. A populated schema 14 upgrade test checked the backup, task and plan. Rust tests also checked the warning setting when accepting and undoing deadline extensions.

Seven isolated Chromium workflows passed, covering compact warnings, enabling a warning without moving a deadline, editing and clearing due times, reload, Unscheduled, Later, schedule review, auto-start cutoff repair and project hours. `pnpm verify` passed with 38 frontend and 140 Rust tests. The separate volume test remains ignored. The Linux desktop executable built without bundling. Native interaction was not tested.

## Local profiles

Rust checks used temporary databases to verify the original Work path, saved reports, isolated projects and calendars, per-profile backups, restart, stale requests, timer gaps and failed switches. Chromium checks covered Work, Personal, creating and renaming a custom profile, duplicate names, the keyboard shortcut, pausing and returning to a task, plus both themes. A local Zoho fixture confirmed that a new profile opens disconnected and switching back preserves the original session.

`pnpm verify` passed with 42 frontend and 147 Rust tests. The release volume benchmark is separate. The Linux desktop executable built without bundling. The profile UI was exercised in Chromium. Native window interactions and live Zoho accounts remain untested.
