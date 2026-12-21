import { ContextMenu, type ContextMenuAnchor } from "./ContextMenu";
import { MoreHorizontal, Undo2 } from "lucide-react";
import type { Action, Task } from "./contracts";

export type TaskMenuAnchor = ContextMenuAnchor & {
  taskId: string;
  date?: string;
  movedFrom?: string;
};

export function TaskMenuButton({
  task,
  busy,
  open,
  show,
}: {
  task: Task;
  busy: boolean;
  open: boolean;
  show: (anchor: TaskMenuAnchor | null) => void;
}) {
  const openAtButton = (button: HTMLButtonElement) => {
    const rect = button.getBoundingClientRect();
    show({
      taskId: task.id,
      source: button,
      left: rect.right,
      top: rect.top,
      trigger: true,
    });
  };
  return (
    <button
      className="icon-button tree-task-menu"
      aria-label={`Task actions for ${task.title}`}
      title={`Task actions for ${task.title}`}
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={busy}
      onClick={(event) =>
        open ? show(null) : openAtButton(event.currentTarget)
      }
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          openAtButton(event.currentTarget);
        }
      }}
    >
      <MoreHorizontal size={14} />
    </button>
  );
}

export function TaskMenu({
  task,
  anchor,
  dismiss,
  edit,
  schedule,
  moveDay,
  moveLater,
  recordTime,
  update,
  remove,
  publish,
  logTime,
}: {
  task: Task;
  anchor: TaskMenuAnchor;
  dismiss: () => void;
  edit: () => void;
  schedule: () => void;
  moveDay: () => void;
  moveLater?: () => void;
  recordTime: () => void;
  update: (action: Action) => void;
  remove: () => void;
  publish?: () => void;
  logTime?: () => void;
}) {
  const { movedFrom } = anchor;
  const change = (
    values: { status?: string; priority?: string },
    reason: string,
  ) => update({ kind: "update_task", id: task.id, ...values, reason });
  return (
    <ContextMenu
      anchor={anchor}
      label={`Actions for ${task.title}`}
      dismiss={dismiss}
    >
      {movedFrom && task.status !== "done" && task.status !== "blocked" && (
        <>
          <button
            role="menuitem"
            onClick={() =>
              update({
                kind: "undo_task_move",
                task_id: task.id,
                source_day: movedFrom,
              })
            }
          >
            Undo move <Undo2 size={13} aria-hidden="true" />
          </button>
          <div role="separator" />
        </>
      )}
      <button role="menuitem" onClick={edit}>
        Edit task…
      </button>
      <button
        role="menuitem"
        disabled={task.status === "done" || task.status === "blocked"}
        onClick={schedule}
      >
        Reschedule…
      </button>
      {task.status !== "done" &&
        task.status !== "blocked" &&
        task.settled_at === null && (
          <button role="menuitem" onClick={moveDay}>
            Move to future day…
          </button>
        )}
      {moveLater && (
        <button role="menuitem" onClick={moveLater}>
          {task.later ? "Move to Unscheduled" : "Move to Later"}
        </button>
      )}
      <button role="menuitem" onClick={recordTime}>
        Log time…
      </button>
      <button
        role="menuitem"
        onClick={() =>
          change(
            { status: task.status === "done" ? "open" : "done" },
            task.status === "done"
              ? "Reopened from the task menu"
              : "Completed and settled from the task menu",
          )
        }
      >
        {task.status === "done" ? "Reopen task" : "Settle task"}
      </button>
      {publish && (
        <button role="menuitem" onClick={publish}>
          {task.zoho_create ? "Review Zoho task…" : "Add to Zoho…"}
        </button>
      )}
      {logTime && (
        <button role="menuitem" onClick={logTime}>
          Log time to Zoho…
        </button>
      )}
      <div role="separator" />
      <span className="task-menu-label">Status</span>
      {[
        ["open", "Open"],
        ["in_progress", "In progress"],
        ["blocked", "Blocked"],
        ["done", "Completed"],
      ].map(([status, label]) => (
        <button
          key={status}
          role="menuitemradio"
          aria-checked={task.status === status}
          onClick={() =>
            change({ status }, `Status changed to ${label} from the task menu`)
          }
        >
          {label}
          <span aria-hidden="true">{task.status === status ? "✓" : ""}</span>
        </button>
      ))}
      <div role="separator" />
      <span className="task-menu-label">Priority</span>
      {[
        ["high", "High"],
        ["normal", "Normal"],
        ["low", "Low"],
      ].map(([priority, label]) => (
        <button
          key={priority}
          role="menuitemradio"
          aria-checked={task.priority === priority}
          onClick={() =>
            change(
              { priority },
              `Priority changed to ${label} from the task menu`,
            )
          }
        >
          {label}
          <span aria-hidden="true">
            {task.priority === priority ? "✓" : ""}
          </span>
        </button>
      ))}
      <div role="separator" />
      <button role="menuitem" className="danger-text" onClick={remove}>
        Delete task…
      </button>
    </ContextMenu>
  );
}
