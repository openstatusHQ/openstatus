"use client";

import {
  Check,
  Close,
  ExternalLink,
  Loading,
  Warning,
} from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@openstatus/ui/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import { cn } from "@openstatus/ui/lib/utils";
import NextLink from "next/link";

import { Card } from "@/components/common/card/card";

export function InlineSnippet({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="inline-snippet"
      className={cn(
        "bg-muted inline-block rounded-md px-1 py-0.5 font-mono",
        className,
      )}
      {...props}
    />
  );
}

export function DomainStatusRow({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="domain-status-row"
      className={cn(
        "flex items-center gap-3 border border-transparent px-4",
        className,
      )}
      {...props}
    />
  );
}

const STATUS_GLYPH = {
  success: { icon: Check, disc: "bg-success" },
  warning: { icon: Warning, disc: "bg-warning" },
  destructive: { icon: Close, disc: "bg-destructive" },
} as const;

export function DomainStatusGlyph({
  state,
}: {
  state: keyof typeof STATUS_GLYPH | "loading";
}) {
  if (state === "loading") {
    return (
      <Loading
        className="text-muted-foreground size-6 animate-spin"
        stroke="currentColor"
      />
    );
  }
  const { icon: Glyph, disc } = STATUS_GLYPH[state];
  return (
    <div
      data-slot="domain-status-glyph"
      className={cn(
        "flex size-6 items-center justify-center rounded-full",
        disc,
      )}
    >
      <Glyph className="text-background size-3" />
    </div>
  );
}

export function DnsRecord({
  className,
  align = "center",
  ...props
}: React.ComponentProps<"div"> & { align?: "center" | "start" }) {
  return (
    <div
      data-slot="dns-record"
      className={cn(
        "bg-muted flex justify-start gap-10 rounded-md p-2",
        align === "start" ? "items-start" : "items-center",
        className,
      )}
      {...props}
    />
  );
}

export function DnsRecordField({
  label,
  children,
  breakAll,
  ...props
}: Omit<React.ComponentProps<"div">, "className"> & {
  label: string;
  /** For a value with no break opportunity, like a verification token. */
  breakAll?: boolean;
}) {
  return (
    <div data-slot="dns-record-field" {...props}>
      <p className="text-sm font-bold">{label}</p>
      <p className={cn("mt-2 font-mono text-sm", breakAll && "break-all")}>
        {children}
      </p>
    </div>
  );
}

export function TroubleshootingCard({
  title,
  description,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Collapsible>, "title" | "className"> & {
  title: React.ReactNode;
  description: React.ReactNode;
}) {
  return (
    <Collapsible data-slot="troubleshooting-card" {...props}>
      <CollapsibleTrigger className="w-full cursor-pointer rounded-lg">
        <Card className="gap-0 border-dashed py-0 text-left">
          <CardHeader className="px-4 py-3 select-none">
            <CardTitle className="text-sm">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CollapsibleContent
            onClick={(e) => e.stopPropagation()}
            className="cursor-auto"
          >
            <CardContent className="flex flex-col gap-4 px-4 pb-4">
              {children}
            </CardContent>
          </CollapsibleContent>
        </Card>
      </CollapsibleTrigger>
    </Collapsible>
  );
}

export function TroubleshootingList({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="troubleshooting-list"
      className={cn("flex list-disc flex-col gap-2 pl-5 text-sm", className)}
      {...props}
    />
  );
}

/** An outline button that opens an external tool in a new tab. */
export function DiagnosticLink({
  children,
  href,
  title,
}: {
  children: React.ReactNode;
  href: string;
  title?: string;
}) {
  return (
    <Button variant="outline" size="sm" asChild>
      <NextLink href={href} target="_blank" rel="noreferrer" title={title}>
        {children}
        <ExternalLink className="ml-1 h-3 w-3" />
      </NextLink>
    </Button>
  );
}
