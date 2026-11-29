import {
  StatusPageMain,
  StatusPageShell,
} from "@openstatus/ui/components/blocks/status-page-shell";
import { cn } from "@openstatus/ui/lib/utils";

import { EmbedShell } from "./embed-shell";
import { Section } from "./section";

const EMBED_SHELL = "group-data-[embed=true]/embed:min-h-0";
const EMBED_MAIN =
  "group-data-[embed=true]/embed:mx-0 group-data-[embed=true]/embed:max-w-none";

export function PageShell({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageShell>) {
  return <StatusPageShell className={cn(EMBED_SHELL, className)} {...props} />;
}

export function PageMain({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageMain>) {
  return <StatusPageMain className={cn(EMBED_MAIN, className)} {...props} />;
}

export function AuthShell({
  className,
  ...props
}: React.ComponentProps<typeof EmbedShell>) {
  return (
    <EmbedShell
      className={cn("flex min-h-screen flex-col gap-4", EMBED_SHELL, className)}
      {...props}
    />
  );
}

export function AuthMain({
  className,
  ...props
}: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="auth-main"
      className={cn(
        "mx-auto flex w-full max-w-2xl flex-1 flex-col px-3 py-2",
        EMBED_MAIN,
        className,
      )}
      {...props}
    />
  );
}

export function AuthCard({
  className,
  ...props
}: React.ComponentProps<typeof Section>) {
  return (
    <Section
      data-slot="auth-card"
      className={cn(
        "bg-card m-auto w-full max-w-lg rounded-lg border p-4",
        className,
      )}
      {...props}
    />
  );
}

export function AuthNotice({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-notice"
      className={cn(
        "m-auto flex flex-col items-center justify-center gap-4 p-4 text-center",
        className,
      )}
      {...props}
    />
  );
}

export function PageToolbar({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page-toolbar"
      className={cn(
        "flex w-full flex-row items-center justify-between gap-2 py-0.5",
        className,
      )}
      {...props}
    />
  );
}
