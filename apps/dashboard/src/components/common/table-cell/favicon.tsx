/** Without a `src`, an empty box of the same size, so the text after it stays aligned. */
export function TableCellFavicon({ src, alt }: { src?: string; alt: string }) {
  if (!src) {
    return (
      <span
        data-slot="table-cell-favicon"
        aria-hidden
        className="bg-muted size-4 rounded border"
      />
    );
  }
  return (
    <img
      data-slot="table-cell-favicon"
      src={src}
      alt={alt}
      className="bg-muted h-4 w-4 rounded border"
    />
  );
}
