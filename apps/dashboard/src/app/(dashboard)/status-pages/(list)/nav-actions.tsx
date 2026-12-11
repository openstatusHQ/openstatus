"use client";

import { AppPageActions } from "@/components/content/layout/app-page";
import { NavFeedback } from "@/components/nav/nav-feedback";

export function NavActions() {
  return (
    <AppPageActions>
      <NavFeedback />
    </AppPageActions>
  );
}
