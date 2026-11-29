"use client";

import { useEffect, useState } from "react";

import {
  NavList,
  NavListAnchor,
  NavListHeading,
  NavListItem,
  NavListSection,
} from "../components/content/site/nav-list";
import type { TocItem } from "./toc";

function useActiveHeading(items: TocItem[]) {
  const [active, setActive] = useState<string>();

  useEffect(() => {
    if (items.length === 0) return;
    const visible = new Set<string>();
    const update = () => {
      const firstVisible = items.find((i) => visible.has(i.slug));
      if (firstVisible) {
        setActive(firstVisible.slug);
        return;
      }
      // Nothing in the activation band (e.g. scrolled past the last heading):
      // fall back to the last heading already scrolled above it.
      let aboveBand: string | undefined;
      for (const { slug } of items) {
        const el = document.getElementById(slug);
        if (el && el.getBoundingClientRect().top < 0) aboveBand = slug;
      }
      setActive(aboveBand);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        update();
      },
      { rootMargin: "0px 0px -70% 0px", threshold: 0 },
    );
    for (const { slug } of items) {
      const el = document.getElementById(slug);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [items]);

  return active;
}

export function TableOfContents({ items }: { items: TocItem[] }) {
  const active = useActiveHeading(items);

  if (items.length === 0) return null;

  return (
    <NavListSection as="nav" aria-label="Table of contents">
      <NavListHeading>On this page</NavListHeading>
      <NavList>
        {items.map((item) => (
          <NavListItem key={item.slug}>
            <NavListAnchor
              href={`#${item.slug}`}
              level={item.depth}
              active={active === item.slug}
            >
              {item.text}
            </NavListAnchor>
          </NavListItem>
        ))}
      </NavList>
    </NavListSection>
  );
}
