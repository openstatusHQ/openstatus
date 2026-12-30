"use client";

import { Check, Code } from "@openstatus/icons";
import {
  type ParsedThemeInput,
  type Theme,
  type ThemeMode,
  parseThemeInput,
} from "@openstatus/theme-store";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";
import { useTheme } from "next-themes";
import { useState } from "react";
import { toast } from "sonner";

import { CodeTextarea } from "@/components/common/code-textarea";
import { ProseCode } from "@/components/content/layout/prose";

import { useThemeBuilder } from "./theme-builder-provider";

function applyParsedTheme(theme: Theme, parsed: ParsedThemeInput): Theme {
  if (parsed.partial) {
    return {
      ...theme,
      ...parsed.info,
      light: { ...theme.light, ...parsed.definition.light },
      dark: { ...theme.dark, ...parsed.definition.dark },
    };
  }
  return { ...theme, ...parsed.info, ...parsed.definition };
}

/** Applies a pasted theme (JSON, `.ts` file, CSS or bare declarations) to the builder. */
export function ThemePasteDialog(
  props: Omit<React.ComponentProps<typeof Button>, "className" | "style">,
) {
  const { setTheme } = useThemeBuilder();
  const { resolvedTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const mode: ThemeMode = resolvedTheme === "dark" ? "dark" : "light";

  function apply() {
    const result = parseThemeInput(text, mode);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setTheme((prev) => applyParsedTheme(prev, result));
    if (result.warnings.length > 0) {
      toast.warning(
        `Applied with ${result.warnings.length} skipped ${
          result.warnings.length === 1 ? "entry" : "entries"
        }`,
        { description: result.warnings[0] },
      );
    } else {
      toast.success("Theme applied");
    }
    setOpen(false);
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setText("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button {...props}>
          <Code />
          Paste
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Paste a theme</DialogTitle>
          <DialogDescription>
            JSON or the TypeScript theme file, as your agent or the copy button
            produced it. <ProseCode>:root</ProseCode> /{" "}
            <ProseCode>.dark</ProseCode> CSS blocks work too, and bare{" "}
            <ProseCode>--name: value;</ProseCode> lines apply to the {mode}{" "}
            mode.
          </DialogDescription>
        </DialogHeader>
        <CodeTextarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`{\n  "id": "my-theme",\n  "name": "My Theme",\n  "light": { "--primary": "oklch(0.6 0.1 250)" },\n  "dark": { "--primary": "oklch(0.8 0.1 250)" }\n}`}
          autoFocus
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={apply} disabled={text.trim().length === 0}>
            <Check />
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
