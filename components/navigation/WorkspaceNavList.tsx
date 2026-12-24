"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { activeNavHref, NEW_EVENT_ITEM, WORKSPACE_NAV } from "@/lib/navigation/workspaceNav";

/**
 * The sidebar's links, with exactly one of them marked as where you are. The "New event" button
 * stays a button; the current item is a quiet slab with an orange left rule, so the two never read
 * as the same thing.
 *
 * On a phone fourteen links do not fit across the screen, so they sit behind a Menu button beside
 * "New event" and open as a two-column list; the page never scrolls sideways. From lg up the list is
 * always shown in the sidebar.
 */
export function WorkspaceNavList() {
  const pathname = usePathname() || "/app";
  const active = activeNavHref(pathname);
  const newEventActive = active === NEW_EVENT_ITEM.href;
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const current = WORKSPACE_NAV.find((item) => item.href === active);
  return (
    <nav className="px-4 pb-4 lg:px-5" aria-label="Production OS">
      <div className="flex items-center gap-2 lg:block">
        <Link
          href={NEW_EVENT_ITEM.href}
          aria-current={newEventActive ? "page" : undefined}
          className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-3 py-2 text-sm font-bold text-white lg:mb-2 lg:block lg:rounded-xl ${newEventActive ? "bg-brand-orange ring-2 ring-white/70" : "bg-brand-orange/90 hover:bg-brand-orange"}`}
          data-testid="sidebar-new-event"
          data-active={newEventActive ? "true" : "false"}
        >
          New event
        </Link>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="workspace-nav-links"
          className="ml-auto min-h-11 min-w-0 truncate rounded-full border border-white/20 px-3 py-2 text-sm font-bold text-white lg:hidden"
          data-testid="sidebar-menu"
        >
          {open ? "Close menu" : `Menu${current ? ` · ${current.label}` : ""}`}
        </button>
      </div>
      <div id="workspace-nav-links" className={`${open ? "grid" : "hidden"} mt-3 grid-cols-2 gap-2 lg:mt-0 lg:block lg:space-y-1`}>
        {WORKSPACE_NAV.map((item) => {
          const isCurrent = active === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isCurrent ? "page" : undefined}
              data-testid={`sidebar-link-${item.href.replace(/\//g, "-").replace(/^-/, "")}`}
              data-active={isCurrent ? "true" : "false"}
              className={`truncate rounded-full px-3 py-2 text-sm lg:block lg:rounded-xl ${isCurrent ? "border border-white/20 bg-white/15 font-black text-white lg:border-l-4 lg:border-l-brand-orange" : "border border-white/10 text-white/78 hover:border-brand-orange hover:bg-brand-orange hover:text-white lg:border-transparent"}`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
