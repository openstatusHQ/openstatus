"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { System, Dark, Add, Light, Close } from "@openstatus/icons";
import { THEME_KEYS, type ThemeKey } from "@openstatus/theme-store";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@openstatus/ui/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useDebounce } from "@openstatus/ui/hooks/use-debounce";
import { useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import { useTheme } from "next-themes";
import { useEffect, useTransition } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCardItem,
  FormRoot,
  SelectTriggerFull,
} from "@/components/content/form/layout";
import { ThemePickerPopover } from "@/components/forms/status-page/theme-picker";
import { useTRPC } from "@/lib/trpc/client";

const SLUG_UNIQUE_ERROR_MESSAGE =
  "This slug is already taken. Please choose another one.";

// Keep in sync with `slugSchema` in
// `packages/db/src/schema/pages/validation.ts`. We can't import that on the
// client because `@openstatus/db` is server-only. Slugs are stored lowercase
// (subdomains are case-insensitive), so we restrict input client-side too.
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const SLUG_PATTERN_MESSAGE =
  "Only use digits (0-9), hyphen (-) or lowercase characters (a-z).";

const FORCE_THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Light },
  { value: "dark", label: "Dark", icon: Dark },
  { value: "system", label: "System", icon: System },
] as const;

const schema = z.object({
  slug: z.string().min(3).regex(SLUG_PATTERN, SLUG_PATTERN_MESSAGE),
  theme: z.enum(THEME_KEYS as [ThemeKey, ...ThemeKey[]]),
  forceTheme: z.enum(["light", "dark", "system"]),
  components: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Component name is required"),
      }),
    )
    .optional(),
});

export type FormValues = z.infer<typeof schema>;

export function CreatePageForm({
  defaultValues,
  onSubmit,
  onValuesChange,
  showComponents = false,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: FormValues) => Promise<void>;
  /** Mirror live form values to a parent that needs them (e.g. a preview). */
  onValuesChange?: (values: FormValues) => void;
  showComponents?: boolean;
}) {
  const trpc = useTRPC();
  const { theme: dashboardTheme, setTheme: setDashboardTheme } = useTheme();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      slug: "",
      theme: "default-rounded",
      forceTheme:
        dashboardTheme === "dark" || dashboardTheme === "light"
          ? dashboardTheme
          : "system",
      components: showComponents ? [{ name: "Website" }] : undefined,
      ...defaultValues,
    },
  });
  const [isPending, startTransition] = useTransition();
  const watchSlug = form.watch("slug");
  const debouncedSlug = useDebounce(watchSlug, 500);
  const { data: isUnique } = useQuery(
    trpc.page.getSlugUniqueness.queryOptions(
      { slug: debouncedSlug },
      { enabled: debouncedSlug.length > 0 },
    ),
  );

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "components",
  });

  useEffect(() => {
    if (isUnique === false) {
      form.setError("slug", { message: SLUG_UNIQUE_ERROR_MESSAGE });
    } else {
      form.clearErrors("slug");
    }
  }, [isUnique, form]);

  useEffect(() => {
    if (!onValuesChange) return;
    onValuesChange(form.getValues());
    const sub = form.watch((values) => {
      onValuesChange(values as FormValues);
    });
    return () => sub.unsubscribe();
  }, [form, onValuesChange]);

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        if (isUnique === false) {
          toast.error(SLUG_UNIQUE_ERROR_MESSAGE);
          form.setError("slug", { message: SLUG_UNIQUE_ERROR_MESSAGE });
          return;
        }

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

  return (
    <Form {...form}>
      <FormRoot
        onSubmit={form.handleSubmit(submitAction)}
        layout="none"
        {...props}
      >
        <Stack gap="4">
          <FormField
            control={form.control}
            name="slug"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Slug</FormLabel>
                <InputGroup>
                  <FormControl>
                    <InputGroupInput placeholder="status" {...field} />
                  </FormControl>
                  <InputGroupAddon align="inline-end">
                    .openstatus.dev
                  </InputGroupAddon>
                </InputGroup>
                <FormMessage />
                <FormDescription>
                  Choose a unique subdomain for your status page (minimum 3
                  characters).
                </FormDescription>
              </FormItem>
            )}
          />
          <Grid cols={{ base: "1", md: "2" }} gap="4">
            <FormField
              control={form.control}
              name="theme"
              render={({ field }) => (
                <FormCardItem shrink>
                  <FormLabel>Style</FormLabel>
                  <ThemePickerPopover
                    value={field.value}
                    onChange={field.onChange}
                  />
                  <FormMessage />
                </FormCardItem>
              )}
            />
            <FormField
              control={form.control}
              name="forceTheme"
              render={({ field }) => (
                <FormCardItem shrink>
                  <FormLabel>Mode</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      // Mirror to the dashboard so the user previews exactly
                      // what they'll publish. The whole shell flips with them.
                      setDashboardTheme(v);
                    }}
                  >
                    <FormControl>
                      <SelectTriggerFull>
                        <SelectValue placeholder="Mode" />
                      </SelectTriggerFull>
                    </FormControl>
                    <SelectContent>
                      {FORCE_THEME_OPTIONS.map(
                        ({ value, label, icon: Glyph }) => (
                          <SelectItem key={value} value={value}>
                            <Stack direction="row" align="center" gap="2">
                              <Icon icon={Glyph} />
                              <Text>{label}</Text>
                            </Stack>
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormCardItem>
              )}
            />
          </Grid>
          {showComponents && (
            <Stack gap="3">
              <FormLabel>Components</FormLabel>
              <FormDescription>
                Add the services your users care about. You can attach monitors
                later.
              </FormDescription>
              <Stack gap="2">
                {fields.map((field, index) => (
                  <FormField
                    key={field.id}
                    control={form.control}
                    name={`components.${index}.name`}
                    render={({ field }) => (
                      <FormItem>
                        <Stack direction="row" align="center" gap="2">
                          <FormControl>
                            <Input
                              placeholder="e.g. API, Dashboard"
                              {...field}
                            />
                          </FormControl>
                          {fields.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label="Remove component"
                              onClick={() => remove(index)}
                            >
                              <Close />
                            </Button>
                          )}
                        </Stack>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ))}
              </Stack>
              {fields.length < 3 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ name: "" })}
                >
                  <Add />
                  Add another
                </Button>
              )}
            </Stack>
          )}
        </Stack>
      </FormRoot>
    </Form>
  );
}
