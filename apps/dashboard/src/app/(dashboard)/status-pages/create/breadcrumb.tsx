"use client";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[
        {
          type: "link",
          label: "Status pages",
          href: "/status-pages",
        },
        { type: "page", label: "Create status page" },
      ]}
    />
  );
}
