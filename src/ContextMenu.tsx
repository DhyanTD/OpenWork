import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export type ContextMenuAnchor = {
  source: HTMLElement;
  left: number;
  top: number;
  trigger?: boolean;
};

export function ContextMenu({
  anchor,
  label,
  dismiss,
  children,
}: {
  anchor: ContextMenuAnchor;
  label: string;
  dismiss: () => void;
  children: ReactNode;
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
        (!anchor.trigger || !anchor.source.contains(event.target))
      )
        dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [anchor, dismiss]);
  return createPortal(
    <div
      ref={menu}
      className="task-context-menu"
      role="menu"
      aria-label={label}
      style={position}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(
            'button[role="menuitem"], button[role="menuitemradio"]',
          )
        )
          close();
      }}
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
      {children}
    </div>,
    document.body,
  );
}
