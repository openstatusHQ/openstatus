"use client";

import {
  Check,
  Copy,
  Dark,
  Download,
  Image as ImageIcon,
  Light,
} from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Dialog,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useState } from "react";
import { toast } from "sonner";

import {
  DialogShell,
  DialogShellHeader,
  DialogShellSection,
} from "@/components/content/dialog-shell";
import {
  SharePreview,
  SharePreviewImage,
  SharePreviewLoading,
  ShareOptionHint,
  SharePreviewMessage,
  ShareSizeGlyph,
} from "@/components/content/share/share-preview";
import { downloadBlob, fetchSharePng } from "@/lib/share/download";
import {
  SHARE_FULL,
  SHARE_SIZES,
  SHARE_THEMES,
  type ShareLookSize,
  type ShareSize,
  type ShareTheme,
} from "@/lib/share/options";

const THEME_LABEL = {
  light: "Light",
  dark: "Dark",
} satisfies Record<ShareTheme, string>;

const THEME_ICON = {
  light: Light,
  dark: Dark,
} satisfies Record<ShareTheme, typeof Light>;

const SIZES = Object.keys(SHARE_SIZES) as ShareSize[];

// A full-length image is as wide as the landscape; its height is the route's
// to decide, so until it is drawn the shape here is a stand-in.
const FULL = {
  label: "Full length",
  width: SHARE_SIZES.landscape.width,
  height: SHARE_SIZES.landscape.width * 1.5,
};
const sizeBox = (size: ShareLookSize) =>
  size === SHARE_FULL ? FULL : SHARE_SIZES[size];

export type ShareImage = {
  /** names the file and, with more than one image, the choice */
  value: string;
  label: string;
  /** the image route with what the page shows as its query: `shareUrl(...)` */
  url: string;
  /** also offered at full length, with every row: its route sets `plotHeight` */
  full?: boolean;
};

type Props = {
  /** what the image is of, for its alt text and file name */
  name: string;
  images: [ShareImage, ...ShareImage[]];
  /** the image picked on open; the first without it */
  defaultValue?: string;
  /** what the images differ by, naming their switch */
  choice?: string;
};

export function ShareImageDialog(props: Props) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <ImageIcon />
          Share
        </Button>
      </DialogTrigger>
      {/* the title says all there is to say: no description to point at */}
      <DialogShell
        scroll
        width="3xl"
        aria-describedby={undefined}
        // the dialog takes the focus itself: on the first option, the focus
        // would open that option's tooltip before anything was pointed at
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) {
            event.currentTarget.focus();
          }
        }}
      >
        {/* mounted with the dialog: the options reset, and nothing is drawn while it is closed */}
        <ShareImageBody {...props} />
      </DialogShell>
    </Dialog>
  );
}

function ShareImageBody({
  name,
  images,
  defaultValue,
  choice = "Chart",
}: Props) {
  const { resolvedTheme } = useTheme();
  // a default that is not on offer falls back to the first image
  const [selected, setSelected] = useState(
    () => (images.find((i) => i.value === defaultValue) ?? images[0]).value,
  );
  const image = images.find((i) => i.value === selected) ?? images[0];
  const [theme, setTheme] = useState<ShareTheme>(
    resolvedTheme === "light" ? "light" : "dark",
  );
  const [picked, setSize] = useState<ShareLookSize>("landscape");
  const sizes: ShareLookSize[] = image.full ? [...SIZES, SHARE_FULL] : SIZES;
  // an image without a full length falls back to the default size
  const size = sizes.includes(picked) ? picked : "landscape";
  const [isCopied, setCopied] = useState(false);

  const url = `${image.url}&${new URLSearchParams({
    theme,
    size,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  })}`;
  // fetched once per set of options: the preview, the copy and the download
  // are the same response, and both buttons act inside the click
  const {
    data: shown,
    isPending,
    isPlaceholderData,
    isError,
  } = useQuery({
    queryKey: ["share-image", url],
    queryFn: ({ signal }) => fetchSharePng(url, signal),
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
    // the last picture stays up, dimmed, while the next one is drawn
    placeholderData: keepPreviousData,
  });
  // only the picture of the options on screen is copied or saved
  const png = isPlaceholderData ? undefined : shown;
  const long = size === SHARE_FULL;
  const box = sizeBox(size);

  async function copy() {
    if (!png) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": png.blob }),
      ]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success("Image copied to clipboard");
    } catch {
      toast.error("Could not copy the image", {
        description: "Download it instead.",
      });
    }
  }

  function download() {
    if (!png) return;
    downloadBlob(
      png.blob,
      `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${image.value}.png`,
    );
  }

  return (
    <>
      <DialogShellHeader>
        <Stack direction="row" align="baseline" gap="3">
          <DialogTitle>Share as image</DialogTitle>
          <Text tone="muted" font="mono" size="xs" tabular>
            {/* a full-length image is as tall as its rows take: known once drawn */}
            {long
              ? png
                ? `${png.width}×${png.height}`
                : `${box.width}×…`
              : `${box.width}×${box.height}`}
          </Text>
        </Stack>
      </DialogShellHeader>
      <SharePreview long={long && !isError}>
        {isError ? (
          <SharePreviewMessage>
            The image could not be drawn. Try again in a moment.
          </SharePreviewMessage>
        ) : shown ? (
          <SharePreviewImage
            src={shown.src}
            alt={`${image.label} of ${name}`}
            width={shown.width}
            height={shown.height}
            aria-busy={isPlaceholderData}
          />
        ) : isPending ? (
          <SharePreviewLoading width={box.width} height={box.height} />
        ) : null}
      </SharePreview>
      <DialogShellSection edge="divided">
        <Stack direction="row" align="center" gap="2" wrap>
          {images.length > 1 ? (
            <Option label={choice} value={selected} onValueChange={setSelected}>
              {images.map(({ value, label }) => (
                <OptionTab
                  key={value}
                  value={value}
                  hint={`${choice}: ${label}`}
                >
                  {label}
                </OptionTab>
              ))}
            </Option>
          ) : null}
          <Option label="Theme" value={theme} onValueChange={setTheme}>
            {SHARE_THEMES.map((value) => {
              const Glyph = THEME_ICON[value];
              return (
                <OptionTab
                  key={value}
                  value={value}
                  label={THEME_LABEL[value]}
                  hint={`${THEME_LABEL[value]} theme`}
                >
                  <Glyph />
                </OptionTab>
              );
            })}
          </Option>
          <Option label="Size" value={size} onValueChange={setSize}>
            {sizes.map((value) => {
              const { label, width, height } = sizeBox(value);
              return (
                <OptionTab
                  key={value}
                  value={value}
                  label={label}
                  hint={
                    value === SHARE_FULL
                      ? `${label}: as tall as every row takes`
                      : `${label}, ${width}×${height}`
                  }
                >
                  <ShareSizeGlyph width={width} height={height} />
                </OptionTab>
              );
            })}
          </Option>
          <Stack direction="row" gap="2" push>
            <Button
              variant="outline"
              disabled={!png}
              onClick={copy}
              data-track="share_image_copied"
              data-image={image.value}
            >
              {isCopied ? <Check /> : <Copy />}
              Copy
            </Button>
            <Button
              disabled={!png}
              onClick={download}
              data-track="share_image_downloaded"
              data-image={image.value}
            >
              <Download />
              Download
            </Button>
          </Stack>
        </Stack>
      </DialogShellSection>
    </>
  );
}

/** A few options, all in view and one click each: the app's tab list without panels. */
function Option<T extends string>({
  label,
  value,
  onValueChange,
  children,
}: {
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  children: React.ReactNode;
}) {
  return (
    <Tabs
      value={value}
      // safe because every trigger's value comes from the list `value` is typed from
      onValueChange={(next) => onValueChange(next as T)}
    >
      <TabsList aria-label={label}>{children}</TabsList>
    </Tabs>
  );
}

/** One option. `hint` says on hover what it is; `label` names one that shows only an icon. */
function OptionTab({
  value,
  label,
  hint,
  children,
}: {
  value: string;
  label?: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <ShareOptionHint>
          <TabsTrigger value={value} aria-label={label}>
            {children}
          </TabsTrigger>
        </ShareOptionHint>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
