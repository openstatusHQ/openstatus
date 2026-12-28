"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  type Region,
  monitorPeriodicity,
} from "@openstatus/db/src/schema/constants";
import { Error, Globe, Info } from "@openstatus/icons";
import {
  formatRegionCode,
  groupByContinent,
  regionDict,
} from "@openstatus/regions";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { formatDistanceToNow } from "date-fns";
import NextLink from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import { IconCloudProviderTooltip } from "@/components/common/monitor/icon-cloud-provider";
import { Note, NoteButton } from "@/components/common/note/note";
import {
  TableCellMetadata,
  getMetadataEntries,
} from "@/components/common/table-cell/metadata";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormRoot } from "@/components/content/form/layout";
import {
  LocationStatusDot,
  TickSlider,
  TickSliderMark,
  TickSliderRoot,
  TickSliderScale,
} from "@/components/content/form/monitor";
import {
  FormCheckboxItem,
  FormLabelCount,
  FormOptionDetail,
  FormOptionLabel,
  FormSelectAll,
} from "@/components/content/form/parts";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { useTRPC } from "@/lib/trpc/client";

const DEFAULT_PERIODICITY = "10m";
const DEFAULT_REGIONS = ["ams", "fra", "iad", "syd", "jnb", "gru"];
const PERIODICITY = monitorPeriodicity.filter((p) => p !== "other");
const DEFAULT_PRIVATE_LOCATIONS = [] satisfies {
  id: number;
  name: string;
  status: "active" | "error";
  lastSeenAt?: Date | null;
  metadata?: Record<string, string> | null;
}[];

const schema = z.object({
  regions: z.array(z.string()),
  periodicity: z.enum(monitorPeriodicity),
  privateLocations: z.array(z.number()),
});

type FormValues = z.infer<typeof schema>;

export function FormSchedulingRegions({
  defaultValues,
  onSubmit,
  privateLocations,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  privateLocations: {
    id: number;
    name: string;
    status: "active" | "error";
    lastSeenAt?: Date | null;
    metadata?: Record<string, string> | null;
  }[];
}) {
  const trpc = useTRPC();
  const [openDialog, setOpenDialog] = useState(false);
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues
      ? {
          ...defaultValues,
          // Retired regions have no checkbox below: left in, they could not be
          // unchecked and would count against the plan's maximum.
          regions: defaultValues.regions.filter(
            (r) => !regionDict[r as keyof typeof regionDict]?.deprecated,
          ),
        }
      : {
          regions: DEFAULT_REGIONS,
          periodicity: DEFAULT_PERIODICITY,
          privateLocations: DEFAULT_PRIVATE_LOCATIONS,
        },
  });
  const [isPending, startTransition] = useTransition();
  const watchPeriodicity = form.watch("periodicity");
  const watchRegions = form.watch("regions");
  const watchPrivateLocations = form.watch("privateLocations");

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: () => "Saved",
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            console.error(error);
            return "Failed to save";
          },
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  if (!workspace) return null;

  const gcpEnabled = workspace.features.includes("gcp-regions");
  const allowedRegions = workspace.limits.regions.filter((r) => {
    const info = regionDict[r as keyof typeof regionDict];
    return !info.deprecated && (gcpEnabled || info.provider !== "gcp");
  });
  const maxRegions = workspace.limits["max-regions"];
  const periodicity = workspace.limits.periodicity;

  const isMaxed = watchRegions.length >= maxRegions;

  return (
    <Form {...form}>
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="scheduling-regions">
          <FormCardHeader>
            <FormCardTitle>Scheduling & regions</FormCardTitle>
            <FormCardDescription>
              Configure the scheduling and regions for your monitor.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="1">
            <FormField
              control={form.control}
              name="periodicity"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Periodicity</FormLabel>
                  <FormControl>
                    <TickSliderRoot>
                      <TickSlider
                        value={[monitorPeriodicity.indexOf(field.value)]}
                        max={PERIODICITY.length - 1}
                        aria-label="Slider with ticks"
                        onValueChange={(value) => {
                          // a locked step is taken too: it brings up the
                          // upgrade note, and the arrow keys can pass it
                          field.onChange(PERIODICITY[value[0]]);
                        }}
                        invalid={!periodicity.includes(watchPeriodicity)}
                      />
                      <TickSliderScale>
                        {PERIODICITY.map((period) => (
                          <TickSliderMark
                            key={period}
                            locked={!periodicity.includes(period)}
                          >
                            {period}
                          </TickSliderMark>
                        ))}
                      </TickSliderScale>
                    </TickSliderRoot>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {!periodicity.includes(watchPeriodicity) ? (
              <Note color="error">
                <Error />
                The periodicity you are selecting is not allowed for your plan.
                <NoteButton
                  data-track="paywall_viewed"
                  data-limit="periodicity"
                  type="button"
                  onClick={() => setOpenDialog(true)}
                >
                  Upgrade your plan
                </NoteButton>
              </Note>
            ) : null}
          </FormCardContent>
          <FormCardSeparator />
          <FormCardContent grid="1">
            <Note color="warning">
              <Info />
              To minimize false positives, we recommend monitoring your endpoint
              in at least 3 regions.
            </Note>
            <FormField
              control={form.control}
              name="regions"
              render={() => (
                <FormItem>
                  <FormControl>
                    <Grid gap="4">
                      {Object.entries(groupByContinent).map(
                        ([continent, r]) => {
                          const visibleRegions = r.filter(
                            (item) =>
                              gcpEnabled ||
                              item.provider !== "gcp" ||
                              watchRegions.includes(item.code),
                          );
                          if (visibleRegions.length === 0) return null;

                          const selectableInContinent = visibleRegions.filter(
                            (item) => allowedRegions.includes(item.code),
                          );
                          const selected = selectableInContinent.reduce(
                            (prev, curr) => {
                              return (
                                prev +
                                (watchRegions.includes(curr.code) ? 1 : 0)
                              );
                            },
                            0,
                          );
                          const isAllSelected =
                            selectableInContinent.length > 0 &&
                            selected === selectableInContinent.length;

                          const disabled =
                            selectableInContinent.length === 0 ||
                            (!isAllSelected &&
                              selectableInContinent.length +
                                watchRegions.length -
                                selected >
                                maxRegions);

                          return (
                            <Stack key={continent} gap="2">
                              <Stack
                                direction="row"
                                align="center"
                                justify="between"
                              >
                                <FormLabel>
                                  {continent}{" "}
                                  <FormLabelCount>
                                    ({selected}/{visibleRegions.length})
                                  </FormLabelCount>
                                </FormLabel>
                                <FormSelectAll
                                  allSelected={isAllSelected}
                                  disabled={disabled}
                                  onClick={() => {
                                    if (!isAllSelected) {
                                      // Add all regions from this continent
                                      const newRegions = [...watchRegions];
                                      selectableInContinent.forEach(
                                        (region) => {
                                          if (
                                            !newRegions.includes(region.code)
                                          ) {
                                            newRegions.push(region.code);
                                          }
                                        },
                                      );
                                      form.setValue("regions", newRegions);
                                    } else {
                                      // Remove all regions from this continent
                                      form.setValue(
                                        "regions",
                                        watchRegions?.filter(
                                          (region) =>
                                            !visibleRegions
                                              .map(({ code }) => code)
                                              .includes(region as Region),
                                        ),
                                      );
                                    }
                                  }}
                                />
                              </Stack>
                              <Grid cols="2" gap="2">
                                {visibleRegions.map((region) => {
                                  return (
                                    <FormField
                                      key={region.code}
                                      control={form.control}
                                      name="regions"
                                      render={({ field }) => {
                                        const checked = field.value?.includes(
                                          region.code,
                                        );
                                        const disabled = checked
                                          ? false
                                          : !allowedRegions.includes(
                                              region.code,
                                            ) || isMaxed;
                                        const deprecated = region.deprecated;
                                        return (
                                          <FormCheckboxItem key={region.code}>
                                            <Checkbox
                                              id={region.code}
                                              checked={checked || false}
                                              disabled={
                                                disabled ||
                                                (deprecated && !checked)
                                              }
                                              onCheckedChange={(checked) => {
                                                if (checked) {
                                                  field.onChange([
                                                    ...field.value,
                                                    region.code,
                                                  ]);
                                                } else {
                                                  field.onChange(
                                                    field.value?.filter(
                                                      (r) => r !== region.code,
                                                    ),
                                                  );
                                                }
                                              }}
                                            />
                                            <FormOptionLabel
                                              htmlFor={region.code}
                                              mono
                                              locked={
                                                !checked &&
                                                !allowedRegions.includes(
                                                  region.code,
                                                )
                                              }
                                            >
                                              <Text wrap="nowrap">
                                                {formatRegionCode(region.code)}{" "}
                                                {region.flag}
                                              </Text>
                                              <FormOptionDetail>
                                                {region.location}
                                              </FormOptionDetail>
                                              <IconCloudProviderTooltip
                                                provider={region.provider}
                                                size="sm"
                                              />
                                            </FormOptionLabel>
                                          </FormCheckboxItem>
                                        );
                                      }}
                                    />
                                  );
                                })}
                              </Grid>
                            </Stack>
                          );
                        },
                      )}
                    </Grid>
                  </FormControl>
                </FormItem>
              )}
            />
          </FormCardContent>
          <FormCardSeparator />
          <FormCardContent grid="1">
            {privateLocations.length === 0 ? (
              <Note>
                <Globe />
                Monitor your endpoints from private locations.
                <NoteButton variant="outline" asChild>
                  <NextLink href="/private-locations">Learn more</NextLink>
                </NoteButton>
              </Note>
            ) : (
              <FormField
                control={form.control}
                name="privateLocations"
                render={() => (
                  <FormItem>
                    <Stack direction="row" align="center" justify="between">
                      <FormLabel>
                        Private locations{" "}
                        <FormLabelCount>
                          ({watchPrivateLocations.length}/
                          {privateLocations.length})
                        </FormLabelCount>
                      </FormLabel>
                      <FormSelectAll
                        allSelected={
                          watchPrivateLocations.length ===
                          privateLocations.length
                        }
                        onClick={() => {
                          const allSelected = privateLocations.every((item) =>
                            watchPrivateLocations.includes(item.id),
                          );

                          if (!allSelected) {
                            form.setValue(
                              "privateLocations",
                              privateLocations.map((item) => item.id),
                            );
                          } else {
                            form.setValue("privateLocations", []);
                          }
                        }}
                      />
                    </Stack>
                    <Grid cols="2" gap="2">
                      {privateLocations.map((item) => (
                        <FormField
                          key={item.id}
                          control={form.control}
                          name="privateLocations"
                          render={({ field }) => {
                            return (
                              <FormCheckboxItem key={item.id}>
                                <FormControl>
                                  <Checkbox
                                    id={`private-location-${item.id}`}
                                    checked={
                                      field.value?.includes(item.id) || false
                                    }
                                    onCheckedChange={(checked) => {
                                      return checked
                                        ? field.onChange([
                                            ...field.value,
                                            item.id,
                                          ])
                                        : field.onChange(
                                            field.value?.filter(
                                              (value) => value !== item.id,
                                            ),
                                          );
                                    }}
                                  />
                                </FormControl>
                                <FormOptionLabel
                                  htmlFor={`private-location-${item.id}`}
                                  mono
                                >
                                  <Text wrap="nowrap">{item.name}</Text>
                                  <PrivateLocationStatusDot
                                    status={item.status}
                                    lastSeenAt={item.lastSeenAt}
                                  />
                                  {getMetadataEntries(item.metadata).length >
                                  0 ? (
                                    <TableCellMetadata value={item.metadata} />
                                  ) : null}
                                  <Icon icon={Globe} size="3" />
                                </FormOptionLabel>
                              </FormCheckboxItem>
                            );
                          }}
                        />
                      ))}
                    </Grid>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Your plan allows you to run{" "}
              <Text tone="foreground" weight="medium">
                {Math.min(maxRegions, allowedRegions.length)}
              </Text>{" "}
              out of{" "}
              <Text tone="foreground" weight="medium">
                {allowedRegions.length}
              </Text>{" "}
              regions. Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/http-monitor/#regions"
                rel="noreferrer"
                target="_blank"
              >
                Regions
              </Link>{" "}
              and{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/http-monitor/#frequency"
                rel="noreferrer"
                target="_blank"
              >
                Periodicity
              </Link>
              .
            </FormCardFooterInfo>
            <Button size="sm" type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
      <UpgradeDialog open={openDialog} onOpenChange={setOpenDialog} />
    </Form>
  );
}

function PrivateLocationStatusDot({
  status,
  lastSeenAt,
}: {
  status: "active" | "error";
  lastSeenAt?: Date | null;
}) {
  const lastSeen = lastSeenAt
    ? `last seen ${formatDistanceToNow(lastSeenAt, { addSuffix: true })}`
    : null;
  return <LocationStatusDot status={status} detail={lastSeen} />;
}
