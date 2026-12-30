"use client";

import { ChevronRight } from "@openstatus/icons";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@openstatus/ui/components/ui/breadcrumb";
import Link from "next/link";
import { Fragment } from "react";

type NavBreadcrumbItem =
  | {
      type: "link";
      label: string;
      href: string;
    }
  | {
      type: "page";
      label: string;
    };

interface NavBreadcrumbProps {
  items: NavBreadcrumbItem[];
}

/** Phones show only the way back, or the page label when there is none. */
export function NavBreadcrumb({ items }: NavBreadcrumbProps) {
  const parent = items.findLast((item) => item.type === "link");
  const last = items[items.length - 1];

  return (
    <Breadcrumb className="flex min-w-0 flex-1">
      <BreadcrumbList className="min-w-0 flex-1 flex-nowrap gap-1 md:hidden">
        {parent?.type === "link" ? (
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbLink asChild>
              <Link
                href={parent.href}
                className="font-commit-mono hover:bg-accent flex h-7 min-w-0 items-center gap-1 rounded-md pr-1.5 pl-1 tracking-tight"
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 rotate-180"
                />
                <span className="truncate">{parent.label}</span>
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
        ) : last ? (
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="font-commit-mono flex min-w-0 items-center tracking-tight">
              <span className="truncate">{last.label}</span>
            </BreadcrumbPage>
          </BreadcrumbItem>
        ) : null}
      </BreadcrumbList>
      <BreadcrumbList className="hidden min-w-0 flex-1 flex-nowrap gap-1.5 sm:gap-1.5 md:flex">
        {items.map((item, i) => {
          const isLast = i === items.length - 1;
          return (
            <Fragment key={item.type === "link" ? item.href : item.label}>
              <BreadcrumbItem
                className={
                  isLast ? "min-w-16 flex-1" : "max-w-40 min-w-0 shrink-[2]"
                }
              >
                {item.type === "link" ? (
                  <BreadcrumbLink asChild>
                    <Link
                      href={item.href}
                      title={item.label}
                      className="font-commit-mono flex min-w-0 items-center tracking-tight"
                    >
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage
                    title={item.label}
                    className="font-commit-mono flex min-w-0 items-center tracking-tight"
                  >
                    <span className="truncate">{item.label}</span>
                  </BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {isLast ? null : <BreadcrumbSeparator className="shrink-0" />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
