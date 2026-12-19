"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@openstatus/ui/components/ui/command";
import {
  Form,
  FormControl,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { useMutation, useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useEffect, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { SearchField } from "@/components/common/inline/search-field";
import { Link } from "@/components/common/link/link";
import { TagList, TagMark } from "@/components/common/tag/tag";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import { TagCommandList } from "@/components/content/form/monitor";
import {
  FormComboboxCheck,
  FormComboboxContent,
  FormComboboxTrigger,
} from "@/components/content/form/parts";
import { FormSheetMonitorTag } from "@/components/forms/monitor-tag/sheet";
import { useTRPC } from "@/lib/trpc/client";

const schema = z.object({
  tags: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      color: z.string(),
    }),
  ),
});

type FormValues = z.infer<typeof schema>;

export function FormTags({
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const trpc = useTRPC();
  const { data: tags, refetch } = useQuery(trpc.monitorTag.list.queryOptions());
  const syncTagsMutation = useMutation(
    trpc.monitorTag.syncTags.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      tags: [],
    },
  });
  const [isPending, startTransition] = useTransition();

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: "Saved",
          error: (error) =>
            isTRPCClientError(error) ? error.message : "Failed to save",
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  useEffect(() => {
    // if tags name/color changed, update the form
    if (!tags) {
      form.setValue("tags", []);
    } else {
      const formTags = form.getValues("tags");
      form.setValue(
        "tags",
        tags
          ?.filter((tag) => formTags.map((t) => t.id).includes(tag.id))
          .map((tag) => ({
            id: tag.id,
            name: tag.name,
            color: tag.color,
          })) ?? [],
      );
    }
  }, [tags, form]);

  if (!tags) return null;

  return (
    <Form {...form}>
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        id="monitor-tags-form"
        {...props}
      >
        <FormCard id="tags">
          <FormCardHeader>
            <FormCardTitle>Tags</FormCardTitle>
            <FormCardDescription>
              Add tags to categorize and organize your monitor.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="tags"
              render={({ field }) => (
                <FormCardItem layout="column" span="sm:2">
                  <FormLabel>Tags</FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <FormComboboxTrigger empty={!field.value?.length}>
                          {field.value.length ? (
                            <TagList tags={field.value} overflow="count" />
                          ) : (
                            <Text tone="muted">No tags selected</Text>
                          )}
                        </FormComboboxTrigger>
                      </FormControl>
                    </PopoverTrigger>
                    <FormComboboxContent>
                      <Command>
                        <SearchField
                          variant="list"
                          placeholder="Search tags..."
                        />
                        <TagCommandList>
                          <CommandEmpty>No tag found.</CommandEmpty>
                          <CommandGroup>
                            {tags?.map((tag) => (
                              <CommandItem
                                value={tag.name}
                                key={tag.id}
                                onSelect={() => {
                                  if (
                                    field.value
                                      .map((tag) => tag.id)
                                      ?.includes(tag.id)
                                  ) {
                                    form.setValue(
                                      "tags",
                                      field.value.filter(
                                        (value) => value.id !== tag.id,
                                      ),
                                    );
                                  } else {
                                    form.setValue("tags", [
                                      ...(field.value ?? []),
                                      {
                                        id: tag.id,
                                        name: tag.name,
                                        color: tag.color,
                                      },
                                    ]);
                                  }
                                }}
                              >
                                <TagMark color={tag.color} />
                                {tag.name}
                                <FormComboboxCheck
                                  selected={field.value
                                    ?.map((tag) => tag.id)
                                    ?.includes(tag.id)}
                                />
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </TagCommandList>
                      </Command>
                    </FormComboboxContent>
                  </Popover>
                  <FormMessage />
                </FormCardItem>
              )}
            />
            <Stack direction="row" align="end">
              <FormSheetMonitorTag
                onSubmit={async (values) => {
                  await syncTagsMutation.mutateAsync(values.tags);
                }}
                defaultValues={{
                  tags: tags.map((tag) => ({
                    id: tag.id,
                    name: tag.name,
                    color: tag.color,
                  })),
                }}
              >
                <Button variant="outline">Edit tags</Button>
              </FormSheetMonitorTag>
            </Stack>
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/changelog/monitor-tags"
                rel="noreferrer"
                target="_blank"
              >
                tags
              </Link>{" "}
              and how to use them.
            </FormCardFooterInfo>
            <Button
              size="sm"
              type="submit"
              form="monitor-tags-form"
              disabled={isPending}
            >
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
