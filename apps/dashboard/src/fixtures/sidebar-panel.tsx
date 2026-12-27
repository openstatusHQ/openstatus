import { ExternalLink } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import {
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyCopy } from "@/components/content/detail/property-list";
import {
  SidebarPanelEmpty,
  SidebarPanelFooterButton,
  SidebarPanelList,
  SidebarPanelListAction,
  SidebarPanelListButton,
  SidebarPanelListItem,
} from "@/components/content/nav/sidebar-panel";

export function SidebarPanelFixture() {
  return (
    <Stack gap="4">
      <PropertiesPanel>
        <PropertySection label="Overview">
          <PropertyItem label="Slug">
            <PropertyCopy>acme-status</PropertyCopy>
          </PropertyItem>
        </PropertySection>
        <PropertySection label="Components" count={3}>
          <PropertyItem label="Monitor" href="#">
            API
          </PropertyItem>
          <PropertyItem label="Monitor" href="#">
            Payments gateway EU Central ingress
          </PropertyItem>
          <PropertyItem label="Static" href="#">
            Legacy Dashboard
          </PropertyItem>
        </PropertySection>
        <PropertySection label="Assertions" summary="None" muted>
          <SidebarPanelEmpty>No assertions configured</SidebarPanelEmpty>
        </PropertySection>
      </PropertiesPanel>
      <SidebarPanelList>
        <SidebarPanelListItem>
          <SidebarPanelListButton href="#" active>
            <Text grow truncate>
              Why did checkout fail last night?
            </Text>
          </SidebarPanelListButton>
          <SidebarPanelListAction />
        </SidebarPanelListItem>
        <SidebarPanelListItem>
          <SidebarPanelListButton>
            <Text grow truncate>
              Latency by region
            </Text>
            <Text tone="muted" font="mono" size="xs" push shrink={false}>
              about 2 months ago
            </Text>
          </SidebarPanelListButton>
          <SidebarPanelListAction />
        </SidebarPanelListItem>
      </SidebarPanelList>
      <SidebarPanelFooterButton>
        <ExternalLink />
        <Text>Visit status page</Text>
      </SidebarPanelFooterButton>
    </Stack>
  );
}
