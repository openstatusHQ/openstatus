import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { cn } from "@openstatus/ui/lib/utils";

/** The fixed-height stage a share image is previewed on, whatever its aspect ratio. */
export function SharePreview({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="share-preview"
      className={cn(
        "bg-muted/50 relative flex h-96 items-center justify-center overflow-hidden rounded-md border p-4",
        className,
      )}
      {...props}
    />
  );
}

/** The image, scaled down to fit the stage. `width` and `height` are its real size. */
export function SharePreviewImage({
  className,
  alt,
  ...props
}: React.ComponentProps<"img"> & { alt: string }) {
  return (
    <img
      data-slot="share-preview-image"
      alt={alt}
      className={cn(
        "max-h-full w-auto max-w-full rounded-sm border object-contain shadow-sm",
        className,
      )}
      {...props}
    />
  );
}

/** Covers the stage while the image is drawn. */
export function SharePreviewLoading({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return (
    <Skeleton
      data-slot="share-preview-loading"
      className={cn("absolute inset-4", className)}
      {...props}
    />
  );
}

/** Stands in for the image when it could not be drawn. */
export function SharePreviewMessage({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="share-preview-message"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}
