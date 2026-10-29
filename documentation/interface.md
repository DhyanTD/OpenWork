# Workspace interface

The day view displays local tasks alongside separate planned and actual time lanes. An optional example workspace can be loaded only into an empty database. It contains synthetic projects/tasks, not office or client data.

Start work on a task, use Interrupt to save its place, then resume the prior activity or record recovery. Log past work and correct closed records from Activity. Changes require a reason; overlapping actual work must be explicitly resolved. Short recorded events remain in reporting without being inflated to a minute.

Planned blocks support pointer move, bottom-handle resize, Enter/double-click editing and five-minute arrow-key moves. Shift+arrow resizes. Numeric date/time fields support moving across days. Revisions are previewed before Apply, and Undo creates another history entry. Resizing can reserve a buffer without increasing task effort. Fixed events occupy calendar capacity without creating timesheet hours. Day and week views use the same Rust calculations.

Reports can be edited, copied and saved as exact snapshots. CSV and JSON export actual source records. JSON may contain private notes. Reports and Settings expose local recovery/export paths instead of requesting a cloud account.

The task list renders at most 100 matching tasks to keep the day responsive; refine the search for a larger workspace. SQLite retains the complete data. The current audit display shows the latest 200 changes; full history is included in JSON export.
