"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ExperienceLink } from "./experience-link";
import {
  catalogEntriesByCategory,
  catalogGroups,
  type CatalogEntry,
} from "../lib/catalog";

const query = "(max-width: 760px)";

const subscribeNarrow = (onChange: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};

export function CatalogLayout({
  entry,
  children,
}: {
  entry: CatalogEntry;
  children: ReactNode;
}) {
  const group = catalogGroups[entry.category];
  const menu = group.title + " menu";
  const menuId = useId();
  const narrow = useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(query).matches,
    () => false,
  );
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  if (!narrow && open) setOpen(false);
  const dialog = narrow && open;

  useEffect(() => {
    if (!dialog) return;
    const root = panel.current;
    const button = trigger.current;
    const items = () =>
      [
        ...(root?.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled])",
        ) ?? []),
      ].filter((element) => element.getClientRects().length > 0);
    root?.querySelector<HTMLElement>("a[href]")?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        button?.focus();
        return;
      }
      if (event.key !== "Tab" || !root) return;
      const focusable = items();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      const focused = document.activeElement;
      if (event.shiftKey && (focused === first || !root.contains(focused))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && focused === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dialog]);

  function closeMenu() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="catalog-layout catalog-detail">
      <div className="catalog-toolbar">
        <button
          ref={trigger}
          type="button"
          className="catalog-menu"
          aria-expanded={open}
          aria-controls={menuId}
          aria-haspopup="dialog"
          onClick={() => setOpen((value) => !value)}
        >
          {menu}
        </button>
        {dialog && (
          <button
            type="button"
            className="catalog-backdrop"
            aria-label={`Close ${menu}`}
            onClick={closeMenu}
          />
        )}
        <div
          ref={panel}
          id={menuId}
          className="catalog-nav-panel"
          data-open={open ? "true" : undefined}
          role={dialog ? "dialog" : undefined}
          aria-modal={dialog ? true : undefined}
          aria-label={dialog ? menu : undefined}
          inert={narrow && !open ? true : undefined}
        >
          <button type="button" className="catalog-close" onClick={closeMenu}>
            Close
          </button>
          <nav aria-label={group.title}>
            <div>
              <h2>{group.title}</h2>
              <ul>
                {catalogEntriesByCategory(entry.category).map((item) => (
                  <li key={item.slug}>
                    <ExperienceLink
                      href={item.href}
                      aria-current={
                        entry.slug === item.slug ? "page" : undefined
                      }
                      onClick={() => setOpen(false)}
                    >
                      {item.title}
                    </ExperienceLink>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        </div>
      </div>
      <div className="catalog-main">{children}</div>
    </div>
  );
}
