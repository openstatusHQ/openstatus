"use client";

import { Settings } from "@openstatus/icons";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { NAV } from "@/config/nav";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[
        {
          type: "link",
          label: "Settings",
          icon: Settings,
          href: "/settings/general",
        },
        {
          type: "page",
          label: NAV.policies.label,
          icon: NAV.policies.icon,
        },
      ]}
    />
  );
}
