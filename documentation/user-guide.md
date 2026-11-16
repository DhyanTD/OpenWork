# Using Open Work

## Plan a day

Review your timezone, working days, hours and holidays in Settings. Create a project and tasks with remaining effort and an agreed deadline. An example workspace is available only while the database is empty.

Use **Review schedule**, inspect the revised finish times, then **Apply schedule**. Original deadlines and the first accepted plan stay available. Drag future blocks to move them, use the bottom handle to reserve more/less time, or press Enter to use date/time fields and split a block. Arrow keys move five minutes; Shift+arrow resizes. Review and apply every proposal. Resize changes reserved capacity by default. In the review, select **Also change remaining effort** when the extra or reduced time is a revised effort estimate.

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

### Read the sidebar by scheduled date

Each project groups its tasks by the first planned date on or after the date currently shown in the timeline. Move to another day with the date controls and the sidebar updates with it. An unscheduled task remains in **Unscheduled** until you reserve work for it.

Click a project name or its chevron to collapse or expand it. Inside, **Scheduled** opens by default with a line separating each date's tasks; **Unscheduled** starts collapsed. Both sections can also be collapsed independently. The list icon beside the project name opens that project's task table. Use Tab to focus a disclosure control and Enter or Space to toggle it.

**Settled** contains completed tasks and tasks whose final planned block is before the day you are reviewing. It is a view grouping only: an open task stays open, can still be inspected, edited or started, and no planned or actual time is changed.

Settled uses the same collapsible projects and Scheduled/Unscheduled sections. Its scheduled tasks are grouped by their last reserved date, most recent first; completed tasks without a reservation remain under Unscheduled. Collapse choices are remembered separately for each project in active work and Settled. Search reveals matching tasks inside collapsed sections, and clearing the search restores your browsing choices.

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

A start inside a fixed-time break, fixed event or another manual/pinned reservation must be changed. Longer work automatically splits around subsequent unavailable time. Unpin a task's existing pinned reservations explicitly before rescheduling it. Scheduling records no actual work; use Start task when you begin.

If you previously entered the intended start in Due by, clear or revise that value under Edit task with a reason. A task starting at 11:00 cannot also finish by 11:00 with 30 minutes remaining, so the app will correctly flag that deadline until you revise it. Original commitment history remains preserved.

## Add and adjust breaks

Use the chips above the day timeline: **Coffee 20m**, **Lunch 40m**, **Short break 10m**, or **Custom break**. Choose a time, label and duration, then preview. Breaks appear in their own labelled lane beside Planned and Actual. They reserve time; they do not start or stop a timer.

The default is **Move break after the task**. For work scheduled 11:00–12:00 and a 30-minute break requested at 11:30, the preview places the break at 12:00–12:30 and keeps the task continuous. Choose **Keep break time; move remaining work later** if the break must remain at 11:30. The task then continues after the break and its forecast finish moves to 12:30. The review asks whether to extend an affected agreed deadline; leave it unchecked to preserve the current due date. Original deadlines always remain in history.

Drag a future break chip to move it. Use its bottom handle to extend or shorten it, including after its start time has passed. The end stops at the current time rounded up to the next minute; it cannot be dragged into the past. Enter or double-click opens exact duration, type, label and removal controls. A started break's start is locked, including when its preferred time was earlier. Arrow keys move future breaks five minutes; Shift+arrow changes duration. All changes require preview and Apply. If the proposed end passes while reviewing, open a fresh preview. Pinned work and fixed events produce conflicts for fixed-time breaks; move the break or explicitly revise the conflicting reservation.

Task blocks support the same resize limit and exact duration editing, including while the task timer is running or its reservation has overrun. Future blocks can be moved; resizing a started block changes its end. Unpin pinned reservations before adjusting them. Shrinking a reservation alone does not reduce remaining effort: the planner still finds room for that effort. Use the effort checkbox to revise both. Actual records stay unchanged.

## Adjust task time directly in either lane

The bottom grip is visible on Planned and Actual task blocks, including short blocks and the compact week view. Drag it vertically to change duration. Planned changes still open the schedule review; their end cannot be before now.

For a completed Actual record, drag the bottom grip to extend or shorten it, or drag the body to move the whole interval while keeping its duration. Enter/double-click or click the grip for exact times. Arrow keys move by five minutes; Shift+arrow resizes. Actual records cannot extend into the future. A correction review shows recorded and proposed times, requires a reason and saves only when you choose **Save correction**. Cancel keeps the record unchanged. Overlaps or a concurrent workspace edit reject the correction. The original record remains in history; reports and remaining effort recalculate from the corrected record. Accepted reservations and original commitments stay separate. Any affected time-log allocations require review before further submission.

For a running task, the Actual grip adjusts that task's **planned end** while its actual elapsed time continues recording. During the drag, a dashed line says **Planned end**; review and Apply to change the reservation. Shift+arrow adjusts the existing planned end by five minutes. If the task has no accepted reservation, click the grip to schedule it first. Stop recording before correcting the completed actual record. The live grip does not create future actual work.

## Stop a task timer at its deadline

In **New task** or **Edit task**, choose **Task type → Auto-stop at deadline**, enter a future **Due by** time and save. The timer stops at the latest agreed due time; the task stays open for you to review or complete. The timer bar shows its cutoff. Standard tasks keep manual stopping, and existing tasks remain standard after upgrade.

Changing the agreed due time changes the cutoff. Extending a planned block or changing a forecast alone does not change it. After the deadline, extend Due by or switch back to **Standard task · manual stop** before starting again. If another activity interrupts the task, that activity continues normally; finishing it cannot automatically restart the expired task.

The desktop worker checks deadlines even when the window is hidden. It records the exact cutoff when the check runs and writes an audit entry. A fully quit app cannot run its worker; restart, sleep or clock gaps still require review. Confirming work through a gap closes an expired auto-stop task at its deadline; stopping at the heartbeat or leaving the gap never resumes an expired task or invents work after the cutoff. The day timeline expands to show recorded work outside normal hours.

Schema 3 upgrades preserve existing manual-stop behavior, commitments and actual history, with a consistent backup of modified/populated workspaces. Older Open Work builds do not support schema 3; use the new build or the documented backup recovery procedure.

Upgrading from schema 1 creates a consistent backup before converting the previous lunch setting into visible movable breaks on working days for the next 90 calendar days. There is no hidden recurring lunch gap after upgrade. Future breaks beyond those dates can be added directly in the timeline. Break edits and removals are retained in local audit history. Undo is available only while no newer workspace change would be overwritten.
