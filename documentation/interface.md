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
