import { Status } from "@openstatus/ui/components/blocks/status-layout";
import { Separator } from "@openstatus/ui/components/ui/separator";

import { cn } from "../../../lib/utils";

// No `data-slot` on these parts: `ComponentHighlighter` labels whatever slot is
// nearest the pointer, and it should only ever name a status block.

/** `Status` at the width of a real status page, centred in the content column. */
export function StatusExampleFrame({
  className,
  ...props
}: React.ComponentProps<typeof Status>) {
  return (
    <Status
      className={cn(
        "mx-auto max-w-[800px] px-2 py-2 sm:px-4 md:px-[125px]",
        className,
      )}
      {...props}
    />
  );
}

export function StatusExampleSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return <Separator className={cn("my-6", className)} {...props} />;
}

export function StatusExampleSection({
  className,
  title,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & { title: string }) {
  return (
    <div className={cn("space-y-4", className)} {...props}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </div>
  );
}
