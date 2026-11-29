import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";

/** The centered column of a login, consent or "start again" page inside `AuthLayout`. */
export function AuthPanel({
  className,
  align,
  ...props
}: React.ComponentProps<"div"> & { align?: "center" }) {
  return (
    <div
      data-slot="auth-panel"
      className={cn(
        "my-16 grid w-full max-w-lg gap-6",
        align === "center" && "text-center",
        className,
      )}
      {...props}
    />
  );
}

export function AuthPanelHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-panel-header"
      className={cn("flex flex-col gap-1 text-center", className)}
      {...props}
    />
  );
}

export function AuthPanelTitle({
  className,
  ...props
}: React.ComponentProps<"h1">) {
  return (
    <h1
      data-slot="auth-panel-title"
      className={cn("font-cal text-3xl tracking-tight", className)}
      {...props}
    />
  );
}

export function AuthPanelDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="auth-panel-description"
      className={cn(
        "font-commit-mono text-muted-foreground text-sm text-pretty",
        className,
      )}
      {...props}
    />
  );
}

const contentVariants = cva("grid p-4", {
  variants: { gap: { "3": "gap-3", "4": "gap-4" } },
  defaultVariants: { gap: "4" },
});

export function AuthPanelContent({
  className,
  gap,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof contentVariants>) {
  return (
    <div
      data-slot="auth-panel-content"
      className={cn(contentVariants({ gap }), className)}
      {...props}
    />
  );
}

export function AuthPanelForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
  return (
    <form
      data-slot="auth-panel-form"
      className={cn("grid w-full gap-2", className)}
      {...props}
    />
  );
}

const noteVariants = cva("mx-auto max-w-md px-8 text-center text-pretty", {
  variants: {
    tone: {
      muted: "text-muted-foreground text-xs",
      destructive: "text-destructive text-sm",
    },
  },
  defaultVariants: { tone: "muted" },
});

/** The narrow centered line above or below the content: legal copy, a sign-in error. */
export function AuthPanelNote({
  className,
  tone,
  ...props
}: React.ComponentProps<"p"> & VariantProps<typeof noteVariants>) {
  return (
    <p
      data-slot="auth-panel-note"
      className={cn(noteVariants({ tone }), className)}
      {...props}
    />
  );
}

export function AuthPanelNoteLink({
  className,
  ...props
}: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      data-slot="auth-panel-note-link"
      className={cn(
        "hover:text-primary underline underline-offset-4 hover:no-underline",
        className,
      )}
      {...props}
    />
  );
}

/** A full-width button of the panel; `relative` anchors an `AuthPanelButtonBadge`. */
export function AuthPanelButton({
  className,
  muted,
  ...props
}: React.ComponentProps<typeof Button> & { muted?: boolean }) {
  return (
    <Button
      className={cn(
        "relative w-full",
        muted && "text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function AuthPanelButtonBadge({
  className,
  ...props
}: React.ComponentProps<typeof Badge>) {
  return (
    <Badge
      variant="outline"
      // inherits the button's text color so it reads on both variants
      className={cn(
        "absolute top-1/2 right-2 -translate-y-1/2 border-transparent bg-current/10 px-1.5 text-[10px] font-normal text-current opacity-80",
        className,
      )}
      {...props}
    />
  );
}

/** A rule with a word in the middle: "or". */
export function AuthPanelDivider({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-panel-divider"
      className={cn("flex items-center gap-3", className)}
      {...props}
    >
      <Separator className="flex-1" />
      <span className="text-muted-foreground text-xs">{children}</span>
      <Separator className="flex-1" />
    </div>
  );
}
