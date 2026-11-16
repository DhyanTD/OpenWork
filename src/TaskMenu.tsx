import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import type { Action, Task } from "./contracts";

export function TaskMenu({
  task,
  busy,
  edit,
  schedule,
  update,
  remove,
}: {
  task: Task;
  busy: boolean;
  edit: () => void;
  schedule: () => void;
  update: (action: Action) => void;
  remove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const bounds = menu.current.getBoundingClientRect();
    setPosition({
      left: Math.max(
        8,
        Math.min(rect.right, window.innerWidth - bounds.width - 8),
      ),
      top: Math.max(
        8,
        Math.min(rect.top, window.innerHeight - bounds.height - 8),
      ),
    });
    menu.current
      .querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        setOpen(false);
    };
    const resize = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", resize);
    };
  }, [open]);
  const change = (
    values: { status?: string; priority?: string },
    reason: string,
  ) => {
    close();
    update({ kind: "update_task", id: task.id, ...values, reason });
  };
  return (
    <>
      <button
        ref={trigger}
        className="icon-button tree-task-menu"
        aria-label={`Task actions for ${task.title}`}
        title={`Task actions for ${task.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <MoreHorizontal size={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="task-context-menu"
            role="menu"
            aria-label={`Actions for ${task.title}`}
            style={position}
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
                  change(
                    { status },
                    `Status changed to ${label} from the task menu`,
                  )
                }
              >
                {label}
                <span>{task.status === status ? "✓" : ""}</span>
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
                <span>{task.priority === priority ? "✓" : ""}</span>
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
        )}
    </>
  );
}
