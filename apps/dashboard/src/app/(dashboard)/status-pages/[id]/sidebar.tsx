"use client";

import { ExternalLink } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, usePathname } from "next/navigation";
import { toast } from "sonner";

import {
  BadgePreview,
  FaviconPreview,
} from "@/components/common/badge/preview";
import {
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyCopy } from "@/components/content/detail/property-list";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SidebarPanelFooterButton } from "@/components/content/nav/sidebar-panel";
import { getPageUrl } from "@/data/status-pages.client";
import { configurationLabels } from "@/data/uptime-calculation.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

export function Sidebar() {
  const { id } = useParams<{ id: string }>();
  // The components tab edits this in a form that keeps its own copy:
  // read-only there, or a later Submit would undo a change made here.
  const readOnly = usePathname().endsWith("/components");
  const trpc = useTRPC();
  const { data: statusPage } = useQuery(
    trpc.page.get.queryOptions({ id: Number.parseInt(id) }),
  );
  const queryClient = useQueryClient();
  const updateConfiguration = useMutation(
    trpc.page.updatePageConfiguration.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: trpc.page.pathKey() }),
      onError: (error) => {
        toast.error(errorMessage(error, "Failed to save"));
      },
    }),
  );

  if (!statusPage) return null;

  const pageUrl = getPageUrl(statusPage);
  const BADGE_URL = `${pageUrl}/badge/v2`;
  const configuration = statusPage.configuration;

  return (
    <AppPanel
      view="status-page"
      kind="reference"
      title="Status page"
      footer={
        <SidebarPanelFooterButton
          onClick={() =>
            typeof window !== "undefined" && window.open(pageUrl, "_blank")
          }
        >
          <ExternalLink />
          <Text>Visit status page</Text>
        </SidebarPanelFooterButton>
      }
    >
      <PropertiesPanel>
        <PropertySection label="Overview">
          <PropertyItem label="Slug" href={pageUrl} external>
            {statusPage.slug}
          </PropertyItem>
          <PropertyItem label="Access type">
            <PropertyCopy>{statusPage.accessType}</PropertyCopy>
          </PropertyItem>
          {statusPage.customDomain ? (
            <PropertyItem label="Domain">
              <PropertyCopy>{statusPage.customDomain}</PropertyCopy>
            </PropertyItem>
          ) : (
            <PropertyItem label="Domain" muted>
              No domain
            </PropertyItem>
          )}
          {statusPage.icon ? (
            <PropertyItem label="Favicon">
              <FaviconPreview src={statusPage.icon} />
            </PropertyItem>
          ) : (
            <PropertyItem label="Favicon" muted>
              No favicon
            </PropertyItem>
          )}
          <PropertyItem label="Badge">
            <BadgePreview src={BADGE_URL} />
          </PropertyItem>
        </PropertySection>
        <PropertySection label="Configuration">
          <ConfigurationItem label="Theme" value={configuration?.theme} />
          <ConfigurationItem
            label="Status source"
            value={
              configuration?.type
                ? configurationLabels.type[configuration.type]
                : undefined
            }
          />
          <ConfigurationItem
            label="Card shows"
            value={
              configuration?.value
                ? configurationLabels.value[configuration.value]
                : undefined
            }
          />
          <PropertyItem
            label="Show uptime"
            disabled={readOnly}
            saving={updateConfiguration.isPending}
            options={[
              { value: "true", label: "Yes" },
              { value: "false", label: "No" },
            ]}
            // unset reads as shown, as the status page itself does
            value={String(configuration?.uptime ?? true)}
            onValueChange={(value) =>
              updateConfiguration.mutate({
                id: statusPage.id,
                configuration: { uptime: value === "true" },
              })
            }
          />
        </PropertySection>
        {statusPage.pageComponents.length > 0 ? (
          <PropertySection
            label="Components"
            count={statusPage.pageComponents.length}
          >
            {statusPage.pageComponents.map((component) => (
              <PropertyItem
                key={component.id}
                label={component.type === "monitor" ? "Monitor" : "Static"}
                href={`/status-pages/${statusPage.id}/components`}
              >
                {component.name}
              </PropertyItem>
            ))}
          </PropertySection>
        ) : (
          <PropertySection label="Components">
            <PropertyItem label="Components" muted>
              No components
            </PropertyItem>
          </PropertySection>
        )}
      </PropertiesPanel>
    </AppPanel>
  );
}

function ConfigurationItem({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  if (!value) {
    return (
      <PropertyItem label={label} muted>
        Default
      </PropertyItem>
    );
  }
  return (
    <PropertyItem label={label}>
      <PropertyCopy>{value}</PropertyCopy>
    </PropertyItem>
  );
}
