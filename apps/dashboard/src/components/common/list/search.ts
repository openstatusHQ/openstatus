// A search field is a muted fill with no edge and no icon: above a list it
// filters (the nav peek, a filter popover) and in a table's filter bar.
// The caller adds its height, and its font where the rows below are mono.
// The fill does not change on focus: in a popover it would match the selected
// row under it. 16px on touch so iOS does not zoom.
export const searchFieldClassName =
  "bg-muted placeholder:text-muted-foreground dark:bg-muted/50 min-w-0 rounded-md px-2 text-base outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";
