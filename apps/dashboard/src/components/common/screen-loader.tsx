import { OpenStatusLoadingIcon } from "@openstatus/icons/brand";

/** The brand mark pulsing in the middle of the viewport: a route-level loader. */
export function ScreenLoader() {
  return (
    <div
      data-slot="screen-loader"
      className="flex min-h-svh w-full items-center justify-center"
    >
      <OpenStatusLoadingIcon className="text-foreground size-12" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
