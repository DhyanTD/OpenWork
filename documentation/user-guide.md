# Using Open Work

## Plan a day

Review your timezone, working days, hours, break and holidays in Settings. Create a project and tasks with remaining effort and an agreed deadline. An example workspace is available only while the database is empty.

Use **Review schedule**, inspect the revised finish times, then **Apply schedule**. Original deadlines and the first accepted plan stay available. Drag future blocks to move them, use the bottom handle to reserve more/less time, or press Enter to use date/time fields and split a block. Arrow keys move five minutes; Shift+arrow resizes. Review and apply every proposal. Resize reserves capacity; use the task editor to revise the actual effort estimate.

Fixed events reserve calendar space without logging work. Planning is bounded to a 90-day horizon and explains conflicts rather than inventing an achievable finish.

## Capture the real day

Start a task. When something interrupts it, choose **Interrupt**, describe the work, give a reason and an initial estimate. Private requester details stay out of the default manager report. Nested interruptions preserve the resume chain.

Choose **Resume previous**, **Record recovery** or stop when finished. Recovery is optional actual time, not an automatic penalty. Use **Log past work** for missed records and **Activity** to correct closed records. Corrections require a reason and retain the earlier record. Overlaps must be explicitly resolved.

After restart or a detected timer gap, review whether to stop at the last heartbeat, leave an unclassified gap and resume now, or confirm that you worked continuously. Do not use continuous confirmation to fill unknown time.

## Explain the day

Reports show recorded time, interruption titles and the current task outlook. Review and edit the text before copying or exporting. Save a snapshot to retain exactly what you shared. The app never sends a manager report automatically. Current forecasts are identified as current; saved report snapshots retain their original wording/cutoff.

CSV exports closed effective records; JSON exports complete history and may contain private notes. An unfinished timer is not a timesheet entry. OZT preparation uses reviewed closed portions and a separate explicit submission step; see the integration guide.

## Install and run

For this CachyOS/Hyprland build, make the supplied AppImage executable if your download method removed its executable permission, then run it. It needs no source checkout, dev server or OZT for local tracking. The build is an initial implementation awaiting the native qualification listed in `acceptance.md`.

The normal database is under the app-data folder shown in Settings, usually `~/.local/share/io.dhyantd.openwork/`. Development/browser tests use separate generated databases. Do not treat the example/browser workspace as your native work database.

For an optional Hyprland binding, configure your own executable path in the suggested `open-work --quick-interrupt` command shown in Settings. The running app uses a single-instance guard. The binding and focus behavior still require native qualification; the in-app Interrupt button is always available.

## Workspace controls

Select a sidebar task to inspect its estimate, deadlines, current forecast and recorded impact. Its play button starts actual tracking. Selecting alone never logs time. The timer stays at the bottom when changing views.

Use Ctrl+K for commands and task search, Ctrl+Shift+I for interruption capture, Ctrl+B to show/hide the sidebar and Ctrl+Shift+B for task details. Escape dismisses dialogs. Resize panes with their dividers; the arrow keys also work when a divider has keyboard focus. Pane preferences are remembered on this device. Change the theme in Settings → Appearance.

In the native app, drag the top bar to move the window and use its minimize/maximize/close controls. Closing while tracking offers a choice to keep recording in the background or stop first. Review an unexplained timer gap before choosing Stop and close. Browser previews omit these native window controls.

## Reading task controls and Today

When a task is tracking, its action changes from the play icon to the square Stop icon everywhere. The task list says Running and the inspector shows Timer: Running. Stopping a timer keeps the task open; finishing the task is a separate edit.

Two planned blocks with the same title can be two parts of one task, for example before and after lunch. Today now says “1 task · 2 blocks” and labels each part. Planned time has dashed edges and diagonal hatching; actual time uses solid edges and recorded/live icons. Actual sessions count starts and stops, not additional tasks. Previously recorded sessions remain in history.

## Start a task on a specific future day

Due by means “finish by”; it is not a scheduled start. A future due date can therefore coexist with an earlier automatic forecast and no reserved block on the due-date day.

To work on a task at November 2, 11:00:

1. Select the task and choose **Schedule task** in the right inspector. An empty day also offers **Schedule selected task**.
2. Set **Scheduled start** to November 2 at 11:00 in your workspace timezone.
3. Choose **Preview schedule**, review affected reservations and due dates, then **Apply schedule**.
4. The day view opens November 2 with the task in Planned. For 30 minutes of remaining work, its scheduled block is 11:00–11:30 and its forecast finish is 11:30, provided that time is available.

A start inside a break, fixed event or another manual/pinned reservation must be changed. Longer work automatically splits around subsequent unavailable time. Unpin a task's existing pinned reservations explicitly before rescheduling it. Scheduling records no actual work; use Start task when you begin.

If you previously entered the intended start in Due by, clear or revise that value under Edit task with a reason. A task starting at 11:00 cannot also finish by 11:00 with 30 minutes remaining, so the app will correctly flag that deadline until you revise it. Original commitment history remains preserved.
