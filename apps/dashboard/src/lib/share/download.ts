/** A drawn share image: the PNG, and the same bytes as a URL an `<img>` can show. */
export type SharePng = {
  blob: Blob;
  src: string;
  /** the pixels it was drawn at: a full-length image decides its own height */
  width: number;
  height: number;
};

/**
 * Fetches a share image once. The preview, the copy and the download all use
 * this one response, so they are the same picture and the buttons need no
 * request of their own after the click.
 */
export async function fetchSharePng(
  url: string,
  signal?: AbortSignal,
): Promise<SharePng> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`share image ${res.status}`);
  const blob = await res.blob();
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  bitmap.close();
  return { blob, src, width, height };
}

/** Saves `blob` as a file: the browser only does that for a clicked link. */
export function downloadBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.click();
  // after the click was handled: some browsers start the download later
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
