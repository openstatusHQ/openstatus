"use client";

import { ChevronRight, type IconType } from "@openstatus/icons";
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
      icon?: IconType;
    }
  | {
      type: "page";
      label: string;
      icon?: IconType;
    };

interface NavBreadcrumbProps {
  items: NavBreadcrumbItem[];
}

function CrumbLabel({ item }: { item: NavBreadcrumbItem }) {
  return (
    <>
      {item.icon ? (
        <item.icon size={16} aria-hidden="true" className="shrink-0" />
      ) : null}
      <span className="truncate">{item.label}</span>
    </>
  );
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
            <BreadcrumbPage className="font-commit-mono flex min-w-0 items-center gap-1.5 tracking-tight">
              <CrumbLabel item={last} />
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
                      className="font-commit-mono flex min-w-0 items-center gap-1.5 tracking-tight"
                    >
                      <CrumbLabel item={item} />
                    </Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage
                    title={item.label}
                    className="font-commit-mono flex min-w-0 items-center gap-1.5 tracking-tight"
                  >
                    <CrumbLabel item={item} />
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
