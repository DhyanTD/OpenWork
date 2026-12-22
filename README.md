# Open Work

A local desktop work journal for the day you planned and the work that actually happened. Built with Tauri 2, React, TypeScript and SQLite. The first target is CachyOS with Hyprland.

Create projects and tasks, start a timer, capture interruptions, review a new schedule and prepare a daily manager report. Your original commitments, remaining estimates and current forecasts stay separate. Everything needed for tracking works offline without an account. The optional Zoho connection signs in through a broker and sends tasks and reviewed time directly to Zoho.

## Run locally

Use the [profile switcher](documentation/user-guide.md#switch-profiles) at the bottom of the sidebar to separate Work, Personal and any profiles you create. Each profile has its own local database and Zoho sign-in.

Development requires Node 22+, pnpm, Rust, and the Linux GTK/WebKitGTK prerequisites documented by [Tauri](https://v2.tauri.app/start/prerequisites/). Dependencies and lockfiles are included.

```sh
pnpm install
pnpm dev
```

`pnpm dev` runs the native Tauri app. If a project-local Rust toolchain exists in `.toolchain/`, the command runner uses it without changing your shell configuration. Otherwise it uses Rust from PATH.

For browser development with the same Rust engine and real SQLite persistence:

```sh
pnpm dev:browser
```

Open `http://127.0.0.1:1420`. This mode has a local development bridge and a separate `.dev-data/` database. It is not a mock and does not access the native app's data. The bridge only exists in the development server; it is absent from production assets. Use the native app for Zoho connections so network requests run independently of recording work.

The native database lives in Tauri's app-data directory for `io.dhyantd.openwork`, normally `~/.local/share/io.dhyantd.openwork/` on Linux. Settings shows its exact location. Source checkout and user data are separate.

## Verify and package

```sh
pnpm verify
pnpm test:e2e
pnpm desktop:build
```

Browser tests use a fresh generated database under `.dev-data/tests-*` on port 1421. They do not clear the user's workspace or contact Zoho. Install the test browser once with `pnpm exec playwright install chromium` if needed.

The desktop build creates a native binary and requests an AppImage under `src-tauri/target/release/`. See [acceptance evidence](documentation/acceptance.md) for the actual artifact and tested status. A successful compilation alone is not proof of all native/compositor acceptance scenarios.

## Data and integration safety

- Timer switches and audit records commit together. Restart/suspend gaps need review; overnight time is not automatically charged as work.
- Moving a planned block never creates actual hours or silently changes a deadline. Resize changes reservation capacity; change the remaining estimate explicitly in the task editor.
- Local work notes and backup databases are not encrypted. Keep backups private. Report text excludes private requester names and activity notes by default.
- Backup produces a SQLite snapshot and matching checksum manifest. Keep both files. Restore validates the backup and saves current data first. Restored external submissions require reconciliation.
- Review Zoho task creation and time exports before sending. Check uncertain results in Zoho before retrying.
- Live Zoho acceptance needs a user-authorized low-risk project and separate device login. No live Zoho time logs have been created by implementation tests.

See [the approved plan](IMPLEMENTATION-PLAN.md), [domain glossary](GLOSSARY.md), [core behavior](documentation/core.md), [Zoho integration guide](documentation/direct-zoho.md) and [acceptance evidence](documentation/acceptance.md).

Start with the [user guide](documentation/user-guide.md) and [backup/recovery guide](documentation/recovery.md). Release metadata and the AppImage checksum are recorded in [release.json](documentation/release.json). Packager downloads are cached inside `.build-cache/` when no custom cache location is configured.

## Workspace desktop update (0.1.1)

The approved Workspace layout uses fixed desktop panes, a persistent timer, searchable commands (`Ctrl+K`) and task/activity inspectors. Resize or hide the side panes, and select System/Light/Dark appearance in Settings. The native window has its own title-bar controls and keeps the existing timer-close safeguard. Details and shortcuts are in [the interface guide](documentation/interface.md).

## Explicit task scheduling (0.1.3)

Use Schedule task to reserve remaining work from an explicit future start; preview and apply before it appears on that day's plan. Due by is a separate optional finish-by deadline. Task details show scheduled start and estimated finish independently. Applying a stale preview is rejected instead of substituting a newer workspace version.

## Movable breaks and task time (0.1.4)

Add Coffee (20 minutes), Lunch (40 minutes), short or custom breaks directly above the day timeline. Breaks have a separate labelled lane and support drag, resize and exact duration editing. The default moves an overlapping break after the task. Keeping the break at its requested time offers a revised plan and optional agreed-deadline extensions before Apply. Task duration edits can change reserved time alone or explicitly revise remaining effort. Original commitments and actual records are preserved. See [the guide](documentation/user-guide.md#add-and-adjust-breaks).

Schema 1 workspaces receive a consistent backup before upgrading to schema 2; legacy lunch gaps become visible movable breaks for the next 90 calendar days. Native gesture and full release qualification gaps remain documented in [acceptance](documentation/acceptance.md).

## Resize after starting (0.1.5)

Drag the bottom handle of a started break or task to extend or shorten its reserved time. The end stops at the current time rounded up to the next minute. Started flexible breaks keep their accepted start, and the clock is checked again on Apply. Recorded work, estimates and commitments retain their existing review rules. No database migration is needed.

## Task handles in Planned and Actual (0.1.6)

Task blocks have visible duration grips in both timeline lanes and the compact week view. Drag closed Actual records to move or resize them, then review and save a correction with a reason. Original records remain in history and overlapping/stale changes are rejected. A live task's Actual grip adjusts its planned end while the timer continues recording. See [the task-time controls](documentation/user-guide.md#adjust-task-time-directly-in-either-lane).

## Optional deadline timers (0.1.7)

Choose **Auto-stop at deadline** in New/Edit task to stop its running timer at the agreed due time. Tasks stay open for review; standard tasks keep manual stopping. A Rust background worker handles hidden windows, and restart/sleep gaps retain explicit review. Schema 3 preserves existing manual defaults and backs up modified/populated workspaces before upgrade. See [deadline timers](documentation/user-guide.md#stop-a-task-timer-at-its-deadline).

## Date-based task sidebar (0.1.8)

The sidebar groups each project's tasks by their first scheduled date on or after the day you are reviewing. Change the timeline date to move the focus between date groups. Unscheduled tasks remain visible. **Settled** keeps completed tasks and tasks whose final planned block is before the reviewed day available without crowding current planned work; opening or starting one never changes its task status.

## Collapsible projects and task sections (0.1.9)

Click a project name or chevron to expand or collapse it. Each project has **Scheduled**, open by default with date dividers, and **Unscheduled**, initially collapsed. Settled has the same structure, with scheduled dates ordered most recent first. Each project's collapse choices are remembered separately in active work and Settled. Search reveals matching tasks in collapsed groups. The list icon beside a project opens its task table.

## Linked due time and effort (0.1.12)

In New/Edit task, Due by and Remaining effort sit together. Changing either updates the other from Start at; changing Start at recalculates Due by. Passed/unscheduled starts use the next whole minute. New tasks propose a due time immediately and keep Auto-start/Auto-stop defaults. Existing tasks retain their values until a timing edit; saving confirms the displayed pair and preserves original commitment history. Calendar availability and forecast finish remain separate. See [the guide](documentation/user-guide.md#plan-a-day).

## Continuous resizing and rescheduling (0.1.13)

Adjacent automatic remainder pieces now join into one planned card, including existing fragments when a reviewed schedule is applied. Repeated live reviews retain millisecond precision and do not create rounding fragments. Moving/extending a task replaces its derived remainder; deliberate splits, moved reservations, pinned boundaries and real calendar gaps stay separate. Review shows the resulting block count and explains effort that still needs later time. Enter opens the task-time editor without submitting it. Original actual work, commitments and saved reports remain preserved; schema stays at 5.

## Visible task resizing (0.1.14)

Dragging either task handle now visibly resizes its Planned card and retains the proposed size during review. Apply saves that size; Cancel restores the accepted plan. A live Actual handle starts from the planned finish, while its green record continues to show only elapsed time. Rescheduling preserves an ongoing reservation's visible start without counting its past portion as remaining capacity.

## Timer gap and deadline clarity (0.1.15)

A timer awaiting gap review now shows a frozen confirmed range and a paused label across the timeline, inspector, activity list and timer bar. After an auto-stop deadline passes, the banner offers **Discard gap & stop** or **I worked until the deadline**, and disables resuming an expired task. Unknown time is still excluded until reviewed. Auto-stop follows **Agreed due**; a planned resize changes that cutoff only when the deadline is also explicitly revised.

## Full-day timelines (0.1.16)

Day and Week show the full local day from 00:00 to 24:00, including empty and non-working days. Scroll through all hours in the center pane while the activity timer stays visible. Working hours still govern automatic scheduling and forecasts; existing plans, actual records and calendar settings are preserved.

## Open at the current hour (0.1.17)

Today's timeline opens with the current time visible in Day and Week. Today and Go to today recenter the view. Regular clock updates and background refreshes preserve manual scrolling, while the complete midnight-to-midnight range stays available.

## Project working hours and archive/restore (0.1.18)

Each project can inherit workspace hours or use its own weekdays, all-day availability or a custom period, including overnight work and additional days off. Use the project's three-dot menu or **Edit project hours** in task details; effective hours are visible beside task scheduling. Review/apply changes can rebuild that project's future movable reservations without changing deadlines, actuals, original baselines or other projects' accepted work. All projects still share your one-person availability.

**Manage projects** adds/edits names and colors, archives projects and restores them. Archiving stops only that project's timer, releases future work and cancels pending starts while keeping task/time/report history. Restore makes the project available without restarting or rearming old work. Schema 6 preserves existing inherited hours and backs up modified/populated workspaces before upgrade.

## Cleaner sidebar (0.1.19)

Unsettled and Settled sit above the bottom tools and start collapsed. Only one project opens at a time across all three lists. Empty Unscheduled sections are hidden; Scheduled remains available. Search temporarily reveals a matching project, then restores your previous view when cleared. Expanded history scrolls within its section while both history headings and Settings/Integrations stay accessible. These are presentation preferences; schema remains 6.

## Auto-start deadline repair (0.1.20)

Task details explain when an auto-start is blocked or skipped by its agreed auto-stop deadline. Task scheduling and timeline reviews offer explicit deadline extensions even when work moves earlier but remains after the cutoff. When a proposed automatic start cannot run with its existing deadline, review requires an extension or an explicit choice to keep deadlines and skip those starts. A future reschedule can repair a missed start; it does not backfill work or change original commitments. Schema remains 6.

## Deleted task timelines (0.1.21)

Deleted tasks no longer appear as planned cards or original-plan outlines after adding work, resizing, changing views or reloading. Their recorded actual time and saved history remain available. This also handles past reservations retained by earlier builds without rewriting the workspace. Schema remains 6.

## Timeline edits keep unscheduled work separate (0.1.22)

Moving, extending or removing a break adjusts only work already reserved. Older unfinished tasks and unscheduled backlog are not pulled into the plan or allowed to move lunch. Task duration edits follow the same rule. Use Schedule task or the separate Review schedule action to deliberately plan additional work. Original dates, commitments and actual history stay retained; schema remains 6.

## Keep untracked time in forecasts (0.1.23)

Resizing a new ticket keeps other tasks' accepted reservations intact even when their planned start has passed without a running timer. Untracked minutes may move their forecast finish, but do not become extra cards or enlarge their reserved time. Break edits likewise displace only the capacity already reserved. Existing history and explicit splits remain retained; schema stays at 6.
