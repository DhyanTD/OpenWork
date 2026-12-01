import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import type { Action, Task } from "./contracts";

export type TaskMenuAnchor = {
  taskId: string;
  source: HTMLElement;
  left: number;
  top: number;
  date?: string;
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
    show({ taskId: task.id, source: button, left: rect.right, top: rect.top });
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
  update,
  remove,
}: {
  task: Task;
  anchor: TaskMenuAnchor;
  dismiss: () => void;
  edit: () => void;
  schedule: () => void;
  update: (action: Action) => void;
  remove: () => void;
}) {
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const menu = useRef<HTMLDivElement>(null);
  const close = () => {
    dismiss();
    anchor.source.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!menu.current) return;
    const bounds = menu.current.getBoundingClientRect();
    setPosition({
      left: Math.max(
        8,
        Math.min(anchor.left, window.innerWidth - bounds.width - 8),
      ),
      top: Math.max(
        8,
        Math.min(anchor.top, window.innerHeight - bounds.height - 8),
      ),
    });
    menu.current
      .querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus({ preventScroll: true });
  }, [anchor]);
  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !anchor.source.contains(event.target)
      )
        dismiss();
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        dismiss();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [anchor, dismiss]);
  const change = (
    values: { status?: string; priority?: string },
    reason: string,
  ) => {
    close();
    update({ kind: "update_task", id: task.id, ...values, reason });
  };
  return createPortal(
    <div
      ref={menu}
      className="task-context-menu"
      role="menu"
      aria-label={`Actions for ${task.title}`}
      style={position}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") event.preventDefault();
          close();
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const items = [
            ...(menu.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ) ?? []),
          ];
          const index = items.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          items[
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? items.length - 1
                : (index +
                    (event.key === "ArrowDown" ? 1 : -1) +
                    items.length) %
                  items.length
          ]?.focus();
        }
      }}
    >
      <button
        role="menuitem"
        onClick={() => {
          close();
          edit();
        }}
      >
        Edit task…
      </button>
      <button
        role="menuitem"
        disabled={task.status === "done" || task.status === "blocked"}
        onClick={() => {
          close();
          schedule();
        }}
      >
        Reschedule…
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
      <button
        role="menuitem"
        className="danger-text"
        onClick={() => {
          close();
          remove();
        }}
      >
        Delete task…
      </button>
    </div>,
    document.body,
  );
}
