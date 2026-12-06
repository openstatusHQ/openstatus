"use client";

import { Monitor } from "@openstatus/icons";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[{ type: "page", label: "Monitors", icon: Monitor }]}
    />
  );
}
