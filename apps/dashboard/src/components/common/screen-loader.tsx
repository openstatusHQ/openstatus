import { OpenStatusLoadingIcon } from "@openstatus/icons/brand";

/** The brand mark pulsing in the middle of the page: a route-level loader. */
export function ScreenLoader() {
  return (
    <div
      data-slot="screen-loader"
      // inside the shell card it fills the card; on its own, the viewport
      className="in-data-[slot=sidebar-inset]:min-h-app-below-header flex min-h-svh w-full flex-1 items-center justify-center md:in-data-[slot=sidebar-inset]:min-h-0"
    >
      <OpenStatusLoadingIcon className="text-foreground size-12" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
