export function TableCellFavicon({ src, alt }: { src: string; alt: string }) {
  return (
    <img
      data-slot="table-cell-favicon"
      src={src}
      alt={alt}
      className="bg-muted h-4 w-4 rounded border"
    />
  );
}
