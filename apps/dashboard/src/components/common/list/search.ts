// The muted search above a list it filters; the caller adds its height and font.
// The fill does not change on focus: it would match the selected row under it.
// 16px on touch so iOS does not zoom.
export const searchFieldClassName =
  "bg-muted placeholder:text-muted-foreground dark:bg-muted/50 min-w-0 rounded-md px-2 text-base outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";
