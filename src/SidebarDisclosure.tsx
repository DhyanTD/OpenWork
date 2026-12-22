import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { profilePreference } from "./api";

export function SidebarDisclosure({
  label,
  preference,
  defaultOpen = true,
  search,
  title,
  action,
  children,
  className = "",
  expanded: controlledExpanded,
  onExpandedChange,
}: {
  label: string;
  preference: string;
  defaultOpen?: boolean;
  search: string;
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const id = useId();
  const storageKey = profilePreference(`sidebar.${preference}`);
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
  const open =
    controlledExpanded ??
    (search
      ? searchState.query === search
        ? searchState.expanded
        : true
      : expanded);
  useEffect(() => {
    if (controlledExpanded !== undefined) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(expanded));
    } catch {
      /* Disclosure controls still work when local storage is unavailable. */
    }
  }, [storageKey, expanded, controlledExpanded]);

  const toggle = () => {
    if (onExpandedChange) onExpandedChange(!open);
    else if (search) setSearchState({ query: search, expanded: !open });
    else setExpanded(!open);
  };

  return (
    <div className={`sidebar-disclosure ${className}`}>
      <div className="sidebar-disclosure-header">
        <button
          className="sidebar-disclosure-toggle"
          aria-label={label}
          aria-expanded={open}
          aria-controls={id}
          onClick={toggle}
        >
          <ChevronRight
            size={12}
            className="disclosure-chevron"
            aria-hidden="true"
          />
          {title}
        </button>
        {action && <span className="sidebar-project-actions">{action}</span>}
      </div>
      <div id={id} className="sidebar-disclosure-content" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
