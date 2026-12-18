import {
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { cn } from "@openstatus/ui/lib/utils";

import { RowCheck, RowMeta } from "@/components/common/list/row";

const MONO = "font-commit-mono tracking-tight";

const CONTENT_WIDTH = {
  trigger: "w-(--radix-dropdown-menu-trigger-width) min-w-56",
  fixed: "w-52",
} as const;

/** The dropdown of a sidebar button: as wide as its `trigger`, or a `fixed` 208px. */
export function NavMenuContent({
  className,
  width = "trigger",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent> & {
  width?: keyof typeof CONTENT_WIDTH;
}) {
  return (
    <DropdownMenuContent
      sideOffset={sideOffset}
      className={cn(CONTENT_WIDTH[width], className)}
      {...props}
    />
  );
}

export function NavMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuLabel>) {
  return (
    <DropdownMenuLabel
      className={cn("text-muted-foreground text-xs", className)}
      {...props}
    />
  );
}

/** An avatar and identity on top of the menu. */
export function NavMenuHeader({
  children,
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuLabel>) {
  return (
    <DropdownMenuLabel className={cn("p-0 font-normal", className)} {...props}>
      <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
        {children}
      </div>
    </DropdownMenuLabel>
  );
}

export { RowCheck as NavMenuCheck };

/** A row's slug: a third at most, since the name is what you pick by. */
export function NavMenuMeta({
  className,
  ...props
}: React.ComponentProps<typeof RowMeta>) {
  return <RowMeta className={cn("max-w-1/3", className)} {...props} />;
}

export function NavMenuItem({
  className,
  mono,
  ...props
}: React.ComponentProps<typeof DropdownMenuItem> & {
  /** The nav typeface, for an item outside a `NavMenuGroup`. */
  mono?: boolean;
}) {
  return (
    <DropdownMenuItem className={cn(mono && MONO, className)} {...props} />
  );
}

export function NavMenuGroup({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuGroup>) {
  return <DropdownMenuGroup className={cn(MONO, className)} {...props} />;
}

/** Stock sub trigger does not size or mute its leading icon; items do. */
export function NavMenuSubTrigger({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuSubTrigger>) {
  return (
    <DropdownMenuSubTrigger
      className={cn(
        "[&_svg:not([class*='text-'])]:text-muted-foreground gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

export function NavMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuSubContent>) {
  return <DropdownMenuSubContent className={cn(MONO, className)} {...props} />;
}
