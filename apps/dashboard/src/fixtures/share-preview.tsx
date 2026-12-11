import { Stack } from "@openstatus/ui/components/custom/stack";

import {
  SharePreview,
  SharePreviewImage,
  SharePreviewLoading,
  SharePreviewMessage,
} from "@/components/content/share/share-preview";

// a flat stand-in for the rendered PNG, in each of the three sizes
const image = (width: number, height: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#0a0a0a"/><rect x="56" y="56" width="${width - 112}" height="118" rx="14" fill="#171717"/><rect x="56" y="${height - 300}" width="${width - 112}" height="200" fill="#20c45f"/></svg>`,
  )}`;

export function SharePreviewFixture() {
  return (
    <Stack gap="4">
      <SharePreview>
        <SharePreviewImage
          src={image(1200, 630)}
          alt="Landscape"
          width={1200}
          height={630}
        />
      </SharePreview>
      <SharePreview>
        <SharePreviewImage
          src={image(1080, 1080)}
          alt="Square"
          width={1080}
          height={1080}
        />
      </SharePreview>
      <SharePreview>
        <SharePreviewImage
          src={image(1080, 1350)}
          alt="Portrait"
          width={1080}
          height={1350}
        />
      </SharePreview>
      <SharePreview>
        <SharePreviewLoading />
      </SharePreview>
      <SharePreview>
        <SharePreviewMessage>
          The image could not be drawn. Try again in a moment.
        </SharePreviewMessage>
      </SharePreview>
    </Stack>
  );
}
