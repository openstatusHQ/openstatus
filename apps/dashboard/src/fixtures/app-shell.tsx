"use client";

import { Monitor, Overview } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@openstatus/ui/components/ui/sheet";

import { Note } from "@/components/common/note/note";
import {
  AppPage,
  AppShell,
  AppShellCard,
} from "@/components/content/layout/app-page";
import { AppPageMain } from "@/components/content/layout/app-page-main";
import {
  AppPanel,
  AppPanelClosedOnly,
  AppPanelProvider,
  AppPanelTrigger,
} from "@/components/content/layout/app-panel";
import { AppSheetContent } from "@/components/content/layout/app-sheet";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionGroupHeader,
  SectionGroupTitle,
} from "@/components/content/layout/section";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import {
  SidebarBar,
  SidebarFrame,
  SidebarToggleButton,
} from "@/components/content/nav/sidebar-nav";
import { NavTabs } from "@/components/content/nav/tabs";

/** The panel starts closed; ⌘] or the toggle opens it. */
export function AppShellFixture() {
  return (
    <AppShell>
      <AppPanelProvider>
        <SidebarFrame>
          <SidebarBar edge="top">
            <SidebarToggleButton aria-label="Toggle Sidebar" />
          </SidebarBar>
        </SidebarFrame>
        <AppShellCard>
          <AppPage>
            <AppHeader>
              <AppHeaderContent>
                <NavBreadcrumb
                  items={[
                    {
                      type: "link",
                      label: "Monitors",
                      href: "/monitors",
                      icon: Monitor,
                    },
                    {
                      type: "link",
                      label: "A monitor with a name long enough to truncate",
                      href: "/kit/app-shell",
                    },
                    { type: "page", label: "Overview", icon: Overview },
                  ]}
                />
              </AppHeaderContent>
              <AppHeaderActions />
            </AppHeader>
            <NavTabs
              items={[
                {
                  value: "overview",
                  label: "Overview",
                  icon: Overview,
                  href: "/kit/app-shell",
                },
                {
                  value: "monitors",
                  label: "Monitors",
                  icon: Monitor,
                  href: "/kit/app-shell/monitors",
                },
              ]}
            />
            <AppPageMain>
              <SectionGroup>
                <SectionGroupHeader>
                  <SectionGroupTitle>Page title</SectionGroupTitle>
                  <AppPanelClosedOnly>
                    <SectionDescription>
                      Shown while the docked panel is not.
                    </SectionDescription>
                  </AppPanelClosedOnly>
                </SectionGroupHeader>
                <Section>
                  <Note>Section content starts on the breadcrumb's x.</Note>
                  {/* the header renders this one itself */}
                  <AppPanelTrigger />
                  <Sheet>
                    <SheetTrigger asChild>
                      <Button variant="outline" size="sm">
                        Open sheet
                      </Button>
                    </SheetTrigger>
                    <AppSheetContent>
                      <SheetHeader>
                        <SheetTitle>Sheet</SheetTitle>
                        <SheetDescription>
                          Inset from the viewport, like the card.
                        </SheetDescription>
                      </SheetHeader>
                    </AppSheetContent>
                  </Sheet>
                </Section>
              </SectionGroup>
              <AppPanel view="monitor" kind="reference" title="Monitor">
                <Text size="sm" tone="muted">
                  Panel content
                </Text>
              </AppPanel>
            </AppPageMain>
          </AppPage>
        </AppShellCard>
      </AppPanelProvider>
    </AppShell>
  );
}
