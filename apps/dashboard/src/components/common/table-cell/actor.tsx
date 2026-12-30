import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@openstatus/ui/components/ui/avatar";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { cn } from "@openstatus/ui/lib/utils";
import { cva } from "class-variance-authority";

type Glyph = React.ComponentType<{ className?: string }>;

/** Who did it in an audit row: a user avatar or an integration tile, then the name. */
export function TableCellActor({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="table-cell-actor"
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  );
}

/** Tile for an actor that is not a user (API key, Slack, system). */
export function TableCellActorIcon({ icon: Icon }: { icon: Glyph }) {
  return (
    <div className="bg-muted-foreground/10 flex size-6 items-center justify-center rounded-md">
      <Icon className="text-muted-foreground size-4" />
    </div>
  );
}

export function TableCellActorAvatar({
  src,
  fallback,
}: {
  src: string;
  fallback?: string;
}) {
  return (
    <Avatar className="size-6 rounded-md">
      <AvatarImage src={src} />
      <AvatarFallback className="rounded-lg uppercase">
        {fallback}
      </AvatarFallback>
    </Avatar>
  );
}

export function TableCellActorName({
  muted,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  /** The plain label of an integration instead of a user's name. */
  muted?: boolean;
}) {
  return (
    <span
      data-slot="table-cell-actor-name"
      className={cn(
        muted
          ? "text-muted-foreground"
          : "font-commit-mono truncate text-xs tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

/** Channel marker next to a user who acted through an integration. */
export function TableCellActorVia({
  icon: Icon,
  label,
}: {
  icon: Glyph;
  label: string;
}) {
  return (
    <span
      className="text-muted-foreground flex shrink-0"
      title={`via ${label}`}
      aria-label={`via ${label}`}
    >
      <Icon className="size-3.5" />
    </span>
  );
}

const actionVariants = cva("font-mono text-xs", {
  variants: {
    verb: {
      create: "bg-success/10 text-success border-success/20",
      update: "bg-info/10 text-info border-info/20",
      delete: "bg-destructive/10 text-destructive border-destructive/20",
      other: "bg-muted/10 text-muted-foreground border-muted/20",
    },
  },
  defaultVariants: { verb: "other" },
});

const verbs = ["create", "update", "delete"] as const;

/** An audit action (`monitor.create`), tinted by its verb. */
export function TableCellAction({ value }: { value: string }) {
  const verb = verbs.find((v) => value.endsWith(`.${v}`));
  return (
    <Badge variant="outline" className={actionVariants({ verb })}>
      {value}
    </Badge>
  );
}
