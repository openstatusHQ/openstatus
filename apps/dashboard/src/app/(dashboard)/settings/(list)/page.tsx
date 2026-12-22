import { Link } from "@/components/common/link/link";
import {
  ActionCard,
  ActionCardDescription,
  ActionCardGroup,
  ActionCardHeader,
  ActionCardTitle,
} from "@/components/content/action-card";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { SETTINGS_TABS } from "@/config/settings";

export default function Page() {
  return (
    <SectionGroup>
      <Section id="settings">
        <SectionHeader>
          <SectionTitle>Settings</SectionTitle>
          <SectionDescription>
            All your settings in one place.
          </SectionDescription>
        </SectionHeader>
        <ActionCardGroup>
          {SETTINGS_TABS.map((setting) => (
            <Link href={setting.href} key={setting.href}>
              <ActionCard fill>
                <ActionCardHeader>
                  <ActionCardTitle>{setting.label}</ActionCardTitle>
                  <ActionCardDescription>
                    {setting.description}
                  </ActionCardDescription>
                </ActionCardHeader>
              </ActionCard>
            </Link>
          ))}
        </ActionCardGroup>
      </Section>
    </SectionGroup>
  );
}
