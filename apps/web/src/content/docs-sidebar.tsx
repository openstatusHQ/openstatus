"use client";

import { Menu } from "@openstatus/icons";
import { Drawer } from "@openstatus/ui/components/ui/drawer";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import {
  DocsDrawerContent,
  DocsDrawerTrigger,
} from "../components/content/docs/drawer";
import {
  DocsMobileOnly,
  DocsRail,
  DocsRailSticky,
} from "../components/content/docs/shell";
import {
  NavList,
  NavListExternalLink,
  NavListGroup,
  NavListGroupContent,
  NavListGroupTrigger,
  NavListItem,
  NavListLink,
  NavListRoot,
} from "../components/content/site/nav-list";
import {
  type DocsNavGroup,
  type DocsNavItem,
  docsNav,
  isExternalItem,
  isGroupItem,
} from "./docs.config";

function groupContainsActive(group: DocsNavGroup, pathname: string): boolean {
  return group.items.some((item) => {
    if (isExternalItem(item)) return false;
    if (isGroupItem(item)) return groupContainsActive(item, pathname);
    return pathname === `/docs/${item.slug}`;
  });
}

// A collapsible group — used identically for top-level sections and nested
// chapters; only the indent depth differs.
function NavGroup({
  group,
  pathname,
  onNavigate,
  depth,
}: {
  group: DocsNavGroup;
  pathname: string;
  onNavigate?: () => void;
  depth: number;
}) {
  const containsActive = groupContainsActive(group, pathname);
  const [open, setOpen] = useState(!group.collapsed || containsActive);

  useEffect(() => {
    if (containsActive) setOpen(true);
  }, [containsActive]);

  return (
    <NavListGroup>
      <NavListGroupTrigger
        open={open}
        depth={depth}
        onClick={() => setOpen((v) => !v)}
      >
        {group.label}
      </NavListGroupTrigger>
      <NavListGroupContent open={open}>
        <NavItems
          items={group.items}
          pathname={pathname}
          onNavigate={onNavigate}
          depth={depth}
        />
      </NavListGroupContent>
    </NavListGroup>
  );
}

function NavItems({
  items,
  pathname,
  onNavigate,
  depth,
}: {
  items: DocsNavItem[];
  pathname: string;
  onNavigate?: () => void;
  depth: number;
}) {
  return (
    <NavList>
      {items.map((item) => {
        if (isExternalItem(item)) {
          return (
            <NavListItem key={item.link}>
              <NavListExternalLink href={item.link} depth={depth}>
                {item.label}
              </NavListExternalLink>
            </NavListItem>
          );
        }
        if (isGroupItem(item)) {
          return (
            <NavListItem key={item.label}>
              <NavGroup
                group={item}
                pathname={pathname}
                onNavigate={onNavigate}
                depth={depth + 1}
              />
            </NavListItem>
          );
        }
        const href = `/docs/${item.slug}`;
        return (
          <NavListItem key={item.slug}>
            <NavListLink
              href={href}
              onClick={onNavigate}
              active={pathname === href}
              depth={depth}
            >
              {item.label}
            </NavListLink>
          </NavListItem>
        );
      })}
    </NavList>
  );
}

function NavTree({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <NavListRoot aria-label="Docs">
      {docsNav.map((section) => (
        <NavGroup
          key={section.label}
          group={section}
          pathname={pathname}
          onNavigate={onNavigate}
          depth={0}
        />
      ))}
    </NavListRoot>
  );
}

export function DocsSidebar() {
  const pathname = usePathname();
  return (
    <DocsRail from="lg">
      <DocsRailSticky>
        <NavTree pathname={pathname} />
      </DocsRailSticky>
    </DocsRail>
  );
}

export function DocsMobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <DocsMobileOnly>
      <Drawer open={open} onOpenChange={setOpen}>
        <DocsDrawerTrigger aria-label="Open docs menu">
          <Menu />
          Menu
        </DocsDrawerTrigger>
        <DocsDrawerContent title="Documentation">
          <NavTree pathname={pathname} onNavigate={() => setOpen(false)} />
        </DocsDrawerContent>
      </Drawer>
    </DocsMobileOnly>
  );
}
