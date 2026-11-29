import type { IconType } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  DialogContent,
  DialogHeader,
} from "@openstatus/ui/components/ui/dialog";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { cn } from "@openstatus/ui/lib/utils";

/** A narrow dialog for a single question. */
export function DialogContentCompact({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return <DialogContent className={cn("sm:max-w-md", className)} {...props} />;
}

/** A dialog's free-text answer, a few lines tall. */
export function DialogTextarea({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return <Textarea className={cn("min-h-28", className)} {...props} />;
}

/**
 * A wide, unpadded dialog whose parts bring their own padding, so a table can
 * run edge to edge and scroll inside the 85vh cap.
 */
export function DialogShell({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent
      className={cn(
        "flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 outline-none sm:max-w-4xl",
        className,
      )}
      {...props}
    />
  );
}

export function DialogShellHeader({
  className,
  ...props
}: React.ComponentProps<typeof DialogHeader>) {
  return <DialogHeader className={cn("p-6 pb-4", className)} {...props} />;
}

const SECTION_EDGE = {
  divided: "border-t px-6 py-4",
  last: "px-6 pb-6",
} as const;

/** A padded block under the header: `divided` by a rule, or the `last` one in the dialog. */
export function DialogShellSection({
  className,
  edge,
  ...props
}: React.ComponentProps<"div"> & { edge: keyof typeof SECTION_EDGE }) {
  return (
    <div
      data-slot="dialog-shell-section"
      className={cn(SECTION_EDGE[edge], className)}
      {...props}
    />
  );
}

/** A `TabsContent`-sized code sample: monospace block with an action in its corner. */
export function DialogCodeBlock({
  className,
  ...props
}: React.ComponentProps<"pre">) {
  return (
    <pre
      data-slot="dialog-code-block"
      className={cn("bg-muted relative rounded border p-2 text-xs", className)}
      {...props}
    />
  );
}

/** Small outline button in the block's top-right corner, e.g. copy. */
export function DialogCodeBlockAction({
  icon: Glyph,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children"> & {
  icon: IconType;
}) {
  return (
    <Button
      variant="outline"
      size="icon"
      className={cn("absolute top-2 right-2 size-7 p-1", className)}
      {...props}
    >
      <Glyph className="size-3" />
    </Button>
  );
}
