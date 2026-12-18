import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeft,
  PanelRight,
  Moon,
  Sun,
  RefreshCw,
  CalendarDays,
  ListTodo,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Dialog } from "./components";

export type Command = {
  id: string;
  title: string;
  detail?: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
};
export function CommandPalette({
  commands,
  close,
}: {
  commands: Command[];
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const prefix = useId();
  const list = useRef<HTMLDivElement>(null);
  const results = commands
    .filter(
      (c) =>
        !c.disabled &&
        `${c.title} ${c.detail ?? ""}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .slice(0, 40);
  const active = Math.min(cursor, Math.max(0, results.length - 1));
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active, query]);
  const execute = (command: Command) => {
    close();
    command.run();
  };
  return (
    <Dialog title="Commands" close={close}>
      <div className="command-input">
        <Search size={16} />
        <input
          autoFocus
          data-autofocus
          aria-label="Find a command or task"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={`${prefix}-list`}
          aria-activedescendant={
            results[active] ? `${prefix}-${results[active].id}` : undefined
          }
          placeholder="Search commands and tasks…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setCursor(
                results.length
                  ? (active +
                      (e.key === "ArrowDown" ? 1 : results.length - 1)) %
                      results.length
                  : 0,
              );
            }
            if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              execute(results[active]);
            }
          }}
        />
      </div>
      <div
        className="command-results"
        role="listbox"
        id={`${prefix}-list`}
        aria-label="Commands and tasks"
        ref={list}
      >
        {results.map((command, i) => (
          <button
            id={`${prefix}-${command.id}`}
            key={command.id}
            role="option"
            aria-selected={i === active}
            className="command-option"
            onMouseMove={() => setCursor(i)}
            onClick={() => execute(command)}
          >
            <span>
              <strong>{command.title}</strong>
              {command.detail && <small>{command.detail}</small>}
            </span>
            {command.shortcut && <kbd>{command.shortcut}</kbd>}
          </button>
        ))}
        {results.length === 0 && (
          <p className="hint">No matching command or task.</p>
        )}
      </div>
      <div className="command-hints">
        <span>
          <ArrowUp size={11} />
          <ArrowDown size={11} /> Navigate
        </span>
        <span>
          <kbd>Enter</kbd> Open
        </span>
        <span>
          <kbd>Esc</kbd> Close
        </span>
      </div>
    </Dialog>
  );
}

export function WindowChrome({
  sidebarOpen,
  inspectorOpen,
  inspectorAvailable,
  toggleSidebar,
  toggleInspector,
  children,
  dark,
  toggleTheme,
  mobileTimeline,
  switchView,
  createTask,
  openZoho,
  notify,
}: {
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  inspectorAvailable: boolean;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  children: ReactNode;
  dark: boolean;
  toggleTheme: () => void;
  mobileTimeline: boolean;
  switchView?: () => void;
  createTask: () => void;
  openZoho?: () => void;
  notify: (message: string) => void;
}) {
  const native = isTauri();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!native) return;
    let mounted = true;
    const update = () => {
      void getCurrentWindow()
        .isMaximized()
        .then((value) => {
          if (mounted) setMaximized(value);
        })
        .catch(() => {});
    };
    update();
    const resized = getCurrentWindow().onResized(update);
    return () => {
      mounted = false;
      void resized.then((unlisten) => unlisten());
    };
  }, [native]);
  const windowAction = (
    action: "minimize" | "toggleMaximize" | "close" | "startDragging",
  ) => {
    void getCurrentWindow()
      [action]()
      .catch((error: Error) => notify(error.message));
  };
  function drag(event: MouseEvent<HTMLElement>) {
    if (
      !native ||
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      event.target.closest("button,input,select,textarea")
    )
      return;
    event.preventDefault();
    windowAction(event.detail === 2 ? "toggleMaximize" : "startDragging");
  }
  return (
    <header className="window-chrome" onMouseDown={drag}>
      <div className="chrome-session">
        {!sidebarOpen && (
          <button
            className="icon-button"
            aria-label="Show sidebar"
            title="Show sidebar (Ctrl+B)"
            onClick={toggleSidebar}
          >
            <PanelLeft size={18} />
          </button>
        )}
        {children}
      </div>
      <div className="chrome-actions">
        {switchView && (
          <button
            className="icon-button mobile-switch"
            aria-label={mobileTimeline ? "Show tasks" : "Show timeline"}
            onClick={switchView}
          >
            {mobileTimeline ? (
              <ListTodo size={18} />
            ) : (
              <CalendarDays size={18} />
            )}
          </button>
        )}
        {inspectorAvailable && (
          <button
            className="icon-button inspector-switch"
            aria-label={
              inspectorOpen ? "Hide task inspector" : "Show task inspector"
            }
            title="Toggle inspector (Ctrl+Shift+B)"
            onClick={toggleInspector}
          >
            <PanelRight size={16} />
          </button>
        )}
        <button
          className="chrome-zoho"
          aria-label="Zoho Projects"
          aria-haspopup="dialog"
          title={openZoho ? "Zoho Projects" : "Connect Zoho in Integrations"}
          disabled={!openZoho}
          onClick={openZoho}
        >
          <RefreshCw size={15} /> <span>Zoho</span>
        </button>
        <button
          className="icon-button theme-toggle"
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          title={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={toggleTheme}
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          className="button primary chrome-create"
          aria-keyshortcuts="Control+N"
          title="New task (Ctrl+N)"
          onClick={createTask}
        >
          <Plus size={16} /> New task
        </button>
        {native && (
          <div className="window-controls">
            <button
              className="icon-button"
              aria-label="Minimize window"
              onClick={() => windowAction("minimize")}
            >
              <Minus size={14} />
            </button>
            <button
              className="icon-button"
              aria-label={maximized ? "Restore window" : "Maximize window"}
              onClick={() => windowAction("toggleMaximize")}
            >
              {maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
            <button
              className="icon-button window-close"
              aria-label="Close window"
              onClick={() => windowAction("close")}
            >
              <X size={15} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

export function CloseActivityDialog({
  close,
  background,
  stop,
  recoveryRequired,
}: {
  close: () => void;
  background: () => Promise<void>;
  stop: () => Promise<void>;
  recoveryRequired: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function choose(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not close the workspace",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="An activity is still running" close={close}>
      <p>
        Keep recording in the background, or stop the activity before closing.
        Reopen Open Work or use your Hyprland binding to return.
      </p>
      {recoveryRequired && (
        <p className="hint">
          Review the timer gap before stopping this activity.
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="close-actions">
        <button className="button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className="button"
          disabled={busy || recoveryRequired}
          onClick={() => {
            void choose(stop);
          }}
        >
          Stop and close
        </button>
        <button
          className="button primary"
          disabled={busy}
          onClick={() => {
            void choose(background);
          }}
        >
          <Check size={14} />
          Keep tracking in background
        </button>
      </div>
    </Dialog>
  );
}

export function ActionMenu({
  actions,
  label = "More actions",
  trigger = "•••",
}: {
  actions: Command[];
  label?: string;
  trigger?: ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !details.current?.contains(event.target)
      )
        details.current?.removeAttribute("open");
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <details
      className="toolbar-more"
      ref={details}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          details.current?.removeAttribute("open");
          details.current?.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label={label} title={label}>
        {trigger}
      </summary>
      <div className="toolbar-menu">
        {actions.map((action) => (
          <button
            key={action.id}
            disabled={action.disabled}
            onClick={() => {
              details.current?.removeAttribute("open");
              action.run();
            }}
          >
            {action.title}
          </button>
        ))}
      </div>
    </details>
  );
}
