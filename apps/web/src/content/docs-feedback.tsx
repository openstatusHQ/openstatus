"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Inbox } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
} from "@openstatus/ui/components/ui/form";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  FeedbackBar,
  FeedbackBarButton,
  FeedbackForm,
  FeedbackKbd,
  FeedbackLabel,
  FeedbackPopoverContent,
  FeedbackSubmit,
  FeedbackTextarea,
  FeedbackThanks,
} from "../components/content/docs/feedback";
import {
  NavListHeading,
  NavListSection,
} from "../components/content/site/nav-list";
import { toastAction } from "../lib/toast";

type Rating = "up" | "down";

const ratingKey = (path: string) => `docs-rating:${path}`;

const schema = z.object({
  message: z.string().trim().min(1).max(2000),
});

type FeedbackBody =
  | { kind: "rating"; path: string; rating: Rating; previous?: Rating }
  | { kind: "message"; path: string; message: string };

// never throws; returns whether the server accepted the submission
async function postFeedback(body: FeedbackBody): Promise<boolean> {
  try {
    const res = await fetch("/api/feedback/docs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function DocsFeedbackBar({ path }: { path: string }) {
  const [rating, setRating] = useState<Rating>();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { message: "" },
  });

  // rehydrate a prior vote so the chosen arrow stays highlighted across loads
  useEffect(() => {
    const stored = window.localStorage.getItem(ratingKey(path));
    if (stored === "up" || stored === "down") setRating(stored);
  }, [path]);

  // reset the popover contents shortly after it closes (300ms = close anim)
  useEffect(() => {
    if (!open && sent) {
      const t = setTimeout(() => {
        setSent(false);
        form.reset();
      }, 300);
      return () => clearTimeout(t);
    }
  }, [open, sent, form]);

  function rate(value: Rating) {
    // read the prior vote from localStorage (not state) so a click before the
    // hydration effect still reports the correct `previous` to the server
    const stored = window.localStorage.getItem(ratingKey(path));
    const previous = stored === "up" || stored === "down" ? stored : undefined;
    if (previous === value) return;
    setRating(value);
    window.localStorage.setItem(ratingKey(path), value);
    void postFeedback({ kind: "rating", path, rating: value, previous });
  }

  async function onSubmit(values: z.infer<typeof schema>) {
    const ok = await postFeedback({
      kind: "message",
      path,
      message: values.message,
    });
    if (ok) {
      setSent(true);
    } else {
      toastAction("error");
    }
  }

  return (
    <NavListSection>
      <NavListHeading>Was this helpful?</NavListHeading>
      <Popover open={open} onOpenChange={setOpen}>
        <FeedbackBar>
          <FeedbackBarButton
            aria-label="Yes, this page was helpful"
            tone="success"
            active={rating === "up"}
            onClick={() => rate("up")}
          >
            <Text tight aria-hidden="true">
              ▲
            </Text>
          </FeedbackBarButton>
          <FeedbackBarButton
            aria-label="No, this page was not helpful"
            tone="destructive"
            active={rating === "down"}
            onClick={() => rate("down")}
          >
            <Text tight aria-hidden="true">
              ▼
            </Text>
          </FeedbackBarButton>
          <PopoverTrigger asChild>
            <FeedbackBarButton tone="foreground" active={open} wide>
              Send feedback
            </FeedbackBarButton>
          </PopoverTrigger>
        </FeedbackBar>
        <FeedbackPopoverContent>
          {sent ? (
            <FeedbackThanks>
              <Icon icon={Inbox} />
              <Text as="p" size="sm" weight="medium" align="center">
                Thanks for sharing!
              </Text>
              <Text as="p" size="xs" tone="muted" align="center">
                We read every note.
              </Text>
            </FeedbackThanks>
          ) : (
            <Form {...form}>
              <FeedbackForm onSubmit={form.handleSubmit(onSubmit)}>
                <FormField
                  control={form.control}
                  name="message"
                  render={({ field }) => (
                    <FormItem>
                      <FeedbackLabel>Feedback</FeedbackLabel>
                      <FormControl>
                        <FeedbackTextarea
                          placeholder="Ideas, corrections, or anything missing..."
                          rows={4}
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                              e.preventDefault();
                              void form.handleSubmit(onSubmit)();
                            }
                          }}
                          {...field}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FeedbackSubmit loading={form.formState.isSubmitting}>
                  Send
                  <FeedbackKbd>⌘</FeedbackKbd>
                  <FeedbackKbd>↵</FeedbackKbd>
                </FeedbackSubmit>
              </FeedbackForm>
            </Form>
          )}
        </FeedbackPopoverContent>
      </Popover>
    </NavListSection>
  );
}

export function DocsFeedback() {
  const pathname = usePathname();
  // key by path so rating + popover state reset when navigating between docs
  return <DocsFeedbackBar key={pathname} path={pathname} />;
}
