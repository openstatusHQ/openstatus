"use client";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { NAV } from "@/config/nav";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[
        {
          type: "page",
          label: NAV.slaPolicies.label,
          icon: NAV.slaPolicies.icon,
        },
      ]}
    />
  );
}
