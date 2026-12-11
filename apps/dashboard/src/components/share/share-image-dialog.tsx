"use client";

import { Check, Copy, Download, Image as ImageIcon } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useId, useState } from "react";
import { toast } from "sonner";

import {
  DialogShell,
  DialogShellHeader,
  DialogShellSection,
} from "@/components/content/dialog-shell";
import { SelectTriggerFull } from "@/components/content/form/layout";
import {
  SharePreview,
  SharePreviewImage,
  SharePreviewLoading,
  SharePreviewMessage,
} from "@/components/content/share/share-preview";
import { downloadBlob, fetchSharePng } from "@/lib/share/download";
import {
  SHARE_SIZES,
  SHARE_THEMES,
  type ShareSize,
  type ShareTheme,
} from "@/lib/share/options";

const THEME_LABEL = {
  light: "Light",
  dark: "Dark",
} satisfies Record<ShareTheme, string>;

const SIZES = Object.keys(SHARE_SIZES) as ShareSize[];

export type ShareImage = {
  /** names the file and, with more than one image, the choice */
  value: string;
  label: string;
  /** the image route with what the page shows as its query: `shareUrl(...)` */
  url: string;
};

type Props = {
  /** what the image is of, for its alt text and file name */
  name: string;
  /** one sentence under the title on what the image holds */
  description: string;
  images: [ShareImage, ...ShareImage[]];
  /** the image picked on open; the first without it */
  defaultValue?: string;
  /** what the images differ by, over their picker */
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
      <DialogShell scroll>
        <DialogShellHeader>
          <DialogTitle>Share as image</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogShellHeader>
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
  const [size, setSize] = useState<ShareSize>("landscape");
  const [isCopied, setCopied] = useState(false);

  const url = `${image.url}&${new URLSearchParams({
    theme,
    size,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  })}`;
  const { width, height } = SHARE_SIZES[size];
  // fetched once per set of options: the preview, the copy and the download
  // are the same response, and both buttons act inside the click
  const {
    data: png,
    isPending,
    isError,
  } = useQuery({
    queryKey: ["share-image", url],
    queryFn: ({ signal }) => fetchSharePng(url, signal),
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
  });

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
      <DialogShellSection edge="last">
        <Stack gap="4">
          <Grid cols={{ base: "1", sm: images.length > 1 ? "3" : "2" }} gap="3">
            {images.length > 1 ? (
              <Option
                label={choice}
                value={selected}
                onValueChange={setSelected}
              >
                {images.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </Option>
            ) : null}
            <Option label="Theme" value={theme} onValueChange={setTheme}>
              {SHARE_THEMES.map((value) => (
                <SelectItem key={value} value={value}>
                  {THEME_LABEL[value]}
                </SelectItem>
              ))}
            </Option>
            <Option label="Size" value={size} onValueChange={setSize}>
              {SIZES.map((value) => (
                <SelectItem key={value} value={value}>
                  {SHARE_SIZES[value].label}
                  <Text tone="muted" font="mono" size="xs">
                    {SHARE_SIZES[value].width}×{SHARE_SIZES[value].height}
                  </Text>
                </SelectItem>
              ))}
            </Option>
          </Grid>
          <SharePreview>
            {isError ? (
              <SharePreviewMessage>
                The image could not be drawn. Try again in a moment.
              </SharePreviewMessage>
            ) : png ? (
              <SharePreviewImage
                src={png.src}
                alt={`${image.label} of ${name}`}
                width={width}
                height={height}
              />
            ) : null}
            {isPending ? <SharePreviewLoading /> : null}
          </SharePreview>
        </Stack>
      </DialogShellSection>
      <DialogShellSection edge="divided">
        <Stack direction="row" gap="2" justify="end">
          <Button
            variant="outline"
            disabled={!png}
            onClick={copy}
            data-track="share_image_copied"
            data-image={image.value}
            data-theme={theme}
            data-size={size}
          >
            {isCopied ? <Check /> : <Copy />}
            Copy image
          </Button>
          <Button
            disabled={!png}
            onClick={download}
            data-track="share_image_downloaded"
            data-image={image.value}
            data-theme={theme}
            data-size={size}
          >
            <Download />
            Download
          </Button>
        </Stack>
      </DialogShellSection>
    </>
  );
}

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
  const id = useId();
  return (
    <Stack gap="2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value}
        // safe because every item's value comes from the list `value` is typed from
        onValueChange={(next) => onValueChange(next as T)}
      >
        <SelectTriggerFull id={id}>
          <SelectValue />
        </SelectTriggerFull>
        <SelectContent>{children}</SelectContent>
      </Select>
    </Stack>
  );
}
