"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { timeZoneShortName } from "@openstatus/utils";
import { isTRPCClientError } from "@trpc/client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { SearchField } from "@/components/common/inline/search-field";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  FormComboboxCheck,
  FormComboboxContent,
  FormComboboxTrigger,
} from "@/components/content/form/parts";
import {
  timeZoneSearchKeywords,
  timeZoneSearchScore,
} from "@/components/forms/status-page/timezone-search";

const schema = z.object({
  defaultTimezone: z.string().min(1),
});

type FormValues = z.infer<typeof schema>;

// "Asia/Tokyo (GMT+9)": the short name the public page appends to its
// timestamps (in English), so what is picked here is what readers will see.
function zoneLabel(timeZone: string) {
  const name = timeZoneShortName(timeZone);
  return name === timeZone ? timeZone : `${timeZone} (${name})`;
}

export function FormTimezone({
  defaultValues,
  onSubmit,
  locked,
}: {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  locked?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  // Built on first open, not on mount: the search keywords take ~100 ms.
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  const zones = useMemo(
    () =>
      opened
        ? // some engines list UTC themselves, others do not
          [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])].map(
            (zone) => ({
              zone,
              label: zoneLabel(zone),
              keywords: timeZoneSearchKeywords(zone),
            }),
          )
        : [],
    [opened],
  );
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? { defaultTimezone: "UTC" },
  });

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
    <Form {...form}>
      <FormRoot layout="none" onSubmit={form.handleSubmit(submitAction)}>
        <FormCard id="timezone">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>Time zone</FormCardTitle>
            <FormCardDescription>
              The time zone your status page shows its timestamps and daily bars
              in. Every visitor sees the same time.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent>
            <FormField
              control={form.control}
              name="defaultTimezone"
              render={({ field }) => (
                <FormCardItem layout="column">
                  <FormLabel>Time zone</FormLabel>
                  <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <FormComboboxTrigger
                          aria-expanded={open}
                          disabled={locked}
                          weight="normal"
                          width="md"
                        >
                          {zoneLabel(field.value)}
                        </FormComboboxTrigger>
                      </FormControl>
                    </PopoverTrigger>
                    <FormComboboxContent>
                      <Command filter={timeZoneSearchScore}>
                        <SearchField
                          variant="list"
                          placeholder="Search time zone..."
                        />
                        <CommandList>
                          <CommandEmpty>No time zone found.</CommandEmpty>
                          <CommandGroup>
                            {zones.map(({ zone, label, keywords }) => (
                              <CommandItem
                                key={zone}
                                value={zone}
                                keywords={keywords}
                                onSelect={() => {
                                  field.onChange(zone);
                                  setOpen(false);
                                }}
                              >
                                <FormComboboxCheck
                                  side="start"
                                  selected={zone === field.value}
                                />
                                {label}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </FormComboboxContent>
                  </Popover>
                  <FormDescription>
                    Days on the status bars start at midnight in this zone.
                  </FormDescription>
                  <FormMessage />
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>Defaults to UTC.</FormCardFooterInfo>
            {locked ? (
              <Button
                size="sm"
                data-track="paywall_viewed"
                data-limit="timezone"
                type="button"
                asChild
              >
                <Link href="/settings/billing?highlight=timezone#plans">
                  <Lock />
                  Upgrade
                </Link>
              </Button>
            ) : (
              <Button size="sm" type="submit" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            )}
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
