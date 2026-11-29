"use client";

import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { useCopyToClipboard } from "@openstatus/ui/hooks/use-copy-to-clipboard";
import { useState } from "react";

import { Anchor, Link } from "@/components/common/link";
import {
  ToolButton,
  ToolCheckboxField,
  ToolField,
  ToolForm,
  ToolHeadersEditor,
  ToolInput,
  ToolSelect,
  ToolTextarea,
} from "@/components/content/tool/form";
import { ToolNote } from "@/components/content/tool/page";
import { APP_URL } from "@/lib/metadata/shared-metadata";

type Values = {
  url: string;
  method: string;
  body: string;
  headers: { key: string; value: string }[];
  verbose: boolean;
  insecure: boolean;
  json: boolean;
};

export function Form() {
  const [value, setValue] = useState<Values>({
    url: "",
    method: "GET",
    body: "",
    headers: [],
    verbose: false,
    insecure: false,
    json: false,
  });
  const { copy, isCopied } = useCopyToClipboard();

  return (
    <ToolForm>
      <Grid cols="5" gap="4">
        <GridItem span="1">
          <ToolField label="Method" htmlFor="method">
            <ToolSelect
              id="method"
              name="method"
              defaultValue="GET"
              value={value.method}
              onValueChange={(value) =>
                setValue((v) => ({ ...v, method: value }))
              }
              options={METHODS}
            />
          </ToolField>
        </GridItem>
        <GridItem span="4">
          <ToolField label="URL" htmlFor="url">
            <ToolInput
              name="url"
              id="url"
              placeholder="https://openstatus.dev"
              value={value.url}
              onChange={(e) => setValue((v) => ({ ...v, url: e.target.value }))}
            />
          </ToolField>
        </GridItem>
        <GridItem span="5">
          <ToolField label="Headers">
            <ToolHeadersEditor
              value={value.headers}
              onValueChange={(headers) => setValue((v) => ({ ...v, headers }))}
              addLabel="Add Header"
            />
          </ToolField>
        </GridItem>
        <GridItem span="5">
          <ToolField label="Body" htmlFor="body">
            <ToolTextarea
              id="body"
              name="body"
              placeholder=""
              rows={6}
              value={value.body}
              onChange={(e) =>
                setValue((v) => ({ ...v, body: e.target.value }))
              }
            />
          </ToolField>
        </GridItem>
        <GridItem span="5">
          <Stack gap="4">
            <ToolCheckboxField
              id="json-body"
              label="JSON Content-Type"
              description="Set the Content-Type header to application/json."
              checked={value.json}
              onCheckedChange={(checked) =>
                setValue((v) => ({ ...v, json: Boolean(checked) }))
              }
            />
            <ToolCheckboxField
              id="verbose"
              label="Verbose"
              description="Make the operation more talkative."
              checked={value.verbose}
              onCheckedChange={(checked) =>
                setValue((v) => ({ ...v, verbose: Boolean(checked) }))
              }
            />
            <ToolCheckboxField
              id="insecure"
              label="Accept self-signed certificats"
              description="Allow insecure server connections."
              checked={value.insecure}
              onCheckedChange={(checked) =>
                setValue((v) => ({ ...v, insecure: Boolean(checked) }))
              }
            />
          </Stack>
        </GridItem>
        <GridItem span="5">
          <ToolTextarea
            id="headers"
            name="headers"
            placeholder=""
            rows={3}
            value={generateCurlCommand(value)}
            readOnly
          />
        </GridItem>
        <GridItem span="5">
          <ToolButton
            type="button"
            onClick={() => copy(generateCurlCommand(value), {})}
            stretch
            fill
          >
            {isCopied ? "Copied" : "Copy to Clipboard"}
          </ToolButton>
        </GridItem>
        <NextSteps url={value.url} method={value.method} />
      </Grid>
    </ToolForm>
  );
}

const METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH"];

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

// The command is a one-off from the reader's machine. Both links carry the
// URL and method only; headers and body stay in the command.
function NextSteps({ url, method }: { url: string; method: string }) {
  if (!isHttpUrl(url)) return null;

  const checker = new URLSearchParams({ url, method });
  const monitor = new URLSearchParams({ url, method, ref: "curl" });

  return (
    <GridItem span="5">
      <ToolNote flush>
        Same URL, different place:{" "}
        <Link variant="plain" href={`/play/checker?${checker.toString()}`}>
          run it from 28 regions
        </Link>{" "}
        or{" "}
        <Anchor
          href={`${APP_URL}/monitors/create?${monitor.toString()}`}
          target="_blank"
          rel="noreferrer"
        >
          monitor this endpoint
        </Anchor>{" "}
        and get alerted when it fails.
      </ToolNote>
    </GridItem>
  );
}

function generateCurlCommand(values?: Values) {
  if (!values) return "";

  const { method, url, body, verbose, insecure, json, headers } = values;

  let curlCommand = "curl";

  if (method) {
    curlCommand += ` -X ${method}`;
  }

  if (url) {
    curlCommand += ` "${url}" \\\n`;
  } else {
    // force a new line if there is no URL
    curlCommand += " \\\n";
  }

  for (const header of headers) {
    const { key, value } = header;
    if (key && value) {
      curlCommand += `  -H "${key}: ${value}" \\\n`;
    }
  }

  if (json) {
    curlCommand += '  -H "Content-Type: application/json" \\\n';
  }

  if (body?.trim()) {
    curlCommand += `  -d '${body.trim()}' \\\n`;
  }

  if (verbose) {
    curlCommand += "  -v \\\n";
  }

  if (insecure) {
    curlCommand += "  -k \\\n";
  }

  // Remove the trailing ` \` at the end
  return curlCommand.trim().slice(0, -2);
}
