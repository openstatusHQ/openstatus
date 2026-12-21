"use client";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { NAV } from "@/config/nav";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[
        {
          type: "page",
          label: NAV.environmentVariables.label,
          icon: NAV.environmentVariables.icon,
        },
      ]}
    />
  );
}
