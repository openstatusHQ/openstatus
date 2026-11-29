import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@openstatus/ui/components/ui/card";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

// py-0; scroll-mt keeps `#anchor` deep-links clear of the sticky header + tabs.
const formCardVariants = cva(
  "group relative w-full scroll-mt-28 gap-4 overflow-hidden py-0 shadow-none",
  {
    variants: {
      variant: {
        default: "",
        destructive: "border-destructive",
        info: "border-info",
      },
      defaultVariants: {
        variant: "default",
      },
    },
  },
);

// NOTE: Add a formcardprovider to share the variant prop

export function FormCard({
  children,
  className,
  variant,
  shrink,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof formCardVariants> & {
    /** `false` keeps the card's height in a column that scrolls. */
    shrink?: false;
  }) {
  return (
    <Card
      className={cn(
        formCardVariants({ variant }),
        shrink === false && "shrink-0",
        className,
      )}
      {...props}
    >
      {children}
    </Card>
  );
}

export function FormCardHeader({
  children,
  className,
  nested,
  ...props
}: React.ComponentProps<"div"> & {
  /** A heading inside a `FormCardContent`, which already has the padding. */
  nested?: boolean;
}) {
  return (
    <CardHeader
      className={cn(
        "px-4 pt-4 group-has-data-[slot=card-upgrade]:pointer-events-none group-has-data-[slot=card-upgrade]:opacity-50 [.border-b]:pb-4",
        nested && "col-span-full px-0 pt-0 pb-0",
        className,
      )}
      {...props}
    >
      {children}
    </CardHeader>
  );
}

export function FormCardTitle({ children }: { children: React.ReactNode }) {
  return <CardTitle>{children}</CardTitle>;
}

export function FormCardDescription({
  children,
}: {
  children: React.ReactNode;
}) {
  return <CardDescription>{children}</CardDescription>;
}

const CONTENT_GRID = {
  "1": "grid gap-4",
  "2": "grid gap-4 sm:grid-cols-2",
  "3": "grid gap-4 sm:grid-cols-3",
  "fixed-4": "grid grid-cols-4 gap-4",
} as const;

export function FormCardContent({
  children,
  className,
  grid,
  disabled,
  last,
  anchor,
  grow,
  ...props
}: React.ComponentProps<"div"> & {
  grid?: keyof typeof CONTENT_GRID;
  /** Take the card's remaining height. */
  grow?: boolean;
  disabled?: boolean;
  /** Closes a card that has no footer. */
  last?: boolean;
  /** The content is a `#hash` target of its own. */
  anchor?: boolean;
}) {
  return (
    <CardContent
      className={cn(
        "px-4 group-has-data-[slot=card-upgrade]:pointer-events-none group-has-data-[slot=card-upgrade]:opacity-50",
        "has-data-[slot=card-content-upgrade]:pointer-events-none has-data-[slot=card-content-upgrade]:opacity-50",
        grid && CONTENT_GRID[grid],
        disabled && "pointer-events-none opacity-50",
        last && "pb-4",
        anchor && "scroll-mt-28",
        grow && "flex-1",
        className,
      )}
      {...props}
    >
      {children}
    </CardContent>
  );
}

export function FormCardSeparator({
  ...props
}: React.ComponentProps<typeof Separator>) {
  return <Separator {...props} />;
}

const formCardFooterVariants = cva(
  "flex items-center gap-2 border-t px-4 pb-4 [.border-t]:pt-4 [&>:last-child]:ml-auto",
  {
    variants: {
      variant: {
        default: "",
        destructive: "border-destructive bg-destructive/5",
        info: "border-info bg-info/5",
      },
      defaultVariants: {
        variant: "default",
      },
    },
  },
);

export function FormCardFooter({
  children,
  className,
  variant,
  justify,
  wrap,
  align,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof formCardFooterVariants> & {
    justify?: "start" | "end";
    wrap?: boolean;
    /** `start` keeps a lone child on the left instead of pushing it right. */
    align?: "start";
  }) {
  return (
    <CardFooter
      className={cn(
        formCardFooterVariants({ variant }),
        justify === "start" && "[&>:last-child]:ml-0",
        justify === "end" && "justify-end",
        wrap && "flex-wrap",
        align === "start" && "[&>:last-child]:ml-0",
        className,
      )}
      {...props}
    >
      {children}
    </CardFooter>
  );
}

export function FormCardFooterInfo({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer-info"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function FormCardGroup({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-group"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function FormCardUpgrade({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-upgrade"
      className={cn("hidden", className)}
      {...props}
    >
      {children}
    </div>
  );
}

// NOTE; this is for a very specific case where we don't want to disable the whole content
// and instead disable specpfic card content (e.g. for add-ons)
export function FormCardContentUpgrade({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content-upgrade"
      className={cn("hidden", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function FormCardEmpty({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-empty"
      className={cn(
        "bg-background pointer-events-none absolute inset-0 z-10 opacity-70 blur",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
