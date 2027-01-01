"use client";

import type { UniqueIdentifier } from "@dnd-kit/core";
import { zodResolver } from "@hookform/resolvers/zod";
import type { RouterOutputs } from "@openstatus/api";
import { Show, Hide, Linked, Unlinked, Plug, Info } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Toggle } from "@openstatus/ui/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { isTRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useState, useTransition } from "react";
import { type UseFormReturn, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import { MonitorStatusDot } from "@/components/common/monitor/status-dot";
import { Note } from "@/components/common/note/note";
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
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  FormComboboxCheck,
  FormLabelHidden,
} from "@/components/content/form/parts";
import {
  EmptyStateContainer,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  ComponentEditorAddButton,
  ComponentEditorAttachments,
  ComponentEditorCell,
  ComponentEditorCellStart,
  ComponentEditorCheckbox,
  ComponentEditorCheckboxLabel,
  ComponentEditorDeleteButton,
  ComponentEditorField,
  ComponentEditorGroup,
  ComponentEditorGroupBody,
  ComponentEditorGroupHeader,
  ComponentEditorHandle,
  ComponentEditorInput,
  ComponentEditorItem,
  ComponentEditorList,
  ComponentEditorRemoveAction,
  ComponentEditorSearch,
  ComponentEditorSource,
  ComponentEditorSubContent,
  ComponentEditorSubTrigger,
  ComponentEditorValue,
} from "@/components/content/status-page/component-editor";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { Sortable, SortableOverlay } from "@/components/ui/sortable";

type PageComponent = RouterOutputs["pageComponent"]["list"][number];
type Monitor = RouterOutputs["monitor"]["list"][number];
type Workspace = RouterOutputs["workspace"]["get"];

type ComponentGroup = {
  id: number;
  name: string;
  components: PageComponent[];
};

const componentSchema = z.object({
  id: z.number(),
  monitorId: z.number().nullish(),
  order: z.number(),
  name: z.string().trim().min(1, { message: "Name is required" }),
  description: z.string().optional(),
  type: z.enum(["monitor", "static"]),
  public: z.boolean(),
});

const schema = z.object({
  components: z.array(componentSchema),
  groups: z.array(
    z.object({
      id: z.number(),
      order: z.number(),
      name: z.string().trim().min(1, { message: "Name is required" }),
      defaultOpen: z.boolean(),
      components: z.array(componentSchema).min(1, {
        message: "At least one component is required",
      }),
    }),
  ),
});

const getSortedComponents = (
  components: PageComponent[],
  componentData: {
    id: number;
    order: number;
    name?: string;
    type?: "monitor" | "static";
    monitorId?: number | null;
  }[],
  monitors: Monitor[],
) => {
  const orderMap = new Map(componentData?.map((c) => [c.id, c.order]) ?? []);

  // Create a map of existing components
  const componentMap = new Map(components.map((c) => [c.id, c]));

  // Create a map of monitors for lookup
  const monitorMap = new Map(monitors.map((m) => [m.id, m]));

  // Create synthetic components for any in componentData that don't exist in components
  componentData.forEach((c) => {
    if (!componentMap.has(c.id)) {
      // Look up monitor data if this is a monitor component
      const monitor = c.monitorId ? monitorMap.get(c.monitorId) : null;

      // Create synthetic PageComponent
      componentMap.set(c.id, {
        id: c.id,
        name: c.name ?? "",
        type: c.type ?? "static",
        monitorId: c.monitorId ?? null,
        monitor: monitor ?? null,
        groupId: null,
        groupOrder: null,
        order: c.order,
      } as PageComponent);
    }
  });

  return Array.from(componentMap.values())
    .filter((component) => orderMap.has(component.id))
    .sort((a, b) => {
      const aOrder = orderMap.get(a.id) ?? 0;
      const bOrder = orderMap.get(b.id) ?? 0;
      return aOrder - bOrder;
    });
};

const getSortedItems = (
  components: PageComponent[],
  componentData: {
    id: number;
    order: number;
    name?: string;
    type?: "monitor" | "static";
    monitorId?: number | null;
  }[],
  groups: Array<{
    id: number;
    order: number;
    name: string;
    defaultOpen: boolean;
    components: Array<{
      id: number;
      order: number;
      name?: string;
      type?: "monitor" | "static";
      monitorId?: number | null;
    }>;
  }>,
  monitors: Monitor[],
): (PageComponent | ComponentGroup)[] => {
  // Create map of component orders
  const componentOrderMap = new Map(componentData.map((c) => [c.id, c.order]));

  // Create a map of existing components
  const componentMap = new Map(components.map((c) => [c.id, c]));

  // Create a map of monitors for lookup
  const monitorMap = new Map(monitors.map((m) => [m.id, m]));

  // Create synthetic components for any in componentData that don't exist in components
  componentData.forEach((c) => {
    if (!componentMap.has(c.id)) {
      // Look up monitor data if this is a monitor component
      const monitor = c.monitorId ? monitorMap.get(c.monitorId) : null;

      // Create synthetic PageComponent
      componentMap.set(c.id, {
        id: c.id,
        name: c.name ?? "",
        type: c.type ?? "static",
        monitorId: c.monitorId ?? null,
        monitor: monitor ?? null,
        groupId: null,
        groupOrder: null,
        order: c.order,
      } as PageComponent);
    }
  });

  // Get all enhanced components (including synthetic ones)
  const enhancedComponents = Array.from(componentMap.values());

  // Create array of components with their orders
  const componentsWithOrder = enhancedComponents
    .filter((component) => componentOrderMap.has(component.id))
    .map((component) => ({
      item: component,
      order: componentOrderMap.get(component.id) ?? 0,
    }));

  // Create array of groups with their orders
  const groupsWithOrder = groups.map((group) => ({
    item: {
      id: group.id,
      name: group.name,
      components: getSortedComponents(
        enhancedComponents,
        group.components,
        monitors,
      ),
    } as ComponentGroup,
    order: group.order,
  }));

  // Combine and sort by order
  return [...componentsWithOrder, ...groupsWithOrder]
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.item);
};

type FormValues = z.infer<typeof schema>;

export function FormComponents({
  defaultValues,
  onSubmit,
  pageComponents,
  allPageComponents,
  monitors,
  workspace,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  /** Page components available for selection (standalone, not in groups) */
  pageComponents: PageComponent[];
  /** All page components for the page (including those in groups) */
  allPageComponents: PageComponent[];
  /** Monitors available for selection */
  monitors: Monitor[];
  /**
   * The workspace the page belongs to
   */
  workspace: Workspace;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? { components: [], groups: [] },
  });
  const [isPending, startTransition] = useTransition();
  const watchComponents = form.watch("components");
  const watchGroups = form.watch("groups");
  const [openUpgradeDialog, setOpenUpgradeDialog] = useState(false);
  const linkedMonitorIds = new Set(
    [...watchComponents, ...watchGroups.flatMap((g) => g.components)].map(
      (c) => c.monitorId,
    ),
  );
  const hasInactiveMonitors = monitors.some(
    (m) => !m.active && linkedMonitorIds.has(m.id),
  );
  const [data, setData] = useState<(PageComponent | ComponentGroup)[]>(
    getSortedItems(
      allPageComponents,
      defaultValues?.components ?? [],
      defaultValues?.groups ?? [],
      monitors,
    ),
  );

  // Get all monitor IDs that are already used (in standalone components or groups)
  const usedMonitorIds = new Set([
    ...(watchComponents ?? [])
      .filter((c) => c.monitorId)
      .map((c) => c.monitorId),
    ...(watchGroups ?? [])
      .flatMap((g) => g.components)
      .filter((c) => c.monitorId)
      .map((c) => c.monitorId),
  ]);

  useEffect(() => {
    const sortedItems = getSortedItems(
      allPageComponents,
      watchComponents,
      watchGroups ?? [],
      monitors,
    );
    setData(sortedItems);
  }, [watchComponents, watchGroups, allPageComponents, monitors]);

  const validateLimit = useCallback(() => {
    const limitReached = workspace.limits["page-components"] <= data.length;
    if (limitReached) {
      setOpenUpgradeDialog(true);
      return false;
    }
    return true;
  }, [workspace, data.length]);

  const onValueChange = useCallback(
    (newItems: (PageComponent | ComponentGroup)[]) => {
      setData(newItems);

      // Update components with their position in the overall list
      const existingComponents = form.getValues("components") ?? [];
      const components = newItems
        .map((item, index) => ({ item, index }))
        .filter(
          (entry): entry is { item: PageComponent; index: number } =>
            "type" in entry.item,
        )
        .map(({ item, index }) => {
          const existingComponent = existingComponents.find(
            (c) => c.id === item.id,
          );
          return {
            id: item.id,
            monitorId: item.monitorId,
            order: index,
            name: existingComponent?.name ?? item.name,
            description: existingComponent?.description ?? "",
            type: item.type,
            public: existingComponent?.public ?? item.public ?? false,
          };
        });
      form.setValue("components", components);

      // Update groups with their position in the overall list
      const existingGroups = form.getValues("groups") ?? [];
      const groups = newItems
        .map((item, index) => ({ item, index }))
        .filter(
          (entry): entry is { item: ComponentGroup; index: number } =>
            "components" in entry.item && !("type" in entry.item),
        )
        .map(({ item, index }) => {
          const existingGroup = existingGroups.find((g) => g.id === item.id);
          return existingGroup
            ? {
                ...existingGroup,
                order: index,
              }
            : {
                id: item.id,
                order: index,
                name: item.name,
                defaultOpen: false,
                components: [],
              };
        });
      form.setValue("groups", groups);
    },
    [form],
  );

  const getItemValue = useCallback(
    (item: PageComponent | ComponentGroup) => item.id,
    [],
  );

  const handleAddGroup = useCallback(() => {
    if (!validateLimit()) return;

    const newGroupId = Date.now();
    const existingGroups = form.getValues("groups") ?? [];
    const existingComponents = form.getValues("components") ?? [];
    const order = existingGroups.length + existingComponents.length;
    const newGroups = [
      ...existingGroups,
      { id: newGroupId, order, name: "", defaultOpen: false, components: [] },
    ];
    form.setValue("groups", newGroups);
    setData((prev) => [...prev, { id: newGroupId, name: "", components: [] }]);
  }, [form, validateLimit]);

  const handleDeleteGroup = useCallback(
    (groupId: number) => {
      const existingGroups = form.getValues("groups") ?? [];
      form.setValue(
        "groups",
        existingGroups.filter((g) => g.id !== groupId),
      );
      setData((prev) => prev.filter((item) => item.id !== groupId));
    },
    [form],
  );

  const handleDeleteComponent = useCallback(
    (componentId: number) => {
      const existingComponents = form.getValues("components") ?? [];
      form.setValue(
        "components",
        existingComponents.filter((c) => c.id !== componentId),
      );
      setData((prev) => prev.filter((item) => item.id !== componentId));
    },
    [form],
  );

  const renderOverlay = useCallback(
    ({ value }: { value: UniqueIdentifier }) => {
      const index = data.findIndex((item) => item.id === value);
      if (index === -1) return null;
      const item = data[index];

      if ("type" in item) {
        return (
          <ComponentRow
            component={item}
            form={form}
            inset
            onDelete={handleDeleteComponent}
            // FIXME: this is used to show an input instead of the name when dragging a component
            // fieldNamePrefix={`components.${index}`}
          />
        );
      }

      const groups = form.getValues("groups") ?? [];
      const groupIndex = groups.findIndex((g) => g.id === item.id);
      return (
        <ComponentGroupRow
          group={item}
          groupIndex={groupIndex}
          onDeleteGroup={handleDeleteGroup}
          form={form}
          allPageComponents={allPageComponents}
          monitors={monitors}
          validateLimit={validateLimit}
        />
      );
    },
    [
      data,
      handleDeleteGroup,
      form,
      allPageComponents,
      monitors,
      handleDeleteComponent,
      validateLimit,
    ],
  );

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return "Failed to save";
          },
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <>
      <Form {...form}>
        <FormRoot
          layout="none"
          onSubmit={form.handleSubmit(submitAction)}
          {...props}
        >
          <FormCard id="components">
            <FormCardHeader>
              <FormCardTitle>Components</FormCardTitle>
              <FormCardDescription>
                Manage your page components
              </FormCardDescription>
            </FormCardHeader>
            <FormCardContent>
              <Stack direction={{ base: "column", sm: "row" }} gap="2">
                <Button
                  variant="outline"
                  type="button"
                  onClick={handleAddGroup}
                >
                  Add component group
                </Button>
                <FormField
                  control={form.control}
                  name="components"
                  render={({ field }) => (
                    <FormCardItem layout="column">
                      <FormLabelHidden>Components</FormLabelHidden>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <ComponentEditorAddButton>
                            Add component
                          </ComponentEditorAddButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                          <DropdownMenuGroup>
                            <DropdownMenuItem
                              onClick={() => {
                                if (!validateLimit()) return;
                                form.setValue("components", [
                                  ...form.getValues("components"),
                                  {
                                    id: Date.now(),
                                    monitorId: null,
                                    order: watchComponents.length,
                                    name: "",
                                    description: "",
                                    type: "static" as const,
                                    public: false,
                                  },
                                ]);
                              }}
                            >
                              <Icon icon={Unlinked} tone="muted" />
                              Add static component
                            </DropdownMenuItem>
                            <DropdownMenuSub>
                              <ComponentEditorSubTrigger>
                                <Icon icon={Linked} tone="muted" />
                                Add monitor component
                              </ComponentEditorSubTrigger>
                              <ComponentEditorSubContent>
                                <Command>
                                  <ComponentEditorSearch placeholder="Search monitors..." />
                                  <CommandList>
                                    <CommandEmpty>
                                      No monitors found.
                                    </CommandEmpty>
                                    <CommandGroup>
                                      {monitors.map((monitor) => {
                                        const isUsed = usedMonitorIds.has(
                                          monitor.id,
                                        );
                                        const isSelected = field.value.some(
                                          (c) => c.monitorId === monitor.id,
                                        );
                                        return (
                                          <CommandItem
                                            value={monitor.name}
                                            key={monitor.id}
                                            disabled={isUsed}
                                            onSelect={() => {
                                              if (isSelected) {
                                                form.setValue(
                                                  "components",
                                                  form
                                                    .getValues("components")
                                                    .filter(
                                                      (c) =>
                                                        c.monitorId !==
                                                        monitor.id,
                                                    ),
                                                );
                                              } else {
                                                if (!validateLimit()) return;
                                                form.setValue("components", [
                                                  ...form.getValues(
                                                    "components",
                                                  ),
                                                  {
                                                    id: Date.now(),
                                                    monitorId: monitor.id,
                                                    order:
                                                      watchComponents.length,
                                                    name: monitor.name,
                                                    description:
                                                      monitor.description,
                                                    type: "monitor" as const,
                                                    public: false,
                                                  },
                                                ]);
                                              }
                                            }}
                                          >
                                            {monitor.name}
                                            <FormComboboxCheck
                                              selected={isSelected}
                                            />
                                          </CommandItem>
                                        );
                                      })}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </ComponentEditorSubContent>
                            </DropdownMenuSub>
                            <DropdownMenuItem disabled>
                              <Icon icon={Plug} tone="muted" />
                              Add third-party component
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <FormMessage />
                    </FormCardItem>
                  )}
                />
              </Stack>
            </FormCardContent>
            <FormCardSeparator />
            <FormCardContent grid="1">
              {hasInactiveMonitors ? (
                <Note color="warning">
                  <Info />
                  You have inactive monitors linked. They don't collect data, so
                  activate them, use static components, or set the status source
                  to Reports only.
                </Note>
              ) : null}
              <Sortable
                value={data}
                onValueChange={onValueChange}
                getItemValue={getItemValue}
                orientation="vertical"
              >
                {data.length ? (
                  <ComponentEditorList>
                    {data.map((item) => {
                      if ("type" in item) {
                        const components = form.getValues("components") ?? [];
                        const componentIndex = components.findIndex(
                          (c) => c.id === item.id,
                        );
                        return (
                          <ComponentRow
                            key={`${item.id}-component`}
                            inset
                            component={item}
                            form={form}
                            onDelete={handleDeleteComponent}
                            fieldNamePrefix={
                              componentIndex >= 0
                                ? `components.${componentIndex}`
                                : undefined
                            }
                          />
                        );
                      }
                      const groups = form.getValues("groups") ?? [];
                      const groupIndex = groups.findIndex(
                        (g) => g.id === item.id,
                      );
                      return (
                        <ComponentGroupRow
                          key={`${item.id}-group`}
                          group={item}
                          groupIndex={groupIndex}
                          onDeleteGroup={handleDeleteGroup}
                          form={form}
                          allPageComponents={allPageComponents}
                          monitors={monitors}
                          validateLimit={validateLimit}
                        />
                      );
                    })}
                    <SortableOverlay>{renderOverlay}</SortableOverlay>
                  </ComponentEditorList>
                ) : (
                  <EmptyStateContainer>
                    <EmptyStateTitle>No components selected</EmptyStateTitle>
                  </EmptyStateContainer>
                )}
              </Sortable>
            </FormCardContent>
            <FormCardFooter>
              <FormCardFooterInfo>
                Learn more about{" "}
                <Link href="https://www.openstatus.dev/docs/reference/page-components">
                  page components
                </Link>
                .
              </FormCardFooterInfo>
              <Button size="sm" type="submit" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            </FormCardFooter>
          </FormCard>
        </FormRoot>
      </Form>
      <UpgradeDialog
        limit="page-components"
        open={openUpgradeDialog}
        onOpenChange={setOpenUpgradeDialog}
      />
    </>
  );
}

interface ComponentRowProps {
  component: PageComponent;
  inset?: boolean;
  form: UseFormReturn<FormValues>;
  onDelete: (componentId: number) => void;
  /** The form field name prefix, e.g. "components.0" or "groups.0.components.1" */
  fieldNamePrefix?: string;
}

/** Asks by the name as typed, which the row's own data does not follow. */
function DeleteDialogTitle({
  kind,
  name,
  form,
  fieldNamePrefix,
}: Pick<ComponentRowProps, "form" | "fieldNamePrefix"> & {
  kind: "component" | "group";
  name: string;
}) {
  const typed = useWatch({
    control: form.control,
    name: `${fieldNamePrefix}.name` as "components.0.name",
    disabled: !fieldNamePrefix,
  });
  const label = (typed ?? name).trim();
  return (
    <AlertDialogTitle>
      {label ? `Delete ${kind} “${label}”?` : `Delete this ${kind}?`}
    </AlertDialogTitle>
  );
}

function ComponentVisibility({
  component,
  form,
  fieldNamePrefix,
}: Pick<ComponentRowProps, "component" | "form" | "fieldNamePrefix">) {
  const isHeartbeat = component.monitor?.jobType === "heartbeat";

  const renderToggle = (
    pressed: boolean,
    onPressedChange?: (pressed: boolean) => void,
  ) => (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* wrapper keeps the tooltip reachable while the toggle is disabled */}
          <Text tabIndex={isHeartbeat ? 0 : -1}>
            <Toggle
              size="sm"
              aria-label="Public"
              pressed={pressed}
              onPressedChange={onPressedChange}
              disabled={!onPressedChange || isHeartbeat}
            >
              {pressed ? <Show /> : <Hide />}
            </Toggle>
          </Text>
        </TooltipTrigger>
        <TooltipContent>
          {isHeartbeat
            ? "Heartbeat monitors can't be public"
            : pressed
              ? "Public"
              : "Private"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );

  if (!fieldNamePrefix) return renderToggle(component.public ?? false);

  return (
    <FormField
      control={form.control}
      name={`${fieldNamePrefix}.public` as "components.0.public"}
      render={({ field }) => (
        <FormItem>
          <FormLabelHidden>Public</FormLabelHidden>
          <FormControl>
            {renderToggle(field.value ?? false, field.onChange)}
          </FormControl>
        </FormItem>
      )}
    />
  );
}

function ComponentRow({
  component,
  onDelete,
  form,
  fieldNamePrefix,
  inset,
}: ComponentRowProps) {
  return (
    <ComponentEditorItem value={component.id} inset={inset}>
      <ComponentEditorHandle />
      <ComponentEditorCell>
        {fieldNamePrefix ? (
          <FormField
            key={`${component.id}-name-${fieldNamePrefix}`}
            control={form.control}
            name={`${fieldNamePrefix}.name` as "components.0.name"}
            render={({ field }) => (
              <ComponentEditorField>
                <FormLabelHidden>Component name</FormLabelHidden>
                <FormControl>
                  <ComponentEditorInput placeholder="Name" {...field} />
                </FormControl>
                <FormMessage />
              </ComponentEditorField>
            )}
          />
        ) : (
          <ComponentEditorValue>{component.name}</ComponentEditorValue>
        )}
      </ComponentEditorCell>
      <ComponentEditorCell>
        {fieldNamePrefix ? (
          <FormField
            key={`${component.id}-description-${fieldNamePrefix}`}
            control={form.control}
            name={
              `${fieldNamePrefix}.description` as "components.0.description"
            }
            render={({ field }) => (
              <ComponentEditorField>
                <FormLabelHidden>Component description</FormLabelHidden>
                <FormControl>
                  <ComponentEditorInput placeholder="Description" {...field} />
                </FormControl>
                <FormMessage />
              </ComponentEditorField>
            )}
          />
        ) : (
          <ComponentEditorValue>{component.description}</ComponentEditorValue>
        )}
      </ComponentEditorCell>
      <ComponentEditorCell kind="source">
        {component.monitor && component.type === "monitor" ? (
          <ComponentEditorSource
            href={`/monitors/${component.monitorId}/overview`}
          >
            {component.monitor.name}
          </ComponentEditorSource>
        ) : (
          <ComponentEditorSource>Static component</ComponentEditorSource>
        )}
      </ComponentEditorCell>
      <ComponentEditorCell kind="actions">
        <ComponentEditorCellStart>
          {component.monitor && component.type === "monitor" ? (
            <ComponentVisibility
              component={component}
              form={form}
              fieldNamePrefix={fieldNamePrefix}
            />
          ) : null}
          {component.monitor && component.type === "monitor" ? (
            <TooltipProvider delayDuration={0}>
              <MonitorStatusDot
                monitor={component.monitor}
                label={component.monitor.active ? "Active" : "Inactive"}
              />
            </TooltipProvider>
          ) : null}
        </ComponentEditorCellStart>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <ComponentEditorDeleteButton aria-label="Delete component" />
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <DeleteDialogTitle
                kind="component"
                name={component.name}
                form={form}
                fieldNamePrefix={fieldNamePrefix}
              />
              <AlertDialogDescription>
                Once saved, this will unlink the component from attached status
                reports and maintenances, and unsubscribe subscribers who only
                follow specific components if every component they follow is
                removed in this save. Subscribers to the entire page remain
                subscribed.
              </AlertDialogDescription>
              <ComponentAttachments
                statusReports={component.statusReports ?? []}
                maintenances={component.maintenances ?? []}
              />
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <ComponentEditorRemoveAction
                onClick={() => onDelete(component.id)}
              />
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </ComponentEditorCell>
    </ComponentEditorItem>
  );
}

interface ComponentGroupRowProps {
  group: ComponentGroup;
  groupIndex: number;
  onDeleteGroup: (groupId: number) => void;
  form: UseFormReturn<FormValues>;
  allPageComponents: PageComponent[];
  monitors: Monitor[];
  validateLimit: () => boolean;
}

function ComponentGroupRow({
  group,
  groupIndex,
  onDeleteGroup,
  form,
  allPageComponents,
  monitors,
  validateLimit,
}: ComponentGroupRowProps) {
  const watchGroup = form.watch(`groups.${groupIndex}`);
  const watchComponents = form.watch("components");
  const watchGroups = form.watch("groups");
  const [data, setData] = useState<PageComponent[]>(group.components);

  // Calculate taken monitor IDs (in main list or other groups)
  const takenMonitorIds = new Set([
    ...watchComponents.filter((c) => c.monitorId).map((c) => c.monitorId),
    ...watchGroups
      .filter((g) => g.id !== group.id)
      .flatMap((g) =>
        g.components.filter((c) => c.monitorId).map((c) => c.monitorId),
      ),
  ]);

  // FIXME: order is not being updated in the form
  const onValueChange = useCallback(
    (newComponents: PageComponent[]) => {
      setData(newComponents);
      // Update the form with the new component order
      const existingComponents =
        form.getValues(`groups.${groupIndex}.components`) ?? [];
      form.setValue(
        `groups.${groupIndex}.components`,
        newComponents.map((c, index) => {
          const existingComponent = existingComponents.find(
            (ec) => ec.id === c.id,
          );
          return {
            id: c.id,
            monitorId: c.monitorId,
            order: index,
            name: existingComponent?.name ?? c.name,
            description: existingComponent?.description ?? "",
            type: c.type,
            public: existingComponent?.public ?? c.public ?? false,
          };
        }),
      );
    },
    [form, groupIndex],
  );

  useEffect(() => {
    setData(
      getSortedComponents(allPageComponents, watchGroup.components, monitors),
    );
  }, [watchGroup.components, allPageComponents, monitors]);

  const getItemValue = useCallback((item: PageComponent) => item.id, []);

  const handleDeleteComponent = useCallback(
    (componentId: number) => {
      const existingComponents =
        form.getValues(`groups.${groupIndex}.components`) ?? [];
      form.setValue(
        `groups.${groupIndex}.components`,
        existingComponents.filter((c) => c.id !== componentId),
      );
      setData((prev) => prev.filter((item) => item.id !== componentId));
    },
    [form, groupIndex],
  );

  const renderOverlay = useCallback(
    ({ value }: { value: UniqueIdentifier }) => {
      const component = data.find((item) => item.id === value);
      if (!component) return null;

      return (
        <ComponentRow
          component={component}
          form={form}
          onDelete={handleDeleteComponent}
        />
      );
    },
    [data, form, handleDeleteComponent],
  );

  return (
    <ComponentEditorGroup value={group.id}>
      <ComponentEditorGroupHeader>
        <ComponentEditorHandle />
        <ComponentEditorCell>
          <FormField
            key={`${group.id}-name-${groupIndex}`}
            control={form.control}
            name={`groups.${groupIndex}.name` as const}
            render={({ field }) => (
              <ComponentEditorField>
                <FormLabelHidden>Group name</FormLabelHidden>
                <FormControl>
                  <ComponentEditorInput placeholder="Group name" {...field} />
                </FormControl>
                <FormMessage />
              </ComponentEditorField>
            )}
          />
        </ComponentEditorCell>
        <FormField
          key={`${group.id}-components-${groupIndex}`}
          control={form.control}
          name={`groups.${groupIndex}.components` as const}
          render={({ field }) => (
            <ComponentEditorField layout="column">
              <FormLabelHidden>Components</FormLabelHidden>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <ComponentEditorAddButton>
                    Add component
                  </ComponentEditorAddButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      onClick={() => {
                        if (!validateLimit()) return;
                        const current =
                          form.getValues(`groups.${groupIndex}.components`) ??
                          [];
                        form.setValue(`groups.${groupIndex}.components`, [
                          ...current,
                          {
                            id: Date.now(),
                            monitorId: null,
                            order: current.length,
                            name: "",
                            description: "",
                            type: "static" as const,
                            public: false,
                          },
                        ]);
                      }}
                    >
                      <Icon icon={Unlinked} tone="muted" />
                      Add static component
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <ComponentEditorSubTrigger>
                        <Icon icon={Linked} tone="muted" />
                        Add monitor component
                      </ComponentEditorSubTrigger>
                      <ComponentEditorSubContent>
                        <Command>
                          <ComponentEditorSearch placeholder="Search monitors..." />
                          <CommandList>
                            <CommandEmpty>No monitors found.</CommandEmpty>
                            <CommandGroup>
                              {monitors.map((monitor) => {
                                const current = field.value ?? [];
                                const isTaken = takenMonitorIds.has(monitor.id);
                                const isSelected = current.some(
                                  (c) => c.monitorId === monitor.id,
                                );
                                return (
                                  <CommandItem
                                    value={monitor.name}
                                    key={monitor.id}
                                    disabled={isTaken || isSelected}
                                    onSelect={() => {
                                      const live =
                                        form.getValues(
                                          `groups.${groupIndex}.components`,
                                        ) ?? [];
                                      if (isSelected) {
                                        form.setValue(
                                          `groups.${groupIndex}.components`,
                                          live.filter(
                                            (c) => c.monitorId !== monitor.id,
                                          ),
                                        );
                                      } else {
                                        if (!validateLimit()) return;
                                        form.setValue(
                                          `groups.${groupIndex}.components`,
                                          [
                                            ...live,
                                            {
                                              id: Date.now(),
                                              monitorId: monitor.id,
                                              order: live.length,
                                              name: monitor.name,
                                              description: monitor.description,
                                              type: "monitor" as const,
                                              public: false,
                                            },
                                          ],
                                        );
                                      }
                                    }}
                                  >
                                    {monitor.name}
                                    <FormComboboxCheck selected={isSelected} />
                                  </CommandItem>
                                );
                              })}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </ComponentEditorSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuItem disabled>
                      <Icon icon={Plug} tone="muted" />
                      Add third-party component
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <FormMessage />
            </ComponentEditorField>
          )}
        />
        <FormField
          key={`${group.id}-defaultOpen-${groupIndex}`}
          control={form.control}
          name={`groups.${groupIndex}.defaultOpen` as const}
          render={({ field }) => (
            <ComponentEditorField layout="inline">
              <FormControl>
                <ComponentEditorCheckbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
              <ComponentEditorCheckboxLabel>
                Open by default
              </ComponentEditorCheckboxLabel>
            </ComponentEditorField>
          )}
        />
        <ComponentEditorCell kind="actions-end">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <ComponentEditorDeleteButton
                aria-label="Delete group"
                // NOTE: delete directly if no components are in the group
                {...(data.length === 0
                  ? { onClick: () => onDeleteGroup(group.id) }
                  : {})}
              />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <DeleteDialogTitle
                  kind="group"
                  name={group.name}
                  form={form}
                  fieldNamePrefix={`groups.${groupIndex}`}
                />
                <AlertDialogDescription>
                  Once saved, this will delete all components in the group,
                  unlink them from attached status reports and maintenances, and
                  unsubscribe subscribers who only follow specific components if
                  every component they follow is removed in this save.
                  Subscribers to the entire page remain subscribed.
                </AlertDialogDescription>
                <ComponentAttachments
                  statusReports={Array.from(
                    new Map(
                      group.components
                        .flatMap((c) => c.statusReports ?? [])
                        .map((sr) => [sr.id, sr]),
                    ).values(),
                  )}
                  maintenances={Array.from(
                    new Map(
                      group.components
                        .flatMap((c) => c.maintenances ?? [])
                        .map((m) => [m.id, m]),
                    ).values(),
                  )}
                />
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <ComponentEditorRemoveAction
                  onClick={() => onDeleteGroup(group.id)}
                />
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </ComponentEditorCell>
      </ComponentEditorGroupHeader>
      <ComponentEditorGroupBody>
        <Sortable
          value={data}
          onValueChange={onValueChange}
          getItemValue={getItemValue}
          orientation="vertical"
        >
          {data.length ? (
            <ComponentEditorList>
              {data.map((item, _index) => {
                const groupComponents =
                  form.getValues(`groups.${groupIndex}.components`) ?? [];
                const componentIndex = groupComponents.findIndex(
                  (c) => c.id === item.id,
                );
                return (
                  <ComponentRow
                    key={`${item.id}-component`}
                    component={item}
                    form={form}
                    onDelete={handleDeleteComponent}
                    fieldNamePrefix={
                      componentIndex >= 0
                        ? `groups.${groupIndex}.components.${componentIndex}`
                        : undefined
                    }
                  />
                );
              })}
              <SortableOverlay>{renderOverlay}</SortableOverlay>
            </ComponentEditorList>
          ) : (
            <EmptyStateContainer>
              <EmptyStateTitle>No components selected</EmptyStateTitle>
            </EmptyStateContainer>
          )}
        </Sortable>
      </ComponentEditorGroupBody>
    </ComponentEditorGroup>
  );
}

function ComponentAttachments({
  statusReports,
  maintenances,
}: {
  statusReports: Array<{ id: number; title: string }>;
  maintenances: Array<{ id: number; title: string }>;
}) {
  if (statusReports.length === 0 && maintenances.length === 0) {
    return null;
  }

  const allItems = [
    ...statusReports.map((report) => ({
      id: `report-${report.id}`,
      title: report.title,
      type: "report" as const,
    })),
    ...maintenances.map((maintenance) => ({
      id: `maintenance-${maintenance.id}`,
      title: maintenance.title,
      type: "maintenance" as const,
    })),
  ];

  const displayLimit = 3;
  const displayedItems = allItems.slice(0, displayLimit);
  const remainingCount = allItems.length - displayLimit;

  return (
    <ComponentEditorAttachments>
      {displayedItems.map((item) => (
        <Text as="li" key={item.id}>
          {item.title} <Text tone="muted">({item.type})</Text>
        </Text>
      ))}
      {remainingCount > 0 && (
        <Text as="li" tone="muted">
          + {remainingCount} more
        </Text>
      )}
    </ComponentEditorAttachments>
  );
}
