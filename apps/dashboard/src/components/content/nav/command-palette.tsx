import { Close, Search } from "@openstatus/icons";
import { CommandList } from "@openstatus/ui/components/ui/command";
import {
  DialogContent,
  DialogTitle,
} from "@openstatus/ui/components/ui/dialog";
import { cn } from "@openstatus/ui/lib/utils";
import { Command as CommandPrimitive } from "cmdk";

/** The palette's dialog: pinned near the top so the list grows downwards. */
export function CommandPaletteContent({
  title,
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogContent> & { title: string }) {
  return (
    <DialogContent
      className={cn(
        "top-[15%] translate-y-0 overflow-hidden p-0 lg:max-w-xl",
        className,
      )}
      {...props}
    >
      <DialogTitle className="sr-only">{title}</DialogTitle>
      {children}
    </DialogContent>
  );
}

/** Search icon, optional scope chip, then the input. */
export function CommandPaletteInputRow({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="command-palette-input-row"
      className={cn("flex items-center gap-2 border-b px-3", className)}
      cmdk-input-wrapper=""
      {...props}
    >
      <Search className="size-4 shrink-0 opacity-50" />
      {children}
    </div>
  );
}

/** Chip naming the page the palette is scoped to, with a clear button. */
export function CommandPaletteScope({
  children,
  onClear,
}: {
  children: React.ReactNode;
  onClear: () => void;
}) {
  return (
    <span
      data-slot="command-palette-scope"
      className="bg-muted text-muted-foreground inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-xs"
    >
      {children}
      <button
        type="button"
        aria-label="Clear scope"
        className="opacity-60 hover:opacity-100"
        onClick={onClear}
      >
        <Close className="size-3" />
      </button>
    </span>
  );
}

export function CommandPaletteInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <CommandPrimitive.Input
      data-slot="command-palette-input"
      className={cn(
        "placeholder:text-muted-foreground flex h-10 w-full bg-transparent py-3 text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Inline style: twMerge drops the ui default max-h when a class overrides it,
 * and a missed JIT class would leave the list unbounded.
 */
export function CommandPaletteList(
  props: Omit<React.ComponentProps<typeof CommandList>, "style">,
) {
  return <CommandList style={{ maxHeight: "min(400px, 65vh)" }} {...props} />;
}

/** A label over its description inside a `CommandItem`. */
export function CommandPaletteItemText({
  label,
  description,
}: {
  label: React.ReactNode;
  description: React.ReactNode;
}) {
  return (
    <div data-slot="command-palette-item-text" className="grid min-w-0">
      <span className="truncate">{label}</span>
      <span className="text-muted-foreground font-commit-mono truncate text-xs">
        {description}
      </span>
    </div>
  );
}
