"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Add, Delete } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import React, { useTransition } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  ColorSwatchInput,
  ColorSwatchItem,
} from "@/components/common/picker/color-swatch";
import { FormRoot } from "@/components/content/form/layout";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

const tagSchema = z.object({
  id: z.number().optional(),
  name: z.string().trim().min(1, "Name is required"),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Invalid color format"),
});

const schema = z.object({
  tags: z.array(tagSchema),
});

export type FormValues = z.infer<typeof schema>;

// FIXME: rename, its not monitor specfic, its all the tags
export function FormMonitorTag({
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const trpc = useTRPC();
  const { data: tags } = useQuery(trpc.monitorTag.list.queryOptions());

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      tags: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "tags",
  });

  const [isPending, startTransition] = useTransition();
  const { setIsDirty } = useFormSheetDirty();

  const formIsDirty = form.formState.isDirty;
  React.useEffect(() => {
    setIsDirty(formIsDirty);
  }, [formIsDirty, setIsDirty]);

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving tags...",
          success: "Tags saved successfully",
          error: (error) => errorMessage(error, "Failed to save tags"),
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  if (!tags) return null;

  return (
    <Form {...form}>
      <FormRoot
        onSubmit={(e) => {
          // NOTE: we use the form nested within another form, so we need to prevent the default behavior
          // and stop the propagation to avoid double submission
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit(submitAction)(e);
        }}
        {...props}
      >
        <Stack gap="4">
          <Stack direction="row" align="center" justify="between">
            <FormLabel>Tags</FormLabel>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => append({ name: "", color: "#00008B" })}
            >
              <Add />
              Add tag
            </Button>
          </Stack>

          {fields.map((field, index) => (
            <Stack key={field.id} direction="row" align="start" gap="4">
              <FormField
                control={form.control}
                name={`tags.${index}.color`}
                render={({ field }) => (
                  <ColorSwatchItem>
                    <FormControl>
                      <ColorSwatchInput {...field} />
                    </FormControl>
                    <FormMessage />
                  </ColorSwatchItem>
                )}
              />
              <FormField
                control={form.control}
                name={`tags.${index}.name`}
                render={({ field }) => (
                  <Stack grow>
                    <FormItem>
                      <FormControl>
                        <Input
                          placeholder="Tag name"
                          aria-label="Tag name"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  </Stack>
                )}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remove tag"
                onClick={() => remove(index)}
              >
                <Delete />
              </Button>
            </Stack>
          ))}
        </Stack>
      </FormRoot>
    </Form>
  );
}
