import { Button } from "@openstatus/ui/components/ui/button";
import { DialogContent } from "@openstatus/ui/components/ui/dialog";
import { Input } from "@openstatus/ui/components/ui/input";
import { Label } from "@openstatus/ui/components/ui/label";
import { SelectTrigger } from "@openstatus/ui/components/ui/select";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { Toggle } from "@openstatus/ui/components/ui/toggle";
import { cn } from "@openstatus/ui/lib/utils";

/** The rendered side of a Writing / Preview tab pair. */
export function FormMarkdownPreview({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-markdown-preview"
      className={cn("grid gap-2", className)}
      {...props}
    >
      <Label>Preview</Label>
      <div className="prose prose-sm dark:prose-invert text-foreground rounded-md border px-3 py-2 text-sm">
        {children}
      </div>
    </div>
  );
}

/** Description text that an inline badge follows. */
export function FormDescriptionLead({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="form-description-lead"
      className={cn("mr-0.5", className)}
      {...props}
    />
  );
}

/** A text-like action inside a `FormCardFooterInfo` sentence. */
export function FormFooterAction({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "text-accent-foreground px-0 py-0 hover:bg-transparent dark:hover:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

/** An input for slugs and other machine names. */
export function InputMono({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return <Input className={cn("font-mono", className)} {...props} />;
}

/** A textarea for a value used verbatim (a token, a URL): keeps line breaks an input would drop. */
export function TextareaMono({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea className={cn("font-mono break-all", className)} {...props} />
  );
}

const SELECT_WIDTH = {
  auto: "",
  fixed: "w-[180px]",
} as const;

/** A small select trigger for enum values; `width="fixed"` lines triggers up in a list. */
export function SelectTriggerMono({
  className,
  width = "auto",
  ...props
}: React.ComponentProps<typeof SelectTrigger> & {
  width?: keyof typeof SELECT_WIDTH;
}) {
  return (
    <SelectTrigger
      size="sm"
      className={cn(SELECT_WIDTH[width], "font-mono", className)}
      {...props}
    />
  );
}

/**
 * The dialog content to reach for: capped to the viewport, it scrolls as a
 * whole when its content outgrows a small screen. Import it from
 * `common/overlay/dialog-content` outside a form.
 */
export function DialogContentScroll({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent
      className={cn("max-h-[80vh] overflow-y-auto", className)}
      {...props}
    />
  );
}

// the same part under the name form dialogs use
export { DialogContentScroll as FormDialogContent };

/** A toggle whose pressed state is filled: for a row of them read as a set (weekdays). */
export function ToggleSolid({
  className,
  ...props
}: React.ComponentProps<typeof Toggle>) {
  return (
    <Toggle
      variant="outline"
      size="sm"
      className={cn(
        // seven of them fit a phone sheet at 36px wide; the height is a full touch target
        "aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground pointer-coarse:h-11 pointer-coarse:min-w-9",
        className,
      )}
      {...props}
    />
  );
}
