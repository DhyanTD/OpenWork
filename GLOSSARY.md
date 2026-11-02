# Work interruption tracking

This app records a person's planned work and actual work across projects. It explains schedule changes while preserving the history of commitments and interruptions.

## Language

**Task**:
A piece of work with an intended outcome, a remaining effort estimate, and a completion state. A task can exist without a deadline or an external Zoho task.
_Avoid_: Timer, time block

**Auto-stop task**:
A task whose running timer stops at its agreed deadline. Stopping the timer leaves the task open for review and does not mean the work is complete.
_Avoid_: Automatic completion, forecast finish

**Activity**:
What the person is doing at a particular time, such as task work, junior support, a client hotfix, a meeting, recovery, or a break.
_Avoid_: Task when there is no defined work outcome

**Planned block**:
A reservation of future time for a task or activity. Moving a planned block changes a plan, not the history of actual work.
_Avoid_: Time log, actual work

**Scheduled date**:
The first planned-work date for a task on or after the date being reviewed. It organizes the task list without changing the task's plan.
_Avoid_: Deadline, forecast finish

**Settled task**:
A task placed in the past-work view because it is completed or all of its planned blocks are before the date being reviewed. Settling does not complete, archive or otherwise change the task.
_Avoid_: Completed task when the task remains open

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
