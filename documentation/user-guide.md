# Using Open Work

## Switch profiles

Click the profile name at the bottom of the sidebar or press **Ctrl+K** and search for **profile**. Pick **Work**, **Personal** or **New profile**. Use the pencil to rename a profile. Open Work remembers your last selection.

**Work** keeps your existing data. Other profiles start empty, with their own projects, calendar, timeline, reports, backups and Zoho sign-in. The plug beside the profile name opens Integrations for the current profile. Theme and pane sizes are shared.

Pause or stop your timer before switching. You can resume a paused task when you return. Only the open profile can start timers automatically. A missed start in another profile adds no time.

## Plan a day

**Today** and **Tomorrow** sit beside the day timeline. **Add task** under either day sets the start date in the draft. Drag a task onto **Planned** to review a new time. For keyboard scheduling, open the task and choose **Schedule task**.

Use **Description** for context or steps. Paste a screenshot into the field, click **Paste image** on Linux, or choose **Add image** to select a file. Each task supports four PNG, JPEG, WebP or GIF images up to 5 MB each. Click a thumbnail in Task details to see it larger. Use **Edit task** to add or remove images. Images are saved locally and included in workspace backups.

Day and Week timelines show the full local day, from **00:00** through **24:00**. Scroll the center pane to reach early morning or late-night time; the bottom activity timer stays visible. Working hours still control automatic scheduling and forecasts, and do not hide hours from the timeline.

Opening today's timeline automatically brings the current hour into view, including late at night. **Today** and the **Go to today** command bring it back after you scroll elsewhere. The Week view reveals the current-time marker in today's column. Clock ticks and background refreshes preserve your manual scroll position.

**Start at** suggests the first free minute from the chosen day within the selected project's working hours. It skips the running task's timer limit or estimated end, plus booked work, breaks and fixed events. **Due by** follows the start and remaining effort until you edit it.

Click a time field to open the hour and minute lists. Scroll or use the arrow keys to choose a time, then select **Set time**. Escape closes the picker and keeps the previous time.

Review your timezone, working days, hours and holidays in Settings. New tasks default to **Schedule automatically**, **Auto-start timer** and **Task type → Auto-stop at planned finish**. Enter **Start at** and remaining effort; **Due by** is calculated alongside the effort field. Changing Due by recalculates the remaining minutes, and changing Start at recalculates Due by. Saving immediately reserves available work time from the chosen start; Auto-start separately permits live tracking at that reservation while the app runs. Existing reservations and fixed events keep their times; flexible breaks follow continuous work. If today's chosen start has passed, the next available slot is used. Turn off Auto-start for manual starting, or choose Standard task for manual stopping. Turning off Schedule automatically leaves work in Unscheduled and disables Auto-start. Existing tasks keep their saved settings. An example workspace is available only while the database is empty.

For example, Start at 17:20 with 60 remaining minutes proposes Due by 18:20. Picking Due by 18:00 changes effort to 40 minutes. These are elapsed minutes, including overnight date changes; calendar conflicts can still move a reservation or forecast. If Start at has passed, or the task is unscheduled, the calculation uses the next whole minute so already elapsed work is not counted again. Due by cannot precede this reference. Existing tasks retain their values when the editor opens. Editing either timing field changes the draft pair; **Save revision** confirms both with a reason and preserves original estimates/deadlines. Closing the dialog discards the draft. Standard tasks can clear Due by without changing effort.

**Warn if overdue** turns on when you choose **Due by** yourself or accept a deadline extension. For an older task or an estimated due time, choose **Edit task → Warn if overdue** to confirm the existing time. A new due time calculated from start or effort has warnings off by default.

The board counts elapsed time after the due time passes. After 24 hours it shows whole days, such as **11 days overdue**. Only scheduled, unfinished tasks count. **Unscheduled** and **Later** stay clear of warnings. The checkbox leaves timer settings unchanged.

Use **Review schedule**, inspect the revised finish times, then **Apply**. The review shows affected tasks with finish and due times. Change effort or extend a due date beside its task. Open **Details** for the full schedule. Original deadlines and the first accepted plan stay available. Drag future blocks to move them, use the bottom handle to reserve more/less time, or press Enter to use date/time fields and split a block. Arrow keys move five minutes; Shift+arrow resizes. Review and apply every proposal. Resizing updates remaining effort to match the task's future reserved work by default. Uncheck **Update remaining effort to match planned work** to reserve buffer instead. Moving a block without changing its duration leaves effort unchanged. Due by changes only if you select its extension in review.

If a move or resize runs into another task, the review keeps any work that fits before it and moves the rest later. Work carried into a later date uses gaps around existing bookings. **Forecast only** means the estimated finish moved while the booked time stayed in place. A drop can use after-hours time. Check **Extend project hours for this change** to give displaced work extra time on the affected dates. Choose a different slot if it overlaps pinned work or a fixed event.

Continuous work stays in one planned card when more remaining time is allocated beside its reservation. Older adjacent automatic fragments are joined when you review and apply a schedule. Actual records are not combined. Real gaps, pinned boundaries and **Split into two blocks** keep separate parts. The review shows the resulting block count; a real reservation shorter than a minute reads **<1m**. If you shorten a reservation without reducing effort, the estimate may still need later time; the review explains this. Keep **Update remaining effort to match planned work** checked to shorten the task itself.

When dragging a task handle, watch the Planned card grow or shrink. A running task's Actual handle adjusts from its existing planned finish and updates that same Planned card. The changed size remains visible as **Preview** while you review it. **Apply** keeps it; closing the review restores the saved size. Ongoing reservations keep their accepted start. For a timer with a scheduled stop, the Actual card reaches that stop and uses hatching for the time ahead.

Fixed events reserve calendar space without logging work. Planning is bounded to a 90-day horizon and explains conflicts rather than inventing an achievable finish.

## Capture the real day

The top timer, Focus mode and the running task card show **Today**. Pausing freezes the clock. Resuming adds to the time already worked on that task today, excluding the pause. The daily clock resets at midnight in your workspace time zone.

The smaller **total** includes earlier days. Hover over the running clock to see the current session. The task list, sidebar and task details also show **Time spent** across all dates and **Session** for the current stretch of work.

If you forgot to start a timer, select **Log time** in Task details or **Log time…** in the task menu. Confirm when you worked and select **Save time**. The entry appears in Actual and adds to the task's Time spent. If a timer is running, the form suggests an end at or before its start. If the range overlaps a closed recording, select **Replace overlapping recorded time** to assign that portion to this task. Work outside the overlap still counts for the original activity.

If you forgot to pause, open the day you recorded the work. Right-click the task and choose **Log time… → Fix end time**. Select the session, set **Stopped at** and review the time to remove. **Save correction** shortens the recording and updates the task total. The original stays in history. If the timer is still running, pause it first.

Use the task's Start/Stop button to control its timer. Starting again adds a session to the same task total. Interrupting it pauses its clock; **Resume previous** continues in a new session. Breaks, recovery and unreviewed gaps do not count toward task time. Approximate work is labelled within the total. Correcting recorded work updates the total while retaining the earlier record. Moving or resizing a plan does not add work.

On today's Planned cards, select **Pause** to end the live session in Actual. When the timer is free, select **Resume** on any ticket you've worked on or **Start** on a new one. You can return to a paused ticket later, within its existing timer limit. Each switch begins a new session. Paused time stays untracked, and the pause survives reopening the app.

When short timer sessions crowd the Actual lane, open the session count to see their start, end and duration. Select a session to inspect it or use its pencil to correct its time. **Earlier plan** in the Planned header reveals elapsed reservations at their original times.

If you switch away during a planned task or break, use its calendar-clock button (**Move remaining time**). Choose a date and time, preview the first free slot, then select **Apply**. The elapsed portion stays in place, and Actual keeps the sessions you recorded.

Start a task. When something interrupts it, choose **Interrupt**, describe the work, give a reason and an initial estimate. Private requester details stay out of the default manager report. Nested interruptions preserve the resume chain.

Choose **Resume previous**, **Record recovery** or stop when finished. Recovery is optional actual time, not an automatic penalty. Use **More actions → Log past work** for missed records and **Activity** to correct closed records. Corrections require a reason and retain the earlier record. Overlaps must be explicitly resolved.

After restart or a detected timer gap, review whether to stop at the last heartbeat, leave an unclassified gap and resume now, or confirm that you worked continuously. Do not use continuous confirmation to fill unknown time.

During review, the Actual card and bottom timer freeze at the last confirmed heartbeat and show **Paused · gap review**. They do not show the current clock as recorded work. The banner names the affected activity. If its auto-stop deadline has passed, the label becomes **Deadline reached · gap review** and resuming is disabled. Choose **Discard gap & stop** to end at the confirmed boundary, or **I worked until the deadline** only if you did; confirmation never records time beyond the agreed deadline. The task stays open. Review the gap before changing its due time or starting again.

## Explain the day

Reports show recorded time, interruption titles and the current task outlook. Review and edit the text before copying or exporting. Save a snapshot to retain exactly what you shared. The app never sends a manager report automatically. Current forecasts are identified as current; saved report snapshots retain their original wording/cutoff.

Use the **Project** filter in Reports to view and export one project for the selected date. **All projects** includes unassigned work. Saved reports are listed under the project selection they were created with.

**Export Excel** opens Save As. Choose the folder and filename for the workbook. It includes a daily summary, recorded activity and current task outlook, with filters on the detail tabs. If you edit the text or open a saved report, the workbook contains the text shown in the editor. **Export Markdown** also opens Save As.

CSV exports closed effective records; JSON exports complete history and may contain private notes. An unfinished timer is not a timesheet entry. Zoho exports use reviewed closed portions and a separate submission step. See the [integration guide](direct-zoho.md).

## Install and run

For this CachyOS/Hyprland build, make the supplied AppImage executable if your download method removed its executable permission, then run it. It needs no source checkout, dev server or OZT for local tracking. The build is an initial implementation awaiting the native qualification listed in `acceptance.md`.

The normal database is under the app-data folder shown in Settings, usually `~/.local/share/io.dhyantd.openwork/`. Development/browser tests use separate generated databases. Do not treat the example/browser workspace as your native work database.

For an optional Hyprland binding, configure your own executable path in the suggested `open-work --quick-interrupt` command shown in Settings. The running app uses a single-instance guard. The binding and focus behavior still require native qualification; the in-app Interrupt button is always available.

## Workspace controls

Select a task on the board, in the sidebar or on the timeline to open its details. Expand **Details** for the original commitment and project hours, or **Why it moved** for schedule history. The play button starts actual tracking. The timer stays at the bottom when changing views.

Drag an **Unscheduled** task onto either day to review its next available start. Drag a scheduled task back into **Unscheduled** to release its remaining booked time. Choose **Apply** to save either move. Earlier unfinished tasks appear under **Unsettled** in the sidebar. Recorded time stays in Actual. You can also edit the task's schedule in its details.

To move unfinished work, drag its card onto another day or right-click it and choose **Move to future day…**. Pick the date and choose **Preview move**. You can move yesterday’s task to **Today** even if its booking has ended. To choose an exact time, drag the card onto **Planned**.

When a booking has started and you move the task to another day, the original day shows its start time and **Moved to** followed by the new date. Select that entry to open the task. Use the new card to drag it or resume its timer.

To reverse a move, right-click the **Moved to** entry and choose **Undo move**. You can also focus the entry and press **Shift+F10**. This restores the task’s previous booking and keeps your recorded time. If its timer is running, pause it first. If the booking has changed or the previous slot is occupied, use **Reschedule…**.

Only the remaining work counts toward the new day’s plan. **Actual** keeps the time you recorded on each day. For a paused task, choose **Apply** and resume when ready. For a running task, **Pause and move** records time up to confirmation. **Cancel** leaves the timer running.

To set a task aside, drag it onto **Later** below **Unscheduled** or right-click it and choose **Move to Later**. For a scheduled task, review the time being released and choose **Apply**. Recorded work and deadlines stay intact.

Click **Later** to see the tasks you put there. The board remembers whether you left it open. Drag a task back to **Unscheduled** or onto a day to schedule it. Starting a task also takes it out of Later.

### Read the sidebar by scheduled date

Each project groups tasks by their intended start date in the workspace timezone. The actual reservation may be later when that time is occupied. Move to another day with the date controls and the sidebar updates with it. Unscheduled tasks use their creation date. Forecasts alone do not count as reservations in the sidebar or Planned lane.

Click a name under **Projects** to filter the current view without changing the date. The filter follows you between **Today**, **All tasks**, **Reports** and **Activity**. New tasks default to the selected project. Shared breaks, calendar events and the running timer stay visible.

Choose another project to switch. Click **×** beside the project name or click the selected project again to clear the filter. Your search stays in place. For more than 100 matches in **All tasks**, use **Show more** at the bottom of the list.

To browse tasks in the sidebar, use the chevron beside a project. Only one project opens at a time. **Scheduled** opens by default and groups tasks by date. **Unscheduled** appears when it has tasks and starts collapsed. Use Tab to focus a control and Enter or Space to toggle it.

**Unsettled** contains unfinished tasks from dates before the day you are reviewing, with their original work dates separated by lines. They stay open until you explicitly settle or reschedule them; they are not silently carried forward into tomorrow's plan. When the app stays open across midnight while viewing today, it follows the new day automatically.

**Settled** contains completed tasks. Unsettled and Settled sit at the bottom of the sidebar, just above Integrations and Settings, and both start collapsed. Click their headings to expand them; your choices are remembered. Their content scrolls within the sidebar while the bottom tools stay accessible. Both use the same project/date groups and Scheduled/Unscheduled sections. Settled scheduled tasks use their last reserved date, most recent first; completed tasks without reservations stay in Unscheduled. Search reveals a matching project and its containing sections while keeping only one project expanded. You can open another matching project; clearing search restores your browsing choices.

Right-click a task on the board, sidebar or timeline, or a row in the Tasks list. **Shift+F10** opens the same menu from a focused task. Every sidebar task also has a **three-dot menu**. Choose Edit, Reschedule, Settle, status (Open, In progress, Blocked, Completed), priority or Delete. **Settle marks the task completed and moves it to Settled**; Reopen clears settlement. Blocking, settling or deleting releases future reservations and stops only that task's timer. Choosing In progress changes status without starting a timer. Delete asks for confirmation, hides the task from current lists, and preserves recorded time, reports and audit evidence. An earlier reopened task remains Unsettled until rescheduled. The menu supports arrow keys, Home/End and Escape.

Deleted tasks are also hidden from Planned in Day and Week, including their original-plan outlines. Adding or readjusting another task will not bring them back. Actual time already recorded for a deleted task remains visible as history; it is not another scheduled task. Past reservations and original baselines stay retained in stored history, including those created by older builds.

Use Ctrl+K for commands and task search, Ctrl+Shift+I for interruption capture, Ctrl+B to show/hide the sidebar and Ctrl+Shift+B for task details. Escape dismisses dialogs. Resize panes with their dividers; the arrow keys also work when a divider has keyboard focus. Pane preferences are remembered on this device. Change the theme in Settings → Appearance.

In the native app, drag the top bar to move the window and use its minimize/maximize/close controls. Closing while tracking offers a choice to keep recording in the background or stop first. Review an unexplained timer gap before choosing Stop and close. Browser previews omit these native window controls.

## Reading task controls and Today

When a task is tracking, its action changes from the play icon to the square Stop icon everywhere. The task list says Running and the inspector shows Timer: Running. Stopping a timer keeps the task open; finishing the task is a separate edit.

Two planned blocks with the same title can be parts of one task, for example before and after lunch. The board shows one row for the task on each reserved day, and the timeline labels the separate parts. Dashed blue blocks show planned work. Solid green shows recorded work, and green hatching marks time until auto-stop.

## Start a task on a specific future day

Due by means “finish by”; it is not a scheduled start. A future due date can therefore coexist with an earlier automatic forecast and no reserved block on the due-date day.

To work on a task at November 2, 11:00:

For a new task, leave **Schedule automatically** selected, enter November 2 at 11:00 in **Start at**, and save. For an existing task, edit Start at or use its three-dot **Reschedule…** option. The separate reviewed scheduling workflow is still available:

1. Select the task and choose **Schedule task** in the right inspector. An empty day also offers **Schedule selected task**.
2. Set **Scheduled start** to November 2 at 11:00 in your workspace timezone.
3. Choose **Preview schedule**, review affected reservations and due dates, then **Apply**.
4. The day view opens November 2 with the task in Planned. For 30 minutes of remaining work, its scheduled block is 11:00–11:30 and its forecast finish is 11:30, provided that time is available.

A start inside a fixed-time break, fixed event or another manual/pinned reservation must be changed. Longer work automatically splits around subsequent unavailable time. Unpin a task's existing pinned reservations explicitly before rescheduling it. Scheduling records no actual work; use Start task when you begin.

If you previously entered the intended start in Due by, clear or revise that value under Edit task with a reason. A task starting at 11:00 cannot also finish by 11:00 with 30 minutes remaining, so the app will correctly flag that deadline until you revise it. Original commitment history remains preserved.

## Add and adjust breaks

Open **Break** above the day timeline and choose **Coffee 20m**, **Lunch 40m**, **Short break 10m** or **Custom break**. Choose a time, label and duration, then preview. Planned breaks appear alongside tasks in **Planned**. To take a break, open its chip with Enter or double-click and choose **Start Coffee now**, **Start Lunch now** or the matching label. This closes the current work session at the moment you start the break. **Resume previous** ends the recorded break and returns to the task if its timer limit still allows it. Scheduling a break alone records no actual time.

Right-click an in-progress break on the timeline and choose **Finish break**. A running break timer stops immediately. For a break you only scheduled, choose **Finish break…** and **Apply** to free the rest of its reserved time.

Adding, resizing, moving or removing a break adjusts only work already reserved. If your plan contains only lunch, extending it changes the lunch block alone. Older unfinished tasks and unscheduled backlog are not added or used to push the break later. Their work dates and deadlines stay unchanged. The same restriction applies when resizing a scheduled task. Use **Schedule task** or the separate **Review schedule** action to deliberately reserve additional work.

The default is **Move break after the task**. For work scheduled 11:00–12:00 and a 30-minute break requested at 11:30, the preview places the break at 12:00–12:30 and keeps the task continuous. Choose **Keep break time; move remaining work later** if the break must remain at 11:30. The task then continues after the break and its forecast finish moves to 12:30. The review asks whether to extend an affected agreed deadline; leave it unchecked to preserve the current due date. Original deadlines always remain in history.

The preview shows both tasks and breaks at their proposed times; Cancel returns to the saved plan. Planned spans and breaks follow the time axis at their actual reserved duration, including short entries. Very short spans use a narrow time rail with a separate selectable label; the label's height does not reserve extra time. Hover or press Enter for exact times. Work before a fixed-time break remains before it; the remaining work starts after the break ends.

Drag a future break chip to move it. Use its bottom handle to extend or shorten it, including after its start time has passed. The end stops at the current time rounded up to the next minute; it cannot be dragged into the past. Enter or double-click opens exact duration, type, label and removal controls. A started break's start is locked, including when its preferred time was earlier. Arrow keys move future breaks five minutes; Shift+arrow changes duration. All changes require preview and Apply. If the proposed end passes while reviewing, open a fresh preview. Pinned work and fixed events produce conflicts for fixed-time breaks; move the break or explicitly revise the conflicting reservation.

Task blocks support the same resize limit and exact duration editing, including while the task timer is running or its reservation has overrun. After a resize, edit **Planned start** or **Planned end** in **Review changes**, then choose **Update preview** and **Apply**. A started block keeps its start locked. Unpin pinned reservations before adjusting them. Resizing revises remaining effort by default. Uncheck the effort checkbox to change the reservation alone; its unchanged effort can still require later time. Actual records stay unchanged.

## Adjust task time directly in either lane

Hover or focus a task card to reveal its controls. The active card keeps its controls visible. Drag the bottom grip vertically to change duration. Planned changes open the schedule review and require an end at or after now.

For a completed Actual record, drag the bottom grip to extend or shorten it, or drag the body to move the whole interval while keeping its duration. Enter/double-click or click the grip for exact times. Arrow keys move by five minutes; Shift+arrow resizes. Actual records cannot extend into the future. A correction review shows recorded and proposed times, requires a reason and saves only when you choose **Save correction**. Cancel keeps the record unchanged. Overlaps or a concurrent workspace edit reject the correction. The original record remains in history; reports and remaining effort recalculate from the corrected record. Accepted reservations and original commitments stay separate. Any affected time-log allocations require review before further submission.

For a running task, the Actual grip adjusts that task's **planned end** while its actual elapsed time continues recording. During the drag, a dashed line says **Planned end**; review and Apply to change the reservation. Shift+arrow adjusts the existing planned end by five minutes. If the task has no accepted reservation, click the grip to schedule it first. Stop recording before correcting the completed actual record. The live grip does not create future actual work.

Resizing one task preserves the reserved duration of other tasks. If another task's planned start passed without its timer running, its remaining estimate is still unchanged. Its forecast may move later, but resizing your new task will not add those untracked minutes as another planned card. Break edits move only time already reserved; original estimates and recorded work stay separate.

If an older build already saved an unwanted extra block, use **Undo schedule** when that change is still the latest revision, then review the resize again. If newer changes prevent Undo, use **Schedule task** to explicitly review a replacement reservation for the affected task. Existing saved blocks are not silently deleted by this fix.

## Choose when a task timer stops

New tasks use **Auto-stop at planned finish**. The timer follows the end of the task's last accepted reservation. Applying a resize or moving work after coffee updates that limit. **Planned finish**, **Forecast finish**, **Timer stops** and **Agreed due** appear separately in task details. The running timer and live Actual label show the cutoff. The solid fill shows elapsed work. The live card uses hatching for time until the stop. After stopping, the card shows the recorded session.

Choose **Auto-stop at deadline** for a hard cutoff at Agreed due. Changing the reservation does not change that cutoff. Select an offered deadline extension during schedule review if you want to revise the commitment. **Standard task · manual stop** keeps recording until you stop it. Existing tasks retain their chosen type; edit a task to switch modes.

A planned-finish task needs a reservation with a future end before it can start or resume. Stop a running timer or change its type before removing its reservation. An expired timer leaves the task open for review, and stopping it does not complete the task. The desktop worker checks timer limits while the window is hidden. A fully quit app cannot run its worker. Restart, sleep and clock gaps require review; confirmed work is capped at the selected timer limit, and expired work cannot resume through a gap.

Schema 7 enables the planned-finish choice. It preserves existing task choices, accepted plans, original commitments, actual records, baselines and saved reports. Populated or modified workspaces receive a consistent backup before upgrade. Older builds reject schema 7. Use this build or restore a matching pre-upgrade backup with a compatible older build.

Schema 8 saves explicit task pauses. Open Work backs up populated or modified workspaces before this upgrade. Use a schema 8 build with the upgraded database.

## Start tracking automatically

**Auto-start timer** is enabled by default for new tasks and can be changed in Edit task. It needs a scheduled start. It follows the accepted reservation, which may be later than the requested Start at when other work occupies that time. The inspector shows its pending time or **Waiting for current activity**. Auto-start waits for another task, interruption or break timer to stop, and records only from the instant it actually begins. It skips expired reservations, expired auto-stop deadlines and tasks with no remaining estimate.

A pending start runs once. Starting manually consumes it; stopping, switching or an interruption cannot cause the same start to fire again. To arm a new start, reschedule the task or turn Auto-start off and on again. Disabling Auto-start, blocking, settling or deleting a task cancels its pending start. With the app fully quit, missed starts are skipped on reopening. Sleep/clock gaps skip missed starts as well, and an unresolved timer gap still needs review. Auto-start never fills missed time retrospectively. The app's worker runs while its window is hidden; native sleep/compositor qualification is still listed in acceptance.md.

Schema 4 adds planned starts, creation dates and explicit settlement/deletion dates. Existing accepted reservations provide the initial work date. Legacy tasks without reservations use their latest estimate checkpoint because older databases did not record creation separately; those dated today are automatically reserved when the calendar has room. Existing completed tasks become Settled; earlier unfinished tasks remain Unsettled. Modified/populated workspaces receive a consistent pre-upgrade backup. Older builds do not support schema 4; use the new build or the documented backup recovery procedure.

Schema 6 adds optional project working hours and preserves inherited baseline calendars. Existing projects keep using workspace hours; upgrading does not move accepted tasks. Modified/populated workspaces are backed up before upgrade, and schema 1–5 backups can be restored and upgraded. Older builds cannot open schema 6. Earlier schema 5 adds auto-start permission, disabled for existing tasks; new-task defaults do not change old choices.

## Repair a skipped auto-start

A task using **Auto-stop at deadline** cannot start at or after its agreed Due by. Planned-finish timers use the accepted reservation instead. Moving its reserved work does not silently move that cutoff. For example, a 00:13 start with a 00:10 deadline will be skipped, even with auto-start enabled. Task details now show **Blocked by deadline**, **Deadline passed**, or the recorded skip reason instead of only No pending start.

Use **Schedule task**, choose a future start and open the preview. Select **Extend [task] to…** for the tasks whose agreed deadlines you want to revise. If you deliberately keep deadlines that prevent automatic starting, explicitly select **Keep current deadlines; skip these auto-starts**. Then apply. Extensions are also offered when moving a task earlier if it still finishes after its deadline, and when resizing a reservation without worsening its forecast. Unrelated unchanged deadline issues are excluded from a task or break edit's extension choices.

A missed start is never filled in as actual work. Repair reserves future work and rearms its timer; the original deadline, original plan, recorded work and journal remain retained. A manual stop still consumes that start, so it will not restart by itself. To record work you really did during a missed period, use Log past work and review the actual entry separately.

## Project working hours and archiving

Use the three-dot menu beside a project → **Edit project & working hours**, or **Edit project hours** in task details. Use **Manage projects** beside the Projects heading or in Settings to create/edit projects and manage archived ones. The folder button adds a project directly. Project name and color are editable.

Choose **Use workspace hours**, **All day · 24 hours**, or **Custom work period**. Select working days and optional additional days off. An end earlier than the start continues into the next day; selected weekdays identify when that shift starts. Workspace holidays also apply and prevent overnight work continuing into a holiday. All projects use the workspace timezone. Different project periods still share your one-person availability, fixed events and breaks.

The task form and task details show the hours that apply to your project. Automatic scheduling uses those hours by default. To work late once, choose **Allow for this task only** under **Outside working hours**. The exception keeps regular project hours, other bookings and fixed breaks intact.

If you drag a task onto a full day, **Review changes** shows the next regular slot and an earlier option when time is free that day. Check the box to preview the earlier slot, then select **Apply**. In **Add a task**, use the earlier time offered below **Start at** or choose a time yourself. An exact start on the timeline outside working hours shows a warning before you apply it.

Changing hours offers **Rebuild this project's future schedule** by default. Review the forecast changes and deadline warnings, then apply or cancel. Rebuilding retains other projects, pinned reservations and work already started; conflicts require review. Clear the checkbox to keep accepted reservations and use the new hours only for new planning. Original commitments, recorded time and original baseline calendars remain intact. A task intended for a later date is never pulled into today by a wider work period.

**Archive project** removes it from active work, releases its future reservations, cancels pending auto-starts and stops its running timer when applied. Tasks retain their status and history; saved report snapshots remain unchanged. Use **Manage projects → Archived projects → Restore** to bring it back. Restoration does not restart a timer or rearm an old start; explicitly schedule its work when ready. Project removal is archival; there is no permanent project deletion control.

Upgrading from schema 1 creates a consistent backup before converting the previous lunch setting into visible movable breaks on working days for the next 90 calendar days. There is no hidden recurring lunch gap after upgrade. Future breaks beyond those dates can be added directly in the timeline. Break edits and removals are retained in local audit history. Undo is available only while no newer workspace change would be overwritten.
