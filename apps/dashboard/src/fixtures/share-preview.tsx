import { Stack } from "@openstatus/ui/components/custom/stack";

import {
  SharePreview,
  SharePreviewImage,
  SharePreviewLoading,
  ShareOptionHint,
  SharePreviewMessage,
  ShareSizeGlyph,
} from "@/components/content/share/share-preview";

// a flat stand-in for the rendered PNG, in each of the sizes
const image = (width: number, height: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#0a0a0a"/><rect x="56" y="56" width="${width - 112}" height="118" rx="14" fill="#171717"/><rect x="56" y="${height - 300}" width="${width - 112}" height="200" fill="#20c45f"/></svg>`,
  )}`;

const SIZES = [
  { label: "Landscape", width: 1200, height: 630 },
  { label: "Square", width: 1080, height: 1080 },
  { label: "Portrait", width: 1080, height: 1350 },
];

export function SharePreviewFixture() {
  return (
    <Stack gap="4">
      {SIZES.map(({ label, width, height }) => (
        <SharePreview key={label}>
          <SharePreviewImage
            src={image(width, height)}
            alt={label}
            width={width}
            height={height}
          />
        </SharePreview>
      ))}
      <SharePreview long>
        <SharePreviewImage
          src={image(1200, 2284)}
          alt="Full length"
          width={1200}
          height={2284}
        />
      </SharePreview>
      <SharePreview>
        <SharePreviewImage
          src={image(1200, 630)}
          alt="Being redrawn"
          width={1200}
          height={630}
          aria-busy
        />
      </SharePreview>
      <SharePreview>
        <SharePreviewLoading width={1080} height={1350} />
      </SharePreview>
      <SharePreview>
        <SharePreviewMessage>
          The image could not be drawn. Try again in a moment.
        </SharePreviewMessage>
      </SharePreview>
      <Stack direction="row" gap="3" align="center">
        {[...SIZES, { label: "Full length", width: 1200, height: 1800 }].map(
          ({ label, width, height }) => (
            // the wrapper a tooltip hangs off, around what a tab would show
            <ShareOptionHint key={label}>
              <ShareSizeGlyph width={width} height={height} />
            </ShareOptionHint>
          ),
        )}
      </Stack>
    </Stack>
  );
}
