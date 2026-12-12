import { cn } from "@openstatus/ui/lib/utils";

/**
 * The fixed-height stage a share image is previewed on, edge to edge in its
 * dialog, whatever the image's aspect ratio. `long` is for an image read row by
 * row instead of judged at a glance: it keeps a readable width and the stage
 * scrolls.
 */
export function SharePreview({
  className,
  long = false,
  ...props
}: React.ComponentProps<"div"> & { long?: boolean }) {
  return (
    <div
      data-slot="share-preview"
      data-long={long}
      // a scroller with no control in it is out of the keyboard's reach otherwise
      tabIndex={long ? 0 : undefined}
      className={cn(
        "bg-muted/50 relative flex h-72 items-center justify-center overflow-hidden border-t p-4 sm:h-104 sm:p-6",
        "data-[long=true]:items-start data-[long=true]:overflow-y-auto",
        "focus-visible:ring-ring/50 outline-none focus-visible:ring-3 focus-visible:ring-inset",
        className,
      )}
      {...props}
    />
  );
}

const fit =
  "max-h-full max-w-full rounded-sm in-data-[long=true]:max-h-none in-data-[long=true]:w-full in-data-[long=true]:max-w-xl";

/**
 * The image, scaled down to fit the stage. `width` and `height` are its real
 * size. `aria-busy` dims it while the next one is drawn.
 */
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
        fit,
        "h-auto w-auto object-contain shadow-sm outline-1 -outline-offset-1 outline-black/10 transition-opacity duration-150 ease-out aria-busy:opacity-50 motion-reduce:transition-none dark:outline-white/10",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Holds the image's place while it is drawn. An empty picture of the image's
 * size, so the browser fits it into the stage by the same rules as the image
 * and the two never differ in shape, however narrow the stage.
 */
export function SharePreviewLoading({
  className,
  width,
  height,
  ...props
}: React.ComponentProps<"svg"> & { width: number; height: number }) {
  return (
    <svg
      data-slot="share-preview-loading"
      aria-hidden
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn(fit, "bg-accent h-auto w-auto animate-pulse", className)}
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
      role="alert"
      className={cn(
        "text-muted-foreground self-center text-center text-sm text-pretty",
        className,
      )}
      {...props}
    />
  );
}

/** The aspect of an image size as a small outlined shape, for a control that has no room for its name. */
export function ShareSizeGlyph({
  className,
  width,
  height,
  ...props
}: React.ComponentProps<"span"> & { width: number; height: number }) {
  const longest = Math.max(width, height);
  return (
    <span
      data-slot="share-size-glyph"
      aria-hidden
      className={cn(
        "inline-block shrink-0 rounded-xs border border-current",
        className,
      )}
      style={{
        width: Math.round((width / longest) * 14),
        height: Math.round((height / longest) * 14),
      }}
      {...props}
    />
  );
}

/**
 * Wraps one tab of an option switch so a tooltip can hang off it. The tooltip
 * and the tab both publish `data-state`, so they cannot be the same element.
 */
export function ShareOptionHint({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="share-option-hint"
      className={cn("inline-flex h-full flex-1", className)}
      {...props}
    />
  );
}
