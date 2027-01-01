"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { StatusReportStatus } from "@openstatus/db/src/schema";
import {
  type PageComponentImpact,
  pageComponentImpact,
} from "@openstatus/db/src/schema/page_components/constants";
import { statusReportStatus } from "@openstatus/db/src/schema/status_reports/constants";
import { Close, Components } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@openstatus/ui/components/ui/command";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { useState } from "react";
import { toast } from "sonner";

import { StatusDot } from "@/components/common/status/dot";
import {
  ComponentImpact,
  ComponentList,
  ComponentListActions,
  ComponentListItem,
  ComponentListName,
  ComponentListSelectTrigger,
  ComponentPickerContent,
  ComponentPickerInput,
  ComponentPickerItem,
} from "@/components/content/detail/component-list";
import {
  Composer,
  ComposerActions,
  ComposerDateTimePicker,
  ComposerFooter,
  ComposerIconButton,
  ComposerMenuButton,
  ComposerNotifyToggle,
  ComposerPreview,
  ComposerPreviewToggle,
  ComposerSection,
  ComposerSelectItem,
  ComposerSelectTrigger,
  ComposerSubmit,
  ComposerTextarea,
  useComposerDraft,
} from "@/components/content/detail/composer";
import { TimelineItem } from "@/components/content/detail/timeline";
import {
  type OrderedComponent,
  toComponentSections,
  toGroupNameLookup,
} from "@/data/page-components.client";
import {
  getNextStatus,
  statusVariants,
  toCreateStatusReportUpdateInput,
  impactDisplay,
} from "@/data/status-report-updates.client";
import { errorMessage } from "@/lib/trpc/error";

import { usePublishUpdate } from "./use-publish-update";

type StatusReport = NonNullable<RouterOutputs["statusReport"]["get"]>;

/**
 * Publishes a status report update. Impact rows default to "No change"
 * (carry the current impact; all operational once resolved); a picked value
 * reads in the foreground. Switching status resets the overrides.
 */
export function StatusReportComposer({
  report,
  currentImpacts,
  pageComponents,
  groups,
  canNotify,
}: {
  report: StatusReport;
  currentImpacts: Map<number, PageComponentImpact>;
  /** Every component on the page; the ones not on the report can be added. */
  pageComponents: OrderedComponent[];
  groups: { id: number; name: string }[];
  /** Whether the plan includes subscriber notifications. */
  canNotify: boolean;
}) {
  const [message, setMessage] = useComposerDraft(`status-report:${report.id}`);
  const [notifyChecked, setNotifyChecked] = useState(true);
  const [selected, setSelected] = useState<StatusReportStatus | null>(null);
  // null = now, resolved at publish time so an open composer never backdates.
  const [date, setDate] = useState<Date | null>(null);
  // shown while `date` is null; refreshed on reset
  const [now, setNow] = useState(() => new Date());
  const [overrides, setOverrides] = useState<Map<number, PageComponentImpact>>(
    () => new Map(),
  );
  // null = the report's own components; an edit replaces the set for this update.
  const [ids, setIds] = useState<number[] | null>(null);

  const publish = usePublishUpdate(report.id);
  const notify = canNotify && notifyChecked;
  const status = selected ?? getNextStatus(report.status);
  const invalidDate = date !== null && date > new Date();
  const disabled = publish.isPending || !message.trim() || invalidDate;

  const byId = new Map<number, OrderedComponent>(
    [...report.pageComponents, ...pageComponents].map((c) => [c.id, c]),
  );
  const componentIds = ids ?? report.pageComponents.map((c) => c.id);
  const components = componentIds.flatMap((id) => byId.get(id) ?? []);
  const addable = pageComponents.filter((c) => !componentIds.includes(c.id));
  const groupOf = toGroupNameLookup(pageComponents, groups);
  const reportHasImpacts = report.updates.some(
    (u) => u.componentImpacts.length > 0,
  );
  const impactFor = (id: number): PageComponentImpact =>
    overrides.get(id) ??
    (status === "resolved"
      ? "operational"
      : (currentImpacts.get(id) ?? "operational"));

  function reset() {
    setMessage("");
    setSelected(null);
    setDate(null);
    setNow(new Date());
    setOverrides(new Map());
    setIds(null);
  }

  async function submit(draft = false) {
    if (disabled) return;
    const promise = publish.publish({
      ...toCreateStatusReportUpdateInput({
        statusReportId: report.id,
        values: {
          status,
          message: message.trim(),
          date: date ?? new Date(),
          componentImpacts: components.map((c) => ({
            pageComponentId: c.id,
            impact: impactFor(c.id),
          })),
          notifySubscribers: notify,
        },
        reportHasImpacts,
      }),
      draft,
    });
    toast.promise(promise, {
      loading: draft ? "Saving..." : "Publishing...",
      success: (state) =>
        state === "draft" ? "Saved as draft" : "Update published",
      error: (error) => errorMessage(error, "Failed to publish"),
    });
    await promise;
    reset();
  }

  return (
    <TimelineItem>
      <Composer>
        <ComposerTextarea
          placeholder="What changed? Customers will read this on the status page."
          value={message}
          disabled={publish.isPending}
          onChange={(e) => setMessage(e.target.value)}
          onSubmit={() => submit().catch(console.error)}
        />
        <ComposerPreview value={message} />
        {components.length ? (
          <ComposerSection>
            <ComponentList>
              {components.map((component) => {
                const current = currentImpacts.get(component.id);
                const override = overrides.get(component.id);
                const effective = impactFor(component.id);
                // a legacy row (no current impact) only changes once a value is picked
                const changed = current
                  ? effective !== current
                  : override !== undefined;
                // legacy rows stay unselected until picked, see "No change"
                const selectValue = current ? effective : (override ?? "");
                const value = changed ? (
                  <ComponentImpact impact={effective} tone="foreground" />
                ) : current ? (
                  <ComponentImpact impact={current} tone="muted" />
                ) : (
                  <Stack
                    as="span"
                    inline
                    direction="row"
                    align="center"
                    gap="1.5"
                  >
                    <StatusDot />
                    <Text tone="muted">No change</Text>
                  </Stack>
                );
                return (
                  <ComponentListItem key={component.id} fold>
                    {/* where the component stands now; the picker on the right is where it goes */}
                    <StatusDot variant={impactDisplay(current).variant} />
                    <ComponentListName group={groupOf.get(component.id)} fold>
                      {component.name}
                    </ComponentListName>
                    <ComponentListActions fold>
                      <Select
                        value={selectValue}
                        onValueChange={(value) => {
                          const impact = pageComponentImpact.find(
                            (i) => i === value,
                          );
                          if (!impact) return;
                          setOverrides((prev) =>
                            new Map(prev).set(component.id, impact),
                          );
                        }}
                      >
                        <ComponentListSelectTrigger
                          aria-label={`${component.name} impact`}
                          fold
                          mono
                        >
                          <SelectValue placeholder={value}>{value}</SelectValue>
                        </ComponentListSelectTrigger>
                        <SelectContent>
                          {pageComponentImpact.map((impact) => (
                            <SelectItem key={impact} value={impact}>
                              <ComponentImpact impact={impact} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <ComposerIconButton
                        label={`Leave ${component.name} out of this update`}
                        onClick={() =>
                          setIds(
                            componentIds.filter((id) => id !== component.id),
                          )
                        }
                      >
                        <Close />
                      </ComposerIconButton>
                    </ComponentListActions>
                  </ComponentListItem>
                );
              })}
            </ComponentList>
          </ComposerSection>
        ) : null}
        <ComposerFooter>
          <Stack direction="row" align="center" gap="2" wrap>
            <Select
              value={status}
              onValueChange={(value) => {
                const next = statusReportStatus.find((s) => s === value);
                if (!next) return;
                setSelected(next);
                setOverrides(new Map());
              }}
            >
              <ComposerSelectTrigger aria-label="Status">
                <SelectValue />
              </ComposerSelectTrigger>
              <SelectContent>
                {statusReportStatus.map((s) => (
                  <ComposerSelectItem key={s} value={s}>
                    <StatusDot variant={statusVariants[s]} />
                    <Text transform="capitalize">{s}</Text>
                  </ComposerSelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* "at" wraps together with its date on phones */}
            <Stack as="span" direction="row" align="center" gap="2">
              at
              <ComposerDateTimePicker
                key={now.getTime()}
                aria-label="Date"
                value={date ?? now}
                max={new Date()}
                onChange={setDate}
              />
            </Stack>
          </Stack>
          <ComposerActions>
            <ComposerPreviewToggle />
            <ComponentsMenu
              addable={addable}
              groups={groups}
              onAdd={(id) => {
                setIds([...componentIds, id]);
                // a component joins the report with a concrete impact
                if (!report.pageComponents.some((c) => c.id === id)) {
                  setOverrides((prev) =>
                    new Map(prev).set(id, "degraded_performance"),
                  );
                }
              }}
              // bulk restore only once there is something to restore
              onMarkAllOperational={
                components.length > 1 &&
                components.some((c) => impactFor(c.id) !== "operational")
                  ? () =>
                      setOverrides(
                        new Map(components.map((c) => [c.id, "operational"])),
                      )
                  : undefined
              }
            />
            <ComposerNotifyToggle
              canNotify={canNotify}
              pressed={notifyChecked}
              onPressedChange={setNotifyChecked}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => submit(true).catch(console.error)}
            >
              Save as draft
            </Button>
            <ComposerSubmit
              label="Publish update"
              disabled={disabled}
              onClick={() => submit().catch(console.error)}
            />
          </ComposerActions>
        </ComposerFooter>
      </Composer>
    </TimelineItem>
  );
}

/**
 * Footer icon button for the affected components: a searchable picker of
 * the page's components not yet on the update, plus the bulk restore when
 * the composer offers one. Disabled with nothing to offer; always titled.
 */
function ComponentsMenu({
  addable,
  groups,
  onAdd,
  onMarkAllOperational,
}: {
  addable: OrderedComponent[];
  groups: { id: number; name: string }[];
  onAdd: (id: number) => void;
  onMarkAllOperational?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const sections = toComponentSections(addable, groups);
  const disabled = addable.length === 0 && !onMarkAllOperational;
  const label = addable.length
    ? "Add component"
    : onMarkAllOperational
      ? "Affected components"
      : "All components added";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            {/* aria-disabled (not disabled) so the tooltip still explains why */}
            <ComposerMenuButton
              role="combobox"
              aria-expanded={open}
              aria-label={label}
              aria-disabled={disabled}
              onClick={(e) => {
                if (disabled) e.preventDefault();
              }}
            >
              <Components />
            </ComposerMenuButton>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
      <ComponentPickerContent align="end">
        <Command>
          {addable.length ? (
            <ComponentPickerInput placeholder="Search components..." />
          ) : null}
          <CommandList>
            <CommandEmpty>No components found.</CommandEmpty>
            {onMarkAllOperational ? (
              <CommandGroup>
                <CommandItem
                  value="mark-all-operational"
                  onSelect={() => {
                    onMarkAllOperational();
                    setOpen(false);
                  }}
                >
                  <StatusDot variant="success" />
                  Mark all operational
                </CommandItem>
              </CommandGroup>
            ) : null}
            {onMarkAllOperational && sections.length ? (
              <CommandSeparator />
            ) : null}
            {sections.map((section, i) => (
              <CommandGroup
                key={section.group?.id ?? `ungrouped-${i}`}
                heading={section.group?.name}
              >
                {section.items.map((c) => (
                  <ComponentPickerItem
                    key={c.id}
                    // unique per item; cmdk filters on this string
                    value={`${c.name} ${c.id}`}
                    onSelect={() => {
                      onAdd(c.id);
                      setOpen(false);
                    }}
                  >
                    {c.name}
                  </ComponentPickerItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </ComponentPickerContent>
    </Popover>
  );
}
