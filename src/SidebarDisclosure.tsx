import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export function SidebarDisclosure({
  label,
  preference,
  defaultOpen = true,
  search,
  title,
  action,
  children,
  className = "",
}: {
  label: string;
  preference: string;
  defaultOpen?: boolean;
  search: string;
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const storageKey = `open-work.ui.sidebar.${preference}`;
  const [expanded, setExpanded] = useState(() => {
    try {
      const value: unknown = JSON.parse(
        localStorage.getItem(storageKey) ?? "null",
      );
      return typeof value === "boolean" ? value : defaultOpen;
    } catch {
      return defaultOpen;
    }
  });
  // Search reveals matches without changing the saved browsing preferences.
  const [searchState, setSearchState] = useState({ query: "", expanded: true });
  const open = search
    ? searchState.query === search
      ? searchState.expanded
      : true
    : expanded;
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(expanded));
    } catch {
      /* Disclosure controls still work when local storage is unavailable. */
    }
  }, [storageKey, expanded]);

  return (
    <div className={`sidebar-disclosure ${className}`}>
      <div className="sidebar-disclosure-header">
        <button
          className="sidebar-disclosure-toggle"
          aria-label={label}
          aria-expanded={open}
          aria-controls={id}
          onClick={() =>
            search
              ? setSearchState({ query: search, expanded: !open })
              : setExpanded(!open)
          }
        >
          <ChevronRight
            size={12}
            className="disclosure-chevron"
            aria-hidden="true"
          />
          {title}
        </button>
        {action}
      </div>
      <div id={id} className="sidebar-disclosure-content" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
