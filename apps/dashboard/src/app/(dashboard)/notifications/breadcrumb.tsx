"use client";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";

export function Breadcrumb() {
  return <NavBreadcrumb items={[{ type: "page", label: "Notifications" }]} />;
}
