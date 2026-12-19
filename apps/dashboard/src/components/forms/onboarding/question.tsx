"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Check,
  More,
  Blog,
  Search as SearchIcon,
  AI,
  Team,
} from "@openstatus/icons";
import {
  BlueskyIcon,
  GitHubIcon,
  LinkedInIcon,
  XIcon,
  YouTubeIcon,
} from "@openstatus/icons/brand";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Note } from "@/components/common/note/note";
import {
  ChoiceChip,
  ChoiceChips,
} from "@/components/content/form/choice-chips";
import { FormRoot } from "@/components/content/form/layout";
import { errorMessage } from "@/lib/trpc/error";

const sources = [
  { id: "search-engine", title: "Search engine", icon: SearchIcon },
  { id: "github", title: "GitHub", icon: GitHubIcon },
  { id: "linkedin", title: "LinkedIn", icon: LinkedInIcon },
  { id: "bluesky", title: "Bluesky", icon: BlueskyIcon },
  { id: "twitter", title: "X / Twitter", icon: XIcon },
  { id: "ai-chat", title: "AI chat", icon: AI },
  { id: "recommendation", title: "Friend / colleague", icon: Team },
  { id: "youtube", title: "YouTube", icon: YouTubeIcon },
  { id: "blog", title: "Blog / article", icon: Blog },
  { id: "other", title: "Other", icon: More },
] as const;

const schema = z.object({
  source: z.string().min(1, "Please select an option"),
  other: z.string().optional(),
});

export type FormValues = z.infer<typeof schema>;

export function QuestionForm({
  onSubmit,
  defaultValues,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      source: "",
      other: "",
    },
  });
  const watchSource = form.watch("source");

  function handleSubmit(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Submitting...",
          success: () => "Submitted",
          error: (error) => errorMessage(error, "Failed to submit"),
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  if (!isPending && form.formState.isSubmitSuccessful) {
    return (
      <Note color="success">
        <Check />
        Thank you for your feedback!
      </Note>
    );
  }

  return (
    <Form {...form}>
      <FormRoot
        onSubmit={form.handleSubmit(handleSubmit)}
        layout="none"
        {...props}
      >
        <Stack gap="3">
          <FormField
            control={form.control}
            name="source"
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <ChoiceChips
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    {sources.map((item) => (
                      <ChoiceChip
                        key={item.id}
                        value={item.id}
                        selected={field.value === item.id}
                        icon={item.icon}
                      >
                        {item.title}
                      </ChoiceChip>
                    ))}
                  </ChoiceChips>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Stack direction="row" align="center" gap="2">
            {watchSource === "other" && (
              <FormField
                control={form.control}
                name="other"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input placeholder="Please specify..." {...field} />
                    </FormControl>
                  </FormItem>
                )}
              />
            )}
            <Button
              size="sm"
              type="submit"
              disabled={isPending || !watchSource}
              variant="default"
            >
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </Stack>
        </Stack>
      </FormRoot>
    </Form>
  );
}
