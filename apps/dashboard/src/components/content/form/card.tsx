import {
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@openstatus/ui/components/ui/card";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import { Card, cardStripClassName } from "@/components/common/card/card";

// py-0; scroll-mt keeps `#anchor` deep-links clear of the sticky header +
// tabs below md, and off the card's top edge above.
const formCardVariants = cva(
  "group relative w-full scroll-mt-24 gap-4 overflow-hidden py-0 md:scroll-mt-6",
  {
    variants: {
      variant: {
        default: "",
        destructive: "border-destructive",
        info: "border-info",
      },
      /** `false` keeps the card's height in a column that scrolls. */
      shrink: { false: "shrink-0" },
    },
    defaultVariants: { variant: "default" },
  },
);

// NOTE: Add a formcardprovider to share the variant prop

export function FormCard({
  children,
  className,
  variant,
  shrink,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof formCardVariants>) {
  return (
    <Card
      className={cn(formCardVariants({ variant, shrink }), className)}
      {...props}
    >
      {children}
    </Card>
  );
}

const formCardHeaderVariants = cva(
  "px-3 pt-4 group-has-data-[slot=card-upgrade]:pointer-events-none group-has-data-[slot=card-upgrade]:opacity-50 sm:px-4 [.border-b]:pb-4",
  {
    variants: {
      /** A heading inside a `FormCardContent`, which already has the padding. */
      nested: { true: "col-span-full px-0 pt-0 pb-0 sm:px-0" },
    },
  },
);

export function FormCardHeader({
  children,
  className,
  nested,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof formCardHeaderVariants>) {
  return (
    <CardHeader
      className={cn(formCardHeaderVariants({ nested }), className)}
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

const formCardContentVariants = cva(
  [
    "px-3 group-has-data-[slot=card-upgrade]:pointer-events-none group-has-data-[slot=card-upgrade]:opacity-50 sm:px-4",
    "has-data-[slot=card-content-upgrade]:pointer-events-none has-data-[slot=card-content-upgrade]:opacity-50",
    "data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
  ],
  {
    variants: {
      grid: {
        "1": "grid gap-4",
        "2": "grid gap-4 sm:grid-cols-2",
        "3": "grid gap-4 sm:grid-cols-3",
        "fixed-4": "grid grid-cols-4 gap-4",
      },
      /** Take the card's remaining height. */
      grow: { true: "flex-1" },
      /** Closes a card that has no footer. */
      last: { true: "pb-4" },
      /** The content is a `#hash` target of its own. */
      anchor: { true: "scroll-mt-24 md:scroll-mt-6" },
    },
  },
);

export function FormCardContent({
  children,
  className,
  grid,
  disabled,
  last,
  anchor,
  grow,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof formCardContentVariants> & { disabled?: boolean }) {
  return (
    <CardContent
      data-disabled={disabled}
      className={cn(
        formCardContentVariants({ grid, grow, last, anchor }),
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
  // the stock footer adds 24px above when it has a top border
  cn(cardStripClassName, "gap-2 [.border-t]:pt-2.5 [&>:last-child]:ml-auto"),
  {
    variants: {
      variant: {
        default: "",
        destructive: "border-destructive bg-destructive/5",
        info: "border-info bg-info/5",
      },
      /** `start` keeps a lone child on the left instead of pushing it right. */
      justify: { start: "[&>:last-child]:ml-0", end: "justify-end" },
      wrap: { true: "flex-wrap" },
    },
    defaultVariants: { variant: "default" },
  },
);

export function FormCardFooter({
  children,
  className,
  variant,
  justify,
  wrap,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof formCardFooterVariants>) {
  return (
    <CardFooter
      data-variant={variant ?? "default"}
      className={cn(
        formCardFooterVariants({ variant, justify, wrap }),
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
