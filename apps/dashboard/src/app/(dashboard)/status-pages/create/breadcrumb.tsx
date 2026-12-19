"use client";

import { StatusPage } from "@openstatus/icons";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[
        {
          type: "link",
          label: "Status pages",
          href: "/status-pages",
          icon: StatusPage,
        },
        { type: "page", label: "Create status page" },
      ]}
    />
  );
}
