# Work interruption tracking

This app records a person's planned work and actual work across projects. It explains schedule changes while preserving the history of commitments and interruptions.

## Language

**Project working hours**:
The days and daily work period when a project's tasks may be scheduled. A project can inherit the workspace working hours or use its own period, including all-day or overnight work.
_Avoid_: Task deadline, timeline display range

**Archived project**:
A project set aside from active work while retaining its tasks, recorded work and history. Restoring it makes it available again without automatically restarting its tasks.
_Avoid_: Deleted project, completed project

**Task**:
A piece of work with an intended outcome, a remaining effort estimate, and a completion state. A task can exist without a deadline or an external Zoho task.
_Avoid_: Timer, time block

**Auto-stop task**:
A task whose running timer stops at its selected timer limit. The limit can follow the planned finish or the agreed deadline. Stopping leaves the task open for review.
_Avoid_: Automatic completion, forecast finish

**Planned finish**:
The end of the task's last accepted reservation. It changes when the accepted work schedule changes.
_Avoid_: Actual end, agreed deadline

**Timer limit**:
The time when an active task timer must stop under its selected rule. Manual timers have no timer limit.
_Avoid_: Completion, recorded work

**Recorded break**:
Time the person explicitly starts recording as a break. It pauses task tracking and stays separate from a planned break.
_Avoid_: Scheduled break as proof of a break taken

**Auto-start**:
Permission to begin tracking a task at its reserved start while the app is running and no other activity is being tracked. Missed time is not recorded retrospectively, and stopping the timer does not automatically start it again.
_Avoid_: Automatic scheduling, automatic completion

**Activity**:
What the person is doing at a particular time, such as task work, junior support, a client hotfix, a meeting, recovery, or a break.
_Avoid_: Task when there is no defined work outcome

**Planned block**:
A reservation of future time for a task or activity. Moving a planned block changes a plan, not the history of actual work.
_Avoid_: Time log, actual work

**Scheduled date**:
The local date on which work on a task is intended to begin. A reservation may start later when that time is unavailable.
_Avoid_: Deadline, forecast finish

**Settled task**:
A task explicitly marked completed and put aside from active planning after review. Its recorded time and commitment history are retained.
_Avoid_: Automatically completed, previous-date task

**Unsettled task**:
A task from an earlier work date that has not been explicitly settled. Its original work date stays visible until it is rescheduled or settled.
_Avoid_: Settled because its date passed

**Planned start**:
The chosen time to begin work on a task. It reserves available time independently of permission to start tracking and of a finish-by deadline.
_Avoid_: Actual start, due time

**Work segment**:
A recorded interval of actual activity. One person can have only one active activity at a time.
_Avoid_: Planned block

**Interruption**:
An unplanned demand that displaces another activity. Its record identifies the displaced work and the activity performed instead.
_Avoid_: Distraction when the work was necessary

**Recovery time**:
Time explicitly recorded for regaining context after an interruption. It is separate from the interruption's direct handling time.
_Avoid_: Automatic context-switch penalty

**Original estimate**:
The effort estimate recorded when a task was first planned. Later estimate revisions preserve it.
_Avoid_: Duration when referring to a schedule interval

**Remaining estimate**:
The current estimate of work still required to finish a task. It can change independently of a task's deadline.
_Avoid_: Deadline extension

**Original commitment**:
The first deadline accepted for a task. It remains visible when commitments change.
_Avoid_: Current forecast

**Agreed deadline**:
The latest explicitly recorded commitment for a task. A forecast does not change it.
_Avoid_: Forecast, rescheduled finish

**Forecast finish**:
The calculated time at which a task should finish under the current estimates, work calendar, and work order.
_Avoid_: Promise, agreed deadline

**Baseline plan**:
A saved, accepted plan used to compare later schedules. A new baseline preserves the previous baseline.
_Avoid_: Current plan

**Schedule change**:
A recorded revision to planned work, with its reason and before-and-after values.
_Avoid_: Actual work correction

**Deadline impact**:
The change in a task's forecast or lateness relative to a recorded reference. It is distinct from time spent handling an interruption.
_Avoid_: Interruption duration as an equivalent

**Daily report**:
A dated account of actual work, interruptions, schedule changes, and remaining commitments for a manager.
_Avoid_: Timesheet when it includes forecasts and explanations

**Export allocation**:
The portion of reviewed actual work assigned to one external task or general activity for time logging.
_Avoid_: New work when exporting existing work

**Submission**:
An attempt to deliver an export allocation to the external timesheet system. Local enqueue and external acceptance are different stages.
_Avoid_: Synced when only queued

**Uncertain submission**:
A submission whose external effect cannot yet be confirmed. Repeating it can create a duplicate.
_Avoid_: Failed when failure has not been established

**Planned break**:
A reserved pause in the work plan, such as lunch or coffee, with a chosen time and duration. It is separate from recorded break activity.
_Avoid_: Time log, fixed lunch window

**Break type**:
The named purpose of a planned break, such as lunch, coffee or a custom pause. Each break can have its own duration.
_Avoid_: Task category

**Break overlap choice**:
The decision to move a planned break after overlapping work or keep its time and move the remaining work later. It does not by itself change an agreed deadline.
_Avoid_: Automatic deadline extension


**Time spent**:
The total effective recorded work for a task across all dates, including its bounded live session. Superseded records, breaks, recovery and unreviewed gaps are excluded. Approximate work is identified within the total.
_Avoid_: Planned duration, remaining effort

**Current session**:
The interval being recorded for the task now. Starting again creates another session while retaining the task's total time spent.
_Avoid_: Lifetime total, planned block


**Zoho task status**:
The status assigned to a task in Zoho Projects. Active Zoho tasks are those that Zoho has not closed or completed.

**Local OZT connection**:
A connection to the signed-in OZT session and project already selected on this computer. It lets Open Work browse Zoho tasks and submit reviewed time while keeping its own submission history.

**Direct Zoho connection**:
A link from Open Work to one Zoho Projects project for a signed-in Zoho account. A single sign-in can be used with several project connections.

**Zoho task publication**:
The act of creating a Zoho ticket for a task already in Open Work. The local task links to the new ticket once Zoho confirms creation.
