import { Incident, Monitor, Overview, StatusPage } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Text } from "@openstatus/ui/components/custom/text";

import { QuickLink } from "@/components/common/link/quick-link";
import {
  ErrorPanel,
  ErrorPanelHeader,
} from "@/components/content/layout/error-panel";
import {
  AppHeader,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import { WorkspaceSwitcher } from "@/components/nav/workspace-switcher";

const quickLinks = [
  { name: "Overview", href: "/overview", icon: Overview },
  { name: "Incidents", href: "/incidents", icon: Incident },
  { name: "Status pages", href: "/status-pages", icon: StatusPage },
  { name: "Monitors", href: "/monitors", icon: Monitor },
];

export default function NotFound() {
  return (
    <>
      <AppHeader navOnly>
        <AppHeaderContent>
          <AppSidebarTrigger />
        </AppHeaderContent>
      </AppHeader>
      <ErrorPanel>
        <ErrorPanelHeader>
          <Text as="p" tone="destructive" font="mono">
            404 Not found
          </Text>
          <Text as="h2" font="cal" tone="foreground" size="2xl">
            Page not found
          </Text>
          <Text as="p" tone="muted" size="sm">
            This resource doesn&apos;t exist or you might not be in the right
            workspace.
          </Text>
        </ErrorPanelHeader>
        <WorkspaceSwitcher framed side="bottom" />
        <Grid cols={{ sm: "2" }} gap="2">
          {quickLinks.map((link) => (
            <QuickLink key={link.href} href={link.href} icon={link.icon}>
              {link.name}
            </QuickLink>
          ))}
        </Grid>
      </ErrorPanel>
    </>
  );
}
