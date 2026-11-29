import Image from "next/image";
import type React from "react";

import { CONTENT_IMAGE_SIZES } from "../../content/image-sizes";
import { cn } from "../../lib/utils";

/** The article column: every content route wraps its body in one. */
export function Prose({
  as: Tag = "section",
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & {
  as?: "section" | "div" | "article";
}) {
  return (
    <Tag
      data-slot="prose"
      className={cn("prose dark:prose-invert max-w-none", className)}
      {...props}
    />
  );
}

/** The 16:9 `image:` hero of a post, letterboxed rather than cropped. */
export function ProseHeroImage({ src, alt }: { src: string; alt: string }) {
  return (
    <div
      data-slot="prose-hero-image"
      className="border-border relative aspect-video w-full overflow-hidden border"
    >
      <Image
        src={src}
        alt={alt}
        fill
        sizes={CONTENT_IMAGE_SIZES}
        loading="eager"
        fetchPriority="high"
        className="object-contain"
      />
    </div>
  );
}
