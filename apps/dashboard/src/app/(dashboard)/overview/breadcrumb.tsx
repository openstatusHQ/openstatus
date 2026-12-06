"use client";

import { Overview } from "@openstatus/icons";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";

export function Breadcrumb() {
  return (
    <NavBreadcrumb
      items={[{ type: "page", label: "Overview", icon: Overview }]}
    />
  );
}
