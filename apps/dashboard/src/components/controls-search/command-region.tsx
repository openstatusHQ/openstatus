"use client";

import { Globe, Lock } from "@openstatus/icons";
import { formatRegionCode, groupByContinent } from "@openstatus/regions";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@openstatus/ui/components/ui/command";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { parseAsArrayOf, parseAsString, useQueryState } from "nuqs";

import {
  InlineCommandCheck,
  InlineCommandContent,
  InlineCommandMeta,
  InlineControlButton,
} from "@/components/common/inline/control";
import { SearchField } from "@/components/common/inline/search-field";
import { IconCloudProvider } from "@/components/common/monitor/icon-cloud-provider";
import {
  TableCellMetadata,
  getMetadataEntries,
} from "@/components/common/table-cell/metadata";
import {
  BillingOverlay,
  BillingOverlayButton,
  BillingOverlayDescription,
} from "@/components/content/billing/overlay";
import type { REGIONS } from "@/data/metrics.client";
import { useTRPC } from "@/lib/trpc/client";

export function CommandRegion({
  regions,
  privateLocations,
}: {
  regions: (typeof REGIONS)[number][];
  privateLocations?: {
    id: number;
    name: string;
    metadata?: Record<string, string> | null;
  }[];
}) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const [selectedRegions, setSelectedRegions] = useQueryState(
    "regions",
    parseAsArrayOf(parseAsString).withDefault([
      ...regions,
      ...(privateLocations?.map((location) => location.id.toString()) ?? []),
    ]),
  );

  const limited = workspace?.plan === "free";
  // private locations are selectable regions too
  const listed = Object.values(groupByContinent)
    .flat()
    .filter((region) => regions.includes(region.code)).length;
  const total = listed + (privateLocations?.length ?? 0);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <InlineControlButton label="Regions">
          {selectedRegions.length === total
            ? "All"
            : `${selectedRegions.length} of ${total}`}
        </InlineControlButton>
      </PopoverTrigger>
      <InlineCommandContent align="start">
        <Command>
          <SearchField
            variant="list"
            placeholder="Search regions…"
            disabled={limited}
          />
          <CommandList>
            <CommandGroup forceMount>
              <CommandItem
                onSelect={() => {
                  const items = document.querySelectorAll(
                    '[data-slot="command-item"][data-disabled="false"]',
                  );
                  const codes: (typeof REGIONS)[number][] = [];

                  items.forEach((item) => {
                    const code = item.getAttribute("data-value");
                    if (code && code !== "select-all") {
                      codes.push(code as (typeof REGIONS)[number]);
                    }
                  });

                  if (codes.length === selectedRegions.length) {
                    setSelectedRegions([]);
                  } else {
                    setSelectedRegions(codes);
                  }
                }}
                value="select-all"
                disabled={limited}
              >
                {/* an empty check slot, so the text starts where the rows' does */}
                <InlineCommandCheck checked={false} />
                Toggle selection
              </CommandItem>
            </CommandGroup>
            <CommandSeparator alwaysRender />
            {Object.entries(groupByContinent).map(
              ([continent, continentRegions]) => {
                const allowedRegions = continentRegions.filter((region) =>
                  regions.includes(region.code),
                );

                if (allowedRegions.length === 0) {
                  return null;
                }
                return (
                  <CommandGroup key={continent} heading={continent}>
                    {allowedRegions.map((region) => (
                      <CommandItem
                        disabled={limited}
                        key={region.code}
                        value={region.code}
                        keywords={[
                          region.code,
                          region.location,
                          region.continent,
                          region.flag,
                        ]}
                        onSelect={() => {
                          setSelectedRegions((prev) =>
                            prev.includes(region.code)
                              ? prev.filter((r) => r !== region.code)
                              : [...prev, region.code],
                          );
                        }}
                      >
                        <InlineCommandCheck
                          checked={selectedRegions.includes(region.code)}
                        />
                        <Text font="mono">{formatRegionCode(region.code)}</Text>
                        <Text tone="muted" truncate size="xs">
                          {region.location}
                        </Text>
                        <InlineCommandMeta>
                          <IconCloudProvider
                            provider={region.provider}
                            size="sm"
                          />
                          <Text>{region.flag}</Text>
                        </InlineCommandMeta>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                );
              },
            )}
            {privateLocations && privateLocations.length > 0 ? (
              <CommandGroup heading="Private locations">
                {privateLocations.map((location) => {
                  const metadata = getMetadataEntries(location.metadata);
                  const keywords = [location.name, ...metadata.flat()];

                  return (
                    <CommandItem
                      key={location.id}
                      keywords={keywords}
                      value={location.id.toString()}
                      onSelect={() => {
                        setSelectedRegions((prev) =>
                          prev.includes(location.id.toString())
                            ? prev.filter((r) => r !== location.id.toString())
                            : [...prev, location.id.toString()],
                        );
                      }}
                    >
                      <InlineCommandCheck
                        checked={selectedRegions.includes(
                          location.id.toString(),
                        )}
                      />
                      <Text truncate font="mono">
                        {location.name}
                      </Text>
                      <InlineCommandMeta>
                        {metadata.length > 0 ? (
                          <TableCellMetadata
                            value={location.metadata}
                            maxEntries={2}
                          />
                        ) : null}
                        <Icon icon={Globe} size="3" />
                      </InlineCommandMeta>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}
            <CommandEmpty>No region found.</CommandEmpty>
          </CommandList>
        </Command>
        {limited ? (
          <BillingOverlay fade="late">
            <BillingOverlayButton
              data-track="paywall_viewed"
              data-limit="max-regions"
              asChild
            >
              <Link href="/settings/billing?highlight=max-regions#plans">
                <Lock />
                Upgrade
              </Link>
            </BillingOverlayButton>
            <BillingOverlayDescription>
              Filter by region is only available on paid plans.
            </BillingOverlayDescription>
          </BillingOverlay>
        ) : null}
      </InlineCommandContent>
    </Popover>
  );
}
