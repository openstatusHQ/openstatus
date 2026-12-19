"use client";

import type { IconType } from "@openstatus/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";

import { useScrollEdges } from "@/hooks/use-scroll-edges";
import { cn } from "@/lib/utils";

interface NavTabsProps {
  items: {
    value: string;
    label: string;
    icon: IconType;
    href: string;
  }[];
}

/** Brings the active tab into a scrolled strip, centred, without moving the page. */
function revealActive(list: HTMLElement) {
  const active = list.querySelector<HTMLElement>("[aria-current=page]");
  const item = active?.parentElement;
  if (!item) return;
  const start = item.offsetLeft;
  const end = start + item.offsetWidth;
  if (start >= list.scrollLeft && end <= list.scrollLeft + list.clientWidth) {
    return;
  }
  list.scrollLeft = start - (list.clientWidth - item.offsetWidth) / 2;
}

export function NavTabs({ items }: NavTabsProps) {
  const pathname = usePathname();
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  const listRef = React.useRef<HTMLUListElement>(null);
  const edges = useScrollEdges(listRef);

  React.useLayoutEffect(() => {
    if (listRef.current) revealActive(listRef.current);
  }, [normalizedPath]);

  return (
    <nav
      data-slot="nav-tabs"
      data-app-panel-moves
      className="bg-background h-app-tabs max-md:top-app-header hairline-b flex shrink-0 [--sidebar-accent:var(--tab-accent)] max-md:sticky max-md:z-10 xl:mr-(--app-panel-offset)"
    >
      <ul
        ref={listRef}
        data-scroll-fade
        {...edges}
        className="flex h-full min-w-0 flex-1 [scrollbar-width:none] items-center gap-1 overflow-x-auto overscroll-x-contain px-2 text-sm [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item) => {
          const normalizedHref = item.href.replace(/\/+$/, "") || "/";
          const isActive =
            normalizedPath === normalizedHref ||
            normalizedPath.startsWith(`${normalizedHref}/`);
          return (
            <li key={item.value} className="flex h-full shrink-0 items-center">
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  // the current tab is marked as the nav's current row is: the
                  // same muted fill (the sidebar's token), not an underline
                  "font-commit-mono focus-visible:ring-ring/50 inline-flex h-7 items-center justify-center gap-2 rounded-md px-2 tracking-tight whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:outline-none focus-visible:ring-inset",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <item.icon size={16} aria-hidden="true" className="shrink-0" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
