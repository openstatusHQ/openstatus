import { cn } from "../../../lib/utils";

/** The row under the docs header: sidebar and main column. */
export function DocsBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="docs-body"
      className={cn("flex flex-1 gap-8 px-3 py-3", className)}
      {...props}
    />
  );
}

export function DocsMain({
  className,
  ...props
}: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="docs-main"
      className={cn("min-w-0 flex-1", className)}
      {...props}
    />
  );
}

/** The reading column of a docs page: sub-nav, article, footer. */
export function DocsColumn({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="docs-column"
      className={cn("min-w-0 flex-1 space-y-8", className)}
      {...props}
    />
  );
}

export function DocsPageFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="docs-page-footer"
      className={cn("space-y-4", className)}
      {...props}
    />
  );
}

export function DocsPageMeta({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="docs-page-meta"
      className={cn(
        "text-muted-foreground flex flex-row flex-wrap justify-between gap-x-4 gap-y-2 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function DocsEditLink({
  className,
  ...props
}: React.ComponentProps<"a">) {
  return (
    <a
      data-slot="docs-edit-link"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "ease hover:text-foreground transition-colors duration-150 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}
