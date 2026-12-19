"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AudioLines, Inbox, Loading, Mic } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
} from "@openstatus/ui/components/ui/form";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { useIsMobile } from "@openstatus/ui/hooks/use-mobile";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormRoot } from "@/components/content/form/layout";
import { FormLabelHidden } from "@/components/content/form/parts";
import {
  FeedbackAction,
  FeedbackActionIcon,
  FeedbackContent,
  FeedbackKbd,
  FeedbackSuccess,
  FeedbackTextarea,
  FeedbackTrigger,
} from "@/components/content/nav/feedback-popover";
import { useTRPC } from "@/lib/trpc/client";

const schema = z.object({
  message: z.string().trim().min(1),
});

export function NavFeedback() {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      message: "",
    },
  });
  const trpc = useTRPC();
  const feedbackMutation = useMutation(trpc.feedback.submit.mutationOptions());
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("SpeechRecognition" in window || "webkitSpeechRecognition" in window) {
      console.log("speech recognition API supported");
    } else {
      console.log("speech recognition API not supported");
    }

    const SpeechRecognitionCtor =
      // oxlint-disable-next-line typescript/no-explicit-any
      (window as any).webkitSpeechRecognition ||
      // oxlint-disable-next-line typescript/no-explicit-any
      (window as any).SpeechRecognition;

    // Browser not supported
    if (!SpeechRecognitionCtor) return;

    const recognition: SpeechRecognition = new SpeechRecognitionCtor();
    recognition.lang = "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0].transcript)
        .join(" ");
      form.setValue(
        "message",
        `${form.getValues("message") ?? ""}${transcript} `,
      );
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
  }, [form]);

  const toggleListening = () => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    if (isListening) {
      recognition.stop();
    } else {
      try {
        recognition.start();
        setIsListening(true);
      } catch {
        // recognition already started, ignore
      }
    }
  };

  const onSubmit = useCallback(
    async (values: z.infer<typeof schema>) => {
      const promise = feedbackMutation.mutateAsync({
        ...values,
        source: "widget",
        path: window.location.pathname,
        isMobile,
      });
      toast.promise(promise, {
        loading: "Sending feedback...",
        success: "Feedback sent",
        error: "Failed to send feedback",
      });
      await promise;
    },
    [feedbackMutation, isMobile],
  );

  useEffect(() => {
    if (!open && feedbackMutation.isSuccess) {
      // NOTE: the popover takes 300ms to close, so we need to wait for that
      setTimeout(() => feedbackMutation.reset(), 300);
    }
  }, [open, feedbackMutation]);

  useEffect(() => {
    const down = async (e: KeyboardEvent) => {
      if (open && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
        await form.handleSubmit(onSubmit)();
      }

      const target = e.target as HTMLElement;
      const isTyping =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable;

      if (isTyping) return;

      if (!open) {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "f") {
          e.preventDefault();
          setOpen(true);
        }
        return;
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [open, form, onSubmit]);

  useEffect(() => {
    if (!open) {
      form.reset();
    }
  }, [open, form]);

  if (isMobile) {
    return null;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FeedbackTrigger>
          Feedback <FeedbackKbd>F</FeedbackKbd>
        </FeedbackTrigger>
      </PopoverTrigger>
      <FeedbackContent align="end">
        {feedbackMutation.isSuccess ? (
          <FeedbackSuccess>
            <Icon icon={Inbox} />
            <Text as="p" align="center" weight="medium">
              Thanks for sharing!
            </Text>
            <Text as="p" align="center" tone="muted" size="sm">
              We&apos;ll get in touch if there&apos;s a follow-up.
            </Text>
          </FeedbackSuccess>
        ) : (
          <Form {...form}>
            <FormRoot layout="none" onSubmit={form.handleSubmit(onSubmit)}>
              <FormField
                control={form.control}
                name="message"
                render={({ field }) => (
                  <FormItem>
                    <FormLabelHidden>Feedback</FormLabelHidden>
                    <FormControl>
                      <FeedbackTextarea
                        placeholder="Ideas, bugs, or anything else..."
                        rows={4}
                        {...field}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              {recognitionRef.current && (
                <FeedbackAction
                  type="button"
                  corner="left"
                  aria-label="Dictate"
                  aria-pressed={isListening}
                  onClick={toggleListening}
                >
                  {isListening ? (
                    <FeedbackActionIcon icon={AudioLines} motion="pulse" />
                  ) : (
                    <FeedbackActionIcon icon={Mic} />
                  )}
                </FeedbackAction>
              )}
              <FeedbackAction
                corner="right"
                type="submit"
                disabled={feedbackMutation.isPending}
              >
                {feedbackMutation.isPending ? (
                  <FeedbackActionIcon icon={Loading} motion="spin" />
                ) : (
                  <>
                    Send
                    <FeedbackKbd>⌘</FeedbackKbd>
                    <FeedbackKbd>↵</FeedbackKbd>
                  </>
                )}
              </FeedbackAction>
            </FormRoot>
          </Form>
        )}
      </FeedbackContent>
    </Popover>
  );
}
